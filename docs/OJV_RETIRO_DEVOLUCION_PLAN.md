# OJV | Retiro y Devolución de Actuación

Planning record · Notifica IA · Updated 4 December 2026

| Section | Readiness |
|---|---|
| [Shared scope and decisions](#shared-scope-and-decisions) | Entry points agreed. Proposed technical design below. |
| [1. Retiro de Actuación](#1-retiro-de-actuación) | Main workflow documented. Timing and a few portal details need verification. |
| [2. Devolución de Actuación](#2-devolución-de-actuación) | Core rules reported December 4. Remaining evidence and clarification in §2.8. |
| [3. Implementation architecture](#3-implementation-architecture) | Proposed components, permissions, records and recovery. |
| [4. Development phases](#4-development-phases) | Phases 1 and 2 are complete. Phases 3 and 4 have simulators. Live writes remain gated. |

**How to maintain this file.** Update the relevant subsection in place as answers arrive. Record the date and evidence, distinguish portal behavior from our design, and resolve the corresponding open question. Later observations supersede early assumptions. Implementation and verification evidence is recorded in §5.

- **Observed** means visible in the screenshots. **Reported** means described by the receptor. Both reflect the examples studied, primarily Civil.
- **Decision** means the user selected the behavior for Notifica IA. **Proposal** means a recommendation awaiting design or technical validation.
- **Open** means evidence is missing. Never infer a court action succeeded from a local click.
- Examples below retain operational details while omitting party names. Original screenshots and questionnaire were supplied in chat on December 3–4. No private screenshots, credentials or signed documents are bundled here.

## Shared scope and decisions

OJV is the Oficina Judicial Virtual (also transcribed OBJ or OVJ in conversation). Use Spanish portal terminology in the product. The receptor announces an intended diligencia through a retiro, performs the work, prepares the estampo receptorial and normally returns the result with a PDF signed using firma electrónica avanzada (FEA). Notifica IA already handles the work, document preparation, signing and signed archive. The missing integration connects those steps to the court record.

The [PJUD workflow description, p. 177](https://www.pjud.cl/docs/download/6883#page=177) describes the receptor module, attachments and the mobile field-work path including georeferencing and, where applicable, photos or video. Public research did not establish a complete result catalogue or the exact expiry mechanism. Receptor observations are operational evidence, not legal deadline advice.

### Entry points agreed with the user

| Location | Intended experience |
|---|---|
| General navigation → **Retiros y Devoluciones** | Work across cases, initiate a retiro even without an encargo, search pending and completed records, handle a list one by one. Deadline indicators proposed. |
| Rol workspace → **Centro OJV** | Rename the current Documentos area. Preserve folios, cuaderno navigation, PDF previews and existing document access. Add Retiro and Devolución scoped to the current rol with prefilled case details. |

Share the same operations in both locations. A separate entry inside every encargo was discussed but never agreed. The general entry must accommodate cases outside a current assignment. Whether to create or link a local rol for an external case is undecided.

### Existing integration and technical boundaries

See [OJV integration handoff](OJV_INTEGRATION_HANDOFF.md) for infrastructure, pairing, earlier pilots and deployment context. The November 26 live Civil test used an existing manually authenticated Chrome session and the extension to retrieve folios and open PDFs in Mi Consulta de Receptor. The earlier server connector was a local mock. The December 7 Windows pilot verified one live Civil Retiro from a single confirmation in Notifica IA. See [the live pilot result](#521-live-windows-retiro-verified). Live Devolución, unattended login and independent mobile filing remain unverified. The official receptor mobile app is a separate system.

Starting points for later engineering review:

- [Rol document panel](../app/(protected)/roles/%5Bid%5D/documentos/OjvBrowserPanel.tsx), [case panel](../app/(protected)/roles/%5Bid%5D/documentos/OjvCasePanel.tsx), [case API](../app/api/roles/%5Bid%5D/ojv/route.ts).
- [Browser client](../lib/ojv/browser-client.ts), [protocol](../lib/ojv/browser-protocol.ts), [extension background](../browser-extension/ojv/background.js), [portal adapter](../browser-extension/ojv/portal.js), [extension tests](../tests/integration/ojv-browser-extension.test.ts).
- [Court catalogue](../lib/ojv/catalogo-tribunales.ts), [Civil search](../lib/ojv/civil-search.ts), [signing notes](FIRMAR%20DIGITAL%20IMPLEMENTATION.md), [Firmados](../app/(protected)/firmados/FirmadosCenter.tsx).

Reuse the known court filters, case reference parsing, paired session and cuaderno interaction where compatible. Verify actual controls, option values, identifiers, uploads, permissions and responses on these specific portal screens. Screenshots establish visible behavior only. No endpoint, selector, migration, new credential storage or hosting change has been agreed.

### Record relationships and reliability proposals

- Identify a case in its competencia, corte and tribunal context. Keep the entered letter, number and year alongside the full RIT returned by OJV (which can include a suffix), RUC and caratulado when available.
- A causa can have many independent retiros. Each belongs to one cuaderno and one receptor. Each contains one or more actuaciones, preserving each returned row even for a repeated party (see §1.3). Each row can have its own outcome and document. Link local encargo, diligencia and signed artifact when known without requiring an encargo.
- Preserve individual portal rows even when every visible field matches. Seek a stable OJV reference for the exact record and row. A receipt is unnecessary for an internal portal identifier to exist. If identity is ambiguous, require disambiguation before changing anything. Never merge by RIT, date, cuaderno, party or action alone.
- Separate portal state, local workflow progress and timing estimates. Preserve original labels, receptor/account context, confirmation evidence and history. A signed document alone proves neither filing nor closure.
- Recheck the intended case, account and rows before each consequential action. Prevent double clicks. On session loss, timeout or uncertain response, show an unresolved result, refresh and reconcile before retrying. Intentional repeated submissions are legitimate. Avoid automatic resubmission.
- Keep private case data and signed files scoped to authorized users. Use redacted or synthetic fixtures in tests. No live practice submissions solely for discovery.

---

## 1. Retiro de Actuación

**Purpose.** Announce the work the receptor intends to perform. One conflicting answer about repeated parties remains (§1.3). The steps below incorporate corrections from the later screenshots.

### 1.1 Find the cause

OJV path **Receptor → Retiro de Actuación**. The initial page has a Filtros toggle, dependent selects for Competencia → Corte → Tribunal, then RIT split into letter, rol number and year. Actions are **Consultar** and **Limpiar**. Example Civil search uses C.A. de San Miguel, 1º Juzgado Civil de Puente Alto, a Civil RIT.

Early descriptions said the lower sections appear after Consultar. The blank screenshot clarifies that headings, empty Causa controls and Retirar can already be visible. Actual case values and litigante rows populate only after a successful lookup. Proposed local behavior is to keep submission unavailable until usable data exists and invalidate stale results when the search changes.

| Causa field | Source and behavior |
|---|---|
| RIT | Read-only portal result, e.g. C-77-2099-D. Preserve the suffix. |
| RUC | Read-only portal result. |
| Tribunal | Read-only returned court. |
| Caratulado | Read-only case caption. |
| Fecha Retiro | Today's date assigned by OJV, read-only. Use the portal date. |
| Cuaderno | Editable selector populated by OJV. Exactly one per submission. |

OJV preselects a cuaderno. Observations include 2 for some C cases, 0 for E cases often having only that option, and 1 Principal in screenshots. **Never derive the default from the letter.** Respect the actual selection and let the user change it before assigning work. Different cuadernos can expose different parties. Reload them on change and prevent assignments from carrying over silently. Separate submissions are needed for different cuadernos. No expanded selector screenshot was available.

### 1.2 Existing activity warning

After Consultar, OJV may display **Advertencia** with “Existe un retiro activo para esta causa.” and **Ver retiros**. Decision: show this warning when present and allow proceeding. Even the same receptor, case, cuaderno, litigante and actuación may be repeated.

Ver retiros expands content inline above Causa, pushing the working form down without navigation. Preserve the form. Show RIT and Glosa once, then each returned group with Fecha, Receptor and a table of Parte / Tipo Actuación. No time, cuaderno or explicit per-group status is visible in that example. Preserve grouping and order. Do not assume every expanded entry is currently active or belongs to the signed-in receptor.

The active Retiro case example shows four groups for the same party and receptor. Two identical Notificación de demanda entries dated 2026/11/19, Requerimiento de Pago on 2026/12/03 and Embargo on 2026/12/04. Both repeated entries matter. See §1.6 for the timing discrepancy.

### 1.3 Actuación a Realizar por Litigante

OJV lists the litigante, Tipo Actuación a realizar and row controls. Preserve the full labels including prefixes such as DTE. (demandante), AB.DTE (its lawyer) and DDO. (demandado). The defendant is common but other parties can receive work. One screenshot shows Certificación saved for a DTE.

1. Pencil opens the row dropdown. Select a type. Green check saves the assignment and returns to the text display with pencil/trash controls. Red X is the cancel control. An unsaved dropdown choice cannot be relied on.
2. **Only parties with a saved assignment are included.** Blank rows are ignored even when left visible. The receptor tested this with two assigned parties and other untouched rows.
3. Trash removes a party from the working list. It does not delete the party from the case or local records. In OJV restoring a removed row requires consulting again. Users cannot add arbitrary parties.
4. Different parties can have different types within one submission. The initial questionnaire says one type per party and separate submissions for additional types. The December 4 follow-up explicitly says multiple types for the same party are possible. **Unresolved.** Seek a genuine example showing how to add a second type and how it appears afterward. Do not enforce uniqueness by party or invent an add-row control. No extra fields appeared when selecting a type.

**Decisions.** Suggest a matching demandado from the encargo when available. Leave inclusion to the user. Do not suggest an actuación from the requested diligencia at this stage. No encargo is required.

**Proposed simpler interaction.** Offer a blank “Sin seleccionar” choice, allow clearing a selection, show selected count and review only included rows. The integration can perform the equivalent green-check save and verify it for every selected row. Keep a way to exclude rows. A “Solo demandados” shortcut was discussed before discovering blank rows are ignored. It is optional and must never silently assign work to all DDOs. Require at least one saved assignment locally. The exact OJV empty-submit error is unknown.

### 1.4 Live action choices and 21 reported Civil examples

December 4 clarification: the list below describes Civil only. Laboral, Familia or other materias may differ. Actual differences remain unverified. The receptor reports the same choices across observed Civil parties and cuadernos. The following transcription normalizes capitalization and spacing (including “altercerista”). Verify exact labels and underlying values in OJV. Plan to populate Tipo de actuación on demand from the signed-in portal for the selected case, cuaderno and litigante, including when opening the pencil editor triggers loading. Refresh on context changes and discard stale responses. Never fall back to the Civil list for submission. Do not assume identical catalogues in untested jurisdictions.

| # | Tipo de actuación a realizar |
|---:|---|
| 1 | Audiencia prueba confesional |
| 2 | Audiencia prueba testimonial |
| 3 | Certificación |
| 4 | Embargo |
| 5 | Embargo con fuerza pública |
| 6 | Información sumaria de testigos |
| 7 | Informes |
| 8 | Inscripción / alzamiento registro |
| 9 | Lanzamiento |
| 10 | Lanzamiento con fuerza pública |
| 11 | Notificación al tercerista |
| 12 | Notificación audiencia de conciliación |
| 13 | Notificación de demanda |
| 14 | Notificación de sentencia |
| 15 | Notificación de solicitud |
| 16 | Notificación personal de otras resoluciones |
| 17 | Notificación por cédula de otras resoluciones |
| 18 | Notificación resolución que recibe la causa a prueba |
| 19 | Requerimiento de pago |
| 20 | Retiro especie |
| 21 | Retiro especie con fuerza pública |

### 1.5 Submit, confirm and retain the form

**Retirar** opens a confirmation modal. Observed wording:

> ¿Está seguro que desea efectuar el retiro?
>
> Si acepta, se ingresarán los datos tanto al sistema, como a la aplicación móvil según corresponda.

Choices are **Cancelar** and **Retirar**. Proposal: include the court, case, cuaderno and all selected party/action pairs in the local review. Cancellation leaves selections available. Only explicit confirmation should commit the operation.

The observed success modal has a green check and **OK**. Its wording for the example is:

> Retiro exitoso. Para practicar la(s) actuación(es): Notificación de demanda, deberá ingresar a aplicación móvil e incorporar georreferencia. En las demás actuaciones ingrese directamente a opción "Devolución de Actuación".

Preserve the actual returned message. It may name specific actions requiring mobile work. Do not hard-code this example or imply all types follow one path. The example establishes an instruction, not whether the portal technically enforces it.

- Record success only on portal confirmation. No visible receipt, downloadable document or submission identifier was reported. Preserve the response, selected details, date and confirmation time.
- The form stays populated after success. **Limpiar** resets it. Preserve this behavior and make the completed submission clear to avoid unintentional repetition.
- A successful record is expected to appear promptly under Pendientes. Refresh to reconcile when possible. A delayed listing must not trigger another submission.
- The submitted type cannot be edited in place according to the receptor. Correction involves explicitly eliminating the original and creating a new record. Keep the two records distinct.

#### Reported lookup and submission failures

These December 4 examples describe possible variants, not an exhaustive list of literal messages. Preserve actual portal wording.

| Example | Handling |
|---|---|
| La causa se encuentra reservada / confidencial | Respect authorization or designation restrictions, including reserved Civil, Familia and Laboral tutela cases. |
| El cuaderno seleccionado no posee litigantes asociados / No existen litigantes para el tipo de actuación | Check cuaderno (e.g. Tercería or Incidente versus Principal or Apremio) and whether parties are recorded in SITCI/SITFA. Never fabricate a party. |
| Ya existe un retiro vigente para la misma actuación y litigante | Later error notes mention a possible block. The observed general warning permits proceeding and duplicates exist. Distinguish advisory from explicit rejection. Respect the live response. |
| Causa no encontrada o tribunal no habilitado | Verify reference and court. Possible older pre-Ley 20.886 records, archived cases awaiting reopening or courts outside the module. |

### 1.6 Time, expiry and remaining uncertainties

**Reported operating rule.** Fourteen consecutive days including weekends from the actual hour and minute. The receptor understands expiry to close the record automatically without a returned result. The December 4 follow-up reiterates that uploading alone does not stop expiry. Closure must complete. No visible countdown, exact time or confirmed expired status label has been found. Both the expanded warning and the listing expose dates. A Fecha Diligencia timestamp is a different event.

**Contradictory evidence.** The November 19 entries were still visible in the expanded list alongside December 4, fifteen calendar dates later. The expansion may include history. Check whether those entries remained under Pendientes, moved elsewhere or could still be acted on. Their presence alone proves neither expiry nor continued validity.

**Proposed tracking.**

- Store the original OJV date separately from local confirmation time and its source. Use the authoritative portal timestamp if one becomes available. Respect Chilean court time and verify timezone and daylight-saving behavior before implementing exact arithmetic.
- For an in-app confirmation at 04/12/2026 10:35, an illustrative estimate is 18/12/2026 10:35. Network delay and unverified portal rules make this approximate.
- For externally created records with only a date, show a date estimate and unknown time. Never invent midnight, end of day or a minute countdown.
- Suggested indicators include Vigente (e.g. 10 days left), Próximo a vencer (e.g. 3), Vence hoy, Cerrado and Eliminado. Thresholds are undecided. Keep Expirado/Vencido provisional until confirmed. Never automatically close, eliminate or renew based only on a timer.

**Other unknowns.** Concurrent activity by different receptores on the same case is plausible but unconfirmed. Immediate re-entry after elimination is believed possible. Verify portal restrictions, exact expiry handling and differences beyond Civil when evidence becomes available. These do not block planning the core form.

---

## 2. Devolución de Actuación

**Purpose.** Find an existing record, report what happened for each litigante, attach the corresponding evidence and close the record, or explicitly eliminate it when the work will not proceed. This section reflects the initial walkthrough and screenshots. Updated with receptor answers on December 4. Treat error examples as reported variants until observed.

### 2.1 Two ways to search

OJV path **Receptor → Devolución de Actuación**. Filtros includes Competencia, Corte, Tribunal and **Estado Actuación** with **Pendientes** or **Realizadas**. Pendientes is shown in the example. Apply these common filters in both modes.

| Action | Supply | Leave unused | Intended use |
|---|---|---|---|
| Consulta por Fecha | Fecha Desde and Fecha Hasta (DD/MM/YYYY) | Rol Interno letter, number, year | All matching records in the range across cases for the selected filters. Process them one by one. |
| Consulta por RIT | Rol Interno letter, rol number, year | Both dates | All matching records for that case. Same case-entry convention already used in the software. |

Provide both modes. In Centro OJV prefill the current case. In the general area support date-based work and direct lookup. Proposal: make modes explicit, omit inactive values, validate complete ranges and case components, and distinguish empty results from failed requests. **Limpiar** is available. The receptor reports no maximum date span. Do not impose an arbitrary cap. Reset defaults remain unverified.

### 2.2 Lista de Retiros

Display the list only after a search. Query OJV so externally created entries can appear. This list serves a different purpose from the inline warning on the case form.

| Column | Behavior |
|---|---|
| COMP | Competencia |
| TRIBUNAL | Court |
| RIT | Case reference and magnifying glass opening this exact record |
| CUADERNO | Original cuaderno number and name |
| FECHA RETIRO | Original date, shown DD-MM-YYYY without time |
| CARATULADO | Caption |
| APP | Phone icon opens mobile records (§2.7). |

The magnifying glass is the key control. Whether the portal navigates or swaps views internally is immaterial to the user. Preserve the association with that specific row. The pending detail case A example shows two identical-looking 1 Principal entries on 19-11-2026 and another in 2 Apremio Ejecutivo Obligación de Dar on 03-12-2026. All three must remain independently accessible.

**Proposal.** Volver should restore mode, filters, results, page and scroll position. After a successful change, refresh affected rows and keep the user near the next item. No automatic bulk filing. If a row disappears, explain the confirmed outcome before advancing.

### 2.3 Detail and scope of controls

The header shows read-only RIT, Fecha Retiro, Caratulado and Cuaderno. Below it, **ACTUACIONES** presents one row per assigned party/action. Preserve the portal ordering and available information.

| Column | Observed or reported behavior |
|---|---|
| Doc. | Red PDF icon in examples. Determine what it opens. Distinct from the upload column. |
| Est. Notificación | Editable result dropdown specific to this row. |
| Actuación | Previously assigned type, displayed with a small arrow icon in examples. Meaning of icon unknown. |
| Fecha Diligencia | Display only. Can show date or date and time. |
| Litigante | Party associated with this work. |
| Info. Móvil | Mobile icon. Verify whether this detail shortcut mirrors the list modal. |
| Doc. Notificación | Blue Subir Archivo button per row. |

**Volver**, **Eliminar Retiro** and **Cerrar Retiro** appear below the entire table. The placement suggests record-level actions. The receptor confirms whole-record closure only.

Evidence from two examples:

- pending detail case A, 1 Principal, dated 19-11-2026. One Notificación de demanda row shows CERTIFICACIÓN and Fecha Diligencia 02-12-2026 15:30:28. That time cannot establish when the record was opened.
- pending detail case B, 1 Principal, dated 04-12-2026. A single detail contains Notificación de demanda for one party and Embargo for another. Both show 04-12-2026 and independent dropdowns, mobile icons and upload buttons. Unassigned parties were absent despite remaining visible in the original form. This resolves the earlier uncertainty about whether a multi-party submission produces one shared record. Each row requires an associated signed PDF. Reuse of identical bytes remains open.

### 2.4 Notification outcome catalogue

Keep three concepts separate:

1. **Estado Actuación** filters the list (Pendientes or Realizadas).
2. **Actuación** is the original intended work, fixed in this view.
3. **Est. Notificación** records the actual outcome per row. The receptor reports that choices depend on the assigned type. The dependency and complete sets still need inspection.

| Original type | Visible outcome | What remains unknown |
|---|---|---|
| Notificación de demanda | CERTIFICACIÓN | Other choices, default and validation |
| Embargo | CERTIFICACIÓN | Other choices, default and validation |
| Remaining 19 reported types | No expanded options captured | All mappings |

Certificación can also be an original type. Keep the two catalogues independent. A visible selected value is not proof of a required default or an exhaustive list.

**Preferred integration, pending live validation.** When the receptor opens an existing record, obtain Est. Notificación independently for each actuación from the paired OJV session. If options load on interaction, request them when opening the corresponding control. No manual catalogue, example for every type or artificial submission is required. A first encounter with a new type should work immediately when its portal format is supported.

- The extension already parses option labels and IDs for courts and appeal types. Inspect these new screens separately for embedded options or deferred responses. The existing htmlOptions helper filters positive numeric IDs. Preserve opaque portal values, display order, accents, placeholders, disabled state and current selection for both new dropdowns. Never infer meaning from position or assume the first item is a deliberate choice.
- Keep choices scoped to the authenticated session and exact case, record and row. Never reuse another materia’s options. Revalidate the selected value against current choices before submission. If changed, ask for reselection. If inaccessible, distinguish loading, empty, session expiry and unsupported format. Offer refresh or portal completion without guessing.
- Validate read-only against one naturally available record by comparing the portal and local choices, then expand coverage as other contexts arise. Test differing choices between rows, unfamiliar values and stale selections with synthetic fixtures. New labels need no release if the format stays compatible. A new portal flow may still require adapter changes.

### 2.5 Signed PDF and upload

Reported sequence per row:

1. Select Est. Notificación.
2. Press **Subir Archivo** under Doc. Notificación. OJV opens the operating system file picker.
3. Select the PDF containing the estampo with firma electrónica avanzada.
4. Check the upload result, repeat for applicable rows and review before closing.

**Proposed Notifica IA options.**

- **Seleccionar desde Firmados** to use an existing signed artifact without a download/re-upload round trip.
- **Subir archivo** to choose a local PDF.
- Suggest a candidate only when case, party and diligencia match reliably. Allow preview and explicit selection. Never silently reuse one party's file on another row.
- Preserve the original signed bytes, filename and association. Do not regenerate, merge, stamp or compress a signed PDF. Preview is separate from signature validation. Verify whether the extension can transfer and submit the unchanged file.
- Distinguish selected locally, upload in progress, upload acknowledged, failed and uncertain. Show which file belongs to each row and which changes already reached OJV. Upload may persist before closure. Verify before promising that Volver discards changes.

**December 4 rule.** Every actuación needs an associated electronically signed PDF, including an unsuccessful diligencia. Plan for FEA. Once OJV associates even one PDF, it blocks elimination of the entire record before closure. Warn before the first upload, identify the party and file, and allow review or cancellation before transmitting. Local selection alone has no portal effect. Never silently upload a suggested file. Refresh attachment state on reopening. File replacement, removal and whether removal restores elimination remain unknown.

#### Reported upload failures

| Portal example | Interpretation and recovery |
|---|---|
| El archivo debe ser formato PDF / Formato de archivo no válido | Reject Word, images or damaged PDFs. Check the actual file. |
| El archivo supera el tamaño máximo permitido | Scanned photos can make files large. Reports mention 10 or 20 MB by module. Verify the applicable limit before enforcing it. Prepare a smaller original and sign again if needed. |
| El documento no posee Firma Electrónica Avanzada (FEA) válida / Error al validar firma | Check certificate validity, simple versus advanced signature, alteration or reprinting after signing. Obtain a valid signed original. |
| El nombre del archivo contiene caracteres no permitidos / Error al subir archivo | Long names, accents or symbols such as # % & / ° may cause errors or stalled progress. Verify remote association before retrying. If needed simplify the transmitted filename while preserving signed bytes. |

Examples are reported, not guaranteed strings, exhaustive mappings or verified platform limits.

### 2.6 Closing, elimination and history

**Cerrar Retiro.** Reported December 4: all or nothing. Individual uploads may happen separately but no partial return is possible. Require an outcome and confirmed attachment for every row before offering closure. Review court, case, cuaderno, date, parties, outcomes and files together. Submit once for the whole record. A failed diligencia still requires documentation. Never mark individual rows returned just because they have attachments.

Success produces a brief popup. The receptor reports no receipt or certificate. Capture the actual text promptly, account, record, associated artifacts and observation time as internal history. Do not label this an official certificate. Refresh Pendientes and check Realizadas. Exact wording, prompts, subsequent screen and possible docket entries remain open.

**Eliminar Retiro.** Separate whole-record action for abandoned work or corrections. Some users eliminate and later initiate another record near expiry. No automatic renewal. Do not promise a reset of legal deadlines. Distinguish this operation from excluding a party in an unsubmitted form.

- Recheck portal eligibility. An associated PDF on **any** row blocks elimination. Explain why and disable it. If remote attachment state is unknown, reconcile before proceeding. Never remove documents to bypass the block.
- When eligible, review all affected parties and request explicit confirmation. On verified success preserve actor, time, response and local history. Keep the local case, assignments and signed archive. A later submission is separate.
- Distinguish elimination, successful closure and expiration. Disappearance from a filtered list alone proves none of them.

#### Reported closure failures

| Example | Proposed response |
|---|---|
| Debe adjuntar documento a todas las actuaciones antes de cerrar | Identify incomplete rows, retain acknowledged uploads and keep the whole record open. |
| El retiro se encuentra vencido / expirado | A browser left open may be stale after the reported 14 calendar days. Refresh and respect server state. |
| Error de comunicación con el tribunal / Servicio no disponible (Timeout) | Reported during peak hours (11–14) or SITCI/SITLA maintenance. Treat outcome as uncertain until checked. Never blindly repeat. |
| Error inesperado en el sistema / Sesión expirada | Inactivity may lead to a generic failure or ClaveÚnica/OJV login redirect. Reauthenticate, reload exact record and verify persisted rows before continuing. Reported 15–20 minutes is anecdotal. |

### 2.7 Mobile evidence and completed work

**Priority requested December 4: collect Fecha Creación, including time.** The phone remains visible even without any georeference. In the far-right App column it opens a modal labelled “Listado Busquedas” with Cerrar. An empty table means no mobile records are displayed. Distinguish this from an unavailable query or missing permission.

| Modal field | Meaning |
|---|---|
| CAUSA, RUC | Case identifiers. Preserve the parent record context. |
| Fecha Creación | Date and time the receptor confirmed the mobile georeference. The PJUD app records location then. |
| Fecha Retiro | Opening date only. |
| Archivos Retiro → Ir | Opens the official map showing where confirmation occurred. |

Observed active Retiro case example: Fecha Creación **02/12/2026 12:06:16**, Fecha Retiro **19-11-2026**. Preserve seconds, original string and source. Verify timezone before conversion. Never use this event to start the expiry clock or silently substitute it for Fecha Diligencia, signing time or filing time. It records a location event, without independently proving the result.

**Proposed first version.** Show “Fecha y hora de georreferenciación” alongside the corresponding record. Preserve every returned event, including repeated dates. Do not attribute a case-level event to a particular party without an explicit link. Support refresh after mobile synchronization. No event means no invented timestamp. Confirm whether Info. Móvil opens the same view and whether the portal requires evidence for particular types.

Defer embedded maps and coordinate storage in line with user preference. A later “Ver en OJV” action could invoke the existing authenticated Ir control if technically accessible. This may avoid building a mapping integration. Provider, reusable links and need for a maps API are unknown. Avoid persisting session-bound URLs or collecting location unnecessarily.

Realizadas is a confirmed search option. Its detail view, editability and treatment of expired or eliminated entries remain unknown.

### 2.8 Follow-up register

Updated December 4. IDs remain stable for later answers. Capture examples during normal authorized work only. Redact credentials, personal data and precise locations. No need to repeat answered questions.

| ID | Status and remaining evidence |
|---|---|
| D01 | Engineering verification. Read live choices, defaults and required state when available. No screenshot collection assignment. |
| D02 | Open. When does an outcome save and survive reopening? |
| D03 | Partial. Association blocks elimination before closure. Capture upload acknowledgment and reopened state. |
| D04 | Open. Preview, replace or remove an upload? Does removal restore eligibility? |
| D05 | Answered. Signed PDF required even for unsuccessful work. Example outcome still useful. |
| D06 | Partial. Every row requires a PDF. Can files be shared or multiple files attached per row? |
| D07 | Answered. Whole-record closure only. |
| D08 | Open. Which types block closure without mobile evidence? |
| D09 | Partial. Brief success popup. Capture wording, prompts and next screen. |
| D10 | Answered for receipt and certificate (neither). Any separate case folio or reference? |
| D11 | Open. Capture Realizadas list and detail, timing and available actions. |
| D12 | Open. Capture genuine elimination prompt, response and resulting list. |
| D13 | Partial. Any associated PDF blocks elimination. What about mobile evidence alone, history or recovery? |
| D14 | Partial. Automatic expiry after 14 calendar days reported again. Verify November examples, exact cutoff, label and where expired rows appear. |
| D15 | Open. Restrictions and timing after elimination and fresh submission. |
| D16 | Partial. App modal and Ir explained. Check detail Info. Móvil, red PDF and arrow. |
| D17 | Open. Source and precision of Fecha Diligencia, independent of mobile creation time. |
| D18 | Partial. Reported errors in §2.5. Confirm exact applicable limits when encountered. |
| D19 | Partial. No reported maximum range. Inclusivity, date basis, pagination and empty results pending. |
| D20 | Open. Volver and Limpiar behavior for filters, position and pending edits. |
| D21 | Open. Visibility across receptores and identification of identical rows. |
| D22 | Optional. If using Laboral or Familia, note only differences from the Civil screens, filters, outcomes, required evidence or permissions. No legal comparison or extra test filings needed. |
| D23 | Reported examples recorded in §§1.5, 2.5 and 2.6. Add actual messages and persistence behavior as encountered. |

Most useful next evidence: a repeated-party example (§1.3), before/after upload, closure popup, completed detail and an eligible cancellation. A short redacted recording is optional.
\n### 2.9 Proposed checks before release

- Exercise both query modes, both statuses, empty results, multiple pages if applicable, repeated identical rows and return-to-list continuity.
- Verify independent outcomes and unchanged signed attachments for multiple parties. Include a failed upload on just one row, navigation away and restoration of observed portal state.
- Test missing evidence, unsupported choices, stale data, account/session changes, cancelled confirmation, interrupted upload and uncertain closure with controlled fixtures.
- Test blocked elimination after a single upload, mandatory PDFs on all rows, empty and multiple mobile events, timestamp separation and transient success capture. Verify that closing and eliminating have distinct confirmations, history and reconciliation paths. Keep unverified behaviors pending until supported by evidence.

---

## 3. Implementation architecture

**Proposed baseline, December 4.** Sections 1 and 2 describe the workflows. This section defines how to build them. Names for new routes, commands and records are provisional. Verify portal contracts before freezing the schema. Start with Civil on a paired desktop browser. Keep materia-specific behavior behind adapters and enable each verified capability independently.

### 3.1 Components and ownership

```text
General workspace                 Centro OJV within a rol
        +------------------------+--------+
                                 |
                      Shared workflow components
                       /                       \
     Authenticated app API                 Browser client
       |                                       |
     Permissions, operation journal        Paired Chrome extension
     and signed version access             Background sender checks
       |                                       |
     Office database and archive           OJV tab and portal adapter
                                               |
                                      Receptor's active OJV session
```

OJV owns court state. Notifica IA owns local links, document versions, user decisions and its record of observed responses. Synchronization is on demand while connected. Offline history shows its last verification time. No unattended filing, credential collection or background retries.

| Layer | Responsibility and proposed changes |
|---|---|
| Navigation | Add protected general path /retiros-y-devoluciones. Preserve existing rol URLs and deep links when renaming Documentos. Trace the actual browser pathname before changing extension allowlists. Keep Folios and existing document features accessible. |
| Shared UI | Build one set of search fields, party editor, warning list, review dialog, result list, detail rows and operation feedback. General mode accepts free case lookup. Rol mode supplies a verified case context. Avoid duplicating submission handlers. |
| Client orchestration | Separate query state from editable drafts. Bind responses to a context generation. Ignore late responses after changing account, case, cuaderno or record. Preserve list navigation on return. Invalidate previews and confirmations when inputs change. |
| Application API | Add office-scoped endpoints for history, operation authorization, result recording, reconciliation and signed version access. Reuse withApiUser and existing access checks. The current rol OJV API is mock-gated. Keep it isolated from live writes. |
| Browser bridge | Extend lib/ojv/browser-protocol.ts and browser-client.ts with strict request and response schemas, protocol negotiation and per-feature capabilities. Existing clients must retain supported reads or receive an upgrade prompt. |
| Extension | Extend background.js sender checks and portal.js parsing through dedicated adapters for the two workflows. Keep session tokens, raw portal references and transient forms in the paired context. No generic URL, script or arbitrary request command. |
| Persistence | Add scoped records through an additive migration after discovery. Reuse RolCausa and existing document/signature relationships. No changes to how signatures are produced. |

### 3.2 Trust boundaries and protocol

The current bridge is v3, pairs for ten minutes and admits the intake path and matching rol paths. The existing readPdf action is intake-only. Keep those restrictions. Add only verified workspace paths to runtime checks and relevant build/manifest configuration. Explicitly deny court writes from intake. Test both development and store origins and extension IDs.

1. **Discover capabilities.** Negotiate supported reads and writes per competencia. If unsupported, keep folios available and offer a manual OJV path. Never send new actions to an incompatible extension.
2. **Read through constrained commands.** Proposed Retiro reads are lookup, selectCuaderno, listActive and readPartyOptions. Proposed Devolución reads are listByDate, listByRit, openRecord, readOutcomes, listMobileEvents and refreshAttachments. Preserve source labels and opaque values. Return normalized data and short-lived handles. Detect login HTML, permission denial and unexpected layouts separately from empty results.
3. **Bind identity.** Confirm the signed-in OJV receptor matches the intended authorized account before any write. Check app identity, office membership, case access when linked, document access and action-specific permission on the server. Decide delegated assistant permissions explicitly before enabling them. If identity cannot be established reliably, keep writes disabled for that flow.
4. **Authorize each write.** Proposed commands are submitRetiro, setOutcome if independently persisted, attachSignedPdf, closeRecord and eliminateRecord. The server issues a short-lived signed authorization bound to operation ID, action, actor, office, receptor, paired session, target and reviewed payload digest. Verify in the extension before dispatch and atomically claim once through the server. Send only scoped claims. Never embed a signing secret in the extension. Validate origin, sender tab, expiry and target again at execution.
5. **Serialize portal changes.** Allow one mutation at a time per paired account. Avoid overlapping navigation when portal forms share session state. Invalidate handles on re-pair, account switch, navigation that changes context or expiry. Re-read after manual edits in the OJV tab. A lost pairing requires fresh resolution before further action.

The app can restrict its own integration. A browser-reported success remains an observation by that client. Do not present local evidence as independent court certification. Reconcile against a fresh authorized read whenever possible.

### 3.3 Proposed logical records

All persistent records use internal IDs, office isolation and timestamps. Scope external observations to the receptor. Use tenant-safe foreign keys and enforce isolation in reads, exports and history. Review existing access and retention conventions before migration.

| Record | Minimum information | Invariants |
|---|---|---|
| OJV record | Office, receptor, optional RolCausa link, source, competencia, court codes and labels, RIT/RUC, caption, cuaderno, portal date, observed confirmation instant, last seen, raw and normalized status | Optional verified stable external reference. No uniqueness by displayed case fields. External lookup does not create a local rol implicitly. |
| Actuación row | Parent, reliable external row reference if available, party label and role, action code/label, observed outcome, diligence date and precision, optional local work links | Preserve repeated parties. No unique constraint on party name. Order is display metadata only. |
| Attachment evidence | Row, optional DocumentoVersion ID, source, filename, size, SHA-256 when known, acknowledgment and time | Distinguish local candidate from portal association. Keep history if replacement becomes supported. |
| Mobile observation | Parent, optional verified row link, source date text, precision, timezone if known, observed time | Multiple events allowed. No inferred party assignment or coordinate storage in initial scope. |
| Operation and immutable events | Unique attempt key, type, actor, target or provisional case, reviewed snapshot digest, stage, timestamps, sanitized response, reconciliation result | Persist intent before dispatch even when no external record exists yet. Append corrections without erasing earlier evidence. |

Index scoped lookups by receptor, case, observed status/date and unsettled operations. Only index a stable portal key as unique after proving its namespace and lifetime. Never persist a session-bound handle as a durable identifier. Without a stable key, retain separate observations and resolve the exact live row again. If indistinguishable, stop and direct the user to OJV. Avoid speculative matching across refreshes.

**Storage policy proposal.** Keep searches and unsent drafts transient by default. Persist confirmed operations, linked records and narrowly scoped evidence needed for recovery. A general date search need not import every unrelated case. Decide retention and external file archival policy before rollout. Restrict sensitive records to authorized users. Exclude PDF bytes, authentication material, raw HTML, names and location data from telemetry.

### 3.4 Operation lifecycle and recovery

Keep three independent dimensions: external record status (pending, completed, eliminated, expired or unknown plus original label), attachment state per row and the state of each local command. An estimated deadline is never a portal transition.

| Operation stage | Meaning | Next step |
|---|---|---|
| Prepared | Authorized review snapshot exists, no dispatch yet | Cancel or confirm the exact snapshot. Changed data requires fresh review. |
| Dispatched | One claim succeeded before the external effect | Disable duplicate clicks and block conflicting operations across tabs. |
| Acknowledged | Expected response observed | Save minimal evidence promptly. Refresh the exact target. |
| Verified | Fresh evidence confirms the effect | Update current projection, keep the event history and refresh dependent views. |
| Rejected | Explicit refusal with known outcome | Explain the error, correct inputs and create a new reviewed attempt when appropriate. |
| Uncertain | Response lost, ambiguous, or journal update failed after dispatch | Freeze conflicting actions, refresh and reconcile. Escalate unresolved ambiguity to manual review. |

Never hold a database transaction across a portal request. Use short transactions for claim and result recording. Duplicate acknowledgments must be safe to ingest. If the server becomes unavailable before claim, do not dispatch. If the browser closes after claim, recover the outstanding operation on next connection. A timeout or expired lock alone cannot authorize a replay. OJV and the local database cannot guarantee one atomic commit.

**Reconciliation by operation**

- Creation: compare pre-submit and refreshed records using trustworthy new references. Preserve explicit success even if listing is delayed. An identical preexisting row cannot prove the latest submission succeeded. A deliberately repeated submission gets a fresh review and key.
- Upload or outcome: refresh the exact row. A filename alone cannot prove content identity. Keep acknowledged evidence with its verification limits and never resend an uncertain upload automatically.
- Closure: check the corresponding completed detail when possible. Elimination: retain explicit confirmation and refresh eligibility. Disappearance from pending alone proves neither. Where independent verification is impossible, retain acknowledged or uncertain status with a visible explanation and documented manual resolution.

### 3.5 Signed document transport

Resolve Firmados selections to the signed output version through the existing signature relation. Recheck office, live access, deletion state and exact version at review and dispatch. DocumentoVersion exposes sizeBytes, mimeType and checksumSha256. Never select an unsigned source version merely because it is newest.

For a local file, calculate a digest of the selected bytes. A digest verifies transfer integrity only. Show signature verification status independently and leave final acceptance to OJV. Avoid persisting a second copy by default.

Prototype bounded, ordered transfer through the paired browser. Bind each chunk to the authorized upload, enforce length and sequence, verify the complete digest before composing the portal upload and discard temporary buffers on failure, timeout or completion. Test extension suspension and realistic large PDFs. Never place document bytes or session URLs in logs. If exact-byte transfer or targeting cannot be verified, offer manual upload and refresh. Do not execute closure as a side effect of uploading.

### 3.6 Decisions to settle through discovery

| Unknown | Conservative behavior until resolved |
|---|---|
| Portal IDs or receptor identity unavailable | Restrict ambiguous changes to manual OJV handling. |
| Multiple actions for one party | Preserve incoming rows and expose only supported editing controls. |
| Does choosing an outcome immediately save it? | Treat as potentially consequential. Keep draft edits local until the persistence boundary is understood. |
| Is a mobile event required for a given action? | Show available evidence and portal instructions. Avoid universal blocking inferred from one example. |
| Exact expiry and historical visibility | Display estimates with provenance. Never infer closure or purge history from age. |
| Replacement, archive policy, completed details and non-Civil layouts | Enable only individually verified operations. Keep unsupported paths accessible through OJV. |

---

## 4. Development phases

**Sequence.** Five delivery milestones. Start with Civil, pilot both read workflows in Phase 2, enable creation in Phase 3 and complete the supported filing workflow in Phase 4. Phase 5 expands access. Each subsection retains its own checks. Record evidence and limitations before enabling dependent features.

Before implementation and schema-dependent work, follow repository AGENTS.md in order: prisma migrate status, prisma migrate deploy, prisma generate. Safely clear a locked engine DLL and regenerate if needed. Avoid the interactive development migration command. Prepare reviewed additive SQL using the repository migration conventions. The present document changes no schema.

### Phase 1 — Portal discovery and shared workspace

Start with the existing paired browser. Use discovery findings to build the shared workspace.

#### Verify the live contracts

- Trace one authorized Civil case through both screens. Map filters, dynamic option loading, cuaderno changes, repeated rows, modal contents, paging, exact record references, account identity and session expiry.
- Identify where each operation becomes persistent, including row checkmarks, outcome changes and attachment selection. Observe write responses only during separately authorized genuine work. No throwaway court actions.
- Produce a capability matrix by materia, sanitized fixtures and expected normalized results. Record what survives refresh and what requires a fresh handle.

**Exit:** read contracts are reproducible. Unknown write behavior is explicitly gated. No need to collect all dropdown combinations or wait for every later-phase question.

#### Shared shell, pairing and compatibility

- Add protected general navigation and Centro OJV tabs behind flags. Preserve old links, Folios and document access. Implement shared context, loading, errors, empty states and reconnection.
- Extend protocol validation, capability negotiation, sender restrictions and adapter boundaries. Provide local synthetic fixtures with a visible simulation label and no path to production submission.

**Exit:** both entry points work with test data. Unsupported extension versions fail gracefully. Existing folio previews and intake still work. Reject unauthorized origins, paths, tabs, expired pairings and malformed messages.

### Phase 2 — Read-only Retiro and Devolución pilot

Requires Phase 1. Both consultation screens can progress independently.

#### Retiro consultation and local preparation

- Implement live lookup, inline existing records, portal-selected cuaderno, party refresh, actual action options and optional defendant highlighting. Include local editing, clearing, selected count and review summary.
- Keep submission unavailable. Local preparation must not send a mutating portal command. If an editor cannot be inspected safely, gate that control.

**Exit:** compare case fields, options and warning groups against OJV. Switch cuadernos rapidly without stale parties. Verify blank rows are excluded, identical records remain separate and no encargo is necessary.

#### Devolución consultation and mobile timestamps

- Implement date and RIT search, both statuses, paging where available, exact-row detail, dynamic outcomes, observed attachments, mobile modal reads and return navigation.
- Render second-level georeferencing time separately from opening and diligence dates. Handle no evidence, several events, inaccessible details and unavailable completed fields.

**Exit:** demonstrate the repeated-row and two-party examples with fixtures and compare available reads to the paired portal. Confirm read-only mode creates no filings or uploads. Release to a limited read-only audience if both query flows pass.

### Phase 3 — Secure operations and live Retiro

Requires Phase 2. Establish authorization and recovery before enabling creation.

#### Durable operation history and authorization

- Review actual schema and permissions, resolve delegation policy, implement additive migration, scoped APIs, operation journal, claims, history and recovery. Add source-aware timing estimates and last-refresh indicators.
- Implement server authorization and extension verification. Keep all live mutations off. Test failure paths with a simulator.

**Exit:** negative cross-office, wrong receptor, wrong document, replay, duplicate tab, payload tampering and stale-handle tests pass. Simulated disconnects before and after dispatch recover correctly after reload. Verify migration on a representative non-production database and continued operation of existing readers.

#### Controlled Retirar submission

- Apply only reviewed assignments using the portal save semantics. Verify the complete included set before final submission. Abort on stale or extra assignments. Handle cancel, confirmation, instructions, inline warnings and intentional repeats.
- Preserve populated fields, refresh relevant listings and journal the outcome. Support uncertain results without automatic retry.

**Exit:** fixture tests cover cancellation, rejection, duplicate clicks, intentional repeats and lost success responses. Validate a separately authorized genuine submission against OJV before widening access. If unavailable, keep live creation gated.

### Phase 4 — Signed documents and live Devolución

Requires the shared controls from Phase 3. Existing external records can be handled even if creation remains disabled. Verify upload behavior before enabling attachments. Gate closure and elimination independently.

#### Outcomes and signed PDF association

- Add per-row outcomes, Firmados picker, optional local file, preview, byte verification and deliberate upload. Explain the elimination consequence before dispatch. Track partial preparation independently of whole-record closure.
- Refresh after each association. Support recovery from one failed row without retransmitting successful rows. Enable replacement only if independently verified.

**Exit:** demonstrate exact-byte preservation, mixed outcomes, invalid files, stale versions, interrupted transfer and blocked elimination after one association. Verify acknowledgment and persistence on a genuine authorized upload before wider release.

#### Cerrar, Eliminar and end-to-end reconciliation

- Close only after reviewing every required outcome and confirmed attachment. Capture transient feedback and refresh completed records.
- Implement explicit whole-record elimination with a fresh eligibility check. Preserve history and never automatically create another record. Restore list position after each operation.
- Validate workflow continuity from rol and general views, including records originating outside Notifica IA.

**Exit:** tests cover incomplete rows, unsuccessful diligencias with signed evidence, late expiry, cancellation, attachment arriving in another tab, ambiguous responses and completed history. Verify each live operation during legitimate work or leave that individual switch disabled.

### Phase 5 — Release and expansion

Requires acceptance evidence for each capability being released. Additional materias can follow the Civil release.

#### Release, monitoring and additional materias

- Run repository lint, type checks, integration tests, production build, extension build and targeted browser regression tests using isolated fixtures. Inspect desktop and narrow layouts, keyboard access, dialogs, long party names and reconnect behavior. Unsupported devices should explain the paired desktop requirement.
- Publish compatible extension support before enabling corresponding app features. Pilot per office, receptor, materia and operation. Monitor sanitized counts of errors, uncertain attempts, stale sessions, reconciliation delays and unsupported layouts.
- Roll back by disabling affected commands server-side, preserving reads and history. Reconcile in-flight attempts separately. Disabling the app cannot reverse a completed court action.
- Add Laboral, Familia and other competencias after running the same discovery and acceptance checks against their actual screens. Evaluate direct official-map navigation, richer reminders and optional shortcuts separately.

**Exit:** document supported versions, permissions, verified operations, known limitations and recovery instructions in the handoff. Record test results using redacted references. A passing mock test alone does not establish live filing support.

### Delivery tracker

Track implementation links, tests, pilot evidence and remaining limitations here. Distinguish fixture tests, live verification and release for each operation.

| Phase | Deliverable | Status |
|---|---|---|
| 1 | Portal discovery and shared workspace | [Shared shell, fixtures and Civil observations](OJV_PHASE_ONE.md). Partial live verification. No release or court writes. |
| 2 | Read-only Retiro and Devolución pilot | [Local pilot](OJV_PHASE_TWO.md) behind flags. Paired Civil reads, corrected grids and page transitions verified with 0.7.1. No external rollout. |
| 3 | Secure operations and live Retiro | Durable simulation verified in §5.5. Live Civil Retiro verified and released for the enrolled account through the private Windows pilot in §5.22. |
| 4 | Signed documents and live Devolución | Devolución simulation verified in §5.6. Live upload, closure and elimination gated. |
| 5 | Release and expansion | Account-scoped production pilot released. Documentos pairing verified in §5.23. Production folio retrieval, wider rollout and live Devolución remain pending. |

---

## 5. Implementation

**4 December 2026 · Local Civil pilot · Chrome extension 0.7.1**

The sections above preserve the original plan. This log records what we built, what we observed in OJV and which assumptions changed during testing. Where the early discovery notes and the repeat tests differ, use the repeat findings below.

We tested two authorized Civil cases at the 1º Juzgado Civil de Puente Alto and one authorized withdrawal date. The notes call them **case A** and **case B**. The date search covered other matters at the same court, so we compared counts and opened only the authorized match. We made no court filings, saved no party assignments or outcomes in OJV, uploaded no documents and closed or deleted no retiros. Nothing was deployed externally.

### 5.1 Phase 1 — Discovery and shared workspace

**Outcome.** We established both entry points, extended the existing paired browser and traced both court screens manually. This gave us enough information to start a Civil consultation pilot. Some questions from discovery were answered during Phase 2. The persistence and authorization questions for court writes remain open.

#### What we built

- Added **Retiros y Devoluciones** to protected navigation at `/retiros-y-devoluciones`. A receptor can work without an encargo or an existing local rol. A lookup does not create or link a rol.
- Renamed the rol's Documentos tab **Centro OJV** when the workspace flag is enabled. Existing `?tab=documentos` links still open Folios. The original document list, cuaderno navigation, previews and intake remain available. Retiro and Devolución share the same workspace and receive the current case context.
- Added connection, loading, empty, error and reconnection states. Development simulation is visibly labelled, uses synthetic records and has no submission command. The general and scoped views can be exercised without using court data.
- Built extension **0.6.0**. Its first capability check explicitly reported the new operations as disabled. The bridge checks origin, allowed path, top-level frame, tab binding, message shape and pairing expiry. The general route initially accepted connection commands only. Existing PDF access retained its own restrictions.
- Kept pairing in Chrome session storage. Preparing a link opens a ten-minute window to approve the OJV tab. The established pair has its own ten-minute lifetime. This is independent of the court login. Re-pairing or reloading a court view can invalidate earlier references.
- Ran the repository Prisma startup sequence. All 63 migrations were current, there was nothing to deploy and the client was regenerated. Neither phase introduced a schema migration, a credential store or a background court login.

#### What the portal actually showed

| Observation | Implementation consequence |
|---|---|
| Civil is option **5** on the two actuación screens. Folios uses **3**. The tested Corte de San Miguel was **91** and tribunal **364**. | Keep the actuación catalogue separate. Wait for dependent options to populate and ignore stray non-option text. Never infer all court codes from the Folios connector. |
| Retiro returned a RIT with an additional suffix, case caption, RUC, tribunal, portal date and a selected cuaderno. | Preserve returned strings and the portal's selection. The RIT typed for lookup and the displayed RIT can differ. |
| Case A had Principal and Apremio. The visible grid changed when we switched books. | Re-read the parties after every change. Phase 2 corrected our initial interpretation of the grid rows. |
| Case A returned **zero pending** and **seven completed** records. Several repeated the same RIT and cuaderno. | An explicit empty response is valid. Keep every list row independently addressable, even when visible fields repeat. |
| Case B supplied the missing pending example with **four pending** records. | We could compare an open detail against completed history without creating a test retiro. |
| A pending detail had a per-row outcome selector, diligence time and upload control. Completed detail omitted the outcome and upload columns. | Parse the two layouts separately. An unavailable field carries no implied outcome or attachment status. |
| The list's APP shortcut opened **Listado Busquedas**. The detail's Info. Móvil shortcut opened **Mapa Geo Referencia** with precision and media tabs. | These shortcuts serve different purposes. Read creation time from APP. A media tab alone establishes neither file availability nor an event for a specific party. |
| Volver restored the list. A full court reload returned to the welcome screen. The receptor menu and account display name were visible. | Reopen the relevant screen and obtain fresh row references after refresh. A visible name or menu cannot establish stable account identity for a future filing. |

The portal exposed other materias in its menus. Only Civil was traced end to end for consultation. We deliberately left the warning variants, paging and date search for paired testing. We also left the first potentially persistent interaction in each editor untouched.

#### Phase 1 evidence and handoff

The extension build, TypeScript, targeted lint and **13 targeted tests** passed at the end of this phase. Tests covered legacy bridge behavior, rejected senders and malformed requests, expired pairing, repeated synthetic records, empty results and initial rendering of both entry points. The isolated HTML replay parser exercised synthetic references. The later live adapter uses the paired tab's rendered controls.

See [Phase 1 discovery notes](OJV_PHASE_ONE.md), [shared workspace](../components/OjvWorkspace.tsx), [browser protocol](../lib/ojv/browser-protocol.ts), [extension background](../browser-extension/ojv/background.js) and [workspace tests](../tests/integration/ojv-workspace.test.ts).

### 5.2 Phase 2 — Read-only Civil pilot

**Outcome.** Both consultation workflows ran through the paired general workspace. We compared results with the authenticated portal, fixed discrepancies and repeated the affected flows. The pilot remains local and opt-in. The tests establish read behavior only.

#### First implementation · extension 0.7.0

Protocol 2 added a bounded set of consultation requests and validated results. The adapter uses the visible controls in a dedicated, manually authenticated OJV tab. The user opens the corresponding Receptor screen and keeps its filters available. The app sends structured filters and temporary row handles. It cannot supply arbitrary selectors, scripts, upload paths or court write commands through this protocol.

**Retiro.** Load the Civil court catalogue, choose the tribunal and consult by RIT. Display the returned case fields, selected cuaderno, warnings and parties. The user can highlight demandados, select or clear an action for each available party and review the selected count. Blank rows are excluded. Drafts live in the current view and can be lost on navigation, another lookup or a book change. No portal pencil, checkmark, removal or Retirar control is activated to prepare the draft.

**Devolución.** The general workspace supports RIT and date range searches for Pendientes and Realizadas. The scoped entry keeps the current RIT. Only the active search mode contributes query values. Date validation checks calendar dates and order without imposing an unverified maximum range. Each result has a temporary handle tied to the paired client and actual portal row. Detail, APP and Volver use those references. The adapter rejects stale or changed rows instead of guessing from the caption or RIT.

**Mobile evidence.** APP events preserve the original Fecha Creación string down to seconds. The display keeps georeferencing time, Fecha Retiro and Fecha Diligencia separate. It supports multiple events, a confirmed empty list, unavailable evidence and manual refresh. We do not convert the timezone, infer a party association, calculate expiry from the mobile event or store map coordinates. Attachment names are displayed only when recognizable in the visible markup.

#### Pairing difficulties and recovery

The court session expired between discovery and paired testing. The local server also had to be made reachable from the same Chrome profile on the configured development origin. Once signed in, the user initially had to go through a rol to prepare the connection. Clicking the extension icon first appeared to do nothing. The Folios error also mentioned **v0.3.0**, which made it look as if localhost was using an older extension.

We traced the version text to a hardcoded fallback. The new protocol worked in the existing paired tab. The toolbar click had previously returned silently when no pending pairing request existed. We removed the misleading version hint, clarified the order in both workspaces, added badge and tooltip feedback, and made the successful handshake report the installed manifest version. The user confirmed **0.7.1** in the app. We did not establish why the court required another sign-in on that particular attempt.

#### Live discrepancies, fixes and repeat results

| Finding during the pilot | Change and verification |
|---|---|
| The first adapter found no parties. Our Phase 1 interpretation counted two hidden jsGrid editor templates as litigants and described the changing rows as history. | Read visible body rows as parties. Use the shared catalogue only when the templates agree. Case A matched **seven Principal parties** and **five Apremio parties**, in order. All **21 action labels** matched the shared catalogue for every displayed row. Restrictions inside an activated individual editor remain unknown. |
| Local choices could become misleading after changing cuadernos. | We selected two parties locally, verified a count of two, switched books and verified zero selections with the refreshed five-party list. The portal-selected book was respected. A rapid-switch stress test remains outstanding. |
| Four warning tables shared one parent. Dates and receptor names were held in display inputs. Reading the parent as plain text lost group boundaries and metadata. | Read each table with its own date and receptor inputs. Case B displayed four groups, including repeated entries. Expanding them preserved an existing local selection. We cleared it after verification. |
| A one-action detail appeared as three rows because hidden header templates were included. | Restrict parsing to visible grid body rows. Pending and completed examples each matched **one actual row**. Two pending examples exposed **four** and **three** outcomes respectively. The completed example exposed no outcome selector. |
| APP and detail timestamps could look identical in a particular example. | The paired APP read preserved second precision independently of the diligence field. The synthetic suite also covers multiple events, empty evidence and inaccessible details. |
| The 3 December 2026 pending search returned 20 first-page rows in both systems, but the original adapter missed the seven-page jsGrid pager. | Recognize jsGrid's numbered and English navigation controls, expose Spanish labels and show the current page. Pages one and two each matched **20 rows**. We opened the authorized match on page two and Volver restored page two. |
| Switching from page two of the date search to case B left OJV on **page 2 of 1**. The portal showed no rows and the adapter timed out. | Reopening Devolución recovered the list. The workspace now retains the current first-page handle while filters change and uses it before a replacement query. We repeated the transition live and got **all four pending rows on page one** in both systems. This last fix was in the web app and required no further extension reload. |

#### Verification record

| Check | Evidence |
|---|---|
| Automated tests | 13 targeted tests after Phase 1, 17 during the initial pilot and **18 passing** after adding the page-reset regression. Synthetic cases cover duplicate rows, two assigned parties in one detail, blank exclusions, different outcomes, unavailable completed fields and invalid protocol requests. |
| Build and static checks | Extension build, TypeScript, targeted ESLint and diff whitespace checks passed. A full production release build and repository-wide regression run were outside this verification. |
| Paired browser | General workspace tested with two authorized Civil cases and one authorized date. Corrected reads were repeated with 0.7.1. The final view showed the four authorized pending records. |
| Release | No production deployment or office rollout. Other materias, durable operations, signing, uploads, closure and elimination remain outside this pilot. |

See [Phase 2 notes](OJV_PHASE_TWO.md), [pilot interface](../components/OjvPilot.tsx), [request and result schemas](../lib/ojv/pilot.ts), [court adapter](../browser-extension/ojv/pilot.js), [synthetic pilot](../lib/ojv/pilot-demo.ts), [pilot tests](../tests/integration/ojv-pilot.test.ts) and [extension regression tests](../tests/integration/ojv-browser-extension.test.ts).

### 5.3 Running the current pilot

1. For local paired reads, set `NEXT_PUBLIC_OJV_WORKSPACE=true`, `OJV_BROWSER_ENABLED=true` and `NEXT_PUBLIC_OJV_SIMULATION=false`. Restart the development server on `http://localhost:3000`. For synthetic examples, enable simulation in development instead. The public flags take effect when the app is started or rebuilt.
2. For a lasting local pilot installation, run `node --env-file-if-exists=.env.local scripts/build-ojv-browser.mjs --pilot`. Load or reload from the persistent folder printed by the build. On Windows it is `%LOCALAPPDATA%\Notifica IA\Chrome\OJV Pilot`. Refresh the app and court tabs after updating. Use a dedicated OJV tab without unfinished work.
3. In **Retiros y Devoluciones** or **Centro OJV**, click **Vincular pestaña** first. In the already signed-in OJV tab, click the extension icon. Return to the same Notifica tab and click **Comprobar conexión**. Verify the reported version. An existing valid court session can be reused. A new Notifica tab needs its own pairing.
4. Open **Receptor → Retiro de Actuación** or **Devolución de Actuación** in OJV to match the selected workspace view. Expand filters and load Civil courts. After expiry or a stale reference, check both sessions, reconnect as needed and repeat the lookup.
5. To reproduce the targeted automated checks, run the following from the repository root.

```powershell
npx vitest run tests/integration/ojv-browser-extension.test.ts tests/integration/ojv-workspace.test.ts tests/integration/ojv-pilot.test.ts
npx tsc --noEmit
```

### 5.4 Outstanding work before wider access or Phase 3 writes

- Repeat the full paired workflow from a real rol in **Centro OJV**, including prefilled court matching, Folios, existing document links and reconnect behavior. The scoped shell has automated coverage. The live comparison above used general navigation.
- Exercise rapid book changes, additional warning layouts, actual attachment variants, missing mobile permissions and recovery after manual portal navigation. Verify wide and narrow layouts, keyboard use and long party names before broader release.
- Establish a reliable account and office authorization check. A valid pairing, a receptor menu and a display name alone cannot authorize a filing. Verify actual court timeout behavior separately from the extension's local timer.
- Resolve multiple actions for one party, per-party editor restrictions, attachment identity, timezone, expiry and the exact persistence boundary of every write. Observe writes only during separately authorized genuine work. Never use a throwaway court action to settle these questions.
- Before enabling Retirar, implement the Phase 3 authorization, durable operation history, explicit review, duplicate protection and uncertain-result reconciliation described above. Keep upload, outcome changes, Cerrar and Eliminar gated for their own phase. Do not treat a successful consultation or local review as proof that anything was filed.

### 5.5 Phase 3 — Durable Retiro simulation

The development simulator journals the exact reviewed cause, cuaderno and selected assignments. The server scopes operations to the authenticated app user and office. A two-minute authorization binds the attempted operation, synthetic receptor, review context and payload digest. An atomic claim and a database constraint prevent a second dispatch while an attempt is unresolved. History lists prepared, dispatched, acknowledged, verified, rejected, uncertain and cancelled stages. Reconciliation reads a simulated receipt separately from the journaled response. Pending read-only results can display a date estimate based on the OJV date and 14 calendar days. The interface identifies the hour as unavailable.

**Read-only identity observation, December 4.** In a fresh tab sharing the authenticated Chrome session, the top account control showed a display name and sign-out. **Mis Datos/Clave Poder Judicial** displayed the account RUT as a heading under `#formMisDatos`. Opening this view changed the main screen. The profile can serve as an identity source after an office provisions a trusted mapping and the extension proves that the account stays the same through dispatch. The RUT itself is excluded from these notes. No profile fields were edited.

The simulator is opt-in in development with `NEXT_PUBLIC_OJV_SIMULATION=true`, `NEXT_PUBLIC_OJV_DURABLE_SIMULATION=true` and a server-only `OJV_SIMULATION_AUTH_SECRET` of at least 32 characters. Use a disposable database with the additive migration applied. The durable path accepts the fictitious Civil case `C-77-2099` and its fixture assignments. The existing synthetic consultation remains available without the durable flags.

**Verification.** The additive migration applied to a disposable PostgreSQL 17 database seeded with the relevant office, user and role definitions. The 24 targeted OJV tests passed, including tests with the restricted runtime role for cross-office isolation, concurrent claims, replay, payload changes, cancellation, intentional repeats and reconciliation after a lost response. The journal and simulated receipt tables expose no read grants to the anonymous or authenticated Data API roles. The migration awaits application in the target environment.

**Live case outcome, December 4.** No retiro was submitted in OJV for **Civil pilot case A**, Civil, **1° Juzgado Civil de Puente Alto**. Phase 3 testing created no court record for this case, so there is nothing from the test to delete.

Live authorization, extension-side verification, portal assignment editing and submission, and independent reconciliation against OJV remain pending. Account mapping and delegation must be settled before dispatch. Verification with genuine work requires the actual cuaderno, party and actuación to be included in the review.

### 5.6 Phase 4 — Simulated Devolución

The development fixture `C-77-2099` supports per-actuación outcome selection, PDFs from **Firmados de ejemplo** or a local file, preview, explicit association review, simulated closure and separate simulated elimination. The simulator parses PDFs and compares the reviewed SHA-256 and length before association. The 10 MiB limit applies to this fixture. PDFs stay in browser memory. The Firmados fixture represents a stable example version and contains no real electronic signatures. The current simulator does not query the real Firmados archive or authenticate FEA.

Every row needs an outcome and a PDF to close, including a **Fallida** row. The first PDF association blocks elimination. An eligible whole-record elimination remains visible in the simulation history. The simulator keeps state while navigating within the current workspace. Reloading or switching workspace instances starts a new simulated session. Competing reviews, lost responses and expiry use controlled in-memory fixtures.

**Browser verification, December 4.** In the general workspace, Chrome confirmed that cancellation left elimination available, the first association blocked elimination, incomplete rows blocked closure, and the completed record reopened under **Realizadas** with both PDF associations. A separate eligible record was eliminated in the simulator and could be reopened from the simulated history.

**Automated verification.** All 30 targeted OJV tests passed. The Phase 4 cases cover byte integrity, invalid PDFs, stale versions and outcomes, duplicate dispatch, partial preparation after rejection, expiry, a lost response, and membership in the completed list. The suite also verifies that the live bridge rejects association, closure and elimination commands.

**Live outcome, December 4.** No PDF was uploaded to OJV and no live devolución was submitted, closed, or eliminated. The live browser bridge remains read-only. Office-to-receptor authorization, actual Firmados integration and FEA verification, durable Devolución operation records, extension transport, and authorized portal verification are pending. The hosted database was left unchanged after Prisma reported divergent migration history. The startup sequence ran against an isolated PostgreSQL fixture before implementation.

### 5.7 Live Retiro preparation

**Receptor profile check, December 4.** Extension 0.7.2 can read the single visible RUT heading from the official OJV profile in the paired tab. The extension encrypts the RUT and a fresh challenge with the public key configured at build time. Notifica IA verifies the challenge against the authenticated app user, office, current receptor assignment, and expiry. The app displays the comparison result. This check creates no write permission or court authorization. The live bridge still reports `writes: false`.

The check is opt-in through `OJV_RECEPTOR_CHECK_ENABLED`. Configure the server-only `OJV_RECEPTOR_BINDINGS`, `OJV_RECEPTOR_CHECK_SECRET`, and `OJV_RECEPTOR_CHECK_PRIVATE_KEY` for the pilot. Build the extension with the matching `OJV_RECEPTOR_CHECK_PUBLIC_KEY`. Open **Mis Datos/Clave Poder Judicial** in the paired OJV tab before pressing **Comprobar receptor** in Notifica IA. The current result only describes the profile at the time of the check. Live dispatch still needs fresh identity verification, authorization for the exact reviewed operation, and one-time claim handling.

**Automated verification.** All 33 targeted OJV tests passed. Synthetic identity tests covered legitimate and mismatched profile evidence, challenge tampering and expiry, office and actor scoping, hidden or ambiguous headings, and commands from an expired pair or the intake view. The extension build, TypeScript, and targeted lint passed. No real receptor assignment was configured as part of testing.

**Retiro form observation, December 4.** A blank **Retiro de Actuación** view showed the visible button `#retirar`, with type `button`, next to the litigante grid `#gridRet`. No case was loaded and the button was left untouched. The editor save controls, confirmation, and late-response reconciliation still need implementation and verification.

**Migration provenance, December 4.** The five BHE migrations reported missing from this checkout are present on local branch `codex/siiintegration` at `cf8cc21016`. The simulation, submission and PDF recovery files match the applied checksums. The initial Office BHE and BHE runtime-access files differed from all matching versions found in reachable local Git history. Recover and verify the two original files before reconciling the hosted database. The hosted schema and migration table were read only. The required Prisma sequence was completed using the disposable fixture.

**Designated receiver and one-time authorization, December 5.** The user confirmed the intended Notifica IA and OJV accounts. The active app user and office were verified with a read-only lookup. The receptor assignment and cryptographic keys were provisioned only in the ignored local environment. After the user loaded the persistent pilot build and signed in, the extension reported a paired connection and Notifica IA confirmed that the visible OJV profile matched the office assignment. This was a read-only check.

The development-only Retiro authorization endpoint requires separate short-lived receptor checks for preparation and claim. It binds each authorization to the app user, office, receptor, operation ID, context and exact reviewed target and assignments, including both court codes. The database permits a single claim for that attempt. At this checkpoint, the authorization endpoint was disabled in the local configuration and the OJV dispatch adapter had yet to be built.

The 34 targeted OJV tests passed on the isolated setup, including concurrent claim, replay, profile mismatch, scope, expiry and reviewed-target checks. No court action was performed. The hosted migration history remains unresolved and the hosted schema was left unchanged.

### 5.8 Retirar adapter behind the local pilot gate

Extension 0.8.0 connects the exact reviewed assignments to the server’s one-time claim. The server signs a short-lived dispatch receipt with a separate Ed25519 key after the claim is recorded. The extension checks the receipt against the paired tab, its own receptor evidence, and the reviewed case. It reopens the case, checks the RIT, RUC, court and cuaderno, saves only the reviewed rows, and checks for a single matching OJV confirmation prompt before pressing its final button. The adapter rejects ambiguous rows, preexisting selections, a changed receptor, an expired grant, or a revoked pairing. A missing or ambiguous portal response stays unresolved and is never retried automatically.

The dispatch key is separate from the profile encryption key. Use `OJV_RETIRO_DISPATCH_PRIVATE_KEY` on the local server and the matching `OJV_RETIRO_DISPATCH_PUBLIC_KEY` for the local extension build. The server also requires `OJV_RETIRO_AUTHORIZATION_ENABLED=true`. The gate remains off and the installed persistent pilot was left on its read-only build. The production and Web Store build targets reject a Retiro dispatch key.

**Verification, December 5.** All 38 targeted tests passed. They covered the signed receipt in the isolated database, simultaneous claim, wrong or revoked pairing, changed receptor, receipt replay, exact row and action, confirmation, and loss of acknowledgment. The signed-in OJV session could not be reused for further read-only inspection during this round. No real OJV submission occurred. Before enabling the pilot, verify the editor, confirmation and success controls during authorized genuine work. The adapter journals acknowledgment separately from confirmation in **Pendientes**. Independent reconciliation of an ambiguous result remains pending.

### 5.9 Hosted journal and live pilot preflight

The two original BHE migration files were recovered from the original SII work history. All five BHE files were restored with exact matches to the hosted checksums. The user approved applying the pending additive Retiro journal migration. Prisma applied only that migration. A final status check through the regular repository path reported all 69 migrations up to date. The three journal tables have row-level security enabled and allow reads by the app runtime role. The authenticated Data API role has no read grant on those tables.

The local signed pilot build is ready. Live dispatch remains disabled, and the installed extension is still read-only. The user confirmed the intended cause, with the cuaderno, litigante and actuación still to be specified for real work. No OJV filing was submitted. The hosted journal contained zero operations after deployment.

### 5.10 Live Retiro pilot outcome

**December 5, 2026.** The user authorized one live attempt for **Civil pilot case A**, **1º Juzgado Civil de Puente Alto**, **Cuaderno 1 Principal**, for the selected DDO and **Notificación de demanda**. The hosted journal recorded one operation for the case, progressing from `PREPARED` to `DISPATCHED` to `UNCERTAIN`. `DISPATCHED` records consumption of the one-time authorization. OJV acknowledgment was unavailable.

An independent search in OJV under **Receptor → Devolución de Actuación → Pendientes**, using **Consulta por RIT** for the exact court, role and year, returned **Sin Registros**. There was no pending record to identify for deletion at the time of the check. The operation remains unresolved. No dispatch was repeated, no Devolución or deletion was performed, and the localhost authorization route was disabled again and verified to return HTTP 404. Live Retiro remains unverified for Phase 5 release.

### 5.11 Traced retry preparation

The local pilot now reports the extension step where a Retiro stopped, including verification of the green-check save, verification of the **Retirar** dialog and the wait for **Retiro exitoso**. All 14 targeted dispatch and bridge tests passed. A test with a failed green-check save verified that neither **Retirar** control was used.

The user directed us to clear the blocker for one traced retry. The journal records an administrative closure of the expired attempt and retains the original `UNCERTAIN` event. A second signed-in OJV check showed no **Pendientes** record and no active Retiro warning. The **Realizadas** list returned completed records with blank dates, so no record could be linked to the initial attempt. The closure does not assert that OJV rejected the original operation. The diagnostic build was written to the existing pilot folder, and the new retry has not been dispatched.

### 5.12 Traced retry result

**December 7, 2026.** OJV initially opened a blank **Mis Datos** view. Notifica IA requested the initial identity challenge, and the journal confirmed that this run created no live operation. Reloading OJV restored the profile form, and Notifica IA verified the receptor assignment.

The resumed run verified the signed one-time authorization and then stopped at `verify-pair` before reopening the case. The extension did not open the litigante editor, select or save the actuación, or press **Retirar**. The pairing recheck reads the Notifica IA tab URL through `chrome.tabs.get()`, but the manifest provides no host or Tabs permission for that page. The receiving OJV tab had the temporary `activeTab` grant. Chrome documents that an extension needs access to the relevant tab URL to read that property.

The journal preserved the retry as `PREPARED → DISPATCHED → UNCERTAIN`, where `DISPATCHED` records consumption of the authorization. The extension reported the failure before any court action and no **Retiro exitoso** message appeared. The localhost live authorization route was disabled again and returned HTTP 404. Live Retiro remains unverified for release.

### 5.13 Retiro tab verification fix

Extension 0.8.1 carries the signed dispatch over a dedicated Chrome message port opened by the paired Notifica IA page. Before editing, saving or confirming, the extension checks the current pairing and asks the originating page to answer a fresh challenge. The page disconnects if its path or query changes, and closing or unloading the document closes the port. The extension uses its existing Chrome permissions, and Notifica IA requires the new extension capability for live dispatch.

All 21 targeted bridge, dispatch and receptor tests passed. The tests verified the normal path with the Notifica IA tab URL unavailable, and verified that page navigation, tab closure and pairing revocation prevent the final click. TypeScript and targeted lint passed. Chrome loaded 0.8.1 and the read-only connection check passed. The live route returned HTTP 404, and the pairing fix did not dispatch a new court action.

### 5.14 Live Retiro test with extension 0.8.1

**December 7, 2026.** A fresh **Pendientes** search returned **Sin Registros** for **Civil pilot case A**, **1º Juzgado Civil de Puente Alto**. The previous attempt had stopped at tab verification before opening the case. Its original events were preserved and an administrative closure was recorded for the authorized new test.

The app dispatched one attempt for **Civil pilot case A**, **1 Principal**, DDO, **Notificación de demanda**. The new pairing check passed and the live OJV grid showed **Notificación de demanda** saved, with the row back in display mode. The extension reached `read-success` after attempting the final confirmation but did not observe **Retiro exitoso**. The journal recorded one new operation with `PREPARED → DISPATCHED → UNCERTAIN`. A separate search by RIT in **Pendientes** still showed **Sin Registros**. No confirmed court record was found, and the action was not repeated.

The local live route was disabled after the test. The remaining unverified behavior is OJV's response and record creation after the final confirmation. Live Retiro remains unverified for release.

### 5.15 Assisted final confirmation

The receptor reported a successful manual submission and supplied a screenshot showing **Retiro exitoso**. The automated 0.8.1 run generated the last click through JavaScript, which Chrome distinguishes from a physical click. The available logs did not establish the cause of OJV's different responses.

Extension 0.8.2 saves and verifies the selected assignments, opens OJV's final confirmation and tells the operator when to click the blue **Retirar** button. The extension watches for that manual click and a fresh **Retiro exitoso** message. The new command and capability prevent earlier extensions from being used for this flow. All 23 targeted tests passed, including cancellation, a scripted click and a missing success message. Chrome loaded 0.8.2 and the read-only connection check passed.

A fresh **Pendientes** search for **Civil pilot case A** returned **Sin Registros**, and the **Retiro** view showed no active withdrawal warning. These checks did not reconcile the successful manual record reported by the receptor. The live route stayed disabled, and no additional court action was opened or submitted in the assisted flow.

### 5.16 Assisted live Retiro verified

**December 7, 2026.** At the user's direction, the assisted pilot reused **Civil pilot case A**, **1º Juzgado Civil de Puente Alto**, **1 Principal**, DDO, **Notificación de demanda**. A new search showed no pending records before the test. The former uncertain automated attempt was closed administratively and its original events were preserved.

Extension 0.8.2 saved the actuación and opened OJV's confirmation dialog. The user clicked the blue **Retirar** button. OJV displayed **Retiro exitoso**, Notifica IA displayed its confirmation, and the hosted journal advanced from `PREPARED` through `DISPATCHED` to `ACKNOWLEDGED`.

A separate OJV session tab showed one new **Pendientes** entry for the case and **1 Principal**, dated **07-12-2026**. Its detail showed **NOTIFICACIÓN DE DEMANDA** for the selected litigante. The success dialog and verified record were left available. No Devolución or deletion was performed. The local live route was turned off after the test. This verifies assisted Civil Retiro with the operator pressing OJV's final confirmation.

### 5.17 Browser baseline for the successful manual confirmation

**December 7, 2026.** The user authorized an assisted Retiro for **Civil pilot case B**, **1º Juzgado Civil de Puente Alto**, **1 Principal**, DDO, **Notificación de demanda**. Before the test OJV showed one existing **2 Apremio** record and no **1 Principal** record. The extension saved the reviewed assignment and the user pressed the blue **Retirar** button.

Chrome's Network panel showed a new same-origin XHR to `JsonCivilRetiroReceptor.php` with HTTP **200 OK** in **476 ms**. OJV displayed **Retiro exitoso**, the app journal recorded one `ACKNOWLEDGED` operation, and a separate **Pendientes** query showed one new **1 Principal** entry. Its details matched the reviewed litigante and actuación. The existing **2 Apremio** record was left in place. No headers, credentials, payload or response body were collected.

This establishes the request and outcome for a successful manual confirmation. The prior 0.8.1 scripted-click attempt had no equivalent Network capture, so whether its click reached OJV over the network remains unknown. The 0.8.2 pilot requires the final click in OJV. The localhost live route was disabled after the test.

### 5.18 Scripted confirmation network comparison

**December 7, 2026.** The user confirmed removal of the earlier **1 Principal** Retiro and authorized one automated diagnostic on the same **Civil pilot case B** DDO and **Notificación de demanda**. A fresh OJV search showed only the existing **2 Apremio** record. A temporary local build restricted the scripted confirmation to the exact reviewed case, court, book, party and action.

The extension saved the reviewed action and opened OJV's final dialog. Chrome logged the final `HTMLElement.click()` with `isTrusted=false`. The filtered Network panel contained one `JsonCivilRetiroReceptor.php` request before and after the attempt. The row belonged to the earlier successful manual baseline, and no new request to that endpoint appeared during the automated run. OJV showed no success message, and a subsequent **Pendientes** query still showed only **2 Apremio**. The journal recorded one `UNCERTAIN` diagnostic operation.

The comparison locates the observable difference before the Retiro submission request. It does not establish which part of OJV's client-side handling prevented the request. The regular 0.8.2 files were restored and reloaded in Chrome, and the local live route was disabled. No court record was deleted during the diagnostic.

### 5.19 Desktop input feasibility

On an isolated localhost page in Chrome, JavaScript `button.click()` produced `isTrusted=false` and no transient user activation. Browser-level input and a Windows desktop click each produced `isTrusted=true` and active transient user activation. This confirms the input distinction in Chrome. OJV's response to input from a Notifica IA companion is still unverified.

The Windows agent already has an interactive tray process separate from its background service. A candidate workflow is for the user to confirm the exact Retiro in Notifica IA and for a scoped tray operation to issue a single browser click in the verified OJV dialog. The existing extension can observe the result. The app should require OJV acknowledgment and independently verify the pending record. The candidate has no live implementation or release approval yet.

### 5.20 Windows confirmation pilot

Extension **0.8.3** adds a Windows-only pilot mode. From the reviewed Notifica IA form, the user confirms once. The extension still verifies the signed authorization, receptor, paired tabs, case, cuaderno and saved assignments. It opens OJV's confirmation, marks that exact button with a fresh identifier, and gives the approved Windows helper one short-lived click opportunity. The helper checks that Chrome is in front and that the OJV address and marked control match. It declines a hidden or obscured control, an expired request and a different site. After **Retiro exitoso**, the extension makes a read-only **Pendientes** query and compares the RIT, court, cuaderno, date and complete set of parties and actuaciones. An unavailable or ambiguous listing does not negate OJV's acknowledgment. The app restores the Notifica IA tab when the pilot still controls the foreground OJV tab.

Compile the helper with `agents/windows/retiro-host/build.ps1` and register the resulting executable for the current Windows user with `register.ps1`. The Chrome registration accepts only the Notifica IA extension ID. Build the signed local extension with `OJV_NATIVE_CONFIRM_ENABLED=true` and `--pilot`. The build rejects that setting for production, store and non-Windows targets. The normal assisted mode remains available through the regular build.

**Verification.** The Windows executable generated exactly one trusted Chrome click on the localhost fixture. An obscured control and a different marker were rejected without a click. All 30 targeted dispatch, bridge and receptor tests passed, including duplicate native requests, lost pairing, an inactive app window, an expired click opportunity, and an unsuccessful pending lookup after OJV acknowledgment. TypeScript and targeted lint passed. Chrome 0.8.3 connected to the registered helper in the real OJV browser with the live route disabled. No live OJV Retiro was performed with this pilot.

### 5.21 Live Windows Retiro verified

**December 7, 2026.** The authorized test used **Civil pilot case B**, **1º Juzgado Civil de Puente Alto**, **1 Principal**, the reviewed DDO, and **Notificación de demanda**. Before submission, OJV **Pendientes** showed only the existing **2 Apremio** Retiro for the case.

One click on **Confirmar retiro en Notifica IA** started the test. Extension **0.8.3** saved the actuación, which was visible in the OJV row when the second confirmation dialog opened. The registered Windows helper clicked the final **Retirar** button with no operator click in OJV. Notifica IA reported **“OJV confirmó el retiro. El registro coincide en Pendientes.”** OJV displayed a **1 Principal** pending detail dated **07-12-2026** with the exact litigante and actuación. The journal recorded one new operation with `PREPARED → DISPATCHED → ACKNOWLEDGED`.

The test created one real Retiro. The record was left in OJV for the user to manage. The localhost live authorization route was disabled after the test and returned HTTP **404**. This result verifies the local Windows Civil Retiro pilot. Production release and live Devolución remain pending.

### 5.22 Account-scoped production Retiro pilot

The canonical production site can expose **Retiros y Devoluciones** to a receptor enrolled through `OJV_RECEPTOR_BINDINGS`. The server matches both the authenticated account and office. Enable the receptor check and Retiro authorization in the Vercel Production environment only. Set a separate production dispatch key, receptor key and challenge secret. Use `OJV_RETIRO_PILOT_EXTENSION_ID` for the private Windows pilot and retain the existing production extension ID for the other OJV features.

Build the dedicated extension with `npm run ojv:browser:build -- --production-pilot`, `OJV_NATIVE_CONFIRM_ENABLED=true`, the two production public keys and the separate Chrome extension public key in `OJV_RETIRO_PILOT_EXTENSION_PUBLIC_KEY`. Load it once in the enrolled Chrome profile and reload the existing extension on updates. Pass the pilot extension ID as `-ProductionPilotExtensionId` when building and registering the Windows helper. The helper uses a separate Chrome native messaging registration. Since extension **0.8.5**, the same production pilot pairs with **Documentos** for folios and the **Retiros y Devoluciones** workspace for Retiro. Live dispatch stays scoped to the dedicated workspace. A badge of **1** asks the user to start pairing in the Notifica IA tab. The standard production and store builds keep dispatch disabled.

Verify the connection and receptor before selecting the test case. Review one Civil Retiro, confirm it in Notifica IA, and compare the OJV acknowledgment and exact **Pendientes** record with the journal. Live Devolución stays outside this pilot.

**Production result, December 9, 2026.** Commit `1f2ac8e` was deployed to the canonical production site. Chrome extension **0.8.4** verified the Windows helper and matched the signed-in OJV receptor to the enrolled account. The test case offered only **0 Principal**, which the user explicitly authorized. Before the test, **Pendientes** contained an earlier **Embargo**. One confirmation in Notifica IA created the reviewed **Notificación de demanda**. The extension found the exact new record in **Pendientes**, the OJV detail confirmed the expected demandado and actuación, and the journal contained one new operation ending in `ACKNOWLEDGED`. Production access remains enabled for the enrolled account and private Windows pilot.

### 5.23 Documentos pairing and folio verification

**December 9, 2026.** Commit `51b9d33` deployed the **Documentos** pairing fix to the canonical production site. The role page now uses the same private production extension as **Retiros y Devoluciones** for the enrolled account. After reloading the existing extension to **0.8.5**, the **Documentos** pairing request reached the extension and the icon on the signed-in OJV tab showed **OK**. Live Retiro dispatch stays in **Retiros y Devoluciones**.

The folio lookup for the tested Civil role remains unverified. A direct search for the same role in OJV's **Mi Consulta de Receptor** returned **“El receptor no tiene habilitado este tribunal.”** To finish verification, use a role from a tribunal enabled for that receptor, confirm that the folio list loads in **Documentos**, and open one folio PDF.

### 5.24 Extension updates and production releases

1. Develop on a branch and test the localhost build in the existing **OJV Pilot** folder. In `chrome://extensions`, reload that extension and refresh the Notifica IA and OJV tabs. Pair again from the Notifica IA tab if needed.
2. Merge the tested changes into `main` once. When the extension changes, build the production package from that commit into the existing **OJV Production Pilot** folder. Reuse its Chrome extension key and ID, then reload its existing Chrome card. Use **Load unpacked** for the initial installation. Rebuild the Windows helper when its code changes.
3. When the website changes, deploy the validated commit to Vercel. If a change affects both the site and extension, use the same commit for both builds and verify the affected production flow after updating both.

GitHub release validation runs without a hosted QA database. It validates the Prisma schema, runs lint and TypeScript checks, checks the application architecture, and runs the integration suite. GitHub Actions still lacks production deployment credentials. For `51b9d33`, the validation-only run passed, and Vercel built and deployed the exact commit directly to the canonical production domain. [GitHub validation run](https://github.com/gonzalogodoyp13/NOTIFICA-IA/actions/runs/48389704800)

Private Chrome Web Store distribution remains a future step for automatic updates. Once the production pilot has a private listing and its Store extension ID is configured in the site and Windows helper, publish later versions to that same listing.
