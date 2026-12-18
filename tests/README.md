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
insets), and custom halo/ink/feather/guard options.

## JavaScript

Requires Node 18+. Copies the shipped web scripts into `tests/js/.tmp` and
removes the temporary folder afterward:

```bash
node tests/js/run.mjs
```

Covers: old/new widget-order migration (`mossWidgetOrder` / `onConfigure` /
`serialize` marker), quick layout checks, layout import validation (including
points-only exported insets), slanted-edge and concave-inset bubble checks, shot
options, stable-ID outfit history rows, and the character-card normalize/merge
helpers.
