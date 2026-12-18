import json, os, re
import numpy as np
from . import panel_geometry as geom
import torch
from PIL import Image, ImageDraw, ImageFont
from .default_layout import DEFAULT_LAYOUT, DEFAULT_CAPTION, DEFAULT_META, DEFAULT_CHARS

KIND_DESC = {
    "speech": "dialogue spoken by a character",
    "thought": "inner thought / monologue",
    "shout": "shouted / emphatic speech",
    "narration": "location caption or narration",
    "sfx": "manga sound-effect lettering",
}
STYLE_DESC = {
    "rect": "a rectangular white caption box with a thin black border, small black Chinese text",
    "oval": "a white rounded oval speech bubble with a thin black outline and a small tail, small black Chinese text",
    "cloud": "a white cloud-shaped thought bubble, small black Chinese text",
    "jagged": "a spiky burst-shaped shout bubble, bold black Chinese text",
    "plain": "borderless floating Chinese lettering without a bubble frame",
}
KIND_DEFAULT_STYLE = {
    "narration": "rect", "speech": "oval", "thought": "cloud", "shout": "jagged", "sfx": "plain",
}

def resolve_style(t):
    s = (t.get("style") or "").strip() if isinstance(t, dict) else ""
    if s in STYLE_DESC:
        return s
    return KIND_DEFAULT_STYLE.get((t.get("kind") if isinstance(t, dict) else None) or "speech", "oval")

def text_item_caption(kind, style, speaker=""):
    kind = kind or "speech"
    style = style if style in STYLE_DESC else KIND_DEFAULT_STYLE.get(kind, "oval")
    purpose = KIND_DESC.get(kind, KIND_DESC["speech"])
    appearance = STYLE_DESC[style]
    spk = (speaker or "").strip()
    if kind == "sfx":
        return f"Sound effect ({purpose}): {appearance}"
    if kind == "narration":
        return f"Narration / location caption ({purpose}): {appearance}"
    who = spk or "the character"
    return f"{kind} text where {who} expresses this line ({purpose}). Appearance: {appearance}"

def _font(size):
    for f in ["C:/Windows/Fonts/msyh.ttc", "C:/Windows/Fonts/simhei.ttf", "/usr/share/fonts/truetype/noto/NotoSansCJK-Regular.ttc"]:
        if os.path.exists(f):
            try: return ImageFont.truetype(f, size)
            except Exception: pass
    return ImageFont.load_default()

def _where(t, p):
    cx = (t["x"] + t["w"] / 2 - p["x"]) / max(p["w"], 1); cy = (t["y"] + t["h"] / 2 - p["y"]) / max(p["h"], 1)
    v = "top" if cy < 0.34 else ("bottom" if cy > 0.66 else "middle")
    h = "left" if cx < 0.34 else ("right" if cx > 0.66 else "center")
    return "center" if (v, h) == ("middle", "center") else f"{v}-{h}"

def _pos_desc(p, W, H):
    cx = (p["x"] + p["w"] / 2) / W; cy = (p["y"] + p["h"] / 2) / H
    fw, fh = p["w"] / W, p["h"] / H
    v = "top" if cy < 0.34 else ("bottom" if cy > 0.66 else "middle")
    h = "left" if cx < 0.4 else ("right" if cx > 0.6 else "center")
    if fw > 0.85 and fh > 0.85: return "full-page splash panel"
    shape = "wide" if p["w"] / max(p["h"], 1) > 1.6 else ("tall" if p["h"] / max(p["w"], 1) > 1.6 else "")
    span = []
    if fw > 0.85: where = f"{v}, spanning the full width"
    elif fh > 0.75: where = f"{h} side, spanning the full height"
    else: where = f"{v} {h}" if h != "center" else v
    return f"{shape + ' ' if shape else ''}panel at the {where} of the page".strip()

