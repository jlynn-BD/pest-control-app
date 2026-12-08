-- CreateTable
CREATE TABLE "StorageUsage" (
    "id" TEXT NOT NULL,
    "totalBytes" BIGINT NOT NULL DEFAULT 0,
    "objectCount" INTEGER NOT NULL DEFAULT 0,
    "warnedAt80" TIMESTAMP(3),
    "warnedAt100" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StorageUsage_pkey" PRIMARY KEY ("id")
);
