# Test fixtures

Self-contained reference data for `NextJS_App` tests (no imports outside this folder).

| File | Use |
|------|-----|
| `project.json` | Reference project snapshot (P1170–P1207) |
| `p1170-piers-expected.json` | Expected pier layout for regression only — app code must not read this |
| `P1170toP1218.dwg`, `.dxf` | DWG/DXF parity test |
| `line-arc.dxf` | DXF geometry unit tests |

Pier coordinates in the expected JSON are verified outputs for the reference inputs, not hardcoded application values.
