CREATE TYPE "ApplicationStatus" AS ENUM ('pending', 'completed');

ALTER TABLE "candidates"
    ADD COLUMN "nopaperformsFormId" INTEGER,
    ADD COLUMN "nopaperformsLeadId" VARCHAR(100),
    ADD COLUMN "nopaperformsHash" CHAR(64),
    ADD COLUMN "applicationStatus" "ApplicationStatus";

CREATE UNIQUE INDEX "candidates_nopaperforms_identity_key"
    ON "candidates"("workspaceId", "nopaperformsFormId", "nopaperformsLeadId");
