-- CreateTable
CREATE TABLE "HmrcConnection" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "secretData" BYTEA NOT NULL,
    "secretIv" BYTEA NOT NULL,
    "secretTag" BYTEA NOT NULL,
    "keyVersion" INTEGER NOT NULL DEFAULT 1,
    "scope" TEXT NOT NULL,
    "connectedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "HmrcConnection_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "HmrcEmployment" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "taxYear" TEXT NOT NULL,
    "employerPayeReference" TEXT NOT NULL,
    "employerName" TEXT,
    "payPence" INTEGER,
    "jobId" TEXT,
    "importedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "HmrcEmployment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "HmrcConnection_userId_key" ON "HmrcConnection"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "HmrcEmployment_userId_taxYear_employerPayeReference_key" ON "HmrcEmployment"("userId", "taxYear", "employerPayeReference");

-- AddForeignKey
ALTER TABLE "HmrcConnection" ADD CONSTRAINT "HmrcConnection_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HmrcEmployment" ADD CONSTRAINT "HmrcEmployment_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HmrcEmployment" ADD CONSTRAINT "HmrcEmployment_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "Job"("id") ON DELETE SET NULL ON UPDATE CASCADE;

