-- Bumped when a password changes, so sign-in cookies issued before stop working.
ALTER TABLE "User" ADD COLUMN "sessionVersion" INTEGER NOT NULL DEFAULT 0;
