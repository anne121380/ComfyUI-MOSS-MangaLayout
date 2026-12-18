# -*- coding: utf-8 -*-
"""Read-only prompt preview + layout validation for MOSS-MangaLayout.

The frontend calls /moss_manga/preview to show the exact prompt it is about to
send to CLIP (layout-only or structured) together with non-blocking warnings
about out-of-panel text boxes, overlaps, long lines and very long prompts.
Nothing here mutates workflow state or images.
"""
from __future__ import annotations

import asyncio
import json
import math

from . import nodes, structured_tools, panel_geometry as geom

PROMPT_LONG_CHARS = 9000
PROMPT_LONG_TOKENS = 2500


def _is_cjk(ch):
    return ord(ch) > 0x2E80


def _text_units(text):
    total = 0.0
    for ch in str(text or ""):
        if ch in "\r\n":
            continue
        total += 1.0 if _is_cjk(ch) else 0.55
    return total


def estimate_tokens(text):
    """Rough token estimate for UI display only (CJK ~1, other ~3.5 chars/token)."""
    s = str(text or "")
    cjk = sum(1 for ch in s if _is_cjk(ch))
    other = len(s) - cjk
    return int(round(cjk + other / 3.5))


def _estimate_text_height(t):
    """Rough needed height (px) for the text at the box's current width."""
    text = str(t.get("text") or "")
    w = float(t.get("w") or 0)
    h = float(t.get("h") or 0)
    if w <= 0 or not text.strip():
        return 0.0
    font = max(13.0, min(22.0, h * 0.30))
    inner = max(8.0, w - 14.0)
    per_line = max(2.0, inner / font)
    lines = 0
    for part in text.replace("\r", "").split("\n"):
        units = _text_units(part)
        lines += max(1, math.ceil(units / per_line)) if units > 0 else 1
    return lines * font * 1.32 + 10.0


def _inside(t, p, tol=0.01):
    if "points" in p:
        return geom.rect_inside_quad(t["x"], t["y"], t["w"], t["h"], p["points"], tol)
    return (t["x"] >= p["x"] - tol and t["y"] >= p["y"] - tol
            and t["x"] + t["w"] <= p["x"] + p["w"] + tol
            and t["y"] + t["h"] <= p["y"] + p["h"] + tol)


def _overlap_area(a, b):
    x0 = max(a["x"], b["x"])
    y0 = max(a["y"], b["y"])
    x1 = min(a["x"] + a["w"], b["x"] + b["w"])
    y1 = min(a["y"] + a["h"], b["y"] + b["h"])
    return max(0.0, x1 - x0) * max(0.0, y1 - y0)


def _short(text, n=14):
    s = " ".join(str(text or "").split())
    return s if len(s) <= n else s[:n] + "…"


