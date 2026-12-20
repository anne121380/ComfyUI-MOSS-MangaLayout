# -*- coding: utf-8 -*-
"""Offline smoke tests for MOSS-MangaLayout (no ComfyUI server / GPU needed).

Run with the same Python environment as ComfyUI (torch/numpy/Pillow available):

    python tests/test_smoke.py

Covers: example workflow consistency + schema_version, layout geometry, compiled
prompt wording, background:false, structured region / pixel_box, preview warnings,
and legacy (missing schema_version) compatibility.
"""
import copy
import importlib.util
import json
import sys
from pathlib import Path
import torch  # ComfyUI's Python environment

ROOT = Path(__file__).resolve().parents[1]
WF = ROOT / "workflows"
spec = importlib.util.spec_from_file_location("moss_layout_under_test", ROOT / "__init__.py", submodule_search_locations=[str(ROOT)])
pkg = importlib.util.module_from_spec(spec)
sys.modules["moss_layout_under_test"] = pkg
spec.loader.exec_module(pkg)
from moss_layout_under_test import chinese_script, moss_preview, nodes, structured_tools  # noqa: E402

PASS = 0
FAIL = 0


def check(name, cond, extra=""):
    global PASS, FAIL
    if cond:
        PASS += 1
        print(f"PASS | {name}")
    else:
        FAIL += 1
        print(f"FAIL | {name}" + (f" | {extra}" if extra else ""))


def load_pair(name):
    ui = json.loads((WF / f"{name}.json").read_text(encoding="utf-8"))
    api = json.loads((WF / f"{name}.api.json").read_text(encoding="utf-8"))
    return ui, api


def payload_from_api(api, **over):
    i10 = api["10"]["inputs"]
    out = {
        "layout_json": i10["layout_json"], "width": 896, "height": 1280,
        "characters": i10.get("characters", ""), "style_meta": i10.get("style_meta", ""),
        "page_caption": i10.get("page_caption", ""),
    }
    if "11" in api:
        i11 = api["11"]["inputs"]
        out.update({"state_json": i11["state_json"], "selected_panel": int(i11.get("selected_panel", 1)),
                    "transfer_binding_json": i11.get("transfer_binding_json", "{}")})
    out.update(over)
    return out


# ---------------- 1. examples: schema + UI/API consistency ----------------
print("\n== examples ==")
for name in ("moss_manga_only", "moss_manga_page", "moss_manga_redo"):
    ui, api = load_pair(name)
    L = json.loads(api["10"]["inputs"]["layout_json"])
    check(f"{name}: layout schema_version=1", L.get("schema_version") == 1)
    n10 = next(n for n in ui["nodes"] if n.get("id") == 10 and n.get("type") == "MOSSMangaLayoutEditor")
    w = n10["widgets_values"]
    check(f"{name}: UI/API layout + page fields match",
          w[5] == api["10"]["inputs"]["layout_json"] and w[2] == api["10"]["inputs"].get("characters", "")
          and w[3] == api["10"]["inputs"].get("style_meta", "") and w[4] == api["10"]["inputs"].get("page_caption", ""))
    nm10 = n10.get("widgets_values_named")
    check(f"{name}: UI layout matches widgets_values_named", nm10 is None or nm10.get("layout_json") == w[5])
    if "11" in api:
        n11 = next(n for n in ui["nodes"] if n.get("id") == 11 and n.get("type") == "MOSSStructuredPrompt")
        S = json.loads(api["11"]["inputs"]["state_json"])
        check(f"{name}: state schema_version=1", S.get("schema_version") == 1)
        check(f"{name}: UI/API state + selected_panel match",
              n11["widgets_values"][0] == api["11"]["inputs"]["state_json"]
              and int(n11["widgets_values"][1]) == int(api["11"]["inputs"].get("selected_panel", 1)))
        nm11 = n11.get("widgets_values_named")
        check(f"{name}: UI state matches widgets_values_named", nm11 is None or nm11.get("state_json") == n11["widgets_values"][0])

