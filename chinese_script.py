# -*- coding: utf-8 -*-
"""Chinese storyboard script -> MOSS-Image layout prompt.

User fills role tag + shared scene + plain multiline Chinese panels.
Coordinates come from a layout preset (or pasted layout_json).
No LLM; Chinese action captions are passed through as-is.
"""
from __future__ import annotations

import json
import re
from typing import Any

from .default_layout import DEFAULT_LAYOUT, DEFAULT_META, DEFAULT_CHARS
from .nodes import (parse_layout, draw_preview, KIND_DESC, STYLE_DESC, KIND_DEFAULT_STYLE,
                    resolve_style, text_item_caption, clean_fragment, tail_visible, tail_geometry)

W_DEFAULT, H_DEFAULT = 896, 1280

PRESET_GEOMS: dict[str, dict[str, Any]] = {
    "5格_开门祈祷": {
        "page_w": 896, "page_h": 1280, "background": True,
        "panels": [
            {"x": 20, "y": 20, "w": 856, "h": 380,
             "text_box": {"x": 40, "y": 40, "w": 300, "h": 60, "kind": "narration"}},
            {"x": 20, "y": 420, "w": 420, "h": 420,
             "text_box": {"x": 60, "y": 440, "w": 330, "h": 70, "kind": "speech"}},
            {"x": 456, "y": 420, "w": 420, "h": 420,
             "text_box": {"x": 480, "y": 440, "w": 350, "h": 70, "kind": "speech"}},
            {"x": 20, "y": 860, "w": 560, "h": 400,
             "text_box": {"x": 40, "y": 880, "w": 330, "h": 70, "kind": "thought"}},
            {"x": 600, "y": 860, "w": 276, "h": 400,
             "text_box": {"x": 680, "y": 880, "w": 160, "h": 60, "kind": "speech"}},
        ],
    },
    "4格_均分": {
        "page_w": 896, "page_h": 1280, "background": True,
        "panels": [
            {"x": 16, "y": 16, "w": 424, "h": 616,
             "text_box": {"x": 36, "y": 36, "w": 280, "h": 90, "kind": "speech"}},
            {"x": 456, "y": 16, "w": 424, "h": 616,
             "text_box": {"x": 476, "y": 36, "w": 280, "h": 90, "kind": "speech"}},
            {"x": 16, "y": 648, "w": 424, "h": 616,
             "text_box": {"x": 36, "y": 668, "w": 280, "h": 90, "kind": "speech"}},
            {"x": 456, "y": 648, "w": 424, "h": 616,
             "text_box": {"x": 476, "y": 668, "w": 280, "h": 90, "kind": "speech"}},
        ],
    },
    "5格_礼拜堂默认": {
        "page_w": DEFAULT_LAYOUT["page_w"],
        "page_h": DEFAULT_LAYOUT["page_h"],
        "background": True,
        "panels": [],  # filled below after DEFAULT_LAYOUT read
    },
}

# The layout editor's preset dropdown uses shorter names; accept those here so
# script-only runs / custom callers do not need to know the internal preset keys.
PRESET_ALIASES = {
    "开门五格": "5格_开门祈祷",
    "四格均分": "4格_均分",
    "五格_开门祈祷": "5格_开门祈祷",
    "四格_均分": "4格_均分",
    "五格_礼拜堂默认": "5格_礼拜堂默认",
}

def _init_chapel_default():
    panels = []
    for p in DEFAULT_LAYOUT["panels"]:
        texts = p.get("texts") or []
        if texts:
            t = texts[0]
            tb = {"x": t["x"], "y": t["y"], "w": t["w"], "h": t["h"], "kind": t.get("kind", "speech")}
        else:
            tb = {"x": p["x"] + 20, "y": p["y"] + 20, "w": 220, "h": 80, "kind": "speech"}
        panels.append({"x": p["x"], "y": p["y"], "w": p["w"], "h": p["h"], "text_box": tb})
    PRESET_GEOMS["5格_礼拜堂默认"]["panels"] = panels

