CREATE TABLE public."rutas_diarias" (
    "officeId" INTEGER NOT NULL,
    "userId" TEXT NOT NULL,
    "fecha" DATE NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "plan" JSONB NOT NULL,
    "direccionOficina" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "rutas_diarias_pkey" PRIMARY KEY ("officeId", "userId", "fecha"),
    CONSTRAINT "rutas_diarias_userId_fkey" FOREIGN KEY ("userId")
        REFERENCES public."users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "rutas_diarias_officeId_fkey" FOREIGN KEY ("officeId")
        REFERENCES public."offices"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "rutas_diarias_userId_idx" ON public."rutas_diarias"("userId");

ALTER TABLE public."rutas_diarias" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public."rutas_diarias" FROM PUBLIC, anon, authenticated, service_role;
