-- CreateTable
CREATE TABLE "ShiftTask" (
    "id" TEXT NOT NULL,
    "jobId" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "atMins" INTEGER,
    "afterMins" INTEGER,
    "repeatMins" INTEGER,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ShiftTask_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ShiftTask_jobId_idx" ON "ShiftTask"("jobId");

-- AddForeignKey
ALTER TABLE "ShiftTask" ADD CONSTRAINT "ShiftTask_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "Job"("id") ON DELETE CASCADE ON UPDATE CASCADE;

