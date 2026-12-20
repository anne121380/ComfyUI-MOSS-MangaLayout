"""MOSS local structured prompt and reversible panel candidate tools. t270-20261213a."""
import copy
import json
import math
import numpy as np
import torch
import torch.nn.functional as F
# 片段清洗只有一处实现（nodes.clean_fragment）；这里沿用旧名，
# 内部调用点与 tests/test_smoke.py 的 structured_tools._clean_fragment 都不用改。
from .nodes import clean_fragment as _clean_fragment

DEFAULT_STATE = {
    "version": 1,
    "schema_version": 1,
    "scene": "quiet sunlit residential street with trees, afternoon",
    "style": "clean anime manga, natural adult anatomy, thin panel borders",
    "characters": [{
        "id": "actor1",
        "identity": "original 28-year-old adult woman, short wavy dark brown hair, brown eyes, mature adult facial features",
        "outfit": "opaque white long-sleeve blouse, navy full-length trousers, brown ankle boots",
        "action": "",
        "expression": "calm",
        "gaze": "looking forward",
    }],
    "panels": {},
}
FIELDS = ("outfit", "action", "expression", "gaze")
# Clothing is a continuous page state: each panel starts from the previous
# panel's resolved outfit. Action / expression / gaze stay episodic (panel
# override or the character default — they do not carry over from the last panel).
INHERIT_ACROSS_PANELS = ("outfit",)
EPISODIC_FIELDS = ("action", "expression", "gaze")


def decode(s, what):
    try:
        return json.loads(s)
    except Exception as e:
        raise ValueError(f"{what} JSON 无效: {e}") from e


def panel_groups(layout):
    groups = []
    items = layout.get("items", [])
    for i, item in enumerate(items):
        if item.get("label") == "object":
            box = item.get("bbox", [])
            # Existing MOSS page background is full-canvas bbox, not a panel.
            background = i == 0 and ("white manga page" in item.get("caption", "").lower())
            if not background:
                groups.append({"item": item, "texts": []})
        elif item.get("label") == "text" and groups:
            groups[-1]["texts"].append(item)
    return groups


def _infer_text_style(caption):
    """Recover the bubble style from a compiled text item caption."""
    c = str(caption or "").lower()
    if "rectangular white caption box" in c:
        return "rect"
    if "rounded oval speech bubble" in c:
        return "oval"
    if "cloud-shaped thought bubble" in c:
        return "cloud"
    if "spiky burst-shaped shout bubble" in c:
        return "jagged"
    if "borderless floating" in c:
        return "plain"
    return "rect"


def _norm_text(v):
    return " ".join(str(v or "").split())


def _panel_count(state, group_count=None):
    if group_count:
        return int(group_count)
    nums = [int(k) for k in (state.get("panels") or {}) if str(k).isdigit()]
    return max(nums) if nums else 0


def resolved_fields_by_panel(state, group_count=None):
    """Resolve per-panel actor fields.

    Outfit walks panels 1..N and sticks until an explicit override (including
    an empty-string override). Other FIELDS use the current panel override if
    present, otherwise the character default — never the previous panel.
    """
    chars = state.get("characters", []) or []
    pg = state.get("panels", {}) or {}
    if not isinstance(pg, dict):
        raise ValueError("panels 必须是对象")
    n_panels = _panel_count(state, group_count)
    running_outfit = {str(c.get("id", "")): c.get("outfit", "") for c in chars}
    running_src = {aid: 0 for aid in running_outfit}
    result = {}
    for n in range(1, n_panels + 1):
        override = pg.get(str(n), {}) or {}
        actors_ov = override.get("actors", {}) or {}
        result[str(n)] = {}
        for actor in chars:
            aid = str(actor.get("id", ""))
            ov = actors_ov.get(aid, {}) or {}
            rec = {"enabled": ov.get("enabled", True) is not False}
            prev = running_outfit.get(aid, actor.get("outfit", ""))
            src_panel = running_src.get(aid, 0)
            if "outfit" in ov:
                new = ov["outfit"]
                rec["outfit"] = new
                rec["outfit_changed"] = _norm_text(new) != _norm_text(prev)
                rec["prev_outfit"] = prev
                rec["outfit_source"] = "override"
                rec["outfit_source_panel"] = n
                running_outfit[aid] = new
                running_src[aid] = n
            else:
                rec["outfit"] = prev
                rec["outfit_changed"] = False
                rec["prev_outfit"] = prev
                rec["outfit_source"] = "character" if src_panel == 0 else "previous"
                rec["outfit_source_panel"] = src_panel
            for field in EPISODIC_FIELDS:
                rec[field] = ov[field] if field in ov else actor.get(field, "")
            result[str(n)][aid] = rec
    return result


