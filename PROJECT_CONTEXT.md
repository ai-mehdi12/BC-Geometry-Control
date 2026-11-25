# Project context

Active **Bridge Geometry Control** Next.js application. This folder (`NextJS_App/`) is self-contained: run `npm install`, `npm run dev` (http://localhost:3000), `npm test`, and `npm run build` here only. Legacy Node static app files live in sibling folder `Old_NodeJS_Backup/` (http://127.0.0.1:4173/ if started from there).

Web geometry-control app for short-line match-cast segmental bridges. The desktop reference is a C# app; a related web app is https://castcontrol.vercel.app/. This project is being built one slice at a time. Do not switch to Plan mode; that was rejected.

This file records what is implemented in the active app. Items under “Planned” are not built. Pier names and segment lengths are stored in each browser’s `localStorage`. `public/data/project.json` is the initial snapshot, with pier names P1170 through P1207. A browser that has no save under the current key loads that file once, then keeps its own edits. Approved projects are also written to `data/shared-project.json` via `/api/project`. Do not treat a later edit in one browser as the other browser’s data.

Engineering coordinates (piers, segments, control points) are always computed from approved alignment and project inputs at runtime. Reference values such as P1170 X/Y/Z appear only in `tests/fixtures/` for regression tests, never as hardcoded UI results.

## 1. Objectives and architecture

Build a browser app that:

1. Reads a CAD alignment and shows the in-plan centerline and a vertical profile.
2. Lets the user type vertical elevations by station, without requiring the vertical list to cover the whole plan.
3. Places piers on that alignment by span length or by chainage.
4. Defines segments for one balanced cantilever of four consecutive piers, with plan and vertical-elevation drawings.
5. Later: confirm-and-store, then the rest of the casting workflow.

Implemented now: items 1–4, inside Geometry Control only. Item 5 is not built.

The shell is a static page, no bundler, no framework.

```
index.html          shell, tables, canvases
css/app.css         layout
js/main.js          state, tables, import, save, tab wiring
js/view.js          pan, zoom, fit
js/draw.js          plan, profile, span, segment drawings
js/samples.js       three worked examples and information defaults
js/geometry/        horizontal, vertical, DXF, DWG, span, segment
tests/geometry.test.js
server.js           static file server
```

State lives in memory and in `localStorage` key `bc-geometry-alignment-v2`. There is no server API. `data/project.json` supplies that state when the key is empty. The previous key `bc-geometry-alignment-v1` is not read. That older key is why a separate browser still showed pier names P1–P6.

Menus in the root app (`index.html`): all disabled except Geometry Control. Tabs inside Geometry Control: Information, Alignment, Span, Segment.

**Preparation for Casting** is the default main menu and holds five subtabs: Information, Alignment, Span, Segment, and **Construction Stage Deflection**. Apply behavior is unchanged on the original four; the new tab adds MIDAS node numbers and construction-stage vertical deflections (mm) with the same draft/Apply persistence. The first main tab is labeled **BC Geometry Control** and shows the welcome heading and the bridge illustration. Data Manager stays a disabled placeholder. Switching main menus does not Apply or change stored data.

## 2. Technologies and libraries

- Vanilla ES modules. `"type": "module"` in `package.json`.
- Node static server, `server.js`, http://127.0.0.1:4173. MIME map includes `.wasm` as `application/wasm`. Responses send `Cache-Control: no-cache`.
- Tests: `node --test tests/geometry.test.js`. `npm test` / `npm start` in `package.json`.
- One dependency: `@mlightcad/libredwg-web` `^0.7.10`, used only for DWG. Browser WASM is served from `public/wasm/libredwg-web.wasm`.
- Node is installed with winget (OpenJS.NodeJS.LTS) and may not be on PATH in an old terminal. Last known binary: `C:\Users\mehdi\AppData\Local\Microsoft\WinGet\Packages\OpenJS.NodeJS.LTS_Microsoft.Winget.Source_8wekyb3d8bbwe\node-v24.20.0-win-x64\node.exe`.
- Git is not on PATH. There is no git remote. Cursor Origin is not available on this native Windows setup. The OneDrive folder is the saved copy.
- `index.html` loads `css/app.css?v=segment2` and `js/main.js?v=project1` so the browser does not keep an old module. Reload after a code change. Do not keep a tab that was opened on an older `?v=` query.

## 3. Completed features and files

### Information

Implemented in `index.html` and `js/main.js` (`fillInfo`, `emptyInfo` in `js/samples.js`).

Fields: Project Name, Package Name, Description, Girder Depth (default 2), Control Point Offset (1.8), Dis. form Support to E (0), Epoxy Thickness (0.001). Saved with the alignment. Control Point Offset places the east and west segment points. Girder Depth is the vertical thickness of the girder on the segment elevation. Dis. form Support to E and Epoxy Thickness are still unused by geometry.

### Alignment — horizontal

Table columns: X, Y, R, Center X, Center Y. L1 and L2 are not shown. They remain on point objects for the clothoid example and are preserved across edits in `readTables`.

Import (`js/geometry/dxf.js`, `js/geometry/dwg.js`, button in `index.html`):

- Direct DWG and ASCII DXF. Layer name must be `geocon` (case-insensitive), constant `ALIGNMENT_LAYER`.
- If that layer is missing, all geometric layers are imported and a warning lists layer names.
- `breakPoints` emits one row per chained vertex. Line vertices get R = 0 and center 0. An arc’s end vertex gets snapped radius, center, and sweep. Points closer than 1e-4 m are merged.
- `snapRadius` rounds to 0.001 m when within 0.0005 m, otherwise to 6 decimals.
- The two radios, Intersection Point (IP) and Line and Arc, are in the UI. Both imports use the same entity path. The radio does not change the geometry.
- Revert Point reverses point order, swaps hidden L1/L2, and moves arc radius, center, and sweep onto the new arrival point with the sweep sign flipped. Vertical stations are rewritten as `length - station`.

Drawing (`js/draw.js` `drawPlan`): red centerline, optional green radius circles, blue labels. Radius points are always labeled. Other labels are thinned.

Real file `P1170toP1218.dxf` (ASCII, layer geocon, 372 LINE and 6 ARC, no TEXT): import produces 379 points, 6 curves, length 2029.234 m, no warnings. Radii 1802, 602, 1002, 1402, 1409, 5009. First arc center 514204.0046, 1572633.4097. A `.dwl` lock file is also in the folder.

`designPoints` in `js/geometry/dxf.js` is the rejected 8-point clothoid reconstruction. It is not called. Do not switch the import back to it.

### Alignment — vertical

Table columns: Station, Level, LVC. Grade % and K were removed from the table. BVC and EVC were removed earlier. Those values are still computed in `js/geometry/vertical.js` and used by the drawing.

Profile (`drawProfile`): red curve, blue level above, blue station and a drop line at each PVI, plus BVC and EVC marks. Vertical exaggeration is fixed at 4 (`js/view.js`). The Y scale is not stretched to fill the pane; it is only capped so the level range stays within 72% of the pane height.

Stations are measured from the first plan point. The last vertical row does not have to reach the end of the plan. `refresh` in `js/main.js` reports both lengths and does not warn when they differ.

The straight example is a known mismatch (plan about 374 m, vertical end 160 m) and must stay that way. It is sample data, not an error.

### Span

Implemented in `index.html` (span section), `js/main.js`, `js/geometry/span.js`, `js/draw.js` (`drawSpanPlan`, `drawSpanProfile`).

Alignment has an Apply button. It copies the current horizontal and vertical arrays into `state.applied` and opens Span. Span drawings use that snapshot until Apply is pressed again.

Span fields:

- Offset from Align (m). Positive offset is to the left of increasing station (`placeOnAlignment`).
- Dis. from IP1 to 1st Support (m). First pier station along the plan. In Kilometerage mode this field is read-only and follows the first chainage.
- Horz Align IP1 Kilometerage (m). Chainage of the first plan point.

Input by Span Length or Kilometerage.

- Span Length: the user edits span length. Empty or invalid length is treated as 0 and shown as 0.000 after the cell loses focus. Kilometerage is not an input; it is text. First pier chainage = IP1 kilometerage + distance to first support. Each later pier adds the previous row’s span length.
- Kilometerage: the user edits chainage. Span length is the difference to the next pier and is shown as text. The last row’s span is 0.

Table: Pier Name, Span Length (m), Kilometerage (m), plus Add and Delete. At least two piers. A new pier starts with span 0.

Drawings: red plan centerline with blue pier names; green profile with the calculated elevation above the line and the pier name below, joined by a grey vertical line. Elevation comes from `profile.elevationAt(station)` at the pier’s distance along the plan. Chainage is not drawn on the profile.

Span Apply refits and redraws. It does not open Segment.

Checked on reload of `main.js?v=spanfix3`: a typed span stays visible, chainage stays visible and follows the span lengths, and an empty or invalid length becomes 0.000 when the cell loses focus.

### Segment

Implemented in `index.html`, `js/main.js`, `js/geometry/segment.js` (`bcmFrame`, `seedSegments`, `layoutSegments`), and `js/draw.js` (`drawSegmentPlan`, `drawSegmentElevation`).

The span pier list can be the whole bridge. One BCM uses four consecutive piers, chosen in the Piers dropdown. The first choice is the first four. Groups overlap by one step (P1170–P1173, then P1171–P1174, and so on). Each group keeps its own segment list.

BCM length is the station of the fourth pier of that frame minus the station of the first, minus end gaps. A gap input is shown only when that end of the frame is an end pier of the whole bridge. The two middle piers of the frame have no gap.

Segment length table columns: #, Label, Length (m), plus Add and Delete. There is no Pier column. Do not put it back. Lengths are typed individually and are not forced equal. Empty or invalid length becomes 0.000 on blur, same idea as the span table. Until the user edits a group, `seedSegments` centers a 2.5 m segment on each of the two middle piers and leaves the pieces between them at whatever length remains. After an edit, lengths stay as typed. A warning shows when the sum differs from the BCM length, and when a middle pier is not inside any segment.

The segment that contains a middle pier is still marked internally (`firstCast`) and drawn dark green. That mark is not a table column.

Pier coordinates are centerline: X and Y from the plan, Z from the profile. East is the control-point offset to the left of increasing station. West is the same offset to the right. Center, east, and west share the profile elevation. One control-point row is each segment face (the start of the run plus the end of every segment).

Drawings, in order:

1. Plan (`drawSegmentPlan`). Segment boxes along the alignment between the east and west offsets. Selected segment has a red dashed outline.
2. Vertical elevation (`drawSegmentElevation` in `src/lib/canvas/draw.ts`). Constant-depth girder (Information **Girder Depth**), flat top and bottom from BCM start to end, dashed verticals at segment joints, pier names with dotted centerlines only. Canvas id `segment-strip`.

Left out of this page, because the user marked them out: longitudinal camber, first casting direction, beam-end rotation, and the vertical camber table.

On one development browser the stored span was P1170 through P1207, IP1 chainage 27817.756, project VIA06, package P1170_P1218, control-point offset 4.25. First BCM P1170–P1173 had length 110.750 m and starter lengths 38.998, 2.500, 37.752, 2.500, 29.000. P1170 center matched a desktop image: X 515846.8555, Y 1573374.1383, Z 31.4590. P1171 X was 515862.8774 against the image value 515862.8775. The user’s own screen later showed piers renamed P1–P4, gap 0.025, BCM length 110.725, and hand-typed lengths beginning 2.473, 2.500, with later rows at 0. That screen is browser data, not a file in the repo.

### Examples, storage, server

- Straight example, curve example (hidden L1/L2 clothoids), vertical curve example (LVC 106 and 72). Buttons in `js/main.js`, data in `js/samples.js`.
- Sample DXF: `samples/line-arc.dxf`, quarter circle on layer geocon.
- `localStorage` key `bc-geometry-alignment-v2` stores `info`, `horizontal`, `vertical`, `showCircles`, `span`, `segment`, `constructionDeflection`, and `applied`.
- `data/project.json` is that same object, copied from the Cursor browser: 40 piers, P1170 through P1207, IP1 kilometerage 27817.7557. `load` fetches it only when v2 is missing, then writes v2. Reload the page after `js/main.js?v=project1`.
- `segment` shape: `{ gapStart, gapEnd, group, gapReview, byGroup }`. Each BCM entry is `{ edited, selected, segments: [{ label, length }], endGap, finalLabel }`, keyed by `StartPier::EndPier` (not the dropdown index). `edited: false` means the starter may be rebuilt. `endGap: null` means that BCM has not approved its own End Gap. `finalLabel: ""` means the generated `{last}+1` label. `gapStart` remains only as a legacy project value.
- Fit, pan, and wheel zoom on each canvas (`js/view.js`). Wheel zoom multiplies both scales so a profile exaggeration ratio holds.

## 4. Under development

Segment is the active slice. The four-pier BCM page, the length table, both coordinate tables, the plan, and the vertical elevation are in the app. The user has not accepted the drawings or the starter lengths. Their last screen still had short typed lengths that do not cover the middle piers, so the status warned and the plan showed a short girder beside the four pier names.

Span input and drawings are implemented. They are not the current task.

Planned, not built: confirm-and-store, Data Manager, Preparation for Casting, Casting Control, Cast & Survey, and the fields the user excluded from Segment (longitudinal camber, casting direction, beam-end rotation, vertical camber).

## 5. Algorithms, conventions, and decisions

Horizontal (`js/geometry/horizontal.js`):

- Clothoid local coordinates use the series in `clothoidXY`. Shift `p`, `q` comes from the end of the clothoid. Deflection `beta = L / (2R)`.
- A point with `r > 0`, nonzero `sweep`, and finite `cx`, `cy` is an arc end (`isArcEnd`). The element is a circular arc from the previous vertex to that point about the stored center. Sweep sign follows the stored sweep.
- Other points with `r > 0` still use `fitCurve` (entry/exit clothoid plus arc). End radius without sweep is ignored.
- `pointAtStation` clamps to the alignment. `placeOnAlignment` continues past the ends along the end tangent.

Vertical (`js/geometry/vertical.js`):

- Level on a row is the PVI elevation, not the elevation on the curve.
- LVC is the parabola length in metres, centered on the PVI: BVC = station − LVC/2, EVC = station + LVC/2.
- `z(x) = zBvc + g1 x + (g2 − g1) x² / (2 L)`, with `x` measured from the BVC.
- `K = LVC / |grade change in percent|`.
- Crest check values: PVI 0+395, level 28.80, LVC 106, K about 30.29, outgoing grade −3.50%. Sag: PVI 0+600, level 21.62, LVC 72, K 30.
- Grades and K stay in the geometry module. They are not table columns.

Span:

- Station 0 is the first DWG point. Chainage = IP1 kilometerage + station.
- Span length on a row is the distance from that pier to the next pier.
- Do not collapse a DWG to a few design IPs. The user rejected that.

Segment (`js/geometry/segment.js`):

- `bcmFrame` takes four consecutive span piers. `gapStart` applies only when the frame begins at the first bridge pier. `gapEnd` applies only when the frame ends at the last bridge pier.
- BCM length is that frame’s end station minus its start station, minus those end gaps. It is not the sum of every pier on the bridge.
- A pier segment is the segment whose station range contains a middle pier of the frame. End piers of the frame do not mark a segment. The range is half-open except on the last segment. A joint belongs to the following segment.
- East uses `placeOnAlignment` with a positive control-point offset. West uses the negative offset. Z is `elevationAt`.
- Typed lengths are not redistributed. `seedSegments` runs only while that group’s `edited` flag is false.
- Segment elevation is a constant-depth schematic (Girder Depth), not the engineering vertical profile. Control-point Z and segment layout still use `elevationAt` and typed lengths. Do not stretch Y to fill the pane.

Profile drawing uses exaggeration 4. Do not inflate Y to fill the pane.

Plan labels stay thinned except at radius points. The span plan labels every pier name. The segment plan labels pier names and segment labels when the box is wide enough on screen.

## 6. Database

No database, no API, no accounts. Persistence is `localStorage` key `bc-geometry-alignment-v2`, seeded from `data/project.json` when that key is empty. Confirm-and-store was deferred. The disabled menus are the later steps that would use a stored alignment. No schema has been chosen.

## 7. Known issues

- Intersection Point and Line and Arc do not select different importers.
- `designPoints`, `deriveIps`, and their helpers in `js/geometry/dxf.js` are unused by import. Leaving them avoids reviving the rejected 8-point model by accident, but they are dead code.
- Curve-example centers in the table are 0. The drawn circle still comes from `fitCurve`. Center X and Center Y are meaningful for imported arcs.
- A pier outside the vertical station range still gets `elevationAt`, which holds the first or last level. That is not a grade extended past the entered profile.
- Span profile fit uses the pier chainage range. The span plan fit uses the whole alignment, so a short first span can stack pier names on the plan until more piers exist.
- Segment plan fit includes the four pier coordinates. If the typed lengths cover only the start of the BCM, the girder looks small next to the later pier names. The status then warns that a middle pier is not inside a segment.
- On the stored vertical profile the grade falls only about 0.26 m across the first 110 m BCM, while girder depth is about 2 m. At exaggeration 4 the elevation band looks nearly level. That follows the profile. Do not stretch Y to fill the pane to “fix” it.
- `P1170toP1218.dwl` means the DXF may be open in CAD.
- No git history and no remote.
- More than one Geometry Control browser tab has been opened. An old tab can keep an old `main.js`. Reload so `main.js?v=project1` loads. Only one tab is needed. A separate browser that still shows pier names P1–P6 is reading the old key; reload it after this change.
- The embedded Cursor browser does not deliver native focus or blur events. App checks that depend on blur were made by dispatching `focusout` as well as by clicking. That is a limit of that browser, not a second copy of the blur bug. The span-cell blanking path that used `valueOf` on the wrong table was removed.

Last full test run (legacy): 13 tests in `Old_NodeJS_Backup/tests/geometry.test.js`. Active app: `npm test` in `NextJS_App/` (20 tests including geometry, apply, P1170 fixture, DWG).

## 8. Pending work, in order

1. User reviews the segment plan and the vertical elevation after a reload, and says whether the elevation band and the four-pier frame are right.
2. User finishes the real segment lengths for the BCM they care about. Lengths that sum short of the BCM length, or that leave a middle pier outside every segment, stay as warnings. Do not auto-fill those zeros.
3. Decide what Span Apply should do next. Today it only refits. The desktop button sits on the span form and does not open Segment.
4. Confirm the alignment, span, and segment, then store them. No schema has been chosen.
5. Enable Data Manager, Preparation for Casting, Casting Control, and Cast & Survey only after storage exists.
6. Optional: remove unused `designPoints` / `deriveIps`, and make the Line and Arc radio honest or remove it.

Planned and explicitly out of the current segment page until the user asks: longitudinal camber, first casting direction, beam-end rotation, vertical camber table, and a Pier column on the segment length table.

## 9. Current task and next steps

Current task: Increment 3 correction is complete. Apply is explicit on all four tabs, and only approved data is stored. Do not start Increment 4 until the user approves it. Active development is this folder at http://localhost:3000/. Legacy static app: `Old_NodeJS_Backup/` at http://127.0.0.1:4173/.

## 10. Next.js migration

The active app lives in `NextJS_App/`. Legacy sources are archived under `Old_NodeJS_Backup/` and were not edited during the reorganization.

Increment 1 is done:

- Next.js 16 App Router, React, TypeScript, and Tailwind are installed in this app.
- Geometry modules are copied to `src/lib/geometry/` (`horizontal`, `vertical`, `dxf`, `dwg`, `span`, `segment`). Equations, rounding, and the rejected 8-point import are unchanged. Two annotations exist only so TypeScript accepts the copy: `layer: any` in `dwg.ts`, and `extra: any` on the DXF point push. `tsconfig.geometry.json` typechecks that folder with `strict` off so the formulas were not rewritten. Those files, plus the canvas and sample copies, start with `// @ts-nocheck` so the strict app can import them.
- `tests/geometry.test.ts` is the original 13 tests. `tests/p1170.test.ts` loads `tests/fixtures/project.json`, computes pier layout dynamically, and compares to `tests/fixtures/p1170-piers-expected.json` (reference dataset only). `tests/dwg.test.ts` uses `tests/fixtures/P1170toP1218.dwg` and `.dxf`. No test imports files outside `NextJS_App/`.
- `src/lib/storage/repository.ts` defines `ProjectRecord` and `ProjectRepository` only. No Supabase client, auth, or database.

Increment 2 is done. The four preparation subtabs, tables, canvases, main menu bar, and local storage behavior are client components in `src/components/geometry/`. Drawing and pan/zoom are the original `draw.js` and `view.js` copied to `src/lib/canvas/`. Styling is the original `css/app.css` copied to `src/app/geometry.css`. `public/data/project.json` is the same snapshot. Storage key remains `bc-geometry-alignment-v2`.

Deviations carried from Increment 2:

- `localhost:3000` does not share localStorage with `127.0.0.1:4173`. An empty key loads `public/data/project.json` once, then saves.
- The canvas keeps the last fit and reapplies it if React recreates the view. `destroy()` removes listeners. Fit math is unchanged.
- An unedited segment group is seeded on screen and is not written back until that group is edited. `picture()` reseeds, so the table matches the original.
- Offset, distance to the first support, and IP1 kilometerage format when the field blurs. The original formatted those when the span form was filled.
- Information numbers stay as typed after load.
- Tailwind preflight is loaded. `geometry.css` comes after it and sets the original Segoe UI page.
- `turbopack.root` is this app folder so Next does not pick up a parent lockfile.

Increment 3 is done.

- DWG parsing runs in the browser through `src/lib/cad/dwg-adapter.ts`. That file is the only place that loads `@mlightcad/libredwg-web`. `LibreDwg.create("/wasm")` reads `public/wasm/libredwg-web.wasm`. The import is not called during server rendering. `serverExternalPackages` keeps the package out of the server bundle.
- `dwg.ts` still converts the DWG to DXF and then uses the existing DXF alignment pipeline. Entity geometry, units, and rounding are unchanged.
- `P1170toP1218.dwg` and `P1170toP1218.dxf` produce the same geocon alignment: 376 lines, 6 arcs, 379 points. Coordinates match within 1e-6 m. The first point displays as X 515846.8555, Y 1573374.1383. The DWG also contains other layers, so its total entity count is larger than the reduced DXF. Z 31.459 still comes from the vertical profile, checked by `tests/p1170.test.ts`.
- An unreadable DWG shows “No lines or arcs were found in the DWG.” and does not replace the alignment. The library also logs error code 2048. The import note now says DWG and DXF are read in this browser.
- Apply correction: Information, Alignment, Span, and Segment each have an Apply button. Typing updates a draft only. One Apply validates and saves every tab together. Canvases, coordinate tables, chainage, and BCM results stay on the last approved record until Apply succeeds. A failed Apply keeps that record. The approved project is written to `data/shared-project.json` through `/api/project`, so Cursor’s browser and a separate Chrome window at http://localhost:3000 load the same values. Refresh or focus the other window after Apply. The `storage` event still updates other tabs of the same browser; a tab with unsaved edits keeps those edits and shows “Newer approved data is available”. Approved records are also stored per project name at `bc-geometry-alignment-v2::<name>`. Renaming onto an existing saved project is rejected. Drafts are not written.

### Segment Method B (2026-11-09)

Segment tab only. `layoutSegments` is unchanged. Construction Stage Deflection reads this Method B layout; it does not recalculate it.

- **End Gap (m)** is stored on each BCM as `byGroup[StartPier::EndPier].endGap`. Method B is unchanged: `X_1 = gap`, `X_i = sum of lengths before node i` for nodes 2..N, `X_{N+1} = total length − gap`. The gap is that BCM's own value. A legacy project `gapStart` is kept only for the BCM that was selected when it was saved, and is not copied onto the other groups. `gapEnd` remains in saved data and is not used by Method B.
- The final node label defaults to `{last}+1` and can be replaced. The custom text is `finalLabel` on that BCM. Clearing it and clicking Apply restores the generated label. The label is display only. Node identity for deflection is `BCM key` + node index, and the last node uses `#final`, so a rename does not drop saved stage values.
- Local X is shown to 3 decimals. Before Apply, the length table previews the draft gap and label. Control points, drawings, and Construction Stage Deflection stay on the last approved gap, lengths, and label for the BCM being viewed.
- Control points and the Segment plan/elevation use `s = s0 + d·X` for the **selected** BCM's approved starting pier. `d` is +1 when that group's last pier chainage is greater than or equal to the first, otherwise −1. East/West still use `placeOnAlignment`. The gap is not applied a second time. Changing the final-node label does not move these coordinates.
- BCM length on this tab is the pier-to-pier length of the selected group. A warning shows when `sum(lengths) − BCM` exceeds 0.001 m, including the discrepancy. Lengths are not rewritten.
- Code: `src/lib/geometry/method-b.ts`. Tests: `tests/method-b.test.ts` and `tests/bcm-gap.test.ts`.

### Construction Stage Deflection (2026-11-09)

- Fifth preparation subtab immediately after Segment. **Columns** come from `layoutMethodB` for the selected pier group (`methodBDeflectionReference`): approved segment labels plus that BCM's final-node label (`finalLabel`, or `{last}+1`). **Row 1:** segment labels. **Row 2:** **X (m)**, three decimals, `layoutMethodB.localX`. **Row 3:** **Theoretical Elevation (m)**, four decimals, `layoutMethodB` joint Z (`profile.elevationAt` at `s0 + d·X`). **Row 4:** editable MIDAS node numbers. **Rows 5+:** construction stages (mm). X and elevation are read-only and are not written by paste. Both use the **approved** alignment, that BCM's End Gap, and that BCM's segments. A draft End Gap or final-node label does not change them until Apply. Deflection cells stay with the stable node id, so renaming the final node does not drop them. If a stored node still does not match, the status says those values need review and `preserveUnmatchedNodes` keeps them.
- Excel-style clipboard: tab/newline paste from the focused cell, auto-inserting stage rows when the paste is taller than the grid; blank cells stay empty; negatives and decimals are preserved. Shift+arrow extends a copy range; Ctrl+C writes TSV back to the clipboard. Tab, Enter, and arrows move between cells. The grid scrolls inside `.table-wrap`.
- Persisted field `constructionDeflection`: `{ group, byGroup[key]: { nodes: [{ id, label, nodeNumber }], stages: [{ name, deflections }] } }` in `approvedPayload`, localStorage, and `/api/project`. `id` is the stable node identity. Apply runs `applyConstructionDeflection` after segment validation; invalid numbers or missing stage names block Apply without overwriting approved data. Deflection values are **not** used in geometry calculations yet.
- Code: `src/lib/construction-deflection.ts`, `src/components/geometry/ConstructionDeflectionTable.tsx`, wiring in `src/components/geometry/GeometryApp.tsx` and `src/lib/model.ts`. Tests: `tests/deflection.test.ts`.

### Control Line (2026-11-10)

Sixth preparation subtab, immediately after Construction Stage Deflection. It does not recalculate Method B, elevations, or deflections.

- Rows, in order: Segment Label, X (m) to 3 decimals, Theoretical Elevation (m) to 4 decimals, Camber (mm), Node Number, then one row per approved construction stage. Each stage row uses the same name as Construction Stage Deflection (for example `Stage 1`, `Prestressing`). The table heading `Control line (mm)` states the unit.
- Segment labels, X, and elevations come from `methodBDeflectionReference` for the selected BCM, including that BCM's End Gap and final-node label. Node numbers and stage deflections come from the approved Construction Stage Deflection group. Camber is the only editable row.
- `Control Line = Deflection + Camber`, in millimeters, with the signs left as entered. A blank deflection or a blank camber leaves that control-line cell blank. A deflection of zero is a real number. Calculated control lines are not stored.
- Camber is stored per BCM under the stable pier key `StartPier::EndPier`, and per node under the stable node id (`#final` for the last node). It is not one project-wide array and it is not keyed by the display label. A BCM with no saved camber shows `0` in the editable cells and the note “Camber approval is required for this BCM.” Those zeros are not approved input until Apply. Apply on this tab saves the camber values currently shown for the selected BCM. Other BCMs keep their own camber. If node identity changes, unmatched camber values are kept and flagged for review instead of being shifted onto other nodes.
- Paste accepts one Excel row of camber values. Read-only rows are not inputs. Persisted field `controlLine`: `{ group, byGroup[bcmKey]: { nodes: [{ id, camber }] } }`.
- Code: `src/lib/control-line.ts`, `src/components/geometry/ControlLineTable.tsx`. Tests: `tests/control-line.test.ts`.

### Control Line graph (2026-11-10)

The lower half of the Control Line tab draws the control-line profile for one construction stage. The upper half remains the existing table. Camber is still the only editable row.

- The stage list is the approved Construction Stage Deflection stage names for the selected BCM. Choosing a stage redraws that stage. A removed stage returns the selection to the first remaining stage.
- The horizontal axis is the approved Method B local X, in meters, with the spacing left as calculated. The axis spans the BCM from the starting pier through the BCM length.
- The vertical axis is the control-line row already shown in the table for that stage, in millimeters. `Control Line = Deflection + Camber` is not calculated again inside the graph. The Y limits are always symmetric about zero: the largest absolute value on the plotted stage sets a rounded half-range, and `YMinimum = −YLimit` and `YMaximum = +YLimit` so the zero reference sits at the vertical center. Blank and non-finite values are ignored when finding that limit. When every value is zero or no valid points exist, the default frame is ±10 mm. By default the limit uses the selected stage. All stages widens the limit using every stage on the BCM, still symmetric. Fit returns to the selected-stage limit.
- The selected stage name is shown inside the plot at the upper right, using the same text as Construction Stage Deflection.
- A blank control-line cell is left out. Zero is plotted on the zero line. Consecutive values form one straight red segment. A blank cell starts a new segment, so separate construction regions stay disconnected.
- The two piers between the BCM ends are vertical black lines. Their names come from the selected BCM. Local X is `direction × (pier station − starting pier station)`, the same station difference Method B uses for node chainage. The lines stay on every stage.
- Hovering a node shows its label, node number when one is stored, X, stage name, and control-line value. The graph follows the table, including a camber preview before Apply. Graph points are not stored.
- Code: `src/lib/control-line-graph.ts`, `src/components/geometry/ControlLineGraph.tsx`. Tests: `tests/control-line-graph.test.ts`.

### Multiple projects (2026-11-10)

Preparation for Casting has a project bar above the existing subtabs. It shows the open project and package, with **Open Existing** and **Create New**.

- Each project has a stable id `prj_<time>_<salt>`. The registry stores `name`, `packageName`, `createdAt`, and `updatedAt`. The engineering record is stored under that id. A project name may be reused with a different package, and a package name may be reused with a different project. The unique pair is the trimmed, case-insensitive project name plus package name. Two projects may both contain `P1170::P1173`; those BCM records stay inside their own project.
- The file is `data/shared-project.json`. It holds `registry`, `projects` keyed by id, `activeId`, and `legacyByName` (the name-keyed copy from before ids). A browser also caches the open project in `localStorage` under `bc-geometry-alignment-v2::id:<id>`. This is one development machine. It is not a multiuser server and it is not a cloud backup. Copy `data/shared-project.json` and `data/backups/` to keep a copy.
- The first read migrates a name-keyed file. It writes a timestamped copy to `data/backups/` before changing the live file. The original VIA06 engineering object is kept in `legacyByName` and copied under its new id with `projectId` added. Alignment, piers, segments, deflections, camber, and applied geometry are not rewritten.
- **Create New** asks for a project name and package, trims both, and rejects a blank field. It rejects only when that same pair already exists, including differences of case or surrounding spaces, with the message "This project and package combination already exists." A repeated project name with a new package is a new record, and a repeated package with a new project name is a new record. The new record has no piers, no segment groups, no deflections, no camber, and no approved alignment. Its plan is two points at the origin so the loader has a valid empty alignment. It does not receive another project's geometry.
- **Open Existing** lists every saved project and package, including rows that repeat a project name or a package name, and loads that record's approved data into all six subtabs. The previous project's draft is not merged in. If the open project has edits that have not been applied, the app asks the user to stay or discard those edits. Discard does not apply them and does not copy them to the other project.
- Apply still approves only the open project's draft. Saving by `projectId` updates that record and its `updatedAt`. Other projects stay as they were.
- A later database can use the same `Project` → alignment, piers, spans, and BCM groups relationship. BCM rows remain keyed by the project id plus the BCM id. Control-line values stay calculated from that project's approved deflection and camber. No accounts or database client are included.
- Code: `src/lib/storage/shared-file.ts`, `src/app/api/project/route.ts`, `src/components/geometry/ProjectBar.tsx`. Tests: `tests/projects.test.ts`.

### Segment plan DXF export (2026-11-11)

Preparation for Casting → Segment → Plan has **Export DXF CAD File** at the top-left of the plan canvas. Fit stays at the top-right. Vertical elevation has no export button.

The file is an AutoCAD 2000 ASCII DXF (`AC1015`) with `$INSUNITS` set to metres. Coordinates are the approved Method B plan coordinates in the project coordinate system. They are not moved to a local origin, scaled, or taken from the canvas zoom. The writer in `src/lib/cad/segment-plan-dxf.ts` emits the entities. The existing DXF reader is unchanged.

The first writer was rejected by AutoCAD and ZWCAD with “Invalid or incomplete DXF input -- drawing discarded.” It declared AC1015 but wrote only HEADER, one LAYER table, and ENTITIES, used line feeds, left group codes unpadded, and omitted entity handles and subclass markers (`AcDbEntity`, `AcDbLine`, `AcDbPolyline`, `AcDbPoint`, `AcDbText`). The file now uses CRLF, 3-character group codes, `$HANDSEED`, and the AutoCAD 2000 sections CLASSES, TABLES (VPORT, LTYPE, LAYER, STYLE, VIEW, UCS, APPID, DIMSTYLE, BLOCK_RECORD), BLOCKS (`*MODEL_SPACE` and `*PAPER_SPACE`), ENTITIES, and OBJECTS. A coordinate that is missing, NaN, or infinite stops the download and explains why. It is not written as zero. The regression test parses the file with `dxf-parser`, which is a development dependency only and is not used by the export itself. AutoCAD and ZWCAD are not installed in this environment, so opening the file in CAD still has to be confirmed there.

Layers: `BC_CENTER`, `BC_EAST`, and `BC_WEST` are polylines through the samples already drawn on the plan, so a curve stays on the alignment. `SEGMENT_LINES` joins each node’s west and east points. `CONTROL_POINTS` are POINT entities, including the theoretical Z when the profile has one. `PIER_CENTER` is the transverse line at each selected pier, using `placeOnAlignment` at that pier’s station. `LABELS` are the pier names, segment labels, and the final-node label.

The download name is `{project}_{package}_{start pier}_{end pier}_SegmentPlan.dxf`. Export uses the approved geometry of the BCM on screen. If a segment length, End Gap, or label has not been applied, the button explains that and does not download the unapproved edit. If the approved plan has no coordinates, the button stays disabled. Export does not write the project file.

Tests: `tests/segment-plan-dxf.test.ts`.

### First casting references (2026-11-11)

Define Segment Length now has the columns #, Segment Node Label, First, Reference Node, X (m), and Length (m). The old Segment Label heading is Segment Node Label. The stored label text is unchanged.

First and Reference Node belong to one BCM and are stored by the stable node id (`StartPier::EndPier#index`, or `#final` for the last node). A checked node is its own reference and uses the alignment tangent at its Method B station. The left normal is `(-tᵧ, tₓ)`, the same East direction already used by `placeOnAlignment`. East is center plus the approved control-point offset along that normal, and West is center minus it. The approved deck geometry has one offset, so both sides use that distance. The calculation itself accepts separate East and West distances.

A node that is not checked uses the normal of the First node selected in its dropdown. It does not take a new tangent from its own station. A node with no selection keeps the local alignment normal. Unchecking a First node leaves its dependents in place and Apply asks for a new selection. Centers, stations, End Gap, segment lengths, and theoretical elevation Z are not recalculated. Construction-stage deflections, camber, and the control-line formula are not changed.

The Control Points Coordinate table, the plan, and the DXF export all use this approved result. First nodes are ringed on the plan and written as points on the `FIRST_REFERENCE` layer. An unapplied reference edit is treated like an unapplied segment edit: the export explains that Apply is required.

Tests: `tests/casting-reference.test.ts`.

### Setting Out Coordinates (2026-11-16)

Casting Control now opens the Setting Out Coordinates subtab. Preparation for Casting and its subtabs are unchanged. The page shows the current project, package, and BCM, the four approved pier coordinates in the global system, and the control points for the selected BCM.

Global X and Y are the approved Segment control points, including the First-reference East and West positions. They are not calculated again. Local X and Y are a rigid projection of those same points onto the tangent and left normal at the node’s approved First reference. The reference center is local (0, 0). Nodes on both sides of that reference keep the sign of the projection. A node with no approved reference, or a reference that is no longer a First node, keeps its global coordinates and is named in a note. Local export is withheld until every node has a reference.

Control-point Z is the approved theoretical elevation plus the BCM elevation adjustment in millimetres, divided by 1000, plus the approved camber for that node in millimetres, divided by 1000. Center, East, and West use that same Z, in both Local and Global. The camber is the approved Camber (mm) row from Control Line for this project, package, and BCM, matched by the stable node id. A BCM with no approved camber adds zero. A saved blank or unmatched camber is named for review and that node's Z stays blank. An unapplied camber edit is not used. The elevation adjustment input, its sign, its BCM storage, and its Apply behavior are unchanged, and the adjustment still does not move X or Y. Each BCM stores its own adjustment and its own camber. The Piers Coordinate table stays the theoretical elevation at each pier station. The control-point table and the PDF and Excel reports use the approved control-point Z. A typed elevation adjustment stays a draft until Apply. Local and Global are display choices.

Export Report writes a landscape PDF or an Excel workbook named `{project}_{package}_{start pier}_{end pier}_{Global|Local}_SettingOut`. The pier table in the report stays in global coordinates. Unapproved adjustments are not exported.

The page is split into two panels. The left panel holds the project, package, BCM, elevation adjustment, and Apply status. The right panel holds the pier table, the Local/Global and PDF/Excel choices, Export Report, and the control-point table. Export Report is a bordered button. While a file is being built it reads Exporting... and ignores a second click. After the download starts it shows Report exported. A blocked or failed export shows the message and leaves the button ready to try again.

Tests: `tests/setting-out.test.ts`.

### Erection Control and Survey History (2026-11-17)

Casting Control now has a second subtab, Erection Control and Survey History, after Setting Out Coordinates. It is a read-only sheet for the selected project and BCM. The fixed columns are Item, Description, and Unit. Every header and data cell is centered horizontally and vertically, including values that span West, Center, and East. Each approved Segment Node Label is a group of West, Center, and East, with Center in the middle. Station, control line, temperature, and survey date span the three points of a node. Theoretical elevation, target elevation, target lateral position, survey measurements, and erection errors stay in separate West, Center, and East cells. Station X is the Method B local X used by the Control Line table, shown to three decimals. Theoretical elevation is the camber-free profile elevation plus the approved BCM elevation adjustment, shown to four decimals. It does not include camber. Submitted target lateral Y is the local Y stored with that survey. A node without an approved local reference leaves that lateral value blank.

Row 2, Theoretical Elevation, is the camber-free profile elevation plus the approved BCM elevation adjustment. It stays visible before any survey is submitted. Rows 3 through 9 stay blank until Submit Survey succeeds for that node. Those rows then use that segment’s one saved survey record: the stored control line, the target from the stored camber-free base elevation plus that stored control line, the stored survey coordinates, the erection error from those stored targets and surveys, the stored temperature, the stored survey date, and the stored construction-stage name. A later change to camber, deflection, elevation adjustment, or the live control line does not change a submitted row. A later submission for the same segment replaces that record. A node with no submission leaves row 9 blank. Erection error remains target minus survey, in millimetres. There is no survey-correction row.

Below the sheet, two graphs plot only the Center cells of row 6: Vertical Erection Error (mm), then Lateral Erection Error (mm). Their X axis is the same Method B station already shown in row 1. A blank Center cell is omitted, a numerical zero is plotted, and a line stops at a blank cell instead of crossing it. West and East errors are not plotted. Each graph scales its own vertical axis symmetrically about zero. The two intermediate piers of the selected BCM are vertical reference lines at their approved local stations. The stage name in the corner is the submitted stage shown in the table; more than one displayed stage reads Mixed stages. The graphs read the table values and do not calculate a new error. Tests: `tests/erection-error-graph.test.ts`.

Tests: `tests/erection-sheet.test.ts`.

### F/T Setting Target (2026-11-19)

Casting Control has a third subtab, F/T Setting Target, after Erection Control and Survey History. It calculates a practical form-traveller setting for the next segment joint. The vertical target is the approved Setting Out Z plus the manual site adjustment and the manual wet-concrete correction, both converted from millimetres. The lateral target is the approved Setting Out local Y plus the manual site adjustment. Blank corrections stay blank. A numerical zero is applied. The previous joint is the neighboring node toward the nearer pier on the same side of the span. A pier joint or a closure joint can be chosen explicitly. Section A reads the selected submitted survey through the erection-sheet rows: target, survey, and erection error. Section B reads the approved Setting Out Z and local Y, including the camber already in that Z, and does not add the control line. Apply stores one F/T snapshot for that project, package, BCM, and next node. It does not write setting-out, control-line, survey, or erection records. A later change to camber, elevation adjustment, or the selected survey leaves the saved targets in place and asks for review. Tests: `tests/form-traveller.test.ts`.

A node whose reference in Preparation for Casting → Segment is that same node is an initial reference node. F/T Setting Target recognizes it from the stored reference id, not from the label. For that node the previous joint, survey record, survey date, and existing-segment table are omitted, and Apply and Approve for Casting do not require them. The saved snapshot and the casting approval keep the node’s own setting-out coordinates, corrections, targets, and Target Stage, with the previous-joint fields empty. A dependent node still requires its existing joint and submitted survey. The form-setting sheet and its PDF leave the existing-joint label off when that joint does not apply.

Approve for Casting, Cancel Approval, and Export PDF sit under the F/T setting table. Approval is a separate history from the Apply snapshot. It can be created only after Apply, with no unsaved edits and with every West, Center, and East correction and target present. The approval copies those saved values, the selected survey rows, and the survey stage chosen for the next joint. It does not recalculate them. Survey Submission shows that approved stage as a read-only field and uses it for the existing stage-specific control line and survey targets. An approved segment locks its manual inputs and Apply until Cancel Approval records a reason and keeps the revision. The next Apply can then be approved as the next revision, and only one revision is active. Export PDF is available only while an approval is active. Survey Submission uses the same export function for Download Form Setting Sheet, passing that joint’s active approval snapshot rather than the survey target coordinates. A cancelled approval is refused by that function. It prints the form setting coordinate sheet from the frozen approval: pier and segment, the next joint's erection-sheet station as X for A, B, and C, and the saved F/T setting target Y and Z. It does not recalculate those values and does not include the calculation tables. The form-traveller drawing sits inside the sheet above the A/B/C plan, with the next joint label and the existing joint label when that joint applies. The printed sheet has no revision line. A cancelled revision stays in the history and is not exported as a casting instruction. The coordinate sheet on screen is a draft preview until approval. No user identity is invented; the actor is unassigned until authentication exists. Tests: `tests/casting-approval.test.ts`.

### Survey Submission (2026-11-17)

Cast & Survey now opens on Survey Submission. The screen uses the engineering dashboard layout: slate navigation, a header with the current project and package, and two equal coordinate cards. Each card shows the same single-cell box-girder diagram, with A West, B Center, and C East, and the label follows the selected segment. Coordinate values, status rules, and both PDF exports are unchanged. The left side lists every approved segment node for the selected BCM in three columns: segment, status, and survey date. Status is derived from saved data. Cast means that segment has its one submitted survey, and the date is that record’s Survey Date. Ready means an approved F/T Setting Target has fixed the Target Stage and no survey has been submitted. Not Cast means neither is true; the row is locked, a click does not change the open segment, and the sheet explains that F/T approval is required first. A cancelled casting approval does not remove a survey that was already submitted. A submitted survey is immutable. Checked by, Approved by, and Reviewed by are entered under the survey table and saved with that record. After submission the button reads Survey Submitted and stays disabled, and the coordinates and names are read-only. A second submission is rejected and does not replace the saved record. Older records without those names stay intact and show the fields empty. The main area is two equal sheets that fill the space beside the node list. The left sheet is read-only and shows the pier, segment, Target Stage, stage-specific control line, and target coordinates for A West, B Center, and C East. Target X is that joint’s erection-sheet station. Target Y and Target Z stay on the existing survey calculations. The right sheet repeats the same identity and gives the surveyor the date, temperature, and measured X/Y/Z inputs. Checked by, Approved by, and Reviewed by sit under that table, and Submit Survey sits under those fields. Download Fabrication Status Summary prints one A4 landscape page titled Fabrication Status Summary. The upper band lists every segment joint for the selected BCM in station order, colored with the existing Survey Submission status: green for Cast, yellow for Ready, and white for Not Cast. The boxes wrap to the next row when the page width is full. A short statement follows the legend, then the existing vertical and lateral center-error graphs from the one saved survey record per segment. The bottom of the page leaves blank name and signature space under Prepared by, Checked by, and Approved by, and prints the download date at the lower right. It does not submit or change those records. The file name is Fabrication_Status_Summary followed by the project and package. Download Form Setting Sheet sits immediately to its right. It is enabled only for the selected joint’s active F/T approval and calls the same PDF function as F/T Setting Target. A joint with no active approval, including a cancelled approval, keeps the button disabled and shows that no valid approved form setting sheet is available.

The survey stage comes from the approved F/T Setting Target record for that joint. Survey Submission does not offer a stage selector. That approved stage selects the existing control line and target coordinates. The stage control line is the value already produced for that node and stage by the Control Line table, where control line equals approved deflection plus approved camber. Target Z is the camber-free base elevation plus that control line in metres. The base elevation is the theoretical profile elevation plus the approved BCM elevation adjustment. It is not the Setting Out Coordinates Z, because that screen also adds camber and the control line already contains camber. West, Center, and East share one Target Z. Target Local Y is unchanged and does not follow the stage. A blank control line is not treated as zero, and a control line of 0 mm is accepted. A missing base elevation or a missing First-reference local Y blocks submission. Nothing is saved unless every check passes.

Submit Survey stores one fixed record for that project, package, BCM, and segment joint. The record stores its own id, project, package, BCM, node id, node label, stage id, stage name, control line, camber-free base elevation, target Z, target local Y, survey coordinates, date, temperature, and submission time. Submitting the same segment again replaces that record completely. Older submissions are not kept in the active project. Where a segment already had several records, the newest submission timestamp is kept and the others are removed. A missing or tied timestamp is reported and left for review. Draft edits stay off the erection sheet until Submit Survey succeeds.

The erection sheet then shows the selected record’s fixed control line, fixed targets, survey Z, survey local Y, erection error, temperature, survey date, and construction stage. Survey X is stored with the submission and is not given an erection-error row. Nodes and stages without a submitted survey stay blank on rows 3 through 9. There is no survey-correction row.

Tests: `tests/survey-submission.test.ts`.

Changed files: `src/lib/cad/dwg-adapter.ts`, `src/lib/geometry/dwg.ts`, `src/lib/model.ts`, `src/components/geometry/GeometryApp.tsx`, `src/components/geometry/NumberCell.tsx`, `src/app/geometry.css`, `next.config.ts`, `package.json`, `public/wasm/libredwg-web.wasm`, `tests/apply.test.ts`, `tests/dwg.test.ts`, `tests/deflection.test.ts`, `src/lib/construction-deflection.ts`, `src/components/geometry/ConstructionDeflectionTable.tsx`.

Not done, and not to be started without approval:

- Increment 4 was not defined. Do not add Supabase, authentication, or new engineering features.
- `@mlightcad/libredwg-web` is GPL-3.0. Using it inside this local app is fine. Shipping the DWG reader in a closed-source commercial product needs a separate license review before release. DXF parsing does not use that package. Replace `openLibreDwg` in the adapter if the reader changes.

Checks after reorganization: run `npx tsc --noEmit`, `npm run check:geometry`, `npm test`, and `npm run build` inside `NextJS_App/`. Legacy regression: `node --test tests/geometry.test.js` inside `Old_NodeJS_Backup/` (optional).

## 11. Folder reorganization (2026-11-04)

### Layout (repository root)

```
BC Geometry/
├── README.md
├── reorg-backup-20261104-101755.zip   # pre-move backup (valid; includes web/, data/, js/, PROJECT_CONTEXT)
├── NextJS_App/                        # ACTIVE — open in Cursor; npm run dev → :3000
├── Old_NodeJS_Backup/                 # legacy static app → :4173
└── web/                               # stale duplicate; safe to delete when nothing uses it (see below)
```

### NextJS_App (self-contained)

- **Source:** `src/` (components, `lib/geometry`, `lib/canvas`, `lib/cad`, `lib/model`, API route).
- **Assets:** `public/data/project.json`, `public/wasm/libredwg-web.wasm`, `public/samples/line-arc.dxf`.
- **Runtime data:** `data/shared-project.json` (Apply / `/api/project`; gitignored).
- **Tests:** `tests/*.ts`, fixtures in `tests/fixtures/` only — no imports outside `NextJS_App/`.
- **Docs:** this file at `NextJS_App/PROJECT_CONTEXT.md`.

### Old_NodeJS_Backup

Archived `index.html`, `server.js`, `css/`, `js/`, `data/`, `samples/`, `tests/`, root `package.json`, CAD files, optional `root-residual/`.

### Final verification (2026-11-04)

| Command | Result |
|---------|--------|
| `npx tsc --noEmit` | Pass (`layout.tsx` uses `ReactNode`; no runtime change) |
| `npm run check:geometry` | Pass |
| `npm test` | 91 / 91 pass |
| `npm run build` | Pass |

Runtime, tests, and configs do **not** reference the sibling `web/` folder.

### Removing stale `web/` at repository root

`NextJS_App/` is authoritative. The old `web/` copy is redundant after reorganization.

1. Close Cursor terminals running `npm run dev` from `web/` (or any cwd under `web/`).
2. In Task Manager, end **Node.js** processes whose command line includes `BC Geometry\web` (not `NextJS_App`).
3. Optionally close Cursor if the folder stays locked (OneDrive or IDE file watch).
4. Delete the entire `BC Geometry\web` folder in Explorer.

Do not delete until dev servers and editors release handles on that path.

Original segment slice, already in the root app:

- The Piers list chooses four consecutive span piers. BCM length is that frame, not the whole bridge.
- Gaps are shown only for a bridge end pier. The two middle piers are the segments drawn dark green. They are not named in the length table.
- Segment lengths are editable and are not forced equal. East and west coordinates use Control Point Offset.
- The first drawing is the plan. The second is the vertical elevation. The length table columns are #, Label, and Length (m).

Next steps for a new session:

1. Read this file. Do not restore L1/L2 columns, the 8-point clothoid import, Grade % / K columns, or a warning when the vertical list is shorter than the plan. Do not add longitudinal camber, casting direction, beam-end rotation, the vertical camber table, or the segment Pier column unless the user asks. Do not change the copied geometry equations.
2. Wait for approval before any further increment. Do not add Supabase, auth, or new engineering features until the user asks.
3. The original app stays at http://127.0.0.1:4173/ with `main.js?v=project1`. Do not kill a healthy server. Do not replace typed segment lengths with the 2.5 m starter.
4. Keep vertical stations independent of plan length. Keep one BCM to four consecutive piers.

Browser verification is required for UI changes. Unlock the browser when finished.
