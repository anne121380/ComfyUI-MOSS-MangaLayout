import { app } from "../../scripts/app.js";

const NODE_LAYOUT = "MOSSMangaLayoutEditor";
const NODE_ZH = "MOSSMangaChineseScript";
const BUILD_ID = "v1.5.0"; // visible marker — if missing in UI, browser not on this file

/** Daily LayoutEditor and archived Chinese-script node share the Chinese UI. */
function shouldUseChineseUi(nodeName) {
  return nodeName === NODE_LAYOUT || nodeName === NODE_ZH;
}

const PANEL_SELECTED_EVENT = "moss-manga-panel-selected";
function emitPanelSelected(panelNo, source, origin) {
  const n = Number(panelNo);
  if (!Number.isFinite(n) || n < 1) return false;
  try {
    const ev = new CustomEvent(PANEL_SELECTED_EVENT, { detail: { panel: n, origin, source: source || "layout-editor" } });
    (typeof window !== "undefined" ? window : globalThis).dispatchEvent(ev);
    return true;
  } catch (_) {
    return false;
  }
}

const PRESET_NAMES_ZH = ["开门五格", "四格均分", "四格竖排", "三行五格", "六格", "大图+两小格"];
const PRESET_NAMES_EN = ["4-koma vertical", "2x2", "3-row 5-panel", "6-panel", "splash + 2 insets"];
const SCRIPT_PLACEHOLDER_ZH = "第1格：沿街散步\n旁白：午后散步\n台词：真安静啊\n说话人：actor1\n第2格：在树旁停住\n";


// 旧版参数顺序是 [宽,高,画风,场景,角色,布局]，新版是 [宽,高,角色,画风,场景,布局]。
// 迁移判定见 mossWidgetOrder：widgets_values_named 精确匹配优先，其次按角色/画风/场景语义 + 空位结构打分。
const RE_CHAR_TAG = /\b(\d+girls?|\d+boys?|solo|multiple\s+(?:girls|boys))\b|[a-z0-9_]+_\([a-z0-9_]+\)|[a-z0-9 ]+\([a-z0-9 ]+\)|(?:^|[\n,])\s*(?:角色|char(?:acter)?s?)\s*[:：]/i;
const RE_CHAR_TRAIT = /\b(hair|eyes|uniform|halo|ribbon|ahoge|twintails)\b/i;
const RE_STYLE = /\b(anime|manga|linework|line\s*art|panel\s*borders?|gutters?|screentone|watercolor|pastel|cel\s*shading|monochrome|greyscale|chibi|sketch|inked|flat\s*color|halftone)\b/gi;
const RE_PROSE_PUNCT = /[.!?。！？]/;
const RE_PROSE_WORDS = /\b(about|where|while|after|before|suddenly|quietly|looking|holding|sitting|standing|smiling|walking|talking|panel\s*\d+)\b|第[一二三四\d]+格|分镜/i;
const RE_PAGE_SCENE = /\b(street|library|room|classroom|background|scene|light|sunlit|morning|afternoon|evening|night|bookshelves)\b/i;

function mossWidgetOrder(vals, named) {
  if (!Array.isArray(vals) || vals.length < 6) return 'unknown';
  const str = (v) => (typeof v === 'string' ? v.trim() : '');
  const [v2, v3, v4] = [str(vals[2]), str(vals[3]), str(vals[4])];
  if (!v2 && !v3 && !v4) return 'v2';

  if (named && typeof named === 'object') {
    const nC = str(named.characters), nS = str(named.style_meta), nP = str(named.page_caption ?? named.page_story ?? '');
    const leg = (nS === v2 && nC === v4) ||
                (nS === v2 && nP === v3) ||
                (nP === v3 && nC === v4);
    const v2m = (nC === v2 && nS === v3 && nP === v4) ||
                (nC === v2 && nS === v3 && !v4) ||
                (nS === v3 && nP === v4 && !v2);
    if (leg && !v2m) return 'legacy';
    if (v2m && !leg) return 'v2';
  }

  const score = (t) => {
    if (!t) return { C: 0, S: 0, P: 0 };
    let C = (RE_CHAR_TAG.test(t) ? 4 : 0) + (RE_CHAR_TRAIT.test(t) ? 1 : 0);
    const styleHits = (t.match(RE_STYLE) || []).length;
    let S = styleHits * 2;
    let P = (RE_PROSE_PUNCT.test(t) ? 3 : 0) + (RE_PROSE_WORDS.test(t) ? 2 : 0) +
            (RE_PAGE_SCENE.test(t) ? 2 : 0) +
            (t.length >= 60 ? 2 : 0) + (t.length >= 120 ? 2 : 0);
    const parts = t.split(',').map((s) => s.trim()).filter(Boolean);
    if (!RE_PROSE_PUNCT.test(t) && parts.length >= 2 && t.length / parts.length < 28) {
      if (styleHits > 0) S += 2;
      else if (C > 0) C += 1;
    }
    if (P >= 4 && styleHits <= 1) S = Math.max(0, S - 2);
    return { C, S, P };
  };

  const kind = (s) => {
    const max = Math.max(s.C, s.S, s.P);
    if (max < 2) return '?';
    const top = ['C', 'S', 'P'].filter((k) => s[k] === max);
    return top.length === 1 ? top[0] : '?';
  };

  const [s2, s3, s4] = [score(v2), score(v3), score(v4)];
  const [k2, k3, k4] = [kind(s2), kind(s3), kind(s4)];
  const filled = (v2 ? 1 : 0) + (v3 ? 1 : 0) + (v4 ? 1 : 0);

  if (filled === 1) {
    if (v2) return k2 === 'C' ? 'v2' : k2 === 'S' ? 'legacy' : 'unknown';
    if (v3) return k3 === 'P' ? 'legacy' : k3 === 'S' ? 'v2' : 'unknown';
    return k4 === 'P' ? 'v2' : k4 === 'C' ? 'legacy' : 'unknown';
  }
  if (v2 && v3 && !v4) {
    if (k2 === 'S' && k3 === 'P') return 'legacy';
    if (k2 === 'C' && k3 === 'S') return 'v2';
  }

  const legScore = s2.S + s3.P + s4.C;
  const v2Score = s2.C + s3.S + s4.P;
  if (legScore > v2Score) return 'legacy';
  if (v2Score > legScore) return 'v2';
  return 'unknown';
}

function applyPageWidgets(node, vals) {
  const widgets = node?.widgets;
  if (!Array.isArray(widgets)) return;
  const mapping = [
    ["characters", vals[2]],
    ["style_meta", vals[3]],
    ["page_caption", vals[4]],
    ["page_story", vals[4]],
  ];
  for (const [name, value] of mapping) {
    const w = widgets.find((item) => item.name === name);
    if (!w) continue;
    w.value = value;
    try {
      w.callback?.(value);
    } catch (_) {}
  }
}

function migrateWidgetOrder(node) {
  const vals = node?.widgets_values;
  if (!Array.isArray(vals) || vals.length < 6) { node._mossOrderUnknown = true; return; }
  if (node.properties && node.properties.moss_widget_order === "v2") { node._mossOrderUnknown = false; return; }
  const isJson = (v) => typeof v === "string" && v.trim().startsWith("{");
  if (!isJson(vals[5])) { node._mossOrderUnknown = true; return; }
  const order = mossWidgetOrder(vals, node.widgets_values_named);
  if (order === "unknown") { node._mossOrderUnknown = true; return; }
  node._mossOrderUnknown = false;
  if (order === "legacy") {
    const nextVals = [vals[0], vals[1], vals[4], vals[2], vals[3], vals[5], ...vals.slice(6)];
    node.widgets_values = nextVals;
    // 加载工作流时 widgets 的值在 onConfigure 之前就按槽位恢复好了；
    // 只重排 widgets_values 不会改显示值，保存也会从 widgets 重新生成。必须同步写回。
    applyPageWidgets(node, nextVals);
  }
  node.properties = node.properties || {};
  node.properties.moss_widget_order = "v2";
}

const T_ZH = {
  apply: "套用版式", addP: "+格子", delP: "−格子", addT: "＋添加气泡",
  snap: "吸附", grid: "网格", gutter: "间距", json: "JSON",
  advanced: "高级",
  advancedHint: "显示或隐藏布局JSON原文（一般不用改）",
  check: "检查/提示词",
  checkHint: "检查越界/重叠/过长，并查看/复制最终提示词（只读，不修改内容）",
  shot: "景别",
  shotHint: "可选：编译时把景别短语插到本格描述开头（原文不改；开头已有景别短语会被替换）",
  exportLayout: "导出布局",
  importLayout: "导入布局",
  layoutIOHint: "导出 / 导入 layout_json 文件（导入可撤销）",
  empty: "layout_json 不是合法 JSON — 点「高级」修复。",
  hint: "点选格子。拖动移动；拖角改大小。一格可多个气泡（编号=阅读顺序）。静音格可 0 气泡。可用撤销/重做（Ctrl+Z / Ctrl+Y）。",
  panel: "第", geom: "几何", action: "动作", chars: "角色", order: "阅读顺序",
  x: "左X", y: "上Y", w: "宽W", h: "高H",
  applyScript: "从脚本写入格子", seed: "重置版式",
  missAction: "（缺动作）",
  bubbles: "本格气泡", addBubble: "＋添加气泡", delBubble: "删除选中气泡",
  dupBubble: "复制气泡", noBubble: "（本格无气泡 / 静音格）",
  syncHelp: "同步规则：按阅读顺序更新已有气泡的文字/用途/说话人，保留位置与样式；脚本多出的气泡会追加；布局多出的手动气泡不会删除。",
  undo: "撤销", redo: "重做",
  undoHint: "撤销/重做布局编辑（Ctrl+Z / Ctrl+Y；在输入框内时走文字自身撤销）",
  scriptLabel: "分镜脚本",
  scriptHint: "可选。按阅读顺序写入各格动作和台词，不改格子位置与气泡样式。某格只写动作或脚本为空时，不会清掉该格已有气泡。",
  scriptPh: "第1格：沿街散步\n旁白：午后散步\n台词：真安静啊\n说话人：actor1\n第2格：在树旁停住",
};
const T_EN = {
  apply: "Apply preset", addP: "+ Panel", delP: "− Panel", addT: "+ Add bubble",
  snap: "snap", grid: "grid", gutter: "gutter", json: "JSON",
  advanced: "Advanced",
  advancedHint: "show/hide the raw layout JSON",
  check: "Check / prompt",
  checkHint: "Check bounds/overlap/length and view/copy the final prompt (read-only)",
  shot: "Shot",
  shotHint: "Optional: prepended to this panel's description at compile time (caption untouched; a leading shot phrase is replaced)",
  exportLayout: "Export layout",
  importLayout: "Import layout",
  layoutIOHint: "Export / import the layout_json file (import is undoable)",
  empty: "layout_json is not valid JSON — fix it in the JSON box.",
  hint: "Click a panel. Multiple bubbles per panel (numbers = reading order). Silent panels may have 0 bubbles. Undo/Redo: Ctrl+Z / Ctrl+Y.",
  panel: "Panel", geom: "geometry", action: "scene", chars: "characters", order: "reading order",
  x: "X", y: "Y", w: "W", h: "H",
  applyScript: "Apply script→panels", seed: "Reset layout",
  missAction: "(missing action)",
  bubbles: "Bubbles", addBubble: "+ Add bubble", delBubble: "Delete selected",
  dupBubble: "Duplicate", noBubble: "(no bubbles / silent panel)",
  syncHelp: "Sync: update existing bubbles in order (keep geom/style); append extras from script; never delete manual extras.",
  undo: "Undo", redo: "Redo",
  undoHint: "Undo/redo layout edits (Ctrl+Z / Ctrl+Y; native text undo while typing in a field)",
  scriptLabel: "Script",
  scriptHint: "Optional. Writes actions and dialogue in reading order without changing geometry or bubble styles.",
  scriptPh: "1: walking down the street\nnarration: Afternoon walk\nspeech: It is quiet.\nspeaker: actor1\n2: stops by a tree",
};

/** Layout descriptions we once shipped in the page_caption default. They describe the
 *  grid, not the scenery, and confuse users who read the field as "what is this for".
 *  Only exact known prefixes are cleared; anything hand-written is left alone. */
const LEGACY_CAPTION_PREFIXES = [
  "Five-panel manga page with uneven panel sizes",
  "Strict 2x2 grid layout, 4 distinct panels",
];

/** Fast client-side checks for canvas marks + toolbar badge (the dialog uses the backend's fuller list). */
function assignPanelIds(L) {
  const seen=new Set();
  let next=Math.max(1,Number(L.next_panel_id)||1);
  for(const p of L.panels){
    if(!Number.isSafeInteger(p.panel_id)||p.panel_id<1||seen.has(p.panel_id))delete p.panel_id;
    else{seen.add(p.panel_id);next=Math.max(next,p.panel_id+1)}
  }
  for(const p of L.panels)if(!p.panel_id)p.panel_id=next++;
  L.next_panel_id=next;
}
function validInset(q) {
  if (!Array.isArray(q) || q.length !== 4 || !q.every(a=>Array.isArray(a) && a.length===2 && a.every(Number.isFinite))) return false;
  const cross = ([x,y],[u,v],[a,b]) => (u-x)*(b-y)-(v-y)*(a-x);
  return q.every((a,i) => {
    const [b,c,d] = [1,2,3].map(k=>q[(i+k)%4]);
    return Math.abs(cross(a,b,c)) >= 1e-6 && !(cross(a,b,c)*cross(a,b,d)<0 && cross(c,d,a)*cross(c,d,b)<0);
  });
}

