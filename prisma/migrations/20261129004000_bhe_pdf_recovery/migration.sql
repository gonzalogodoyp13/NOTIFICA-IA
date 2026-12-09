BEGIN;
CREATE TABLE "BhePdfFetch" (
  id UUID PRIMARY KEY,
  "submissionId" UUID NOT NULL REFERENCES "BheSubmission"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  "calledAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "responseAt" TIMESTAMP(3),
  succeeded BOOLEAN,
  "quotaRemaining" INTEGER,
  "quotaLimit" INTEGER
);
CREATE INDEX "BhePdfFetch_calledAt_idx" ON "BhePdfFetch" ("calledAt");
CREATE INDEX "BhePdfFetch_submissionId_calledAt_idx" ON "BhePdfFetch" ("submissionId", "calledAt");
ALTER TABLE "BhePdfFetch" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON "BhePdfFetch" FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON "BhePdfFetch" TO notifica_runtime;
CREATE POLICY notifica_backend_access ON "BhePdfFetch" TO notifica_runtime USING (true) WITH CHECK (true);
COMMIT;