_init_chapel_default()

KIND_ALIASES = {
    "旁白": "narration", "说明": "narration", "narration": "narration", "caption": "narration",
    "对话": "speech", "台词": "speech", "speech": "speech", "说": "speech",
    "想法": "thought", "心声": "thought", "thought": "thought",
    "喊": "shout", "怒吼": "shout", "shout": "shout",
    "音效": "sfx", "拟声": "sfx", "sfx": "sfx",
}

PANEL_HEAD = re.compile(
    r"^(?:第\s*)?(\d+)\s*(?:格|panel)?\s*[:：]\s*(.+)$",
    re.IGNORECASE,
)
INLINE_DIALOGUE = re.compile(
    r"^(?P<action>.*?)(?:\s*[，,]\s*|\s+)(?P<label>台词|对话|旁白|想法|音效)\s*[:：]\s*(?P<text>.+)$"
)
KV = re.compile(
    r"^(台词|对话|旁白|想法|音效|种类|类型|说话人|speaker|kind|样式|style)\s*[:：]\s*(.+)$",
    re.IGNORECASE,
)


def _norm_kind(s: str, default: str = "speech") -> str:
    s = (s or "").strip()
    if not s:
        return default
    low = s.lower()
    if s in KIND_ALIASES:
        return KIND_ALIASES[s]
    if low in KIND_ALIASES:
        return KIND_ALIASES[low]
    if low in KIND_DESC:
        return low
    return default


def parse_chinese_script(script: str) -> list[dict[str, Any]]:
    """Parse multiline Chinese storyboard into ordered panel dicts.

    Multiple independent bubbles per panel: repeated 台词/旁白/想法/音效 lines append.
    说话人 / 样式 apply to the *last* bubble. Legacy keys text/kind/speaker mirror bubble[0].
    A panel may have zero bubbles (silent).
    """
    lines = [ln.strip() for ln in (script or "").replace("\r\n", "\n").replace("\r", "\n").split("\n")]
    panels: list[dict[str, Any]] = []
    cur: dict[str, Any] | None = None

    def _push_bubble(text: str, kind: str, speaker: str = "", style: str = ""):
        assert cur is not None
        bub = {"text": (text or "").strip(), "kind": kind or "speech", "speaker": speaker or ""}
        if style:
            bub["style"] = style
        cur.setdefault("bubbles", []).append(bub)

    def flush():
        nonlocal cur
        if cur is not None:
            bubbles = cur.get("bubbles") or []
            if bubbles:
                cur["text"] = bubbles[0].get("text", "")
                cur["kind"] = bubbles[0].get("kind", "speech")
                cur["speaker"] = bubbles[0].get("speaker", "")
                if bubbles[0].get("style"):
                    cur["style"] = bubbles[0]["style"]
            if str(cur.get("action", "")).strip() or bubbles:
                panels.append(cur)
        cur = None

    for raw in lines:
        if not raw or raw.startswith("#") or raw.startswith("//"):
            continue
        if re.match(r"^(角色|人物|场景|地点|风格)\s*[:：]", raw):
            continue

        m = PANEL_HEAD.match(raw)
        if not m:
            m2 = re.match(r"^(\d+)\s*[\.．、\)]\s*(.+)$", raw)
            if m2:
                m = m2
        if m:
            flush()
            idx = int(m.group(1))
            rest = m.group(2).strip()
            action, text, kind = rest, "", "speech"
            if "｜" in rest or (rest.count("|") == 1 and "||" not in rest):
                parts = re.split(r"[｜|]", rest, maxsplit=1)
                action = parts[0].strip()
                text = parts[1].strip() if len(parts) > 1 else ""
            else:
                im = INLINE_DIALOGUE.match(rest)
                if im:
                    action = im.group("action").strip().rstrip("，,")
                    text = im.group("text").strip()
                    kind = _norm_kind(im.group("label"), "speech")
            cur = {"index": idx, "action": action, "text": "", "kind": "speech", "speaker": "", "bubbles": []}
            if text:
                _push_bubble(text, kind)
            continue

        km = KV.match(raw)
        if km and cur is not None:
            key, val = km.group(1), km.group(2).strip()
            key_l = key.lower()
            if key in ("台词", "对话", "旁白", "想法", "音效"):
                _push_bubble(val, _norm_kind(key, "speech"))
            elif key in ("种类", "类型") or key_l == "kind":
                kind = _norm_kind(val)
                if cur.get("bubbles"):
                    cur["bubbles"][-1]["kind"] = kind
                else:
                    cur["kind"] = kind
            elif key == "说话人" or key_l == "speaker":
                if cur.get("bubbles"):
                    cur["bubbles"][-1]["speaker"] = val
                else:
                    cur["speaker"] = val
            elif key == "样式" or key_l == "style":
                if cur.get("bubbles"):
                    cur["bubbles"][-1]["style"] = val
            continue

        if cur is not None and raw:
            cur["action"] = (cur.get("action", "") + " " + raw).strip()

    flush()
    panels.sort(key=lambda p: p.get("index", 0))
    return panels