// Runtime-only bounds for existing bubble, form and viewport helpers.
function bindInset(p) {
  const xs=p.points.map(a=>a[0]), ys=p.points.map(a=>a[1]);
  const x=Math.min(...xs), y=Math.min(...ys);
  for (const [key,value] of Object.entries({x,y,w:Math.max(...xs)-x,h:Math.max(...ys)-y}))
    Object.defineProperty(p,key,{value,configurable:true,enumerable:false});
  return p;
}
function prepareInsets(panels) {
  for (const p of panels) if ('points' in p) {
    p.z ??= 1;
    if (!validInset(p.points) || !Number.isFinite(p.z) || p.z<=0) return false;
    bindInset(p);
  }
  return true;
}
function insetContains(q,x,y) {
  let inside=false;
  q.forEach(([a,b],i)=>{
    const [u,v]=q[(i+1)%4];
    if ((b>y)!==(v>y) && x<a+(u-a)*(y-b)/(v-b)) inside=!inside;
  });
  return inside;
}
function pointSegmentDistance(px,py,ax,ay,bx,by){
  const dx=bx-ax,dy=by-ay,denom=dx*dx+dy*dy;
  if(!denom)return Math.hypot(px-ax,py-ay);
  const t=Math.max(0,Math.min(1,((px-ax)*dx+(py-ay)*dy)/denom));
  return Math.hypot(px-ax-t*dx,py-ay-t*dy);
}
function segmentEntersOpenRect(ax,ay,bx,by,left,top,right,bottom){
  let t0=0,t1=1;
  for(const [p,d,lo,hi] of [[ax,bx-ax,left,right],[ay,by-ay,top,bottom]]){
    if(Math.abs(d)<1e-12){if(!(lo<p&&p<hi))return false;continue;}
    let u=(lo-p)/d,v=(hi-p)/d;if(u>v)[u,v]=[v,u];
    t0=Math.max(t0,u);t1=Math.min(t1,v);if(t0>=t1)return false;
  }
  return t0<t1;
}
function boxInsideInset(t,q,tol=0.01){
  const x=Number(t.x),y=Number(t.y),w=Number(t.w),h=Number(t.h);
  if(![x,y,w,h].every(Number.isFinite)||w<=0||h<=0||!Array.isArray(q)||q.length!==4)return false;
  const x1=x+w,y1=y+h;
  for(const [px,py] of [[x,y],[x1,y],[x,y1],[x1,y1]]){
    if(insetContains(q,px,py))continue;
    let nearest=Infinity;
    for(let i=0;i<4;i++){
      const [ax,ay]=q[i],[bx,by]=q[(i+1)%4];
      nearest=Math.min(nearest,pointSegmentDistance(px,py,ax,ay,bx,by));
    }
    if(nearest>tol)return false;
  }
  // Convex quads only need the corner test. For a concave quad, reject a notch
  // that enters the bubble box even though all four corners are inside.
  const left=x+tol,right=x1-tol,top=y+tol,bottom=y1-tol;
  if(left<right&&top<bottom)for(let i=0;i<4;i++){
    const [ax,ay]=q[i],[bx,by]=q[(i+1)%4];
    if(segmentEntersOpenRect(ax,ay,bx,by,left,top,right,bottom))return false;
  }
  return true;
}
function panelOrder(panels) {
  const z=i=>panels[i].points ? panels[i].z : 0;
  return panels.map((_,i)=>i).sort((a,b)=>z(a)-z(b));
}
function quickLayoutChecks(L, W, H) {
  const badTexts = new Set(), badPanels = new Set(), badTails = new Set();
  if (!L || !Array.isArray(L.panels)) return { badTexts, badPanels, badTails, count: 0 };
  const inside = (t, p) => p.points ? boxInsideInset(t, p.points) : (t.x >= p.x - 0.01 && t.y >= p.y - 0.01 && t.x + t.w <= p.x + p.w + 0.01 && t.y + t.h <= p.y + p.h + 0.01);
  const overlap = (a, b) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
  const panels = L.panels;
  panels.forEach((p, i) => {
    if (p.w <= 0 || p.h <= 0 || p.x < -0.5 || p.y < -0.5 || p.x + p.w > W + 0.5 || p.y + p.h > H + 0.5) badPanels.add(i);
  });
  for (let i = 0; i < panels.length; i++) for (let j = i + 1; j < panels.length; j++) {
    if (panels[i].points || panels[j].points) continue;
    if (overlap(panels[i], panels[j]) > 4) { badPanels.add(i); badPanels.add(j); }
  }
  const texts = [];
  panels.forEach((p, i) => (p.texts || []).forEach((t, j) => {
    texts.push([i, j, t]);
    const out = !inside(t, p) || t.x < -0.5 || t.y < -0.5 || t.x + t.w > W + 0.5 || t.y + t.h > H + 0.5;
    if (out || t.w <= 0 || t.h <= 0) badTexts.add(i + "." + j);
    // A tail tip may leave the bubble box, but not its panel or the page. Warning only.
    if (tailVisible(t)) {
      const tl = resolveTail(t);
      const inPanel = p.points ? insetContains(p.points, tl.x, tl.y)
        : (tl.x >= p.x - 0.01 && tl.y >= p.y - 0.01 && tl.x <= p.x + p.w + 0.01 && tl.y <= p.y + p.h + 0.01);
      const inPage = tl.x >= -0.5 && tl.y >= -0.5 && tl.x <= W + 0.5 && tl.y <= H + 0.5;
      if (!inPanel || !inPage) badTails.add(i + "." + j);
    }
  }));
  for (let a = 0; a < texts.length; a++) for (let b = a + 1; b < texts.length; b++) {
    const [ia, ja, ta] = texts[a], [ib, jb, tb] = texts[b];
    const ar = overlap(ta, tb), small = Math.min(ta.w * ta.h, tb.w * tb.h);
    if (ar > 4 && small > 0 && ar > 0.18 * small) { badTexts.add(ia + "." + ja); badTexts.add(ib + "." + jb); }
  }
  return { badTexts, badPanels, badTails, count: badTexts.size + badPanels.size + badTails.size };
}

const SHOT_OPTIONS = ["", "wide shot", "medium shot", "close-up", "extreme close-up", "over-the-shoulder shot", "from behind", "low angle", "high angle", "dutch angle"];
const SHOT_LABELS_ZH = {
  "": "（不指定）", "wide shot": "全景 wide shot", "medium shot": "中景 medium shot",
  "close-up": "近景/特写 close-up", "extreme close-up": "大特写 extreme close-up",
  "over-the-shoulder shot": "过肩 over-the-shoulder shot", "from behind": "背影 from behind",
  "low angle": "仰拍 low angle", "high angle": "俯拍 high angle", "dutch angle": "倾斜构图 dutch angle",
};

/** Validate an imported layout JSON object (used by tests + the import button). */
function validateLayoutObject(obj) {
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) return { ok: false, error: "布局文件不是 JSON 对象 / not a JSON object" };
  if (!Array.isArray(obj.panels)) return { ok: false, error: "布局文件缺少 panels 数组 / missing a panels array" };
  const num = (v) => (typeof v === "number" ? v : (typeof v === "string" && v.trim() !== "" ? Number(v) : NaN));
  for (const p of obj.panels) {
    if (!p || typeof p !== "object" || Array.isArray(p)) return { ok: false, error: "panels 里有无效项 / invalid panel entry" };
    const isInset = "points" in p;
    if (isInset) {
      // Insets serialize only points + z. x/y/w/h are runtime-only bounds added
      // by prepareInsets, so exported inset layouts must not require them here.
      if (!prepareInsets([p])) return {ok:false,error:"四个顶点不能自交或重合，层级须为正数"};
    } else {
      const geo = {};
      for (const k of ["x", "y", "w", "h"]) {
        const v = num(p[k]);
        if (!Number.isFinite(v)) return { ok: false, error: `panels 里有无效几何字段 ${k} / invalid panel ${k}` };
        geo[k] = v;
      }
      if (geo.w <= 0 || geo.h <= 0) return { ok: false, error: "面板宽高必须 > 0 / panel w/h must be > 0" };
      for (const k of ["x", "y", "w", "h"]) p[k] = geo[k];
    }
    if (p.texts != null && !Array.isArray(p.texts)) return { ok: false, error: "panels[].texts 必须是数组 / texts must be an array" };
    for (const t of p.texts || []) {
      if (!t || typeof t !== "object" || Array.isArray(t)) return { ok: false, error: "texts 里有无效项 / invalid text entry" };
      for (const k of ["x", "y", "w", "h"]) {
        const v = num(t[k]);
        if (!Number.isFinite(v) || ((k === "w" || k === "h") && v < 0)) return { ok: false, error: `texts 里有无效几何字段 ${k} / invalid text ${k}` };
        t[k] = v;
      }
      if (t.tail !== undefined) {
        const tl = t.tail;
        if (!tl || typeof tl !== "object" || Array.isArray(tl)) return { ok: false, error: "texts[].tail 必须是对象 / tail must be an object" };
        for (const k of ["x", "y"]) {
          const v = num(tl[k]);
          if (!Number.isFinite(v)) return { ok: false, error: `tail 里有无效几何字段 ${k} / invalid tail ${k}` };
          tl[k] = v;
        }
        if (tl.side !== undefined && !TAIL_SIDES.includes(tl.side)) return { ok: false, error: "tail.side 必须是 auto/left/right/top/bottom / invalid tail side" };
        if (tl.enabled !== undefined && typeof tl.enabled !== "boolean") return { ok: false, error: "tail.enabled 必须是布尔值 / tail.enabled must be boolean" };
        if (tl.w !== undefined) {
          const v = num(tl.w);
          if (!Number.isFinite(v)) return { ok: false, error: "tail.w 必须是数字 / invalid tail w" };
          tl.w = v;
        }
      }
    }
  }
  return { ok: true, layout: obj };
}
function clearLegacyLayoutCaption(node) {
  const w = node?.widgets?.find(x => x.name === "page_caption" || x.name === "page_story");
  if (!w || typeof w.value !== "string") return false;
  const v = w.value.trim();
  if (!v) return false;
  if (!LEGACY_CAPTION_PREFIXES.some(p => v.startsWith(p))) return false;
  w.value = "";
  try { w.callback?.(""); } catch (_) {}
  console.info("[MOSS layout] cleared a layout description that had been saved into 整体风景");
  return true;
}

/** Layout editor undo/redo stack. Snapshot the JSON string *before* a mutation. */
function createLayoutHistory(limit = 40) {
  const past = [];
  const future = [];
  return {
    limit,
    snapshot(stateStr) {
      if (typeof stateStr !== "string") return;
      if (past.length && past[past.length - 1] === stateStr) return;
      past.push(stateStr);
      if (past.length > limit) past.shift();
      future.length = 0;
    },
    undo(currentStr) {
      if (!past.length) return null;
      future.push(currentStr);
      return past.pop();
    },
    redo(currentStr) {
      if (!future.length) return null;
      past.push(currentStr);
      if (past.length > limit) past.shift();
      return future.pop();
    },
    canUndo() { return past.length > 0; },
    canRedo() { return future.length > 0; },
    sizes() { return { past: past.length, future: future.length }; },
    reset() { past.length = 0; future.length = 0; },
  };
}

const KINDS = ["speech", "thought", "shout", "narration", "sfx"];
const KIND_ZH = {
  speech: "对话", thought: "想法/心声", shout: "喊叫",
  narration: "地点/旁白", sfx: "音效",
};
const STYLES = ["rect", "oval", "cloud", "jagged", "plain"];
const STYLE_ZH = {
  rect: "矩形旁白框", oval: "椭圆对话泡", cloud: "云朵想法泡",
  jagged: "爆炸喊叫泡", plain: "无框文字",
};
const KIND_DEFAULT_STYLE = {
  narration: "rect", speech: "oval", thought: "cloud", shout: "jagged", sfx: "plain",
};
function resolveStyle(t) {
  const s = (t && t.style) || "";
  if (STYLES.includes(s)) return s;
  return KIND_DEFAULT_STYLE[t?.kind || "speech"] || "oval";
}

/* ---- bubble tails (P1) -------------------------------------------------
 * `tail` is optional and tri-state:
 *   no tail field          -> legacy bubble, nothing changes anywhere
 *   tail.enabled !== false -> drawn on the canvas, direction phrase in the prompt
 *   tail.enabled === false -> coordinates kept for later, nothing drawn
 * tail.x / tail.y are page coordinates (same space as the bubble box). tail.w is a
 * ratio of the bubble's short side, so a page resize never needs to rescale it. */
const TAIL_SIDES = ["auto", "left", "right", "top", "bottom"];
const TAIL_SIDE_ZH = { auto: "自动", left: "左", right: "右", top: "上", bottom: "下" };
const TAIL_W_DEFAULT = 0.22, TAIL_W_MIN = 0.06, TAIL_W_MAX = 0.6;
/* Root half-width never drops below this share of the tail length, so a long tail on a
 * small bubble cannot degenerate into a needle. Capped by the bubble's short side. */
const TAIL_MIN_ASPECT = 0.18;
/* Below this anchor->tip distance (page px) the triangle has no area worth stroking. */
const TAIL_MIN_LEN = 0.5;
const TAIL_DIRS = ["right", "lower-right", "bottom", "lower-left", "left", "upper-left", "top", "upper-right"];
const TAIL_FILL = {
  rect: "rgba(255,240,180,.55)", oval: "rgba(200,230,255,.5)",
  cloud: "rgba(230,220,255,.55)", jagged: "rgba(255,200,200,.55)",
};
const TAIL_STROKE = { rect: "#b8860b", oval: "#1d6fdc", cloud: "#6a5acd", jagged: "#c22" };

/** Normalized tail record (never mutates the bubble), or null when there is no usable tail. */
function resolveTail(t) {
  const raw = t && t.tail;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  // Numbers and numeric strings only: null / true / {} must not silently become 0.
  const fin = v => (typeof v === "number" || (typeof v === "string" && v.trim() !== "")) ? Number(v) : NaN;
  const x = fin(raw.x), y = fin(raw.y);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  let w = fin(raw.w);
  if (!Number.isFinite(w)) w = TAIL_W_DEFAULT;
  return {
    x, y,
    side: TAIL_SIDES.includes(raw.side) ? raw.side : "auto",
    w: Math.min(TAIL_W_MAX, Math.max(TAIL_W_MIN, w)),
    enabled: raw.enabled !== false,
  };
}

/** True when the bubble explicitly carries a tail object — enabled or not, valid or not.
 *  Any explicit tail suppresses the legacy hard-coded default tail / thought dots. */
function hasExplicitTail(t) {
  const raw = t && t.tail;
  return !!raw && typeof raw === "object" && !Array.isArray(raw);
}

/** Tip + two root points in page coordinates, or null when the tail cannot be drawn. */
function tailGeometry(t, tail, style) {
  const tl = tail && typeof tail === "object" && Number.isFinite(tail.x) && Number.isFinite(tail.y) ? tail : resolveTail(t);
  if (!t || !tl) return null;
  const rx = t.w / 2, ry = t.h / 2;
  if (!(rx > 0) || !(ry > 0)) return null;
  const cx = t.x + rx, cy = t.y + ry;
  const st = style || resolveStyle(t);
  const boxy = st === "rect" || st === "plain";
  let ax, ay;
  if (tl.side === "left") { ax = t.x; ay = cy; }
  else if (tl.side === "right") { ax = t.x + t.w; ay = cy; }
  else if (tl.side === "top") { ax = cx; ay = t.y; }
  else if (tl.side === "bottom") { ax = cx; ay = t.y + t.h; }
  else {
    const dx = tl.x - cx, dy = tl.y - cy;
    if (Math.abs(dx) < 1e-6 && Math.abs(dy) < 1e-6) return null;
    const k = boxy
      ? Math.min(rx / Math.max(Math.abs(dx), 1e-9), ry / Math.max(Math.abs(dy), 1e-9))
      : 1 / Math.sqrt((dx / rx) ** 2 + (dy / ry) ** 2);
    ax = cx + dx * k; ay = cy + dy * k;
  }
  // The root always spreads perpendicular to anchor -> tip (not along the forced edge),
  // so an off-axis tip can no longer flatten the tail into a sliver.
  const dx = tl.x - ax, dy = tl.y - ay;
  const dist = Math.hypot(dx, dy);
  const maxHalf = Math.min(rx, ry) * TAIL_W_MAX / 2;
  const half = Math.max(3, Math.min(rx, ry) * tl.w / 2, Math.min(dist * TAIL_MIN_ASPECT, maxHalf));
  let nx, ny;
  if (dist > 1e-6) { nx = -dy / dist; ny = dx / dist; }
  else if (tl.side === "left" || tl.side === "right") { nx = 0; ny = 1; }
  else { nx = 1; ny = 0; }
  // Tip dragged exactly onto the anchor: keep the handle, but the canvas skips the flat line.
  const degenerate = dist < TAIL_MIN_LEN;
  return { tip: [tl.x, tl.y], anchor: [ax, ay], a: [ax + nx * half, ay + ny * half], b: [ax - nx * half, ay - ny * half], side: tl.side, dist, degenerate };
}

/** Eight-way direction word for the prompt compiler (page y grows downward). */
function tailDirection(t, tail) {
  const tl = tail || resolveTail(t);
  if (!t || !tl) return null;
  const ang = Math.atan2(tl.y - (t.y + t.h / 2), tl.x - (t.x + t.w / 2));
  return TAIL_DIRS[((Math.round(ang / (Math.PI / 4)) % 8) + 8) % 8];
}