ref = WF / "moss_manga_redo_reference.jpg"
check("redo reference image bundled", ref.is_file() and ref.stat().st_size > 100_000)
redo_api = load_pair("moss_manga_redo")[1]
check("redo: reference image wired + selected_panel=3",
      redo_api["20"]["inputs"].get("image") == "moss_manga_redo_reference.jpg"
      and int(redo_api["11"]["inputs"].get("selected_panel", 0)) == 3)

# ---------------- 2. layout geometry + prompt wording (P0 regression) ----------------
print("\n== layout / forced geometry ==")
api = load_pair("moss_manga_page")[1]
i10 = api["10"]["inputs"]
L0, panels = nodes.parse_layout(i10["layout_json"], 896, 1280)
for i, p in enumerate(panels, 1):
    for t in p["texts"]:
        inside = t["x"] >= p["x"] - 0.01 and t["y"] >= p["y"] - 0.01 and t["x"] + t["w"] <= p["x"] + p["w"] + 0.01 and t["y"] + t["h"] <= p["y"] + p["h"] + 0.01
        check(f"panel {i}: text {t['text'][:8]} inside its panel", inside)
layout_prompt = nodes.build_prompt(panels, 896, 1280, i10.get("style_meta", ""), i10.get("page_caption", ""), i10.get("characters", ""))
check("layout prompt has no schema_version", "schema_version" not in layout_prompt)
lp = json.loads(layout_prompt)
text_caps = [it.get("caption", "") for it in lp["items"] if it.get("label") == "text"]
check("P0: p3 bubble described as bottom-left of panel 3", any("bottom-left of panel 3" in c for c in text_caps), str(text_caps))
check("P0: p4 bubble described as top-right of panel 4", any("top-right of panel 4" in c for c in text_caps), str(text_caps))

# ---------------- 3. structured compile / region / background:false ----------------
print("\n== structured compile ==")
state = json.loads(api["11"]["inputs"]["state_json"])
compiled, panel_prompt, region = structured_tools.compile_state(json.loads(layout_prompt), copy.deepcopy(state), 3)
check("structured compile returns dict + single-panel caption", isinstance(compiled, dict) and "Single panel illustration only" in panel_prompt)
check("structured region page size + bbox", region["page_w"] == 896 and region["page_h"] == 1280 and len(region["bbox"]) == 4)
check("structured region bbox matches panel 3", region["bbox"] == [8, -432, 624, -8], str(region["bbox"]))
check("selected panel bbox maps to pixel box (16,648,440,1264)",
      structured_tools.pixel_box(region["bbox"], region, 896, 1280) == (16, 648, 440, 1264),
      str(structured_tools.pixel_box(region["bbox"], region, 896, 1280)))
styles_by_panel = {}
for pn in (1, 3, 4):
    _, _, r_pn = structured_tools.compile_state(json.loads(layout_prompt), copy.deepcopy(state), pn)
    styles_by_panel[pn] = r_pn.get("text_styles")
check("region carries bubble styles for protection", styles_by_panel == {1: ["rect"], 3: ["oval"], 4: ["cloud"]}, str(styles_by_panel))
sp = json.dumps(compiled, ensure_ascii=False)
check("structured prompt has no schema_version", "schema_version" not in sp)
check("scene hoisted: library scene appears once in page prompt", sp.count("quiet library interior") == 1, str(sp.count("quiet library interior")))

p_false = json.loads(nodes.build_prompt(panels, 896, 1280, "", "", "", False))
check("bg=false: summary carries page_w/page_h", p_false["summary"].get("page_w") == 896 and p_false["summary"].get("page_h") == 1280)
check("bg=false: no full-page object", not any("white manga page" in it.get("caption", "").lower() for it in p_false["items"] if it.get("label") == "object"))
compiled_f, _, region_f = structured_tools.compile_state(copy.deepcopy(p_false), copy.deepcopy(state), 1)
check("bg=false: compile_state works with accurate region", region_f["page_w"] == 896 and region_f["page_h"] == 1280 and region_f["bbox"] == [-624, -432, -8, -8], str(region_f.get("bbox")))
p_bad = copy.deepcopy(p_false)
p_bad["summary"].pop("page_w", None)
p_bad["summary"].pop("page_h", None)
_, _, region_bad = structured_tools.compile_state(p_bad, copy.deepcopy(state), 1)
check("bg=false/no dims: compile_state does not crash", region_bad["page_w"] == 0 and region_bad["page_h"] == 0)
try:
    structured_tools.pixel_box(region_bad["bbox"], region_bad, 896, 1280)
    check("bg=false/no dims: crop gives clear error", False)
