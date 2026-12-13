-- AlterTable
ALTER TABLE "Branch" ADD COLUMN     "active" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "address" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "phone" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "version" INTEGER NOT NULL DEFAULT 1;

-- AlterTable
ALTER TABLE "CompanySession" ADD COLUMN     "branchVersion" INTEGER,
ADD COLUMN     "employeeId" UUID,
ADD COLUMN     "employeeVersion" INTEGER,
ALTER COLUMN "adminId" DROP NOT NULL;

-- AlterTable
ALTER TABLE "Employee" ADD COLUMN     "active" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "passwordHash" TEXT,
ADD COLUMN     "phone" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "version" INTEGER NOT NULL DEFAULT 1;

-- CreateTable
CREATE TABLE "DistributionState" (
    "companyId" UUID NOT NULL,
    "data" JSONB NOT NULL,

    CONSTRAINT "DistributionState_pkey" PRIMARY KEY ("companyId")
);

-- CreateTable
CREATE TABLE "DistributionReceipt" (
    "companyId" UUID NOT NULL,
    "actorScope" TEXT NOT NULL,
    "key" UUID NOT NULL,
    "fingerprint" TEXT NOT NULL,
    "result" JSONB NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DistributionReceipt_pkey" PRIMARY KEY ("companyId","actorScope","key")
);

-- CreateTable
CREATE TABLE "DistributionPhoto" (
    "companyId" UUID NOT NULL,
    "id" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "accepted" BOOLEAN NOT NULL DEFAULT false,
    "bytes" BYTEA NOT NULL,

    CONSTRAINT "DistributionPhoto_pkey" PRIMARY KEY ("companyId","id")
);

-- CreateIndex
CREATE INDEX "CompanySession_employeeId_idx" ON "CompanySession"("employeeId");

-- AddForeignKey
ALTER TABLE "CompanySession" ADD CONSTRAINT "CompanySession_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DistributionState" ADD CONSTRAINT "DistributionState_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DistributionReceipt" ADD CONSTRAINT "DistributionReceipt_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DistributionPhoto" ADD CONSTRAINT "DistributionPhoto_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CompanySession" ADD CONSTRAINT "CompanySession_one_account" CHECK (("adminId" IS NOT NULL AND "employeeId" IS NULL AND "employeeVersion" IS NULL AND "branchVersion" IS NULL) OR ("adminId" IS NULL AND "employeeId" IS NOT NULL AND "employeeVersion" > 0 AND "branchVersion" > 0));
