# Ruta del día — Notifica IA implementation handoff

**Status.** Ruta del día is live. The original handoff is preserved below. Jump to [Actual implementation](#actual-implementation) for the shipped behavior, code paths, and release notes.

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

Before implementation or schema-dependent edits, follow the repository’s Prisma startup sequence in order. If Windows locks the Prisma engine DLL during generation, clear the lock safely and rerun `prisma generate`. The repository forbids `prisma migrate dev` unless explicitly requested.

```powershell
prisma migrate status
prisma migrate deploy
prisma generate
```

---

## Actual implementation

**Shipped December 3, 2026.** The first production release was [`37f80d2`](https://github.com/gonzalogodoyp13/NOTIFICA-IA/commit/37f80d2ad4f388973226760f3eff122b90860bc7). The feature is available at [Ruta del día](https://www.notificaia.cl/ruta-del-dia) after sign-in. The four Execution sections above record the original design and acceptance criteria. Use the sections below to understand the shipped behavior.

### 1. Dashboard and visit selection

- [DashboardCockpit.tsx](../app/(protected)/dashboard/DashboardCockpit.tsx) shows **Crear ruta** or **Continuar ruta** based on whether the signed-in user has saved a route for the current Santiago date. [The route page](../app/(protected)/ruta-del-dia/page.tsx) loads the picker when there is no saved route and the field view when there is one. `/ruta-del-dia?modo=plan` opens the saved plan for editing.
- [VisitPicker.tsx](../app/(protected)/ruta-del-dia/VisitPicker.tsx) groups candidates by diligencia, filters by ROL or name and comuna, and lets the receptor select individual visits. Incomplete addresses remain visible for review. The picker keeps its selection when the receptor goes back from address review.
- [service.ts](../lib/ruta-del-dia/service.ts) queries diligencias in the user's office in `pendiente` or `completada` state under roles in `pendiente` or `en_proceso` state. [candidates.ts](../lib/ruta-del-dia/candidates.ts) excludes voided notifications via the query and filters out active notifications with a saved execution date or a valid estampo. A recibo alone is insufficient. Candidates use `notification:<id>` for an existing notification and `recipient:<id>` for an uncovered recipient. A legacy notification with an unresolved recipient suppresses new recipient candidates for that diligencia to avoid suggesting duplicates. A diligencia with neither recipients nor notifications can still appear for review.

### 2. Address review and confirmed destinations

- [AddressReview.tsx](../app/(protected)/ruta-del-dia/AddressReview.tsx) keeps the demanda address and unit or access details visible. It creates an editable lookup string separately. [addresses.ts](../lib/ruta-del-dia/addresses.ts) normalizes the lookup, evaluates provider matches against the expected address, and groups visits at the same confirmed navigation point. Partial, approximate, nonspecific, or conflicting results prompt review.
- [googleAddressLookup.ts](../lib/ruta-del-dia/googleAddressLookup.ts) uses Routes API first and can enrich the lookup with Geocoding API v4 when configured. The receptor can confirm an address or landmark, paste coordinates as a **Punto de referencia**, or leave the visit pending. Google results saved to the plan use a place ID and label. Manually chosen pins use coordinates and a user-facing label. A shared stop retains each visit's original address and unit details.

### 3. Route planning, real street map, and saving

- [RoutePlanner.tsx](../app/(protected)/ruta-del-dia/RoutePlanner.tsx) lets the receptor confirm the office address from `Office.pdfReceptorDireccionLinea` or enter a different address. Fixed routing can return to the start, end at a selected stop, or end at another address. Google can reorder intermediate stops. The receptor can adjust the order manually while respecting fixed stops, defer visits, and save a fixed route without optimizing. The limit is 25 physical stops.
- **Parada más lejana y vuelta a la oficina** uses [googleRoutePlanning.ts](../lib/ruta-del-dia/googleRoutePlanning.ts) to compare driving times from the office with Compute Route Matrix. The first stop is the farthest by driving time. Compute Routes orders the remaining stops for the return leg. The planner identifies unreachable stops and shows the first-leg estimate when available. Temporary provider failures leave the draft available for retry.
- **Recorrido** is a noninteractive Google Maps Static image rendered inside [RouteMapPreview.tsx](../app/(protected)/ruta-del-dia/RouteMapPreview.tsx). It shows real streets in grayscale, a blue line from actual Routes API driving polylines, and stop markers. The preview request uses the current order, and optimization can return its own image for the optimized order. An unavailable image leaves the route controls usable. Changes to the draft clear the old optimization preview. The image is generated on demand and kept out of the saved route.
- The UI follows the app's navy, teal, slate, and blue palette. Selected visits, confirmed destinations, and the next field stop receive stronger emphasis. On desktop the planner shows the map alongside its settings. On phone-width screens it puts the map above the controls.

### 4. Field workflow and existing case records

- [FieldRouteView.tsx](../app/(protected)/ruta-del-dia/FieldRouteView.tsx) highlights the next unskipped stop with a pending or started visit. It shows progress, other stops, and visits outside the route. **Ir** opens one destination in Google Maps using its confirmed place ID or pin. The Google Maps directions link omits the origin so Maps can use the phone's current location. Skipping and restoring a stop preserves its individual visit states.
- [fieldService.ts](../lib/ruta-del-dia/fieldService.ts) checks live diligencia, recipient, notification, and document state before applying an action. Planning does not create notifications. **Iniciar visita** reuses an unambiguous active notification or creates one through [createNotification.ts](../lib/workflow/createNotification.ts) after validating the recipient. Ambiguous, voided, or unavailable records send the receptor back to the diligencia for review.
- **Confirmar visita realizada** requires a saved execution date. An existing valid estampo can also mark a visit as recorded. Route progress is separate from the final notification workflow status and from the actual result, including **Búsqueda negativa**. The [field link builder](../lib/ruta-del-dia/fieldRoute.ts) opens the existing case workflow at the appropriate step with `fromRuta=1`. The case workspace shows **Volver a Ruta del día** for that link.

### Persistence and API entry points

The Prisma model `RutaDiaria` maps to `public.rutas_diarias` with the composite key `(officeId, userId, fecha)`. The feature computes the day in `America/Santiago`. The saved JSON contains settings, ordered stops, original visit snapshots, deferred visits, and optional field progress. `direccionOficina` remembers the confirmed office address for that user. [routePlan.ts](../lib/ruta-del-dia/routePlan.ts) owns the Zod schemas. [planService.ts](../lib/ruta-del-dia/planService.ts) resolves visit IDs against office-scoped records on save and retains still-relevant field progress during edits.

Plan saves use the expected revision and return HTTP 409 on stale writes. Field actions lock the route row and check its revision before updating it. An action that can create a notification takes the existing office workflow lock before the route row and commits notification creation and route progress together.

| Endpoint | Responsibility |
| --- | --- |
| `POST /api/ruta-del-dia/addresses` | Look up an editable navigation address. |
| `POST /api/ruta-del-dia/optimize` | Return an ordered route, driving estimates, and a map URL when available. |
| `POST /api/ruta-del-dia/map-preview` | Generate an image URL for the current order. |
| `PUT /api/ruta-del-dia/plan` | Create or revise today's route for the authenticated user and office. |
| `POST /api/ruta-del-dia/field` | Start or record a visit, or skip or restore a stop. |

The endpoints use the shared authenticated API wrapper and validate input on the server. The [table migration](../prisma/migrations/20261202000000_ruta_del_dia/migration.sql) enables RLS and revokes access from Supabase API roles. The [runtime-access migration](../prisma/migrations/20261203000000_ruta_del_dia_runtime_access/migration.sql) grants SELECT, INSERT, and UPDATE to `notifica_runtime` and adds its RLS policy. The application enforces office and user ownership on each route operation.

### Production configuration and verification

- Vercel Production has `GOOGLE_ROUTES_API_KEY` and `GOOGLE_MAPS_STATIC_API_KEY`. The Routes key stays on the server. The Static Maps key is separate because the browser requests the image directly from Google. Restrict it to Maps Static API and approved website referrers. `GOOGLE_GEOCODING_API_KEY` and `GOOGLE_MAPS_STATIC_SIGNING_SECRET` are optional server-side settings. Put local values in Git-ignored `.env.local`. Keep key values out of the repository and logs.
- [routeMap.ts](../lib/ruta-del-dia/routeMap.ts) constructs the image URL and optionally signs it. [next.config.js](../next.config.js) allows the Maps Static image origin for `/ruta-del-dia` when the image key is configured. **Known limitation.** The planner offers **Mi ubicación**, but the current site-wide `Permissions-Policy` disables browser geolocation. Use the office or manual start on production unless that policy is updated and verified. The external **Ir** Maps link is independent of this browser permission.
- The first release was staged and promoted through Vercel because automatic deployment from `main` is disabled and the older GitHub QA workflow references a retired Supabase environment. Production migration history also includes SII test migrations outside `main`. For this release, the pending Ruta del día permission migration was verified and applied without changing those records or merging the SII branch.
- Release verification covered 610 passing integration tests, TypeScript, a production Vercel build, live health and sign-in checks, and a rollback-only insert, update, and read under `notifica_runtime`. Google Maps Static returned image responses for both production referrers. Browser checks used sample visits for selection, review, planning, and the mobile field view. A signed-in production route using the live Google integration was outside those release checks.

### Where to start when making changes

1. Read [the route page](../app/(protected)/ruta-del-dia/page.tsx), the relevant screen, and its corresponding service. Follow the repository Prisma startup rule above before implementation or schema-dependent work.
2. Run the matching `tests/integration/ruta-del-dia-*.test.ts` suites for candidates, addresses, Google lookup, planning, the map, and field actions. For shared notification changes, also run `role-workflow-and-dates.test.ts` and `pdf-workflow-fixes.test.ts`.
3. With sample visits, verify a missing address, a corrected address, a reference pin, multiple visits at one stop, saving and reopening, a stale revision, and skipping and restoring a stop. In a signed-in environment, confirm the map matches the order shown and check that **Ir** and **Volver a Ruta del día** connect to the intended destination and workflow.
