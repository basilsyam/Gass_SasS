import { randomUUID } from "node:crypto";
import { BadRequestException, ConflictException, NotFoundException, } from "@nestjs/common";
import { z } from "zod";
import { branchSchema, employeeSchema, member, maxMembers, newPassword } from "../../src/validation.js";
import { companyInput } from "../../src/api/platform.js";
import { hashPassword, validate } from "./security.js";
export const changeInput = z.object({
    key: z.uuid(),
    device: z.uuid(),
    kind: z.enum(["batches", "branches", "employees"]),
    action: z.enum(["save", "toggle", "reset"]),
    id: z.uuid().optional(),
    version: z.number().int().positive().optional(),
    data: z.record(z.string(), z.unknown()).optional(),
    rows: member.array().max(maxMembers).optional(),
});
export function branchView(branch) {
    const { companyId: _company, createdAt, updatedAt, ...fields } = branch;
    return {
        ...fields,
        date: createdAt.toISOString(),
        updatedAt: updatedAt.toISOString(),
    };
}
export function employeeView(employee) {
    const { companyId: _company, passwordHash: _password, fullName, branchId, createdAt, updatedAt, ...fields } = employee;
    return {
        ...fields,
        name: fullName,
        branch: branchId,
        date: createdAt.toISOString(),
        updatedAt: updatedAt.toISOString(),
    };
}
function checkVersion(old, input) {
    if (input.id && !old)
        throw new NotFoundException("السجل غير موجود.");
    if (old && old.version !== input.version)
        throw new ConflictException("تغير السجل، أعد تحميل الصفحة.");
    if (input.action !== "save" && !old)
        throw new BadRequestException("الطلب غير صالح.");
}
export async function prepareStaffChange(input) {
    if (input.kind !== "employees" ||
        !(input.action === "reset" || (!input.id && input.action === "save")))
        return undefined;
    const parsed = newPassword.safeParse(input.data?.password);
    if (!parsed.success)
        throw new BadRequestException("اختر كلمة مرور للموظف بين 12 و128 حرفًا.");
    return hashPassword(parsed.data);
}
export async function changeTeam(tx, actor, input, plan, passwordHash) {
    const companyId = actor.companyId;
    const record = input.id ? { id: input.id, companyId } : undefined;
    const now = new Date();
    if (input.kind === "branches") {
        const old = record
            ? await tx.branch.findUnique({ where: { companyId_id: { ...record } } })
            : null;
        checkVersion(old, input);
        if (input.action === "reset")
            throw new BadRequestException("الطلب غير صالح.");
        const data = old && input.action === "toggle"
            ? { active: !old.active }
            : validate(branchSchema, input.data);
        if (!old &&
            (await tx.branch.count({ where: { companyId } })) >= plan.branchLimit)
            throw new ConflictException("بلغت الشركة الحد الأقصى للفروع في الباقة.");
        const row = old
            ? await tx.branch.update({
                where: { id: old.id },
                data: { ...data, updatedAt: now, version: { increment: 1 } },
            })
            : await tx.branch.create({
                data: { ...validate(branchSchema, input.data), companyId },
            });
        return {
            before: old && branchView(old),
            after: branchView(row),
            branch: row.id,
        };
    }
    const old = record ? await tx.employee.findFirst({ where: record }) : null;
    checkVersion(old, input);
    const editor = employeeSchema.extend({
        branch: z.uuid(),
        username: companyInput.shape.adminUsername,
    });
    let data;
    if (input.action === "reset")
        data = { passwordHash };
    else if (input.action === "toggle")
        data = { active: !old.active };
    else {
        const value = validate(editor, input.data);
        const branch = await tx.branch.findUnique({
            where: { companyId_id: { companyId, id: value.branch } },
            select: { active: true },
        });
        if (!branch || (!branch.active && old?.branchId !== value.branch))
            throw new BadRequestException("اختر نقطة توزيع نشطة في الشركة.");
        data = {
            fullName: value.name,
            username: value.username,
            branchId: value.branch,
            phone: value.phone,
            active: value.active,
        };
    }
    if (!old &&
        (await tx.employee.count({ where: { companyId } })) >= plan.employeeLimit)
        throw new ConflictException("بلغت الشركة الحد الأقصى للموظفين في الباقة.");
    const row = old
        ? await tx.employee.update({
            where: { id: old.id },
            data: { ...data, updatedAt: now, version: { increment: 1 } },
        })
        : await tx.employee.create({
            data: {
                companyId,
                passwordHash,
                fullName: String(data.fullName),
                username: String(data.username),
                branchId: String(data.branchId),
                phone: String(data.phone),
                active: Boolean(data.active),
            },
        });
    return {
        before: old && employeeView(old),
        after: employeeView(row),
        branch: row.branchId,
    };
}
export function managementAudit(actor, input, changed) {
    return {
        id: randomUUID(),
        name: input.action === "reset"
            ? "إعادة تعيين كلمة المرور"
            : input.action === "toggle"
                ? changed.after.active
                    ? "تفعيل"
                    : "تعطيل"
                : changed.before
                    ? "تعديل"
                    : "إضافة",
        kind: input.kind,
        entity: changed.after.id,
        actor: actor.id,
        device: input.device,
        role: "ADMIN",
        date: new Date().toISOString(),
        batch: "",
        branch: changed.branch,
        before: changed.before,
        after: changed.after,
    };
}