def _geom_from_preset(name: str) -> dict[str, Any]:
    name = PRESET_ALIASES.get(name, name)
    if name not in PRESET_GEOMS:
        raise ValueError(f"未知版式预设: {name}. 可选: {', '.join(PRESET_GEOMS)}")
    return json.loads(json.dumps(PRESET_GEOMS[name]))


def _geom_from_layout_json(layout_json: str, width: int, height: int) -> dict[str, Any]:
    L, panels = parse_layout(layout_json, width, height)
    out_panels = []
    for p in panels:
        texts = []
        for t0 in (p.get("texts") or []):
            kind = t0.get("kind", "speech")
            texts.append({
                "x": t0["x"], "y": t0["y"], "w": t0["w"], "h": t0["h"],
                "kind": kind,
                "style": t0.get("style") or KIND_DEFAULT_STYLE.get(kind, "oval"),
                "text": t0.get("text", ""),
                "speaker": t0.get("speaker", ""),
                "caption": t0.get("caption", ""),
            })
        if texts:
            tb = {k: texts[0][k] for k in ("x", "y", "w", "h", "kind")}
        else:
            tb = {"x": p["x"] + 16, "y": p["y"] + 16, "w": min(240, p["w"] * 0.55), "h": 72, "kind": "speech"}
        out_panels.append({
            "x": p["x"], "y": p["y"], "w": p["w"], "h": p["h"],
            "caption": p.get("caption", ""),
            "characters": p.get("characters", ""),
            "text_box": tb,
            "texts": texts,
        })
    return {
        "page_w": float(L.get("page_w") or width),
        "page_h": float(L.get("page_h") or height),
        "background": bool(L.get("background", True)),
        "gutter": L.get("gutter", 16),
        "panels": out_panels,
    }


def _panels_zh_from_geom(geom: dict[str, Any]) -> list[dict[str, Any]]:
    out: list[dict[str, Any]] = []
    for i, gp in enumerate(geom.get("panels") or [], 1):
        texts = gp.get("texts") or []
        t0 = texts[0] if texts else {}
        out.append({
            "index": i,
            "action": str(gp.get("caption") or "").strip(),
            "text": str(t0.get("text") or "").strip(),
            "kind": t0.get("kind") or "speech",
            "style": t0.get("style") or KIND_DEFAULT_STYLE.get(t0.get("kind") or "speech", "oval"),
            "speaker": t0.get("speaker") or "",
            "all_texts": texts,
        })
    return out


def _default_bubble_geom(panel_geom: dict[str, Any], index: int) -> dict[str, float]:
    gap = 8
    w = min(220, max(80, float(panel_geom.get("w", 200)) - 16))
    h = 70.0
    x = float(panel_geom.get("x", 0)) + 8 + (index % 2) * 12
    y = float(panel_geom.get("y", 0)) + 8 + index * (h + gap)
    return {"x": x, "y": y, "w": w, "h": h}