/** Framed styles only: plain lettering has no frame for a tail to attach to. */
function tailVisible(t) {
  const tl = resolveTail(t);
  return !!tl && tl.enabled && resolveStyle(t) !== "plain";
}

/** Translate a bubble's tail tip by (dx, dy). Never creates or removes the field:
 *  tail-less bubbles and malformed tails are left exactly as they are. */
function shiftBubbleTail(t, dx, dy) {
  if (!t || !t.tail || typeof t.tail !== "object" || Array.isArray(t.tail)) return t;
  if (!Number.isFinite(dx) || !Number.isFinite(dy)) return t;
  const tl = resolveTail(t);
  if (!tl) return t;
  t.tail.x = tl.x + dx; t.tail.y = tl.y + dy;
  return t;
}

/** Default tip for a freshly enabled tail: the roomiest side of the bubble inside its panel. */
function defaultTailTip(t, p) {
  const cx = t.x + t.w / 2, cy = t.y + t.h / 2, out = 28;
  const room = p
    ? { bottom: p.y + p.h - (t.y + t.h), top: t.y - p.y, right: p.x + p.w - (t.x + t.w), left: t.x - p.x }
    : { bottom: 1, top: 0, right: 0, left: 0 };
  const side = ["bottom", "top", "right", "left"].reduce((a, b) => (room[b] > room[a] ? b : a));
  if (side === "top") return { x: Math.round(cx), y: Math.round(t.y - out) };
  if (side === "right") return { x: Math.round(t.x + t.w + out), y: Math.round(cy) };
  if (side === "left") return { x: Math.round(t.x - out), y: Math.round(cy) };
  return { x: Math.round(cx), y: Math.round(t.y + t.h + out) };
}

function presetRects(name, W, H, g) {
  const R = [];
  const rows = (fracs, colsPerRow) => {
    const avail = H - g * (fracs.length + 1); let y = g;
    fracs.forEach((f, ri) => {
      const h = Math.round(avail * f), n = colsPerRow[ri], cw = (W - g * (n + 1)) / n;
      for (let c = 0; c < n; c++) R.push({ x: Math.round(g + c * (cw + g)), y, w: Math.round(cw), h });
      y += h + g;
    });
  };
  if (name === "4-koma vertical" || name === "四格竖排") rows([.25, .25, .25, .25], [1, 1, 1, 1]);
  else if (name === "2x2" || name === "四格均分") rows([.5, .5], [2, 2]);
  else if (name === "3-row 5-panel" || name === "三行五格") rows([.29, .32, .39], [1, 2, 2]);
  else if (name === "6-panel" || name === "六格") rows([1 / 3, 1 / 3, 1 / 3], [2, 2, 2]);
  else if (name === "splash + 2 insets" || name === "大图+两小格") {
    R.push({ x: g, y: g, w: W - 2 * g, h: H - 2 * g });
    const iw = Math.round(W * 0.38), ih = Math.round(H * 0.22);
    R.push({ x: W - g * 3 - iw, y: g * 3, w: iw, h: ih });
    R.push({ x: g * 3, y: H - g * 3 - ih, w: iw, h: ih });
  } else if (name === "开门五格") {
    // matches chinese_script PRESET 5格_开门祈祷 at 896x1280
    const sx = W / 896, sy = H / 1280;
    [[20, 20, 856, 380], [20, 420, 420, 420], [456, 420, 420, 420], [20, 860, 560, 400], [600, 860, 276, 400]]
      .forEach(([x, y, w, h]) => R.push({ x: Math.round(x * sx), y: Math.round(y * sy), w: Math.round(w * sx), h: Math.round(h * sy) }));
  }
  return R;
}

/** Lightweight Chinese script parser — multi-bubble per panel.
 * Repeated 台词/旁白/想法/音效 lines append bubbles; 说话人 applies to the last bubble.
 * Returns panels: {index, action, bubbles:[{text,kind,speaker}], text,kind,speaker} (first bubble mirrored for compat).
 */
function parseChineseScript(script) {
  const lines = String(script || "").replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n").map(s => s.trim());
  const panels = [];
  let cur = null;
  const kindMap = { 旁白: "narration", 说明: "narration", 台词: "speech", 对话: "speech", 想法: "thought", 心声: "thought", 音效: "sfx", 拟声: "sfx", 喊: "shout" };
  const head = /^(?:第\s*)?(\d+)\s*(?:格|panel)?\s*[:：]\s*(.+)$/i;
  const head2 = /^(\d+)\s*[\.．、\)]\s*(.+)$/;
  const inline = /^(.*?)(?:\s*[，,]\s*|\s+)(台词|对话|旁白|想法|音效)\s*[:：]\s*(.+)$/;
  const kv = /^(台词|对话|旁白|想法|音效|种类|类型|说话人|speaker|kind|样式|style)\s*[:：]\s*(.+)$/i;
  const flush = () => {
    if (!cur) return;
    const bubbles = cur.bubbles || [];
    const has = bubbles.length || String(cur.action || "").trim();
    if (!has) { cur = null; return; }
    if (bubbles.length) {
      cur.text = bubbles[0].text || "";
      cur.kind = bubbles[0].kind || "speech";
      cur.speaker = bubbles[0].speaker || "";
    }
    panels.push(cur);
    cur = null;
  };
  const pushBubble = (text, kind, speaker) => {
    if (!cur) return;
    cur.bubbles = cur.bubbles || [];
    cur.bubbles.push({ text: String(text || "").trim(), kind: kind || "speech", speaker: speaker || "" });
  };
  for (const raw of lines) {
    if (!raw || raw.startsWith("#") || raw.startsWith("//")) continue;
    if (/^(角色|人物|场景|地点|风格)\s*[:：]/.test(raw)) continue;
    let m = raw.match(head) || raw.match(head2);
    if (m) {
      flush();
      let rest = m[2].trim(), action = rest, firstText = "", firstKind = "speech";
      if (rest.includes("｜") || (rest.split("|").length === 2 && !rest.includes("||"))) {
        const parts = rest.split(/[｜|]/);
        action = parts[0].trim(); firstText = (parts[1] || "").trim();
      } else {
        const im = rest.match(inline);
        if (im) { action = im[1].trim().replace(/[，,]$/, ""); firstText = im[3].trim(); firstKind = kindMap[im[2]] || "speech"; }
      }
      cur = { index: Number(m[1]), action, bubbles: [], text: "", kind: "speech", speaker: "" };
      if (firstText) pushBubble(firstText, firstKind, "");
      continue;
    }
    const km = raw.match(kv);
    if (km && cur) {
      const key = km[1], val = km[2].trim();
      const keyL = key.toLowerCase();
      if (key === "台词" || key === "对话" || key === "旁白" || key === "想法" || key === "音效") {
        const kind = kindMap[key] || "speech";
        pushBubble(val, kind, "");
      } else if (key === "种类" || key === "类型" || keyL === "kind") {
        const kind = kindMap[val] || val || "speech";
        if (cur.bubbles && cur.bubbles.length) cur.bubbles[cur.bubbles.length - 1].kind = kind;
        else cur.kind = kind;
      } else if (key === "说话人" || keyL === "speaker") {
        if (cur.bubbles && cur.bubbles.length) cur.bubbles[cur.bubbles.length - 1].speaker = val;
        else cur.speaker = val;
      } else if (key === "样式" || keyL === "style") {
        if (cur.bubbles && cur.bubbles.length) cur.bubbles[cur.bubbles.length - 1].style = val;
      }
      continue;
    }
    if (cur && raw) cur.action = ((cur.action || "") + " " + raw).trim();
  }
  flush();
  panels.sort((a, b) => a.index - b.index);
  return panels;
}

function defaultBubbleGeom(p, index) {
  const gap = 8;
  const w = Math.min(220, Math.max(80, p.w - 16));
  const h = 70;
  const x = p.x + 8 + (index % 2) * 12;
  const y = p.y + 8 + index * (h + gap);
  return { x, y, w, h };
}

/** Non-destructive script→layout merge for one panel's texts[].
 * - Update action separately (caller).
 * - For i < scriptBubbles: update text/kind/speaker; keep x,y,w,h,style if present.
 * - If script has more: append with default geom.
 * - If layout has more: KEEP extras (never delete).
 */
function mergeScriptBubblesIntoPanel(p, scriptBubbles) {
  p.texts = p.texts || [];
  const bubbles = scriptBubbles || [];
  const prevLen = p.texts.length;
  for (let i = 0; i < bubbles.length; i++) {
    const b = bubbles[i];
    if (!b || !String(b.text || "").trim()) continue;
    if (i < p.texts.length) {
      const t = p.texts[i];
      t.text = b.text;
      if (b.kind) t.kind = b.kind;
      if (b.speaker != null && b.speaker !== "") t.speaker = b.speaker;
      if (b.style && STYLES.includes(b.style)) t.style = b.style;
      else if (!t.style) t.style = KIND_DEFAULT_STYLE[t.kind || "speech"] || "oval";
    } else {
      const g = defaultBubbleGeom(p, i);
      const t = {
        text: b.text, kind: b.kind || "speech",
        style: b.style || KIND_DEFAULT_STYLE[b.kind || "speech"] || "oval",
        speaker: b.speaker || "", caption: "",
        x: g.x, y: g.y, w: g.w, h: g.h,
      };
      t.w = Math.min(t.w, p.w); t.h = Math.min(t.h, p.h);
      t.x = Math.min(Math.max(t.x, p.x), p.x + p.w - t.w);
      t.y = Math.min(Math.max(t.y, p.y), p.y + p.h - t.h);
      p.texts.push(t);
    }
  }
  return { scriptN: bubbles.length, total: p.texts.length, keptExtra: Math.max(0, prevLen - bubbles.length), appended: Math.max(0, p.texts.length - prevLen) };
}


/** Keep one bubble fully inside its panel; shrink only if the panel is smaller. */
function clampBubbleIntoPanel(t, p, pad = 0) {
  const ox = Number(t.x) || 0, oy = Number(t.y) || 0;
  const maxW = Math.max(16, p.w - pad * 2);
  const maxH = Math.max(16, p.h - pad * 2);
  t.w = Math.round(Math.max(16, Math.min(Number(t.w) || maxW, maxW)));
  t.h = Math.round(Math.max(16, Math.min(Number(t.h) || maxH, maxH)));
  t.x = Math.round(Math.min(Math.max(Number(t.x) || 0, p.x + pad), p.x + p.w - pad - t.w));
  t.y = Math.round(Math.min(Math.max(Number(t.y) || 0, p.y + pad), p.y + p.h - pad - t.h));
  shiftBubbleTail(t, t.x - ox, t.y - oy);
  return t;
}

function bubblesOverlap(a, b, tol = 1) {
  return a.x < b.x + b.w - tol && b.x < a.x + a.w - tol && a.y < b.y + b.h - tol && b.y < a.y + a.h - tol;
}

/** Reading-order layout for a panel's bubbles.
 *  Always clamps every bubble into the panel; re-flows (left→right, wrap down)
 *  only when bubbles actually overlap or were pushed out of bounds, so hand-placed
 *  layouts are left alone. Never returns a bubble outside the panel.
 */
function repackBubblesInPanel(p, opts = {}) {
  const texts = (p?.texts || []).filter(t => t && typeof t === "object");
  if (!texts.length) return { mode: "none", packed: 0 };
  const pad = opts.pad != null ? opts.pad : 8;
  const gap = opts.gap != null ? opts.gap : 6;
  for (const t of texts) clampBubbleIntoPanel(t, p, pad);

  let overlapped = false;
  for (let i = 0; i < texts.length && !overlapped; i++) {
    for (let j = i + 1; j < texts.length; j++) {
      if (bubblesOverlap(texts[i], texts[j])) { overlapped = true; break; }
    }
  }
  if (!overlapped) return { mode: "clamped", packed: 0 };

  const minX = p.x + pad, minY = p.y + pad;
  const maxX = p.x + p.w - pad, maxY = p.y + p.h - pad;
  const availW = Math.max(16, maxX - minX);
  const availH = Math.max(16, maxY - minY);
  const flow = (scaleH) => {
    const out = [];
    let cx = minX, cy = minY, rowH = 0;
    for (const t of texts) {
      const w = Math.min(t.w, availW);
      const h = Math.max(16, Math.round(t.h * scaleH));
      if (cx > minX && cx + w > maxX) { cx = minX; cy += rowH + gap; rowH = 0; }
      if (cy + h > maxY) return null;
      out.push({ t, x: cx, y: cy, w, h });
      cx += w + gap; rowH = Math.max(rowH, h);
    }
    return out;
  };
  let placed = null;
  for (let s = 1; s >= 0.3 && !placed; s -= 0.1) placed = flow(s);
  if (!placed) {
    // Last resort: equal vertical slots, one bubble per slot.
    const n = texts.length;
    const slot = Math.max(16, Math.floor((availH - gap * (n - 1)) / n));
    placed = texts.map((t, i) => ({ t, x: minX, y: minY + i * (slot + gap), w: Math.min(t.w, availW), h: slot }));
  }
  for (const q of placed) {
    const ox = q.t.x, oy = q.t.y;
    q.t.x = q.x; q.t.y = q.y; q.t.w = q.w; q.t.h = q.h;
    shiftBubbleTail(q.t, q.x - ox, q.y - oy);
  }
  return { mode: "packed", packed: placed.length };
}

// Stable persisted identity: display/read-order indices are not deletion targets.
let bubbleIdCounter = 0;
function ensureBubbleIds(panels) {
  const used = new Set();
  for (const p of panels || []) for (const t of p.texts || []) {
    if (typeof t._moss_bubble_id !== "string" || !t._moss_bubble_id || used.has(t._moss_bubble_id)) {
      do { t._moss_bubble_id = "moss-bubble-" + Date.now().toString(36) + "-" + (++bubbleIdCounter); } while (used.has(t._moss_bubble_id));
    }
    used.add(t._moss_bubble_id);
  }
}
function deleteBubbleById(panel, targetId, selectedId) {
  const texts = panel?.texts || [];
  const index = texts.findIndex(t => t._moss_bubble_id === targetId);
  if (!targetId || index < 0) return { deleted: false, selectedId: texts.some(t=>t._moss_bubble_id===selectedId) ? selectedId : null };
  texts.splice(index, 1);
  const keep = selectedId !== targetId && texts.some(t=>t._moss_bubble_id===selectedId);
  return { deleted: true, selectedId: keep ? selectedId : (texts[Math.min(index,texts.length-1)]?._moss_bubble_id || null) };
}

