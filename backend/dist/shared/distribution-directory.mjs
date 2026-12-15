import { randomUUID as uid, createHash, scryptSync } from "node:crypto";
import { z } from "zod";
import { batchSchema, branchSchema, employeeSchema, member, maxMembers, newPassword, validate, } from "../src/validation.js";
import { financial } from "./distribution-operations.mjs";
const now = () => new Date().toISOString();
function fail(message = "الطلب غير صالح", status = 400) {
    throw Object.assign(new Error(message), { publicMessage: message, status });
}
function hash(pass, salt = uid()) {
    return salt + ":" + scryptSync(pass, salt, 32).toString("hex");
}
const clean = (r) => Object.fromEntries(Object.entries(r).filter(([k]) => k !== "secret"));
const status = (x) => (x.active ? "مفتوح" : "مغلق");
function summary(db, batch, branch = "") {
    const counts = [0, 0, 0], recent = [];
    for (const r of db.people) {
        const op = db.ops[r.key];
        if ((batch && r.batch !== batch) || (branch && op?.branch !== branch))
            continue;
        counts[!op ? 0 : op.status === "EMPTY_COLLECTED" ? 1 : 2]++;
        if (op)
            recent.push({
                time: op.delivered || op.info.arrival,
                availability: "OWN_BRANCH_OPERATION",
                ...r,
                status: op.status,
                branch: db.branches.find((x) => x.id === op.branch).name,
            });
    }
    return {
        counts,
        recent: recent.sort((a, b) => b.time.localeCompare(a.time)).slice(0, 5),
        money: financial(db, batch, branch).map((n) => n / 100),
    };
}
export function page(rows, q) {
    const size = [20, 25, 50, 100].includes(+q.size) ? +q.size : 25, start = Math.max(0, Number(q.page) || 0) * size;
    return { total: rows.length, rows: rows.slice(start, start + size) };
}
export function manage(db, user, p) {
    const { kind, action, id, data = {}, key } = p;
    if (!["branches", "employees", "batches"].includes(kind))
        fail();
    const fingerprint = createHash("sha256")
        .update(JSON.stringify(p))
        .digest("hex");
    if (!key || !z.uuid().safeParse(key).success)
        fail();
    if (db.requests[key]) {
        if (db.requests[key].fingerprint !== fingerprint)
            fail("تغير الطلب، أعد فتح النموذج");
        return db.requests[key].result;
    }
    const rows = db[kind], old = rows.find((x) => x.id === id);
    if (id && (!old || old.version !== p.version))
        fail("تغير السجل، أعد تحميل الصفحة", 409);
    if (old && kind === "employees" && !old.branch)
        fail();
    const before = old ? clean(old) : null;
    let item = old || { id: uid(), version: 0, date: now() }, event = old ? "تعديل" : "إضافة";
    if (action === "reset" && kind === "employees" && old) {
        if (!newPassword.safeParse(data.password).success)
            fail();
        item.secret = hash(data.password);
        event = "إعادة تعيين كلمة المرور";
    }
    else if (action === "toggle" && old) {
        item.active = !item.active;
        event =
            kind === "batches"
                ? item.active
                    ? "إعادة فتح"
                    : "إغلاق"
                : item.active
                    ? "تفعيل"
                    : "تعطيل";
    }
    else if (action === "save") {
        if (kind === "batches") {
            const values = batchSchema.parse(data);
            if (!old) {
                const profile = data.sheetMapping && z.array(z.object({
                    label: z.string().min(1).max(255).refine(s => !/^(?:الحال[ةه]|حال[ةه]|status)$/iu.test(s.trim())),
                    role: z.enum(["code", "id", "phone", "name", "extra", "sheetDate", "cylinderSize"]),
                })).min(1).max(256).parse(data.sheetMapping);
                if (profile) {
                    const roles = profile.map(c => c.role).filter(role => role !== "extra");
                    if (!["code", "id", "phone", "name"].every(role => roles.includes(role)) ||
                        new Set(roles).size !== roles.length || p.rows.some(row => row.cells?.length !== profile.length))
                        fail("تحقق من ربط الأعمدة وعدد الخانات");
                }
                const checked = validate(member.array().min(1).max(maxMembers).parse(p.rows));
                if (checked.some((r) => r.errors))
                    fail("صحح صفوف الكشف أولًا");
                const signature = createHash("sha256")
                    .update(JSON.stringify([
                    values.date,
                    checked.map((r) => [r.id, r.code]).sort(),
                ]))
                    .digest("hex");
                if (rows.some((x) => x.signature === signature))
                    fail("سبق استيراد هذا الكشف في التاريخ نفسه");
                Object.assign(item, { active: true, imported: true, signature });
                if (profile)
                    item.sheetMapping = profile;
                for (const { name, id, code, phone, sheetDate, cylinderSize, cells } of checked) {
                    const person = { key: uid(), batch: item.id, name, id, code, phone };
                    if (profile)
                        person.cells = cells;
                    if (sheetDate !== undefined)
                        person.sheetDate = sheetDate;
                    if (cylinderSize !== undefined)
                        person.cylinderSize = cylinderSize;
                    db.people.push(person);
                }
                event = "إنشاء كشف واستيراد Excel";
            }
            Object.assign(item, values);
        }
        else if (kind === "branches") {
            const v = branchSchema.parse(data);
            if (rows.some((x) => x !== old && x.name === v.name))
                fail("اسم النقطة مستخدم");
            Object.assign(item, v);
        }
        else {
            const v = employeeSchema.parse(data);
            if (rows.some((x) => x !== old && x.username.toLowerCase() === v.username.toLowerCase()))
                fail("اسم المستخدم مستخدم بالفعل");
            if (!db.branches.some((x) => x.id === v.branch && (x.active || old?.branch === v.branch)))
                fail("اختر نقطة نشطة");
            if (!old) {
                if (!newPassword.safeParse(data.password).success)
                    fail();
                item.secret = hash(data.password);
            }
            if (old && old.branch !== v.branch)
                event = "نقل موظف";
            Object.assign(item, v);
        }
    }
    else
        fail();
    if (!old) {
        item.createdAt = now();
        item.createdBy = user.id;
    }
    item.version++;
    item.updatedAt = now();
    if (!old)
        rows.unshift(item);
    db.audit.unshift({
        id: uid(),
        name: event,
        kind,
        entity: item.id,
        actor: user.id,
        device: p.device || "محلي",
        role: "ADMIN",
        date: now(),
        batch: kind === "batches" ? item.id : "",
        branch: kind === "branches" ? item.id : item.branch || "",
        before,
        after: clean(item),
    });
    const result = { id: item.id };
    db.requests[key] = { fingerprint, result };
    return result;
}
export function readDirectory(db, u, path, q) {
    const admin = !u.branch;
    const b = db.branches.find((branch) => branch.id === u.branch);
    const send = (value) => value;
    if (path === "/availability" && !admin) {
        const batch = db.batches.find((x) => x.id === q.batch), member = db.people.find((x) => x.batch === q.batch && x.key === q.member);
        if (!batch || !member)
            fail();
        return send({
            available: batch.active && !db.ops[member.key],
            version: batch.version,
        });
    }
    if (path === "/catalog")
        return send({
            sheetMappings: admin ? db.batches.filter(batch => batch.sheetMapping).map(batch => batch.sheetMapping) : [],
            name: u.name,
            transferOptions: db.transferOptions,
            branch: b?.name || "",
            branches: admin ? db.branches.map((x) => x.name) : [b.name],
            options: admin
                ? db.branches.map(({ id, name, active }) => ({
                    id,
                    name,
                    active,
                }))
                : [],
            batches: db.batches.map(({ id, name, weight, price, active, ref, date }) => ({
                id,
                name,
                weight,
                price: price / 100,
                status: status({ active }),
                ref,
                date,
            })),
        });
    const branch = db.branches.find((x) => x.name === q.branch)?.id;
    if (q.branch && !branch && path === "/admin/summary")
        fail("نقطة غير متاحة");
    if (path === "/beneficiaries") {
        if (q.branch && (!admin || !branch))
            fail("غير مصرح", 403);
        const labels = db.batches.find(batch => batch.id === q.batch)?.sheetMapping?.map(column => column.label);
        const rows = db.people
            .filter((r) => r.batch === q.batch &&
            [r.name, r.id, r.code, r.phone].some((x) => x.includes(q.q || "")))
            .map((r) => {
            if (labels && r.cells)
                r = { ...r, labels };
            const op = db.ops[r.key];
            if (op && !admin && op.branch !== u.branch)
                return {
                    ...r,
                    availability: "UNAVAILABLE_OTHER_BRANCH",
                    branch: "",
                };
            return {
                ...r,
                availability: op ? "OWN_BRANCH_OPERATION" : "AVAILABLE",
                branch: op?.branch || "",
                status: op?.status || "PENDING_INTAKE",
            };
        })
            .filter((r) => (!branch || r.branch === branch) &&
            (!q.status || q.status === r.status) &&
            (!q.operations || r.branch));
        if (q.sort !== "sheet")
            rows.sort((a, b) => a.name.localeCompare(b.name, "ar"));
        if (q.desc === "true")
            rows.reverse();
        return send(page(rows, q));
    }
    if (!admin)
        fail("غير مصرح", 403);
    if (path === "/admin/summary")
        return send(summary(db, q.batch, branch));
    if (path === "/admin/list" &&
        ["employees", "branches", "batches", "audit"].includes(q.kind)) {
        const rows = db[q.kind]
            .filter((x) => (q.kind !== "employees" || x.branch) &&
            (!q.id || x.id === q.id) &&
            (q.kind !== "audit" || !q.batch || !x.batch || x.batch === q.batch) &&
            (!q.branch || x.branch === q.branch) &&
            (!q.active || String(x.active) === q.active) &&
            (!q.from || x.date >= q.from) &&
            (!q.to || x.date <= q.to + "T23:59:59Z") &&
            [
                x.name,
                x.ref,
                x.username,
                x.phone,
                x.actor,
                x.kind,
                x.batch,
                x.branch,
                x.device,
                x.entity,
            ].some((v) => v?.toLowerCase().includes((q.q || "").toLowerCase())))
            .map((x) => {
            const item = clean(x);
            if (["branches", "batches"].includes(q.kind)) {
                item.debt =
                    q.kind === "branches"
                        ? financial(db, q.batch, x.id)[3]
                        : financial(db, x.id, "")[3];
                item.conflicts = db.conflicts.filter((c) => !c.resolved &&
                    (q.kind === "branches" ? c.branch === x.id : c.batch === x.id)).length;
            }
            if (q.kind === "branches")
                Object.assign(item, {
                    counts: summary(db, q.batch, x.id).counts,
                    all: summary(db, "", x.id).counts,
                    staff: db.employees
                        .filter((e) => e.branch === x.id)
                        .map((e) => e.name + (e.active ? "" : " (معطل)")),
                });
            if (q.kind === "batches")
                item.counts = summary(db, x.id).counts;
            return item;
        });
        if (q.sort)
            rows.sort((a, b) => String(a[q.sort]).localeCompare(String(b[q.sort]), "ar", {
                numeric: true,
            }));
        if (q.desc === "true")
            rows.reverse();
        return send({
            ...page(rows, q),
            totals: q.kind === "batches"
                ? [
                    rows.filter((x) => x.active).length,
                    rows.filter((x) => !x.active).length,
                    ...[0, 1, 2].map((i) => rows.reduce((n, x) => n + x.counts[i], 0)),
                ]
                : [],
        });
    }
    fail();
}