def format_outfit_caption(rec, panel_no):
    """Prompt fragment: full outfit on first mention, incremental later."""
    cur = _clean_fragment(rec.get("outfit", ""))
    if not _norm_text(cur) and not rec.get("outfit_changed"):
        return None
    if int(panel_no) == 1 or rec.get("outfit_source") == "character":
        return f"outfit={cur}"
    if not rec.get("outfit_changed"):
        src = rec.get("outfit_source_panel") or max(1, int(panel_no) - 1)
        return f"outfit unchanged from panel {src}, still wearing {cur}"
    prev = _clean_fragment(rec.get("prev_outfit", ""))
    return f"outfit change from previous panel ({prev} -> {cur})"


def inherited_outfit(state, panel_no, actor_id):
    recs = resolved_fields_by_panel(state, int(panel_no))
    rec = recs.get(str(int(panel_no)), {}).get(str(actor_id), {})
    return rec.get("outfit", "")


def compile_state(layout, state, selected):
    result = copy.deepcopy(layout)
    groups = panel_groups(result)
    if not groups:
        raise ValueError("未发现分镜 object 项")
    chars = state.get("characters", [])
    ids = [str(c.get("id", "")) for c in chars]
    if len(ids) != len(set(ids)) or "" in ids:
        raise ValueError("角色 ID 必须非空且唯一")
    pg = state.get("panels", {})
    if not isinstance(pg, dict):
        raise ValueError("panels 必须是对象")
    slots=result.pop('_moss_slots',None) or list(range(1,len(groups)+1))
    ordered=sorted(slots)
    if len(set(slots))!=len(groups) or len(slots)!=len(groups):
        raise ValueError('分格 ID 与布局不匹配')
    timeline=dict(state,panels={str(i):pg.get(str(k),{}) for i,k in enumerate(ordered,1)})
    resolved = resolved_fields_by_panel(timeline, len(groups))
    # 整页共享的场景与画风只写一次。实测可省约 19% 提示词长度，后几格的背景与画风不漂移。
    hoist = state.get("hoist_scene_style", True) is not False
    solo_guard = state.get("solo_guard", True) is not False
    if hoist:
        head = str(result.get("summary", {}).get("caption", "")).strip()
        bits = [head] if head else []
        if state.get("scene"):
            bits.append("scene: " + _clean_fragment(state["scene"]))
        if state.get("style"):
            bits.append("style: " + _clean_fragment(state["style"]))
        result.setdefault("summary", {})["caption"] = ". ".join(bits)
    for n, g in enumerate(groups, 1):
        slot=slots[n-1]
        override = pg.get(str(slot), {}) or {}
        parts = []
        recs = resolved.get(str(ordered.index(slot)+1), {})
        enabled = []
        for actor in chars:
            aid = str(actor["id"])
            rec = recs.get(aid, {})
            if rec.get("enabled", True) is False:
                continue
            enabled.append(aid)
            identity = _clean_fragment(actor.get("identity", ""))
            desc = [f"Character {aid}: identity={identity}"]
            outfit_bit = format_outfit_caption(rec, n)
            if slots != ordered:
                _ov = _clean_fragment(rec.get("outfit", ""))
                outfit_bit = "outfit=" + _ov if _ov else None
            if outfit_bit:
                desc.append(outfit_bit)
            for field in EPISODIC_FIELDS:
                value = _clean_fragment(rec.get(field, ""))
                if value:
                    desc.append(f"{field}={value}")
            parts.append("; ".join(desc))
        # 整页有多人、本格只出场一个时显式写 solo，否则模型可能把上一格的人补回来。
        if solo_guard and len(chars) > 1 and len(enabled) == 1:
            parts.append("solo, only one person in this panel")
        # Preserve existing hand-written caption and text item order/geometry.
        extra = []
        if hoist:
            for key in ("scene", "style"):
                # 先归一再比较：只有尾随逗号 / 空格差异时不算「与整页不同」，
                # 否则同一段场景会被重复写进本格提示词。
                ov = _clean_fragment(override.get(key))
                if ov and ov != _clean_fragment(state.get(key)):
                    extra.append(f"{key}: {ov}")
        else:
            for key in ("scene", "style"):
                val = override.get(key, state.get(key, ""))
                if val:
                    extra.append(f"{key}: {_clean_fragment(val)}")
        camera = _clean_fragment(override.get("camera"))
        if camera:
            extra.append("camera: " + camera)
        g["item"]["caption"] = ". ".join([g["item"].get("caption", "")] + extra + parts)
    selected = int(selected)
    if selected < 1 or selected > len(groups):
        raise ValueError(f"分镜编号须为 1..{len(groups)}")
    g = groups[selected - 1]
    region = {
        "version": 1,
        "bbox_coord_space": result.get("bbox_coord_space"),
        "bbox_format": result.get("bbox_format"),
        "bbox": g["item"]["bbox"],
        "text_boxes": [t["bbox"] for t in g["texts"]],
        "text_styles": [_infer_text_style(t.get("caption", "")) for t in g["texts"]],
    }
    if region["bbox_coord_space"] != "abs_centralized" or region["bbox_format"] != "yxyx":
        raise ValueError("目前仅支持 MOSS abs_centralized / yxyx")
    # Dimensions inferred from the full-page background object when present.
    # With background:false there is no page object; nodes.build_prompt then writes
    # summary.page_w/page_h, so whole-page compile still works (single-panel rework
    # needs these dimensions and will report a clear error if they are missing).
    first = result["items"][0] if result.get("items") else {}
    bg = first.get("bbox", []) if isinstance(first, dict) else []
    page_w = page_h = 0.0
    if len(bg) == 4 and "white manga page" in str(first.get("caption", "")).lower():
        page_w, page_h = bg[3] - bg[1], bg[2] - bg[0]
    else:
        sm = result.get("summary") or {}
        try:
            page_w = float(sm.get("page_w") or 0)
            page_h = float(sm.get("page_h") or 0)
        except (TypeError, ValueError):
            page_w = page_h = 0.0
    region.update(page_w=page_w, page_h=page_h)
    opts=result.pop('_moss_options',None)
    if opts:
        region['inset_options']=opts
    insets = result.pop('_moss_insets', {})
    if insets:
        target = insets.get(str(selected))
        if target:
            region['points'] = target['points']
        rank = (target['z'] if target else 0, selected)
        region['above'] = [p['points'] for i,p in insets.items() if (p['z'],int(i)) > rank]
    # Tail triangles are page-space geometry the canvas already drew; keep them so a
    # single-panel redo cannot paint over them. Legacy regions stay key-for-key equal.
    tails = result.pop('_moss_tails', None)
    if tails:
        entries = tails.get(str(selected)) or []
        padded = [entries[k] if k < len(entries) else None for k in range(len(g["texts"]))]
        if any(padded):
            region["text_tails"] = padded
    caption = g["item"]["caption"] + ". Single panel illustration only; no page grid, no lettering. Preserve the described character and setting."
    return result, caption, region


