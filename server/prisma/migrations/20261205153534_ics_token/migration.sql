-- CreateTable
CREATE TABLE "IcsToken" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "IcsToken_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "IcsToken_userId_key" ON "IcsToken"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "IcsToken_tokenHash_key" ON "IcsToken"("tokenHash");

-- AddForeignKey
ALTER TABLE "IcsToken" ADD CONSTRAINT "IcsToken_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
