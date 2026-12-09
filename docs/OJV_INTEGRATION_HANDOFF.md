# OJV integration handoff

For the planned receptor filing workflows, see [Retiro and Devolución planning record](OJV_RETIRO_DEVOLUCION_PLAN.md).

## Current status

**The first live, read-only civil case test passed.** On November 26, 2026, Gonzalo confirmed that local Notifica IA connected to his signed-in OJV tab through the Chrome extension. He retrieved the real case's folios and opened their PDFs from **Documentos → Mi Consulta de Receptor**.

The working prototype uses the receptor's existing Chrome session after a manual OJV sign-in. The server-side connector remains a local mock. Mobile live access, unattended server-side sign-in, **Retirar**, and **Devolver** remain outside this milestone.

## Competitive findings

- **Reported walkthrough.** Notifica Legal explained that its software uses each receptor’s personal OJV login. The user reported seeing case-level access to its documents and in-app PDF previews, plus the ability to withdraw a case and return a notification. Notifica Legal also supports a mobile app. The walkthrough did not establish where the OJV session runs, how the first login works, or whether a fresh court action can complete on mobile while the office computer is off.
- **Public product claims.** Notifica Legal advertises connecting a case by ROL, loading PJUD case data and documents, preparing and printing folios, withdrawing the case, signing the estampo, and returning the case with certification. These claims give us a benchmark for the receptor workflow. We did not independently verify every OJV feature or the exact artifact returned by PJUD. [Notifica Legal](https://notificalegal.cl/)
- **Best current inference.** A server-managed session fits live use across web and mobile. A browser running on the vendor’s servers and a direct server-side connector can look identical to the user. Mobile PDF previews alone provide weaker evidence because the files could have been imported earlier.
- **Browser extension findings.** We found no published official PJUD Chrome extension. PJUD documents its own mobile app for receptores. The Litigant.es OJV Sync extension is a separate vendor’s product and advertises case and hearing sync. Its listing does not establish support for Retirar or Devolver, or any connection to Notifica Legal. [PJUD receptor app](https://www.pjud.cl/docs/download/73519) · [Litigant.es OJV Sync](https://chromewebstore.google.com/detail/litigantes-%E2%80%94-ojv-sync/hmacdonfaibkmnobniacekabefcbmiee)

## OJV’s response and what it establishes

Gonzalo Godoy contacted OJV and shared the following reply from **requerimiento N.º 145383**. This is the strongest evidence about official access as of the reply. The request number alone does not establish its date.

> A la fecha, no existe un mecanismo oficial de APIs o servicios web oficiales habilitado para terceros. Tampoco existen convenios, acuerdos ni autorizaciones vigentes con empresas privadas que otorguen acceso automatizado o preferencial de información.
>
> Por razones de seguridad no es posible indicar límites de frecuencia o mecanismos recomendados para evitar bloqueos automáticos.

Sections 4 and 5 of Supreme Court Acta 208-2023 direct the Corporación Administrativa del Poder Judicial (CAPJ) to develop an interconnection protocol, a model agreement, and a service catalog. The act establishes that mandate. OJV’s direct reply tells us the current position on third-party access as of the reply. We found no published agreement under Notifica Legal’s name. [Acta 208-2023](https://www.pjud.cl/prensa-y-comunicaciones/docs/download/67333) · [PJUD agreements repository](https://convenios.pjud.cl/intro/index)

PJUD’s published general portal terms restrict use of its content and require prior authorization for bulk processing. We could verify those general terms. The separate OJV terms page presented a CAPTCHA during research, so its contents remain unverified. PJUD’s official receptor-app terms separately describe authentication credentials as personal and nontransferable. A receptor’s consent still leaves open whether PJUD permits our specific commercial workflow. [PJUD portal terms](https://www.pjud.cl/post/condiciones-de-uso-de-este-portal) · [OJV terms page](https://oficinajudicialvirtual.pjud.cl/home/condicionesdeuso.php) · [PJUD receptor-app terms](https://www.pjud.cl/docs/download/61506)

## Connection options considered

| Option | Advantages | Tradeoffs |
| --- | --- | --- |
| Direct server-side connector | One integration can serve web and mobile with no local installation. HTTP requests and PDF streaming should be lighter than running full browsers. | The vendor’s infrastructure handles OJV sessions and retrieved documents. The connector depends on undocumented website behavior and needs to handle session expiry, timeouts, and ambiguous submission outcomes. |
| Vendor-hosted browser | One integration can serve web and mobile. A full browser can follow the workflow the receptor sees. | Adds per-session browser resources and operational overhead. The vendor still handles sensitive sessions and retrieved documents. Portal and login changes can break the workflow. |
| Embedded mobile browser | The session can stay on the phone. A desktop computer can be offline. | Depends on whether the OJV login flow works in that context. Requires mobile platform testing and a separate path for desktop web. |
| Desktop extension or companion | Can work with a session local to the receptor’s computer. Fits existing desktop office workflows. | Requires an install and updates. Live use from a phone can depend on the office computer unless a separate mobile path exists. Chrome permissions can be scoped to specific sites. [Chrome extension permissions](https://developer.chrome.com/docs/extensions/develop/concepts/declare-permissions) |
| Manual OJV handoff | Can use our existing signed PDF and keep the actual filing in the official portal. | The receptor switches to OJV to carry out the action and verify the result. It delivers less of the in-app workflow seen in the demo. |

The best clue about the competitor would be the first connection on a clean phone, followed by a fresh Retirar or Devolver while the office computer is off. The setup would show where the user signs in. A successful live action would rule out dependence on an office desktop for that flow. It would still leave both an on-device mobile session and a vendor-managed session plausible.

## What we can reuse

- Existing case intake already captures competencia, tribunal, and ROL or RIT. For a case reference, use the court and jurisdiction context along with the case number. [Abogado portal implementation](ABOGADO_PORTAL_IMPLEMENTATION.md#3-nuevo-encargo)
- The Estampo and signing workflows already produce validated signed PDFs. Reuse the exact signed artifact for a return flow if that integration is confirmed. [Signing implementation](FIRMAR%20DIGITAL%20IMPLEMENTATION.md) · [Signed artifact service](../lib/signing/artifacts.ts)
- We found no existing OJV connector in the application source reviewed during discovery. This chat made no implementation or database changes.

## Backend sizing

- The direct connector should be mostly network I/O. On Vercel Fluid Compute, waiting on upstream I/O does not count as active CPU time. Provisioned memory is still measured while requests are in flight. [Vercel usage and pricing](https://vercel.com/docs/functions/usage-and-pricing)
- PDF traffic likely dominates bandwidth. At 10,000 previews per month averaging 3 MB, user-facing transfer would be roughly 30 GB per month. Stream the PDF when requested and let the browser render it. Measure response limits, transfer volume, and peak memory before choosing how to host the PDF route. [Vercel Functions limits](https://vercel.com/docs/functions/limitations)
- Slow upstream responses can drive concurrency. At 10 requests per second, 3 seconds of average response time corresponds to roughly 30 requests in flight. At 15 seconds, it rises to roughly 150. These examples are illustrative. We have no measured production traffic or OJV latency for the proposed integration.

## Suggested first implementation

1. Use a local mock and synthetic data for one civil case, a folio list, and a small PDF. Keep the prototype scoped to case lookup, folio listing, and PDF preview. Test the same flow on desktop and mobile.
2. Verify office and user access to the case, expired-session handling, an unavailable folio, an upstream timeout, and PDF streaming. Keep the first prototype independent of real credentials, judicial documents, and live OJV.
3. Ask CAPJ for written clarification on a commercial, user-initiated flow that opens one case at a time and previews folio PDFs using the receptor’s own OJV session. Ask specifically whether the proposed server-side handling of the session and PDFs is permitted and what conditions apply. The published channels are [CAPJ Responde](https://www.pjud.cl/transparencia/consulta-ciudadana/lte) and the repository contact **convenios_dbcd@pjud.cl** for routing a convenio question. [Official repository contact](https://convenios.pjud.cl/intro/index)
4. Treat live Retirar and Devolver as a later milestone. Ask explicitly about user-confirmed submissions. Verify the case, diligencia, and signed PDF before submission, then record whatever official confirmation the flow supplies. After a timeout, check the current OJV state before retrying. CAPJ has documented duplicate retiros for the same diligencia. The official workflow also includes georeferenced evidence where applicable, so start with a test scenario that makes that requirement explicit. [PJUD receptor workflow](https://www.pjud.cl/docs/download/6883) · [CAPJ report on duplicate retiros](https://www.pjud.cl/docs/downloadInformeVisita/7327)

Before implementation, follow the repository’s [Prisma startup rule](../AGENTS.md): run `prisma migrate status`, `prisma migrate deploy`, then `prisma generate`. The repository forbids `prisma migrate dev` unless expressly requested.

## Run the local prototype

Run `node scripts/ojv-mock.mjs` in one terminal. Start Notifica IA in a separate PowerShell terminal with these commands.

```powershell
$env:OJV_MOCK_ENABLED = 'true'
$env:APP_ORIGIN = 'http://localhost:3000'
npm.cmd run dev -- --hostname localhost --port 3000
```

This uses the regular Notifica IA configuration. Sign in to the local app at [localhost:3000/login](http://localhost:3000/login) with the designated Notifica IA test account. The OJV connector uses the synthetic mock, and its UI is enabled only in development with the flag set.

In **Ajustes → Conexión OJV**, verify and save the synthetic credentials shown on the page. Notifica IA keeps the encrypted test account in the local ignored `tmp/ojv-mock-accounts` directory, scoped to the signed-in user and office. The mock connection starts automatically whenever the protected workspace loads. The local key and ciphertext are development fixtures.

Open **C-900001-2099** under **Juzgado Civil de Prueba** in the test office, then go to **Documentos → Mi Consulta de Receptor**. Select **Corte de Prueba** and **Juzgado Civil de Prueba**, click **Buscar**, then open the case with the magnifying glass. Use **Historia Causa Cuaderno** to switch between Principal and Apremio. The **Doc.** icons open folio PDFs in new tabs. **Texto de demanda** in the case header opens its own synthetic PDF.

To set up the fixture in another test office, add **Juzgado Civil de Prueba** in **Ajustes → Tribunales** and use **Nuevo Caso** to create **C-900001-2099** under that tribunal.

Use **Simular expiración** in **Conexión OJV** to invalidate the current synthetic session while keeping the saved test credentials. A search or a PDF request then receives HTTP 200 with `<p>Acceso denegado</p>`. Notifica IA signs in once and retries. For a PDF it first searches again and resolves the document from fresh case details.

Set `$env:OJV_MOCK_SCENARIO` before restarting the mock to exercise other responses. Use `expired-session` for persistent denial, `rejected-credentials` to reject sign-in, `single-cuaderno` for one cuaderno, or `timeout` to time out **Buscar**. Clear the variable and restart the mock to restore normal behavior. After a credential rejection, use **Actualizar credenciales** to verify and save again.

## Live read-only walkthrough and search requirements

- In **Mi Consulta de Receptor**, choosing **Competencia → Civil** loads the **Corte** options. Selecting a Corte loads its **Tribunal** options. Changing the jurisdiction can clear the Rol and Año fields.
- In Notifica IA, require the user to choose a specific **Corte** and **Tribunal** before enabling **Buscar**. The selected Corte determines the available tribunales. Clear the selected Tribunal when Corte changes. Send both selections with Competencia, Libro/Tipo, Rol digits, and Año, and validate the complete reference on the server.
- OJV returned one result for the fully qualified case reference. The magnifying glass opened **Detalle Causa Civil**. Its **Historia Causa Cuaderno** dropdown offered two cuadernos, and clicking one PDF icon in **Doc.** opened a separate tab.
- The local connector uses the observed HTTP paths and form fields against a loopback-only mock. Search and detail return synthetic HTML with the observed magnifier handler, cuaderno selector, and document forms. The same civil HTML parser also runs in the Chrome extension and worked in Gonzalo's live folio test.

## Civil case search request observed in Chrome

Selecting **Civil** called `POST /relator/cargaCombos/cargaComboCortes.php` with `codCompetencia=3` and `cargo=3`. The HTTP 200 HTML response contained court `<option>` elements. Their `value` is the court code, and the displayed text is the label. **C.A. de San Miguel** had value `91`.

Selecting the court called `POST /combosJSON/leeTrib.php` with `codCompetencia=3`, the selected `codCorte`, and `tipoBusqueda=1`. The HTTP 200 response was a JSON array with `COD_TRIBUNAL` and `GLS_TRIBUNAL` for the tribunal code and label. **1º Juzgado Civil de Puente Alto** had code `364`.

**Buscar** called `POST /relator/civil/consultaRitCivil.php` and returned HTTP 200 with `Content-Type: text/html; charset=UTF-8`. The captured form contained these fields. The ROL and year are represented as placeholders here.

| Form field | Observed value |
| --- | --- |
| `competencia` | `3` (Civil) |
| `conCorte` | `91` (C.A. de San Miguel) |
| `conTribunal` | `364` (1º Juzgado Civil de Puente Alto) |
| `conTipoCausa` | `C` |
| `conRolCausa` | `<rol_digits>` |
| `conEraCausa` | `<year>` |
| `conTipoBusApe` | `0` |
| `radio-groupPenal` | `1` |
| `radio-group` | `1` |
| `ruc1`, `ruc2`, `ruc3`, `ruc4`, `rucPen1`, `rucPen2`, `conCaratulado` | Empty |

The result row's magnifying glass calls `detalleCausaCivil('<redacted>', '<redacted>')`. A single search-and-open trace confirmed that the first argument matched the following request's `dtaCausa` exactly. The captured values for the other search controls are browser defaults observed in the walkthrough. Their necessity has yet to be tested.

The first case-detail request was `POST /relator/civil/modal/causaCivil.php`. Its observed form field was `dtaCausa`, carrying an opaque OJV token. The subsequent cuaderno switch sent the same single field with a different token value. The detail HTML supplies a token as the value of each `#selCuaderno` option. The change handler reads the selected option's value and passes it to `historiaCausaCuaderno`.

The folio tab requested `GET /relator/civil/documentos/docuS.php` with the query parameter `dtaDoc` and returned HTTP 200 with `Content-Type: application/pdf`. Each available PDF icon in **Doc.** submits its enclosing GET form.

The case header's **Texto de demanda** opened through `GET /relator/civil/documentos/docu.php` with the query parameter `valorEncTxtDmda` and returned HTTP 200. Request header and token values are omitted.

## Clave Poder Judicial and session expiry

The receptor selects **Todos los Servicios → Clave Poder Judicial** on the OJV home page and signs in through a modal. The observed flow went directly back to the OJV home page, with **Mi Consulta de Receptor** immediately available in the left menu.

The public modal's **Ingresar** button runs invisible reCAPTCHA before it submits the login. The normal browser flow can complete without showing an extra verification screen. An unattended server-side sign-in needs the authentication mechanism PJUD supports for this integration.

After expiry, a search returned `<p>Acceso denegado</p>` at the normal search endpoint. After sign-out, a previously available folio link returned the same HTML in its PDF tab. The user confirmed HTTP 200 for an access-denied response. Refreshing returned the receptor to the home page, and signing in again required a fresh search.

## Connect an existing OJV browser session

The Chrome extension runs read-only lookups from an explicitly paired OJV tab. It starts with the case's saved Competencia when available. The browser sends its existing OJV session cookie with the requests. The extension keeps opaque OJV references in the OJV content script and sends display data and short-lived local handles to the Notifica IA tab. It opens document PDFs directly on OJV when the response supplies a recognized document link.

1. Run `node --env-file-if-exists=.env.local scripts/build-ojv-browser.mjs --pilot`. In Chrome, use **Load unpacked** with the persistent folder printed by the build. On Windows it is `%LOCALAPPDATA%\Notifica IA\Chrome\OJV Pilot`. Use the same Chrome profile for Notifica IA and OJV. To move an existing unpacked installation to this folder, replace its old entry once and load the persistent folder. Both builds share the fixed development extension ID. For subsequent builds, reload that entry and refresh the app and OJV tabs. The regular build still writes `tmp/ojv-browser-extension` for repository development.
2. Start Notifica IA at `http://localhost:3000` with `OJV_BROWSER_ENABLED=true`. In PowerShell, set `$env:OJV_BROWSER_ENABLED = 'true'` and run `npm.cmd run dev -- --hostname localhost --port 3000`.
3. In a case, open **Documentos → Mi Consulta de Receptor** and click **Vincular pestaña de OJV**.
4. Open OJV in Chrome, sign in normally, then click the **Notifica IA · Conexión OJV** extension icon in that OJV tab. **OK** on the icon confirms the pairing.
5. Return to Notifica IA and click **Comprobar conexión**. Confirm the Competencia and the filters it requires, search, and open the detail or a PDF. If the session expires, sign in again in the paired tab and search again. If the tab was closed, pair a new one.

The extension tests use synthetic responses for all seven competencies. The signed-in Civil flow has been verified live. Search, details and PDF response formats for the other competencies still need live receptor-session checks. OJV may require **Mis Causas** for reserved Familia cases.

The development extension is scoped to localhost. Notifica IA talks directly to the installed extension, so restarting the local server with both tabs open preserves the existing pairing. Use **Comprobar conexión** after returning to the case. Pairing lasts for one Chrome browser session and clears when either paired tab closes. If Chrome restarts, pair again from the page and the toolbar. If the OJV session expires, sign in again in the OJV tab. The local mock remains available with `OJV_MOCK_ENABLED=true` and uses a separate synthetic account.

During the live test, Chrome showed a React hydration warning about the `data-new-gr-c-s-check-loaded` and `data-gr-ext-installed` attributes on `<body>`. Those attributes came from Grammarly. The OJV lookup and folio PDF previews succeeded.

## Rellenar automáticamente

In `http://localhost:3000/demandas/nueva`, choose the competencia, complete its OJV filters, and enter the ROL or RIT. **Rellenar automáticamente** uses the paired OJV tab. Build the extension with `npm.cmd run ojv:browser:build`, reload extension v0.4.0 or newer in Chrome, and refresh the Notifica IA tab before pairing.

Carátula works with `OJV_BROWSER_ENABLED=true`. To enable PDF extraction, also set the server-only `AI_GATEWAY_API_KEY` and `OJV_AUTOFILL_MODEL` locally and restart the dev server. Use a Gateway model that supports structured output and an account eligible for request-level Zero Data Retention. [AI Gateway model catalog](https://vercel.com/ai-gateway/models) · [Zero Data Retention](https://vercel.com/docs/ai-gateway/security-and-compliance/zdr)

The browser reads the PDF locally and sends the extracted text and page numbers for analysis. The suggestions stay in the draft until the user saves the demanda. The review supports one selectable row per address. When **Texto de demanda** is unavailable, the user can select a PDF from the case folios, including other cuadernos. The reader handles text PDFs up to 8 MB and 80 pages. For image-only scans, the user can select an available text PDF from the folios or complete the form manually.

## Production rollout

The [Controlled release workflow](../.github/workflows/release.yml) deploys an exact commit after QA and applies the committed migrations in each environment. Merging to `main` leaves deployment to that workflow. The release and Vercel build use Node.js 24.

1. For an internal pilot, run `npm.cmd run ojv:browser:build -- --production` and load `tmp/ojv-browser-extension-production` in Chrome. Its extension ID is `gdgaiglmihpbokmmniiamlchcldnjhel`. Use a separate Chrome profile or replace the locally loaded development copy, since both unpacked builds share that ID.
2. In the production Vercel project, confirm `APP_ORIGIN=https://www.notificaia.cl` and that system environment variables are exposed. Set `OJV_EXTENSION_ID` to the ID of the production extension and `OJV_BROWSER_ENABLED=true` when ready to enable the pilot. Both values belong in the Production environment. The browser connection and Carátula can be piloted at this stage.
3. To enable PDF extraction after confirming Gateway eligibility for request-level Zero Data Retention, set a production `AI_GATEWAY_API_KEY` as a sensitive environment variable and set `OJV_AUTOFILL_MODEL=google/gemini-3.8-flash` in that same environment. Trigger the controlled release after changing the settings.
4. From the canonical domain, sign in as a receptor and pair a signed-in OJV tab. Verify the result-row carátula and a case folio preview. After enabling the AI configuration, verify a synthetic structured extraction through the configured Gateway account before using court documents.

Production and store builds accept messages from the canonical domain and the supported Notifica IA pages. Use a private Chrome Web Store listing for an installed pilot with Chrome-managed updates. Build with `npm.cmd run ojv:browser:build -- --store`. Submit the contents of `tmp/ojv-browser-extension-store` for review, set `OJV_EXTENSION_ID` to the store-assigned ID, and verify that updates reach the same installed listing before the production rollout. [Chrome Web Store visibility](https://developer.chrome.com/docs/webstore/cws-dashboard-distribution) and [Chrome extension distribution](https://developer.chrome.com/docs/extensions/how-to/distribute)