except ValueError as e:
    check("bg=false/no dims: crop gives clear error", "原页尺寸无效" in str(e) and "单格重画" in str(e))

# optional panel.shot (layout editor's shot dropdown): prepended at compile time
shot_panels = copy.deepcopy(panels)
shot_panels[0]["caption"] = "Wide shot from the library doorway: tall bookshelves and warm afternoon light."
shot_panels[0]["shot"] = "close-up"
shot_prompt = json.loads(nodes.build_prompt(shot_panels, 896, 1280, "", "", "", False))
shot_cap = shot_prompt["items"][0]["caption"]
check("shot: leading shot phrase replaced + prepended", shot_cap.startswith("Panel 1") and "close-up, the library doorway: tall bookshelves" in shot_cap and "Wide shot" not in shot_cap, shot_cap[:120])
shot_panels[1]["caption"] = "close-up of her face"
shot_panels[1]["shot"] = "wide shot"
shot_prompt2 = json.loads(nodes.build_prompt(shot_panels, 896, 1280, "", "", "", False))
shot_objs2 = [it["caption"] for it in shot_prompt2["items"] if it.get("label") == "object"]
check("shot: 'of' stripped when replacing", "wide shot, her face" in shot_objs2[1], shot_objs2[1][:120])
check("shot: absent field leaves caption untouched", panels[2]["caption"] in shot_objs2[2] and "shot" not in panels[2])
shot_panels[2]["caption"] = "from the doorway, Mari looks into the chapel"
shot_panels[2]["shot"] = "close-up"
shot_prompt3 = json.loads(nodes.build_prompt(shot_panels, 896, 1280, "", "", "", False))
shot_objs3 = [it["caption"] for it in shot_prompt3["items"] if it.get("label") == "object"]
check("shot: leading from/of kept when no shot prefix was replaced", "close-up, from the doorway, Mari looks into the chapel" in shot_objs3[2], shot_objs3[2][:140])

# ---------------- 4. preview + warnings ----------------
print("\n== preview / warnings ==")
base = payload_from_api(api, structured=True)
pv = moss_preview.compile_preview(base)
check("preview structured ok", pv.get("success") is True and pv.get("mode") == "structured")
check("preview prompt == direct compile", pv.get("prompt") == json.dumps(compiled, ensure_ascii=False))
check("preview clean example has no warnings", not [w for w in pv.get("warnings", []) if w["level"] == "warn"], str([w["code"] for w in pv.get("warnings", [])]))
check("preview stats sane", pv["stats"]["panels"] == 4 and pv["stats"]["texts"] == 3 and pv["stats"]["approx_tokens"] < pv["stats"]["chars"])

lay = json.loads(i10["layout_json"])
lay["panels"][2]["texts"][0]["y"] = 470
lay["panels"][3]["texts"][0]["x"] = 180
lay["panels"][3]["texts"][0]["y"] = 40
w3 = [w["code"] for w in moss_preview.compile_preview(payload_from_api(api, layout_json=json.dumps(lay, ensure_ascii=False))).get("warnings", [])]
check("wrong-panel text detected twice", w3.count("text_in_other_panel") == 2, str(w3))

lay = json.loads(i10["layout_json"])
lay["panels"][0]["texts"][0]["text"] = "这是一段特别长的旁白文字，用来测试气泡容量估算是否会提醒可能排不下的问题，请加宽或拆句"
check("text_too_long detected", "text_too_long" in [w["code"] for w in moss_preview.compile_preview(payload_from_api(api, layout_json=json.dumps(lay, ensure_ascii=False))).get("warnings", [])])

lay = json.loads(i10["layout_json"])
lay["panels"][0]["texts"].append(dict(lay["panels"][0]["texts"][0], x=30, y=30))
check("text_overlap detected", "text_overlap" in [w["code"] for w in moss_preview.compile_preview(payload_from_api(api, layout_json=json.dumps(lay, ensure_ascii=False))).get("warnings", [])])