def validate_layout(L, panels, width, height):
    """Return non-blocking warnings for one parsed layout (panels scaled to width/height)."""
    warnings = []

    def add(level, code, message, **extra):
        item = {"level": level, "code": code, "message": message}
        item.update(extra)
        warnings.append(item)

    if not panels:
        add("warn", "no_panels", "没有分镜格：请先在编辑器里添加/套用版式，否则编译出的布局只有空页。")
        return warnings

    # panels: bounds + overlaps
    for i, p in enumerate(panels, 1):
        if p["w"] <= 0 or p["h"] <= 0:
            add("warn", "panel_zero_size", f"第 {i} 格的宽/高为 0，模型可能忽略该格。")
        if p["x"] < -0.5 or p["y"] < -0.5 or p["x"] + p["w"] > width + 0.5 or p["y"] + p["h"] > height + 0.5:
            add("warn", "panel_outside_page", f"第 {i} 格超出画布范围（{width}×{height}）。")
    for i in range(len(panels)):
        for j in range(i + 1, len(panels)):
            if "points" in panels[i] or "points" in panels[j]:
                continue  # independent insets intentionally overlap lower panels
            if _overlap_area(panels[i], panels[j]) > 4.0:
                add("warn", "panels_overlap", f"第 {i + 1} 格与第 {j + 1} 格重叠；重叠区域可能让模型混淆边界。")

    texts = []
    for i, p in enumerate(panels, 1):
        for j, t in enumerate(p.get("texts") or [], 1):
            label = f"第 {i} 格第 {j} 个气泡"
            shown = _short(t.get("text"))
            if any(t.get(k) is None for k in ("x", "y", "w", "h")) or t["w"] <= 0 or t["h"] <= 0:
                add("warn", "text_zero_size", f"{label}「{shown}」的宽/高 ≤ 0，可能无法排字。")
                continue
            # Only complete boxes take part in the overlap pass (a None w/h would
            # otherwise raise TypeError inside _overlap_area and kill the preview).
            texts.append((i, j, t))
            if not _inside(t, p):
                if "points" in p:
                    add("warn", "text_outside_panel",
                        f"{label}「{shown}」超出所属异形格的斜边/边界；把它移到四边形内部，或缩小文字框（若有意破框可忽略）。")
                else:
                    others = [k for k, q in enumerate(panels, 1) if k != i and _inside(t, q)]
                    if others:
                        add("warn", "text_in_other_panel",
                            f"{label}「{shown}」整块落在第 {others[0]} 格内，可能填了格内相对坐标；请改成整页绝对坐标（若有意跨格可忽略）。")
                    else:
                        add("warn", "text_outside_panel",
                            f"{label}「{shown}」超出所属格边界；若是故意做跨格气泡/破框音效可忽略。")
            if t["x"] < -0.5 or t["y"] < -0.5 or t["x"] + t["w"] > width + 0.5 or t["y"] + t["h"] > height + 0.5:
                add("warn", "text_outside_page", f"{label}「{shown}」超出画布范围。")
            need = _estimate_text_height(t)
            if need > t["h"] * 1.12 + 2:
                add("warn", "text_too_long",
                    f"{label}「{shown}」偏长：按当前框宽估算约需 {need:.0f}px 高（现有 {t['h']:.0f}px）；可加宽/加高或拆句。")

    # text overlaps (same or different panels)
    for a in range(len(texts)):
        ia, ja, ta = texts[a]
        for b in range(a + 1, len(texts)):
            ib, jb, tb = texts[b]
            area = _overlap_area(ta, tb)
            if area <= 4.0:
                continue
            small = min(ta["w"] * ta["h"], tb["w"] * tb["h"])
            if small > 0 and area > 0.18 * small:
                add("warn", "text_overlap",
                    f"第 {ia} 格第 {ja} 个气泡与第 {ib} 格第 {jb} 个气泡重叠较多；若是有意叠放可忽略。")

    if not texts:
        add("info", "no_text", "本页没有台词/旁白框：提示词会自动追加 No lettering…，避免模型把描述里的中文当台词。")
    return warnings


