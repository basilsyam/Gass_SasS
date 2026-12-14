import { z } from "zod";
export const digits = (s) => s.replace(/[٠-٩۰-۹]/g, (c) => String(c.charCodeAt(0) & 15)).trim();
const required = z.string().trim().min(1, "هذا الحقل مطلوب");
const amount = z
    .string()
    .transform((s) => digits(s).replace("٫", "."))
    .pipe(z
    .string()
    .regex(/^\d{1,10}(\.\d{1,2})?$/, "أدخل مبلغًا صحيحًا بمنزلتين عشريتين كحد أقصى"))
    .transform((s) => Math.round(Number(s) * 100));
export const batchSchema = z.object({
    name: required,
    ref: z.string().trim(),
    date: z.iso.date("تاريخ غير صالح"),
    weight: z
        .string()
        .transform((s) => digits(s).replace("٫", "."))
        .pipe(z.string().regex(/^\d+(\.\d+)?$/, "وزن غير صالح"))
        .transform(Number)
        .pipe(z.number().positive("أدخل وزنًا أكبر من صفر")),
    cost: amount,
    price: amount.refine((n) => n > 0, "أدخل سعرًا أكبر من صفر"),
});
export const branchSchema = z.object({
    name: required,
    address: required,
    phone: z
        .string()
        .transform(digits)
        .refine((s) => !s || /^\+?[\d -]{7,20}$/.test(s), "تحقق من رقم الهاتف"),
    active: z.boolean(),
});
export const employeeSchema = branchSchema
    .omit({ address: true })
    .extend({ username: required, branch: required });
export const newPassword = z
    .string("أدخل كلمة مرور من 12 إلى 128 خانة.")
    .min(12, "كلمة المرور قصيرة. أدخل 12 خانة على الأقل من حروف أو أرقام أو رموز.")
    .max(128, "كلمة المرور طويلة. الحد الأقصى 128 خانة.")
    .refine((value) => value.trim().length > 0, "لا يمكن أن تتكوّن كلمة المرور من مسافات فقط.");
export const passwordChange = z
    .object({
    currentPassword: z.string().min(1, "أدخل كلمة المرور الحالية.").max(128, "كلمة المرور الحالية تتجاوز 128 خانة."),
    newPassword,
})
    .refine((data) => data.currentPassword !== data.newPassword, {
    message: "اختر كلمة مرور مختلفة عن الحالية",
    path: ["newPassword"],
});
export const password = z
    .object({
    password: newPassword,
    confirm: z.string(),
})
    .refine((x) => x.password === x.confirm, {
    path: ["confirm"],
    message: "كلمتا المرور غير متطابقتين",
});
export const maxMembers = 50_000;
export const member = z.object({
    line: z.number().int(),
    code: z.string(),
    name: z.string(),
    id: z.string(),
    phone: z.string(),
    sheetDate: z.string().trim().min(1).max(64).optional(),
    cylinderSize: z.string().trim().min(1).max(64).optional(),
}).refine(row => (row.sheetDate === undefined) === (row.cylinderSize === undefined),
    "تاريخ الكشف وحجم الأسطوانة مطلوبان معًا.");
export function validate(rows) {
    const ids = new Map(), codes = new Map();
    const clean = rows.map((r) => ({
        ...r,
        name: r.name.trim(),
        id: digits(r.id),
        code: digits(r.code),
        phone: digits(r.phone),
    }));
    for (const r of clean) {
        ids.set(r.id, (ids.get(r.id) || 0) + 1);
        codes.set(r.code, (codes.get(r.code) || 0) + 1);
    }
    return clean.map((r) => ({
        ...r,
        duplicate: !!r.id && ids.get(r.id) > 1,
        errors: [
            !/^\d{9}$/.test(r.id) && "الهوية تسعة أرقام",
            r.id && ids.get(r.id) > 1 && "هوية مكررة",
            !r.name && "الاسم مفقود",
            !r.code && "الرمز مفقود",
            r.code && codes.get(r.code) > 1 && "رمز مكرر",
            !/^(\+|00)?\d{8,15}$/.test(r.phone.replace(/[\s()-]/g, "")) &&
                "الجوال مفقود أو غير صالح",
        ]
            .filter(Boolean)
            .join("، "),
    }));
}
