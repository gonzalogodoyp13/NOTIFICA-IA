BEGIN;

GRANT SELECT, INSERT, UPDATE ON public."rutas_diarias" TO notifica_runtime;
CREATE POLICY notifica_backend_access ON public."rutas_diarias"
    TO notifica_runtime USING (true) WITH CHECK (true);

COMMIT;
