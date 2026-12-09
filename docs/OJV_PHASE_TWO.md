# Civil consultation pilot

Enable NEXT_PUBLIC_OJV_WORKSPACE and OJV_BROWSER_ENABLED locally. Build with
`npm run ojv:browser:build` and load or reload tmp/ojv-browser-extension in Chrome.
Version 0.7.1 reports its installed version with protocol 2. Reload the court tab after extension updates.
Keep NEXT_PUBLIC_OJV_SIMULATION off for live tests. Turning it on in development
uses synthetic examples without calling the extension.

Open a dedicated authenticated court tab with no unfinished work. Choose Receptor
and the matching consultation screen, with filters expanded. In the general workspace
or Centro OJV, choose Vincular pestaña, click the extension in the court tab, then
Comprobar conexión in the original app tab. Load Civil courts. When switching
workflows, switch the court screen too. Reconnect after pairing expires.

The adapter drives visible consultation controls. It never selects a portal party
action, notification outcome or file. Draft choices are memory-only and reset on
navigation, another lookup or a cuaderno change. Repeated rows receive different
handles tied to their actual DOM elements and pairing. Refresh invalidates handles.
APP creation strings retain seconds as displayed. Detail map availability, opening
date and diligence time are separate. No map or coordinate storage is needed.

Run the three ojv-browser-extension, ojv-workspace and ojv-pilot integration suites.
They exercise the protocol, legacy flows and synthetic examples.
Some portal variations may need adapter changes.
Attachment names are shown only when visible as PDF labels. Missing information
must not be interpreted as proof of absence. Keep writes and rollout disabled.

## Paired comparison

On December 4 the paired browser returned the expected Civil court, both cuadernos,
an active warning, four pending rows for one case and zero pending plus seven
completed rows for another. The APP modal preserved seconds. Both detail layouts
opened and Volver restored the list. A single-day search matched the portal's
first-page count of 20. Only counts and authorized matches were checked.

The 0.7.0 trace exposed hidden jsGrid templates in detail, a shared Retiro action
catalogue separate from the litigant rows, four warning tables sharing one parent,
and a seven-page jsGrid pager. Version 0.7.1 addresses those findings.
The catalogue is shared only when the templates agree. Per-party restrictions
inside an activated portal editor remain unverified.

### Repeat verification with 0.7.1

Both cuadernos matched the portal in order and label (seven and five parties).
All 21 catalogue labels matched for every displayed row. Two local assignments
cleared on cuaderno change. Expanding four warning groups retained a local choice.
No selection was saved to OJV.

Pending and completed detail each showed exactly one real row in the examples.
Two pending details exposed four and three outcomes respectively. Completed
detail exposed none. APP retained second precision. On the authorized date,
pages one and two each matched 20 rows. Opening the authorized match on page two
and returning restored page two. Switching directly to a shorter RIT search
originally left OJV on page two of one. The workspace now uses the first-page
handle before replacing filters. The live repeat returned all four rows on page one.

This evidence covers the paired general workspace. Keep rollout opt-in. The
scoped shell and synthetic edge cases have automated coverage. Independent live
verification of the scoped flow, attachment variants and other materias remains
outstanding. No external deployment or court write was performed.