def apply_transfer_binding(state, vocab_transfer, binding, selected_panel):
    """Apply a manual Anima-line binding. Does not classify tags automatically."""
    if not (binding.get("enabled") and str(vocab_transfer).strip()):
        return state
    field = binding.get("field")
    scope = binding.get("scope", "panel")
    value = str(vocab_transfer).strip()
    if field not in ("identity", "outfit", "action", "expression", "gaze", "scene", "style", "camera"):
        raise ValueError("选词绑定目标字段无效")
    if field in ("scene", "style"):
        target = state
    elif field == "camera":
        target = state.setdefault("panels", {}).setdefault(str(int(binding.get("panel_id",binding.get("panel", selected_panel)))), {})
    else:
        aid = binding.get("actor_id")
        actors = state.get("characters", [])
        actor = next((a for a in actors if a.get("id") == aid), None)
        if actor is None:
            raise ValueError("选词绑定人物ID不存在，请重新绑定")
        if field == "identity" or scope == "page":
            target = actor
        else:
            panel_no = int(binding.get("panel_id",binding.get("panel", selected_panel)))
            panel = state.setdefault("panels", {}).setdefault(str(panel_no), {})
            target = panel.setdefault("actors", {}).setdefault(aid, {})
            # Append starts from the inherited value when no panel override exists.
            # For outfit that means the previous panel's resolved clothing, not
            # only the character default.
            if field not in target:
                if field == "outfit":
                    target[field] = inherited_outfit(state, panel_no, aid)
                else:
                    target[field] = actor.get(field, "")
    old = str(target.get(field, "")).strip()
    target[field] = value if binding.get("mode") == "replace" or not old else old + ", " + value
    return state


