var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function")
        r = Reflect.decorate(decorators, target, key, desc);
    else
        for (var i = decorators.length - 1; i >= 0; i--)
            if (d = decorators[i])
                r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function")
        return Reflect.metadata(k, v);
};
var __param = (this && this.__param) || function (paramIndex, decorator) {
    return function (target, key) { decorator(target, key, paramIndex); };
};
import { createHmac } from "node:crypto";
import { BadRequestException, Body, ConflictException, Controller, Get, HttpCode, HttpException, Post, Query, Req, UnauthorizedException, } from "@nestjs/common";
import sharp from "sharp";
import { z } from "zod";
import { manage, page, readDirectory, } from "../../shared/distribution-directory.mjs";
import { route } from "../../shared/distribution-operations.mjs";
import { command, expense, provisionalSchema } from "../../src/operations.js";
import { active, CompanySessions } from "./company-sessions.js";
import { Database, databaseError } from "./database.js";
import { branchView, changeInput, changeTeam, employeeView, managementAudit, prepareStaffChange, } from "./distribution-management.js";
import { requireOrigin, validate } from "./security.js";
const directoryReads = [
    "/catalog",
    "/availability",
    "/beneficiaries",
    "/admin/summary",
    "/admin/list",
];
const operationReads = ["/sync/pull", "/photo", "/admin/ledger"];
const operationWrites = [
    "/sync/push",
    "/provisional",
    "/admin/change",
    "/admin/expense",
    "/admin/resolve",
    "/admin/transfer-option",
    "/admin/provisional-review",
];
const key = z.object({ key: z.uuid(), device: z.uuid() });
const photo = z
    .string()
    .max(205_000)
    .regex(/^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/);
const commands = {
    "/sync/push": command.extend({
        blocked: z.boolean().optional(),
        image: photo.optional(),
    }),
    "/provisional": provisionalSchema.extend({ image: photo }),
    "/admin/change": changeInput,
    "/admin/expense": key.extend({ data: expense }),
    "/admin/resolve": key.extend({
        id: z.uuid(),
        note: z.string().trim().min(1).max(2_000),
    }),
    "/admin/provisional-review": key.extend({
        id: z.uuid(),
        note: z.string().trim().min(1).max(2_000),
    }),
    "/admin/transfer-option": key.extend({
        action: z.enum(["add", "toggle"]),
        name: z.string().trim().max(100).optional(),
        id: z.uuid().optional(),
    }),
};
const emptySnapshot = () => ({
    batches: [],
    people: [],
    ops: {},
    audit: [],
    expenses: [],
    conflicts: [],
    logs: [],
    transferOptions: [],
    provisionals: [],
});
const asJson = (value) => JSON.parse(JSON.stringify(value));
const jsonObject = (value) => value && typeof value === "object" && !Array.isArray(value)
    ? value
    : emptySnapshot();
