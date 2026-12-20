-- AlterEnum
ALTER TYPE "ApiKeyProvider" ADD VALUE 'openai';

-- CreateEnum
CREATE TYPE "AiProvider" AS ENUM ('gemini', 'openai');

-- AlterTable
ALTER TABLE "workspaces" ADD COLUMN "aiProvider" "AiProvider";
