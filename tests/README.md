# Tests

Offline smoke tests for MOSS-MangaLayout. No ComfyUI server or GPU is required.

## Python

Run with ComfyUI's Python (requires `torch`, `numpy`, and `Pillow`):

```bash
# Windows, using the Python bundled next to this portable ComfyUI tree
..\..\..\python\python.exe tests/test_smoke.py
..\..\..\python\python.exe tests/test_insets.py

# or any Python environment with the same dependencies
python tests/test_smoke.py
python tests/test_insets.py
```

Covers: example UI/API consistency and `schema_version`, layout geometry and
compiled prompt wording, `background:false`, structured region / `pixel_box`,
preview warnings, legacy Chinese-script fixes, and candidate text protection
(feathered ellipse/rounded-rect mask, bicubic resampling). The inset suite adds
quad geometry, guide/region maps, layer/rank resizing, stable `panel_id` order,
mask/paste equivalence, slanted-edge bubble containment (including concave
insets), and custom halo/ink/feather/guard options. Bubble tails add explicit
`tail` handling: prompt direction phrases with the legacy default tail wording
stripped, page-ratio scaling of `tail.x` / `tail.y`, `region.text_tails`
triangles, and the 6px feathered tail patch in `panel_alpha`. Layouts without a
`tail` field must stay byte-identical.

## JavaScript

Requires Node 18+. Copies the shipped web scripts into `tests/js/.tmp` and
removes the temporary folder afterward:

```bash
node tests/js/run.mjs
```

Covers: old/new widget-order migration (`mossWidgetOrder` / `onConfigure` /
`serialize` marker), quick layout checks, layout import validation (including
points-only exported insets), slanted-edge and concave-inset bubble checks, shot
options, stable-ID outfit history rows, the character-card normalize/merge
helpers, element-level `state_json` shape validation (including preserving a
malformed state slot through widget-order migration), and bubble tails
(`resolveTail` / `tailGeometry` / `tailDirection` / `tailVisible`, tri-state
`enabled`, root-vs-tip anti-pinch, and `badTails` warnings).

## Optional browser interaction check (local, not part of the offline suite)

`tests/js/roles-browser.cjs` drives the P0 character panel in headless Edge through
`playwright-core`. It requires a local ComfyUI at `http://127.0.0.1:8188` and an
installed `playwright-core` (available through `NODE_PATH`). It reads the existing
page and intercepts every non-GET/HEAD request, so save and generation endpoints
are not called. The script covers role/profile focus, undo/redo, explicit empty
outfit overrides, reload, presence, long-tag wrapping, stable-ID binding, and
the malformed-state fallback to the raw JSON editor (invalid state is rejected
without breaking the panel and recovers after applying fixed JSON).
