import { app } from '../../scripts/app.js';
const BUILD='v1.5.0';
const PANEL_SELECTED_EVENT = 'moss-manga-panel-selected';

/** ComfyUI 0.44 (frontend 1.57.x) migrateWidgetsValues drops the first saved
 *  widget value when widgets_values.length equals the forceInput-expanded
 *  slot count. Restore by field identity (state JSON / panel number / binding),
 *  never by raw input index, and write a 4-slot array on save so the next load
 *  is not equal-count-shifted. Empty binding "" is a real value and must be kept.
 */

function isPlainObject(v) {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

function isTextish(v) {
  return v == null || typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean';
}

/** Top-level shape only: used to recognise which widget slot holds state_json,
 *  so a malformed state is still preserved through widget-order migration. */
function isStateObject(o) {
  return isPlainObject(o) && Array.isArray(o.characters) && isPlainObject(o.panels);
}

/** Element-level validation for rendering: characters are objects with unique
 *  non-empty string ids, panels/actors are plain objects, actor records hold
 *  only scalar fields. */
function validateStateShape(o) {
  if (!isStateObject(o)) return false;
  const seen = new Set();
  for (const c of o.characters) {
    if (!isPlainObject(c)) return false;
    if (typeof c.id !== 'string' || !c.id.trim() || seen.has(c.id)) return false;
    seen.add(c.id);
    for (const k of ['identity', 'outfit', 'action', 'expression', 'gaze']) {
      if (Object.hasOwn(c, k) && !isTextish(c[k])) return false;
    }
  }
  for (const key of Object.keys(o.panels)) {
    const p = o.panels[key];
    if (!isPlainObject(p)) return false;
    if (Object.hasOwn(p, 'camera') && !isTextish(p.camera)) return false;
    if (Object.hasOwn(p, 'actors')) {
      if (!isPlainObject(p.actors)) return false;
      for (const aid of Object.keys(p.actors)) {
        const rec = p.actors[aid];
        if (!isPlainObject(rec)) return false;
        if (Object.hasOwn(rec, 'enabled') && rec.enabled != null && typeof rec.enabled !== 'boolean') return false;
        if (Object.hasOwn(rec, 'outfit_mode') && typeof rec.outfit_mode !== 'string') return false;
        for (const k of ['outfit', 'action', 'expression', 'gaze']) {
          if (Object.hasOwn(rec, k) && !isTextish(rec[k])) return false;
        }
      }
    }
  }
  return true;
}

function isStateLike(v) {
  try { return isStateObject(JSON.parse(String(v))); } catch (_) { return false; }
}

function isStateJson(v) {
  try { return validateStateShape(JSON.parse(String(v))); } catch (_) { return false; }
}

function isPanelNumber(v) {
  if (v === '' || v === undefined || v === null) return false;
  if (typeof v === 'number') return Number.isFinite(v);
  if (typeof v === 'string' && v.trim() !== '' && !v.trim().startsWith('{') && !v.trim().startsWith('[')) {
    return Number.isFinite(Number(v));
  }
  return false;
}

function canonicalizeRecord(vals) {
  const out = { state_json: undefined, selected_panel: undefined, vocab_transfer: undefined, transfer_binding_json: undefined, foundState: false };
  if (!Array.isArray(vals)) return out;
  const idx = vals.findIndex(isStateLike);
  if (idx < 0) return out;
  out.foundState = true;
  out.state_json = String(vals[idx]);
  const after = vals.slice(idx + 1);
  let i = 0;
  if (after.length && isPanelNumber(after[0])) {
    out.selected_panel = Math.max(1, Math.round(Number(after[0])));
    i = 1;
  }
  const rest = after.slice(i);
  if (rest.length >= 1) out.vocab_transfer = rest[0] == null ? '' : String(rest[0]);
  if (rest.length >= 2) out.transfer_binding_json = rest[1] == null ? '' : String(rest[1]);
  return out;
}

function canonicalizeArray(vals) {
  const r = canonicalizeRecord(vals);
  if (!r.foundState) return null;
  return [
    r.state_json,
    r.selected_panel ?? 1,
    r.vocab_transfer ?? '',
    r.transfer_binding_json ?? '',
  ];
}

function canonicalizeFromNodeInfo(info) {
  if (!info) return null;
  const fromPos = canonicalizeArray(info.widgets_values);
  if (fromPos) return fromPos;
  const named = info.widgets_values_named;
  if (named && isStateLike(named.state_json)) {
    return [
      String(named.state_json),
      isPanelNumber(named.selected_panel) ? Math.max(1, Math.round(Number(named.selected_panel))) : 1,
      named.vocab_transfer != null ? String(named.vocab_transfer) : '',
      named.transfer_binding_json != null ? String(named.transfer_binding_json) : '',
    ];
  }
  return null;
}

function collectWidgetsByName(node) {
  const w = (name) => node.widgets?.find((x) => x.name === name);
  const stateW = w('state_json'), panelW = w('selected_panel'), vocabW = w('vocab_transfer'), bindW = w('transfer_binding_json');
  if (!stateW) return null;
  return [
    stateW.value == null ? '' : String(stateW.value),
    panelW && Number.isFinite(Number(panelW.value)) ? Math.max(1, Math.round(Number(panelW.value))) : 1,
    vocabW && vocabW.value != null ? String(vocabW.value) : '',
    bindW && bindW.value != null ? String(bindW.value) : '',
  ];
}

function applyWidgetsByName(node, canon) {
  if (!node || !canon) return false;
  const set = (name, value) => {
    const widget = node.widgets?.find((x) => x.name === name);
    if (!widget) return;
    if (widget.value === value) return;
    widget.value = value;
    try { widget.callback?.(value); } catch (_) {}
  };
  set('state_json', canon[0]);
  set('selected_panel', canon[1]);
  set('vocab_transfer', canon[2]);
  set('transfer_binding_json', canon[3]);
  return isStateLike(canon[0]);
}

function syncNamed(infoOrData, canon) {
  if (!infoOrData || !canon) return;
  if (infoOrData.widgets_values_named && typeof infoOrData.widgets_values_named === 'object') {
    infoOrData.widgets_values_named.state_json = canon[0];
    infoOrData.widgets_values_named.selected_panel = canon[1];
    infoOrData.widgets_values_named.vocab_transfer = canon[2];
    infoOrData.widgets_values_named.transfer_binding_json = canon[3];
  }
}

function patchStructuredPrototype(type) {
  if (!type || !type.prototype || type.prototype.__mossT268Patched) return;
  type.prototype.__mossT268Patched = true;
  const oldConfigure = type.prototype.configure;
  type.prototype.configure = function (info) {
    let nextInfo = info;
    const canon = info ? canonicalizeFromNodeInfo(info) : null;
    if (canon) {
      nextInfo = Object.assign({}, info, { widgets_values: canon.slice() });
      if (info.widgets_values_named && typeof info.widgets_values_named === 'object') {
        nextInfo.widgets_values_named = Object.assign({}, info.widgets_values_named);
        syncNamed(nextInfo, canon);
      }
    }
    const args = (nextInfo === info) ? arguments : [nextInfo].concat(Array.prototype.slice.call(arguments, 1));
    const r = oldConfigure?.apply(this, args);
    if (canon) applyWidgetsByName(this, canon);
    return r;
  };
  const oldSerialize = type.prototype.serialize;
  type.prototype.serialize = function () {
    const d = oldSerialize?.apply(this, arguments);
    try {
      const canon = collectWidgetsByName(this);
      if (d && canon) {
        // Always 4 named slots. Never pop an empty binding; never append a dummy ""
        // that would make value count equal the forceInput-expanded input count.
        d.widgets_values = canon.slice();
        syncNamed(d, canon);
      }
    } catch (e) { console.warn('[MOSS t268 serialize]', e); }
    return d;
  };
}

function repairGraphNodes(graph) {
  const nodes = graph?.nodes || graph?._nodes || [];
  let n = 0;
  for (const node of nodes) {
    if (node?.comfyClass !== 'MOSSStructuredPrompt' && node?.type !== 'MOSSStructuredPrompt') continue;
    const canon = canonicalizeArray(node.widgets_values) || collectWidgetsByName(node);
    if (canon && isStateLike(canon[0])) {
      applyWidgetsByName(node, canon);
      n++;
    }
  }
  return n;
}


/** Update selected_panel from the layout editor. Does not change scope or actor. */
function applyLayoutPanelSelection(pw, panelNo) {
  const raw = Number(panelNo);
  if (!pw || !Number.isFinite(raw) || raw < 1) return false;
  const n = Math.max(1, Math.round(raw));
  if (Number(pw.value) === n) return true;
  pw.value = n;
  if (typeof pw.callback === 'function') pw.callback(n);
  return true;
}

function resolvedOutfit(state, panelNo, actorId){
  const actor=(state.characters||[]).find(a=>a.id===actorId);
  let value=actor?.outfit||'';
  let sourcePanel=0;
  const nMax=Math.max(1, Number(panelNo)||1);
  for(let n=1;n<=nMax;n++){
    const ov=state.panels?.[String(n)]?.actors?.[actorId];
    if(ov && Object.prototype.hasOwnProperty.call(ov,'outfit')){
      value=ov.outfit;
      sourcePanel=n;
    }
  }
  const source=sourcePanel===0?'character':(sourcePanel===nMax?'override':'previous');
  return {value, source, sourcePanel};
}

function outfitTimeline(state, actorId, maxPanel){
  const rows=[];
  const nMax=Math.max(1, Number(maxPanel)||1);
  for(let n=1;n<=nMax;n++) rows.push({n, ...resolvedOutfit(state,n,actorId)});
  return rows;
}
function visibleOutfitForSlots(state,ids,position,actorId){
  if(!ids.length)return resolvedOutfit(state,position,actorId);
  const key=ids[position-1];
  if(key===undefined)return resolvedOutfit(state,position,actorId);
  const ordered=[...ids].sort((a,b)=>a-b);
  const timeline={...state,panels:Object.fromEntries(ordered.map((id,i)=>[i+1,state.panels?.[id]]))};
  const result=resolvedOutfit(timeline,ordered.indexOf(key)+1,actorId);
  if(result.sourcePanel)result.sourcePanel=ids.indexOf(ordered[result.sourcePanel-1])+1;
  return result;
}
function outfitRowsForSlots(state,ids,actorId,maxPanel){
  const nMax=Math.max(1, Number(maxPanel)||ids.length||1);
  return Array.from({length:nMax},(_,i)=>({n:i+1,...visibleOutfitForSlots(state,ids,i+1,actorId)}));
}
// Keep the legacy outfit key in sync: Python distinguishes missing from empty.
function outfitModeFor(record) {
  return Object.hasOwn(record ?? {}, 'outfit') ? 'override' : 'inherit';
}
function setPanelOutfitMode(record, mode, value = '') {
  if (mode === 'inherit') delete record.outfit;
  else if (mode === 'override') record.outfit = value;
  else throw Error('无效的服装模式');
  record.outfit_mode = mode;
}
function pruneEmptyPanelActor(state,slotId,actorId){
  const panels=state?.panels,panel=panels?.[String(slotId)],actors=panel?.actors,actor=actors?.[actorId];
  if(!actor||Object.keys(actor).length)return false;
  delete actors[actorId];if(!Object.keys(actors).length)delete panel.actors;
  if(!Object.keys(panel).length)delete panels[String(slotId)];return true;
}

let radioGroup = 0;

/** Character-card JSON helpers (export/import). Accepts an array or {characters:[...]}. */
function normalizeCharacterCards(data){
 const arr=Array.isArray(data)?data:(data&&Array.isArray(data.characters)?data.characters:null);
 if(!arr)return {ok:false,error:'JSON 里没有 characters 数组（应为数组或 {characters:[...]}）'};
 const out=[],seen=new Set();
 for(const raw of arr){
  if(!raw||typeof raw!=='object')continue;
  const id=String(raw.id??'').trim();
  if(!id||seen.has(id))continue;
  seen.add(id);
  const c={id};
  // Keep only fields present in the file so a partial card does not wipe an
  // existing character's outfit/action when merged.
  for(const k of ['identity','outfit','action','expression','gaze'])if(Object.prototype.hasOwnProperty.call(raw,k))c[k]=String(raw[k]??'');
  out.push(c);
 }
 if(!out.length)return {ok:false,error:'没有有效人物卡（每张至少要有非空 id）'};
 return {ok:true,cards:out};
}
function mergeCharacterCards(existing,incoming){
 const out=Array.isArray(existing)?existing.map(c=>({...c})):[];
 const fields=['identity','outfit','action','expression','gaze'];
 for(const c of incoming||[]){
  if(!c||!c.id)continue;
  const i=out.findIndex(x=>x.id===c.id);
  if(i>=0){
   const m={...out[i]};
   for(const k of fields)if(Object.prototype.hasOwnProperty.call(c,k))m[k]=c[k];
   out[i]=m;
  }else{
   const m={id:c.id};
   for(const k of fields)m[k]=Object.prototype.hasOwnProperty.call(c,k)?c[k]:'';
   out.push(m);
  }
 }
 return out;
}

/* ---------- ⑤ 人物状态编译：前端词库与联想（纯 UI，不参与后端编译） ---------- */

// 下拉预设：存纯英文 tag，前端不解释含义。
const GAZE_PRESETS = [
  { zh: '看镜头', tag: 'looking at viewer' },
  { zh: '看前方', tag: 'looking ahead' },
  { zh: '看侧面', tag: 'looking to the side' },
  { zh: '回头看', tag: 'looking back' },
  { zh: '低头看', tag: 'looking down' },
  { zh: '抬头看', tag: 'looking up' },
  { zh: '看向远处', tag: 'looking afar' },
  { zh: '彼此对视', tag: 'looking at another' },
  { zh: '闭眼', tag: 'closed eyes' },
  { zh: '半眯眼', tag: 'half-closed eyes' },
];
const SHOT_PRESETS = [
  { zh: '大特写', tag: 'close-up' },
  { zh: '脸部特写', tag: 'face focus' },
  { zh: '胸像 / 半身', tag: 'upper body' },
  { zh: '牛仔镜头 / 齐腰', tag: 'cowboy shot' },
  { zh: '全身', tag: 'full body' },
  { zh: '俯视', tag: 'from above' },
  { zh: '仰视', tag: 'from below' },
  { zh: '背影', tag: 'from behind' },
  { zh: '正侧面', tag: 'from side' },
  { zh: '斜角镜头', tag: 'dutch angle' },
];

// 表情分组只列词库插件（ComfyUI-MOSS-Anima-Vocab-Adapter）自己的子分组，不自带词条，
// 也不在前端拼检索词——那等于让用户点一下再搜一遍，纯属多余。
// 全部 = 插件的「表情」子分组；生理反应不进表情，角色 / 梗图词条由 filterVocabTags 剔除。
const EXPRESSION_GROUPS = [
  { key: '', zh: '全部', subgroup: 'expression:表情' },
  { key: 'kaomoji', zh: '颜文字', subgroup: 'expression:颜文字' },
];
const SUGGEST_PAGE = 12;
// 身份 / 外貌分组：全部来自词库插件的真实子分组。people:角色 整组不进——里面是
// name_connection / pairing_name 这类命名关系词和作品专属角色名，角色走「搜角色」。
const IDENTITY_GROUPS = [
  { key: 'job', zh: '身份/职业', subgroup: 'people:身份/职业', main: 'people' },
  { key: 'race', zh: '种族', subgroup: 'people:种族', main: 'people' },
  { key: 'body', zh: '体型', subgroup: 'people:体型', main: 'people' },
  { key: 'looks', zh: '外貌', subgroup: 'appearance:身体', main: 'appearance' },
  { key: 'eyes', zh: '眼睛', subgroup: 'appearance:眼睛', main: 'appearance' },
];
const SUGGEST_FETCH = 100;      // 插件单次上限
const MIN_SUGGEST_COUNT = 100;  // 联想条热度门槛（插件浏览门槛是 500，这里放宽以覆盖更多表情/动作词）
const MEME_RE = /(^|[_(])meme([)_]|$)/i;
const PAREN_RE = /\(([^)]*)\)/;
// 括号里是通用限定词的保留；作品 / 角色 / 梗图 / 性向限定词一律剔除。
const GENERIC_QUALIFIERS = new Set([
  'expression', 'gesture', 'pose', 'action', 'object', 'animated', 'dance', 'music', 'ornament',
  'weapon', 'style', 'color', 'colour', 'species', 'animal', 'taste', 'flower', 'sport', 'song',
  'template', 'phrase', 'tank', 'relationship', 'nonsexual', 'card', 'item', 'food', 'drink',
  'vehicle', 'instrument', 'body', 'clothing', 'accessory', 'emote', 'series', 'game',
]);

