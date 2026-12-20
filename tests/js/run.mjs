// Offline JS tests for the layout editor's widget-order migration + quick checks.
// Run: node tests/js/run.mjs   (Node 18+; no ComfyUI/browser needed)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');
const TMP = path.join(HERE, '.tmp');
fs.rmSync(TMP, { recursive: true, force: true });
fs.mkdirSync(path.join(TMP, 'extensions/moss'), { recursive: true });
fs.mkdirSync(path.join(TMP, 'scripts'), { recursive: true });
fs.copyFileSync(path.join(ROOT, 'web/moss_manga_layout.js'), path.join(TMP, 'extensions/moss/moss_manga_layout.js'));
fs.copyFileSync(path.join(ROOT, 'web/structured_ui.js'), path.join(TMP, 'extensions/moss/structured_ui.js'));
fs.writeFileSync(path.join(TMP, 'scripts/app.js'),
  'export const app = { registerExtension(ext) { (globalThis.__exts ||= []).push(ext); }, graph: null };\n');

globalThis.window = {};
globalThis.document = { addEventListener() {}, removeEventListener() {} };

let pass = 0, total = 0;
function check(name, cond, extra = '') {
  total++;
  if (cond) pass++;
  console.log(`${cond ? 'PASS' : 'FAIL'} | ${name}${extra ? ' | ' + extra : ''}`);
}