def parse_layout(s, width, height):
    try:
        L = json.loads(s) if isinstance(s, str) and s.strip() else dict(DEFAULT_LAYOUT)
    except Exception as e:
        raise ValueError(f"MOSS Manga Layout: layout_json is not valid JSON: {e}")
    if isinstance(L, dict):
        # Missing schema_version = legacy v1. This field stays in the layout JSON
        # input only; the compiled MOSS planner prompt never includes it.
        L.setdefault("schema_version", 1)
    pw, ph = float(L.get("page_w") or L.get("width") or width), float(L.get("page_h") or L.get("height") or height)
    sx, sy = width / pw, height / ph
    panels = []
    for p in L.get("panels", []):
        q = dict(p); q["x"] = p.get("x", 0) * sx; q["y"] = p.get("y", 0) * sy; q["w"] = p.get("w", 100) * sx; q["h"] = p.get("h", 100) * sy
        if "points" in p:
            q.update(geom.scaled(p, sx, sy))
        q["texts"] = []
        for t in p.get("texts", []) or []:
            u = dict(t); u["x"] = t.get("x", 0) * sx; u["y"] = t.get("y", 0) * sy; u["w"] = t.get("w", 50) * sx; u["h"] = t.get("h", 30) * sy
            q["texts"].append(u)
        if L.get('inset_options'):
            q['_opts']=geom.options(L['inset_options'])
        panels.append(q)
    return L, panels

