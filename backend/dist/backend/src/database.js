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
import { Injectable } from "@nestjs/common";
import { PrismaPg } from "@prisma/adapter-pg";
import { Prisma, PrismaClient } from "./generated/client.js";
let Database = class Database extends PrismaClient {
    constructor() {
        const connectionString = process.env.DATABASE_URL;
        if (!connectionString)
            throw new Error("DATABASE_URL is required.");
        super({ adapter: new PrismaPg({ connectionString, max: 10 }) });
    }
    async onModuleDestroy() {
        await this.$disconnect();
    }
    async serializable(work, additionalRetryCodes = []) {
        for (let attempt = 0;; attempt++) {
            try {
                return await this.$transaction(work, {
                    isolationLevel: "Serializable",
                });
            }
            catch (error) {
                if (attempt >= 3 ||
                    (!writeConflict(error) &&
                        !databaseError(error, ...additionalRetryCodes)))
                    throw error;
            }
        }
    }
};
Database = __decorate([
    Injectable(),
    __metadata("design:paramtypes", [])
], Database);
export { Database };
export const databaseError = (error, ...codes) => error instanceof Prisma.PrismaClientKnownRequestError &&
    codes.includes(error.code);
function writeConflict(error) {
    if (databaseError(error, "P2034"))
        return true;
    if (!(error instanceof Error) || error.name !== "DriverAdapterError")
        return false;
    const cause = error.cause;
    return Boolean(cause &&
        typeof cause === "object" &&
        "originalCode" in cause &&
        ["40001", "40P01"].includes(String(cause.originalCode)));
}
