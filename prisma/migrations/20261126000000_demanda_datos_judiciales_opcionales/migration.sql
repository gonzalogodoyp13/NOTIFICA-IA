ALTER TABLE "demandas" ALTER COLUMN "abogadoId" DROP NOT NULL;

ALTER TABLE "RolCausa"
  ALTER COLUMN "tribunalId" DROP NOT NULL,
  ADD COLUMN "competencia" TEXT,
  ADD COLUMN "corte" TEXT;