class MOSSStructuredPrompt:
    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "layout_prompt": ("STRING", {"forceInput": True}),
                "state_json": ("STRING", {"default": json.dumps(DEFAULT_STATE, ensure_ascii=False), "multiline": True}),
                "selected_panel": ("INT", {"default": 1, "min": 1, "max": 64}),
            },
            "optional": {
                "vocab_transfer": ("STRING", {"default": "", "multiline": True}),
                "transfer_binding_json": ("STRING", {"default": "{}", "multiline": False}),
            },
        }

    RETURN_TYPES = ("STRING", "STRING", "STRING")
    RETURN_NAMES = ("structured_layout_prompt", "panel_prompt", "region_json")
    FUNCTION = "run"
    CATEGORY = "MOSS-Image/manga"

    def run(self, layout_prompt, state_json, selected_panel, vocab_transfer="", transfer_binding_json="{}"):
        state = decode(state_json, "人物")
        binding = decode(transfer_binding_json, "选词绑定")
        apply_transfer_binding(state, vocab_transfer, binding, selected_panel)
        a, b, c = compile_state(decode(layout_prompt, "布局"), state, selected_panel)
        return json.dumps(a, ensure_ascii=False), b, json.dumps(c, ensure_ascii=False)


def pixel_box(box, reg, W, H):
    pw, ph = float(reg["page_w"]), float(reg["page_h"])
    if pw <= 0 or ph <= 0:
        raise ValueError("原页尺寸无效：layout_prompt 缺少整页背景信息（background:false 且无 summary 尺寸）时无法单格重画；请保留整页背景，或只做整页生成")
    y0, x0, y1, x1 = box
    coords = (
        round((x0 + pw / 2) * W / pw),
        round((y0 + ph / 2) * H / ph),
        round((x1 + pw / 2) * W / pw),
        round((y1 + ph / 2) * H / ph),
    )
    a, b, c, d = coords
    a = max(0, min(W, a))
    c = max(0, min(W, c))
    b = max(0, min(H, b))
    d = max(0, min(H, d))
    if c <= a or d <= b:
        raise ValueError("裁切区域为空/反向")
    return a, b, c, d


def pixel_points(points, reg, W, H):
    """abs_centralized [[x, y], ...] -> pixel [(x, y), ...], clamped to the page.

    Same space as the bboxes handled by ``pixel_box`` (centre origin, x/y pairs).
    """
    pw, ph = float(reg["page_w"]), float(reg["page_h"])
    if pw <= 0 or ph <= 0:
        raise ValueError("原页尺寸无效：layout_prompt 缺少整页背景信息（background:false 且无 summary 尺寸）时无法单格重画；请保留整页背景，或只做整页生成")
    out = []
    for pt in points:
        x, y = float(pt[0]), float(pt[1])
        px = round((x + pw / 2) * W / pw)
        py = round((y + ph / 2) * H / ph)
        out.append((max(0, min(W, px)), max(0, min(H, py))))
    return out


def _tail_triangle(entry, reg, W, H):
    """region.text_tails entry -> pixel triangle [(x, y) x3] (tip + two root points)."""
    if not isinstance(entry, dict):
        return None
    tip, root = entry.get("tip"), entry.get("root")
    if not (isinstance(tip, (list, tuple)) and len(tip) == 2):
        return None
    if not (isinstance(root, (list, tuple)) and len(root) == 2):
        return None
    pts = [tip, root[0], root[1]]
    if any(not (isinstance(p, (list, tuple)) and len(p) == 2) for p in pts):
        return None
    try:
        tri = pixel_points(pts, reg, W, H)
    except (TypeError, ValueError) as e:
        raise ValueError(f"尾巴坐标无效: {e}") from e
    (x1, y1), (x2, y2), (x3, y3) = tri
    area = abs((x2 - x1) * (y3 - y1) - (x3 - x1) * (y2 - y1)) / 2.0
    return tri if area >= 0.5 else None


