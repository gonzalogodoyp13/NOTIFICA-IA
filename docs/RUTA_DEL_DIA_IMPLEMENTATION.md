# Ruta del día — Notifica IA implementation handoff

**Status.** Google Routes API is connected and verified locally. The dashboard module, route planning, and field workflow are ready for implementation.

## Product goal

A receptor opens **Ruta del día** from the dashboard, selects the pending visits they want to make, reviews and saves an optimized route, then follows it on their phone. Notifica IA keeps the day’s plan and progress. Each **Ir** button opens Google Maps for one destination. The receptor returns to Notifica IA to record the visit through the existing notification and estampo workflow.

Notifica Legal publicly advertises routing with Google Maps. The observed workflow is a route assembled in the product and navigation opened one stop at a time. Their stop-ordering provider is unverified. [Notifica Legal](https://notificalegal.cl/)

## Google setup already verified

- The Google Cloud project has Routes API access, and the API key was restricted to **Routes API** during setup. The user added it to the workspace’s Git-ignored `.env.local` as `GOOGLE_ROUTES_API_KEY`. Read it server-side and keep its value out of browser code, Git, logs, and chat. Configure the same variable in the target deployment environment before release and verify the deployed integration separately.
- A live `computeRoutes` request using public Santiago coordinates and `optimizeWaypointOrder: true` returned **HTTP 200** and reordered three intermediate stops from **1 → 2 → 3** to **3 → 2 → 1**. Google returned **12,745 m** and **1,989 seconds** of estimated driving time. The test used a fixed start and finish and verified optimization using coordinates. Text-address matching still needs a test.
- One optimized `computeRoutes` call counts as one Compute Routes Pro request, even with ten stops in the same request. The discussed monthly free allowance was **5,000 Compute Routes Pro requests**, with Cloud Billing enabled. A recalculation is another request. Dedicated geocoding, address validation, and route matrices have their own billing rules. The standard Maps link for each **Ir** tap uses no API key. [Routes billing](https://developers.google.com/maps/documentation/routes/usage-and-billing) · [Google pricing](https://developers.google.com/maps/billing-and-pricing/pricing) · [Maps URLs](https://developers.google.com/maps/documentation/urls/get-started)

## Execution 1 — Dashboard and selection of pending visits

- Add a dashboard card called **Ruta del día** with **Crear ruta**. Once saved routes are available, show **Continuar ruta** when one exists. The picker groups visit candidates by diligencia and lets the receptor select individual visits. Show ROL, person, address, and comuna. Provide search by ROL or name and a comuna filter.
- Include a diligencia with no active notifications yet. Use the available address or person records and let the receptor confirm the target if several exist. Include each existing notification that still needs a field visit, including when others in the same diligencia were already executed. Ignore voided notifications. A missing address remains visible as **Revisar dirección**.
- Review the current workflow before mapping eligibility. `Ejecutada` currently depends on a valid recibo and estampo. A recibo alone does not tell us whether the field visit took place. A completed field visit with paperwork still pending should not be offered as a new stop. Identify the existing field signal, or make eligibility an explicit product decision if the records cannot distinguish the cases reliably.
- Recommended rule to confirm for partial cases. Where a diligencia lists three potential recipients and only one notification exists, offer the other two as selectable visits once their addresses are available. Create the notification only when the receptor starts the visit. Merely selecting or planning a stop should leave case records as they are.
- Follow existing office and receptor access rules on the server. See `prisma/schema.prisma`, `lib/dashboard/service.ts`, `lib/workflow/notificationStatus.ts`, and `app/(protected)/roles/[id]/diligencias/DiligenciasTable.tsx`.

**Acceptance check.** A diligencia with zero notifications and one with mixed complete and pending visits both appear. Each eligible visit is individually selectable. A missing address stays visible. Selecting an item creates no notification.

## Execution 2 — Address cleanup and review

- Keep the address from the demanda and any unit or access instructions visible. Build a separate lookup string that normalizes formatting while preserving the intended street and number. For example, look up `Av. Los Pinos #123, Depto. 4, Maipú` as `Avenida Los Pinos 123, Maipú, Chile` while showing `Depto. 4` on the stop. Format changes such as `#`, `N°`, and common abbreviations can be automatic. A proposed change of street, number, or comuna needs confirmation.
- Routes API geocodes string waypoints and can return geocoding results for them. Evaluate those results first. If the route response provides too little detail for review, consider the dedicated Geocoding API for those addresses. Address Validation API also covers Chile and can be evaluated if needed. Compare the result against the expected street, number, and comuna. Flag partial matches, street-only results, interpolated or approximate locations, mismatches, and failed lookups for review. A returned pin alone does not establish that a house number exists.
- Under **Revisar dirección**, let the receptor edit the lookup, confirm a suggestion, choose a pin or nearby intersection or landmark as a **Punto de referencia**, or keep the visit pending while planning the rest of the day. A reference point is an explicit navigation choice. Show it alongside the original address, including in the field view.
- Group multiple selected visits at the same confirmed address into one physical stop. Keep each visit and its unit or access details individually visible. Use the confirmed navigation target for both route ordering and the **Ir** link so Maps does not have to reinterpret the original text at the next step.
- Test with public or synthetic examples for ordinary punctuation, typos, a missing number, a nonexistent number, the same street name in different comunas, and multiple visits at the same building. [Routes geocoding](https://developers.google.com/maps/documentation/routes/specify_location) · [Geocoding match details](https://developers.google.com/maps/documentation/geocoding/guides-v3/requests-geocoding) · [Address Validation coverage](https://developers.google.com/maps/documentation/address-validation/coverage)

**Acceptance check.** Formatting cleanup preserves the original address. A questionable stop stays visible and can be corrected, routed to a confirmed reference point, or left pending while the other stops proceed.

## Execution 3 — Route optimization and saving

- Default the start to **Desde la oficina**. Prefill the existing optional `Office.pdfReceptorDireccionLinea` when usable and ask the receptor to confirm it the first time. Support **Mi ubicación** and **Otra dirección**. Use a manual start if the office address is missing or location access is unavailable.
- For the initial **Optimizar ruta** flow, let the receptor choose a fixed finish, including returning to the start. Google reorders the intermediate stops and leaves the endpoints fixed. Request `routes.optimizedIntermediateWaypointIndex`, map the returned indexes back to the selected stops, and preview the proposed order. Allow manual reordering before saving. [Waypoint optimization](https://developers.google.com/maps/documentation/routes/opt-way)
- Add **Empezar por la parada más lejana y volver hacia la oficina** as a separate mode. Define *más lejana* by driving time from the confirmed office address. Calculate that first stop, show the office-to-first-stop drive, then optimize the other stops between that first stop and the office. A one-origin route matrix is one way to compare drive times. Model its separate usage cost, and verify how to handle unreachable stops. [Route matrix billing](https://developers.google.com/maps/documentation/routes/usage-and-billing)
- Save the day’s plan, its ordered stops, and the related visit IDs so it can reopen on another device. Retain skipped or unresolved visits as pending. Preserve the user’s selection if Google fails or times out and allow a retry. If a user wants the optimizer to choose the final stop freely, evaluate that as a separate routing mode.

**Acceptance check.** A receptor can select ten visits, optimize the stops with the chosen endpoints, review or reorder the route, save it, and reopen the same route on a phone. A single-stop route and a failed API call have usable outcomes.

## Execution 4 — Field workflow and release verification

- Open the saved route from **Continuar ruta**. On mobile, highlight the next pending stop and show **Ir**. Open a standard Google Maps directions link for that stop’s confirmed destination, using the phone’s current location when available. Returning from Maps should leave the stop ready for the receptor to record the outcome.
- Open the existing notification workflow from each visit. Create the notification when the receptor explicitly starts a planned visit without an existing record, subject to the rule confirmed in Execution 1. Keep route progress separate from the outcome of each visit. Shared stops can have multiple outcomes. Skipping a stop leaves those visits pending and allows the receptor to advance.
- Keep the navigation pin and actual field record separate. When the receptor finds an address after correcting the formatting, they can record the actual positive result. When the visit supports a **Búsqueda negativa**, use the existing estampo flow. Templates already cover incomplete addresses, missing or nonexistent numbering, and a street absent from the comuna. A failed Google lookup or an approximate pin never determines the result or substitutes for where the receptor actually acted. See `lib/estampos/busquedasNegativasSeeds.ts` and the [Corte Suprema auto acordado](https://www.bcn.cl/leychile/Navegar?idNorma=1132557).
- Before release, verify the end-to-end flow with public locations, including a corrected address, a reference point, multiple visits at one stop, a skipped stop, and navigation with **Ir** on a phone. Confirm the deployment can call Routes API with its server credential.

**Acceptance check.** A receptor can plan on the dashboard, resume on a phone, navigate one stop at a time, record actual visit outcomes, and see which visits are still pending after reopening the route.

## Follow-up decisions

- **Retiro de diligencias.** Add priority or reminders when the app records the actual retiro date and the applicable return deadline has been verified. The 14-day figure discussed was tentative.
- **Búsqueda negativa procedure.** Verify any requirement about how close a receptor must get to an address before encoding it as a rule. The first release supports a receptor-selected navigation reference point and uses the existing result workflow.
- **Gmail and Outlook.** These are separate features and can be developed independently of route planning.

## Repository startup for the next chat

Start with Execution 1. Before implementation or schema-dependent edits, follow the repository’s Prisma startup sequence in order. If Windows locks the Prisma engine DLL during generation, clear the lock safely and rerun `prisma generate`. The repository forbids `prisma migrate dev` unless explicitly requested.

```powershell
prisma migrate status
prisma migrate deploy
prisma generate
```