def build_prompt(panels, width, height, meta, page_caption, characters, background=True):
    W, H = width, height
    def bb(x, y, w, h):
        x0 = max(0, min(W, int(round(x)))); y0 = max(0, min(H, int(round(y))))
        x1 = max(0, min(W, int(round(x + w)))); y1 = max(0, min(H, int(round(y + h))))
        return [y0 - H // 2, x0 - W // 2, y1 - H // 2, x1 - W // 2]
    n = len(panels)
    cap = page_caption.strip()
    if characters.strip():
        cap += (" " if cap else "") + f"Characters: {characters.strip()}."
    cap += f" The page has {n} panels."
    items = []
    if background:
        items.append({"label": "object", "caption": f"White manga page with {n} rectangular panels with thin black borders separated by white gutters: " + "; ".join(f"panel {k} is the {_pos_desc(q, W, H)}" for k, q in enumerate(panels, 1)), "bbox": bb(0, 0, W, H)})
    insets = {str(i+1): {"points": p["points"], "z": p.get("z",1)}
              for i,p in enumerate(panels) if "points" in p}
    if insets and background:
        items[0]["caption"] = "White manga page with rectangular background panels and independent diagonal inset close-up panels with clean white halo borders."
    for i, p in enumerate(panels, 1):
        c = f"Panel {i} ({_pos_desc(p, W, H)}): {_caption_with_shot(p)}"
        if "points" in p:
            c += ". Separate diagonal inset close-up panel, slanted quadrilateral with a clean white halo border above the background."
        if (p.get("characters") or "").strip():
            c += f". Characters in panel {i}: {p['characters'].strip()}"
        items.append({"label": "object", "caption": c, "bbox": bb(p["x"], p["y"], p["w"], p["h"])})
        for t in p.get("texts", []):
            if not str(t.get("text", "")).strip():
                continue
            kind = t.get("kind", "speech"); spk = (t.get("speaker") or "").strip()
            where = _where(t, p)
            if (t.get("caption") or "").strip():
                tc = f"Panel {i} text: " + t["caption"].strip() + f" (inside panel {i}, {where})"
            else:
                st = resolve_style(t)
                tc = text_item_caption(kind, st, spk) + f", placed in the {where} of panel {i}"
            items.append({"label": "text", "caption": tc, "text": str(t["text"]), "bbox": bb(t["x"], t["y"], t["w"], t["h"])})
    # 整页没有任何台词框时，明确禁止模型自行排字：提示词里出现中文（例如写在
    # caption 里的动作描述）会被 MOSS 当成要渲染的台词。
    if not any(it.get("label") == "text" for it in items):
        cap += " No lettering, no speech bubbles, no text anywhere."
    metas = [m.strip() for m in meta.split(",") if m.strip()]
    summary = {"meta": metas, "canvas": "multi_panel", "caption": cap}
    if not background:
        # 整页背景 object 被关掉时没有 bbox 可推原页尺寸；把画布尺寸放进 summary，
        # 供 MOSSStructuredPrompt 计算单格 region_json 用（见 structured_tools.compile_state）。
        summary["page_w"] = W
        summary["page_h"] = H
    layout = {"summary": summary, "items": items,
              "bbox_coord_space": "abs_centralized", "bbox_format": "yxyx"}
    slots=[p.get('panel_id',i) for i,p in enumerate(panels,1)]
    if any(type(k)!=int or k<1 for k in slots) or len(set(slots))!=len(slots):
        raise ValueError('分格 ID 必须是唯一正整数')
    if slots!=list(range(1,n+1)):
        layout['_moss_slots']=slots
    if panels and panels[0].get('_opts'):
        layout['_moss_options']=panels[0]['_opts']
    if insets:
        layout["_moss_insets"] = insets
    return json.dumps(layout, ensure_ascii=False)


SHOT_PREFIX_RE = re.compile(
    r"^(?:extreme close-up|close-up|wide shot|medium shot|over-the-shoulder shot|from behind|low angle|high angle|dutch angle)\b[\s:,\-—–]*",
    re.IGNORECASE,
)


def _caption_with_shot(panel):
    """Prepend the optional panel.shot phrase, replacing an existing leading shot phrase.

    The shot dropdown in the layout editor sets panel.shot (a plain text hint, not a
    camera node). Existing captions that already start with a shot phrase are
    normalised instead of duplicated, so old free-text captions keep working.
    """
    caption = str(panel.get("caption") or "").strip()
    shot = str(panel.get("shot") or "").strip()
    if not shot:
        return caption
    rest, replaced = SHOT_PREFIX_RE.subn("", caption)
    rest = rest.strip()
    if replaced:
        # Only strip "of"/"from" that belonged to the replaced shot phrase.
        # e.g. "close-up of her face" -> "her face"; "from the doorway, ..." stays.
        rest = re.sub(r"^(?:of|from)\s+", "", rest, flags=re.IGNORECASE).strip()
    return f"{shot}, {rest}" if rest else shot

def draw_preview(panels, W, H):
    im = Image.new("RGB", (W, H), "white"); d = ImageDraw.Draw(im)
    big, small = _font(max(24, W // 18)), _font(max(14, W // 50))
    for i, p in enumerate(panels, 1):
        if "points" in p:
            continue
        d.rectangle([p["x"], p["y"], p["x"] + p["w"], p["y"] + p["h"]], outline=(0, 0, 0), width=4, fill=(235, 242, 255))
        d.text((p["x"] + 10, p["y"] + 6), str(i), fill=(30, 60, 200), font=big)
        d.text((p["x"] + 10, p["y"] + p["h"] - 30), (p.get("caption") or "")[:60], fill=(90, 90, 90), font=small)
    for i, p in enumerate(panels, 1):
        if "points" in p:
            continue
        for j, t in enumerate(p.get("texts", []), 1):
            d.rectangle([t["x"], t["y"], t["x"] + t["w"], t["y"] + t["h"]], outline=(220, 40, 40), width=3, fill=(255, 235, 235))
            d.multiline_text((t["x"] + 6, t["y"] + 4), f"{i}.{j} " + str(t.get("text", "")), fill=(160, 0, 0), font=small)
    for index,p in geom.layers(panels):
        if "points" in p:
            geom.paint_inset(d,p,(235,242,255),"black")
            center = np.mean(p["points"],axis=0)
            d.text(tuple(center),str(index+1),font=small,fill=(30,60,200),anchor="mm")
            for j,t in enumerate(p.get("texts",[]),1):
                d.rectangle((t['x'],t['y'],t['x']+t['w'],t['y']+t['h']),outline='red',width=3)
                d.text((t['x'],t['y']),f"{index+1}.{j} {t.get('text','')}",font=small,fill='red')
    return torch.from_numpy(np.asarray(im).astype(np.float32) / 255.0)[None]

class MOSSMangaLayoutEditor:
    @classmethod
    def INPUT_TYPES(cls):
        return {"required": {
            "width": ("INT", {"default": 896, "min": 256, "max": 4096, "step": 16}),
            "height": ("INT", {"default": 1280, "min": 256, "max": 4096, "step": 16}),
            "characters": ("STRING", {"default": DEFAULT_CHARS, "multiline": False}),
            "style_meta": ("STRING", {"default": DEFAULT_META, "multiline": False}),
            # Single line on purpose: same shape as characters / style_meta so the node
            # does not grow a big unlabeled prose box. The editor panel shows it as a
            # labeled input next to the other two.
            "page_caption": ("STRING", {"default": DEFAULT_CAPTION, "multiline": False}),
            "layout_json": ("STRING", {"default": json.dumps(DEFAULT_LAYOUT, ensure_ascii=False), "multiline": True}),
        }}
    RETURN_TYPES = ("STRING", "INT", "INT", "IMAGE", "IMAGE")
    RETURN_NAMES = ("layout_prompt", "width", "height", "preview", "PANEL_GUIDE")
    FUNCTION = "run"
    CATEGORY = "MOSS-Image/manga"

    def run(self, width, height, characters, style_meta, page_caption, layout_json):
        width, height = int(width) // 16 * 16, int(height) // 16 * 16
        L, panels = parse_layout(layout_json, width, height)
        s = build_prompt(panels, width, height, style_meta, page_caption, characters, L.get("background", True))
        return (s, width, height, draw_preview(panels, width, height), geom.guide(panels, width, height))


class MOSSPanelRegionMap:
    CATEGORY = "MOSS-Image/manga"
    RETURN_TYPES = ("IMAGE",)
    RETURN_NAMES = ("REGION_MAP",)
    FUNCTION = "run"

    @classmethod
    def INPUT_TYPES(cls):
        return {"required": {"layout_prompt": ("STRING", {"forceInput": True}),
                             "width": ("INT", {"forceInput": True}), "height": ("INT", {"forceInput": True})}}

    def run(self, layout_prompt, width, height):
        from .structured_tools import panel_groups
        layout = json.loads(layout_prompt)
        panels = []
        for i,g in enumerate(panel_groups(layout),1):
            y,x,b,r = g['item']['bbox']
            p = dict(x=x+width//2,y=y+height//2,w=r-x,h=b-y)
            p.update(layout.get('_moss_insets',{}).get(str(i),{}))
            p["_opts"]=layout.get("_moss_options")
            panels.append(p)
        return (geom.guide(panels,width,height,regions=True),)


NODE_CLASS_MAPPINGS = {"MOSSMangaLayoutEditor": MOSSMangaLayoutEditor, "MOSSPanelRegionMap": MOSSPanelRegionMap}
NODE_DISPLAY_NAME_MAPPINGS = {"MOSSMangaLayoutEditor": "MOSS Manga Layout Editor", "MOSSPanelRegionMap": "MOSS 分格色区图 / Region Map"}

# Chinese easy-input node (keeps Layout Editor intact)
from .chinese_script import NODE_CLASS_MAPPINGS as _ZH_MAP, NODE_DISPLAY_NAME_MAPPINGS as _ZH_NAMES
NODE_CLASS_MAPPINGS.update(_ZH_MAP)
NODE_DISPLAY_NAME_MAPPINGS.update(_ZH_NAMES)
