-- CreateEnum
CREATE TYPE "PayslipStatus" AS ENUM ('DRAFT', 'CONFIRMED');

-- CreateTable
CREATE TABLE "Payslip" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "jobId" TEXT NOT NULL,
    "status" "PayslipStatus" NOT NULL DEFAULT 'DRAFT',
    "fileName" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "fileSize" INTEGER NOT NULL,
    "fileData" BYTEA NOT NULL,
    "fileIv" BYTEA NOT NULL,
    "fileTag" BYTEA NOT NULL,
    "keyVersion" INTEGER NOT NULL DEFAULT 1,
    "payDate" DATE,
    "periodStart" DATE,
    "periodEnd" DATE,
    "paidMinutes" INTEGER,
    "grossPence" INTEGER,
    "taxPence" INTEGER,
    "niPence" INTEGER,
    "pensionPence" INTEGER,
    "employerPensionPence" INTEGER,
    "otherDeductionsPence" INTEGER,
    "netPence" INTEGER,
    "ytdGrossPence" INTEGER,
    "ytdTaxPence" INTEGER,
    "ytdNiPence" INTEGER,
    "quotes" JSONB NOT NULL DEFAULT '{}',
    "readBy" TEXT NOT NULL,
    "readError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "confirmedAt" TIMESTAMP(3),

    CONSTRAINT "Payslip_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Payslip_userId_payDate_idx" ON "Payslip"("userId", "payDate");

-- CreateIndex
CREATE INDEX "Payslip_jobId_idx" ON "Payslip"("jobId");

-- AddForeignKey
ALTER TABLE "Payslip" ADD CONSTRAINT "Payslip_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payslip" ADD CONSTRAINT "Payslip_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "Job"("id") ON DELETE CASCADE ON UPDATE CASCADE;
