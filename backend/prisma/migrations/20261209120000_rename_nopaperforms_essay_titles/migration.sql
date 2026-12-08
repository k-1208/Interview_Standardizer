-- NoPaperForms written responses get topic titles (see writtenFields in
-- src/utils/nopaperformsApplication.ts). Unchanged applications are not
-- re-saved by the sync, so rename the stored rows here.
UPDATE "essays" SET "title" = 'Motivation essay' WHERE "title" = 'Written application response';
UPDATE "essays" SET "title" = 'Anything else' WHERE "title" = 'Additional information';