/** The segment being typed: text between the last comma before the caret and
 *  the next comma after it. Everything before/after is left untouched. */
function segmentAt(text, caret) {
  const s = String(text ?? '');
  const pos = Math.max(0, Math.min(Number.isFinite(caret) ? caret : s.length, s.length));
  let start = 0;
  for (let i = pos - 1; i >= 0; i--) { if (s[i] === ',' || s[i] === '，') { start = i + 1; break; } }
  let end = s.length;
  for (let i = pos; i < s.length; i++) { if (s[i] === ',' || s[i] === '，') { end = i; break; } }
  return { head: s.slice(0, start), segment: s.slice(start, pos), tail: s.slice(end), start, end, caret: pos };
}

/** Replace the current segment with the picked tag; append ", " only when no
 *  comma already follows, so a click can never produce a double comma.
 *  The value is written verbatim: the vocab plugin already returns the space
 *  form and exempts kaomoji, so the front end must not reformat it. */
function insertTagAtSegment(text, caret, value) {
  const seg = segmentAt(text, caret);
  const v = String(value ?? '');
  if (!v.trim()) return { text: String(text ?? ''), caret: seg.caret, changed: false };
  let head = seg.head;
  if (head && /[,，]$/.test(head)) head += ' ';
  const next = seg.tail ? head + v + seg.tail : head + v + ', ';
  return { text: next, caret: head.length + v.length + (seg.tail ? 0 : 2), changed: true };
}

/** Once the caret segment reads like free-form English prose (3+ spaces, no
 *  Chinese), the user is continuing a sentence, not looking for a tag: the bar
 *  steps aside so nothing competes with what they are typing. A short keyword
 *  or any Chinese term still searches. */
function looksLikeSentence(text) {
  const s = String(text ?? '').trim();
  if (!s || /[\u4e00-\u9fff]/.test(s)) return false;
  return (s.match(/\s+/g) || []).length >= 3;
}

/** 角色按钮文案：中文名在前、原始 tag 在后；词库没给中文名时只显示 tag。
 *  写入的永远是 tag 本身——括号在提示词里会被当成权重语法。 */
function characterLabel(t) {
  const zh = String((t && (t.translation || t.cn)) || '').trim();
  const tag = String((t && t.tag) || '');
  return zh ? `${zh} (${tag})` : tag;
}

/** Client-side paging, used for keyword search (the plugin's totals count rows
 *  the filter drops, so server paging would drift). */
function slicePage(items, page, size) {
  const total = items.length;
  const pages = Math.max(1, Math.ceil(total / size));
  const p = Math.max(0, Math.min(page, pages - 1));
  return { items: items.slice(p * size, p * size + size), total, pages, page: p };
}