def compile_preview(data):
    """Compile a preview for the given payload; never raises to the HTTP layer."""
    data = data if isinstance(data, dict) else {}
    layout_json = data.get("layout_json")
    if isinstance(layout_json, dict):
        layout_json = json.dumps(layout_json, ensure_ascii=False)
    if not isinstance(layout_json, str) or not layout_json.strip():
        return {"success": False, "error": "layout_json 为空：请先在分镜编辑器里生成/填写布局。"}
    try:
        L0 = json.loads(layout_json)
    except Exception as e:
        return {"success": False, "error": f"layout_json 不是合法 JSON：{e}"}
    if not isinstance(L0, dict) or not isinstance(L0.get("panels"), list):
        return {"success": False, "error": "layout_json 缺少 panels 数组。"}

    raw_w, raw_h = data.get("width"), data.get("height")
    if raw_w is None or raw_w == "":
        raw_w = L0.get("page_w") if L0.get("page_w") not in (None, "") else 896
    if raw_h is None or raw_h == "":
        raw_h = L0.get("page_h") if L0.get("page_h") not in (None, "") else 1280
    try:
        width = int(raw_w)
        height = int(raw_h)
    except (TypeError, ValueError):
        return {"success": False, "error": "width/height 不是有效整数。"}
    width = max(256, min(4096, width)) // 16 * 16
    height = max(256, min(4096, height)) // 16 * 16
    try:
        L, panels = nodes.parse_layout(layout_json, width, height)
    except Exception as e:
        return {"success": False, "error": f"布局解析失败：{e}"}

    style_meta = str(data.get("style_meta") or "")
    page_caption = str(data.get("page_caption") or data.get("page_story") or "")
    characters = str(data.get("characters") or "")
    try:
        layout_prompt = nodes.build_prompt(panels, width, height, style_meta, page_caption, characters, L.get("background", True))
    except Exception as e:
        return {"success": False, "error": f"布局提示词编译失败：{e}"}

    try:
        warnings = validate_layout(L, panels, width, height)
    except Exception as e:  # a check bug must never take the prompt preview down
        warnings = [{"level": "warn", "code": "check_failed", "message": f"布局检查异常：{e}"}]
    text_count = sum(len(p.get("texts") or []) for p in panels)
    result = {
        "success": True,
        "mode": "layout",
        "layout_prompt": layout_prompt,
        "prompt": layout_prompt,
    }

    state_json = data.get("state_json")
    if "structured" in data and data.get("structured") is not None:
        structured = bool(data["structured"])
    else:
        structured = isinstance(state_json, (str, dict)) and (state_json if isinstance(state_json, dict) else state_json.strip())
    if structured:
        try:
            state_str = state_json if isinstance(state_json, str) else json.dumps(state_json, ensure_ascii=False)
            state = structured_tools.decode(state_str, "人物")
        except Exception as e:
            result.update({"success": False, "error": f"人物 state_json 无效：{e}", "warnings": warnings, "stats": _stats(panels, text_count, layout_prompt, layout_prompt)})
            return result
        raw_sel = data.get("selected_panel")
        try:
            selected = 1 if raw_sel is None or raw_sel == "" else int(raw_sel)
        except (TypeError, ValueError):
            selected = 1
        try:
            binding_raw = data.get("transfer_binding_json")
            binding_raw = "{}" if binding_raw is None or binding_raw == "" else binding_raw
            if not isinstance(binding_raw, str):
                binding_raw = json.dumps(binding_raw, ensure_ascii=False)
            binding = structured_tools.decode(binding_raw, "选词绑定")
            # Mirror MOSSStructuredPrompt.run exactly (including invalid binding shapes).
            structured_tools.apply_transfer_binding(state, str(data.get("vocab_transfer") or ""), binding, selected)
            compiled, panel_prompt, region = structured_tools.compile_state(json.loads(layout_prompt), state, selected)
        except Exception as e:
            result.update({"success": False, "error": f"结构化编译失败：{e}", "warnings": warnings, "stats": _stats(panels, text_count, layout_prompt, layout_prompt)})
            return result
        prompt = json.dumps(compiled, ensure_ascii=False)
        result.update({"mode": "structured", "prompt": prompt, "panel_prompt": panel_prompt, "region": region})

    prompt = result["prompt"]
    stats = _stats(panels, text_count, prompt, layout_prompt)
    result["stats"] = stats
    if stats["chars"] >= PROMPT_LONG_CHARS or stats["approx_tokens"] >= PROMPT_LONG_TOKENS:
        warnings.append({
            "level": "warn", "code": "prompt_long",
            "message": (f"提示词偏长（约 {stats['chars']} 字符 / 约 {stats['approx_tokens']} tokens）；"
                        "过长可能稀释后段权重，可精简 scene/style/identity、合并格子或拆页。此阈值为经验提醒，非硬限制。"),
        })
    result["warnings"] = warnings
    return result


def _stats(panels, text_count, prompt, layout_prompt):
    return {
        "panels": len(panels),
        "texts": text_count,
        "chars": len(prompt),
        "approx_tokens": estimate_tokens(prompt),
        "layout_chars": len(layout_prompt),
        "layout_approx_tokens": estimate_tokens(layout_prompt),
    }


def register_routes(routes):
    """Register the read-only preview endpoint on a ComfyUI route table."""
    try:
        from aiohttp import web
    except Exception as e:  # pragma: no cover - only when aiohttp is absent
        raise RuntimeError(f"aiohttp is required for preview routes: {e}")

    @routes.post("/moss_manga/preview")
    async def moss_manga_preview(request):
        try:
            data = await request.json()
        except Exception:
            return web.json_response({"success": False, "error": "请求体不是合法 JSON"}, status=400)
        try:
            res = await asyncio.to_thread(compile_preview, data)
        except Exception as e:
            res = {"success": False, "error": f"预览编译异常：{e}"}
        return web.json_response(res)
