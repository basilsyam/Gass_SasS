import { z } from "zod";
import { newPassword } from "../validation.js";
export const ownerCredentials = z.object({
    email: z
        .email()
        .max(254)
        .transform((value) => value.toLowerCase()),
    password: z.string().min(12).max(128),
});
export const planInput = z.object({
    name: z.string().trim().min(1).max(80),
    priceAgorot: z.number().int().positive().max(100_000_000),
    durationDays: z.number().int().min(1).max(366),
    branchLimit: z.number().int().min(1).max(1_000),
    employeeLimit: z.number().int().min(1).max(10_000),
});
export const companyInput = z.object({
    name: z.string().trim().min(1).max(120),
    slug: z
        .string()
        .trim()
        .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
        .min(2)
        .max(60),
    adminUsername: z
        .string()
        .trim()
        .regex(/^[a-zA-Z0-9_.-]{3,64}$/)
        .transform((value) => value.toLowerCase()),
    adminName: z.string().trim().min(1).max(120),
    adminPassword: newPassword,
});
export const renewalInput = z.object({
    key: z.uuid(),
    companyId: z.uuid(),
    planId: z.uuid(),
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
    name: z.string().trim().min(1).max(120),
});
export const employeeInput = z.object({
    fullName: z.string().trim().min(1).max(120),
    username: companyInput.shape.adminUsername,
    branchId: z.uuid(),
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