/** 身份 / 外貌分组里那些「压根不是描述」的词：元信息、人物关系、作品专属角色名、
 *  解剖器官。只列一眼就能判死的，不做语义猜测，免得误伤正常词。
 *  appearance 的解剖词在 R18 开关打开时放行。 */
/** 作品专属制服 / 服装（198 条）。这类词基本跟着角色触发词一起出，单独点选没有意义，
 *  还会把提示词撑长。清单按「通用词白名单以外的制服类词条」离线生成后人工核对，
  *  只做精确匹配，不做模糊规则，免得误伤 school_uniform / one-piece_swimsuit 这类通用词。 */
const FRANCHISE_CLOTHING = new Set([
  "a_certain_high_school_uniform", "achiga_school_uniform", "advanced_nurturing_high_school_uniform",
  "akademiya_uniform", "akatsuki_uniform", "ama_usa_an_uniform", "amestris_military_uniform",
  "anakt_garden_uniform", "anzio_military_uniform", "anzio_school_uniform", "aria_company_uniform",
  "asahiyama_high_school_uniform", "ashford_academy_school_uniform", "ashigaya_high_school_uniform",
  "asticassia_school_uniform", "aurelia_academy_school_uniform", "azumanga_daioh's_school_uniform",
  "bc_freedom_military_uniform", "bc_freedom_school_uniform", "blueberry_academy_school_uniform",
  "cafe_lycoreco_uniform", "chaldea_master_uniform", "chaldea_staff_uniform", "chi-hatan_military_uniform",
  "chuo_tanegashima_high_school_uniform", "delmogeny_uniform", "demon_slayer_uniform",
  "doki_doki_literature_club_school_uniform", "eden_academy_school_uniform", "fleur_de_lapin_uniform",
  "fourth_east_high_school_uniform", "frankenstein's_monster_costume", "fuuka_academy_school_uniform",
  "fuurinkan_high_school_uniform", "galaxy_expedition_team_survey_corps_uniform",
  "galaxy_team_survey_corps_uniform", "garreg_mach_monastery_uniform", "gekkoukan_high_school_uniform",
  "griffin_&_kryuger_military_uniform", "hakuo_school_uniform", "hanasakigawa_school_uniform",
  "haneoka_school_uniform", "hasu_no_sora_school_uniform", "hatsuboshi_gakuen_school_uniform",
  "hebijo_academy_school_uniform", "hekiho_academy_school_uniform", "herensuge_girls_academy_school_uniform",
  "hikarizaka_private_high_school_uniform", "himematsu_academy_school_uniform", "himeya_company_uniform",
  "hogwarts_school_uniform", "hololive_dance_practice_uniform", "hololive_summer_2023_swimsuit",
  "homurabara_academy_elementary_school_uniform", "homurabara_academy_school_uniform",
  "hope's_peak_academy_school_uniform", "hoshinoumi_academy_school_uniform", "hoto_cocoa's_school_uniform",
  "hyakkaou_academy_school_uniform", "icho_private_high_school_uniform", "infinite_stratos_academy_school_uniform",
  "itan_private_high_school_uniform", "jujutsu_tech_uniform", "juuban_middle_school_uniform",
  "kafuu_chino's_school_uniform", "kami_high_school_uniform", "kamihama_university_affiliated_school_uniform",
  "kanba_girls_high_school_uniform", "kanon_school_uniform", "karakura_high_school_uniform",
  "kazamatsuri_institute_high_school_uniform", "keizoku_military_uniform", "keizoku_school_uniform",
  "kibina_high_school_uniform", "kibito_high_school_uniform", "kita_high_school_uniform",
  "kitauji_high_school_uniform", "kiyosumi_school_uniform", "kobeya_uniform", "konohagakure_shinobi_uniform",
  "kourindou_tengu_costume", "kousaka_kirino's_school_uniform", "kouyouen_academy_school_uniform",
  "kuoh_academy_school_uniform", "kuromorimine_military_uniform", "kuromorimine_school_uniform",
  "last_defense_academy_school_uniform", "lillian_girls'_academy_school_uniform", "little_busters!_school_uniform",
  "liu_association_south_uniform", "ludvico_private_girls'_academy_school_uniform", "luna_nova_school_uniform",
  "lycoris_uniform", "lydian_academy_school_uniform", "mayqueen_maid_uniform", "megurigaoka_high_school_uniform",
  "meiji_schoolgirl_uniform", "misaki_high_school_uniform", "mitakihara_school_uniform",
  "miyamasuzaka_girls'_academy_school_uniform", "mizuka_academy_school_uniform", "moegi_high_school_uniform",
  "motosu_school_uniform", "nami_junior_high_school_uniform", "nanairogaoka_middle_school_uniform",
  "nanamori_school_uniform", "naoetsu_high_school_uniform", "naranja_academy_school_uniform",
  "national_shin_ooshima_school_uniform", "night_raven_college_school_uniform", "nijigasaki_school_uniform",
  "nijisanji_idol_uniform", "nijisanji_matching_outfit", "nohrian_maid_uniform",
  "odaiba_girls_high_school_uniform", "ohananomitsu_high_school_uniform", "ooarai_military_uniform",
  "ooarai_naval_school_uniform", "ooarai_school_uniform", "oohashi_high_school_uniform", "orange_planet_uniform",
  "otonokizaka_school_uniform", "paprika_private_academy_school_uniform", "paradis_military_uniform",
  "pravda_military_uniform", "pravda_school_uniform", "pseudo-tokyo_school_uniform",
  "qifrey's_atelier_apprentice_uniform", "rabbit_house_uniform", "raimon_soccer_uniform",
  "reien_girl's_academy_school_uniform", "rhodes_island_uniform", "roswaal_mansion_maid_uniform",
  "ryouou_school_uniform", "sailor_senshi_uniform", "sainan_high_school_uniform", "sakugawa_school_uniform",
  "sakuragaoka_high_school_uniform", "salt_middle_school_uniform", "satogahama_baseball_uniform",
  "saunders_military_uniform", "saunders_school_uniform", "seiren_academy_school_uniform",
  "seisho_music_academy_school_uniform", "seishou_elementary_school_uniform", "seishou_music_academy_uniform",
  "selection_university_military_uniform", "shibahama_high_school_uniform", "shimokitazawa_high_school_uniform",
  "shinda_sekai_sensen_uniform", "shuka_high_school_uniform", "shuuchiin_academy_school_uniform",
  "shuujin_academy_school_uniform", "sobu_high_school_uniform", "souya_high_school_uniform",
  "st._chronica_academy_school_uniform", "st._gloriana's_military_uniform", "st._gloriana's_school_uniform",
  "st._hermelin_school_uniform", "st._theresa's_girls_academy_school_uniform", "starlight_academy_school_uniform",
  "suimei_academy_school_uniform", "summer_pockets_school_uniform", "team_magma_uniform", "team_rocket_uniform",
  "tohmi_higashi_high_school_uniform", "tokisadame_school_uniform", "tokiwadai_school_gym_uniform",
  "tokiwadai_school_uniform", "tokyo-3_middle_school_uniform", "tomoeda_elementary_school_uniform",
  "tootsuki_saryou_ryouri_gakuen_uniform", "towano_high_school_uniform", "toyogasaki_academy_school_uniform",
  "tracen_school_uniform", "tracen_swimsuit", "tracen_training_uniform", "trinity_general_school_swimsuit",
  "tsab_air_military_uniform", "tsab_ground_military_uniform", "tsukinomori_school_uniform",
  "tsuwabuki_high_school_uniform", "u.a._gym_uniform", "u.a._school_uniform", "uranohoshi_school_uniform",
  "uva_academy_school_uniform", "wagnaria_uniform", "wandenreich_uniform", "yamabuki_high_school_uniform",
  "yamaku_high_school_uniform", "yasogami_school_uniform", "yokosuka_girls_marine_high_school_uniform",
  "yotsuba_university_affiliated_junior_high_school_uniform", "youtou_high_school_uniform",
  "yuigaoka_school_uniform", "yumenosaki_school_uniform", "yurigaoka_girls_academy_school_uniform",
  "yuyushiki's_school_uniform"
]);

const SCOPE_DENY = {
  people: /^(male_focus|female_focus|hetero|yuri|no_humans|everyone|too_many|people|multiple_persona|\d+others|\d+boys|\d+girls|age_difference|aged_down|aged_up|interracial|mixed-sex_bathing|female_pervert|male_pervert|borrowed_character|name_connection|object_namesake|pairing_name|ship_name|historical_name_connection|genderswap.*)$/,
  appearance: /(penis|pussy|vagina|anus|testicle|pubic|groin|clitoris|labia|areola|nipple|semen|erection|scrotum|perineum)/,
  clothing: FRANCHISE_CLOTHING,
};

/** Drop what must never reach an expression / action / identity / outfit field:
 *  - 画家 / 作品 / 角色 / 元信息（category != 0 或插件判定不可浏览）
 *  - 梗图标签（*_(meme) 之类）
 *  - 括号里带作品 / 角色名的词条（smile_(e.g.o)、xxx_(idolmaster) 这类）
 *  - 表情框里的「生理反应」子分组
 *  - SCOPE_DENY 里各作用域自己的无效词
 *  - strict 模式下再套一次热度门槛，滤掉长尾组合词
 *  颜文字整体放行；起手式 / 人工词表不受热度门槛影响。
 *  scope='character' 是另一套口径：动漫角色就是 category=4、只可搜不可浏览、
 *  括号里必然是作品名，所以只认角色本身，其余规则全部让路。 */
