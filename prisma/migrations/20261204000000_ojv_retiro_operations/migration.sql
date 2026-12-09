BEGIN;

CREATE TYPE public."OjvRetiroStage" AS ENUM (
    'PREPARED', 'DISPATCHED', 'ACKNOWLEDGED', 'VERIFIED', 'REJECTED', 'UNCERTAIN', 'CANCELLED'
);

CREATE TABLE public."ojv_retiro_operations" (
    "id" UUID PRIMARY KEY,
    "officeId" INTEGER NOT NULL,
    "actorId" TEXT NOT NULL,
    "receptor" TEXT NOT NULL,
    "mode" TEXT NOT NULL,
    "stage" public."OjvRetiroStage" NOT NULL DEFAULT 'PREPARED',
    "digest" TEXT NOT NULL,
    "contextHash" TEXT NOT NULL,
    "snapshot" JSONB NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ojv_retiro_operations_actorId_officeId_fkey"
        FOREIGN KEY ("actorId", "officeId") REFERENCES public."users" ("id", "officeId")
        ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE TABLE public."ojv_retiro_events" (
    "operationId" UUID NOT NULL REFERENCES public."ojv_retiro_operations" ("id")
        ON DELETE RESTRICT ON UPDATE CASCADE,
    "stage" public."OjvRetiroStage" NOT NULL,
    "evidence" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY ("operationId", "stage")
);

CREATE TABLE public."ojv_retiro_simulation_receipts" (
    "operationId" UUID PRIMARY KEY REFERENCES public."ojv_retiro_operations" ("id")
        ON DELETE RESTRICT ON UPDATE CASCADE,
    "reference" UUID NOT NULL UNIQUE,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX "ojv_retiro_operations_officeId_actorId_createdAt_idx"
    ON public."ojv_retiro_operations" ("officeId", "actorId", "createdAt");

CREATE UNIQUE INDEX "ojv_retiro_one_unsettled_per_receptor"
    ON public."ojv_retiro_operations" ("mode", "receptor")
    WHERE "stage" IN ('DISPATCHED', 'UNCERTAIN');

ALTER TABLE public."ojv_retiro_operations" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."ojv_retiro_events" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."ojv_retiro_simulation_receipts" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public."ojv_retiro_operations", public."ojv_retiro_events", public."ojv_retiro_simulation_receipts"
    FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, INSERT, UPDATE ON public."ojv_retiro_operations" TO notifica_runtime;
GRANT SELECT, INSERT ON public."ojv_retiro_events" TO notifica_runtime;
GRANT SELECT, INSERT ON public."ojv_retiro_simulation_receipts" TO notifica_runtime;
CREATE POLICY notifica_backend_access ON public."ojv_retiro_operations"
    TO notifica_runtime USING (true) WITH CHECK (true);
CREATE POLICY notifica_backend_access ON public."ojv_retiro_events"
    TO notifica_runtime USING (true) WITH CHECK (true);
CREATE POLICY notifica_backend_access ON public."ojv_retiro_simulation_receipts"
    TO notifica_runtime USING (true) WITH CHECK (true);

COMMIT;
