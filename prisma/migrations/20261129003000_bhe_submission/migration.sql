BEGIN;

CREATE TABLE "BheSubmission" (
  id UUID PRIMARY KEY REFERENCES "OfficeBoleta"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  "requestHash" TEXT NOT NULL CHECK ("requestHash" ~ '^[0-9a-f]{64}$'),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "dispatchedAt" TIMESTAMP(3),
  "responseAt" TIMESTAMP(3),
  "providerOutcome" TEXT,
  "providerRef" TEXT,
  "quotaRemaining" INTEGER,
  "quotaLimit" INTEGER,
  "pdfPayload" BYTEA CHECK (octet_length("pdfPayload") <= 3000000),
  "pdfRetryAt" TIMESTAMP(3),
  resolution TEXT,
  "resolvedAt" TIMESTAMP(3),
  "resolvedBy" TEXT
);
CREATE INDEX "BheSubmission_dispatchedAt_idx" ON "BheSubmission" ("dispatchedAt");
CREATE INDEX "BheSubmission_createdAt_idx" ON "BheSubmission" ("createdAt");
CREATE INDEX "BheSubmission_pdfRetryAt_idx" ON "BheSubmission" ("pdfRetryAt");

ALTER TABLE "BheSubmission" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON "BheSubmission" FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON "BheSubmission" TO notifica_runtime;
CREATE POLICY notifica_backend_access ON "BheSubmission" TO notifica_runtime USING (true) WITH CHECK (true);

COMMIT;