def _fallback_text_geom(panel_geom: dict[str, Any], ti: int) -> tuple[float, float, float, float]:
    """Geometry for bubbles that carry no coordinates (e.g. script-only runs)."""
    gp = panel_geom or {}
    if ti == 0:
        tb = gp.get("text_box") or {}
        return (float(tb.get("x", gp.get("x", 0) + 16)), float(tb.get("y", gp.get("y", 0) + 16)),
                float(tb.get("w", min(240, (gp.get("w") or 240) * 0.55))), float(tb.get("h", 72)))
    g = _default_bubble_geom(gp, ti)
    return (g["x"], g["y"], g["w"], g["h"])


def _merge_script_bubbles(all_texts: list[dict[str, Any]], bubbles: list[dict[str, Any]], panel_geom: dict[str, Any] | None = None) -> list[dict[str, Any]]:
    """Non-destructive merge: update in order, append extras, never drop manual extras.

    Sync contract (documented for UI + README):
    - Match by reading order index (0..n-1), not by text content.
    - For overlapping indices: update text/kind/speaker; keep x,y,w,h and style if present.
    - Script has more bubbles → append with default stacked geometry.
    - Layout has more bubbles → KEEP them (manual extras are never deleted).
    - Empty script bubbles list leaves existing texts untouched (action-only sync).
    """
    out = [dict(t) for t in (all_texts or [])]
    if not bubbles:
        return out
    pg = panel_geom or {}
    for i, b in enumerate(bubbles):
        text = str(b.get("text") or "").strip()
        if not text:
            continue
        kind = _norm_kind(b.get("kind") or "speech")
        if i < len(out):
            t = dict(out[i])
            t["text"] = text
            t["kind"] = kind
            if b.get("speaker"):
                t["speaker"] = b["speaker"]
            if b.get("style"):
                t["style"] = b["style"]
            elif not t.get("style"):
                t["style"] = KIND_DEFAULT_STYLE.get(kind, "oval")
            out[i] = t
        else:
            g = _default_bubble_geom(pg, i) if pg else {"x": 0, "y": 0, "w": 200, "h": 72}
            out.append({
                "text": text,
                "kind": kind,
                "speaker": b.get("speaker") or "",
                "style": b.get("style") or KIND_DEFAULT_STYLE.get(kind, "oval"),
                "caption": "",
                "x": g["x"], "y": g["y"], "w": g["w"], "h": g["h"],
            })
    return out