def _protection_patch(proposed, original, box, style, W, H):
    """Blend the original bubble back with a feathered shape mask (no hard rectangle).

    ``oval`` / ``cloud`` / ``jagged`` / ``plain`` use an ellipse; ``rect`` narration
    uses a rounded rectangle (superellipse p=8). Alpha is 1 inside the shape and
    falls off over ~10px outside, so the restored bubble has no rectangular seam.
    """
    x0, y0, x1, y1 = box
    if x1 <= x0 or y1 <= y0:
        return
    rx, ry = (x1 - x0) / 2.0, (y1 - y0) / 2.0
    cx, cy = (x0 + x1) / 2.0, (y0 + y1) / 2.0
    feather = 10.0
    pad = int(math.ceil(feather + 2))
    X0, Y0 = max(0, x0 - pad), max(0, y0 - pad)
    X1, Y1 = min(W, x1 + pad), min(H, y1 + pad)
    if X1 <= X0 or Y1 <= Y0:
        return
    ys = torch.arange(Y0, Y1, dtype=torch.float32, device=proposed.device) + 0.5
    xs = torch.arange(X0, X1, dtype=torch.float32, device=proposed.device) + 0.5
    yy, xx = torch.meshgrid(ys, xs, indexing="ij")
    p = 8.0 if style == "rect" else 2.0
    dx = torch.abs(xx - cx) / max(rx, 1.0)
    dy = torch.abs(yy - cy) / max(ry, 1.0)
    d = (dx.pow(p) + dy.pow(p)).pow(1.0 / p)
    f = min(0.55, feather / max(min(rx, ry), 1.0))
    alpha = ((1.0 + f - d) / f).clamp(0.0, 1.0)
    alpha = (alpha * alpha * (3.0 - 2.0 * alpha)).unsqueeze(-1)  # smoothstep
    alpha = alpha.to(dtype=proposed.dtype)
    region = proposed[:, Y0:Y1, X0:X1, :]
    orig = original[:, Y0:Y1, X0:X1, :]
    proposed[:, Y0:Y1, X0:X1, :] = region * (1.0 - alpha) + orig * alpha


def _tail_protection_patch(proposed, original, tri, W, H, bounds=None, feather=6.0):
    """Blend the original tail back inside a feathered triangle (no hard rectangle).

    ``tri`` is [(x, y), (x, y), (x, y)] in pixels (tip + two root points). Alpha is 1
    inside the triangle and falls off over ``feather`` px outside, so the restored tail
    has no seam and the regenerated panel still blends around it. ``bounds`` clips the
    work window to the redrawn panel, like the bubble protection does.
    """
    from .panel_geometry import distance
    xs_, ys_ = [p[0] for p in tri], [p[1] for p in tri]
    pad = int(math.ceil(feather + 2))
    X0 = max(0, int(math.floor(min(xs_))) - pad)
    Y0 = max(0, int(math.floor(min(ys_))) - pad)
    X1 = min(W, int(math.ceil(max(xs_))) + pad)
    Y1 = min(H, int(math.ceil(max(ys_))) + pad)
    if bounds is not None:
        a, b, c, d = bounds
        X0, Y0, X1, Y1 = max(X0, a), max(Y0, b), min(X1, c), min(Y1, d)
    if X1 <= X0 or Y1 <= Y0:
        return
    q = np.asarray(tri, dtype=np.float64)
    xs = np.arange(X0, X1, dtype=np.float32) + 0.5
    # distance() expects ys as a column vector so (H, 1) x (W,) broadcasts to (H, W).
    ys = (np.arange(Y0, Y1, dtype=np.float32) + 0.5)[:, None]
    d = distance(q, xs, ys)  # > 0 inside the triangle, < 0 outside (px)
    alpha = np.clip((d + feather) / feather, 0.0, 1.0)
    alpha = alpha * alpha * (3.0 - 2.0 * alpha)  # smoothstep
    a_t = torch.as_tensor(alpha, device=proposed.device, dtype=proposed.dtype).unsqueeze(-1)
    region = proposed[:, Y0:Y1, X0:X1, :]
    orig = original[:, Y0:Y1, X0:X1, :]
    proposed[:, Y0:Y1, X0:X1, :] = region * (1.0 - a_t) + orig * a_t


def panel_alpha(original, reg, bounds, protect_text_boxes=True):
    from .panel_geometry import shape_alpha
    H,W=original.shape[1:3]
    a,b,c,d=bounds
    mask=original.new_zeros((1,H,W))
    mask[:,b:d,a:c]=1
    shape_alpha(mask,reg,bounds)
    if protect_text_boxes and (reg.get('text_boxes') or reg.get('text_tails')):
        styles=reg.get('text_styles') or []
        empty=torch.zeros_like(mask[...,None])
        for i,box in enumerate(reg.get('text_boxes') or []):
            x,y,r,v=pixel_box(box,reg,W,H)
            clipped=max(a,x),max(b,y),min(c,r),min(d,v)
            _protection_patch(mask[...,None],empty,clipped,styles[i] if i<len(styles) else 'rect',W,H)
        # Tail triangles reach outside the bubble box, so they need their own patch.
        for entry in reg.get('text_tails') or []:
            tri=_tail_triangle(entry,reg,W,H)
            if tri is None:
                continue
            _tail_protection_patch(mask[...,None],empty,tri,W,H,(a,b,c,d))
    return mask


