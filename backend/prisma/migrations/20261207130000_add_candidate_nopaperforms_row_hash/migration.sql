-- Fingerprint of the raw NoPaperForms row, used to skip re-reading written
-- answers for submitted applications that have not changed.
ALTER TABLE "candidates" ADD COLUMN "nopaperformsRowHash" CHAR(64);