lay = json.loads(i10["layout_json"])
for p in lay["panels"]:
    p["texts"] = []
info = [(w["level"], w["code"]) for w in moss_preview.compile_preview(payload_from_api(api, layout_json=json.dumps(lay, ensure_ascii=False))).get("warnings", [])]
check("no_text info emitted", ("info", "no_text") in info, str(info))

long_pv = moss_preview.compile_preview(payload_from_api(api, page_caption="very long scenery " * 600))
check("prompt_long detected", "prompt_long" in [w["code"] for w in long_pv.get("warnings", [])], str(long_pv["stats"]))

check("invalid layout -> error", moss_preview.compile_preview({"layout_json": "{bad"}).get("success") is False)
check("invalid state -> error", moss_preview.compile_preview(payload_from_api(api, state_json="{bad", structured=True)).get("success") is False)
check("selected panel out of range -> error", moss_preview.compile_preview(payload_from_api(api, selected_panel=99, structured=True)).get("success") is False)
check("explicit structured:false ignores state_json", moss_preview.compile_preview(payload_from_api(api, state_json=api["11"]["inputs"]["state_json"], structured=False)).get("mode") == "layout")
check("selected_panel 0 is an error (not silently 1)", moss_preview.compile_preview(payload_from_api(api, state_json=api["11"]["inputs"]["state_json"], selected_panel=0, structured=True)).get("success") is False)
bind = {"enabled": True, "field": "identity", "scope": "page", "actor_id": "actor1"}
bind_pv = moss_preview.compile_preview(payload_from_api(api, state_json=api["11"]["inputs"]["state_json"], structured=True,
                                                        vocab_transfer="BLUE HAIR TEST", transfer_binding_json=bind))
check("transfer_binding_json accepts a dict (mirrors node)", bind_pv.get("success") is True and "BLUE HAIR TEST" in bind_pv.get("prompt", ""), bind_pv.get("error", ""))
check("invalid binding shape errors like the node", moss_preview.compile_preview(payload_from_api(api, state_json=api["11"]["inputs"]["state_json"], structured=True, transfer_binding_json=[])).get("success") is False)
try:
    weird = copy.deepcopy(panels)
    weird[0]["texts"][0]["w"] = None
    ww = moss_preview.validate_layout(L0, weird, 896, 1280)
    check("validate_layout tolerates missing text width (no TypeError)", any(w["code"] == "text_zero_size" for w in ww))
except Exception as e:
    check("validate_layout tolerates missing text width (no TypeError)", False, str(e))
check("width=0 clamps instead of falling back to page width", moss_preview.compile_preview(payload_from_api(api, width=0)).get("success") is True)

# ---------------- 5. legacy / schema compatibility ----------------
print("\n== legacy / schema ==")
L_legacy = json.loads(i10["layout_json"])
L_legacy.pop("schema_version", None)
S_legacy = json.loads(api["11"]["inputs"]["state_json"])
S_legacy.pop("schema_version", None)
L_parsed, _ = nodes.parse_layout(json.dumps(L_legacy, ensure_ascii=False), 896, 1280)
check("legacy layout (no schema_version) accepted", L_parsed.get("schema_version") == 1 and len(L_parsed.get("panels", [])) == 4)
_, legacy_panels = nodes.parse_layout(json.dumps(L_legacy, ensure_ascii=False), 896, 1280)
legacy_prompt = nodes.build_prompt(legacy_panels, 896, 1280, "", "", "")
check("legacy layout compiles without schema_version in prompt", "schema_version" not in legacy_prompt)
try:
    structured_tools.compile_state(json.loads(layout_prompt), S_legacy, 1)
    check("legacy state (no schema_version) compiles", True)
except Exception as e:
    check("legacy state (no schema_version) compiles", False, str(e))

# ---------------- 6. legacy Chinese script node fixes ----------------
print("\n== legacy Chinese script ==")
check("preset aliases match layout-editor names", len(chinese_script._geom_from_preset("开门五格")["panels"]) == 5
      and len(chinese_script._geom_from_preset("四格均分")["panels"]) == 4)
