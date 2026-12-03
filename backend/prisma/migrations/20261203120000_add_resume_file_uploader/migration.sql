-- AlterTable
ALTER TABLE "resume_files" ADD COLUMN "uploadedById" INTEGER;

-- CreateIndex
CREATE INDEX "resume_files_uploadedById_idx" ON "resume_files"("uploadedById");

-- AddForeignKey
ALTER TABLE "resume_files" ADD CONSTRAINT "resume_files_uploadedById_fkey" FOREIGN KEY ("uploadedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
