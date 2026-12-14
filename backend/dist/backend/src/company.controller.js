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
import { Body, ConflictException, Controller, Get, HttpCode, NotFoundException, Post, Req, Res, } from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { branchInput, employeeInput } from "../../src/api/platform.js";
import { active, CompanySessions } from "./company-sessions.js";
import { Database, databaseError } from "./database.js";
import { companyCookie, hashPassword, replacementHash, requireOrigin, validate, writeCookie, } from "./security.js";
let CompanyController = class CompanyController {
    db;
    sessions;
    constructor(db, sessions) {
        this.db = db;
        this.sessions = sessions;
    }
    login(body, request, response) {
        return this.sessions.login(body, request, response);
    }
    refresh(request) {
        return this.sessions.refresh(request);
    }
    logout(request, response) {
        return this.sessions.logout(request, response);
    }
    async me(request) {
        return (await this.sessions.require(request)).user;
    }
    async changePassword(request, response, body) {
        requireOrigin(request);
        const { actor } = await this.sessions.require(request);
        const { id, companyId } = actor;
        const select = { passwordHash: true };
        const account = actor.branch
            ? await this.db.employee.findFirst({
                where: {
                    id,
                    companyId,
                    active: true,
                    version: actor.employeeVersion,
                },
                select,
            })
            : await this.db.companyAdmin.findFirst({
                where: { id, companyId },
                select,
            });
        const passwordHash = await replacementHash(body, account?.passwordHash);
        if (!account?.passwordHash)
            throw new ConflictException("تغيّرت بيانات الحساب.");
        const where = { id, companyId, passwordHash: account.passwordHash };
        await this.db.$transaction(async (tx) => {
            const changed = actor.branch
                ? await tx.employee.updateMany({
                    where: { ...where, version: actor.employeeVersion, active: true },
                    data: {
                        passwordHash,
                        updatedAt: new Date(),
                        version: { increment: 1 },
                    },
                })
                : await tx.companyAdmin.updateMany({ where, data: { passwordHash } });
            if (!changed.count)
                throw new ConflictException("تغيّرت بيانات الحساب.");
            await tx.companySession.deleteMany({
                where: actor.branch ? { employeeId: id } : { adminId: id },
            });
        });
        writeCookie(response, companyCookie, "", 0);
        return { ok: true };
    }
    async overview(request) {
        const { actor: admin } = await this.sessions.require(request, "admin");
        const [subscription, branches, employees] = await this.db.$transaction([
            this.db.subscription.findUnique({
                where: { companyId: admin.companyId },
                include: { plan: true },
            }),
            this.db.branch.findMany({
                where: { companyId: admin.companyId },
                orderBy: { name: "asc" },
                select: { id: true, name: true, active: true },
            }),
            this.db.employee.findMany({
                where: { companyId: admin.companyId },
                orderBy: { fullName: "asc" },
                select: {
                    id: true,
                    fullName: true,
                    username: true,
                    branchId: true,
                    active: true,
                },
            }),
        ], { isolationLevel: "RepeatableRead" });
        const { plan, endsAt } = active(subscription);
        return {
            name: admin.companyName,
            slug: admin.companySlug,
            endsAt,
            plan,
            branches,
            employees,
        };
    }
    async branch(request, body) {
        requireOrigin(request);
        const { actor: { companyId }, } = await this.sessions.require(request, "admin");
        const data = validate(branchInput, body);
        try {
            return await this.db.serializable(async (tx) => {
                const { plan } = active(await tx.subscription.findUnique({
                    where: { companyId },
                    include: { plan: true },
                }));
                if ((await tx.branch.count({ where: { companyId } })) >= plan.branchLimit)
                    throw new ConflictException("بلغت الشركة الحد الأقصى للفروع في الباقة.");
                return tx.branch.create({
                    data: { ...data, companyId },
                    select: { id: true, name: true },
                });
            });
        }
        catch (error) {
            if (databaseError(error, "P2002"))
                throw new ConflictException("اسم الفرع مستخدم في الشركة.");
            throw error;
        }
    }
    async employee(request, body) {
        requireOrigin(request);
        const { actor: { companyId }, } = await this.sessions.require(request, "admin");
        const { password, ...data } = validate(employeeInput, body);
        const passwordHash = password ? await hashPassword(password) : undefined;
        try {
            return await this.db.serializable(async (tx) => {
                const { plan } = active(await tx.subscription.findUnique({
                    where: { companyId },
                    include: { plan: true },
                }));
                const branch = await tx.branch.findUnique({
                    where: { companyId_id: { companyId, id: data.branchId } },
                    select: { id: true, active: true },
                });
                if (!branch?.active)
                    throw new NotFoundException("الفرع النشط غير موجود في الشركة.");
                if ((await tx.employee.count({ where: { companyId } })) >=
                    plan.employeeLimit)
                    throw new ConflictException("بلغت الشركة الحد الأقصى للموظفين في الباقة.");
                return tx.employee.create({
                    data: { ...data, companyId, passwordHash },
                    select: { id: true, fullName: true, username: true, branchId: true },
                });
            });
        }
        catch (error) {
            if (databaseError(error, "P2002"))
                throw new ConflictException("اسم المستخدم مستخدم في الشركة.");
            throw error;
        }
    }
};
__decorate([
    Post("login"),
    HttpCode(200),
    Throttle({ default: { limit: 15, ttl: 60_000 } }),
    __param(0, Body()),
    __param(1, Req()),
    __param(2, Res({ passthrough: true })),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object, Object]),
    __metadata("design:returntype", void 0)
], CompanyController.prototype, "login", null);
__decorate([
    Post("refresh"),
    HttpCode(200),
    __param(0, Req()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", void 0)
], CompanyController.prototype, "refresh", null);
__decorate([
    Post("logout"),
    HttpCode(200),
    __param(0, Req()),
    __param(1, Res({ passthrough: true })),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object]),
    __metadata("design:returntype", void 0)
], CompanyController.prototype, "logout", null);
__decorate([
    Get("me"),
    __param(0, Req()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", Promise)
], CompanyController.prototype, "me", null);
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
], CompanyController.prototype, "changePassword", null);
__decorate([
    Get("tenant/overview"),
    __param(0, Req()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", Promise)
], CompanyController.prototype, "overview", null);
__decorate([
    Post("tenant/branches"),
    __param(0, Req()),
    __param(1, Body()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object]),
    __metadata("design:returntype", Promise)
], CompanyController.prototype, "branch", null);
__decorate([
    Post("tenant/employees"),
    __param(0, Req()),
    __param(1, Body()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object]),
    __metadata("design:returntype", Promise)
], CompanyController.prototype, "employee", null);
CompanyController = __decorate([
    Controller(),
    __metadata("design:paramtypes", [Database,
        CompanySessions])
], CompanyController);
export { CompanyController };
