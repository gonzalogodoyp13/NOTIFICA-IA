BEGIN;
REVOKE ALL ON "BillingProfile", "BheDelegation", "OfficeBoleta", "BoletaSource" FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON "BillingProfile" TO notifica_runtime;
GRANT SELECT, INSERT, UPDATE ON "BheDelegation", "OfficeBoleta", "BoletaSource" TO notifica_runtime;
CREATE POLICY notifica_backend_access ON "BillingProfile" TO notifica_runtime USING (true) WITH CHECK (true);
CREATE POLICY notifica_backend_access ON "BheDelegation" TO notifica_runtime USING (true) WITH CHECK (true);
CREATE POLICY notifica_backend_access ON "OfficeBoleta" TO notifica_runtime USING (true) WITH CHECK (true);
CREATE POLICY notifica_backend_access ON "BoletaSource" TO notifica_runtime USING (true) WITH CHECK (true);
COMMIT;
