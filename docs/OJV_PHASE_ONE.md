# OJV discovery · 4 December 2026

Set NEXT_PUBLIC_OJV_WORKSPACE=true and restart or rebuild. The protected route is
/retiros-y-devoluciones. Existing ?tab=documentos links open Folios in Centro OJV.
For local examples also set NEXT_PUBLIC_OJV_SIMULATION=true in development.
Both switches default off. Simulation filters in memory and has no submission command.
The scoped view combines the current case heading with explicitly fictitious activities.

For pairing use the existing OJV_BROWSER_ENABLED configuration, build with
`npm run ojv:browser:build` and reload extension 0.6.0 from tmp/ojv-browser-extension.
Vincular opens a ten-minute approval window. Click the extension in the signed-in
court tab, then Comprobar conexión in the original app tab. Established pairs also
expire after ten minutes. This local limit is independent of court session expiry.
Protocol 1 checks the receptor menu and reports all new operations disabled.
It does not attest account identity. Existing Folios and intake retain their commands.

## Capability matrix

| Materia | Retiro | Devolución | Writes |
|---|---|---|---|
| Civil (5) | Case and two cuadernos observed | Pending and completed details, APP and georeference observed | Disabled |
| Cobranza (3) | Option only | Option only | Disabled |
| Laboral (4) | Option only | Option only | Disabled |
| Familia (2) | Option only | Option only | Disabled |
| Penal (1) | Option only | Option only | Disabled |
| Apelaciones | Listed, unverified | Unverified | Disabled |
| Suprema | Listed, unverified | Unverified | Disabled |

## Reproducing the Civil observations

Manual read-only Chrome trace in a separate authenticated tab. No network contract
or extension-driven live lookup was verified. Keep all court references in the portal.

1. Expand Receptor and open Retiro de Actuación. Select competenciaRet Civil **5**
   (Folios uses **3**), corteRet San Miguel 91, then wait for tribunalRet to contain
   the intended option (first Civil court of Puente Alto 364). Wait for rol1Ret
   to populate. Select C and fill rol2Ret and rol3Ret with number and year.
   Use consultar. Preserve the returned RIT separately because it included a suffix.
2. cuadernoCausaRet offered Principal and Apremio. Switching changed the history
   from seven to five rows. Two litigant rows remained, with 21 options observed
   on each Principal row. Reacquire controls after every change. Leave row controls untouched.
3. Open Devolución de Actuación. Repeat the same cascade with Nvl1 replacing Ret.
   Ignore non-option text in the asynchronous tribunal response. estActuaNvl1
   selects Pendientes or Realizadas. btnConsultaRit returned Sin Registros for
   pending and seven completed rows. Normalize the former to an empty array.
   btnConsultaFecha and the two date inputs were visible but not exercised.
4. Preserve every result, including repeated RIT and cuaderno combinations.
   RIT links carry a one-argument detalleActu reference. Never execute returned
   script or use the visible case number as a record key. Issue a fresh local handle
   for each row and invalidate on navigation, refresh, account change or re-pairing.
   Reference stability across searches is unknown.
5. One completed detail showed document, action, local diligence timestamp,
   litigant and mobile information columns, plus Volver. Preserve the timestamp
   as displayed until its timezone is established. Volver restored the list.
   Reload returned to the welcome screen. The account display name and receptor
   menu were visible. Neither proves a stable account identifier.

6. A second authorized case yielded four pending rows. The list columns were COMP,
   TRIBUNAL, RIT, CUADERNO, FECHA RETIRO, CARATULADO and APP. Read by header,
   since visual order and accessibility order can differ. The APP link (popUpApp)
   opened modalPopUp, “Listado Busquedas”, with case, RUC, creation date,
   withdrawal date and withdrawal files. Keep these dates separate from diligence time.
7. The first pending detail had one action row with document, a four-option outcome
   selector, action, diligence timestamp including seconds, litigant, mobile info
   and notification upload. Volver, Eliminar Retiro and Cerrar Retiro were outside
   the row. Only Volver was used. Info. Móvil (geoReferenciaModal) opened
   modalGeoReferenciaCivil with map, precision in metres, image and video tabs.
   Media availability was not inferred from tab presence. No coordinates, party names,
   live references or attachments were saved. Modal Cerrar only dismissed the map.

## Remaining evidence

Paging, warning variants,
date search, stable identity and actual session timeout remain unverified.
Treat checkmarks, outcome selection, attachment selection, editing, removal,
Retirar and Cerrar as potentially persistent from the first interaction.
Observe only during separately authorized genuine work. No test writes.

Run `npx vitest run tests/integration/ojv-browser-extension.test.ts tests/integration/ojv-workspace.test.ts`.
Synthetic display fixtures live in lib/ojv/workspace-fixtures.ts. Filtering Principal
must retain demo-a and demo-b independently. An unmatched case returns no rows.
The isolated list parser in lib/ojv/return-html.ts replays synthetic one-argument
handlers without executing them. Its accepted argument grammar is provisional.
It is deliberately disconnected from live transport pending validation. These
examples do not establish live transport compatibility.