try {
  await import(pathToFileURL(path.join(TMP, 'extensions/moss/moss_manga_layout.js')).href);
  await import(pathToFileURL(path.join(TMP, 'extensions/moss/structured_ui.js')).href);
  const TEST = globalThis.window.MOSS_MANGA_TEST;
  const STEST = globalThis.window.MOSS_STRUCTURED_TEST;
  const exts = globalThis.__exts || [];
  const ext = exts.find(e => e && e.name === 'moss.manga.layout.editor');
  check('module loads & registers extension', !!ext);
  check('exports migration + quick-check helpers', typeof TEST?.mossWidgetOrder === 'function'
    && typeof TEST?.migrateWidgetOrder === 'function' && typeof TEST?.quickLayoutChecks === 'function');

  // ---- widget-order detection matrix (old = [w,h,style,page,chars,layout]) ----
  const L = '{...layout...}';
  const OLD = 'manga, anime, clean linework';
  const PAGE_LONG = 'Wholesome four-panel manga about an original adult woman on an afternoon walk. Fully clothed.';
  const PAGE_SHORT = 'sunlit school library, tall bookshelves, warm afternoon light';
  const PAGE_TINY = 'a quiet street';
  const STYLE2 = 'crisp black panel borders, clean white gutters';
  const STYLE_LONG = 'crisp black panel borders, clean white gutters, identical background in every panel';
  const CHARS = 'mari (blue archive), 1girl';
  const CHARS_TAG = 'aris_(blue_archive)';
  const cases = [
    ['all empty', [896, 1280, '', '', '', L], undefined, 'v2'],
    ['official new + named', [896, 1280, '', '', '', L], { style_meta: '', page_caption: '', characters: '' }, 'v2'],
    ['old 整合版 + named', [896, 1280, OLD, PAGE_LONG, '', L, ''], { style_meta: OLD, page_caption: PAGE_LONG, characters: '' }, 'legacy'],
    ['old 单格重画 no named', [896, 1280, OLD, PAGE_LONG, '', L], undefined, 'legacy'],
    ['old only chars(1girl)', [896, 1280, '', '', CHARS, L], undefined, 'legacy'],
    ['old only chars(tag)', [896, 1280, '', '', CHARS_TAG, L], undefined, 'legacy'],
    ['old only style(OLD)', [896, 1280, OLD, '', '', L], undefined, 'legacy'],
    ['old only page(61)', [896, 1280, '', PAGE_SHORT, '', L], undefined, 'legacy'],
    ['old only page(tiny)', [896, 1280, '', PAGE_TINY, '', L], undefined, 'legacy'],
    ['old only page(long)', [896, 1280, '', 'quiet library interior, tall wooden bookshelves, warm afternoon light.', '', L], undefined, 'legacy'],
    ['old all three', [896, 1280, OLD, PAGE_LONG, CHARS, L], undefined, 'legacy'],
    ['new chars+style no page', [896, 1280, CHARS, STYLE2, '', L], undefined, 'v2'],
    ['new only page(61)', [896, 1280, '', '', PAGE_SHORT, L], undefined, 'v2'],
    ['new style(crisp) only', [896, 1280, '', STYLE2, '', L], undefined, 'v2'],
    ['new style(OLD) only', [896, 1280, '', OLD, '', L], undefined, 'v2'],
    ['named style with whitespace = v2', [896, 1280, '', 'warm lighting, street scene, afternoon', '', L], { characters: '', style_meta: '  warm lighting, street scene, afternoon  ', page_caption: '' }, 'v2'],
    ['new chars+style+page', [896, 1280, CHARS, STYLE2, PAGE_SHORT, L], undefined, 'v2'],
    ['new + named', [896, 1280, CHARS, STYLE2, PAGE_SHORT, L], { style_meta: STYLE2, page_caption: PAGE_SHORT, characters: CHARS }, 'v2'],
    ['new + stale named', [896, 1280, CHARS, STYLE2, PAGE_SHORT, L], { style_meta: '', page_caption: '', characters: '' }, 'v2'],
    ['old + stale named', [896, 1280, OLD, PAGE_LONG, '', L], { style_meta: 'x', page_caption: 'y', characters: 'z' }, 'legacy'],
    ['bad vals length', [896, 1280, '', '', ''], undefined, 'unknown'],
    ['non-array vals', null, undefined, 'unknown'],
  ];
  let orderFails = 0;
  for (const [name, vals, named, expected] of cases) {
    let got;
    try { got = TEST.mossWidgetOrder(vals, named); } catch (e) { got = 'THREW: ' + e.message; }
    if (got !== expected) { orderFails++; console.log(`FAIL | order: ${name} | got=${got} expected=${expected}`); }
  }
  check(`order matrix ${cases.length - orderFails}/${cases.length}`, orderFails === 0);

  // ---- lifecycle: onConfigure migration / serialize marker ----
  const proto = {
    onConfigure() {},
    serialize() { return { properties: Object.assign({}, this.properties), widgets_values: this.widgets_values }; },
  };
  await ext.beforeRegisterNodeDef({ prototype: proto }, { name: 'MOSSMangaLayoutEditor' });
  check('onNodeCreated does not set marker prematurely', !/moss_widget_order/.test(proto.onNodeCreated.toString()));

  const nodeOld = { widgets_values: [896, 1280, OLD, PAGE_LONG, '', L], properties: {}, widgets_values_named: undefined };
  proto.onConfigure.call(nodeOld, {});
  check('onConfigure migrates legacy order', JSON.stringify(nodeOld.widgets_values) === JSON.stringify([896, 1280, '', OLD, PAGE_LONG, L]), JSON.stringify(nodeOld.widgets_values));
  check('onConfigure sets marker', nodeOld.properties.moss_widget_order === 'v2');
  const dut = proto.serialize.call(nodeOld);
  check('serialize keeps marker', dut.properties && dut.properties.moss_widget_order === 'v2');

  const nodeNew = { widgets_values: [896, 1280, CHARS, STYLE2, PAGE_SHORT, L], properties: {} };
  const dutNew = proto.serialize.call(nodeNew);
  check('serialize adds marker to new node', dutNew.properties && dutNew.properties.moss_widget_order === 'v2' && nodeNew.properties.moss_widget_order === 'v2');

  const nodeUnknown = { widgets_values: [896, 1280, '', 'soft colors', '', L], properties: {} };
  proto.onConfigure.call(nodeUnknown, {});
  check('unknown order: no marker in onConfigure', nodeUnknown.properties.moss_widget_order === undefined);
  const dutUnknown = proto.serialize.call(nodeUnknown);
  check('unknown order: serialize does NOT lock a v2 marker', !(dutUnknown.properties && dutUnknown.properties.moss_widget_order) && !nodeUnknown.properties.moss_widget_order);

  // ---- widget-level sync when an old no-named workflow is restored positionally ----
  const W = (name, value) => ({ name, value, callback(v) { this.value = v; } });
  const oldVals = [896, 1280, OLD, PAGE_LONG, '', L];
  const nodePos = {
    widgets_values: oldVals.slice(),
    widgets: [W('width', 896), W('height', 1280), W('characters', OLD), W('style_meta', PAGE_LONG), W('page_caption', ''), W('layout_json', L)],
    properties: {},
  };
  proto.onConfigure.call(nodePos, {});
  const wvOf = (node, name) => node.widgets.find(w => w.name === name).value;
  check('legacy: widgets synced by name', wvOf(nodePos, 'characters') === '' && wvOf(nodePos, 'style_meta') === OLD && wvOf(nodePos, 'page_caption') === PAGE_LONG,
    `characters=${JSON.stringify(wvOf(nodePos, 'characters'))} style_meta=${JSON.stringify(wvOf(nodePos, 'style_meta'))} page_caption=${JSON.stringify(wvOf(nodePos, 'page_caption'))}`);
  check('legacy: widgets_values reordered', JSON.stringify(nodePos.widgets_values) === JSON.stringify([896, 1280, '', OLD, PAGE_LONG, L]));
  const serializedPos = nodePos.widgets.filter(w => w.serialize !== false).map(w => w.value);
  check('legacy: serialized-from-widgets order correct', JSON.stringify(serializedPos) === JSON.stringify([896, 1280, '', OLD, PAGE_LONG, L]), JSON.stringify(serializedPos));

  // ---- shipped example + quick layout checks ----
  const pageWf = JSON.parse(fs.readFileSync(path.join(ROOT, 'workflows/moss_manga_page.json'), 'utf8'));
  const n10 = pageWf.nodes.find(n => n.id === 10);
  const exLayout = JSON.parse(n10.widgets_values[5]);
  check('example page: widget order v2', TEST.mossWidgetOrder(n10.widgets_values, n10.widgets_values_named) === 'v2');
  check('example page: layout has schema_version=1', exLayout.schema_version === 1);
  check('example page: quick checks clean', TEST.quickLayoutChecks(exLayout, 896, 1280).count === 0);

  const bad = JSON.parse(JSON.stringify(exLayout));
  bad.panels[2].texts[0].y = 470;
  bad.panels[3].texts[0].x = 180;
  bad.panels[3].texts[0].y = 40;
  const badRes = TEST.quickLayoutChecks(bad, 896, 1280);
  check('old coords: quick checks flag p3/p4 bubbles', badRes.badTexts.has('2.0') && badRes.badTexts.has('3.0'), `bad=${[...badRes.badTexts]}`);

  const overlap = JSON.parse(JSON.stringify(exLayout));
  overlap.panels[0].texts.push(Object.assign({}, overlap.panels[0].texts[0], { x: 30, y: 30 }));
  check('text overlap: quick checks flag', TEST.quickLayoutChecks(overlap, 896, 1280).badTexts.size >= 2);

  const overPanel = JSON.parse(JSON.stringify(exLayout));
  overPanel.panels[1].x = 40; overPanel.panels[1].y = 40;
  const opRes = TEST.quickLayoutChecks(overPanel, 896, 1280);
  check('panel overlap: quick checks flag', opRes.badPanels.has(0) && opRes.badPanels.has(1), `bad=${[...opRes.badPanels]}`);

  // ---- layout import validation + shot options ----
  check('validateLayoutObject accepts a layout', TEST.validateLayoutObject(exLayout).ok === true);
  check('validateLayoutObject rejects bad input', TEST.validateLayoutObject(null).ok === false
    && TEST.validateLayoutObject({ panels: 'x' }).ok === false && TEST.validateLayoutObject({ panels: [null] }).ok === false
    && TEST.validateLayoutObject({ panels: [{}] }).ok === false && TEST.validateLayoutObject({ panels: [[]] }).ok === false
    && TEST.validateLayoutObject({ panels: [{ x: 0, y: 0, w: 0, h: 10 }] }).ok === false);
  const normalizedLayout = TEST.validateLayoutObject({ panels: [{ x: '0', y: '0', w: '100', h: '100', texts: [{ x: '1', y: '2', w: '10', h: '12', text: 'hi' }] }] });
  check('validateLayoutObject normalizes numeric strings + checks texts', normalizedLayout.ok === true && normalizedLayout.layout.panels[0].w === 100
    && normalizedLayout.layout.panels[0].texts[0].y === 2, JSON.stringify(normalizedLayout));
  check('validateLayoutObject allows negative text x/y (offscreen/cross-panel bubbles)',
    TEST.validateLayoutObject({ panels: [{ x: 0, y: 0, w: 100, h: 100, texts: [{ x: -5, y: -2, w: 10, h: 10 }] }] }).ok === true);
  check('shot options include the main shot types', ['', 'wide shot', 'close-up', 'extreme close-up', 'over-the-shoulder shot', 'from behind'].every(s => TEST.SHOT_OPTIONS.includes(s)));

  // ---- insets: exported JSON must round-trip; slanted-edge bubbles are checked ----
  const exportedInset = { schema_version: 1, panels: [
    { x: 0, y: 0, w: 256, h: 256, texts: [] },
    { points: [[80, 48], [208, 48], [176, 176], [48, 176]], z: 1, texts: [] },
  ] };
  check('exported inset has no runtime x/y/w/h', !Object.prototype.hasOwnProperty.call(exportedInset.panels[1], 'x'));
  const insetCheck = TEST.validateLayoutObject(exportedInset);
  check('validateLayoutObject accepts points-only inset', insetCheck.ok === true
    && insetCheck.layout.panels[1].x === 48 && insetCheck.layout.panels[1].w === 160, JSON.stringify(insetCheck));
  check('validated inset still serializes without runtime bounds', !Object.prototype.hasOwnProperty.call(JSON.parse(JSON.stringify(exportedInset)).panels[1], 'x'));
  check('validateLayoutObject rejects bow-tie and zero-layer insets',
    TEST.validateLayoutObject({ panels: [{ points: [[1, 1], [100, 100], [100, 1], [1, 100]], z: 1 }] }).ok === false
      && TEST.validateLayoutObject({ panels: [{ points: [[80, 48], [208, 48], [176, 176], [48, 176]], z: 0 }] }).ok === false);
  const slantLayout = insetCheck.layout;
  slantLayout.panels[1].texts = [{ x: 180, y: 140, w: 20, h: 20, text: 'outside slant' }];
  check('quickLayoutChecks flags bubble crossing a slanted inset edge',
    TEST.quickLayoutChecks(slantLayout, 256, 256).badTexts.has('1.0'), JSON.stringify([...TEST.quickLayoutChecks(slantLayout, 256, 256).badTexts]));
  slantLayout.panels[1].texts = [{ x: 100, y: 80, w: 60, h: 60, text: 'inside' }];
  check('quickLayoutChecks accepts bubble fully inside inset',
    TEST.quickLayoutChecks(slantLayout, 256, 256).count === 0, JSON.stringify(TEST.quickLayoutChecks(slantLayout, 256, 256)));
  check('concave inset notch is not hidden by the corner test',
    TEST.boxInsideInset({ x: 30, y: 20, w: 8, h: 60 }, [[0, 0], [100, 50], [0, 100], [40, 50]]) === false
      && TEST.boxInsideInset({ x: 80, y: 44, w: 8, h: 12 }, [[0, 0], [100, 50], [0, 100], [40, 50]]) === true);

  // ---- stable panel IDs: outfit history rows keep their reading-position n ----
  const stableState = { characters: [{ id: 'a', outfit: 'base' }], panels: {
    '1': { actors: { a: { outfit: 'red' } } },
    '2': { actors: { a: { outfit: 'blue' } } },
    '3': { actors: { a: { action: 'wave' } } },
  } };
  const rows = STEST.outfitRowsForSlots(stableState, [3, 1, 2], 'a');
  check('stable-slot outfit rows keep numeric n and inherit by creation order',
    rows.map(r => r.n).join(',') === '1,2,3' && rows[0].value === 'blue' && rows[0].sourcePanel === 3
      && rows[1].value === 'red' && rows[2].value === 'blue', JSON.stringify(rows));
  check('structured panel banner marks this local build', STEST.BUILD === 'v1.5.0', STEST.BUILD);
  const record = { action: 'wait' };
  check('legacy absent vs explicit empty outfit', STEST.outfitModeFor(record)==='inherit' && STEST.outfitModeFor({outfit:''})==='override');
  STEST.setPanelOutfitMode(record,'override','blue');
  check('switch starts with effective clothing', record.outfit==='blue' && record.outfit_mode==='override');
  STEST.setPanelOutfitMode(record,'override','');
  const restored=JSON.parse(JSON.stringify(record));
  const page={characters:[{id:'a',outfit:'base'}],panels:{'9':{actors:{a:restored}}}};
  check('empty override survives reload and carries forward', restored.outfit_mode==='override' && STEST.visibleOutfitForSlots(page,[12,9],1,'a').value==='');
  STEST.setPanelOutfitMode(restored,'inherit');
  check('inherit removes legacy key but retains other fields', restored.outfit_mode==='inherit' && !Object.hasOwn(restored,'outfit') && restored.action==='wait' && STEST.visibleOutfitForSlots(page,[12,9],1,'a').value==='base');

  // ---- character card export/import helpers ----
  check('structured UI exports card helpers', typeof STEST?.normalizeCharacterCards === 'function' && typeof STEST?.mergeCharacterCards === 'function');
  const norm = STEST.normalizeCharacterCards({ characters: [{ id: 'actor1', identity: 'A', outfit: 'O', extra: 'x' }, { id: '' }, { id: 'actor1', identity: 'dup' }, { id: 'actor2', identity: 'B' }] });
  check('normalizeCharacterCards: validates + dedupes + keeps known fields', norm.ok === true && norm.cards.length === 2
    && norm.cards[0].identity === 'A' && norm.cards[0].outfit === 'O' && norm.cards[0].extra === undefined && norm.cards[0].expression === undefined, JSON.stringify(norm));
  check('normalizeCharacterCards rejects non-card JSON', STEST.normalizeCharacterCards({ foo: 1 }).ok === false && STEST.normalizeCharacterCards([{ identity: 'no id' }]).ok === false);
  const merged = STEST.mergeCharacterCards([{ id: 'actor1', identity: 'old', outfit: 'keep', expression: 'calm' }], [{ id: 'actor1', identity: 'new', outfit: '' }, { id: 'actor2', identity: 'second' }]);
  check('mergeCharacterCards: same id updated, others kept, new appended', merged.length === 2 && merged[0].identity === 'new' && merged[0].expression === 'calm'
    && merged[0].outfit === '' && merged[1].id === 'actor2', JSON.stringify(merged));
  const partial = STEST.mergeCharacterCards([{ id: 'actor1', identity: 'old', outfit: 'keep', expression: 'calm' }], [{ id: 'actor1', identity: 'new' }]);
  check('mergeCharacterCards: partial card keeps missing fields', partial[0].identity === 'new' && partial[0].outfit === 'keep' && partial[0].expression === 'calm', JSON.stringify(partial));

  // ---- state shape validation + render fallback support ----
  const okState = {
    characters: [{ id: 'a', identity: 'A', outfit: 'coat' }, { id: 'b' }],
    panels: { '1': { camera: 'wide shot', actors: { a: { enabled: true, action: 'walk', outfit_mode: 'inherit' } } }, '2': {} },
  };
  check('isStateJson accepts valid state shape', STEST.isStateJson(JSON.stringify(okState)) === true);
  const shippedState = pageWf.nodes.find(n => n.type === 'MOSSStructuredPrompt')?.widgets_values?.[0];
  check('isStateJson accepts shipped workflow state', typeof shippedState === 'string' && STEST.isStateJson(shippedState) === true);
  check('isStateJson rejects malformed character entries',
    [null, 'a', [], {}, { id: '' }, { id: '  ' }, { id: 1 }, { id: 'a', identity: {} }, { id: 'a', outfit: [] }]
      .every(c => STEST.isStateJson(JSON.stringify({ characters: [c], panels: {} })) === false));
  check('isStateJson rejects duplicate or blank character ids',
    STEST.isStateJson(JSON.stringify({ characters: [{ id: 'a' }, { id: 'a' }], panels: {} })) === false
      && STEST.isStateJson(JSON.stringify({ characters: [{ id: ' ' }], panels: {} })) === false);
  check('isStateJson rejects malformed panels/actors containers',
    [null, [], 'x', 1].every(p => STEST.isStateJson(JSON.stringify({ characters: [], panels: { '1': p } })) === false)
      && STEST.isStateJson(JSON.stringify({ characters: [], panels: { '1': { actors: [] } } })) === false
      && STEST.isStateJson(JSON.stringify({ characters: [], panels: { '1': { actors: { a: null } } } })) === false
      && STEST.isStateJson(JSON.stringify({ characters: [], panels: [] })) === false);
  check('isStateJson rejects malformed actor records',
    [null, [], 'x', { enabled: 'no' }, { outfit: {} }, { action: [] }, { outfit_mode: 1 }]
      .every(r => STEST.isStateJson(JSON.stringify({ characters: [{ id: 'a' }], panels: { '1': { actors: { a: r } } } })) === false));
  check('isStateJson tolerates null/scalar optional fields',
    STEST.isStateJson(JSON.stringify({ characters: [{ id: 'a', identity: null, outfit: '' }], panels: { '1': { camera: null, actors: { a: { outfit: null, enabled: false } } } } })) === true);
  const malformed = JSON.stringify({ characters: [null], panels: {} });
  const migrated = STEST.canonicalizeArray([malformed, 2, '', '']);
  check('canonicalizeArray still finds a malformed state slot for migration',
    Array.isArray(migrated) && migrated[0] === malformed && migrated[1] === 2 && migrated[2] === '' && migrated[3] === '');

  // ---- bubble tails (P1 step 1): tri-state model, geometry, validation, warnings ----
  const bubble = { x: 100, y: 100, w: 200, h: 100, text: 'hi', kind: 'speech', style: 'oval' };
  const withTail = { ...bubble, tail: { x: 320, y: 230 } };
  check('tail: legacy bubble without a tail field is untouched',
    TEST.resolveTail(bubble) === null && TEST.tailVisible(bubble) === false
      && TEST.tailGeometry(bubble) === null && TEST.tailDirection(bubble) === null);
  check('tail: explicit tail defaults to enabled + auto side + 0.22 ratio', (() => {
    const tl = TEST.resolveTail(withTail);
    return !!tl && tl.enabled === true && tl.side === 'auto' && tl.w === TEST.TAIL_W_DEFAULT && tl.x === 320 && tl.y === 230;
  })());
  check('tail: resolveTail never mutates the bubble',
    withTail.tail.side === undefined && withTail.tail.w === undefined && withTail.tail.enabled === undefined);
  check('tail: enabled:false keeps coordinates but hides the tail', (() => {
    const off = TEST.resolveTail({ ...bubble, tail: { x: 320, y: 230, side: 'left', enabled: false } });
    return !!off && off.enabled === false && off.x === 320 && off.side === 'left'
      && TEST.tailVisible({ ...bubble, tail: { x: 320, y: 230, enabled: false } }) === false;
  })());
  check('tail: malformed tails resolve to null',
    [null, 'x', [], {}, { x: 'a', y: 1 }, { x: 1 }, { y: 2 }, { x: null, y: null }, { x: true, y: 2 }]
      .every(v => TEST.resolveTail({ ...bubble, tail: v }) === null));
  check('tail: unknown side falls back to auto and w is clamped', (() => {
    const hi = TEST.resolveTail({ ...bubble, tail: { x: 1, y: 1, side: 'diagonal', w: 9 } });
    const lo = TEST.resolveTail({ ...bubble, tail: { x: 1, y: 1, w: 0 } });
    return hi.side === 'auto' && hi.w === TEST.TAIL_W_MAX && lo.w === TEST.TAIL_W_MIN;
  })());

  const geo = TEST.tailGeometry(withTail, TEST.resolveTail(withTail), 'oval');
  check('tail: auto anchor lands on the ellipse boundary',
    Math.abs(geo.anchor[0] - 260) < 1e-6 && Math.abs(geo.anchor[1] - 190) < 1e-6, JSON.stringify(geo));
  const rootLen = Math.hypot(geo.a[0] - geo.b[0], geo.a[1] - geo.b[1]);
  check('tail: a short tail keeps root width = short side x ratio', (() => {
    const short = TEST.tailGeometry(bubble, { x: 310, y: 150, side: 'auto', w: 0.22, enabled: true }, 'oval');
    return Math.abs(Math.hypot(short.a[0] - short.b[0], short.a[1] - short.b[1]) - 11) < 1e-6;
  })());
  check('tail: a long tail is never thinner than the aspect floor, nor wider than the cap', (() => {
    const cap = Math.min(bubble.w, bubble.h) / 2 * TEST.TAIL_W_MAX;
    return rootLen >= geo.dist * TEST.TAIL_MIN_ASPECT * 2 - 1e-6 && rootLen <= cap + 1e-6;
  })(), `rootLen=${rootLen} dist=${geo.dist}`);
  check('tail: root is perpendicular to the tip direction', (() => {
    const ray = [320 - 200, 230 - 150], root = [geo.a[0] - geo.b[0], geo.a[1] - geo.b[1]];
    return Math.abs(ray[0] * root[0] + ray[1] * root[1]) < 1e-6;
  })());
  const forced = TEST.tailGeometry(bubble, { x: 320, y: 230, side: 'left', w: 0.22, enabled: true }, 'oval');
  check('tail: forced side anchors on that edge midpoint', forced.anchor[0] === 100 && forced.anchor[1] === 150, JSON.stringify(forced));
  check('tail: forced side spreads the root perpendicular to anchor -> tip (no sliver)', (() => {
    const d = [320 - forced.anchor[0], 230 - forced.anchor[1]], root = [forced.a[0] - forced.b[0], forced.a[1] - forced.b[1]];
    return forced.dist > 1 && Math.abs(d[0] * root[0] + d[1] * root[1]) < 1e-6;
  })(), JSON.stringify(forced));
  check('tail: a tip dragged onto the anchor is flagged degenerate, not drawn as a flat line', (() => {
    const g2 = TEST.tailGeometry(bubble, { x: 100, y: 150, side: 'left', w: 0.22, enabled: true }, 'oval');
    return !!g2 && g2.degenerate === true && g2.dist < TEST.TAIL_MIN_LEN && geo.degenerate === false;
  })());
  check('tail: any explicit tail object suppresses the legacy default tail', (() => {
    return TEST.hasExplicitTail(bubble) === false
      && TEST.hasExplicitTail({ ...bubble, tail: { x: 320, y: 230 } }) === true
      && TEST.hasExplicitTail({ ...bubble, tail: { x: 320, y: 230, enabled: false } }) === true
      && TEST.hasExplicitTail({ ...bubble, tail: {} }) === true
      && TEST.hasExplicitTail({ ...bubble, tail: null }) === false
      && TEST.hasExplicitTail({ ...bubble, tail: 'x' }) === false
      && TEST.hasExplicitTail({ ...bubble, tail: [] }) === false;
  })());
  const boxy = TEST.tailGeometry(bubble, { x: 400, y: 150, side: 'auto', w: 0.22, enabled: true }, 'rect');
  check('tail: rect style anchors on the box edge',
    Math.abs(boxy.anchor[0] - 300) < 1e-6 && Math.abs(boxy.anchor[1] - 150) < 1e-6, JSON.stringify(boxy));
  check('tail: a tip at the bubble centre has no geometry',
    TEST.tailGeometry(bubble, { x: 200, y: 150, side: 'auto', w: 0.22, enabled: true }, 'oval') === null);
  check('tail: plain lettering never shows a tail, and sfx defaults to plain',
    TEST.tailVisible({ ...withTail, style: 'plain' }) === false
      && TEST.tailVisible({ x: 100, y: 100, w: 200, h: 100, text: 'hi', kind: 'sfx', tail: { x: 320, y: 230 } }) === false);
  check('tail: an explicit framed style wins over the kind default',
    TEST.tailVisible({ x: 100, y: 100, w: 200, h: 100, text: 'hi', kind: 'sfx', style: 'oval', tail: { x: 320, y: 230 } }) === true);

  const dirOf = (tx, ty) => TEST.tailDirection(bubble, { x: tx, y: ty });
  const dirs = [dirOf(400, 150), dirOf(320, 230), dirOf(200, 260), dirOf(80, 230), dirOf(0, 150), dirOf(80, 70), dirOf(200, 40), dirOf(320, 70)];
  check('tail: eight-way direction words',
    dirs.join(',') === 'right,lower-right,bottom,lower-left,left,upper-left,top,upper-right', dirs.join(','));

  const tailLayout = tail => ({ panels: [{ x: 0, y: 0, w: 400, h: 400, texts: [{ x: 100, y: 100, w: 200, h: 100, text: 'hi', tail }] }] });
  const normTail = TEST.validateLayoutObject(tailLayout({ x: '320', y: '230', w: '0.3' }));
  check('validateLayoutObject accepts a tail and normalizes numeric strings',
    normTail.ok === true && normTail.layout.panels[0].texts[0].tail.x === 320
      && normTail.layout.panels[0].texts[0].tail.y === 230 && normTail.layout.panels[0].texts[0].tail.w === 0.3, JSON.stringify(normTail));
  check('validateLayoutObject keeps side / enabled untouched', (() => {
    const r = TEST.validateLayoutObject(tailLayout({ x: 1, y: 2, side: 'top', enabled: false }));
    const tl = r.layout.panels[0].texts[0].tail;
    return r.ok === true && tl.side === 'top' && tl.enabled === false;
  })());
  check('validateLayoutObject rejects malformed tails',
    [null, 'x', [], { x: 'a', y: 1 }, { x: 1 }, { x: 1, y: 2, side: 'diag' }, { x: 1, y: 2, enabled: 'no' }, { x: 1, y: 2, w: 'wide' }]
      .every(v => TEST.validateLayoutObject(tailLayout(v)).ok === false));
  check('validateLayoutObject leaves tail-less layouts byte-identical', (() => {
    const before = JSON.stringify(tailLayout(undefined));
    const r = TEST.validateLayoutObject(JSON.parse(before));
    return r.ok === true && JSON.stringify(r.layout) === before;
  })());

  const tailChecks = tail => TEST.quickLayoutChecks({ panels: [{ x: 0, y: 0, w: 400, h: 400, texts: [{ x: 100, y: 100, w: 200, h: 100, text: 'hi', style: 'oval', tail }] }] }, 400, 400);
  check('quickLayoutChecks: a tip inside the panel is clean', tailChecks({ x: 320, y: 230 }).count === 0);
  check('quickLayoutChecks: a tip outside the panel warns without touching badTexts', (() => {
    const r = tailChecks({ x: 480, y: 230 });
    return r.badTails.has('0.0') && r.badTexts.size === 0 && r.badPanels.size === 0 && r.count === 1;
  })());
  check('quickLayoutChecks: a tip outside the page warns', tailChecks({ x: -20, y: 230 }).badTails.has('0.0'));
  check('quickLayoutChecks: disabled or plain tails never warn',
    tailChecks({ x: 480, y: 230, enabled: false }).count === 0
      && TEST.quickLayoutChecks({ panels: [{ x: 0, y: 0, w: 400, h: 400, texts: [{ x: 100, y: 100, w: 200, h: 100, text: 'hi', style: 'plain', tail: { x: 480, y: 230 } }] }] }, 400, 400).count === 0);
  const insetTail = { panels: [{ points: [[80, 48], [208, 48], [176, 176], [48, 176]], z: 1, texts: [{ x: 100, y: 80, w: 60, h: 60, text: 'in', style: 'oval', tail: { x: 120, y: 150 } }] }] };
  check('quickLayoutChecks: inset tips use the quadrilateral', TEST.quickLayoutChecks(insetTail, 256, 256).count === 0);
  insetTail.panels[0].texts[0].tail = { x: 240, y: 150 };
  check('quickLayoutChecks: an inset tip outside the quad warns', TEST.quickLayoutChecks(insetTail, 256, 256).badTails.has('0.0'));
  check('legacy layouts keep badTails empty', TEST.quickLayoutChecks(exLayout, 896, 1280).badTails.size === 0);

  // ---- bubble tails (P1 step 2): translation follows the bubble, never the tip alone ----
  const panel = { x: 0, y: 0, w: 400, h: 400 };
  const moved = { x: 100, y: 100, w: 200, h: 100, text: 'hi', style: 'oval', tail: { x: 320, y: 230 } };
  TEST.shiftBubbleTail(moved, 10, -5);
  check('shiftBubbleTail translates a valid tail', moved.tail.x === 330 && moved.tail.y === 225, JSON.stringify(moved.tail));
  check('shiftBubbleTail leaves tail-less bubbles and malformed tails alone', (() => {
    const none = { x: 0, y: 0, w: 10, h: 10, text: 'x' };
    const bad = { x: 0, y: 0, w: 10, h: 10, text: 'x', tail: { x: 'a', y: 2 } };
    const arr = { x: 0, y: 0, w: 10, h: 10, text: 'x', tail: [1, 2] };
    TEST.shiftBubbleTail(none, 5, 5); TEST.shiftBubbleTail(bad, 5, 5); TEST.shiftBubbleTail(arr, 5, 5);
    TEST.shiftBubbleTail(moved, NaN, 1);
    return !('tail' in none) && bad.tail.x === 'a' && Array.isArray(arr.tail) && moved.tail.x === 330 && moved.tail.y === 225;
  })());
  check('clampBubbleIntoPanel carries the tail by the applied delta', (() => {
    const t = { x: 380, y: 100, w: 100, h: 60, text: 'hi', tail: { x: 460, y: 200 } };
    TEST.clampBubbleIntoPanel(t, panel, 0);
    return t.x === 300 && t.tail.x === 460 + (t.x - 380) && t.tail.y === 200;
  })());
  check('clampBubbleIntoPanel never adds a tail to a legacy bubble', (() => {
    const t = { x: 380, y: 100, w: 100, h: 60, text: 'hi' };
    TEST.clampBubbleIntoPanel(t, panel, 0);
    return !('tail' in t) && t.x === 300;
  })());
  check('repackBubblesInPanel carries tails when it re-flows', (() => {
    const p = { x: 0, y: 0, w: 400, h: 400, texts: [
      { x: 100, y: 100, w: 200, h: 100, text: 'a', tail: { x: 320, y: 230 } },
      { x: 120, y: 120, w: 200, h: 100, text: 'b', tail: { x: 340, y: 250 } },
    ] };
    const before = p.texts.map(t => ({ x: t.x, y: t.y, tx: t.tail.x, ty: t.tail.y }));
    const r = TEST.repackBubblesInPanel(p, { pad: 8, gap: 6 });
    const ok = p.texts.every((t, i) => t.tail.x - before[i].tx === t.x - before[i].x && t.tail.y - before[i].ty === t.y - before[i].y);
    return r.mode === 'packed' && ok, JSON.stringify({ mode: r.mode, texts: p.texts.map(t => [t.x, t.y, t.tail.x, t.tail.y]) });
  })());
  check('defaultTailTip picks the roomiest side', (() => {
    const p = { x: 0, y: 0, w: 400, h: 400 };
    const low = TEST.defaultTailTip({ x: 100, y: 250, w: 200, h: 100 }, p);  // most room above
    const high = TEST.defaultTailTip({ x: 100, y: 10, w: 200, h: 100 }, p);  // most room below
    const wide = TEST.defaultTailTip({ x: 300, y: 150, w: 80, h: 60 }, p);   // most room on the left
    const orphan = TEST.defaultTailTip({ x: 10, y: 10, w: 100, h: 50 }, null); // no panel -> below
    return low.y === 250 - 28 && low.x === 200
      && high.y === 110 + 28 && high.x === 200
      && wide.x === 300 - 28 && wide.y === 180
      && orphan.y === 60 + 28 && orphan.x === 60;
  })());
  // ---- ⑤ 人物状态编译：预设下拉 + 词库联想（纯前端 UI，不参与后端编译） ----
  check('presets: 10 gaze + 10 shot, stored as plain English tags',
    STEST.GAZE_PRESETS.length === 10 && STEST.SHOT_PRESETS.length === 10
      && [...STEST.GAZE_PRESETS, ...STEST.SHOT_PRESETS].every(p => typeof p.tag === 'string' && p.tag && p.zh && !p.tag.includes('_')));
  check('expression chips: only the plugin\'s own subgroups (全部 + 颜文字), no seed-word groups',
    STEST.EXPRESSION_GROUPS.map(g => g.zh).join(',') === '全部,颜文字'
      && STEST.EXPRESSION_GROUPS.every(g => typeof g.subgroup === 'string' && g.subgroup.startsWith('expression:')
        && !g.seeds && !String(g.subgroup).includes('生理反应')));
  check('segmentAt: only the caret segment becomes the keyword', (() => {
    const t = 'kneeling on the wet stone floor, holding a lant';
    const s = STEST.segmentAt(t, t.length);
    return s.head === 'kneeling on the wet stone floor,' && s.segment.trim() === 'holding a lant' && s.tail === '';
  })());
  check('insertTagAtSegment: typed natural language before the caret is never rewritten', (() => {
    const t = 'kneeling on the wet stone floor, holding a lant';
    const r = STEST.insertTagAtSegment(t, t.length, 'holding lantern');
    return r.changed && r.text === 'kneeling on the wet stone floor, holding lantern, ' && r.caret === r.text.length;
  })());
  check('insertTagAtSegment: plugin text is written verbatim (kaomoji / underscores untouched)', (() => {
    const a = STEST.insertTagAtSegment('笑', 1, 'wry smile');
    const typed = a.text + '脸红';
    const b = STEST.insertTagAtSegment(typed, typed.length, 'blush');
    const k = STEST.insertTagAtSegment('', 0, ':d');
    const u = STEST.insertTagAtSegment('', 0, 'closed_eyes');
    return a.text === 'wry smile, ' && b.text === 'wry smile, blush, '
      && k.text === ':d, ' && u.text === 'closed_eyes, ';
  })());
  check('insertTagAtSegment: an existing following comma never doubles', (() => {
    const t = 'wry smile, 脸, red';
    const r = STEST.insertTagAtSegment(t, t.indexOf('脸') + 1, 'blush');
    return r.text === 'wry smile, blush, red' && r.caret === 'wry smile, blush'.length;
  })());
  check('insertTagAtSegment: an empty value changes nothing', (() => {
    const r = STEST.insertTagAtSegment('abc', 3, '   ');
    return r.changed === false && r.text === 'abc' && r.caret === 3;
  })());
  check('looksLikeSentence: free-form English prose steps the bar aside, keywords and Chinese still search', (() => {
    return STEST.looksLikeSentence('kneeling on the wet stone floor') === true
      && STEST.looksLikeSentence('holding a lantern with both hands') === true
      && STEST.looksLikeSentence('crying with eyes open') === true
      && STEST.looksLikeSentence('holding sword') === false
      && STEST.looksLikeSentence('blush') === false
      && STEST.looksLikeSentence('笑') === false
      && STEST.looksLikeSentence('') === false
      && STEST.looksLikeSentence(null) === false;
  })());
  check('slicePage: pages client-side and clamps out-of-range pages', (() => {
    const items = Array.from({ length: 30 }, (_, i) => ({ tag: 't' + i }));
    const p0 = STEST.slicePage(items, 0, 12), p2 = STEST.slicePage(items, 2, 12), p9 = STEST.slicePage(items, 9, 12);
    return p0.items.length === 12 && p0.total === 30 && p0.pages === 3
      && p2.items.length === 6 && p2.items[0].tag === 't24'
      && p9.page === 2 && p9.items.length === 6;
  })());
  check('filterVocabTags: drops characters / franchises / memes / 生理反应 / long tail, keeps kaomoji + generic qualifiers', (() => {
    const rows = [
      { tag: 'smile', category: 0, browse: true, semantic_sub: '表情', post_count: 4277734 },
      { tag: 'gloom_(expression)', category: 0, browse: true, semantic_sub: '表情', post_count: 7484 },
      { tag: 'smile_(e.g.o)', category: 0, browse: true, semantic_sub: '表情', post_count: 900 },
      { tag: 'kira!_mankai_smile_(idolmaster)', category: 3, browse: false, semantic_sub: '表情', post_count: 33 },
      { tag: 'angry_dog_noises_(meme)', category: 0, browse: true, semantic_sub: '表情', post_count: 44 },
      { tag: 'sweat', category: 0, browse: true, semantic_sub: '生理反应', post_count: 793673 },
      { tag: ':d', category: 0, browse: true, semantic_sub: '颜文字', post_count: 871871, is_kaomoji: true },
      { tag: 'light_smile', category: 0, browse: true, semantic_sub: '表情', post_count: 112290 },
      { tag: 'crooked_smile', category: 0, browse: true, semantic_sub: '表情', post_count: 48 },
      null,
    ];
    const strict = STEST.filterVocabTags(rows, { scope: 'expression', strict: true });
    const loose = STEST.filterVocabTags(rows, { scope: 'expression', strict: false });
    return strict.map(t => t.tag).join(',') === 'smile,gloom_(expression),:d,light_smile'
      && loose.map(t => t.tag).join(',') === 'smile,gloom_(expression),:d,light_smile,crooked_smile';
  })());
  check('filterVocabTags: 生理反应 stays out of expression but is fine for other scopes', (() => {
    const row = [{ tag: 'sweat', category: 0, browse: true, semantic_sub: '生理反应', post_count: 793673 }];
    return STEST.filterVocabTags(row, { scope: 'expression' }).length === 0
      && STEST.filterVocabTags(row, { scope: 'action' }).length === 1;
  })());
  check('vocabRequests: a typed term fetches once and pages client-side after filtering', (() => {
    const r = STEST.vocabRequests({ scope: 'expression', term: 'blush', group: 'joy', page: 2, r18: false });
    return r.mode === 'search' && r.clientPaged === true && r.strict === true && r.bodies.length === 1
      && r.bodies[0].query === 'blush' && r.bodies[0].mode === 'precision'
      && r.bodies[0].mains[0] === 'expression' && r.bodies[0].limit === STEST.SUGGEST_FETCH
      && r.bodies[0].offset === 0 && r.bodies[0].hide_nsfw === true;
  })());
  check('vocabRequests: the action 全部 chip browses the main with server paging and honours R18', (() => {
    const r = STEST.vocabRequests({ scope: 'action', term: '', group: '', page: 1, r18: true, groups: [{ key: '', zh: '全部' }] });
    return r.mode === 'browse' && r.clientPaged === false && r.bodies[0].mode === 'category'
      && r.bodies[0].mains[0] === 'action' && r.bodies[0].limit === STEST.SUGGEST_PAGE
      && r.bodies[0].offset === STEST.SUGGEST_PAGE && r.bodies[0].hide_nsfw === false && !r.bodies[0].subgroup;
  })());
  check('vocabRequests: the expression 全部 chip browses the 表情 subgroup only', (() => {
    const r = STEST.vocabRequests({ scope: 'expression', group: '', page: 0 });
    return r.mode === 'browse' && r.bodies[0].subgroup === 'expression:表情';
  })());
  check('vocabRequests: a subgroup chip browses that subgroup', (() => {
    const r = STEST.vocabRequests({ scope: 'expression', group: 'kaomoji', page: 0 });
    return r.mode === 'browse' && r.bodies[0].subgroup === 'expression:颜文字';
  })());
  check('vocabRequests: no chip fans out seed queries — every group is a real subgroup', (() => {
    const r = STEST.vocabRequests({ scope: 'expression', group: 'nope', page: 0 });
    return r.mode === 'browse' && r.bodies.length === 1 && r.bodies[0].subgroup === 'expression:表情'
      && !/seeds/.test(fs.readFileSync(path.join(ROOT, 'web/structured_ui.js'), 'utf8'));
  })());
  check('identity chips: real plugin subgroups only, 角色 subgroup never offered', (() => {
    return STEST.IDENTITY_GROUPS.map(g => g.zh).join(',') === '身份/职业,种族,体型,外貌,眼睛'
      && STEST.IDENTITY_GROUPS.every(g => typeof g.subgroup === 'string' && g.subgroup.startsWith('people:') || g.subgroup.startsWith('appearance:'))
      && STEST.IDENTITY_GROUPS.every(g => g.main === g.subgroup.split(':')[0] && !g.subgroup.includes('角色'));
  })());
  check('filterVocabTags: character scope keeps only category=4 and writes the raw tag', (() => {
    const rows = [
      { tag: 'sakurako_(idol)_(blue_archive)', category: 4, browse: false, post_count: 583 },
      { tag: 'sakurako_(blue_archive)_(cosplay)', category: 0, browse: true, post_count: 50 },
      { tag: 'sakurako-san_no_ashimoto_ni_wa_shitai_ga_umatteiru', category: 3, browse: false, post_count: 34 },
      { tag: 'anya\'s_heh_face_(meme)', category: 4, browse: false, post_count: 12 },
    ];
    const kept = STEST.filterVocabTags(rows, { scope: 'character' });
    const inserted = STEST.insertTagAtSegment('', 0, kept[0].tag);
    return kept.map(t => t.tag).join(',') === 'sakurako_(idol)_(blue_archive)'
      && inserted.text === 'sakurako_(idol)_(blue_archive), ';
  })());
  check('filterVocabTags: identity meta words and anatomy are dropped, R18 re-opens anatomy', (() => {
    const rows = [
      { tag: 'maid', category: 0, browse: true, post_count: 90000 },
      { tag: 'no_humans', category: 0, browse: true, post_count: 90000 },
      { tag: 'pairing_name', category: 0, browse: true, post_count: 900 },
      { tag: 'genderswap_(mtf)', category: 0, browse: true, post_count: 900 },
      { tag: 'blue_eyes', category: 0, browse: true, post_count: 900000 },
      { tag: 'pubic_hair', category: 0, browse: true, post_count: 9000 },
    ];
    const people = STEST.filterVocabTags(rows, { scope: 'people' }).map(t => t.tag).join(',');
    const looks = STEST.filterVocabTags(rows, { scope: 'appearance' }).map(t => t.tag).join(',');
    const looksR18 = STEST.filterVocabTags(rows, { scope: 'appearance', r18: true }).map(t => t.tag).join(',');
    return people === 'maid,blue_eyes,pubic_hair'
      && looks === 'maid,no_humans,pairing_name,blue_eyes'
      && looksR18 === 'maid,no_humans,pairing_name,blue_eyes,pubic_hair';
  })());
  check('vocabRequests: identity bar searches people + appearance and filters per subgroup', (() => {
    const search = STEST.vocabRequests({ scope: 'people', mains: ['people', 'appearance'], term: 'cat', page: 0 });
    const chip = STEST.vocabRequests({ scope: 'people', group: 'looks', page: 0, groups: STEST.IDENTITY_GROUPS });
    return search.mode === 'search' && search.bodies[0].mains.join(',') === 'people,appearance'
      && search.scopes.join(',') === 'people,appearance'
      && chip.mode === 'browse' && chip.bodies[0].subgroup === 'appearance:身体' && chip.scopes[0] === 'appearance';
  })());
  check('characterLabel: Chinese name first, raw tag kept; falls back to the tag alone', (() => {
    return STEST.characterLabel({ tag: 'hatsune_miku', translation: '初音未来（VOCALOID）' }) === '初音未来（VOCALOID） (hatsune_miku)'
      && STEST.characterLabel({ tag: 'saber_(fate)', cn: 'Saber（Fate）' }) === 'Saber（Fate） (saber_(fate))'
      && STEST.characterLabel({ tag: 'bloop', translation: '   ' }) === 'bloop'
      && STEST.characterLabel({ tag: 'bloop' }) === 'bloop'
      && STEST.characterLabel(null) === '';
  })());
  check('action bar: keyword search spans action + accessories, 全部 still browses action only', (() => {
    const s = STEST.vocabRequests({ scope: 'action', searchMains: ['action', 'accessories'], term: 'sword', page: 0 });
    const b = STEST.vocabRequests({ scope: 'action', searchMains: ['action', 'accessories'], term: '', group: '', page: 0, groups: [{ key: '', zh: '全部' }] });
    const src = fs.readFileSync(path.join(ROOT, 'web/structured_ui.js'), 'utf8');
    return s.bodies[0].mains.join(',') === 'action,accessories' && s.scopes.join(',') === 'action,accessories'
      && b.bodies[0].mains.join(',') === 'action'
      && /searchMains:\['action','accessories'\]/.test(src)
      && /accessories', \{ all: false \}\)/.test(src) && /动物/.test(src);
  })());
  check('scene bar: writes state.scene / state.style only, searches scene + light', (() => {
    const src = fs.readFileSync(path.join(ROOT, 'web/structured_ui.js'), 'utf8');
    const s = STEST.vocabRequests({ scope: 'scene', searchMains: ['scene', 'light'], term: 'street', page: 0 });
    return /field\(box, '场景 \/ 背景', state\.scene, v => \{ state\.scene = v; \}/.test(src)
      && /field\(box, '整页画风', state\.style, v => \{ state\.style = v; \}/.test(src)
      && /searchMains: \['scene', 'light'\]/.test(src)
      && s.bodies[0].mains.join(',') === 'scene,light';
  })());
  check('clothing: franchise uniforms are denied by exact tag, generic ones survive', (() => {
    const rows = [
      { tag: 'mitakihara_school_uniform', category: 0, browse: true, post_count: 5000 },
      { tag: 'ooarai_school_uniform', category: 0, browse: true, post_count: 5000 },
      { tag: 'hololive_summer_2023_swimsuit', category: 0, browse: true, post_count: 5000 },
      { tag: 'school_uniform', category: 0, browse: true, post_count: 900000 },
      { tag: 'one-piece_swimsuit', category: 0, browse: true, post_count: 90000 },
      { tag: 'gym_uniform', category: 0, browse: true, post_count: 90000 },
    ];
    const kept = STEST.filterVocabTags(rows, { scope: 'clothing' }).map(t => t.tag).join(',');
    const inAction = STEST.filterVocabTags(rows, { scope: 'action' }).map(t => t.tag).join(',');
    return kept === 'school_uniform,one-piece_swimsuit,gym_uniform'
      && inAction === 'mitakihara_school_uniform,ooarai_school_uniform,hololive_summer_2023_swimsuit,school_uniform,one-piece_swimsuit,gym_uniform'
      && STEST.SCOPE_DENY.clothing instanceof Set && STEST.SCOPE_DENY.clothing.size === 198;
  })());
  check('panel override: scene last in the panel, style folded behind a toggle', (() => {
    const src = fs.readFileSync(path.join(ROOT, 'web/structured_ui.js'), 'utf8');
    return /overrideField\('scene','本格场景'/.test(src)
      && /overrideField\('style','本格画风'/.test(src)
      && /if\(styleOpen\|\|styleHas\)overrideField\('style'/.test(src)
      && /clothes\.append\(badges,details\);refreshHistory\(\);\s*root\.append\(tail\);/.test(src)
      && /if\(!enabled\.checked\)\{ content\.append\(tail\); return; \}/.test(src)
      && /留空 = 沿用整页/.test(src);
  })());
  const uiSrc = fs.readFileSync(path.join(ROOT, 'web/structured_ui.js'), 'utf8');
  check('suggest bar registers no key interception (Space / Enter / Tab stay untouched)',
    !/addEventListener\(\s*['"]key(down|press)['"]|onkey(down|press)\s*=/.test(uiSrc));
} finally {
  fs.rmSync(TMP, { recursive: true, force: true });
}

console.log(`\n${pass}/${total} passed`);
if (pass !== total) process.exitCode = 1;