script = chinese_script.SAMPLE_SCRIPT.replace("台词：老师，欢迎您来！", "台词：老师，欢迎您来！\n台词：今天天气真好。")
ch_panels = chinese_script.parse_chinese_script(script)
ch_prompt, _ = chinese_script.build_moss_from_chinese(
    ch_panels, chinese_script._geom_from_preset("开门五格"), 896, 1280,
    "aris_(blue_archive)", "chapel interior", "black and white manga, screentone", "")
ch_lp = json.loads(ch_prompt)
ch_cap = ch_lp["summary"]["caption"]
check("mono style_meta does not claim full-color", ch_cap.startswith("Black-and-white"), ch_cap[:60])
ch_texts = [it for it in ch_lp["items"] if it.get("label") == "text"]
check("speaker fallback is generic (no hard-coded Mari)", all("Mari" not in it["caption"] for it in ch_texts))
check("all bubbles placed (no page 0,0 fallback for 2nd+ bubbles)",
      all(not (it["bbox"][1] == -448 and it["bbox"][0] == -640) for it in ch_texts),
      str([it["bbox"] for it in ch_texts]))
# panel 2 has 2 bubbles: pick the text items inside panel 2's pixel box (x 20..440, y 420..840)
p2 = [it for it in ch_texts if (it["bbox"][1] + 448) >= 20 and (it["bbox"][1] + 448) <= 440 and (it["bbox"][0] + 640) >= 420 and (it["bbox"][0] + 640) <= 840]
check("two bubbles in panel 2 are stacked inside the panel", len(p2) == 2 and p2[1]["bbox"][0] > p2[0]["bbox"][0], str([it["bbox"] for it in p2]))
ch_default = json.loads(chinese_script._default_layout_json())
check("legacy node default layout has schema_version=1", ch_default.get("schema_version") == 1)
check("legacy node display name marked", "Legacy" in chinese_script.NODE_DISPLAY_NAME_MAPPINGS.get("MOSSMangaChineseScript", ""))

# ---------------- 7. candidate text protection: feathered shape mask, not hard rect ----------------
print("\n== PANEL candidate protection ==")
orig = torch.full((1, 128, 128, 3), 0.1, dtype=torch.float32)
cand = torch.full((1, 128, 128, 3), 0.9, dtype=torch.float32)
# page 128x128; bbox yxyx for pixel box x 32..96, y 48..80 => [-16,-32,16,32] (abs_centralized)
reg_oval = {"version": 1, "bbox_coord_space": "abs_centralized", "bbox_format": "yxyx",
            "bbox": [-64, -64, 64, 64], "text_boxes": [[-16, -32, 16, 32]], "text_styles": ["oval"],
            "page_w": 128, "page_h": 128}
chosen, cmp_img = structured_tools.MOSSPanelCandidate().run(orig, cand, json.dumps(reg_oval), "采用候选格", True)
check("candidate: output shapes", tuple(chosen.shape) == (1, 128, 128, 3) and tuple(cmp_img.shape) == (1, 128, 256, 3), f"{tuple(chosen.shape)} / {tuple(cmp_img.shape)}")
check("candidate: bubble center restored from original", abs(float(chosen[0, 64, 64, 0]) - 0.1) < 1e-4, str(float(chosen[0, 64, 64, 0])))
check("candidate: oval corner is NOT a hard rectangle restore", float(chosen[0, 49, 33, 0]) > 0.5, str(float(chosen[0, 49, 33, 0])))
edge = float(chosen[0, 64, 100, 0])
check("candidate: feathered edge blends between candidate and original", 0.12 < edge < 0.85, str(edge))
check("candidate: outside the panel stays candidate", abs(float(chosen[0, 5, 5, 0]) - 0.9) < 1e-4)
# legacy region without text_styles should still work (rounded-rect fallback)
reg_legacy = {k: v for k, v in reg_oval.items() if k != "text_styles"}
chosen2, _ = structured_tools.MOSSPanelCandidate().run(orig, cand, json.dumps(reg_legacy), "采用候选格", True)
check("candidate: legacy region_json (no text_styles) still protects", abs(float(chosen2[0, 64, 64, 0]) - 0.1) < 1e-4)

