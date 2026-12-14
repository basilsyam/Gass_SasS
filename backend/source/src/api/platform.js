import { z } from "zod";
import { newPassword } from "../validation.js";
const displayName = (label, limit = 120) => z.string().trim()
    .min(1, `أدخل ${label}.`)
    .max(limit, `الحد الأقصى لحقل ${label} هو ${limit} خانة.`);
const planLimit = (label, max) => {
    const message = `أدخل ${label} كعدد صحيح من 1 إلى ${max}.`;
    return z.number(message).int(message).min(1, message).max(max, message);
};
export const ownerCredentials = z.object({
    email: z
        .email("أدخل بريدًا إلكترونيًا صحيحًا لحساب المالك.")
        .max(254, "البريد الإلكتروني يتجاوز 254 خانة.")
        .transform((value) => value.toLowerCase()),
    password: z.string().min(12, "أدخل كلمة مرور المالك من 12 خانة على الأقل.").max(128, "كلمة المرور تتجاوز 128 خانة."),
});
export const planInput = z.object({
    name: displayName("اسم الباقة", 80),
    priceAgorot: z.number().int().min(1, "أدخل سعرًا أكبر من صفر.").max(100_000_000, "الحد الأعلى لسعر الباقة مليون شيكل."),
    durationDays: planLimit("مدة الباقة بالأيام", 366),
    branchLimit: planLimit("حد الفروع", 1_000),
    employeeLimit: planLimit("حد الموظفين", 10_000),
});
export const companyInput = z.object({
    name: displayName("اسم الشركة"),
    slug: z
        .string()
        .trim()
        .min(2, "معرّف الشركة يحتاج إلى خانتين على الأقل.")
        .max(60, "معرّف الشركة يتجاوز 60 خانة.")
        .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "اكتب معرّف الشركة بحروف إنجليزية صغيرة أو أرقام، ويمكن الفصل بشرطة مثل gas-company."),
    adminUsername: z
        .string()
        .trim()
        .regex(/^[a-zA-Z0-9_.-]{3,64}$/, "اسم المستخدم من 3 إلى 64 خانة. استخدم حروفًا إنجليزية أو أرقامًا أو نقطة أو شرطة أو شرطة سفلية.")
        .transform((value) => value.toLowerCase()),
    adminName: displayName("اسم مدير الشركة"),
    adminPassword: newPassword,
});
export const renewalInput = z.object({
    key: z.uuid(),
    companyId: z.uuid(),
    planId: z.uuid("اختر باقة من القائمة."),
    version: z.number().int().nonnegative(),
    method: z.enum(["CASH", "BANK_TRANSFER"]),
    reference: z.string().trim().max(100),
});
export const planResponse = planInput.extend({ id: z.uuid() });
export const companyResponse = z.object({
    id: z.uuid(),
    name: z.string(),
    slug: z.string(),
    adminUsername: z.string(),
    createdAt: z.iso.datetime(),
    branches: z.number().int().nonnegative(),
    employees: z.number().int().nonnegative(),
    subscription: z
        .object({
        plan: planResponse,
        version: z.number().int().positive(),
        endsAt: z.iso.datetime(),
        active: z.boolean(),
    })
        .nullable(),
});
export const renewalResponse = z.object({
    key: z.uuid(),
    companyId: z.uuid(),
    planId: z.uuid(),
    amountAgorot: z.number().int().positive(),
    method: renewalInput.shape.method,
    reference: z.string(),
    startsAt: z.iso.datetime(),
    endsAt: z.iso.datetime(),
    recordedAt: z.iso.datetime(),
    version: z.number().int().positive(),
});
export const overviewResponse = z.object({
    companies: z.array(companyResponse),
    total: z.number().int().nonnegative(),
    active: z.number().int().nonnegative(),
    renewing: z.number().int().nonnegative(),
    matched: z.number().int().nonnegative(),
    plans: z.array(planResponse),
});
export const companyPage = z.object({
    q: z.string().trim().max(100).default(""),
    page: z.coerce.number().int().nonnegative().max(100_000).default(0),
});
export const branchInput = z.object({
    name: displayName("اسم الفرع"),
});
export const employeeInput = z.object({
    fullName: displayName("اسم الموظف"),
    username: companyInput.shape.adminUsername,
    branchId: z.uuid("اختر فرعًا للموظف."),
    password: newPassword.optional(),
});
export const branchResponse = branchInput.extend({ id: z.uuid() });
export const employeeResponse = employeeInput
    .omit({ password: true })
    .extend({ id: z.uuid() });
export const tenantOverview = z.object({
    name: z.string(),
    slug: companyInput.shape.slug,
    plan: planResponse,
    endsAt: z.iso.datetime(),
    branches: z.array(branchResponse.extend({ active: z.boolean() })),
    employees: z.array(employeeResponse.extend({ active: z.boolean() })),
});