const path = (request) => request.path.slice("/api/v1".length);
function handleRuleError(error) {
    if (error instanceof HttpException)
        throw error;
    if (databaseError(error, "P2002"))
        throw new ConflictException("السجل أو المعرّف مستخدم.");
    if (error &&
        typeof error === "object" &&
        "publicMessage" in error &&
        "status" in error)
        throw new HttpException(String(error.publicMessage), Number(error.status));
    if (error instanceof Error && error.name === "ZodError")
        throw new BadRequestException("تعذر تنفيذ الطلب. تحقق من البيانات.");
    throw error;
}
function canonical(input) {
    if (Array.isArray(input))
        return "[" + input.map(canonical).join(",") + "]";
    if (input && typeof input === "object")
        return ("{" +
            Object.entries(input)
                .filter(([, value]) => value !== undefined)
                .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
                .map(([name, value]) => JSON.stringify(name) + ":" + canonical(value))
                .join(",") +
            "}");
    return JSON.stringify(input);
}
async function sanitizeImage(image) {
    try {
        const original = Buffer.from(image.slice("data:image/jpeg;base64,".length), "base64");
        if (original.length > 153_600)
            throw new Error();
        const reader = sharp(original, { limitInputPixels: 1024 * 1024 });
        const meta = await reader.metadata();
        if (meta.format !== "jpeg" ||
            !meta.width ||
            !meta.height ||
            meta.width > 1024 ||
            meta.height > 1024)
            throw new Error();
        const jpeg = await reader.rotate().jpeg({ quality: 78 }).toBuffer();
        if (jpeg.length > 153_600)
            throw new Error();
        return jpeg;
    }
    catch {
        throw new BadRequestException("أرفق صورة JPEG صالحة حتى 150 كيلوبايت و1024 بكسل.");
    }
}
let DistributionController = class DistributionController {
    db;
    sessions;
    constructor(db, sessions) {
        this.db = db;
        this.sessions = sessions;
    }
    async workspace(tx, actor) {
        const { companyId } = actor;
        // Scope every lookup by independently authenticated company ID.
        const snapshot = await tx.distributionState.findUnique({
            where: { companyId },
        });
        const branches = await tx.branch.findMany({
            where: { companyId },
            orderBy: { createdAt: "desc" },
        });
        const employees = actor.branch
            ? []
            : await tx.employee.findMany({
                where: { companyId },
                orderBy: { createdAt: "desc" },
            });
        return {
            ...emptySnapshot(),
            ...jsonObject(snapshot?.data),
            branches: branches.map(branchView),
            employees: employees.map(employeeView),
            photos: Object.create(null),
            requests: Object.create(null),
        };
    }
    async checkScope(tx, actor) {
        const subscription = await tx.subscription.findUnique({
            where: { companyId: actor.companyId },
            include: { plan: true },
        });
        const { plan } = active(subscription, true);
        if (actor.branch) {
            const employee = await tx.employee.findFirst({
                where: {
                    id: actor.id,
                    companyId: actor.companyId,
                    branchId: actor.branch,
                    active: true,
                    version: actor.employeeVersion,
                    branch: { active: true, version: actor.branchVersion },
                },
                select: { id: true },
            });
            if (!employee)
                throw new UnauthorizedException("تغيّرت صلاحيات الحساب. سجّل الدخول مجددًا.");
        }
        return plan;
    }
    async read(request, raw) {
        const target = path(request);
        const role = target.startsWith("/admin/")
            ? "admin"
            : ["/availability", "/sync/pull"].includes(target)
                ? "worker"
                : "both";
        const { actor } = await this.sessions.require(request, role, true);
        const query = validate(z.record(z.string(), z.string().max(200)), raw);
        if (target === "/sync/pull")
            validate(z.coerce.number().int().min(-1).max(Number.MAX_SAFE_INTEGER), query.cursor);
        const photoId = target === "/photo" ? validate(z.uuid(), query.id) : undefined;
        try {
            return await this.db.$transaction(async (tx) => {
                await this.checkScope(tx, actor);
                if (photoId) {
                    const image = await tx.distributionPhoto.findFirst({
                        where: {
                            companyId: actor.companyId,
                            id: photoId,
                            ...(actor.branch
                                ? { branchId: actor.branch, accepted: true }
                                : {}),
                        },
                        select: { bytes: true },
                    });
                    if (!image)
                        throw new HttpException("الصورة غير متاحة.", 403);
                    return {
                        image: "data:image/jpeg;base64," +
                            Buffer.from(image.bytes).toString("base64"),
                    };
                }
                const state = await this.workspace(tx, actor);
                return directoryReads.includes(target)
                    ? readDirectory(state, actor, target, query)
                    : route(state, actor, target, query, {}, false, page);
            }, { isolationLevel: "RepeatableRead" });
        }
        catch (error) {
            handleRuleError(error);
        }
    }
    async key(request) {
        requireOrigin(request);
        const { actor } = await this.sessions.require(request, "worker", true);
        return {
            secret: createHmac("sha256", process.env.GAS_SYNC_SECRET)
                .update(JSON.stringify([actor.companyId, actor.id, actor.branch]))
                .digest("base64"),
        };
    }
    async write(request, raw) {
        requireOrigin(request);
        const target = path(request);
        const { actor } = await this.sessions.require(request, target.startsWith("/admin/") ? "admin" : "both", true);
        const input = validate(commands[target], raw);
        const receiptId = {
            companyId: actor.companyId,
            actorScope: actor.id + "/" + actor.branch,
            key: input.key,
        };
        const fingerprint = createHmac("sha256", process.env.GAS_SYNC_SECRET)
            .update("receipt:")
            .update(canonical([target, input]))
            .digest("hex");
        const photoId = "photo" in input ? input.photo : undefined;
        const image = "image" in input && input.image
            ? await sanitizeImage(input.image)
            : undefined;
        const change = target === "/admin/change" ? changeInput.parse(input) : undefined;
        const passwordHash = change && (await prepareStaffChange(change));
        if (Boolean(image) !== Boolean(photoId))
            throw new BadRequestException("الصورة ومعرّف الصورة مطلوبان معًا.");
        try {
            return await this.db.serializable(async (tx) => {
                await tx.$queryRaw `SELECT id FROM "Company" WHERE id = ${actor.companyId}::uuid FOR UPDATE`;
                const plan = await this.checkScope(tx, actor);
                const receipt = await tx.distributionReceipt.findUnique({
                    where: { companyId_actorScope_key: receiptId },
                });
                if (receipt) {
                    if (receipt.fingerprint !== fingerprint)
                        throw new ConflictException("مفتاح مستخدم لطلب مختلف.");
                    return receipt.result;
                }
                const state = await this.workspace(tx, actor);
                let result;
                if (change && change.kind !== "batches") {
                    const changed = await changeTeam(tx, actor, change, plan, passwordHash);
                    state.audit.unshift(managementAudit(actor, change, changed));
                    result = { id: changed.after.id };
                }
                else if (change) {
                    const item = manage(state, actor, change);
                    if (!change.id)
                        state.logs.push({ batch: item.id });
                    result = item;
                }
                else {
                    if (photoId &&
                        (await tx.distributionPhoto.findUnique({
                            where: {
                                companyId_id: { companyId: actor.companyId, id: photoId },
                            },
                            select: { id: true },
                        })))
                        throw new ConflictException("معرّف الصورة مستخدم.");
                    const payload = image
                        ? {
                            ...input,
                            image: "data:image/jpeg;base64," + image.toString("base64"),
                        }
                        : input;
                    result = route(state, actor, target, {}, payload, true, page);
                    if (image && photoId && "branch" in input) {
                        const outcome = result;
                        await tx.distributionPhoto.create({
                            data: {
                                companyId: actor.companyId,
                                id: photoId,
                                branchId: input.branch,
                                accepted: target === "/sync/push" && outcome.accepted,
                                bytes: new Uint8Array(image),
                            },
                        });
                    }
                }
                const { branches: _branches, employees: _employees, photos: _photos, requests: _requests, ...data } = state;
                await tx.distributionState.upsert({
                    where: { companyId: actor.companyId },
                    create: { companyId: actor.companyId, data: asJson(data) },
                    update: { data: asJson(data) },
                });
                await tx.distributionReceipt.create({
                    data: { ...receiptId, fingerprint, result: asJson(result) },
                });
                return result;
            }, ["P2002"]);
        }
        catch (error) {
            handleRuleError(error);
        }
    }
};
__decorate([
    Get([...directoryReads, ...operationReads]),
    __param(0, Req()),
    __param(1, Query()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object]),
    __metadata("design:returntype", Promise)
], DistributionController.prototype, "read", null);
__decorate([
    Post("sync/key"),
    HttpCode(200),
    __param(0, Req()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", Promise)
], DistributionController.prototype, "key", null);
__decorate([
    Post(operationWrites),
    HttpCode(200),
    __param(0, Req()),
    __param(1, Body()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object]),
    __metadata("design:returntype", Promise)
], DistributionController.prototype, "write", null);
DistributionController = __decorate([
    Controller(),
    __metadata("design:paramtypes", [Database,
        CompanySessions])
], DistributionController);
export { DistributionController };