function filterVocabTags(tags, { scope = '', scopes = null, strict = true, r18 = false } = {}) {
  const set = new Set(scopes || (scope ? [scope] : []));
  return (tags || []).filter((t) => {
    if (!t || typeof t.tag !== 'string' || !t.tag) return false;
    if (set.has('character')) return t.category === 4 && !MEME_RE.test(t.tag);
    if (t.category !== 0) return false;
    if (t.browse === false) return false;
    if (MEME_RE.test(t.tag)) return false;
    if (set.has('expression') && t.semantic_sub === '生理反应') return false;
    for (const s of set) {
      const deny = SCOPE_DENY[s];
      if (!deny || (s === 'appearance' && r18)) continue;
      if (deny instanceof Set ? deny.has(t.tag) : deny.test(t.tag)) return false;
    }
    if (!t.is_kaomoji) {
      const m = PAREN_RE.exec(t.tag);
      if (m && !GENERIC_QUALIFIERS.has(m[1].trim().toLowerCase())) return false;
    }
    if (strict && !t.is_starter && !t.is_kaomoji && !t.is_curated && (t.post_count || 0) < MIN_SUGGEST_COUNT) return false;
    return true;
  });
}

/** Build the /moss_vocab/search bodies for one bar state. Pure, so it is unit-tested.
 *  A typed term wins over the group chip. Browse modes page on the server
 *  (offset / limit); keyword search fetches once and pages client-side after
 *  filtering, because the plugin's totals count rows we drop. */
function vocabRequests({ scope, mains = null, searchMains = null, term = '', group = '', page = 0, pageSize = SUGGEST_PAGE, r18 = false, groups = EXPRESSION_GROUPS }) {
  const g = groups.find((x) => x.key === group) || groups[0];
  const hide_nsfw = !r18;
  const offset = Math.max(0, page) * pageSize;
  const q = String(term).trim();
  const m = searchMains || mains || [scope];
  if (q) {
    return { mode: 'search', clientPaged: true, strict: true, scopes: m,
      bodies: [{ query: q, mode: 'precision', mains: m, limit: SUGGEST_FETCH, offset: 0, hide_nsfw }] };
  }
  if (g && g.subgroup) {
    return { mode: 'browse', clientPaged: false, strict: true, scopes: [g.main || scope],
      bodies: [{ query: '', mode: 'category', subgroup: g.subgroup, limit: pageSize, offset, hide_nsfw }] };
  }
  return { mode: 'browse', clientPaged: false, strict: true, scopes: [scope],
    bodies: [{ query: '', mode: 'category', mains: mains || [scope], limit: pageSize, offset, hide_nsfw }] };
}

