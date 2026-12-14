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
import "reflect-metadata";
import { Controller, Get, Module, ServiceUnavailableException, } from "@nestjs/common";
import { APP_GUARD, NestFactory } from "@nestjs/core";
import { ThrottlerGuard, ThrottlerModule } from "@nestjs/throttler";
import { CompanyController } from "./company.controller.js";
import { CompanySessions } from "./company-sessions.js";
import { Database } from "./database.js";
import { DistributionController } from "./distribution.controller.js";
import { PlatformController } from "./platform.controller.js";
import { origin } from "./security.js";
let HealthController = class HealthController {
    db;
    constructor(db) {
        this.db = db;
    }
    get() {
        return { ok: true };
    }
    async ready() {
        try {
            await this.db.distributionState.findFirst({
                select: { companyId: true },
            });
            return { ok: true };
        }
        catch {
            throw new ServiceUnavailableException("الخدمة غير جاهزة.");
        }
    }
};
__decorate([
    Get(),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", void 0)
], HealthController.prototype, "get", null);
__decorate([
    Get("ready"),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", Promise)
], HealthController.prototype, "ready", null);
HealthController = __decorate([
    Controller("health"),
    __metadata("design:paramtypes", [Database])
], HealthController);
let AppModule = class AppModule {
};
AppModule = __decorate([
    Module({
        imports: [
            ThrottlerModule.forRoot([
                {
                    ttl: 60_000,
                    limit: 300,
                    skipIf: (context) => !["login", "changePassword"].includes(context.getHandler().name),
                },
            ]),
        ],
        controllers: [
            HealthController,
            CompanyController,
            DistributionController,
            PlatformController,
        ],
        providers: [
            Database,
            CompanySessions,
            { provide: APP_GUARD, useClass: ThrottlerGuard },
        ],
    })
], AppModule);
origin();
if (!/^[a-f0-9]{64}$/i.test(process.env.GAS_SYNC_SECRET ?? ""))
    throw new Error("GAS_SYNC_SECRET must be a persistent 32-byte hexadecimal key.");
const app = await NestFactory.create(AppModule, {
    cors: false,
    bodyParser: false,
});
app.disable("x-powered-by");
if (process.env.TRUST_LOOPBACK_PROXY === "1")
    app.set("trust proxy", "loopback");
app.setGlobalPrefix("api/v1");
app.use((_req, res, next) => {
    res.set("Cache-Control", "no-store");
    res.set("X-Content-Type-Options", "nosniff");
    res.set("Referrer-Policy", "no-referrer");
    res.set("X-Frame-Options", "DENY");
    next();
});
app.useBodyParser("json", {
    limit: 32_000_000,
    type: (req) => req.url?.split("?")[0] === "/api/v1/admin/change" &&
        /^application\/json\b/i.test(req.headers["content-type"] ?? ""),
});
app.useBodyParser("json", { limit: 256_000 });
app.enableShutdownHooks();
await app.listen(Number(process.env.PORT ?? 4310), process.env.BIND_ADDRESS ?? "127.0.0.1");
