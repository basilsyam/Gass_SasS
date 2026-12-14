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
import { ForbiddenException, HttpException, Injectable, UnauthorizedException, } from "@nestjs/common";
import { z } from "zod";
import { Database, databaseError } from "./database.js";
import { companyCookie, getCookie, requireOrigin, token, tokenHash, validate, verifyPassword, writeCookie, } from "./security.js";
const sessionLease = 8 * 60 * 60 * 1000;
const accessLease = 15 * 60 * 1000;
const credentials = z.object({
    username: z
        .string()
        .trim()
        .min(1, "أدخل اسم المستخدم.")
        .max(64, "اسم المستخدم يتجاوز 64 خانة.")
        .transform((value) => value.toLowerCase()),
    password: z.string().min(1, "أدخل كلمة المرور.").max(128, "كلمة المرور تتجاوز 128 خانة."),
    companySlug: z
        .string()
        .trim()
        .toLowerCase()
        .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "راجع معرّف الشركة. مثال صحيح هو gas-company.")
        .min(2, "معرّف الشركة يحتاج إلى خانتين على الأقل.")
        .max(60, "معرّف الشركة يتجاوز 60 خانة.")
        .optional(),
});
const authRelations = {
    admin: { include: { company: { include: { subscription: true } } } },
    employee: {
        include: { company: { include: { subscription: true } }, branch: true },
    },
};
export function active(subscription, operational = false) {
    if (!subscription || subscription.endsAt <= new Date())
        throw new HttpException("اشتراك الشركة غير نشط. تواصل مع مالك المنصة.", operational ? 402 : 403);
    return subscription;
}
function profile(session) {
    const user = session.employee ?? session.admin;
    if (!user ||
        (session.employee &&
            (!session.employee.active ||
                !session.employee.branch.active ||
                session.employeeVersion !== session.employee.version ||
                session.branchVersion !== session.employee.branch.version)))
        throw new UnauthorizedException("تغيّرت صلاحيات الحساب. سجّل الدخول مجددًا.");
    const common = {
        id: user.id,
        companyId: user.companyId,
        username: user.username,
        fullName: user.fullName,
        isActive: true,
        createdAt: user.createdAt,
        updatedAt: user.createdAt,
    };
    return session.employee
        ? {
            ...common,
            role: "BRANCH_WORKER",
            phone: session.employee.phone,
            updatedAt: session.employee.updatedAt,
            branchId: session.employee.branchId,
            branchName: session.employee.branch.name,
            subscriptionEndsAt: user.company.subscription?.endsAt,
        }
        : { ...common, role: "ADMIN" };
}
let CompanySessions = class CompanySessions {
    db;
    constructor(db) {
        this.db = db;
    }
    async require(request, mode = "both", operational = false) {
        const access = /^Bearer ([\w-]{43})$/.exec(request.get("authorization") ?? "")?.[1];
        const now = new Date();
        const record = access &&
            (await this.db.companyAccess.findFirst({
                where: {
                    hash: tokenHash(access),
                    expiresAt: { gt: now },
                    session: { expiresAt: { gt: now } },
                },
                include: { session: { include: authRelations } },
            }));
        if (!record)
            throw new UnauthorizedException("انتهت جلسة الشركة.");
        const { session } = record;
        const user = profile(session);
        if ((mode === "admin" && user.role !== "ADMIN") ||
            (mode === "worker" && user.role !== "BRANCH_WORKER"))
            throw new ForbiddenException("لا تملك صلاحية هذا الطلب.");
        const company = (session.employee ?? session.admin).company;
        active(company.subscription, operational);
        const actor = {
            id: user.id,
            name: user.fullName,
            companyId: user.companyId,
            companyName: company.name,
            companySlug: company.slug,
            branch: user.role === "BRANCH_WORKER" ? user.branchId : "",
            employeeVersion: session.employeeVersion ?? undefined,
            branchVersion: session.branchVersion ?? undefined,
        };
        return { actor, user };
    }
    async login(body, request, response) {
        requireOrigin(request);
        const input = validate(credentials, body);
        const employee = input.companySlug
            ? await this.db.employee.findFirst({
                where: {
                    username: input.username,
                    company: { slug: input.companySlug },
                },
                include: authRelations.employee.include,
            })
            : null;
        const admin = input.companySlug
            ? null
            : await this.db.companyAdmin.findUnique({
                where: { username: input.username },
                include: authRelations.admin.include,
            });
        const account = employee ?? admin;
        if (!(await verifyPassword(input.password, account?.passwordHash ?? undefined)) ||
            !account ||
            (employee && (!employee.active || !employee.branch.active)))
            throw new UnauthorizedException(input.companySlug
                ? "تعذّر الدخول. راجع معرّف الشركة واسم المستخدم وكلمة المرور. إذا كنت مدير الشركة فاترك المعرّف فارغًا."
                : "تعذّر الدخول. راجع اسم المستخدم وكلمة المرور. إذا كنت موظفًا فأدخل معرّف الشركة أيضًا.");
        active(account.company.subscription);
        const refresh = token();
        const access = token();
        const now = Date.now();
        const previous = getCookie(request, companyCookie);
        const [, session] = await this.db.$transaction([
            this.db.companySession.deleteMany({
                where: {
                    OR: [
                        { expiresAt: { lte: new Date(now) } },
                        { refreshHash: previous ? tokenHash(previous) : "" },
                    ],
                },
            }),
            this.db.companySession.create({
                data: {
                    refreshHash: tokenHash(refresh),
                    expiresAt: new Date(now + sessionLease),
                    adminId: admin?.id,
                    employeeId: employee?.id,
                    employeeVersion: employee?.version,
                    branchVersion: employee?.branch.version,
                    tokens: {
                        create: {
                            hash: tokenHash(access),
                            expiresAt: new Date(now + accessLease),
                        },
                    },
                },
                include: authRelations,
            }),
        ]);
        if ((session.employee ?? session.admin)?.passwordHash !== account.passwordHash) {
            await this.db.companySession.deleteMany({
                where: { refreshHash: session.refreshHash },
            });
            throw new UnauthorizedException("تغيرت بيانات الحساب. سجّل الدخول مجددًا.");
        }
        const user = profile(session);
        writeCookie(response, companyCookie, refresh, sessionLease);
        return { access, user };
    }
    async refresh(request) {
        requireOrigin(request);
        const refresh = getCookie(request, companyCookie);
        const now = new Date();
        const session = refresh &&
            (await this.db.companySession.findFirst({
                where: { refreshHash: tokenHash(refresh), expiresAt: { gt: now } },
                include: authRelations,
            }));
        if (!session)
            throw new UnauthorizedException("انتهت جلسة الشركة.");
        const user = profile(session);
        active((session.employee ?? session.admin).company.subscription);
        const access = token();
        try {
            await this.db.$transaction([
                this.db.companyAccess.deleteMany({
                    where: { sessionHash: session.refreshHash, expiresAt: { lte: now } },
                }),
                this.db.companyAccess.create({
                    data: {
                        hash: tokenHash(access),
                        sessionHash: session.refreshHash,
                        expiresAt: new Date(Math.min(+session.expiresAt, +now + accessLease)),
                    },
                }),
            ]);
        }
        catch (error) {
            if (databaseError(error, "P2003"))
                throw new UnauthorizedException("انتهت جلسة الشركة.");
            throw error;
        }
        return { access, user };
    }
    async logout(request, response) {
        requireOrigin(request);
        const refresh = getCookie(request, companyCookie);
        if (refresh)
            await this.db.companySession.deleteMany({
                where: { refreshHash: tokenHash(refresh) },
            });
        writeCookie(response, companyCookie, "", 0);
        return {};
    }
};
CompanySessions = __decorate([
    Injectable(),
    __metadata("design:paramtypes", [Database])
], CompanySessions);
export { CompanySessions };
