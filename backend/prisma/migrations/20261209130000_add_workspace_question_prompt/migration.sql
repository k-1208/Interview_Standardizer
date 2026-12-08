-- Per-workspace custom instructions for interview question generation (null = default).
ALTER TABLE "workspaces" ADD COLUMN "questionPrompt" TEXT;
ALTER TABLE "workspaces" ADD COLUMN "questionPromptUpdatedAt" TIMESTAMP(3);
