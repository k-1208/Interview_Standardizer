CREATE TABLE "nopaperforms_imports" (
    "workspaceId" INTEGER NOT NULL,
    "runId" UUID NOT NULL,
    "statusFilter" VARCHAR(10) NOT NULL,
    "nextToken" TEXT,
    "cursorHashes" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "restarted" BOOLEAN NOT NULL DEFAULT false,
    "completedAt" TIMESTAMP(3),
    "pages" INTEGER NOT NULL DEFAULT 0,
    "fetched" INTEGER NOT NULL DEFAULT 0,
    "created" INTEGER NOT NULL DEFAULT 0,
    "updated" INTEGER NOT NULL DEFAULT 0,
    "unchanged" INTEGER NOT NULL DEFAULT 0,
    "skipped" INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT "nopaperforms_imports_pkey" PRIMARY KEY ("workspaceId"),
    CONSTRAINT "nopaperforms_imports_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