# ---------------- 8. compile hygiene: no trailing comma / space burrs ----------------
print("\n== compile hygiene ==")
cf = structured_tools._clean_fragment
check("clean: strips leading/trailing commas, Chinese commas and semicolons",
      cf(" blush, angry, ") == "blush, angry" and cf("，笑，，") == "笑" and cf("a; ") == "a" and cf(", , x , ,") == "x",
      repr([cf(" blush, angry, "), cf("，笑，，"), cf("a; "), cf(", , x , ,")]))
check("clean: keeps inner punctuation and leaves clean text byte-identical",
      cf("a, b, c") == "a, b, c" and cf("") == "" and cf(None) == "" and cf("   ") == "",
      repr([cf("a, b, c"), cf(""), cf(None), cf("   ")]))

dirty_state = {
    "version": 1, "schema_version": 1,
    "scene": "quiet library interior, ",
    "style": "clean line art, ",
    "characters": [{
        "id": "actor1",
        "identity": "adult woman, short dark hair, ",
        "outfit": "white blouse, navy trousers, ",
        "action": "kneeling on the stone floor, ",
        "expression": "blush, angry, ",
        "gaze": "looking at viewer, ",
    }],
    "panels": {"1": {"camera": "close-up, ", "actors": {"actor1": {"enabled": True}}}},
}
dirty_out, _, _ = structured_tools.compile_state(json.loads(layout_prompt), copy.deepcopy(dirty_state), 1)
dirty_text = json.dumps(dirty_out, ensure_ascii=False)
obj_caps = " ".join(it.get("caption", "") for it in dirty_out["items"] if it.get("label") == "object")
sum_cap = dirty_out["summary"]["caption"]
check("no ', ;' burr anywhere in the compiled prompt", ", ;" not in dirty_text and "，；" not in dirty_text, dirty_text[:400])
check("no ',.' burr anywhere in the compiled prompt", ",." not in dirty_text and "，。" not in dirty_text and ", ." not in dirty_text, dirty_text[:400])
check("expression keeps its inner commas and loses the tail",
      "expression=blush, angry; gaze=looking at viewer" in obj_caps, obj_caps[:400])
check("identity / outfit / action lose their tails",
      "identity=adult woman, short dark hair" in obj_caps
      and "outfit=white blouse, navy trousers" in obj_caps
      and "action=kneeling on the stone floor" in obj_caps, obj_caps[:400])
check("camera loses its tail", "camera: close-up." in obj_caps, obj_caps[:400])
check("hoisted scene / style lose their tails",
      "scene: quiet library interior" in sum_cap and "style: clean line art" in sum_cap, sum_cap[:300])

junk_state = copy.deepcopy(dirty_state)
junk_state["characters"][0]["expression"] = ", , "
junk_out, _, _ = structured_tools.compile_state(json.loads(layout_prompt), junk_state, 1)
junk_caps = " ".join(it.get("caption", "") for it in junk_out["items"] if it.get("label") == "object")
check("a field that is only punctuation is dropped instead of emitted", "expression=" not in junk_caps, junk_caps[:300])

p_chars = json.loads(nodes.build_prompt(panels, 896, 1280, "", "", "lilith_sv, ", False))
chars_cap = p_chars["summary"]["caption"]
check("global Characters list loses the trailing comma",
      "Characters: lilith_sv." in chars_cap and "lilith_sv,." not in chars_cap, chars_cap[:200])
p_chars_cn = json.loads(nodes.build_prompt(panels, 896, 1280, "", "", "lilith_sv， ", False))
check("global Characters list also cleans a Chinese comma",
      "Characters: lilith_sv." in p_chars_cn["summary"]["caption"], p_chars_cn["summary"]["caption"][:200])

char_panels = copy.deepcopy(panels)
char_panels[0]["characters"] = "lilith_sv, "
p_panel = json.loads(nodes.build_prompt(char_panels, 896, 1280, "", "", "", False))
panel_caps = " ".join(it.get("caption", "") for it in p_panel["items"] if it.get("label") == "object")
check("panel-level Characters line loses the trailing comma",
      "Characters in panel 1: lilith_sv" in panel_caps and "lilith_sv," not in panel_caps, panel_caps[:200])


print(f"\n{PASS}/{PASS + FAIL} passed")
if FAIL:
    sys.exit(1)
