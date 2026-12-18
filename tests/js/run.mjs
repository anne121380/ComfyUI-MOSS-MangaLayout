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
  check('structured panel banner marks this build', STEST.BUILD === 'v1.3.0', STEST.BUILD);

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
} finally {
  fs.rmSync(TMP, { recursive: true, force: true });
}

console.log(`\n${pass}/${total} passed`);
if (pass !== total) process.exitCode = 1;
