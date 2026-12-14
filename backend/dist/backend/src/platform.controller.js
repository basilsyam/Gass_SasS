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
import { Body, ConflictException, Controller, Get, HttpCode, NotFoundException, Post, Query, Req, Res, UnauthorizedException, } from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { companyInput, companyPage, ownerCredentials, planInput, renewalInput, } from "../../src/api/platform.js";
import { Database, databaseError } from "./database.js";
import { getCookie, hashPassword, ownerCookie, replacementHash, requireOrigin, token, tokenHash, validate, verifyPassword, writeCookie, } from "./security.js";
const day = 86_400_000;
const ownerLease = 8 * 60 * 60 * 1000;
export const pageSize = 20;
let PlatformController = class PlatformController {
    db;
    constructor(db) {
        this.db = db;
    }
    async owner(request) {
        const value = getCookie(request, ownerCookie);
        const session = value &&
            (await this.db.ownerSession.findFirst({
                where: { hash: tokenHash(value), expiresAt: { gt: new Date() } },
                select: { owner: { select: { id: true, email: true } } },
            }));
        if (!session)
            throw new UnauthorizedException("سجّل الدخول إلى لوحة المالك.");
        return session.owner;
    }
    async login(body, request, response) {
        requireOrigin(request);
        const input = validate(ownerCredentials, body);
        const owner = await this.db.owner.findUnique({
            where: { email: input.email },
        });
        if (!(await verifyPassword(input.password, owner?.passwordHash)) || !owner)
            throw new UnauthorizedException("البريد الإلكتروني أو كلمة المرور غير صحيحة.");
        const value = token();
        const now = new Date();
        const previous = getCookie(request, ownerCookie);
        const [, created] = await this.db.$transaction([
            this.db.ownerSession.deleteMany({
                where: {
                    OR: [
                        { expiresAt: { lte: now } },
                        { hash: previous ? tokenHash(previous) : "" },
                    ],
                },
            }),
            this.db.ownerSession.create({
                data: {
                    hash: tokenHash(value),
                    ownerId: owner.id,
                    expiresAt: new Date(+now + ownerLease),
                },
                select: { owner: { select: { passwordHash: true } } },
            }),
        ]);
        if (created.owner.passwordHash !== owner.passwordHash) {
            await this.db.ownerSession.deleteMany({
                where: { hash: tokenHash(value) },
            });
            throw new UnauthorizedException("تغيّرت بيانات الحساب.");
        }
        writeCookie(response, ownerCookie, value, ownerLease);
        return { email: owner.email };
    }
    async changePassword(request, response, body) {
        requireOrigin(request);
        const { id } = await this.owner(request);
        const account = await this.db.owner.findUniqueOrThrow({ where: { id } });
        const passwordHash = await replacementHash(body, account.passwordHash);
        await this.db.$transaction(async (tx) => {
            const changed = await tx.owner.updateMany({
                where: { id, passwordHash: account.passwordHash },
                data: { passwordHash },
            });
            if (!changed.count)
                throw new ConflictException("تغيّرت بيانات الحساب.");
            await tx.ownerSession.deleteMany({ where: { ownerId: id } });
        });
        writeCookie(response, ownerCookie, "", 0);
        return { ok: true };
    }
    async logout(request, response) {
        requireOrigin(request);
        const value = getCookie(request, ownerCookie);
        if (value)
            await this.db.ownerSession.deleteMany({
                where: { hash: tokenHash(value) },
            });
        writeCookie(response, ownerCookie, "", 0);
        return {};
    }
    async overview(request, query) {
        await this.owner(request);
        const { q, page } = validate(companyPage, query);
        const now = new Date();
        const where = q
            ? {
                OR: [
                    { name: { contains: q, mode: "insensitive" } },
                    { slug: { contains: q, mode: "insensitive" } },
                ],
            }
            : {};
        const [companies, matched, total, active, renewing, plans] = await this.db.$transaction([
            this.db.company.findMany({
                where,
                orderBy: [{ createdAt: "desc" }, { id: "desc" }],
                skip: page * pageSize,
                take: pageSize,
                include: {
                    admins: {
                        select: { username: true },
                        orderBy: { createdAt: "asc" },
                        take: 1,
                    },
                    subscription: { include: { plan: true } },
                    _count: { select: { branches: true, employees: true } },
                },
            }),
            this.db.company.count({ where }),
            this.db.company.count(),
            this.db.subscription.count({ where: { endsAt: { gt: now } } }),
            this.db.subscription.count({
                where: { endsAt: { gt: now, lte: new Date(+now + 7 * day) } },
            }),
            this.db.plan.findMany({
                orderBy: [{ priceAgorot: "asc" }, { name: "asc" }],
            }),
        ], { isolationLevel: "RepeatableRead" });
        return {
            companies: companies.map(({ id, name, slug, admins, subscription, _count, createdAt }) => ({
                id,
                name,
                slug,
                createdAt,
                adminUsername: admins[0]?.username ?? "",
                ..._count,
                subscription: subscription && {
                    plan: subscription.plan,
                    version: subscription.version,
                    endsAt: subscription.endsAt,
                    active: subscription.endsAt > now,
                },
            })),
            matched,
            total,
            active,
            renewing,
            plans,
        };
    }
    async createPlan(request, body) {
        requireOrigin(request);
        await this.owner(request);
        try {
            return await this.db.plan.create({ data: validate(planInput, body) });
        }
        catch (error) {
            if (databaseError(error, "P2002"))
                throw new ConflictException("اسم الباقة مستخدم.");
            throw error;
        }
    }
    async createCompany(request, body) {
        requireOrigin(request);
        await this.owner(request);
        const { name, slug, adminName, adminUsername, adminPassword } = validate(companyInput, body);
        const passwordHash = await hashPassword(adminPassword);
        try {
            return await this.db.company.create({
                data: {
                    name,
                    slug,
                    admins: {
                        create: {
                            fullName: adminName,
                            username: adminUsername,
                            passwordHash,
                        },
                    },
                },
                select: { id: true, name: true, slug: true },
            });
        }
        catch (error) {
            if (databaseError(error, "P2002")) {
                const existing = await this.db.company.findUnique({ where: { slug }, select: { id: true } });
                if (existing)
                    throw new ConflictException("معرّف الشركة مستخدم. اختر معرّفًا آخر.");
                const admin = await this.db.companyAdmin.findUnique({ where: { username: adminUsername }, select: { id: true } });
                if (admin)
                    throw new ConflictException("اسم مستخدم المدير مستخدم. اختر اسم مستخدم آخر.");
                throw new ConflictException("تعذر إنشاء الشركة بسبب تعارض البيانات. حدّث قائمة الشركات وحاول مجددًا.");
            }
            throw error;
        }
    }
    async renewals(request) {
        await this.owner(request);
        const companyId = validate(renewalInput.shape.companyId, request.params.id);
        const company = await this.db.company.findUnique({
            where: { id: companyId },
            select: { id: true },
        });
        if (!company)
            throw new NotFoundException("الشركة غير موجودة.");
        const { page } = validate(companyPage, request.query);
        const [rows, total] = await this.db.$transaction([
            this.db.renewal.findMany({
                where: { companyId },
                orderBy: { version: "desc" },
                take: pageSize,
                skip: page * pageSize,
                omit: { ownerId: true },
            }),
            this.db.renewal.count({ where: { companyId } }),
        ], { isolationLevel: "RepeatableRead" });
        return { rows, total };
    }
    async renew(request, body) {
        requireOrigin(request);
        const owner = await this.owner(request);
        const input = validate(renewalInput, body);
        const result = await this.db.serializable(async (tx) => {
            const replay = await tx.renewal.findUnique({
                where: { key: input.key },
            });
            if (replay) {
                if (replay.ownerId !== owner.id ||
                    replay.companyId !== input.companyId ||
                    replay.planId !== input.planId ||
                    replay.version !== input.version + 1 ||
                    replay.method !== input.method ||
                    replay.reference !== input.reference)
                    throw new ConflictException("مفتاح العملية مرتبط بطلب آخر.");
                return replay;
            }
            const company = await tx.company.findUnique({
                where: { id: input.companyId },
                include: {
                    subscription: true,
                    _count: { select: { branches: true, employees: true } },
                },
            });
            const plan = await tx.plan.findUnique({ where: { id: input.planId } });
            if (!company || !plan)
                throw new NotFoundException("الشركة أو الباقة غير موجودة.");
            const current = company.subscription;
            const now = new Date();
            if ((current?.version ?? 0) !== input.version)
                throw new ConflictException("تغيّر الاشتراك. حدّث القائمة وتحقق من آخر دفعة.");
            if (current && current.endsAt > now && current.planId !== plan.id)
                throw new ConflictException("يمكن تغيير الباقة بعد انتهاء الفترة الحالية.");
            if (company._count.branches > plan.branchLimit ||
                company._count.employees > plan.employeeLimit)
                throw new ConflictException("حدود الباقة أقل من الاستخدام الحالي للشركة.");
            const startsAt = current && current.endsAt > now ? current.endsAt : now;
            const endsAt = new Date(+startsAt + plan.durationDays * day);
            const version = input.version + 1;
            await tx.subscription.upsert({
                where: { companyId: company.id },
                create: {
                    companyId: company.id,
                    planId: plan.id,
                    startsAt,
                    endsAt,
                    version,
                },
                update: { planId: plan.id, startsAt, endsAt, version },
            });
            return tx.renewal.create({
                data: {
                    key: input.key,
                    companyId: company.id,
                    planId: plan.id,
                    ownerId: owner.id,
                    method: input.method,
                    reference: input.reference,
                    amountAgorot: plan.priceAgorot,
                    startsAt,
                    endsAt,
                    version,
                },
            });
        }, ["P2002"]);
        const { ownerId, ...receipt } = result;
        return { ...receipt, recordedBy: ownerId };
    }
};
__decorate([
    Post("login"),
    Throttle({ default: { limit: 10, ttl: 60_000 } }),
    HttpCode(200),
    __param(0, Body()),
    __param(1, Req()),
    __param(2, Res({ passthrough: true })),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object, Object]),
    __metadata("design:returntype", Promise)
], PlatformController.prototype, "login", null);
__decorate([
    Post("password"),
    HttpCode(200),
    Throttle({ default: { limit: 5, ttl: 60_000 } }),
    __param(0, Req()),
    __param(1, Res({ passthrough: true })),
    __param(2, Body()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object, Object]),
    __metadata("design:returntype", Promise)
], PlatformController.prototype, "changePassword", null);
__decorate([
    Post("logout"),
    HttpCode(200),
    __param(0, Req()),
    __param(1, Res({ passthrough: true })),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object]),
    __metadata("design:returntype", Promise)
], PlatformController.prototype, "logout", null);
__decorate([
    Get("overview"),
    __param(0, Req()),
    __param(1, Query()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object]),
    __metadata("design:returntype", Promise)
], PlatformController.prototype, "overview", null);
__decorate([
    Post("plans"),
    __param(0, Req()),
    __param(1, Body()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object]),
    __metadata("design:returntype", Promise)
], PlatformController.prototype, "createPlan", null);
__decorate([
    Post("companies"),
    __param(0, Req()),
    __param(1, Body()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object]),
    __metadata("design:returntype", Promise)
], PlatformController.prototype, "createCompany", null);
__decorate([
    Get("companies/:id/renewals"),
    __param(0, Req()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", Promise)
], PlatformController.prototype, "renewals", null);
__decorate([
    Post("renewals"),
    __param(0, Req()),
    __param(1, Body()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object]),
    __metadata("design:returntype", Promise)
], PlatformController.prototype, "renew", null);
PlatformController = __decorate([
    Controller("platform"),
    __metadata("design:paramtypes", [Database])
], PlatformController);
export { PlatformController };