class MOSSPanelCrop:
    @classmethod
    def INPUT_TYPES(cls):
        return {"required": {"original": ("IMAGE",), "region_json": ("STRING", {"forceInput": True}), "max_side": ("INT", {"default": 768, "min": 256, "max": 1536, "step": 16})},"optional":{"protect_text_boxes":("BOOLEAN",{"default":True})}}

    RETURN_TYPES = ("IMAGE","MASK","IMAGE")
    RETURN_NAMES = ("panel_reference","panel_mask","mask_preview")
    FUNCTION = "run"
    CATEGORY = "MOSS-Image/manga"

    def run(self, original, region_json, max_side=768, protect_text_boxes=True):
        if original.shape[0] != 1:
            raise ValueError("请一次选择一张整页图")
        reg = decode(region_json, "区域")
        H, W = original.shape[1:3]
        a, b, c, d = pixel_box(reg["bbox"], reg, W, H)
        crop = original[:, b:d, a:c, :]
        scale = min(1.0, float(max_side) / max(c - a, d - b))
        rw = max(64, round((c - a) * scale / 16) * 16)
        rh = max(64, round((d - b) * scale / 16) * 16)
        # Bicubic keeps bubble text / linework crisper than bilinear on the
        # small downscale (e.g. 424x616 -> 416x608).
        reference = F.interpolate(crop.movedim(-1, 1), size=(rh, rw), mode="bicubic", align_corners=False).clamp(0.0, 1.0).movedim(1, -1)
        mask=panel_alpha(original,reg,(a,b,c,d),protect_text_boxes)
        preview=original[...,:3].clone()
        local=mask[:,b:d,a:c]
        tint=torch.stack((local<1,local>0,torch.zeros_like(local,dtype=torch.bool)),dim=-1)
        preview[:,b:d,a:c].lerp_(tint.to(preview),.52)
        return reference,mask,preview


class MOSSPanelCandidate:
    @classmethod
    def INPUT_TYPES(cls):
        return {"required": {"original": ("IMAGE",), "candidate": ("IMAGE",), "region_json": ("STRING", {"forceInput": True}), "choice": (["原图（撤销/不替换）", "采用候选格"],), "protect_text_boxes": ("BOOLEAN", {"default": True})}}

    RETURN_TYPES = ("IMAGE", "IMAGE")
    RETURN_NAMES = ("chosen_page", "comparison_original_candidate")
    FUNCTION = "run"
    CATEGORY = "MOSS-Image/manga"

    def run(self, original, candidate, region_json, choice, protect_text_boxes=True):
        if original.shape[0] != 1 or candidate.shape[0] != 1:
            raise ValueError("整页和候选都必须是单张图")
        reg = decode(region_json, "区域")
        H, W = original.shape[1:3]
        a, b, c, d = pixel_box(reg["bbox"], reg, W, H)
        if original.shape[-1] != candidate.shape[-1]:
            raise ValueError("图像通道不一致")
        patch = F.interpolate(candidate.movedim(-1, 1), size=(d - b, c - a), mode="bicubic", align_corners=False).clamp(0.0, 1.0).movedim(1, -1)
        proposed = original.clone()
        proposed[:, b:d, a:c, :] = patch.to(device=original.device, dtype=original.dtype)
        alpha=panel_alpha(original,reg,(a,b,c,d),protect_text_boxes)[:,b:d,a:c,None]
        src=original[:,b:d,a:c]
        dst=proposed[:,b:d,a:c]
        dst.copy_(torch.where(alpha==0,src,torch.lerp(src,dst,alpha)))
        comparison = torch.cat((original, proposed), dim=2)
        chosen = proposed if choice == "采用候选格" else original.clone()
        return chosen, comparison


NODE_CLASS_MAPPINGS = {c.__name__: c for c in (MOSSStructuredPrompt, MOSSPanelCrop, MOSSPanelCandidate)}
NODE_DISPLAY_NAME_MAPPINGS = {
    "MOSSStructuredPrompt": "MOSS 人物绑定与词库",
    "MOSSPanelCrop": "MOSS 选格裁切参考",
    "MOSSPanelCandidate": "MOSS 候选对比与确认（可撤销）",
}