app.registerExtension({name:'moss.structured.safe',
 async beforeRegisterNodeDef(type,data){
 if(data.name!=='MOSSStructuredPrompt')return;
 patchStructuredPrototype(type);
 const old=type.prototype.onNodeCreated;
 type.prototype.onNodeCreated=function(){const out=old?.apply(this,arguments);const node=this;
 const sw=node.widgets.find(w=>w.name==='state_json'),pw=node.widgets.find(w=>w.name==='selected_panel'),tw=node.widgets.find(w=>w.name==='vocab_transfer'),bw=node.widgets.find(w=>w.name==='transfer_binding_json');
  const root = document.createElement('div');
  root.className = 'moss-roles';
  const radioName = 'moss-outfit-' + (++radioGroup);
  let state, actorId = '', history = [], future = [], previewBusy = false, suppressRender = false;
  let profileOpen = false, sceneOpen = false, styleOpen = false, toolsOpen = false, vocabOpen = false, historyOpen = false, rawOpen = false;
  let search = '', queryTimer, querySerial = 0, category = 'hide', searchMode = 'precision', destination = 'action', scope = 'panel';
  const push = () => { history.push(sw.value); if(history.length > 40) history.shift(); future = []; };
  function commit(value, notify) {
    suppressRender = true;
    try { sw.value = value; if (notify) sw.callback?.(value); }
    finally { suppressRender = false; }
    app.graph?.setDirtyCanvas(true,true);
    if (notify) render();
  }
  function change(fn) { push(); fn(); commit(JSON.stringify(state), true); }
  function undo(from, to) { if(from.length){ to.push(sw.value); commit(from.pop(), true); } }
  function el(tag, text, cls) {
    const e = document.createElement(tag);
    if (text != null) e.textContent = text;
    if (cls) e.className = cls;
    return e;
  }
  function button(text, fn, title = text) {
    const b = el('button',text); b.type = 'button'; b.title = title;
    b.setAttribute('aria-label',title); b.onclick = e => { e.preventDefault(); fn(); };
    return b;
  }
  function row(...children) { const r = el('div',null,'mr-row'); r.append(...children); return r; }
  function select(label, entries, value, fn) {
    const s = el('select'); s.setAttribute('aria-label',label);
    for(const [v,t] of entries){ const opt = el('option',t); opt.value = v; s.append(opt); }
    s.value = value; s.onchange = () => fn(s.value); return s;
  }
  function field(parent, label, value, write, hint = '', opts = null) {
    const area = el('textarea'), head = row(el('span',label));
    area.rows = 1; area.value = value ?? ''; area.placeholder = hint;
    area.setAttribute('aria-label',label);
    let started = false;
    const fit = () => { area.style.height = 'auto'; area.style.height = Math.min(120,Math.max(34,area.scrollHeight+2))+'px'; };
    // Click-to-insert path: same undo grouping as typing, but the DOM stays alive
    // so the caret and focus are not thrown away by a full re-render.
    const apply = (text, caret) => {
      if(!started){ push(); started = true; }
      area.value = text; write(text); commit(JSON.stringify(state), false); fit();
      if(caret != null){ try { area.setSelectionRange(caret, caret); } catch (_) {} }
    };
    area.onblur = () => { started = false; };
    area.oninput = () => {
      if(!started){ push(); started = true; }
      write(area.value); commit(JSON.stringify(state), false); fit();
    };
    parent.append(head,area); requestAnimationFrame(fit);
    if(opts && opts.suggest) attachSuggest(area, parent, opts.suggest, apply);
    if(opts && opts.character) attachCharacterSearch(area, parent, apply);
    return {head,area};
  }

  /** Inline pill bar under a textarea, backed by the vocab plugin's
   *  /moss_vocab/search endpoint (paged with offset / limit). Click-only: no
   *  keydown handler is ever registered, so Space / Enter / Tab keep typing
   *  normally and nothing here touches the canvas zoom or drag handlers. */
  function attachSuggest(area, parent, cfg, apply) {
    const bar = el('div',null,'mr-suggest');
    bar.hidden = true;
    parent.append(bar);
    const scope = cfg.scope;                      // 'expression' | 'action'
    let groups = cfg.groups || [{ key: '', zh: '全部' }];
    let group = '', page = 0, r18 = false, timer = 0, serial = 0;
    let items = [], total = 0, pages = 1, status = '';

    const post = async (body) => {
      const r = await fetch('/moss_vocab/search', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
      });
      if(!r.ok) throw Error(r.status === 404 ? '未安装词库插件（ComfyUI-MOSS-Anima-Vocab-Adapter）' : 'HTTP ' + r.status);
      const data = await r.json();
      if(!data || data.success === false) throw Error((data && data.message) || '词库响应无效');
      return data;
    };

    const pill = (t) => {
      const text = t.text || t.tag;
      const zh = t.translation || t.cn || '';
      const b = button(`${zh} (${text})`, () => {
        const r = insertTagAtSegment(area.value, area.selectionStart, text);
        if(!r.changed) return;
        apply(r.text, r.caret);
        area.focus();
        refresh();
      }, `${zh} · ${text}${t.post_count ? ' · ' + t.post_count : ''}`);
      b.className = 'mr-pill';
      if(t.nsfw) b.classList.add('mr-nsfw');
      b.onmousedown = (e) => e.preventDefault();   // keep focus in the textarea
      return b;
    };

    function draw() {
      bar.replaceChildren();
      const chips = el('div',null,'mr-groups');
      for(const g of groups){
        const b = button(g.zh, () => { group = g.key; page = 0; refresh(); }, '只看'+g.zh);
        if(g.key === group) b.setAttribute('aria-pressed','true');
        b.onmousedown = (e) => e.preventDefault();
        chips.append(b);
      }
      const r18Btn = button('R18', () => { r18 = !r18; page = 0; refresh(); }, '显示 / 隐藏 R18 词条');
      r18Btn.className = 'mr-r18';
      if(r18) r18Btn.setAttribute('aria-pressed','true');
      r18Btn.onmousedown = (e) => e.preventDefault();
      chips.append(r18Btn);
      bar.append(chips);
      if(status){ bar.append(el('small',status)); bar.hidden = false; return; }
      if(!items.length){ bar.append(el('small','无匹配词条')); bar.hidden = false; return; }
      const pills = el('div',null,'mr-pills');
      for(const t of items) pills.append(pill(t));
      bar.append(pills);
      const pager = el('div',null,'mr-pager');
      const prev = button('‹ 上一页', () => { if(page > 0){ page--; refresh(); } }, '上一页');
      const next = button('下一页 ›', () => { if(page < pages - 1){ page++; refresh(); } }, '下一页');
      prev.disabled = page <= 0; next.disabled = page >= pages - 1;
      prev.onmousedown = next.onmousedown = (e) => e.preventDefault();
      pager.append(prev, el('small',`第 ${page + 1} / ${pages} 页 · 共 ${total} 条`), next);
      bar.append(pager);
      bar.hidden = false;
    }

    async function refresh() {
      const my = ++serial;
      const term = segmentAt(area.value, area.selectionStart).segment.trim();
      // 正在续写自然语言：联想条让路，不查询、不占位、不抢注意力。
      if(looksLikeSentence(term)){ items = []; total = 0; pages = 1; status = ''; bar.hidden = true; return; }
      status = '查询中…';
      draw();
      try {
        const req = vocabRequests({ scope, mains: cfg.mains || null, searchMains: cfg.searchMains || null, term, group, page, r18, groups });
        const results = await Promise.all(req.bodies.map(post));
        if(my !== serial) return;
        const clean = filterVocabTags(results[0].tags || [], { scopes: req.scopes, strict: req.strict, r18 });
        if(req.clientPaged){
          const sliced = slicePage(clean, page, SUGGEST_PAGE);
          items = sliced.items; total = sliced.total; pages = sliced.pages; page = sliced.page;
        }else{
          const d = results[0];
          items = clean;
          total = d.total_available ?? clean.length;
          pages = Math.max(1, Math.ceil(total / SUGGEST_PAGE));
        }
        status = '';
      } catch (e) {
        if(my !== serial) return;
        items = []; total = 0; pages = 1;
        status = '词库不可用：' + (e && e.message ? e.message : e);
      }
      draw();
    }

    if(cfg.loadGroups){
      cfg.loadGroups().then((g) => { groups = g; if(!bar.hidden) refresh(); }).catch(() => {});
    }
    const schedule = () => { clearTimeout(timer); timer = setTimeout(() => { page = 0; refresh(); }, 120); };
    area.addEventListener('focus', () => { page = 0; refresh(); });
    area.addEventListener('blur', () => { clearTimeout(timer); serial++; bar.hidden = true; });
    area.addEventListener('input', schedule);
    area.addEventListener('keyup', schedule);     // read-only: never intercepts a key
    area.addEventListener('mouseup', schedule);
    return bar;
  }

  /** Chips come from the plugin's own subgroups, so the front end never
   *  hard-codes a taxonomy it does not own. */
  const subgroupCache = {};
  async function loadSubgroups(groupId, { all = true } = {}) {
    const cacheKey = groupId + (all ? ':all' : '');
    if(subgroupCache[cacheKey]) return subgroupCache[cacheKey];
    const out = all ? [{ key: '', zh: '全部' }] : [];
    try {
      const r = await fetch('/moss_vocab/subgroups?group_id=' + encodeURIComponent(groupId));
      if(r.ok){
        const list = await r.json();
        for(const s of Array.isArray(list) ? list : []) out.push({ key: s.id, zh: s.name, subgroup: s.id, main: groupId });
      }
    } catch (_) {}
    return (subgroupCache[cacheKey] = out);
  }
  /** 场景栏 = scene 三个子分组 + light 的「氛围天气」。天气 / 时间 / 光感本来就是
   *  背景的一部分，写进同一个 scene 字段，后端不用动。 */
  const loadSceneGroups = async () => {
    const [scenes, lights] = await Promise.all([loadSubgroups('scene'), loadSubgroups('light', { all: false })]);
    return [...scenes, ...lights];
  };

  /** 动作栏 = 动作分组 + 配饰里的持物 / 武器。持物和武器本质是「手上拿着什么」，
   *  跟动作栏天然是一件事；配饰的「动物」组是生物本身（bird / cat / animal_focus），不进动作。 */
  const loadActionGroups = async () => {
    const [acts, accs] = await Promise.all([loadSubgroups('action'), loadSubgroups('accessories', { all: false })]);
    return [...acts, ...accs.filter((s) => !/动物/.test(String(s.zh || '')))];
  };

  /** 动漫角色检索。角色词在词库里是 category=4：只可搜、不可浏览，括号里必然带作品名，
   *  所以必须显式搜索，并且原样写入下划线形式。词库自带中文译名（10.5 万角色里 95% 有），
   *  中英文都能搜。全程不注册 keydown，输入框只监听 input。 */
  function attachCharacterSearch(area, parent, apply) {
    const toggle = button('搜角色', () => {
      open = !open;
      wrap.hidden = !open;
      if(open){ input.value = ''; pills.replaceChildren(); status.textContent = ''; input.focus(); }
    }, '搜索动漫角色（category=4，仅搜索）');
    toggle.className = 'mr-chartoggle';
    const wrap = el('div', null, 'mr-charsearch');
    const input = el('input');
    input.type = 'text'; input.placeholder = '角色名，中英文都行：初音未来 / sakurako';
    input.setAttribute('aria-label', '搜索动漫角色');
    const status = el('small');
    const pills = el('div', null, 'mr-pills');
    wrap.append(input, status, pills);
    wrap.hidden = true;
    parent.append(toggle, wrap);
    let timer = 0, serial = 0, open = false;
    const run = async () => {
      const q = input.value.trim();
      const my = ++serial;
      pills.replaceChildren(); status.textContent = '';
      if(q.length < 2){ status.textContent = '至少输入 2 个字符'; return; }
      status.textContent = '查询中…';
      try {
        const r = await fetch('/moss_vocab/search', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ query: q, mode: 'precision', mains: ['people'], limit: SUGGEST_FETCH, offset: 0, hide_nsfw: true }),
        });
        if(!r.ok) throw Error(r.status === 404 ? '未安装词库插件（ComfyUI-MOSS-Anima-Vocab-Adapter）' : 'HTTP ' + r.status);
        const data = await r.json();
        if(my !== serial) return;
        const hits = filterVocabTags(data.tags || [], { scope: 'character' }).slice(0, SUGGEST_PAGE);
        status.textContent = hits.length ? `共 ${hits.length} 个角色` : '没有匹配的角色';
        for(const t of hits){
          const b = button(characterLabel(t), () => {
            const res = insertTagAtSegment(area.value, area.selectionStart, t.tag);
            if(!res.changed) return;
            apply(res.text, res.caret);
            area.focus();
          }, `${characterLabel(t)}${t.post_count ? ' · ' + t.post_count : ''}`);
          b.className = 'mr-pill';
          b.onmousedown = (e) => e.preventDefault();   // keep focus out of the pill
          pills.append(b);
        }
      } catch (e) {
        if(my === serial) status.textContent = '词库不可用：' + (e && e.message ? e.message : e);
      }
    };
    input.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(run, 200); });
    return wrap;
  }

  const INHERIT = '__moss_inherit__', CUSTOM = '__moss_custom__';

  /** Preset dropdown that never loses a value it does not know about: an
   *  unlisted stored value is shown as「自定义: <原值>」and stays selected. */
  function presetField(parent, cfg) {
    const head = row(el('span',cfg.label));
    const sel = el('select'), input = el('input');
    sel.setAttribute('aria-label',cfg.label);
    input.type = 'text'; input.hidden = true; input.placeholder = '输入英文 tag';
    input.setAttribute('aria-label',cfg.label + '（自定义）');
    const presets = Array.isArray(cfg.presets) ? cfg.presets : [];
    const cur = cfg.value == null ? '' : String(cfg.value);
    const add = (v, t) => { const o = el('option', t); o.value = v; sel.append(o); };
    if(cfg.inheritLabel) add(INHERIT, cfg.inheritLabel);
    add('', '不指定（空）');
    for(const p of presets) add(p.tag, `${p.zh} (${p.tag})`);
    const known = presets.some((p) => p.tag === cur);
    if(cfg.hasKey && !known && cur !== '' && cur !== INHERIT && cur !== CUSTOM) add(cur, `自定义: ${cur}`);
    add(CUSTOM, '自定义输入…');
    sel.value = (cfg.hasKey || !cfg.inheritLabel) ? cur : INHERIT;
    if(sel.selectedIndex < 0) sel.value = '';
    input.value = cur;
    let started = false;
    input.oninput = () => { if(!started){ push(); started = true; } cfg.onWrite(input.value); };
    input.onblur = () => { started = false; };
    sel.onchange = () => {
      const v = sel.value;
      if(v === CUSTOM){ input.hidden = false; input.focus(); return; }
      if(v === INHERIT){ cfg.onInherit?.(); return; }
      cfg.onPick(v);
    };
    parent.append(head, sel, input);
    return {head, sel, input};
  }
  const css = el('style',`
    .moss-roles {width:100%;height:100%;min-width:0;overflow:auto hidden;overflow-y:auto;overflow-x:hidden;box-sizing:border-box;padding:10px;background:#1a1e24;color:#edf2f7;font:13px/1.45 system-ui,sans-serif;overflow-wrap:anywhere;scrollbar-gutter:stable}
    .moss-roles * {min-width:0;max-width:100%;box-sizing:border-box}
    .moss-roles .mr-row {display:flex;align-items:center;flex-wrap:wrap;gap:6px}
    .moss-roles section {background:#242a32;border:1px solid #3b4654;padding:10px;border-radius:9px;margin-top:9px}
    .moss-roles section.mr-profile {border-color:#538b92;background:#1c3036}
    .moss-roles section.mr-scene {border-color:#6b7f4f;background:#232a1f}
    .moss-roles section.mr-tail {border-color:#3f4a55;background:#181d22;margin-top:6px}
    .moss-roles :is(button,select,textarea,input:not([type=radio],[type=checkbox])) {font:inherit;color:inherit;background:#161b21;border:1px solid #485565;border-radius:6px;padding:6px 8px;white-space:normal;overflow-wrap:anywhere}
    .moss-roles button {cursor:pointer;background:#313a46}
    .moss-roles button:hover,.moss-roles button:focus-visible {background:#415165;border-color:#90c9e4}
    .moss-roles button.mr-new {background:#235954;border-color:#40847c}
    .moss-roles button:disabled {opacity:.45;cursor:default}
    .moss-roles textarea {width:100%;display:block;resize:vertical;white-space:pre-wrap;margin:3px 0 7px;min-height:34px;overflow-x:hidden}
    .moss-roles :is(textarea,select):focus {outline:1px solid #6ed4c6}
    .moss-roles :is(input[type=radio],input[type=checkbox]) {accent-color:#65cebc;margin:0 5px 0 0;vertical-align:middle}
    .moss-roles label,.moss-roles summary {cursor:pointer;padding:4px 0}
    .moss-roles small,.moss-roles summary {font-size:12px;color:#acbfd0}
    .moss-roles .mr-row>small {margin-left:auto}
    .moss-roles .mr-reset {padding:1px 6px;font-size:11px;color:#a8e5dc}
    .moss-roles .mr-row>strong {margin-right:auto;color:#b1ece4}
    .moss-roles .mr-history {margin-top:6px;font-size:11px;color:#bbcbd8}
    .moss-roles .mr-history span {border-radius:4px;padding:2px 5px;background:#303946}
    .moss-roles .mr-history span[aria-current] {color:#99ebdc;background:#224b4a}
    .moss-roles .mr-suggest {display:flex;flex-direction:column;gap:4px;margin:-2px 0 8px;padding:5px 6px;background:#161b21;border:1px dashed #3b4654;border-radius:6px}
    .moss-roles .mr-pills,.moss-roles .mr-groups {display:flex;flex-wrap:wrap;gap:4px;max-height:56px;overflow-y:auto}
    .moss-roles .mr-pill,.moss-roles .mr-groups button {padding:2px 8px;font-size:12px;border-radius:999px;background:#2b3541;white-space:nowrap}
    .moss-roles .mr-pill:hover {background:#3a4c5c;border-color:#90c9e4}
    .moss-roles .mr-groups button[aria-pressed=true] {background:#235954;border-color:#40847c}
    .moss-roles .mr-r18 {margin-left:auto}
    .moss-roles .mr-r18[aria-pressed=true] {background:#4a2b33;border-color:#a05a6a}
    .moss-roles .mr-pill.mr-nsfw {background:#3a2a2e;border-color:#a05a5a}
    .moss-roles .mr-pager {display:flex;align-items:center;gap:6px}
    .moss-roles .mr-pager button {padding:2px 8px;font-size:12px}
    .moss-roles .mr-pager small {margin:0 auto}
    .moss-roles .mr-chartoggle {padding:2px 10px;font-size:12px;border-radius:999px;margin:-2px 0 6px}
    .moss-roles .mr-charsearch {display:flex;flex-direction:column;gap:4px;margin:-2px 0 8px;padding:5px 6px;background:#161b21;border:1px dashed #3b4654;border-radius:6px}
    .moss-roles .mr-charsearch input {width:100%;padding:3px 6px;font-size:12px}
    .moss-roles [hidden] {display:none!important}
  `);
 const findLayoutSource=()=>{
  try{
   const g=app.graph,links=g?.links,all=g?._nodes||g?.nodes||[];
   const nodeFromLink=(lid)=>{
    if(lid==null||lid===-1)return null;
    let lk=null;
    if(links?.get)lk=links.get(lid);
    else if(Array.isArray(links))lk=links.find(x=>(Array.isArray(x)?x[0]:x?.id)===lid);
    else if(links&&typeof links==='object')lk=links[lid];
    const oid=lk?.origin_id??(Array.isArray(lk)?lk[1]:lk?.originNodeId);
    if(oid==null)return null;
    return all.find(x=>String(x.id)===String(oid))||g?.getNodeById?.(oid)||null;
   };
   const start=(node.inputs||[]).find(i=>i.name==='layout_prompt')?.link;
   let origin=nodeFromLink(start);
   const seen=new Set();
   // Follow pass-through nodes (e.g. Reroute) until a node that owns layout_json.
   for(let hop=0;origin&&hop<10;hop++){
    if(origin.widgets?.some(w=>w.name==='layout_json'))break;
    if(seen.has(String(origin.id)))break;
    seen.add(String(origin.id));
    const nextInp=(origin.inputs||[]).find(i=>i.link!=null&&i.link!==-1);
    if(!nextInp)break;
    origin=nodeFromLink(nextInp.link);
   }
   return origin;
  }catch(_){return null;}
 };
 const widgetValOf=(n,name)=>{const w=n?.widgets?.find(x=>x.name===name);return w?w.value:undefined;};
 const openStructuredPreview=async()=>{
  if(previewBusy)return;
  previewBusy=true;
  try{
  const ui=window.MOSS_PREVIEW_UI,title='最终提示词 / 检查';
  const fail=(msg)=>{if(ui)ui.open({title,tabs:[],warnings:[],error:msg});else alert(msg);};
  const origin=findLayoutSource();
  if(!origin){fail('未找到上游分镜编辑器（layout_prompt 未连线，或连线来源不是布局编辑器节点）。');return;}
  if(origin.type==='MOSSMangaChineseScript'||origin.comfyClass==='MOSSMangaChineseScript'){fail('上游是旧中文分镜节点，暂不支持最终提示词预览；请改用「④ 分镜编辑器」链路。');return;}
  const layoutJson=widgetValOf(origin,'layout_json');
  if(typeof layoutJson!=='string'||!layoutJson.trim()){fail('上游分镜编辑器没有 layout_json 数据。');return;}
  const payload={
   layout_json:layoutJson,
   width:widgetValOf(origin,'width')??896,
   height:widgetValOf(origin,'height')??1280,
   characters:widgetValOf(origin,'characters')??'',
   style_meta:widgetValOf(origin,'style_meta')??'',
   page_caption:widgetValOf(origin,'page_caption')??widgetValOf(origin,'page_story')??'',
   structured:true,
   state_json:sw?sw.value:'',
   selected_panel:Number(pw?.value)||1,
   vocab_transfer:tw?.value??'',
   transfer_binding_json:bw?.value??'{}'
  };
  try{
   const r=await fetch('/moss_manga/preview',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
   const data=await r.json().catch(()=>null);
   if(!data)throw Error('HTTP '+r.status);
   if(!ui){alert(data.success?data.prompt:(data.error||'预览失败'));return;}
   const tabs=data.success?[
    {label:'最终提示词',text:data.prompt||''},
    ...(data.panel_prompt?[{label:'单格重画提示词',text:data.panel_prompt}]:[]),
    ...(data.layout_prompt?[{label:'布局提示词',text:data.layout_prompt}]:[])
   ]:[];
   ui.open({title,tabs,stats:data.stats||null,warnings:data.warnings||[],error:data.success?null:(data.error||'预览失败')});
  }catch(e){
   fail('无法连接预览接口：'+e.message+'（后端可能尚未重启/加载新路由）');
  }
  }finally{previewBusy=false;}
 };
 const downloadJsonFile=(filename,obj)=>{const blob=new Blob([JSON.stringify(obj,null,2)],{type:'application/json'});const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=filename;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),1000);};
 const exportCharacterCards=()=>downloadJsonFile('moss_characters_'+new Date().toISOString().slice(0,10)+'.json',{type:'moss_character_cards',version:1,exported_at:new Date().toISOString(),characters:state.characters});
 function importCharacterCards(){
   const inp=el('input'); inp.type='file'; inp.accept='.json,application/json'; inp.hidden=true; inp.dataset.mossCardsImport='1';
   inp.addEventListener('cancel',()=>inp.remove());
   inp.onchange=async()=>{
     const f=inp.files?.[0]; inp.remove(); if(!f)return;
     try {
       const res=normalizeCharacterCards(JSON.parse(await f.text()));
       if(!res.ok)throw Error(res.error);
       change(()=>{state.characters=mergeCharacterCards(state.characters,res.cards);});
     } catch(e){alert('导入人物卡失败：'+e.message);}
   };
   document.body.appendChild(inp); inp.click();
 }
 const slots=()=>{
  try{return JSON.parse(widgetValOf(findLayoutSource(),'layout_json')).panels.map((p,i)=>p.panel_id??i+1)}catch{return []}
 };
  const activities = [['action','动作'],['expression','表情'],['gaze','视线']];
  const actorLabel = a => [a.id, String(a.name || a.identity || '').split(/[,，\n]/)[0].slice(0,24)].filter(Boolean).join(' · ');
  const caption = '点选上游分格可同步当前格。✎ 修改整页角色资料。动作、表情、视线只覆盖本格。服装按分格创建顺序沿用，换装后留空表示无描述。';
  function renderProfile(actor, pick) {
    const profile = el('section',null,'mr-profile');
    profile.append(row(el('strong','角色资料 · 整页通用'),button('完成',()=>{profileOpen=false;render();})));
    field(profile,'身份 / 外观',actor.identity,v=>{
      actor.identity=v;
      pick.selectedOptions[0].textContent=actorLabel(actor);
      pick.title=v;
    },'角色的固定特征',{
      suggest:{ scope:'people', mains:['people','appearance'], groups:IDENTITY_GROUPS },
      character:true,
    });
    field(profile,'默认服装',actor.outfit,v=>{actor.outfit=v;},'未换装时使用',
      { suggest:{ scope:'clothing', loadGroups:()=>loadSubgroups('clothing') } });
    // 整页默认动作/表情/视线不再常驻：只有旧人物卡里已经写了内容时才折叠显示，
    // 字段名保持 action / expression / gaze 不变，后端读取逻辑完全不动。
    const legacy = activities.filter(([key]) => String(actor[key] ?? '').trim() !== '');
    if(legacy.length){
      const defaults=el('details');
      defaults.append(el('summary','兼容旧版默认值（整页动作 / 表情 / 视线）'));
      for(const [key,label] of legacy) field(defaults,'默认'+label,actor[key],v=>{actor[key]=v;});
      profile.append(defaults);
    }
    root.append(profile);
  }

  /** 整页场景 / 背景 / 画风。字段名 scene / style 后端本来就在编译，这里只是补上
   *  直接输入的入口和词库联想，不改任何拼接逻辑。 */
  function renderScene() {
    const box = el('section', null, 'mr-scene');
    box.append(row(el('strong','整页场景 · 背景'), button('完成', () => { sceneOpen = false; render(); })));
    field(box, '场景 / 背景', state.scene, v => { state.scene = v; },
      '例如 quiet sunlit residential street with trees, afternoon',
      { suggest: { scope: 'scene', searchMains: ['scene', 'light'], loadGroups: loadSceneGroups } });
    field(box, '整页画风', state.style, v => { state.style = v; },
      '例如 clean anime manga, natural adult anatomy, thin panel borders',
      { suggest: { scope: 'style', loadGroups: () => loadSubgroups('style') } });
    root.append(box);
  }

  function renderPanel({actor,position,ids,id,record,edit}) {
    const content=el('section'), enabled=el('input'), present=el('label');
    enabled.type='checkbox'; enabled.checked=record()?.enabled!==false;
    enabled.onchange=()=>change(()=>{edit().enabled=enabled.checked;});
    present.append(enabled,'本格出场');
    content.append(row(el('strong',`第 ${position} 格 · ${actor.id}`),present));
    root.append(content);
    // 本格镜头是分格级字段（与角色是否出场无关），所以放在出场开关之前。
    const camNow=state.panels[id];
    const camHas=Object.hasOwn(camNow??{},'camera');
    presetField(content,{
      label:'本格镜头',
      value:camNow?.camera??'',
      hasKey:camHas,
      presets:SHOT_PRESETS,
      inheritLabel:null,
      // 不指定且本来就没有 camera 字段时什么都不写，避免凭空造出一个空分格覆盖。
      onPick:v=>{ if(!camHas&&v==='') return; change(()=>{(state.panels[id]??={}).camera=v;}); },
      onWrite:v=>{ if(!camHas&&v==='') return; (state.panels[id]??={}).camera=v; commit(JSON.stringify(state),false); },
    });
    // 分格级 scene / style 覆盖放在整格最后：背景很少逐格改，画风更少，默认折叠。
    // 后端 hoist 模式下只有「与整页不同」才会写进本格提示词；留空即删除该键 = 沿用整页。
    const tail=el('section',null,'mr-tail');
    const overrideField=(key,label,opts)=>{
      const has=Object.hasOwn(state.panels[id]??{},key);
      const write=v=>{
        if(v===''){ if(state.panels[id]) delete state.panels[id][key]; return; }
        (state.panels[id]??={})[key]=v;
      };
      const {head}=field(tail,label,state.panels[id]?.[key]??'',write,'留空 = 沿用整页',opts);
      const status=el('small');
      const clear=button('清除',()=>change(()=>{write('');render();}),'清除本格覆盖');
      clear.className='mr-reset';clear.hidden=!has;
      status.textContent=has?'本格覆盖':'沿用整页';
      head.append(status,clear);
    };
    overrideField('scene','本格场景',{suggest:{scope:'scene',searchMains:['scene','light'],loadGroups:loadSceneGroups}});
    const styleHas=Object.hasOwn(state.panels[id]??{},'style');
    const styleBtn=button(styleOpen||styleHas?'收起画风':'本格画风…',()=>{styleOpen=!styleOpen;render();},'本格画风一般用不到，特殊需要时展开');
    styleBtn.className='mr-chartoggle';styleBtn.setAttribute('aria-expanded',String(styleOpen||styleHas));
    tail.append(styleBtn);
    if(styleOpen||styleHas)overrideField('style','本格画风',{suggest:{scope:'style',loadGroups:()=>loadSubgroups('style')}});
    if(!enabled.checked){ content.append(tail); return; }
    for(const [key,label] of activities){
      const reset=button('恢复默认',()=>change(()=>{
        delete edit()[key]; pruneEmptyPanelActor(state,id,actor.id);
      }),'恢复默认'+label);
      reset.className='mr-reset';
      const status=el('small');
      const sync=()=>{
        reset.hidden=!Object.hasOwn(record()??{},key);
        status.textContent=reset.hidden?'默认':record()[key]===''?'已置空':'本格';
      };
      const write=v=>{edit()[key]=v;sync();};
      if(key==='gaze'){
        // 视线走预设下拉：缺字段=沿用角色默认，空串=本格显式置空，语义与后端一致。
        const {head}=presetField(content,{
          label,
          value:record()?.[key]??actor[key]??'',
          hasKey:Object.hasOwn(record()??{},key),
          presets:GAZE_PRESETS,
          inheritLabel:'沿用角色默认'+(actor.gaze?`（${actor.gaze}）`:'（空）'),
          onInherit:()=>change(()=>{delete edit().gaze;pruneEmptyPanelActor(state,id,actor.id);}),
          onPick:v=>change(()=>{write(v);}),
          onWrite:v=>{write(v);commit(JSON.stringify(state),false);},
        });
        head.append(status,reset);sync();
      }else{
        const {head}=field(content,label,record()?.[key]??actor[key],write,'可留空',
          key==='expression'
            ? {suggest:{scope:'expression',groups:EXPRESSION_GROUPS}}
            : {suggest:{scope:'action', searchMains:['action','accessories'], loadGroups:loadActionGroups}});
        head.append(status,reset);sync();
      }
    }
    const clothes=el('section'), modes=row(el('strong','服装'));
    clothes.append(modes);root.append(clothes);
    const mode=outfitModeFor(record());
    const current=()=>visibleOutfitForSlots(state,ids,position,actor.id);
    for(const [value,title] of [['inherit','沿用'],['override','本格换装']]){
      const label=el('label'), radio=el('input');
      radio.type='radio';radio.name=radioName;radio.value=value;radio.checked=value===mode;
      radio.onchange=()=>{
        if(!radio.checked)return;
        const prior=current().value;
        change(()=>setPanelOutfitMode(edit(),value,prior));
        if(value==='override')root.querySelector('[aria-label="本格服装"]')?.focus();
      };
      label.append(radio,title);modes.append(label);
    }
    const badges=row(), details=el('details'), full=el('div');
    badges.classList.add('mr-history');
    const summary=el('summary','查看服装详情');details.append(summary,full);
    details.open=historyOpen;details.ontoggle=()=>{if(root.contains(details))historyOpen=details.open;};
    function refreshHistory(){
      const rows=outfitRowsForSlots(state,ids,actor.id,ids.length||position);
      badges.replaceChildren();full.replaceChildren();
      for(const r of rows){
        const tag=r.source==='override'?'覆盖':r.source==='character'&&r.n===1?'默认':'沿用';
        const text=r.value||'（无描述）';
        if(rows.length<=6||Math.abs(position-r.n)<=1){
          const badge=el('span',`G${r.n} ${tag}`);badge.title=text;
          if(r.n===position)badge.setAttribute('aria-current','true');
          badges.append(badge);
        }
        full.append(el('div',`G${r.n} ${tag} · ${text}`));
      }
      const source=current();
      summary.textContent=(source.source==='previous'?`沿用第 ${source.sourcePanel} 格`:source.source==='override'?'本格覆盖':'角色默认')+' · 查看详情';
    }
    if(mode==='override')field(clothes,'本格服装',record().outfit,v=>{
      setPanelOutfitMode(edit(),'override',v);refreshHistory();
    },'留空表示无服装描述');
    clothes.append(badges,details);refreshHistory();
    root.append(tail);
  }

  function renderVocab(box,{actor,id,position,ids,edit,panel},binding){
    const destinations=[['identity','角色身份'],['outfit','服装'],...activities,['scene','整页场景'],['style','整页风格'],['camera','本格镜头']];
    const scopePicker=select('选词范围',[['panel','本格'],['page','角色默认']],scope,v=>{scope=v;});
    const syncScope=()=>{scopePicker.hidden=['identity','scene','style','camera'].includes(destination);};
    const dest=select('插入目标',destinations,destination,v=>{destination=v;syncScope();});
    syncScope();box.append(row('插入目标',scopePicker,dest));
    function apply(value,replace=false){
      if(!value)return;
      change(()=>{
        const key=destination;
        const obj=['scene','style'].includes(key)?state:key==='camera'?panel():key==='identity'||scope==='page'?actor:edit();
        const dress=key==='outfit'&&scope==='panel';
        const prior=dress?visibleOutfitForSlots(state,ids,position,actor.id).value:obj[key];
        const next=replace||!prior?value:prior+', '+value;
        if(dress)setPanelOutfitMode(obj,'override',next);else obj[key]=next;
      });
    }
    if(tw){
      const buffer=el('textarea');buffer.value=tw.value??'';buffer.rows=2;buffer.placeholder='上游缓冲词';buffer.setAttribute('aria-label','上游缓冲词');
      buffer.oninput=()=>{tw.value=buffer.value;tw.callback?.(tw.value);app.graph?.setDirtyCanvas(true,true);};
      box.append(buffer,row(button('追加缓冲词',()=>apply(buffer.value.trim())),button('替换为缓冲词',()=>apply(buffer.value.trim(),true))));
    }
    if(bw){
      const bind=value=>{bw.value=JSON.stringify(value);bw.callback?.(bw.value);app.graph?.setDirtyCanvas(true,true);render();};
      const targetScope=()=>destination==='camera'?'panel':(['identity','scene','style'].includes(destination)?'page':scope);
      const status=binding?.enabled?`${binding.actor_id||'整页'} · ${binding.scope==='page'?'整页':binding.panel_id!=null?'分格 ID '+binding.panel_id:'第 '+binding.panel+' 格'} · ${binding.field}`:binding?'未绑定':'绑定 JSON 无效';
      box.append(el('small',status),row(button('生成时追加到目标',()=>bind({enabled:true,actor_id:actor.id,scope:targetScope(),panel:position,panel_id:id,field:destination,mode:'append'})),button('停用连线绑定',()=>bind({}))));
    }
    const query=el('input'),list=el('div');query.type='search';query.value=search;query.placeholder='搜索通用词库';
    list.style.cssText='max-height:170px;overflow-y:auto;overflow-x:hidden';
    box.append(row(select('搜索模式',[['precision','精准搜索'],['category','分类搜索']],searchMode,v=>{searchMode=v;results();}),
      select('内容过滤',[['hide','隐藏 R18'],['show','显示全部'],['only','只看 R18']],category,v=>{category=v;results();}),query),list);
    query.oninput=()=>{search=query.value;clearTimeout(queryTimer);querySerial++;queryTimer=setTimeout(results,180);};
    async function results(){
      const serial=++querySerial,term=search.trim();list.replaceChildren();
      if(!term)return;
      list.textContent='正在查询…';
      try {
        const r=await fetch('/moss_vocab/search',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({query:term,scope:category==='only'?'r18':'all',hide_nsfw:category!=='show',source:'all',mode:searchMode,limit:40,offset:0})});
        if(!r.ok)throw Error(r.status===404?'未安装可选词库插件':'HTTP '+r.status);
        const data=await r.json();if(serial!==querySerial)return;
        if(data.success!==true||!Array.isArray(data.tags))throw Error('词库响应无效');
        list.textContent=data.matched===false?data.message||'未识别分类':`返回 ${data.tags.length} 条`;
        for(const v of data.tags)list.append(button((v.cn||v.translation||'')+' · '+v.tag,()=>apply(v.tag),[v.src,v.status,v.semantic_group].join(' · ')));
      } catch(e){if(serial===querySerial)list.textContent='词库不可用：'+e.message;}
    }
    results();
  }

  function renderTools(ctx,binding){
    const tools=el('section');root.append(tools);
    tools.append(row(button('检查 / 最终提示词',()=>void openStructuredPreview()),button('导入人物卡',importCharacterCards),button('导出人物卡',exportCharacterCards),
      button(rawOpen?'收起原始 JSON':'原始 JSON',()=>{rawOpen=!rawOpen;render();})));
    if(rawOpen)showJSON(tools);
    if(!ctx)return;
    // 本格镜头已改为单格编辑区内的预设下拉，这里不再重复放一个输入框。
    tools.append(button(vocabOpen?'收起词库与绑定':'词库与 Anima 连线绑定',()=>{vocabOpen=!vocabOpen;render();}));
    if(vocabOpen)renderVocab(tools,ctx,binding);
  }
  function showJSON(parent){
    const raw=el('textarea'),error=el('small');raw.rows=6;raw.value=sw.value;raw.setAttribute('aria-label','原始 JSON');
    parent.append(raw,row(button('应用 JSON',()=>{
      if(!isStateJson(raw.value)){error.textContent='结构无效：characters 需为对象数组且 id 非空唯一；panels 与 actors 需为对象';return;}
      push();rawOpen=false;commit(raw.value,true);
    }),error));
  }
  function renderUI(){
    clearTimeout(queryTimer);querySerial++;
    const scroll=root.scrollTop;
    root.replaceChildren(css);
    const undoButton=button('↶',()=>undo(history,future),'撤销');
    const redoButton=button('↷',()=>undo(future,history),'重做');
    let binding;
    try{binding=JSON.parse(bw?.value||'{}');}catch{binding=null;}
    const more=button((binding?.enabled?'● ':'')+(toolsOpen?'收起 ▴':'更多 ▾'),()=>{
      toolsOpen=!toolsOpen;render();
      if(toolsOpen)root.lastElementChild.scrollIntoView({block:'nearest'});
    });
    more.setAttribute('aria-expanded',String(toolsOpen));
    const help=el('small',caption);help.hidden=true;
    root.append(row(el('strong','人物绑定'),undoButton,redoButton,more,button('?',()=>{help.hidden=!help.hidden;},caption)),help);
    if(!isStateJson(sw.value)){
      root.append(el('div','人物数据无效：请检查 characters（唯一非空 id）与 panels 结构，修复原始 JSON'));showJSON(root);return;
    }
    state=JSON.parse(sw.value);
    const ids=slots(), position=Number(pw.value)||1;
    const actor=state.characters.find(a=>a.id===actorId)||state.characters[0];actorId=actor?.id||'';
    const context=el('section');root.append(context);
    const max=ids.length||64;
    const positions=Array.from({length:max},(_,i)=>[i+1,`第 ${i+1} 格`]);
    if(position>max)positions.unshift([position,'请选择分格']);
    const panelPick=select('当前格',positions,position,v=>{applyLayoutPanelSelection(pw,v);app.graph?.setDirtyCanvas(true,true);});
    const pick=select('角色',state.characters.map(a=>[a.id,actorLabel(a)]),actorId,v=>{actorId=v;render();});
    pick.style.flex='1 1 108px';pick.title=actor?.identity||'';
    const focusProfile=()=>{root.scrollTop=0;root.querySelector('[aria-label="身份 / 外观"]')?.focus({preventScroll:true});};
    const pencil=button('✎',()=>{profileOpen=!profileOpen;render();if(profileOpen)focusProfile();},'编辑角色资料');
    pencil.disabled=!actor;pencil.setAttribute('aria-expanded',String(profileOpen));
    const add=button('＋ 新角色',()=>{
      change(()=>{
        let n=1;while(state.characters.some(a=>a.id==='actor'+n))n++;
        actorId='actor'+n;profileOpen=true;
        state.characters.push({id:actorId,identity:'',outfit:'',action:'',expression:'',gaze:''});
      });focusProfile();
    });
    add.className='mr-new';
    const sceneBtn=button('场景',()=>{sceneOpen=!sceneOpen;render();},'整页场景 / 背景 / 画风');
    sceneBtn.setAttribute('aria-expanded',String(sceneOpen));
    context.append(row('角色',pick,pencil,add,sceneBtn,panelPick));
    if(actor&&profileOpen)renderProfile(actor,pick);
    if(sceneOpen)renderScene();
    let ctx;
    if(actor && position<=max){
      // Read without creating overrides. Only explicit user edits allocate a slot.
      const id=ids[position-1]??position;
      const panel=()=>state.panels[id]??={};
      const record=()=>state.panels[id]?.actors?.[actor.id];
      const edit=()=>{const actors=panel().actors??={};if(!Object.hasOwn(actors,actor.id))Object.defineProperty(actors,actor.id,{value:{},enumerable:true,writable:true,configurable:true});return actors[actor.id];};
      ctx={id,position,ids,actor,record,edit,panel};
      if(!profileOpen)renderPanel(ctx);
    }
    if(toolsOpen)renderTools(ctx,binding);
    root.append(el('small',BUILD));root.scrollTop=scroll;
  }
  function renderFailure(e) {
    clearTimeout(queryTimer); querySerial++;
    state = undefined;
    const message = '人物面板渲染失败：' + (e && e.message ? e.message : String(e));
    try {
      root.replaceChildren(css);
      root.append(el('div', message));
      showJSON(root);
    } catch (_) {
      root.textContent = message;
    }
  }
  function render() {
    try { renderUI(); }
    catch (e) { renderFailure(e); }
  }
  // Keep the four native widgets in their original serialization order.
  for(const w of [sw,pw,tw,bw])if(w){
    w.hidden=true;w.computeSize=()=>[0,-4];if(w.element)w.element.style.display='none';
  }
  const dw=node.addDOMWidget('moss_roles','MOSS_STRUCTURED',root,{serialize:false,hideOnZoom:false});
  dw.computeLayoutSize=()=>({minWidth:340,minHeight:490});
  node.setSize([Math.max(node.size?.[0]||0,450),Math.max(node.size?.[1]||0,645)]);
 const oldStateCallback=sw.callback;sw.callback=function(){const r=oldStateCallback?.apply(this,arguments);if(!suppressRender)render();return r;};const oldPanelCallback=pw.callback;pw.callback=function(){const r=oldPanelCallback?.apply(this,arguments);render();return r;};const oldConfigure=node.onConfigure;node.onConfigure=function(){const r=oldConfigure?.apply(this,arguments);queueMicrotask(render);return r;};
 const onPanelEvt = (e) => {
    if(e?.detail?.origin && String(findLayoutSource()?.id)!==String(e.detail.origin.id))return;
    const previous = Number(pw.value);
    if(applyLayoutPanelSelection(pw, e?.detail?.panel) && previous === Number(pw.value)) render();
  };
  const bus = (typeof window !== 'undefined' ? window : globalThis);
  bus.addEventListener(PANEL_SELECTED_EVENT, onPanelEvt);
  const oldRemoved = node.onRemoved;
  node.onRemoved = function () {
    bus.removeEventListener(PANEL_SELECTED_EVENT, onPanelEvt);
    clearTimeout(queryTimer); querySerial++;
    return oldRemoved?.apply(this, arguments);
  };
  render();return out;
 };
 },
 async afterConfigureGraph(){
   try { repairGraphNodes(app.graph); } catch (e) { console.warn('[MOSS t268 afterConfigureGraph]', e); }
 },
});

if (typeof window !== 'undefined') {
  window.MOSS_STRUCTURED_TEST = { BUILD, outfitModeFor, setPanelOutfitMode, resolvedOutfit, outfitTimeline, visibleOutfitForSlots, outfitRowsForSlots, applyLayoutPanelSelection, PANEL_SELECTED_EVENT, isStateJson, isStateLike, validateStateShape, isPanelNumber, canonicalizeRecord, canonicalizeArray, canonicalizeFromNodeInfo, collectWidgetsByName, applyWidgetsByName, repairGraphNodes, normalizeCharacterCards, mergeCharacterCards, segmentAt, insertTagAtSegment, looksLikeSentence, slicePage, filterVocabTags, vocabRequests, characterLabel, GAZE_PRESETS, SHOT_PRESETS, EXPRESSION_GROUPS, IDENTITY_GROUPS, SCOPE_DENY, SUGGEST_PAGE, SUGGEST_FETCH, MIN_SUGGEST_COUNT, GENERIC_QUALIFIERS };
}