function setup(node, opts = {}) {
  const zh = !!opts.zh;
  const isCnScriptNode = node.comfyClass === NODE_ZH || node.type === NODE_ZH;
  const jw = node.widgets?.find(w => w.name === "layout_json");
  if (!jw) return;
  clearLegacyLayoutCaption(node);
  const ww = () => node.widgets.find(w => w.name === "width")?.value || 896;
  const hw = () => node.widgets.find(w => w.name === "height")?.value || 1280;
  const scriptW = () => node.widgets?.find(w => w.name === "script");
  let L = null, sel = -1, selT = -1, lastStr = null, drag = null, showJson = false;
  let selectedBubbleId = null;
  const setSel = (i, opts = {}) => {
    sel = i;
    if (i >= 0 && opts.emit !== false) queueMicrotask(()=>emitPanelSelected(i + 1, "layout-editor",node));
  };
  const hist = createLayoutHistory(40);
  let preDrag = null;
  const snapshot = () => { if (L) hist.snapshot(JSON.stringify(L)); };
  let refreshHistBtns = () => {};
  let applyHistoryState = () => false;
  let undoLayout = () => {};
  let redoLayout = () => {};
  const chooseBubble = (p, t) => { ensureBubbleIds(L?.panels); selectedBubbleId = t?._moss_bubble_id || null; selT = t ? (p?.texts || []).findIndex(q=>q._moss_bubble_id===selectedBubbleId) : -1; };
  const syncBubbleIndex = p => { selT = selectedBubbleId ? (p?.texts || []).findIndex(t=>t._moss_bubble_id===selectedBubbleId) : -1; };
  const removeBubble = id => {
    const p = L?.panels?.[sel]; if (!p) return;
    snapshot();
    const result = deleteBubbleById(p,id,selectedBubbleId);
    if (!result.deleted) return;
    selectedBubbleId=result.selectedId; syncBubbleIndex(p); save(); renderForm(); draw(); refreshHistBtns();
  };

  const T = zh ? T_ZH : T_EN;

  const load = () => {
    try { L = JSON.parse(jw.value || "{}"); } catch (e) { return false; }
    if (!L || typeof L !== "object") return false;
    L.panels = L.panels || []; ensureBubbleIds(L.panels); L.schema_version ??= 1; L.version ??= 1; L.gutter ??= 16; L.grid ??= 8; L.snap ??= true; L.background ??= true;
    const W = ww(), H = hw();
    if (!prepareInsets(L.panels)) return false;
    if(!isCnScriptNode)assignPanelIds(L);
    if (!L.page_w) L.page_w = L.width || W;
    if (!L.page_h) L.page_h = L.height || H;
    if (L.page_w && L.page_h && (L.page_w !== W || L.page_h !== H)) {
      const sx = W / L.page_w, sy = H / L.page_h;
      for (const p of L.panels) {
        if (p.points) {
          p.points = p.points.map(([x,y])=>[x*sx,y*sy]); bindInset(p);
        } else { p.x *= sx; p.y *= sy; p.w *= sx; p.h *= sy; }
        for (const t of p.texts || []) {
          t.x *= sx; t.y *= sy; t.w *= sx; t.h *= sy;
          // Tail tips are page coordinates too; tail.w is a ratio and must not scale.
          const tl = resolveTail(t);
          if (tl && t.tail && typeof t.tail === "object" && !Array.isArray(t.tail)) { t.tail.x = tl.x * sx; t.tail.y = tl.y * sy; }
        }
      }
      L.page_w = W; L.page_h = H; roundAll(); save();
    }
    lastStr = jw.value;
    try { writeScriptBoxFromLayout(); } catch (_) {}
    return true;
  };
  const roundAll = () => {
    for (const p of L.panels) {
      if (!p.points) ["x","y","w","h"].forEach(k => p[k] = Math.round(p[k]));
      for (const t of p.texts || []) {
        ["x","y","w","h"].forEach(k => t[k] = Math.round(t[k]));
        const tl = resolveTail(t);
        if (tl && t.tail && typeof t.tail === "object" && !Array.isArray(t.tail)) { t.tail.x = Math.round(tl.x); t.tail.y = Math.round(tl.y); }
      }
    }
  };
  const save = () => { if(!isCnScriptNode)assignPanelIds(L); ensureBubbleIds(L.panels); L.page_w = ww(); L.page_h = hw(); jw.value = JSON.stringify(L, null, 1); lastStr = jw.value; jw.callback?.(jw.value); app.graph?.setDirtyCanvas(true, true); };

  const widgetValueOf = (name) => { const w = node.widgets?.find(x => x.name === name); return w ? w.value : undefined; };
  let previewBusy = false;
  const openLayoutPreview = async () => {
    if (previewBusy) return;
    previewBusy = true;
    try {
    const ui = window.MOSS_PREVIEW_UI;
    const title = zh ? "布局检查 / 提示词预览" : "Layout checks / prompt preview";
    const fail = (msg) => {
      if (ui) ui.open({ title, tabs: [], warnings: [], error: msg });
      else alert(msg);
    };
    if (!L && !load()) { fail(zh ? "layout_json 无效，无法预览。" : "layout_json is invalid; cannot preview."); return; }
    if (L) { ensureBubbleIds(L.panels); L.page_w = ww(); L.page_h = hw(); }
    const payload = {
      layout_json: JSON.stringify(L, null, 1), width: ww(), height: hw(),
      characters: widgetValueOf("characters") ?? "",
      style_meta: widgetValueOf("style_meta") ?? "",
      page_caption: widgetValueOf("page_caption") ?? widgetValueOf("page_story") ?? "",
      structured: false,
    };
    try {
      const r = await fetch("/moss_manga/preview", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
      const data = await r.json().catch(() => null);
      if (!data) throw new Error("HTTP " + r.status);
      if (!ui) { alert(data.success ? data.prompt : (data.error || "预览失败")); return; }
      const tabs = data.success ? [{ label: zh ? "布局提示词" : "Layout prompt", text: data.prompt || "" }] : [];
      ui.open({ title, tabs, stats: data.stats || null, warnings: data.warnings || [], error: data.success ? null : (data.error || "预览失败") });
    } catch (e) {
      fail((zh ? "无法连接预览接口：" : "Preview endpoint unavailable: ") + e.message + (zh ? "（后端可能尚未重启/加载新路由）" : " (backend may need a restart to load new routes)"));
    }
    } finally {
      previewBusy = false;
    }
  };

  const downloadLayoutFile = () => {
    if (!L && !load()) return;
    save();
    const blob = new Blob([jw.value], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "moss_layout_" + new Date().toISOString().slice(0, 10) + ".json";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  const importLayoutFile = () => {
    const inp = document.createElement("input");
    inp.type = "file"; inp.accept = ".json,application/json"; inp.style.display = "none"; inp.dataset.mossLayoutImport = "1";
    inp.onchange = () => {
      const f = inp.files?.[0]; inp.remove();
      if (!f) return;
      if (f.size > 2 * 1024 * 1024) { alert(zh ? "导入布局失败：文件超过 2MB" : "Import failed: file is larger than 2MB"); return; }
      const rd = new FileReader();
      rd.onload = () => {
        let parsed = null;
        try { parsed = JSON.parse(String(rd.result || "")); } catch (_) {}
        const res = validateLayoutObject(parsed);
        if (!res.ok) { alert((zh ? "导入布局失败：" : "Import failed: ") + res.error); return; }
        const before = jw.value;
        jw.value = JSON.stringify(res.layout, null, 1);
        lastStr = null;
        if (!load()) { jw.value = before; lastStr = before; alert(zh ? "导入布局失败：layout_json 无法加载" : "Import failed: could not load layout_json"); return; }
        hist.snapshot(before);
        if (sel >= L.panels.length) { sel = -1; selT = -1; selectedBubbleId = null; }
        save(); renderForm(); draw(); refreshHistBtns(); fit();
      };
      rd.readAsText(f);
    };
    inp.addEventListener("cancel", () => inp.remove());
    document.body.appendChild(inp);
    inp.click();
  };

  const seedIfEmpty = () => {
    let empty = false;
    try { const o = JSON.parse(jw.value || "null"); empty = !o || !Array.isArray(o.panels) || o.panels.length === 0; }
    catch (e) { empty = true; }
    if (!empty) return;
    const W = ww(), H = hw(), g = 16;
    const name = zh ? "开门五格" : "3-row 5-panel";
    const rects = presetRects(name, W, H, g);
    L = { version: 1, schema_version: 1, page_w: W, page_h: H, gutter: g, snap: true, grid: 8, background: true,
      panels: rects.map(r => ({ ...r, caption: "", characters: "", texts: [] })) };
    roundAll(); save();
  };

  // ---- DOM ----
  const root = document.createElement("div");
  root.className = "moss-layout-editor";
  root.style.cssText = "display:flex;flex-direction:column;gap:4px;font:12px sans-serif;color:#ddd;width:100%;max-width:100%;min-width:0;height:100%;box-sizing:border-box;overflow-x:hidden;overflow-y:auto";
  const bar = document.createElement("div"); bar.style.cssText = "display:flex;flex-wrap:wrap;gap:4px;align-items:center;width:100%;max-width:100%;box-sizing:border-box";
  const mk = (tag, props = {}, style = "") => { const e = document.createElement(tag); Object.assign(e, props); e.style.cssText = "background:#222;color:#ddd;border:1px solid #555;border-radius:3px;padding:1px 4px;font-size:12px;" + style; return e; };
  const presetNames = zh ? PRESET_NAMES_ZH : PRESET_NAMES_EN;
  const presetSel = mk("select"); presetNames.forEach(n => presetSel.add(new Option(n, n)));
  const bPreset = mk("button", { textContent: T.apply });
  const bAdd = mk("button", { textContent: T.addP });
  const bInset = mk("button", {textContent:zh?"+ 添加异形格":"+ Add inset"});
  const layerPick = mk("select", {title:"选择被遮挡的分格"});
  const bDel = mk("button", { textContent: T.delP });
  const bText = mk("button", { textContent: T.addT });
  const snapCb = mk("input", { type: "checkbox" }, "width:auto");
  const gridIn = mk("input", { type: "number", min: 1, max: 128, title: "grid px" }, "width:44px");
  const gutIn = mk("input", { type: "number", min: 0, max: 128, title: "gutter px" }, "width:44px");
  const bJson = mk("button", { textContent: T.advanced + "▼", title: T.advancedHint });
  const bCheck = mk("button", { textContent: T.check, title: T.checkHint });
  const bExport = mk("button", { textContent: T.exportLayout, title: T.layoutIOHint });
  const bImport = mk("button", { textContent: T.importLayout, title: T.layoutIOHint });
  const bAdvanced = bJson;
  const bScript = mk("button", { textContent: T.applyScript, title: T.scriptHint || T.syncHelp });
  const lab = t => { const s = document.createElement("span"); s.textContent = t; return s; };
  const buildBanner = document.createElement("div");
  buildBanner.className = "moss-layout-build";
  buildBanner.textContent = "MOSS layout " + BUILD_ID;
  buildBanner.title = "If you do not see this yellow chip, the browser is not running the updated extension JS.";
  buildBanner.style.cssText = "background:#6b4e00;color:#ffe08a;padding:2px 6px;font:11px ui-monospace,monospace;border-radius:3px;white-space:nowrap;";
  const bUndo = mk("button", { textContent: T.undo, title: T.undoHint });
  const bRedo = mk("button", { textContent: T.redo, title: T.undoHint });
  refreshHistBtns = () => { bUndo.disabled = !hist.canUndo(); bRedo.disabled = !hist.canRedo(); };
  bar.append(buildBanner, presetSel, bPreset, bAdd, bDel, bText, bUndo, bRedo, lab(T.snap), snapCb, lab(T.grid), gridIn, lab(T.gutter), gutIn);
  if (!isCnScriptNode) {
    bar.insertBefore(bInset,bDel); bar.append(layerPick);
    layerPick.onchange=()=>{ setSel(Number(layerPick.value)); selectedBubbleId=null; selT=-1; renderForm(); draw(); };
  }
  if (!isCnScriptNode) { bCheck.onclick = () => { void openLayoutPreview(); }; bar.append(bCheck); }
  bExport.onclick = downloadLayoutFile;
  bImport.onclick = importLayoutFile;
  bar.append(bExport, bImport);
  bar.append(bJson);
  if (zh || scriptW()) bar.append(bScript);
  const cv = document.createElement("canvas"); cv.style.cssText = "background:#555;cursor:crosshair;align-self:center;flex:0 0 auto;max-width:100%;height:auto;touch-action:none";
  const form = document.createElement("div"); form.style.cssText = "overflow:auto;flex:1 1 auto;min-height:80px;max-width:100%;border-top:1px solid #444;padding-top:3px;box-sizing:border-box";
  const scriptPane = document.createElement("div");
  scriptPane.style.cssText = "display:flex;flex-direction:column;gap:3px;width:100%;max-width:100%;box-sizing:border-box";
  const scriptHead = document.createElement("div");
  scriptHead.style.cssText = "display:flex;align-items:center;gap:6px;flex-wrap:wrap";
  const scriptLab = document.createElement("span");
  scriptLab.textContent = T.scriptLabel;
  scriptLab.style.fontWeight = "bold";
  scriptHead.append(scriptLab);
  const scriptHint = document.createElement("div");
  scriptHint.textContent = T.scriptHint;
  scriptHint.style.cssText = "opacity:.8;font-size:11px;line-height:1.35";
  const scriptBox = mk("textarea", {
    rows: 4,
    placeholder: T.scriptPh || "",
  }, "width:100%;box-sizing:border-box;min-height:64px;resize:vertical;font:12px ui-monospace,monospace");
  const hasScriptWidget = !!scriptW();
  if (!hasScriptWidget) {
    scriptPane.append(scriptHead, scriptHint, scriptBox);
  }
  const readScriptText = () => {
    const sw = scriptW();
    if (sw) return String(sw.value || "");
    return String(scriptBox.value || (L && L.script) || "");
  };
  const writeScriptBoxFromLayout = () => {
    if (hasScriptWidget) return;
    const v = (L && typeof L.script === "string") ? L.script : "";
    if (scriptBox.value !== v) scriptBox.value = v;
  };
  scriptBox.addEventListener("focus", snapshot);
  scriptBox.oninput = () => {
    if (!L) return;
    L.script = scriptBox.value;
    save();
  };
  // ---- 整页设置：角色标签 / 画风标签 / 整体风景 ----
  // Same three page-level strings that live on the node as single-line widgets.
  // Shown here as three labeled inputs of identical shape, two-way synced with the
  // widgets, so the purpose of each field is readable without knowing the English text.
  const pageBox = document.createElement("div");
  pageBox.style.cssText = "display:flex;flex-direction:column;gap:2px;width:100%;max-width:100%;box-sizing:border-box;background:#1e1e26;border:1px solid #3a3a48;border-radius:4px;padding:4px 6px";
  const pageHead = document.createElement("div");
  pageHead.textContent = zh ? "整页设置" : "Page settings";
  pageHead.style.cssText = "font-weight:bold;color:#cde";
  pageBox.append(pageHead);
  const isZhScript = isCnScriptNode;
  const pageInputs = {};
  const pageDefs = [
    { names: ["characters"], label: zh ? "角色标签" : "characters",
      ph: zh ? "画谁：mari (blue archive), 1girl" : "mari (blue archive), 1girl",
      tip: zh ? "画谁。整页共用；某一格不同就在该格「角色」里覆盖。" : "Who is drawn on the whole page; override per panel in that panel's characters field." },
    { names: ["style_meta"], label: zh ? "画风标签" : "style_meta",
      ph: zh ? "留空＝用角色标签自带的画风" : "empty = style comes from the character tags",
      tip: zh ? "怎么画。留空时沿用角色标签自带的画风；填了会明显改变配色和线条。" : "How it is drawn. Empty keeps the character tags' own style; filling it changes palette and linework." },
    { names: ["page_caption", "page_story"], label: zh ? (isZhScript ? "整页故事" : "整体风景") : (isZhScript ? "page_story" : "page_caption"),
      ph: zh ? (isZhScript ? "例：玛丽推开礼拜堂门，向老师问好，然后在祭坛前祈祷" : "例：sunlit school library, tall bookshelves, warm afternoon light") : (isZhScript ? "e.g. 玛丽推开礼拜堂门…" : "e.g. sunlit school library, tall bookshelves"),
      tip: zh ? (isZhScript ? "page_story：整页剧情/动作概述，可写中文。" : "整页共用的背景和光线。每格不一样的背景，写在该格「动作」描述里。") : (isZhScript ? "page_story: whole-page story summary (Chinese is fine)." : "Background and lighting shared by every panel; per-panel differences go in that panel's description.") },
  ];
  for (const def of pageDefs) {
    const w = def.names.map(n => node.widgets?.find(x => x.name === n)).find(Boolean);
    if (!w) continue;
    const row = document.createElement("div");
    row.style.cssText = "display:flex;align-items:center;gap:6px;width:100%;box-sizing:border-box";
    const l = document.createElement("span");
    l.textContent = def.label;
    l.title = def.tip;
    l.style.cssText = "flex:0 0 auto;min-width:60px;color:#cde;font-weight:bold";
    const inp = document.createElement("input");
    inp.value = w.value == null ? "" : String(w.value);
    inp.placeholder = def.ph;
    inp.title = def.tip;
    inp.style.cssText = "flex:1 1 auto;min-width:0;background:#222;color:#ddd;border:1px solid #555;border-radius:3px;padding:2px 4px;font-size:12px";
    let pushTimer = null;
    inp.oninput = () => {
      w.value = inp.value;
      clearTimeout(pushTimer);
      pushTimer = setTimeout(() => { w.callback?.(w.value); app.graph?.setDirtyCanvas(true, true); }, 200);
    };
    row.append(l, inp);
    pageBox.append(row);
    pageInputs[def.names[0]] = { inp, w };
  }
  const pageHint = document.createElement("div");
  pageHint.textContent = zh
    ? (isZhScript
      ? "此节点（中文分镜）：角色/画风标签建议英文；「整页故事」可写中文剧情；脚本与每格动作可写中文。"
      : "角色标签＝画谁；画风标签＝怎么画（可留空）；整体风景＝整页共用背景。都写英文。每格不同的背景，写在下面对应格子的「动作」里。")
    : (isZhScript
      ? "Chinese script node: characters/style tags are best in English; page_story may be Chinese; script and per-panel actions may be Chinese."
      : "characters = who; style_meta = how it is drawn (optional); page_caption = background shared by all panels. English only; per-panel differences go in that panel's description.");
  pageHint.style.cssText = "opacity:.85;font-size:11px;line-height:1.45;color:#9cd2ff";
  pageBox.append(pageHint);
  const syncPageInputs = () => {
    const seen = new Set();
    for (const o of Object.values(pageInputs)) {
      if (!o || seen.has(o)) continue;
      seen.add(o);
      const v = o.w.value == null ? "" : String(o.w.value);
      if (document.activeElement !== o.inp && o.inp.value !== v) o.inp.value = v;
    }
  };
  syncPageInputs();
  root.append(bar, pageBox, scriptPane, cv, form);
  const ctx = cv.getContext("2d");

  // ComfyUI often passes a tiny width into DOMWidget.computeSize (~200px).
  // Returning that width collapses the node and stamps the canvas. Enforce a floor.
  const MIN_W = zh ? 640 : 560;
  const MIN_H = zh ? 780 : 700;
  const ensureSize = () => {
    const curW = node.size?.[0] || 0, curH = node.size?.[1] || 0;
    const nextW = Math.max(curW, MIN_W), nextH = Math.max(curH, MIN_H);
    if (nextW !== curW || nextH !== curH) {
      node.setSize([nextW, nextH]);
      app.graph?.setDirtyCanvas(true, true);
    }
  };

  // IMPORTANT (ComfyUI frontend 1.57 / Vue DomWidget):
  // DOMWidgetImpl.computeLayoutSize() hardcodes minWidth:0.
  // Node size code path is: if (widget.computeSize) use height only;
  // else if (widget.computeLayoutSize) ALSO expand node width from minWidth.
  // Setting dw.computeSize therefore BLOCKS minWidth expansion — that was the
  // t35u "still same after refresh" bug. Do NOT assign computeSize here.
  // Refs: frontend DOMWidgetImpl; https://deepwiki.com/Comfy-Org/ComfyUI_frontend/3.2-widget-system-and-input-management
  // Lora-Manager dom_widget_dev_guide: override computeLayoutSize for minWidth.
  const dw = node.addDOMWidget("layout_editor", "moss_layout_editor", root, {
    serialize: false,
    hideOnZoom: false,
    getMinHeight: () => MIN_H - 80,
    getHeight: () => MIN_H - 40,
    minNodeSize: [MIN_W, MIN_H],
  });
  if (dw.computeSize) delete dw.computeSize;
  dw.computeLayoutSize = function () {
    return { minHeight: Math.max(680, MIN_H - 40), minWidth: MIN_W, maxHeight: undefined };
  };
  root.style.minWidth = MIN_W + "px";
  root.style.setProperty("--comfy-widget-min-height", String(MIN_H - 80));
  // Vue Nodes mode may ignore computeLayoutSize for width — set inline min-width on host when present.
  const applyVueNodeMinWidth = () => {
    try {
      const host = document.querySelector(`[data-node-id="${node.id}"]`);
      if (host) host.style.minWidth = MIN_W + "px";
    } catch (_) {}
  };

  // Chinese-friendly widget labels on the node itself
  if (zh) {
    const rename = { characters: "角色标签", scene: "共用场景", script: "分镜脚本(可选)", layout_preset: "版式预设",
      width: "页宽", height: "页高", characters: "角色标签", style_meta: "画风标签（留空=角色自带画风）", page_story: "整体风景（整页统一背景）", page_caption: "整体风景（整页统一背景）", layout_json: "布局JSON" };
    for (const w of node.widgets || []) if (rename[w.name]) w.label = rename[w.name];
  }

  const ADV_WIDGETS = ["layout_json"];
  const setWidgetHidden = (w, hidden) => {
    if (!w) return;
    if (hidden) {
      w.hidden = true;
      w.computeSize = () => [0, -4];
      if (w.element) w.element.style.display = "none";
    } else {
      w.hidden = false;
      delete w.computeSize;
      if (w.element) w.element.style.display = "";
    }
  };
  const setJsonVisible = v => {
    showJson = v;
    for (const name of ADV_WIDGETS) {
      const w = name === "layout_json" ? jw : node.widgets?.find(x => x.name === name);
      setWidgetHidden(w, !v);
    }
    if (bAdvanced) bAdvanced.textContent = T.advanced + (v ? "▲" : "▼");
    ensureSize();
    node.setSize([Math.max(node.size[0], MIN_W), Math.max(node.computeSize()[1], MIN_H)]);
    app.graph?.setDirtyCanvas(true, true);
  };

  // The three page-level strings are edited in the labeled 整页设置 block above.
  // Hide the native widgets so the same field is not shown twice on the node; the
  // values still serialize and still reach the backend (widgets are hidden, not removed).
  for (const name of ["characters", "style_meta", "page_caption", "page_story"]) {
    setWidgetHidden(node.widgets?.find(w => w.name === name), true);
  }

  const dialog=document.createElement('dialog'), port=document.createElement('div');
  dialog.style.cssText='width:94vw;height:92vh;max-width:none;max-height:none;background:#20262d;color:white;overflow:hidden;border:1px solid #58646e';
  port.style.cssText='position:relative;overflow:hidden;flex:1;min-height:0;background:#121518';
  let zoom=1, px=0, py=0, pan=null, ref=null, serial=0, freeDrag=false;
  const btn=(textContent,onclick)=>mk('button',{textContent,onclick});
  const fitView=()=>{zoom=1;px=py=0;draw()};
  const picker=mk('input',{type:'file',accept:'image/png,image/jpeg,image/webp'},'display:none');
  const opacity=mk('input',{type:'range',min:0,max:100,value:55},'width:120px');
  const label=lab('底图 55%'), tools=document.createElement('div');
  tools.style.cssText='display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:8px';
  tools.append(btn('载入底图',()=>picker.click()),picker,label,opacity,
    btn('清除底图',()=>{serial++;ref?.close();ref=null;draw()}),btn('适应窗口',fitView),
    lab('滚轮缩放 · 中键平移 · Shift 暂停吸附'),btn('撤销',()=>undoLayout()),btn('重做',()=>redoLayout()),btn('完成',()=>dialog.close()));
  opacity.oninput=()=>{label.textContent=`底图 ${opacity.value}%`;draw()};
  picker.onchange=async()=>{
    const f=picker.files[0];picker.value='';if(!f)return;
    const seq=++serial;
    try{const bitmap=await createImageBitmap(f);if(seq!==serial){bitmap.close();return}
      ref?.close();ref=bitmap;draw();
    }catch{alert('底图读取失败，请使用 PNG、JPEG 或 WebP')}
  };
  dialog.append(tools,port);
  tools.append(btn(T.addP,()=>bAdd.click()),btn(zh?'+ 添加异形格':'+ Add inset',()=>bInset.click()),btn(T.delP,()=>bDel.click()));
  const enlarge=btn('⛶ 放大编辑',()=>{
    document.body.append(dialog);port.append(cv);dialog.showModal();dialog.style.display='flex';dialog.style.flexDirection='column';fitView();
  });
  dialog.onclose=()=>{pan=null;root.insertBefore(cv,form);dialog.remove();cv.style.position=cv.style.left=cv.style.top='';cv.style.maxWidth='100%';draw()};
  port.addEventListener('wheel',e=>{
    e.preventDefault();if(drag||pan)return;
    const r=port.getBoundingClientRect(),ratio=Math.max(.25,Math.min(6,zoom*Math.exp(-e.deltaY*.0015)))/zoom;
    px=px*ratio+(e.clientX-r.left-r.width/2)*(1-ratio);
    py=py*ratio+(e.clientY-r.top-r.height/2)*(1-ratio);
    zoom*=ratio;draw();
  },{passive:false});
  port.addEventListener('pointerdown',e=>{
    if(e.button!==1||drag)return;
    e.preventDefault();e.stopPropagation();port.setPointerCapture(e.pointerId);pan={id:e.pointerId,x:e.clientX-px,y:e.clientY-py};
  },true);
  port.onpointermove=e=>{if(pan?.id===e.pointerId){px=e.clientX-pan.x;py=e.clientY-pan.y;draw()}};
  port.onlostpointercapture=()=>{pan=null};
  const advanced=document.createElement('details'), title=document.createElement('summary');
  title.textContent='异形格高级参数 (px)';advanced.append(title);
  const fields=[['halo','白边',12,0,48],['ink','线宽',3,1,12],['feather','回贴羽化',6,0,32],['guard','边框保护',2,0,12]];
  const inputs=fields.map(([key,name,value,min,max])=>{
    const f=mk('input',{type:'number',min,max,value,step:1},'width:54px');
    f.onchange=()=>{if(!L)return;snapshot();L.inset_options??={};L.inset_options[key]=Math.max(min,Math.min(max,Math.round(Number(f.value)||0)));f.value=L.inset_options[key];save();refreshHistBtns();draw()};
    advanced.append(lab(name),f);return f;
  });
  if(!isCnScriptNode)bar.append(enlarge,advanced);
  let scale = 0.3;
  const fit = () => {
    const W = ww(), H = hw();
    // Prefer actual DOM width (correct under ComfyUI graph zoom); fall back to node size / minimum.
    const domW = root.clientWidth || 0;
    const avW = Math.max(280, (domW > 40 ? domW : (node.size?.[0] || MIN_W)) - 12);
    // Width-first so the page is not a postage stamp. Soft-cap preview height; form scrolls below.
    let s = avW / Math.max(W, 1);
    // Cap the preview by the space actually left after the fixed blocks
    // (toolbar / 整页设置 / script) and a usable per-panel form. A fixed cap pushed the
    // panel form below the node edge, where it got clipped. offsetHeight is used on
    // purpose: it is in layout px like clientHeight, so graph zoom cannot skew it.
    // The form is excluded (it is flex:1) and counted at a fixed reservation instead,
    // otherwise its growth would feed back and shrink the preview every tick.
    const FORM_RESERVE = 160;
    const fixedH = (bar.offsetHeight || 0) + (pageBox.offsetHeight || 0) + (scriptPane.offsetHeight || 0);
    const gaps = 4 * Math.max(0, root.children.length - 1);
    const availH = Math.max(200, (root.clientHeight || MIN_H) - fixedH - FORM_RESERVE - gaps);
    const hardMaxH = Math.min(zh ? 640 : 520, availH);
    if (H * s > hardMaxH) s = hardMaxH / Math.max(H, 1);
    if(dialog.open){
      const w=port.clientWidth,h=port.clientHeight;
      s=Math.max(.01,Math.min(6144/Math.max(W,H),Math.min((w-24)/W,(h-24)/H)*zoom));
      cv.style.position='absolute';cv.style.maxWidth='none';
      cv.style.left=((w-W*s)/2+px)+'px';cv.style.top=((h-H*s)/2+py)+'px';
    }
    scale = s;
    cv.width = Math.max(1, Math.round(W * scale));
    cv.height = Math.max(1, Math.round(H * scale));
    // CSS box == buffer so pointer math via getBoundingClientRect stays correct under zoom.
    cv.style.width = cv.width + "px";
    cv.style.height = cv.height + "px";
  };
  const corners = r => r.points || [[r.x, r.y], [r.x + r.w, r.y], [r.x, r.y + r.h], [r.x + r.w, r.y + r.h]];
  const snapV = v => (L.snap && !freeDrag ? Math.round(v / L.grid) * L.grid : Math.round(v));
  const clampText = (t, p) => {
    const ox = t.x, oy = t.y;
    t.w = Math.min(t.w, p.w); t.h = Math.min(t.h, p.h);
    t.x = Math.min(Math.max(t.x, p.x), p.x + p.w - t.w); t.y = Math.min(Math.max(t.y, p.y), p.y + p.h - t.h);
    shiftBubbleTail(t, t.x - ox, t.y - oy);
  };
  const draw = () => {
    if (!L) return; fit(); const s = scale;
    // Legacy Chinese-script nodes have no preview entry, so don't draw warnings
    // they cannot open; the editor remains usable without red marks.
    const qc = isCnScriptNode ? { badTexts: new Set(), badPanels: new Set(), badTails: new Set(), count: 0 } : quickLayoutChecks(L, ww(), hw());
    ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, cv.width, cv.height);
    const {halo=12,ink=3}=L.inset_options||{};
    const panelDraw = i => {
      const p=L.panels[i];
      if (p.points) {
        ctx.save(); ctx.lineJoin="round"; ctx.beginPath();
        p.points.forEach(([x,y],k)=> k ? ctx.lineTo(x*s,y*s) : ctx.moveTo(x*s,y*s)); ctx.closePath();
        ctx.lineWidth=(halo*2+ink)*s; ctx.strokeStyle="#fff"; ctx.stroke();
        ctx.fillStyle=i===sel?"#bcebdc":"#dcf5ee"; ctx.fill();
        ctx.strokeStyle=qc.badPanels.has(i)?"#d22":i===sel?"#007958":"#141919";
        ctx.lineWidth=Math.max(i===sel?2:1,ink*s); ctx.stroke();
        ctx.fillStyle="#00664d"; ctx.font="bold 14px sans-serif";
        ctx.fillText(String(i+1), (p.x+p.w/2)*s-4,(p.y+p.h/2)*s+5);
        if(i===sel) for(const [x,y] of p.points){ctx.beginPath();ctx.arc(x*s,y*s,5,0,Math.PI*2);ctx.fill()}
        ctx.restore(); return;
      }
      ctx.fillStyle = i === sel ? "#dbe7ff" : "#eef2f8"; ctx.fillRect(p.x * s, p.y * s, p.w * s, p.h * s);
      ctx.strokeStyle = i === sel ? "#1d5bff" : "#000"; ctx.lineWidth = i === sel ? 2.5 : 1.5; ctx.strokeRect(p.x * s, p.y * s, p.w * s, p.h * s);
      ctx.fillStyle = "#1d3cc8"; ctx.font = "bold 16px sans-serif"; ctx.fillText(String(i + 1), p.x * s + 4, p.y * s + 16);
      const stub = String(p.caption || "").trim();
      ctx.fillStyle = stub ? "#333" : "#a33"; ctx.font = "10px sans-serif";
      ctx.fillText((stub || T.missAction).slice(0, 18), p.x * s + 4, p.y * s + p.h * s - 6);
      if (i === sel) { ctx.fillStyle = "#1d5bff"; for (const [cx, cy] of corners(p)) ctx.fillRect(cx * s - 4, cy * s - 4, 8, 8); }
      if (qc.badPanels.has(i)) {
        ctx.save(); ctx.strokeStyle = "#ff5252"; ctx.lineWidth = 2; ctx.setLineDash([6, 4]);
        ctx.strokeRect(p.x * s + 2, p.y * s + 2, Math.max(2, p.w * s - 4), Math.max(2, p.h * s - 4));
        ctx.restore();
      }
    };
    const bubbleDraw = i => (L.panels[i].texts || []).forEach((t, j) => {
      const on = i === sel && j === selT;
      const st = resolveStyle(t);
      const x = t.x * s, y = t.y * s, w = Math.max(t.w * s, 8), h = Math.max(t.h * s, 8);
      const tail = tailVisible(t) ? resolveTail(t) : null;
      const tg = tail ? tailGeometry(t, tail, st) : null;
      // Legacy hard-coded tail / thought dots only for bubbles with no tail field at all.
      const legacy = !hasExplicitTail(t);
      ctx.save();
      ctx.lineWidth = on ? 2.5 : 1.5;
      if (st === "rect") {
        ctx.fillStyle = on ? "rgba(255,230,150,.75)" : "rgba(255,240,180,.55)";
        ctx.strokeStyle = "#b8860b";
        ctx.fillRect(x, y, w, h); ctx.strokeRect(x, y, w, h);
      } else if (st === "oval") {
        ctx.fillStyle = on ? "rgba(180,220,255,.75)" : "rgba(200,230,255,.5)";
        ctx.strokeStyle = "#1d6fdc";
        ctx.beginPath(); ctx.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
        ctx.fill(); ctx.stroke();
        if (legacy) {
          ctx.beginPath();
          ctx.moveTo(x + w * 0.35, y + h * 0.85);
          ctx.lineTo(x + w * 0.18, y + h + Math.max(6, 8 * s));
          ctx.lineTo(x + w * 0.52, y + h * 0.9);
          ctx.closePath(); ctx.fill(); ctx.stroke();
        }
      } else if (st === "cloud") {
        ctx.fillStyle = on ? "rgba(210,200,255,.8)" : "rgba(230,220,255,.55)";
        ctx.strokeStyle = "#6a5acd";
        const cx = x + w / 2, cy = y + h / 2;
        ctx.beginPath();
        ctx.arc(cx - w * 0.22, cy, Math.max(4, h * 0.32), 0, Math.PI * 2);
        ctx.arc(cx, cy - h * 0.12, Math.max(5, h * 0.38), 0, Math.PI * 2);
        ctx.arc(cx + w * 0.22, cy, Math.max(4, h * 0.32), 0, Math.PI * 2);
        ctx.arc(cx, cy + h * 0.1, Math.max(4, h * 0.28), 0, Math.PI * 2);
        ctx.fill(); ctx.stroke();
        if (legacy) {
          ctx.beginPath();
          ctx.arc(x + w * 0.28, y + h + 3, Math.max(2, 3 * s), 0, Math.PI * 2);
          ctx.arc(x + w * 0.2, y + h + 9, Math.max(1.5, 2 * s), 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (st === "jagged") {
        ctx.fillStyle = on ? "rgba(255,170,170,.8)" : "rgba(255,200,200,.55)";
        ctx.strokeStyle = "#c22";
        const cx = x + w / 2, cy = y + h / 2, n = 12;
        ctx.beginPath();
        for (let k = 0; k < n; k++) {
          const ang = (k / n) * Math.PI * 2 - Math.PI / 2;
          const rr = (k % 2 === 0 ? 1 : 0.62);
          const px = cx + Math.cos(ang) * (w / 2) * rr;
          const py = cy + Math.sin(ang) * (h / 2) * rr;
          if (k === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
        }
        ctx.closePath(); ctx.fill(); ctx.stroke();
      } else {
        ctx.fillStyle = on ? "rgba(220,220,220,.4)" : "rgba(240,240,240,.22)";
        ctx.strokeStyle = "#666";
        ctx.setLineDash([4, 3]);
        ctx.fillRect(x, y, w, h); ctx.strokeRect(x, y, w, h);
        ctx.setLineDash([]);
      }
      if (tg && !tg.degenerate) {
        ctx.fillStyle = TAIL_FILL[st] || "rgba(200,230,255,.5)";
        ctx.strokeStyle = TAIL_STROKE[st] || "#1d6fdc";
        ctx.setLineDash([]);
        ctx.beginPath();
        ctx.moveTo(tg.a[0] * s, tg.a[1] * s);
        ctx.lineTo(tg.tip[0] * s, tg.tip[1] * s);
        ctx.lineTo(tg.b[0] * s, tg.b[1] * s);
        ctx.closePath(); ctx.fill(); ctx.stroke();
      }
      ctx.restore();
      const tag = (STYLE_ZH[st] || st).slice(0, 2);
      const label = `${i + 1}.${j + 1}[${tag}] ${String(t.text || "").split("\n")[0].slice(0, 10)}`;
      ctx.fillStyle = "#222"; ctx.font = "bold 10px sans-serif";
      ctx.fillText(label, x + 3, y + Math.min(14, Math.max(10, h - 2)));
      if (on) { ctx.fillStyle = "#d22"; for (const [cx, cy] of corners(t)) ctx.fillRect(cx * s - 3, cy * s - 3, 6, 6); }
      if (tg) {
        ctx.save();
        const bad = qc.badTails.has(i + "." + j);
        ctx.strokeStyle = bad ? "#ff5252" : "#d22";
        ctx.lineWidth = on ? 2 : 1.5;
        if (bad) ctx.setLineDash([4, 3]);
        ctx.beginPath(); ctx.arc(tg.tip[0] * s, tg.tip[1] * s, on ? 6 : 5, 0, Math.PI * 2);
        if (on) { ctx.fillStyle = "rgba(221,34,34,.22)"; ctx.fill(); } // selected = draggable handle
        ctx.stroke();
        ctx.restore();
      }
      if (qc.badTexts.has(i + "." + j)) {
        ctx.save(); ctx.strokeStyle = "#ff5252"; ctx.lineWidth = 2; ctx.setLineDash([5, 4]);
        ctx.strokeRect(x - 2, y - 2, Math.max(2, w + 4), Math.max(2, h + 4));
        ctx.fillStyle = "#ff5252"; ctx.font = "bold 11px sans-serif";
        ctx.fillText("⚠", Math.max(2, Math.min(cv.width - 14, x + w - 12)), Math.max(11, y - 3));
        ctx.restore();
      }
    });
    const order=panelOrder(L.panels);
    for(const i of order) if(!L.panels[i].points) panelDraw(i);
    for(const i of order) if(!L.panels[i].points) bubbleDraw(i);
    for(const i of order) if(L.panels[i].points){panelDraw(i);bubbleDraw(i)}
    if(ref && dialog.open){
      ctx.save();ctx.globalAlpha=Number(opacity.value)/100;ctx.drawImage(ref,0,0,cv.width,cv.height);ctx.restore();
      for(const i of order){
        const p=L.panels[i];ctx.lineWidth=i===sel?2:1;ctx.strokeStyle=i===sel?'#00ab82':'#364bc5';
        if(p.points){ctx.beginPath();p.points.forEach(([x,y],k)=>k?ctx.lineTo(x*s,y*s):ctx.moveTo(x*s,y*s));ctx.closePath();ctx.stroke()}
        else ctx.strokeRect(p.x*s,p.y*s,p.w*s,p.h*s);
        if(i===sel){ctx.fillStyle='#00ab82';for(const [x,y] of corners(p))ctx.fillRect(x*s-5,y*s-5,10,10)}
      }
    }
    if (bCheck) {
      const txt = (T.check || "检查") + (qc.count ? " ⚠" + qc.count : "");
      if (bCheck.textContent !== txt) bCheck.textContent = txt;
      bCheck.style.color = qc.count ? "#ffcf7a" : "#ddd";
      bCheck.style.borderColor = qc.count ? "#b8792a" : "#555";
    }
  };

  const hit = (mx, my) => {
    const tol = 7 / scale;
    const cornerHit = r => corners(r).findIndex(([cx, cy]) => Math.abs(mx - cx) < tol && Math.abs(my - cy) < tol);
    // The selected bubble's tail tip wins over every other target, like its corner handles.
    if (sel >= 0 && selT >= 0) {
      const st = L.panels[sel]?.texts?.[selT];
      const tl = st && tailVisible(st) ? resolveTail(st) : null;
      if (tl && Math.abs(mx - tl.x) < tol && Math.abs(my - tl.y) < tol) return { kind: "tail", i: sel, j: selT, corner: -1 };
    }
    for (const i of panelOrder(L.panels).reverse()) {
      const p=L.panels[i]; if (!p.points) break;
      if (i===sel) {
        const k=cornerHit(p); if(k>=0) return {kind:"p",i,j:-1,corner:k};
      }
      for(let j=(p.texts||[]).length-1;j>=0;j--){
        const t=p.texts[j], k=i===sel && j===selT?cornerHit(t):-1;
        if(k>=0 || (mx>=t.x && my>=t.y && mx<=t.x+t.w && my<=t.y+t.h)) return {kind:"t",i,j,corner:k};
      }
      if(insetContains(p.points,mx,my))return {kind:"p",i,j:-1,corner:-1};
    }
    if (sel >= 0 && selT >= 0) { const t = L.panels[sel]?.texts?.[selT]; if (t) { const c = cornerHit(t); if (c >= 0) return { kind: "t", i: sel, j: selT, corner: c }; } }
    if (sel >= 0 && L.panels[sel]) { const c = cornerHit(L.panels[sel]); if (c >= 0) return { kind: "p", i: sel, j: -1, corner: c }; }
    const inside = r => mx >= r.x && mx <= r.x + r.w && my >= r.y && my <= r.y + r.h;
    for (let i = L.panels.length - 1; i >= 0; i--) { const ts = L.panels[i].texts || []; for (let j = ts.length - 1; j >= 0; j--) if (inside(ts[j])) return { kind: "t", i, j, corner: -1 }; }
    for (let i = L.panels.length - 1; i >= 0; i--) if (!L.panels[i].points && inside(L.panels[i])) return { kind: "p", i, j: -1, corner: -1 };
    return null;
  };
  const pos = e => { const r = cv.getBoundingClientRect(); return [(e.clientX - r.left) / r.width * cv.width / scale, (e.clientY - r.top) / r.height * cv.height / scale]; };
  cv.addEventListener("pointerdown", e => {
    if (!L || drag || e.button!==0 || pan) return; e.stopPropagation(); e.preventDefault();
    const [mx, my] = pos(e); const h = hit(mx, my);
    if (!h) { setSel(-1); selT = -1; selectedBubbleId = null; drag = null; preDrag = null; renderForm(); draw(); return; }
    setSel(h.i); chooseBubble(L.panels[sel], h.j >= 0 ? L.panels[sel].texts[h.j] : null);
    const r = h.kind === "p" ? L.panels[h.i] : L.panels[h.i].texts[h.j];
    preDrag = JSON.stringify(L);
    // Tail origins are captured by value: the live tail objects mutate during the drag.
    const tailOf = t => { const tl = resolveTail(t); return tl ? { x: tl.x, y: tl.y } : null; };
    drag = {
      ...h, mx, my,
      o: { ...r, x: r.x, y: r.y, w: r.w, h: r.h },
      tail0: h.kind === "p" ? null : tailOf(r),
      kids: h.kind === "p" ? (r.texts || []).map(t => ({ ...t, tail: tailOf(t) })) : null,
    };
    cv.setPointerCapture(e.pointerId); renderForm(); draw();
  });
  cv.addEventListener("pointermove", e => {
    if (!drag || !L) return; e.stopPropagation();
    freeDrag=e.shiftKey;
    const [mx, my] = pos(e); const dx = mx - drag.mx, dy = my - drag.my; const o = drag.o;
    const W = ww(), H = hw(); const p = L.panels[drag.i];
    // Tail tip: free drag inside the page (never grid-snapped, never clamped to the panel).
    if (drag.kind === "tail") {
      const t = p.texts[drag.j];
      if (t && drag.tail0 && t.tail && typeof t.tail === "object" && !Array.isArray(t.tail)) {
        t.tail.x = Math.round(Math.max(0, Math.min(W, drag.tail0.x + dx)));
        t.tail.y = Math.round(Math.max(0, Math.min(H, drag.tail0.y + dy)));
      }
      draw(); return;
    }
    const r = drag.kind === "p" ? p : p.texts[drag.j];
    const bound = drag.kind === "p" ? { x: 0, y: 0, w: W, h: H } : p;
    const MIN = drag.kind === "p" ? 48 : 24;
    const placeKid = (t, k, kx, ky) => {
      const k0 = drag.kids[k];
      t.x = k0.x + kx; t.y = k0.y + ky;
      if (k0.tail && t.tail && typeof t.tail === "object" && !Array.isArray(t.tail)) { t.tail.x = k0.tail.x + kx; t.tail.y = k0.tail.y + ky; }
    };
    if (r.points) {
      if (drag.corner < 0) {
        const tx=Math.max(-o.x,Math.min(snapV(dx),W-1-o.x-o.w));
        const ty=Math.max(-o.y,Math.min(snapV(dy),H-1-o.y-o.h));
        r.points=o.points.map(([x,y])=>[x+tx,y+ty]);
        (r.texts||[]).forEach((t,k)=>placeKid(t,k,tx,ty));
      } else {
        const q=o.points.slice(), [x,y]=q[drag.corner];
        q[drag.corner]=[Math.max(0,Math.min(W-1,snapV(x+dx))),Math.max(0,Math.min(H-1,snapV(y+dy)))];
        if(!validInset(q))return;
        r.points=q;
      }
      bindInset(r); draw(); return;
    }
    if (drag.corner < 0) {
      r.x = Math.min(Math.max(snapV(o.x + dx), bound.x), bound.x + bound.w - r.w);
      r.y = Math.min(Math.max(snapV(o.y + dy), bound.y), bound.y + bound.h - r.h);
      if (drag.kids) { const ddx = r.x - o.x, ddy = r.y - o.y; r.texts.forEach((t, k) => placeKid(t, k, ddx, ddy)); }
      else if (drag.tail0 && r.tail && typeof r.tail === "object" && !Array.isArray(r.tail)) {
        // The bubble moved: carry the tip along. Resizing (corner >= 0) leaves it alone.
        r.tail.x = drag.tail0.x + (r.x - o.x); r.tail.y = drag.tail0.y + (r.y - o.y);
      }
    } else {
      let x0 = o.x, y0 = o.y, x1 = o.x + o.w, y1 = o.y + o.h; const c = drag.corner;
      if (c === 0 || c === 2) x0 = snapV(o.x + dx); else x1 = snapV(x1 + dx);
      if (c === 0 || c === 1) y0 = snapV(o.y + dy); else y1 = snapV(y1 + dy);
      x0 = Math.max(bound.x, Math.min(x0, x1 - MIN)); y0 = Math.max(bound.y, Math.min(y0, y1 - MIN));
      x1 = Math.min(bound.x + bound.w, Math.max(x1, x0 + MIN)); y1 = Math.min(bound.y + bound.h, Math.max(y1, y0 + MIN));
      r.x = x0; r.y = y0; r.w = x1 - x0; r.h = y1 - y0;
      if (drag.kind === "p") for (const t of r.texts || []) clampText(t, r);
    }
    draw();
  });
  const end = () => {
    freeDrag=false;
    if (drag) {
      const changed = preDrag && preDrag !== JSON.stringify(L);
      if (changed && drag.kind === "p" && L.panels[drag.i] && !L.panels[drag.i].points) repackBubblesInPanel(L.panels[drag.i]);
      if (changed) hist.snapshot(preDrag);
      drag = null; preDrag = null; save(); renderForm(); refreshHistBtns();
    }
  };
  cv.addEventListener("pointerup", end); cv.addEventListener("pointercancel", end);

  const applyGeom = (r, bound, fields) => {
    const MIN = bound === null ? 48 : 24;
    let x = snapV(Number(fields.x.value)), y = snapV(Number(fields.y.value));
    let w = Math.max(MIN, snapV(Number(fields.w.value))), h = Math.max(MIN, snapV(Number(fields.h.value)));
    const B = bound || { x: 0, y: 0, w: ww(), h: hw() };
    w = Math.min(w, B.w); h = Math.min(h, B.h);
    x = Math.min(Math.max(x, B.x), B.x + B.w - w);
    y = Math.min(Math.max(y, B.y), B.y + B.h - h);
    r.x = x; r.y = y; r.w = w; r.h = h;
  };

  const renderForm = () => {
    form.innerHTML = "";
    if (!L) { form.textContent = T.empty; return; }
    fields.forEach(([key,,value],i)=>inputs[i].value=L.inset_options?.[key]??value);
    layerPick.hidden=!L.panels.some(p=>p.points);
    if(!layerPick.hidden){
      layerPick.replaceChildren(new Option("选择分格",-1));
      for(const i of panelOrder(L.panels).reverse()) layerPick.add(new Option(`${i+1} · ${L.panels[i].points?"异形":"矩形"}`,i));
      layerPick.value=sel;
    }
    if (sel < 0 || !L.panels[sel]) { form.textContent = T.hint; return; }
    const p = L.panels[sel]; p.texts = p.texts || []; ensureBubbleIds(L.panels); syncBubbleIndex(p);
    const row = (label, el) => { const d = document.createElement("div"); d.style.cssText = "display:flex;gap:4px;margin:2px 0;align-items:flex-start"; const l = lab(label); l.style.minWidth = "70px"; d.append(l, el); form.append(d); return el; };
    const head = document.createElement("div"); head.style.fontWeight = "bold";
    head.textContent = `${T.panel}${sel + 1}  (${Math.round(p.x)},${Math.round(p.y)} ${Math.round(p.w)}×${Math.round(p.h)})`;
    form.append(head);

    // explicit numeric geometry (panel length/size) — inspired by Panel Haus pixel geometry + CSF gutter/page size
    const geo = document.createElement("div"); geo.style.cssText = "display:flex;flex-wrap:wrap;gap:4px;align-items:center;margin:4px 0;max-width:100%;";
    geo.append(lab(T.geom + ":"));
    const mkNum = (key, title) => {
      const inp = mk("input", { type: "number", value: Math.round(p[key]), step: L.grid || 1, title }, "width:68px");
      inp.onchange = () => {
        snapshot();
        const fields = { x: geo._x, y: geo._y, w: geo._w, h: geo._h };
        applyGeom(p, null, fields);
        repackBubblesInPanel(p);
        save(); renderForm(); draw(); refreshHistBtns();
      };
      const wrap = document.createElement("span"); wrap.append(lab(title), inp); geo.append(wrap); return inp;
    };
    if(p.points){
      const indices=panelOrder(L.panels).filter(i=>L.panels[i].points), at=indices.indexOf(sel);
      geo.append(lab("拖四角变形 · 拖内部移动"));
      for(const step of [-1,1]){
        const btn=mk("button",{textContent:step>0?"上移一层":"下移一层",disabled:indices[at+step]===undefined});
        btn.onclick=()=>{
          snapshot(); indices.splice(at,1); indices.splice(at+step,0,sel);
          indices.forEach((i,k)=>L.panels[i].z=k+1);
          save();renderForm();draw();refreshHistBtns();
        };
        geo.append(btn);
      }
    } else {
    geo._x = mkNum("x", T.x); geo._y = mkNum("y", T.y); geo._w = mkNum("w", T.w); geo._h = mkNum("h", T.h);
    }
    form.append(geo);

    const shotSel = mk("select");
    for (const v of SHOT_OPTIONS) shotSel.add(new Option(zh ? (SHOT_LABELS_ZH[v] || v) : (v || "(none)"), v));
    if (p.shot && !SHOT_OPTIONS.includes(p.shot)) shotSel.add(new Option(zh ? "自定义：" + p.shot : "custom: " + p.shot, p.shot));
    shotSel.value = p.shot || "";
    shotSel.title = T.shotHint;
    shotSel.onchange = () => { snapshot(); p.shot = shotSel.value; save(); draw(); refreshHistBtns(); };
    const shotRowEl = row(T.shot, shotSel);
    const shotNote = document.createElement("span");
    shotNote.textContent = zh ? "（编译时插到描述开头；原文不改）" : "（prepended at compile time; caption unchanged）";
    shotNote.style.cssText = "opacity:.7;font-size:11px;align-self:center";
    shotRowEl.parentElement?.append(shotNote);

    const cap = row(T.action, mk("textarea", { value: p.caption || "", rows: 3, placeholder: zh ? "这一格画什么：景别 + 背景，用英文（中文会被当台词画进画面）" : "panel action / scene, English only" }, "flex:1;resize:vertical"));
    cap.addEventListener("focus", snapshot);
    cap.oninput = () => { p.caption = cap.value; save(); draw(); };
    const ch = row(T.chars, mk("input", { value: p.characters || "", placeholder: zh ? "可选，覆盖整页角色标签" : "danbooru tags (optional)" }, "flex:1"));
    ch.addEventListener("focus", snapshot);
    ch.oninput = () => { p.characters = ch.value; save(); };
    const ord = document.createElement("div"); ord.style.margin = "2px 0";
    const up = mk("button", { textContent: "◀" }), dn = mk("button", { textContent: "▶" });
    up.onclick = () => { if (sel > 0) { snapshot(); [L.panels[sel - 1], L.panels[sel]] = [L.panels[sel], L.panels[sel - 1]]; setSel(sel - 1); save(); renderForm(); draw(); refreshHistBtns(); } };
    dn.onclick = () => { if (sel < L.panels.length - 1) { snapshot(); [L.panels[sel + 1], L.panels[sel]] = [L.panels[sel], L.panels[sel + 1]]; setSel(sel + 1); save(); renderForm(); draw(); refreshHistBtns(); } };
    ord.append(lab(T.order + ": "), up, dn); form.append(ord);

    const bubHead = document.createElement("div");
    bubHead.style.cssText = "margin:8px 0 4px;font-weight:bold;display:flex;flex-wrap:wrap;gap:6px;align-items:center";
    bubHead.append(lab(`${T.bubbles} ${p.texts.length}`));
    const chipRow = document.createElement("div");
    chipRow.style.cssText = "display:flex;flex-wrap:wrap;gap:4px";
    p.texts.forEach((t, j) => {
      const chip = mk("button", { textContent: String(j + 1) }, j === selT
        ? "background:#c44;color:#fff;border:1px solid #a22;min-width:28px"
        : "min-width:28px");
      chip.title = zh ? `选中气泡 ${j + 1}（阅读顺序）` : `select bubble ${j + 1}`;
      chip.onclick = (ev) => { ev.stopPropagation(); if (L.panels[sel] !== p) return; chooseBubble(p,t); renderForm(); draw(); };
      chipRow.append(chip);
    });
    bubHead.append(chipRow);
    const bAddBub = mk("button", { textContent: T.addBubble });
    bAddBub.onclick = () => {
      snapshot();
      const g = defaultBubbleGeom(p, p.texts.length);
      const t = { text: zh ? "……" : "...", kind: "speech", style: "oval", speaker: "", caption: "", x: g.x, y: g.y, w: g.w, h: g.h };
      clampText(t, p); p.texts.push(t); chooseBubble(p,t); save(); renderForm(); draw(); refreshHistBtns();
    };
    const bDelBub = mk("button", { textContent: T.delBubble });
    // Resolve current selection by identity at event time, never a captured list index.
    bDelBub.disabled = !selectedBubbleId || selT < 0;
    bDelBub.title = selT >= 0 ? `${T.delBubble}: #${selT+1} ${(p.texts[selT].text || "").slice(0,36)}` : T.hint;
    bDelBub.onclick = ev => { ev?.stopPropagation(); removeBubble(selectedBubbleId); };
    const bDup = mk("button", { textContent: T.dupBubble });
    bDup.onclick = () => {
      if (selT < 0 || selT >= p.texts.length) return;
      snapshot();
      syncBubbleIndex(p); const src = p.texts[selT]; if (!src) return;
      const g = defaultBubbleGeom(p, p.texts.length);
      const t = { ...src, x: g.x, y: g.y, w: src.w, h: src.h }; delete t._moss_bubble_id;
      if (src.tail && typeof src.tail === "object" && !Array.isArray(src.tail)) t.tail = { ...src.tail };
      clampText(t, p); p.texts.push(t); chooseBubble(p,t); save(); renderForm(); draw(); refreshHistBtns();
    };
    bubHead.append(bAddBub, bDelBub, bDup);
    form.append(bubHead);
    if (!p.texts.length) {
      const empty = document.createElement("div");
      empty.style.cssText = "opacity:.75;margin:4px 0;font-size:12px";
      empty.textContent = T.noBubble;
      form.append(empty);
    }

    p.texts.forEach((t, j) => {
      if (!t.style) t.style = resolveStyle(t);
      const box = document.createElement("div");
      box.style.cssText = `border:1px solid ${j === selT ? "#d55" : "#555"};padding:6px;margin:4px 0;border-radius:4px;max-width:100%;box-sizing:border-box`;
      const head = document.createElement("div");
      head.style.cssText = "font-weight:bold;margin-bottom:4px";
      head.textContent = `${zh ? "气泡" : "Bubble"} #${j + 1}（${sel + 1}.${j + 1}）· ${STYLE_ZH[resolveStyle(t)] || resolveStyle(t)}`;
      box.append(head);

      const ta = mk("textarea", { value: t.text || "", rows: 2, placeholder: zh ? "框内文字" : "text" }, "width:100%;box-sizing:border-box");
      ta.addEventListener("focus", snapshot);
      ta.oninput = () => { t.text = ta.value; save(); draw(); };
      box.append(ta);

      const rowUse = document.createElement("div");
      rowUse.style.cssText = "display:flex;gap:6px;margin-top:4px;align-items:center;flex-wrap:wrap";
      rowUse.append(lab(zh ? "文字用途" : "purpose"));
      const kind = mk("select");
      KINDS.forEach(k => kind.add(new Option((zh ? (KIND_ZH[k] || k) : k) + " (" + k + ")", k)));
      kind.value = t.kind || "speech";
      kind.onchange = () => {
        snapshot();
        t.kind = kind.value;
        t.style = KIND_DEFAULT_STYLE[t.kind] || t.style || "oval";
        styleSel.value = t.style;
        save(); renderForm(); draw(); refreshHistBtns();
      };
      rowUse.append(kind);
      box.append(rowUse);

      const rowStyle = document.createElement("div");
      rowStyle.style.cssText = "display:flex;gap:6px;margin-top:4px;align-items:center;flex-wrap:wrap";
      rowStyle.append(lab(zh ? "气泡/框样式" : "bubble style"));
      const styleSel = mk("select");
      STYLES.forEach(st => styleSel.add(new Option(zh ? (STYLE_ZH[st] || st) : st, st)));
      styleSel.value = resolveStyle(t);
      styleSel.onchange = () => { snapshot(); t.style = styleSel.value; save(); renderForm(); draw(); refreshHistBtns(); };
      rowStyle.append(styleSel);
      box.append(rowStyle);

      // Tail: the switch replaces "delete tail" so a hidden tail keeps its coordinates.
      const rowTail = document.createElement("div");
      rowTail.style.cssText = "display:flex;gap:6px;margin-top:4px;align-items:center;flex-wrap:wrap";
      rowTail.append(lab(zh ? "尾巴" : "tail"));
      const tl = resolveTail(t);
      const framed = resolveStyle(t) !== "plain";
      const tailCb = mk("input", { type: "checkbox" });
      tailCb.checked = !!tl && tl.enabled;
      tailCb.disabled = !framed;
      const tailSide = mk("select");
      TAIL_SIDES.forEach(sd => tailSide.add(new Option(zh ? (TAIL_SIDE_ZH[sd] || sd) : sd, sd)));
      tailSide.value = tl ? tl.side : "auto";
      tailSide.disabled = !tailCb.checked;
      tailCb.onchange = () => {
        snapshot();
        if (tailCb.checked) {
          if (tl) t.tail = { ...t.tail, enabled: true };
          else { const g = defaultTailTip(t, p); t.tail = { x: g.x, y: g.y, side: tailSide.value || "auto" }; }
        } else if (t.tail && typeof t.tail === "object" && !Array.isArray(t.tail)) {
          t.tail = { ...t.tail, enabled: false };
        }
        save(); renderForm(); draw(); refreshHistBtns();
      };
      tailSide.onchange = () => {
        if (!t.tail || typeof t.tail !== "object" || Array.isArray(t.tail)) return;
        snapshot(); t.tail = { ...t.tail, side: tailSide.value };
        save(); renderForm(); draw(); refreshHistBtns();
      };
      rowTail.append(tailCb, tailSide);
      rowTail.dataset.mossTail = "1"; tailCb.dataset.mossTailToggle = "1"; tailSide.dataset.mossTailSide = "1";
      if (!framed) {
        const hint = lab(zh ? "无框字不画尾巴（数据保留）" : "plain lettering draws no tail (data kept)");
        hint.style.cssText = "opacity:.7;font-size:11px";
        rowTail.append(hint);
      }
      box.append(rowTail);

      const rowSp = document.createElement("div");
      rowSp.style.cssText = "display:flex;gap:6px;margin-top:4px;align-items:center;flex-wrap:wrap";
      rowSp.append(lab(zh ? "说话人(可选)" : "speaker"));
      const sp = mk("input", { value: t.speaker || "", placeholder: zh ? "如：玛丽" : "speaker" }, "flex:1;min-width:100px");
      sp.addEventListener("focus", snapshot);
      sp.oninput = () => { t.speaker = sp.value; save(); };
      const del = mk("button", { textContent: "✕ " + (zh ? "删除" : "del") });
      del.onclick = (ev) => { ev.stopPropagation(); if (L.panels[sel] !== p) return; removeBubble(t._moss_bubble_id); };
      rowSp.append(sp, del);
      box.append(rowSp);

      const tg = document.createElement("div");
      tg.style.cssText = "display:flex;gap:3px;flex-wrap:wrap;margin-top:4px;align-items:center;max-width:100%";
      tg.append(lab(zh ? "位置尺寸" : "geom"));
      const mkT = (key, title) => {
        const inp = mk("input", { type: "number", value: Math.round(t[key]), step: 1 }, "width:64px");
        inp.onchange = () => {
          snapshot();
          applyGeom(t, p, { x: tg._x, y: tg._y, w: tg._w, h: tg._h });
          clampText(t, p); save(); renderForm(); draw(); refreshHistBtns();
        };
        tg.append(lab(title), inp); return inp;
      };
      tg._x = mkT("x", T.x); tg._y = mkT("y", T.y); tg._w = mkT("w", T.w); tg._h = mkT("h", T.h);
      box.append(tg);

      box.onclick = ev => {
        // Controls must finish their own click: re-rendering here would destroy the element
        // between mousedown and mouseup and swallow its change event.
        if (ev?.target?.closest?.("input,select,textarea,button,label")) return;
        if (L.panels[sel] === p && selectedBubbleId !== t._moss_bubble_id) { chooseBubble(p,t); draw(); renderForm(); }
      };
      form.append(box);
    });
  };

  applyHistoryState = (next) => {
    if (next == null) return false;
    try { L = JSON.parse(next); } catch (e) { return false; }
    if (!L || !Array.isArray(L.panels) || !prepareInsets(L.panels)) return false;
    if(!isCnScriptNode)assignPanelIds(L);
    if (sel >= L.panels.length) { setSel(-1); selT = -1; selectedBubbleId = null; }
    else if (sel >= 0) {
      const p = L.panels[sel];
      if (!p?.texts?.some(t => t._moss_bubble_id === selectedBubbleId)) {
        selectedBubbleId = null; selT = -1;
      }
      queueMicrotask(()=>emitPanelSelected(sel + 1, "layout-history",node));
    }
    ensureBubbleIds(L.panels);
    snapCb.checked = !!L.snap;
    gridIn.value = L.grid;
    gutIn.value = L.gutter;
    try { writeScriptBoxFromLayout(); } catch (_) {}
    save(); renderForm(); draw(); refreshHistBtns();
    return true;
  };
  undoLayout = () => { if (!L) return; applyHistoryState(hist.undo(JSON.stringify(L))); };
  redoLayout = () => { if (!L) return; applyHistoryState(hist.redo(JSON.stringify(L))); };

  const preserveStoryMap = (old, rects) => rects.map((r, i) => {
    const o = old[i] || { caption: "", characters: "", texts: [] };
    const texts = (o.texts || []).map(t => {
      const fx = (t.x - (o.x || 0)) / (o.w || 1), fy = (t.y - (o.y || 0)) / (o.h || 1);
      const n = { ...t, w: Math.min(t.w, r.w), h: Math.min(t.h, r.h) };
      if (t.tail && typeof t.tail === "object" && !Array.isArray(t.tail)) n.tail = { ...t.tail };
      n.x = Math.round(r.x + fx * r.w); n.y = Math.round(r.y + fy * r.h); clampText(n, r); return n;
    });
    // After a preset switch the old bubble positions are only proportional hints;
    // constrain them to the new rect and un-stack anything that landed on top of
    // another bubble (or outside the panel).
    const np = { panel_id:o.panel_id, caption: o.caption || "", characters: o.characters || "", ...r, texts };
    repackBubblesInPanel(np);
    return np;
  });

  bPreset.onclick = () => {
    if (!L) return;
    snapshot();
    const W = ww(), H = hw(), g = Number(L.gutter) || 0;
    const rects = presetRects(presetSel.value, W, H, g);
    if (!rects.length) return;
    const old = L.panels;
    L.panels = preserveStoryMap(old.filter(p=>!p.points), rects).concat(old.filter(p=>p.points));
    if (old.length > rects.length) console.warn("[MOSS manga] preset dropped", old.length - rects.length, "extra panels (story kept only for first N)");
    setSel(-1); selT = -1; selectedBubbleId = null; roundAll(); save(); renderForm(); draw(); refreshHistBtns();
  };
  bInset.onclick=()=>{
    if(!L)return;
    snapshot();
    const z=1+Math.max(0,...L.panels.map(p=>p.points?p.z:0));
    const shift=(L.panels.filter(p=>p.points).length%5)*.045;
    const points=[[.47,.34],[.88,.27],[.79,.52],[.35,.57]].map(([x,y])=>[Math.round((x-shift)*ww()),Math.round((y+shift)*hw())]);
    L.panels.push(bindInset({points,z,caption:"",characters:"",texts:[]}));
    setSel(L.panels.length-1); selectedBubbleId=null; selT=-1;
    save(); renderForm(); draw(); refreshHistBtns();
  };
  bAdd.onclick = () => { if (!L) return; snapshot(); const W = ww(), H = hw(); L.panels.push({ x: Math.round(W * .3), y: Math.round(H * .3), w: Math.round(W * .4), h: Math.round(H * .25), caption: "", characters: "", texts: [] }); setSel(L.panels.length - 1); selT = -1; selectedBubbleId = null; save(); renderForm(); draw(); refreshHistBtns(); };
  bDel.onclick = () => { if (!L || sel < 0) return; snapshot(); L.panels.splice(sel, 1); setSel(-1); selT = -1; selectedBubbleId = null; save(); renderForm(); draw(); refreshHistBtns(); };
  bText.onclick = () => { if (!L || sel < 0) return; snapshot(); const p = L.panels[sel]; p.texts = p.texts || []; ensureBubbleIds(L.panels); syncBubbleIndex(p); const g = defaultBubbleGeom(p, p.texts.length); const t = { text: zh ? "……" : "...", kind: "speech", style: "oval", speaker: "", caption: "", x: g.x, y: g.y, w: g.w, h: g.h }; clampText(t, p); p.texts.push(t); chooseBubble(p,t); save(); renderForm(); draw(); refreshHistBtns(); };
  snapCb.onchange = () => { if (L) { snapshot(); L.snap = snapCb.checked; save(); refreshHistBtns(); } };
  gridIn.onchange = () => { if (L) { snapshot(); L.grid = Math.max(1, Number(gridIn.value) || 8); save(); refreshHistBtns(); } };
  gutIn.onchange = () => { if (L) { snapshot(); L.gutter = Math.max(0, Number(gutIn.value) || 0); save(); refreshHistBtns(); } };
  bUndo.onclick = () => undoLayout();
  bRedo.onclick = () => redoLayout();
  bJson.onclick = () => setJsonVisible(!showJson);
  bScript.onclick = () => {
    if (!L) return;
    const parsed = parseChineseScript(readScriptText());
    if (!parsed.length) { alert(zh ? "脚本为空或无法解析" : "script empty / unparsed"); return; }
    snapshot();
    if (parsed.length !== L.panels.length) {
      const msg = zh
        ? `脚本 ${parsed.length} 格，布局 ${L.panels.length} 格。将按较小数量写入；请用 +/−格子 对齐。`
        : `script ${parsed.length} vs layout ${L.panels.length}; writing min count.`;
      if (!confirm(msg + (zh ? "\n继续？" : "\nContinue?"))) return;
    }
    const n = Math.min(parsed.length, L.panels.length);
    let kept = 0, appended = 0;
    for (let i = 0; i < n; i++) {
      const pz = parsed[i], p = L.panels[i];
      p.caption = pz.action || p.caption || "";
      const bubbles = (pz.bubbles && pz.bubbles.length)
        ? pz.bubbles
        : (pz.text ? [{ text: pz.text, kind: pz.kind || "speech", speaker: pz.speaker || "" }] : []);
      const before = (p.texts || []).length;
      mergeScriptBubblesIntoPanel(p, bubbles);
      kept += Math.max(0, before - bubbles.length);
      appended += Math.max(0, (p.texts || []).length - before);
    }
    save(); renderForm(); draw(); refreshHistBtns();
    const note = zh
      ? `${T.syncHelp}\n已同步 ${n} 格；保留多余手动气泡约 ${kept} 处；新增 ${appended} 个。`
      : `${T.syncHelp}\nSynced ${n} panels; kept ~${kept} extras; appended ${appended}.`;
    try { console.info("[MOSS]", note); } catch (_) {}
    alert(note);
  };

  const sync = () => {
    if (jw.value !== lastStr || !L) { const ok = load(); if (ok) { snapCb.checked = !!L.snap; gridIn.value = L.grid; gutIn.value = L.gutter; } else L = null; renderForm(); }
    draw();
  };
  seedIfEmpty();
  sync(); setJsonVisible(false);
  ensureSize();
  // Re-fit after layout so clientWidth is real (avoids first-paint stamp size).
  requestAnimationFrame(() => { ensureSize(); applyVueNodeMinWidth(); fit(); draw(); });
  setTimeout(() => { ensureSize(); applyVueNodeMinWidth(); fit(); draw(); }, 50);
  setTimeout(() => { ensureSize(); applyVueNodeMinWidth(); fit(); draw(); }, 300);

  const onResize = node.onResize;
  node.onResize = function (size) {
    const out = onResize?.apply(this, arguments);
    if (size && size[0] < MIN_W) {
      this.setSize([MIN_W, Math.max(size[1] || MIN_H, MIN_H)]);
      return out;
    }
    if (!drag) { fit(); draw(); }
    return out;
  };

  let lastWH = "";
  let lastDomW = -1;
  let cleanupListeners = () => {};
  let everInGraph = !!(node.graph || app.graph?.getNodeById?.(node.id));
  let missingTicks = 0;
  const iv = setInterval(() => {
    const inGraph = !!(node.graph || app.graph?.getNodeById?.(node.id));
    if (inGraph) { everInGraph = true; missingTicks = 0; }
    else if (everInGraph || ++missingTicks > 20) { clearInterval(iv); cleanupListeners(); return; }
    // Node-side edits (and workflow loads) flow back into the labeled page inputs.
    syncPageInputs();
    if ((node.size?.[0] || 0) < MIN_W) { ensureSize(); applyVueNodeMinWidth(); }
    if (drag || dialog.open) return;
    const wh = ww() + "x" + hw();
    if (wh !== lastWH) { lastWH = wh; if (L) lastStr = null; }
    const domW = root.clientWidth || 0;
    if (jw.value !== lastStr) sync();
    else if (!drag && (Math.abs(domW - lastDomW) > 2)) { lastDomW = domW; fit(); draw(); }
    else if (!drag && !dialog.open) draw();
  }, 500);
  const isTypingTarget = (el) => {
    if (!el) return false;
    const tag = (el.tagName || "").toLowerCase();
    return tag === "input" || tag === "textarea" || tag === "select" || !!el.isContentEditable;
  };
  let editorActive = false;
  root.addEventListener("pointerdown", () => { editorActive = true; }, true);
  const onDocPointer = (e) => { if (!root.contains(e.target)) editorActive = false; };
  document.addEventListener("pointerdown", onDocPointer, true);
  const onKey = (e) => {
    const z = e.key === "z" || e.key === "Z";
    const y = e.key === "y" || e.key === "Y";
    if (!(e.ctrlKey || e.metaKey) || (!z && !y)) return;
    if (!dialog.open && !editorActive && !root.contains(e.target)) return;
    if (isTypingTarget(e.target)) return;
    e.preventDefault();
    e.stopPropagation();
    if (y || (z && e.shiftKey)) redoLayout();
    else undoLayout();
  };
  document.addEventListener("keydown", onKey, true);
  cleanupListeners = () => {
    document.removeEventListener("pointerdown", onDocPointer, true);
    document.removeEventListener("keydown", onKey, true);
  };
  refreshHistBtns();

  const onRemoved = node.onRemoved; node.onRemoved = function () {
    clearInterval(iv);
    serial++;ref?.close();ref=null;dialog.remove();
    cleanupListeners();
    return onRemoved?.apply(this, arguments);
  };
}

app.registerExtension({
  name: "moss.manga.layout.editor",
  async beforeRegisterNodeDef(nodeType, nodeData) {
    if (nodeData.name !== NODE_LAYOUT && nodeData.name !== NODE_ZH) return;
    const zh = shouldUseChineseUi(nodeData.name);
    const onConfigureLayout = nodeType.prototype.onConfigure;
    nodeType.prototype.onConfigure = function (info) {
      try { migrateWidgetOrder(this); } catch (e) { console.warn("[MOSS layout] migrate", e); }
      const r = onConfigureLayout?.apply(this, arguments);
      try { clearLegacyLayoutCaption(this); } catch (_) {}
      return r;
    };

    const onSerializeLayout = nodeType.prototype.serialize;
    nodeType.prototype.serialize = function () {
      const data = onSerializeLayout ? onSerializeLayout.apply(this, arguments) : {};
      // Do not stamp "v2" on a node whose order could not be determined: doing so
      // would permanently lock an un-migrated legacy layout. New nodes (no
      // onConfigure) and confirmed v2/legacy nodes still get the marker.
      const unknown = this._mossOrderUnknown === true;
      if (data && typeof data === "object" && !unknown) {
        data.properties = data.properties || {};
        data.properties.moss_widget_order = "v2";
      }
      if (this.properties && typeof this.properties === "object" && !unknown) {
        this.properties.moss_widget_order = "v2";
      }
      return data;
    };

    const onCreated = nodeType.prototype.onNodeCreated;
    nodeType.prototype.onNodeCreated = function () {
      const r = onCreated?.apply(this, arguments);
      try {
        setup(this, { zh });
        const minW = zh ? 640 : 560;
        const minH = zh ? 780 : 700;
        this.setSize([Math.max(this.size?.[0] || 0, minW), Math.max(this.size?.[1] || 0, minH)]);
        // Second pass after ComfyUI finishes measuring widgets
        requestAnimationFrame(() => {
          this.setSize([Math.max(this.size?.[0] || 0, minW), Math.max(this.size?.[1] || 0, minH)]);
          app.graph?.setDirtyCanvas(true, true);
        });
      } catch (e) { console.error("[MOSS manga layout] editor failed, JSON widget remains editable", e); }
      return r;
    };
  },
});


/* Test/fixture exports — not used by ComfyUI runtime */
if (typeof window !== "undefined") {
  window.MOSS_MANGA_TEST = {
    BUILD_ID,
    KINDS, STYLES, KIND_DEFAULT_STYLE, KIND_ZH, STYLE_ZH,
    resolveStyle, parseChineseScript, mergeScriptBubblesIntoPanel, defaultBubbleGeom, ensureBubbleIds, deleteBubbleById,
    clampBubbleIntoPanel, bubblesOverlap, repackBubblesInPanel,
    TAIL_SIDES, TAIL_SIDE_ZH, TAIL_DIRS, TAIL_W_DEFAULT, TAIL_W_MIN, TAIL_W_MAX, TAIL_MIN_ASPECT, TAIL_MIN_LEN,
    resolveTail, tailGeometry, tailDirection, tailVisible, hasExplicitTail, shiftBubbleTail, defaultTailTip,
    presetRects,
    createLayoutHistory,
    quickLayoutChecks,
    validateLayoutObject,
    assignPanelIds, prepareInsets, boxInsideInset, insetContains, panelOrder,
    SHOT_OPTIONS,
    mossWidgetOrder, migrateWidgetOrder,
    shouldUseChineseUi, PANEL_SELECTED_EVENT, emitPanelSelected,
    PRESET_NAMES_ZH, PRESET_NAMES_EN, T_ZH, T_EN, NODE_LAYOUT, NODE_ZH,
    ADV_WIDGET_NAMES: ["layout_json"],
  };
}
