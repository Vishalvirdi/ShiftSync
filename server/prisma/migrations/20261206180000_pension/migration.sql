-- CreateTable
CREATE TABLE "PensionScheme" (
    "id" TEXT NOT NULL,
    "jobId" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "websiteUrl" TEXT,
    "employerPercentBp" INTEGER NOT NULL DEFAULT 300,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PensionScheme_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PensionContribution" (
    "id" TEXT NOT NULL,
    "payslipId" TEXT NOT NULL,
    "jobId" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "employeePence" INTEGER NOT NULL,
    "employerPence" INTEGER NOT NULL,
    "reliefPence" INTEGER NOT NULL,

    CONSTRAINT "PensionContribution_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PotValue" (
    "id" TEXT NOT NULL,
    "schemeId" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "valuePence" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PotValue_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PensionScheme_jobId_key" ON "PensionScheme"("jobId");

-- CreateIndex
CREATE UNIQUE INDEX "PensionContribution_payslipId_key" ON "PensionContribution"("payslipId");

-- CreateIndex
CREATE INDEX "PensionContribution_jobId_date_idx" ON "PensionContribution"("jobId", "date");

-- CreateIndex
CREATE UNIQUE INDEX "PotValue_schemeId_date_key" ON "PotValue"("schemeId", "date");

-- AddForeignKey
ALTER TABLE "PensionScheme" ADD CONSTRAINT "PensionScheme_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "Job"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PensionContribution" ADD CONSTRAINT "PensionContribution_payslipId_fkey" FOREIGN KEY ("payslipId") REFERENCES "Payslip"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PensionContribution" ADD CONSTRAINT "PensionContribution_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "Job"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PotValue" ADD CONSTRAINT "PotValue_schemeId_fkey" FOREIGN KEY ("schemeId") REFERENCES "PensionScheme"("id") ON DELETE CASCADE ON UPDATE CASCADE;

