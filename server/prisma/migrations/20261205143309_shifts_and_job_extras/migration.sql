-- CreateEnum
CREATE TYPE "ShiftSource" AS ENUM ('MANUAL', 'SHIFT_MODE');

-- AlterTable
ALTER TABLE "Job" ADD COLUMN     "bankHolidayMultiplierBp" INTEGER,
ADD COLUMN     "nightEndMins" INTEGER,
ADD COLUMN     "nightMultiplierBp" INTEGER,
ADD COLUMN     "nightStartMins" INTEGER,
ADD COLUMN     "overtimeAfterMins" INTEGER,
ADD COLUMN     "overtimeMultiplierBp" INTEGER,
ADD COLUMN     "sundayMultiplierBp" INTEGER;

-- CreateTable
CREATE TABLE "Shift" (
    "id" TEXT NOT NULL,
    "jobId" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "startMins" INTEGER NOT NULL,
    "endMins" INTEGER NOT NULL,
    "breakMins" INTEGER NOT NULL DEFAULT 0,
    "notes" TEXT,
    "source" "ShiftSource" NOT NULL DEFAULT 'MANUAL',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Shift_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Shift_jobId_date_idx" ON "Shift"("jobId", "date");

-- AddForeignKey
ALTER TABLE "Shift" ADD CONSTRAINT "Shift_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "Job"("id") ON DELETE CASCADE ON UPDATE CASCADE;