def _overlay_script(panels_zh: list[dict[str, Any]], script_panels: list[dict[str, Any]], strict: bool,
                    geom: dict[str, Any] | None = None) -> list[dict[str, Any]]:
    if not script_panels:
        return panels_zh
    if panels_zh and len(script_panels) != len(panels_zh):
        raise ValueError(
            f"脚本格数({len(script_panels)})与布局格数({len(panels_zh)})不一致。"
            "请在编辑器里用 +/−格子对齐，或改脚本，或点「从脚本写入格子」前先确认。"
        )
    if not panels_zh:
        # Script-only: promote bubbles into all_texts
        out = []
        for i, sp in enumerate(script_panels):
            bubbles = sp.get("bubbles") or (
                [{"text": sp.get("text"), "kind": sp.get("kind") or "speech", "speaker": sp.get("speaker") or ""}]
                if sp.get("text") else []
            )
            all_texts = []
            for b in bubbles:
                if not str(b.get("text") or "").strip():
                    continue
                all_texts.append({
                    "text": b["text"], "kind": b.get("kind") or "speech",
                    "speaker": b.get("speaker") or "", "style": b.get("style") or "",
                    "caption": "", "x": None, "y": None, "w": 200, "h": 72,
                })
            row = dict(sp)
            row["index"] = i + 1
            row["all_texts"] = all_texts
            out.append(row)
        return out
    gpanels = (geom or {}).get("panels") or []
    merged = []
    for i, gp in enumerate(panels_zh):
        sp = script_panels[i]
        bubbles = sp.get("bubbles")
        if bubbles is None:
            bubbles = (
                [{"text": sp.get("text"), "kind": sp.get("kind") or "speech",
                  "speaker": sp.get("speaker") or "", "style": sp.get("style") or ""}]
                if sp.get("text") else []
            )
        panel_geom = gpanels[i] if i < len(gpanels) else {
            "x": 0, "y": 0, "w": 400, "h": 400,
        }
        # Prefer layout panel rect if available on gp via all_texts first item's parent — use gpanels
        all_texts = _merge_script_bubbles(list(gp.get("all_texts") or []), bubbles, panel_geom)
        first = all_texts[0] if all_texts else {}
        merged.append({
            "index": i + 1,
            "action": (sp.get("action") or gp.get("action") or "").strip(),
            "text": str(first.get("text") or "").strip(),
            "kind": first.get("kind") or "speech",
            "speaker": first.get("speaker") or "",
            "style": first.get("style") or "",
            "all_texts": all_texts,
            "bubbles": bubbles,
        })
    if strict:
        missing = [m["index"] for m in merged if not m.get("action")]
        if missing:
            raise ValueError(f"这些格子缺少动作描述：{missing}。请在检视器「动作」里填写，或写进脚本。")
    return merged


