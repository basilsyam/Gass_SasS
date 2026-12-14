import { ownerCredentials } from "../../src/api/platform.js";
import { Database } from "./database.js";
import { hashPassword } from "./security.js";
const parsed = ownerCredentials.safeParse({
    email: process.env.OWNER_EMAIL,
    password: process.env.OWNER_PASSWORD,
});
if (!parsed.success)
    throw new Error("Set OWNER_EMAIL and a 12–128 character OWNER_PASSWORD.");
const { email, password } = parsed.data;
const db = new Database();
try {
    await db.owner.create({
        data: { email, passwordHash: await hashPassword(password) },
    });
    console.log("Platform owner created.");
}
finally {
    await db.$disconnect();
}
