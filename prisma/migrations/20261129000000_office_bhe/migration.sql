BEGIN;
-- CreateEnum
CREATE TYPE "DelegationStatus" AS ENUM ('UNVERIFIED', 'REPORTED', 'VERIFIED', 'REVOKED');

-- CreateEnum
CREATE TYPE "BheStatus" AS ENUM ('RESERVED', 'DISPATCHED', 'UNCERTAIN', 'ISSUED', 'FAILED', 'ABANDONED');

-- CreateEnum
CREATE TYPE "BhePdfStatus" AS ENUM ('UNAVAILABLE', 'PENDING', 'AVAILABLE');

-- CreateEnum
CREATE TYPE "BheWithholding" AS ENUM ('ISSUER', 'RECIPIENT');

-- CreateTable
CREATE TABLE "BillingProfile" (
    "id" UUID NOT NULL,
    "abogadoId" INTEGER NOT NULL,
    "officeId" INTEGER NOT NULL,
    "bancoId" INTEGER,
    "label" TEXT NOT NULL,
    "suggested" BOOLEAN NOT NULL DEFAULT false,
    "recipientName" TEXT NOT NULL,
    "rut" TEXT NOT NULL,
    "address" TEXT NOT NULL,
    "comuna" TEXT NOT NULL,
    "region" INTEGER,
    "deliveryName" TEXT NOT NULL,
    "deliveryEmail" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BillingProfile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BheDelegation" (
    "id" UUID NOT NULL,
    "officeId" INTEGER NOT NULL,
    "issuerUserId" TEXT NOT NULL,
    "issuerRut" TEXT NOT NULL,
    "operatorRut" TEXT NOT NULL,
    "status" "DelegationStatus" NOT NULL DEFAULT 'UNVERIFIED',
    "reportedAt" TIMESTAMP(3),
    "verifiedAt" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),

    CONSTRAINT "BheDelegation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OfficeBoleta" (
    "id" UUID NOT NULL,
    "officeId" INTEGER NOT NULL,
    "delegationId" UUID NOT NULL,
    "issuerRut" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "confirmedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "issueDate" DATE NOT NULL,
    "status" "BheStatus" NOT NULL DEFAULT 'RESERVED',
    "recipient" JSONB NOT NULL,
    "lineItems" JSONB NOT NULL,
    "withholding" "BheWithholding" NOT NULL,
    "grossClp" INTEGER NOT NULL,
    "withheldClp" INTEGER NOT NULL,
    "netClp" INTEGER NOT NULL,
    "officialNumber" INTEGER,
    "issuedAt" TIMESTAMP(3),
    "pdfStatus" "BhePdfStatus" NOT NULL DEFAULT 'UNAVAILABLE',
    "pdfBucket" TEXT,
    "pdfKey" TEXT,
    "pdfSha256" TEXT,
    "pdfBytes" INTEGER,

    CONSTRAINT "OfficeBoleta_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BoletaSource" (
    "boletaId" UUID NOT NULL,
    "reciboId" TEXT NOT NULL,
    "releasedAt" TIMESTAMP(3),

    CONSTRAINT "BoletaSource_pkey" PRIMARY KEY ("boletaId","reciboId")
);

-- CreateIndex
CREATE INDEX "BillingProfile_bancoId_officeId_idx" ON "BillingProfile"("bancoId", "officeId");

-- CreateIndex
CREATE UNIQUE INDEX "BillingProfile_abogadoId_label_key" ON "BillingProfile"("abogadoId", "label");

-- CreateIndex
CREATE UNIQUE INDEX "BheDelegation_officeId_issuerUserId_issuerRut_operatorRut_key" ON "BheDelegation"("officeId", "issuerUserId", "issuerRut", "operatorRut");

-- CreateIndex
CREATE UNIQUE INDEX "BheDelegation_id_officeId_issuerRut_key" ON "BheDelegation"("id", "officeId", "issuerRut");

-- CreateIndex
CREATE INDEX "OfficeBoleta_officeId_confirmedAt_idx" ON "OfficeBoleta"("officeId", "confirmedAt");

-- CreateIndex
CREATE INDEX "OfficeBoleta_delegationId_idx" ON "OfficeBoleta"("delegationId");

-- CreateIndex
CREATE UNIQUE INDEX "OfficeBoleta_issuerRut_officialNumber_key" ON "OfficeBoleta"("issuerRut", "officialNumber");

-- CreateIndex
CREATE INDEX "BoletaSource_reciboId_idx" ON "BoletaSource"("reciboId");

-- CreateIndex
CREATE UNIQUE INDEX "abogados_id_officeId_key" ON "abogados"("id", "officeId");

-- CreateIndex
CREATE UNIQUE INDEX "bancos_id_officeId_key" ON "bancos"("id", "officeId");

-- AddForeignKey
ALTER TABLE "BillingProfile" ADD CONSTRAINT "BillingProfile_abogadoId_officeId_fkey" FOREIGN KEY ("abogadoId", "officeId") REFERENCES "abogados"("id", "officeId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BillingProfile" ADD CONSTRAINT "BillingProfile_bancoId_officeId_fkey" FOREIGN KEY ("bancoId", "officeId") REFERENCES "bancos"("id", "officeId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BheDelegation" ADD CONSTRAINT "BheDelegation_issuerUserId_officeId_fkey" FOREIGN KEY ("issuerUserId", "officeId") REFERENCES "users"("id", "officeId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OfficeBoleta" ADD CONSTRAINT "OfficeBoleta_delegationId_officeId_issuerRut_fkey" FOREIGN KEY ("delegationId", "officeId", "issuerRut") REFERENCES "BheDelegation"("id", "officeId", "issuerRut") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "OfficeBoleta" ADD CONSTRAINT "OfficeBoleta_actorId_officeId_fkey" FOREIGN KEY ("actorId", "officeId") REFERENCES "users"("id", "officeId") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "BoletaSource" ADD CONSTRAINT "BoletaSource_boletaId_fkey" FOREIGN KEY ("boletaId") REFERENCES "OfficeBoleta"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BoletaSource" ADD CONSTRAINT "BoletaSource_reciboId_fkey" FOREIGN KEY ("reciboId") REFERENCES "Recibo"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- The office API uses the server-side Prisma role.
ALTER TABLE "BillingProfile" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "BheDelegation" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "OfficeBoleta" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "BoletaSource" ENABLE ROW LEVEL SECURITY;

CREATE UNIQUE INDEX billing_profile_one_suggestion ON "BillingProfile" ("abogadoId") WHERE suggested;
CREATE UNIQUE INDEX boleta_one_active_source ON "BoletaSource" ("reciboId") WHERE "releasedAt" IS NULL;

ALTER TABLE "BheDelegation" ADD CHECK ("issuerRut" ~ '^[1-9][0-9]{0,7}-[0-9K]$' AND "operatorRut" ~ '^[1-9][0-9]{0,7}-[0-9K]$');
ALTER TABLE "OfficeBoleta" ADD CHECK ("grossClp" > 0 AND "withheldClp" >= 0 AND "netClp" >= 0 AND "netClp" = "grossClp" - "withheldClp"),
  ADD CHECK ((status = 'ISSUED') = ("officialNumber" IS NOT NULL) AND ("officialNumber" IS NULL OR "officialNumber" > 0)),
  ADD CHECK ((status = 'ISSUED') = ("issuedAt" IS NOT NULL)),
  ADD CHECK ("pdfStatus" <> 'AVAILABLE' OR (status = 'ISSUED' AND "pdfBucket" IS NOT NULL AND "pdfKey" IS NOT NULL AND "pdfSha256" IS NOT NULL AND "pdfSha256" ~ '^[0-9a-f]{64}$' AND "pdfBytes" IS NOT NULL AND "pdfBytes" > 0));

-- Only final non-issuance releases a source. Keep the original membership for history.
CREATE FUNCTION bhe_boleta_transition() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (to_jsonb(NEW) - ARRAY['status','updatedAt','issuedAt','officialNumber','pdfStatus','pdfBucket','pdfKey','pdfSha256','pdfBytes'])
     IS DISTINCT FROM (to_jsonb(OLD) - ARRAY['status','updatedAt','issuedAt','officialNumber','pdfStatus','pdfBucket','pdfKey','pdfSha256','pdfBytes'])
     OR (OLD.status = 'ISSUED' AND (NEW."officialNumber", NEW."issuedAt") IS DISTINCT FROM (OLD."officialNumber", OLD."issuedAt")) THEN
    RAISE EXCEPTION 'Los datos confirmados de la boleta son inmutables';
  END IF;
  IF NEW.status <> OLD.status AND NOT (
    (OLD.status = 'RESERVED' AND NEW.status IN ('DISPATCHED','ABANDONED','FAILED')) OR
    (OLD.status = 'DISPATCHED' AND NEW.status IN ('UNCERTAIN','ISSUED','FAILED')) OR
    (OLD.status = 'UNCERTAIN' AND NEW.status IN ('ISSUED','FAILED'))
  ) THEN RAISE EXCEPTION 'Transición de boleta inválida'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER bhe_transition BEFORE UPDATE ON "OfficeBoleta" FOR EACH ROW EXECUTE FUNCTION bhe_boleta_transition();

CREATE FUNCTION bhe_release_sources() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE "BoletaSource" SET "releasedAt" = CURRENT_TIMESTAMP WHERE "boletaId" = NEW.id AND "releasedAt" IS NULL;
  RETURN NULL;
END $$;
CREATE TRIGGER bhe_release AFTER UPDATE OF status ON "OfficeBoleta" FOR EACH ROW
  WHEN (NEW.status IN ('FAILED','ABANDONED') AND OLD.status <> NEW.status) EXECUTE FUNCTION bhe_release_sources();

CREATE FUNCTION bhe_guard_source() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF OLD."releasedAt" IS NULL AND NEW."releasedAt" IS NOT NULL
      AND (NEW."reciboId", NEW."boletaId") = (OLD."reciboId", OLD."boletaId")
      AND EXISTS (SELECT FROM "OfficeBoleta" WHERE id = NEW."boletaId" AND status IN ('FAILED','ABANDONED')) THEN
      RETURN NEW;
    END IF;
  ELSIF TG_OP = 'INSERT' THEN
    PERFORM 1 FROM "OfficeBoleta" b JOIN "Recibo" r ON r.id = NEW."reciboId"
      JOIN "RolCausa" rol ON rol.id = r."rolId"
      WHERE b.id = NEW."boletaId" AND b.status = 'RESERVED' AND NEW."releasedAt" IS NULL
        AND rol."officeId" = b."officeId" AND COALESCE(r."officeId", rol."officeId") = b."officeId"
        AND r.status = 'ACTIVE' AND r."voidedAt" IS NULL AND NULLIF(trim(r."numeroBoleta"), '') IS NULL
        AND NOT EXISTS (SELECT FROM "Recibo" successor WHERE successor."supersedesReciboId" = r.id)
      FOR UPDATE OF r;
    IF FOUND THEN RETURN NEW; END IF;
  END IF;
  RAISE EXCEPTION 'El vínculo entre boleta y recibo no es válido';
END $$;
CREATE TRIGGER bhe_source_guard BEFORE INSERT OR UPDATE OR DELETE ON "BoletaSource" FOR EACH ROW EXECUTE FUNCTION bhe_guard_source();

-- Existing single and bulk payment paths may still change payment state.
CREATE FUNCTION bhe_guard_receipt() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE folio integer;
BEGIN
  SELECT b."officialNumber" INTO folio FROM "BoletaSource" s JOIN "OfficeBoleta" b ON b.id = s."boletaId"
    WHERE s."reciboId" = OLD.id AND s."releasedAt" IS NULL;
  IF FOUND AND (
    (to_jsonb(NEW) - ARRAY['estadoCobro','fechaPago','numeroBoleta']) IS DISTINCT FROM
    (to_jsonb(OLD) - ARRAY['estadoCobro','fechaPago','numeroBoleta'])
    OR (NEW."numeroBoleta" IS DISTINCT FROM OLD."numeroBoleta" AND
       (folio IS NULL OR NEW."numeroBoleta" IS DISTINCT FROM folio::text))
  ) THEN RAISE EXCEPTION 'El recibo está vinculado a una boleta'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER bhe_receipt_guard BEFORE UPDATE ON "Recibo" FOR EACH ROW EXECUTE FUNCTION bhe_guard_receipt();

COMMIT;