def _bb(x, y, w, h, W, H):
    x0 = max(0, min(W, int(round(x))))
    y0 = max(0, min(H, int(round(y))))
    x1 = max(0, min(W, int(round(x + w))))
    y1 = max(0, min(H, int(round(y + h))))
    return [y0 - H // 2, x0 - W // 2, y1 - H // 2, x1 - W // 2]


def build_moss_from_chinese(
    panels_zh: list[dict[str, Any]],
    geom: dict[str, Any],
    width: int,
    height: int,
    characters: str,
    scene: str,
    style_meta: str,
    page_story: str = "",
) -> tuple[str, list[dict[str, Any]]]:
    """Build MOSS JSON. Panel object immediately followed by its text item(s)."""
    W, H = width, height
    gpanels = geom.get("panels") or []
    if not panels_zh:
        raise ValueError("分镜为空：请在脚本或布局编辑器里至少写一格动作，例如 第1格：开门挥手，台词：老师早")
    if len(panels_zh) > len(gpanels):
        raise ValueError(
            f"故事有 {len(panels_zh)} 格，但当前版式只有 {len(gpanels)} 格。"
            "请换预设、在编辑器加格子，或减少脚本格数。"
        )

    chars = (characters or DEFAULT_CHARS).strip()
    scene = (scene or "").strip()
    scene_tail = f"，同一场景：{scene}" if scene else ""

    preview_panels: list[dict[str, Any]] = []
    items: list[dict[str, Any]] = []
    n = len(panels_zh)
    # 与 nodes.build_prompt 同口径收集单格重画要保住的尾巴三角形；
    # 整页没有任何可见尾巴时不写 _moss_tails，旧布局输出逐字节不变。
    tails_by_panel: dict[str, list] = {}

    if geom.get("background", True):
        items.append({
            "label": "object",
            "caption": f"White manga page, {n} rectangular panels with thin black borders and white gutters",
            "bbox": _bb(0, 0, W, H, W, H),
        })

    actions_join = "；".join(
        f"第{i}格{p.get('action', '').strip()}" for i, p in enumerate(panels_zh, 1) if p.get("action")
    )
    story = (page_story or "").strip() or actions_join
    style_low = (style_meta or "").lower()
    mono = any(k in style_low for k in ("black and white", "black-and-white", "monochrome", "greyscale", "grayscale", "screentone"))
    lead = ("Black-and-white manga page, screentone and clean line art, thin black panel borders and white gutters. "
            if mono else
            "Full-color anime manga page, clean line art, soft cel shading, bright pastel colors, thin black panel borders and white gutters. ")
    cap = f"{lead}Story: {story}."
    if scene:
        cap += f" All panels take place in the same {scene}, consistent background."
    if chars:
        cap += f" Characters: {clean_fragment(chars)}."

    for i, pz in enumerate(panels_zh):
        gp = gpanels[i]
        panel_tails: list = []
        action = (pz.get("action") or "").strip() or f"panel {i+1} scene"
        panel_chars = clean_fragment(gp.get("characters")) or clean_fragment(chars)
        panel_cap = f"{action}. {panel_chars}{scene_tail}".strip()
        items.append({"label": "object", "caption": panel_cap, "bbox": _bb(gp["x"], gp["y"], gp["w"], gp["h"], W, H)})

        texts_for_preview = []
        all_texts = pz.get("all_texts")
        if all_texts is None:
            # No overlay result: promote script bubbles. Coordinates stay None so
            # build_moss_from_chinese places bubble 0 at text_box and stacks the rest.
            bubbles = pz.get("bubbles")
            if bubbles is None:
                bubbles = ([{"text": pz.get("text"), "kind": pz.get("kind") or "speech",
                             "speaker": pz.get("speaker") or "", "style": pz.get("style") or ""}]
                           if pz.get("text") else [])
            all_texts = []
            for b in bubbles:
                if not str(b.get("text") or "").strip():
                    continue
                all_texts.append({
                    "text": b["text"], "kind": b.get("kind") or "speech",
                    "speaker": b.get("speaker") or "", "style": b.get("style") or "",
                    "caption": "", "x": None, "y": None, "w": None, "h": None,
                })
        # Script-only bubbles carry no coordinates; place the first at text_box and
        # stack the rest inside the panel (never leave later bubbles at page 0,0).
        for ti, t in enumerate(all_texts):
            text = str(t.get("text") or "").strip()
            if not text:
                continue
            kind = _norm_kind(t.get("kind") or "speech")
            tx, ty, tw, th = t.get("x"), t.get("y"), t.get("w"), t.get("h")
            if tx is None or ty is None:
                tx, ty, tw, th = _fallback_text_geom(gp, ti)
            tw, th = float(tw), float(th)
            if kind == "narration":
                tw = max(tw, min(360, 18 * max(len(text), 4)))
            spk = (t.get("speaker") or "").strip() or "the character"
            st = resolve_style({"kind": kind, "style": t.get("style") if isinstance(t, dict) else None})
            # 单格重画要保住已经画出来的尾巴：按 nodes.build_prompt 的同一口径把三角形
            # 交给 structured_tools（abs_centralized 空间）。没有 tail 字段的气泡记 None。
            tail_src = dict(t) if isinstance(t, dict) else {}
            tail_src.update({"kind": kind, "style": t.get("style") if isinstance(t, dict) else None,
                             "x": tx, "y": ty, "w": tw, "h": th})
            entry = None
            if tail_visible(tail_src):
                g = tail_geometry(tail_src, st)
                if g and not g["degenerate"]:
                    entry = {
                        "tip": [g["tip"][0] - W / 2, g["tip"][1] - H / 2],
                        "root": [[g["a"][0] - W / 2, g["a"][1] - H / 2],
                                 [g["b"][0] - W / 2, g["b"][1] - H / 2]],
                        "side": g["side"],
                    }
            panel_tails.append(entry)
            tc = text_item_caption(kind, st, spk)
            items.append({
                "label": "text",
                "caption": tc,
                "text": text,
                "bbox": _bb(tx, ty, tw, th, W, H),
            })
            texts_for_preview.append({
                "text": text, "kind": kind, "speaker": spk,
                "x": tx, "y": ty, "w": tw, "h": th,
            })

        if any(panel_tails):
            tails_by_panel[str(i + 1)] = panel_tails
        preview_panels.append({
            "x": gp["x"], "y": gp["y"], "w": gp["w"], "h": gp["h"],
            "caption": action, "characters": panel_chars, "texts": texts_for_preview,
        })

    metas = [m.strip() for m in (style_meta or DEFAULT_META).split(",") if m.strip()]
    layout = {
        "summary": {"meta": metas, "canvas": "multi_panel", "caption": cap},
        "items": items,
        "bbox_coord_space": "abs_centralized",
        "bbox_format": "yxyx",
    }
    if tails_by_panel:
        # 只有真正画了尾巴的气泡才进 _moss_tails；structured_tools 会把它 pop 掉。
        layout["_moss_tails"] = tails_by_panel
    return json.dumps(layout, ensure_ascii=False), preview_panels


SAMPLE_SCRIPT = """第1格：玛丽双手推开礼拜堂大门，闭眼微笑，门外洒进暖光
旁白：崔尼蒂综合学园·礼拜堂
第2格：玛丽站在门口开心地挥手向老师问好，老师只露出深色剪影
台词：老师，欢迎您来！
第3格：玛丽礼貌鞠躬，双手交叠在身前，温和闭眼微笑
台词：今天也请多指教～
第4格：玛丽跪在祭坛前祈祷，双手合十，彩窗阳光洒落
想法：愿老师今天也平安顺遂。
第5格：玛丽平静祈祷的脸部特写，闭眼微笑，双手合十在下巴下方
台词：阿门
"""


def _default_layout_json() -> str:
    g = _geom_from_preset("5格_开门祈祷")
    L = {
        "version": 1, "schema_version": 1, "page_w": 896, "page_h": 1280, "gutter": 16, "snap": True, "grid": 8, "background": True,
        "panels": [],
    }
    for gp in g["panels"]:
        tb = gp["text_box"]
        L["panels"].append({
            "x": gp["x"], "y": gp["y"], "w": gp["w"], "h": gp["h"],
            "caption": "", "characters": "",
            "texts": [{"text": "", "kind": tb.get("kind", "speech"), "speaker": "", "caption": "",
                       "x": tb["x"], "y": tb["y"], "w": tb["w"], "h": tb["h"]}],
        })
    # fill sample story into default so inspector is not empty
    sp = parse_chinese_script(SAMPLE_SCRIPT)
    for i, pz in enumerate(sp):
        if i >= len(L["panels"]):
            break
        L["panels"][i]["caption"] = pz.get("action") or ""
        if pz.get("text"):
            L["panels"][i]["texts"][0]["text"] = pz["text"]
            L["panels"][i]["texts"][0]["kind"] = pz.get("kind") or L["panels"][i]["texts"][0]["kind"]
    return json.dumps(L, ensure_ascii=False)


class MOSSMangaChineseScript:
    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "characters": ("STRING", {"default": DEFAULT_CHARS, "multiline": False}),
                "scene": ("STRING", {
                    "default": "崔尼蒂综合学园礼拜堂，午后暖光，彩窗与木长椅",
                    "multiline": False,
                }),
                "script": ("STRING", {"default": SAMPLE_SCRIPT, "multiline": True}),
                "layout_preset": (list(PRESET_GEOMS.keys()) + ["自定义"],),
            },
            "optional": {
                "width": ("INT", {"default": W_DEFAULT, "min": 256, "max": 4096, "step": 16}),
                "height": ("INT", {"default": H_DEFAULT, "min": 256, "max": 4096, "step": 16}),
                "style_meta": ("STRING", {"default": DEFAULT_META, "multiline": False}),
                "page_story": ("STRING", {
                    "default": "玛丽推开礼拜堂门，向老师问好鞠躬，然后在祭坛前祈祷",
                    "multiline": True,
                }),
                "layout_json": ("STRING", {
                    "default": "",
                    "multiline": True,
                    "tooltip": "由内嵌布局编辑器维护：格子位置/宽高/间距与每格动作台词。可留空，打开节点后自动生成。",
                }),
                "strict_validate": ("BOOLEAN", {"default": True}),
            },
        }

    RETURN_TYPES = ("STRING", "INT", "INT", "IMAGE", "STRING")
    RETURN_NAMES = ("layout_prompt", "width", "height", "preview", "debug_panels")
    FUNCTION = "run"
    CATEGORY = "MOSS-Image/manga"

    def run(self, characters, scene, script, layout_preset,
            width=W_DEFAULT, height=H_DEFAULT, style_meta=DEFAULT_META,
            page_story="", layout_json="", strict_validate=True):
        width, height = int(width) // 16 * 16, int(height) // 16 * 16
        script_panels = parse_chinese_script(script)
        layout_raw = (layout_json or "").strip()

        if layout_preset == "自定义" and not layout_raw:
            raise ValueError("版式选「自定义」时需要 layout_json（用节点里的布局编辑器拖格子，或从自由布局工作流粘贴）")

        if layout_raw:
            geom = _geom_from_layout_json(layout_raw, width, height)
            panels_zh = _panels_zh_from_geom(geom)
            panels_zh = _overlay_script(panels_zh, script_panels, bool(strict_validate), geom=geom)
            if strict_validate:
                missing = [pz.get("index", i + 1) for i, pz in enumerate(panels_zh) if not str(pz.get("action") or "").strip()]
                if missing:
                    raise ValueError(f"这些格子缺少动作描述：{missing}。请在检视器「动作」里填写，或写进脚本。")
            # keep geom texts in sync when script created placeholder entries
            for i, pz in enumerate(panels_zh):
                if i < len(geom["panels"]) and pz.get("all_texts"):
                    t0 = pz["all_texts"][0]
                    if not (t0.get("x") or t0.get("y") or geom["panels"][i].get("texts")):
                        tb = geom["panels"][i].get("text_box") or {}
                        t0["x"] = tb.get("x", geom["panels"][i]["x"] + 16)
                        t0["y"] = tb.get("y", geom["panels"][i]["y"] + 16)
                        t0["w"] = tb.get("w", 200)
                        t0["h"] = tb.get("h", 72)
        else:
            geom = _geom_from_preset(layout_preset)
            pw, ph = float(geom.get("page_w") or width), float(geom.get("page_h") or height)
            sx, sy = width / pw, height / ph
            for p in geom["panels"]:
                p["x"] *= sx; p["y"] *= sy; p["w"] *= sx; p["h"] *= sy
                tb = p.get("text_box")
                if tb:
                    tb["x"] *= sx; tb["y"] *= sy; tb["w"] *= sx; tb["h"] *= sy
            geom["page_w"], geom["page_h"] = width, height
            panels_zh = script_panels
            if strict_validate:
                if not panels_zh:
                    raise ValueError("分镜脚本为空，且没有 layout_json。请写脚本或打开布局编辑器。")
                missing = [p.get("index", i + 1) for i, p in enumerate(panels_zh) if not str(p.get("action") or "").strip()]
                if missing:
                    raise ValueError(f"这些格子缺少动作描述：{missing}")
            if len(panels_zh) > len(geom["panels"]):
                raise ValueError(
                    f"脚本有 {len(panels_zh)} 格，版式预设只有 {len(geom['panels'])} 格。"
                )

        prompt, preview_panels = build_moss_from_chinese(
            panels_zh, geom, width, height, characters, scene, style_meta, page_story
        )
        debug = json.dumps({
            "panels": panels_zh,
            "gutter": geom.get("gutter"),
            "page": [width, height],
            "panel_boxes": [[p["x"], p["y"], p["w"], p["h"]] for p in geom["panels"][:len(panels_zh)]],
        }, ensure_ascii=False, indent=2)
        return (prompt, width, height, draw_preview(preview_panels, width, height), debug)


NODE_CLASS_MAPPINGS = {"MOSSMangaChineseScript": MOSSMangaChineseScript}
NODE_DISPLAY_NAME_MAPPINGS = {"MOSSMangaChineseScript": "MOSS 中文分镜+布局（Legacy）"}
