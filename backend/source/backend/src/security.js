import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { BadRequestException, ForbiddenException } from "@nestjs/common";
import { passwordChange } from "../../src/validation.js";
const saltBytes = 16;
const hashBytes = 64;
const dummyHash = Buffer.alloc(saltBytes + hashBytes).toString("hex");
const scryptOptions = { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
const derive = (password, salt) => new Promise((resolve, reject) => {
    scrypt(password, salt, hashBytes, scryptOptions, (error, key) => {
        if (error)
            reject(error);
        else
            resolve(key);
    });
});
export async function hashPassword(password) {
    const salt = randomBytes(saltBytes);
    return Buffer.concat([salt, await derive(password, salt)]).toString("hex");
}
export async function verifyPassword(password, stored) {
    const bytes = Buffer.from(stored ?? dummyHash, "hex");
    const valid = timingSafeEqual(await derive(password, bytes.subarray(0, saltBytes)), bytes.subarray(saltBytes));
    return Boolean(stored && valid);
}
export async function replacementHash(body, stored) {
    const input = validate(passwordChange, body);
    if (!(await verifyPassword(input.currentPassword, stored ?? undefined)))
        throw new ForbiddenException("كلمة المرور الحالية غير صحيحة.");
    return hashPassword(input.newPassword);
}
export const token = () => randomBytes(32).toString("base64url");
export const tokenHash = (value) => createHash("sha256").update(value).digest("hex");
export const ownerCookie = { name: "gas_platform", path: "/api/v1/platform" };
export const companyCookie = { name: "gas_company_refresh", path: "/api/v1" };
export function validate(schema, input) {
    const result = schema.safeParse(input);
    if (!result.success) {
        // Only surface the application's localized validation messages.
        const messages = result.error.issues
            .map(issue => issue.message)
            .filter(message => /^\p{Script=Arabic}/u.test(message));
        throw new BadRequestException(messages[0] ?? "تعذر حفظ البيانات. راجع الحقول المطلوبة وصيغة القيم المدخلة.");
    }
    return result.data;
}
export function origin() {
    const value = process.env.APP_ORIGIN;
    if (!value)
        throw new Error("APP_ORIGIN is required.");
    const parsed = new URL(value);
    if (parsed.origin !== value ||
        (process.env.NODE_ENV === "production" && parsed.protocol !== "https:") ||
        (parsed.protocol !== "https:" &&
            !(parsed.protocol === "http:" &&
                ["localhost", "127.0.0.1", "[::1]"].includes(parsed.hostname))))
        throw new Error("APP_ORIGIN must be an HTTPS origin or an HTTP loopback origin.");
    return parsed;
}
export function requireOrigin(request) {
    if (request.get("origin") !== origin().origin)
        throw new ForbiddenException("مصدر الطلب غير مصرح به.");
}
export function getCookie(request, cookie) {
    return request.headers.cookie
        ?.split(";")
        .map((value) => value.trim())
        .find((value) => value.startsWith(cookie.name + "="))
        ?.slice(cookie.name.length + 1);
}
export function writeCookie(response, cookie, value, maxAge) {
    response.cookie(cookie.name, value, {
        path: cookie.path,
        httpOnly: true,
        sameSite: "strict",
        secure: origin().protocol === "https:",
        maxAge,
    });
}
