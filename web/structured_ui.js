import { app } from '../../scripts/app.js';
const BUILD='v1.3.0';
const PANEL_SELECTED_EVENT = 'moss-manga-panel-selected';

/** ComfyUI 0.44 (frontend 1.57.x) migrateWidgetsValues drops the first saved
 *  widget value when widgets_values.length equals the forceInput-expanded
 *  slot count. Restore by field identity (state JSON / panel number / binding),
 *  never by raw input index, and write a 4-slot array on save so the next load
 *  is not equal-count-shifted. Empty binding "" is a real value and must be kept.
 */

function isStateJson(v) {
  try {
    const o = JSON.parse(String(v));
    return !!(o && typeof o === 'object' && !Array.isArray(o) && Array.isArray(o.characters) && o.panels && typeof o.panels === 'object' && !Array.isArray(o.panels));
  } catch (_) { return false; }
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
  const idx = vals.findIndex(isStateJson);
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
  if (named && isStateJson(named.state_json)) {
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
  return isStateJson(canon[0]);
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
    if (canon && isStateJson(canon[0])) {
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

const MOSS_VOCAB_EVENT='moss-vocab-capability';
let vocabCapability=null,vocabProbe=null;
function probeVocab(){
 if(vocabProbe)return vocabProbe;
 vocabProbe=fetch('/moss_vocab/search',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({query:'__probe__',scope:'all',source:'all',mode:'precision',limit:1,offset:0})})
  .then(r=>{vocabCapability=(r.status!==404);})
  .catch(()=>{vocabCapability=false;})
  .finally(()=>{try{window.dispatchEvent(new CustomEvent(MOSS_VOCAB_EVENT));}catch(_){}});
 return vocabProbe;
}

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

app.registerExtension({name:'moss.structured.safe',
 async beforeRegisterNodeDef(type,data){
 if(data.name!=='MOSSStructuredPrompt')return;
 patchStructuredPrototype(type);
 const old=type.prototype.onNodeCreated;
 type.prototype.onNodeCreated=function(){const out=old?.apply(this,arguments);const node=this;
 const sw=node.widgets.find(w=>w.name==='state_json'),pw=node.widgets.find(w=>w.name==='selected_panel'),tw=node.widgets.find(w=>w.name==='vocab_transfer'),bw=node.widgets.find(w=>w.name==='transfer_binding_json');
 const root=document.createElement('div');root.style.cssText='min-width:560px;max-height:560px;overflow:auto;padding:8px;box-sizing:border-box;background:#24242a;color:#eee;font:13px sans-serif';
 let state,actorId='',scope='page',history=[],future=[],search='',querySerial=0,queryTimer,vocabUI=false,suppressRender=false,editBefore=null,previewBusy=false;
 let refreshDerived=()=>{};
 const load=()=>{try{state=JSON.parse(sw.value);if(!Array.isArray(state.characters)||!state.panels||typeof state.panels!=='object')throw Error('结构无效');}catch(e){root.textContent='state_json 无效，请先在原文本框修复：'+e.message;return false;}return true;};
 const push=(snap)=>{history.push(snap===undefined?sw.value:snap);if(history.length>40)history.shift();future=[];};
 const save=()=>{sw.value=JSON.stringify(state);sw.callback?.(sw.value);app.graph?.setDirtyCanvas(true,true);};
 // Live-typing commit: keep suppressRender true across the widget assignment too —
 // ComfyUI's reactive widget store may invoke sw.callback from the value setter,
 // and our callback wrapper renders the whole panel (which steals focus).
 const saveQuiet=()=>{suppressRender=true;try{sw.value=JSON.stringify(state);}finally{suppressRender=false;}app.graph?.setDirtyCanvas(true,true);};
 const restoreState=(val)=>{suppressRender=true;try{sw.value=val;sw.callback?.(val);}finally{suppressRender=false;}app.graph?.setDirtyCanvas(true,true);render();};
 const el=(t,text)=>{const e=document.createElement(t);if(text)e.textContent=text;return e;};
 const button=(text,fn)=>{const b=el('button',text);b.onclick=e=>{e.preventDefault();fn();};return b;};
 const input=(label,value,fn)=>{const row=el('label',label+' ');row.style.cssText='display:flex;align-items:center;gap:6px;margin:4px 0';const i=el('input');i.value=value||'';i.style.cssText='min-width:180px;flex:1';i._labelNode=row.firstChild;i.onfocus=()=>{editBefore=sw.value;};i.onblur=()=>{editBefore=null;};i.oninput=()=>{if(editBefore!==null){push(editBefore);editBefore=null;}fn(i.value);saveQuiet();refreshDerived();};row.append(i);root.append(row);return i;};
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
 const exportCharacterCards=()=>{if(!load())return;downloadJsonFile('moss_characters_'+new Date().toISOString().slice(0,10)+'.json',{type:'moss_character_cards',version:1,exported_at:new Date().toISOString(),characters:state.characters});};
 const importCharacterCards=()=>{
  const inp=document.createElement('input');inp.type='file';inp.accept='.json,application/json';inp.style.display='none';inp.dataset.mossCardsImport='1';
  inp.addEventListener('cancel',()=>inp.remove());
  inp.onchange=async()=>{const f=inp.files?.[0];inp.remove();if(!f)return;try{const parsed=JSON.parse(await f.text());const res=normalizeCharacterCards(parsed);if(!res.ok){alert('导入人物卡失败：'+res.error);return;}push();state.characters=mergeCharacterCards(state.characters,res.cards);if(!state.characters.some(a=>a.id===actorId))actorId=state.characters[0]?.id||'';save();render();}catch(e){alert('读取人物卡失败：'+e.message);}};
  document.body.appendChild(inp);inp.click();
 };
 const slots=()=>{
  try{return JSON.parse(widgetValOf(findLayoutSource(),'layout_json')).panels.map((p,i)=>p.panel_id??i+1)}catch{return []}
 };
 const slot=()=>slots()[Number(pw.value)-1]??Number(pw.value);
 const panel=()=>state.panels[String(slot())]??={actors:{}};
 const visibleOutfit=(position,aid)=>visibleOutfitForSlots(state,slots(),position,aid);
 const actor=()=>state.characters.find(a=>a.id===actorId)||state.characters[0];
 const target=()=>{if(scope==='page')return actor();const p=panel();p.actors??={};return p.actors[actor().id]??={};};
 const inheritedPrior=(key)=>{
  if(key==='outfit' && scope==='panel') return visibleOutfit(Number(pw.value)||1, actor().id).value;
  return actor()?.[key]||'';
 };
 let category='hide',searchMode='precision',destination='identity';
 function render(){clearTimeout(queryTimer);refreshDerived=()=>{};if(!load())return;root.replaceChildren();
 const banner=el('div','MOSS 人物绑定 '+BUILD+' · 日常工作流：漫画制作整合版 · 点选②的格子会同步当前格');banner.style.color='#ffdf70';root.append(banner);
 root.append(button('撤销',()=>{if(history.length){future.push(sw.value);restoreState(history.pop());}}),button('重做',()=>{if(future.length){history.push(sw.value);restoreState(future.pop());}}),button(showRawJson?'收起原始JSON':'高级：显示原始JSON',()=>{showRawJson=!showRawJson;setStateJsonHidden(!showRawJson);render();}),button('检查 / 最终提示词',()=>{void openStructuredPreview();}),button('导出人物卡',exportCharacterCards),button('导入人物卡',importCharacterCards));
 const pageHint=el('div','整页的角色标签 / 画风标签 / 整体风景，都在 ④ 分镜编辑器顶部的「整页设置」里填；这里只管人物。');
 pageHint.style.cssText='opacity:.85;margin:2px 0 6px;color:#cde';root.append(pageHint);
 const layerNote=el('div','分层：整页共享风格/场景；人物默认（身份、默认服装、发型等）；逐格填写出场人物与动作/表情/视线，服装默认沿用上一格，只写本格变化。绑定按钮仍是手动指定目标，不会自动给标签分类。');
 layerNote.style.cssText='opacity:.9;margin:4px 0 8px;line-height:1.4;color:#cde';root.append(layerNote);
 const scopes=el('select');for(const [v,t]of [['page','人物默认（整页）'],['panel','当前人物 × 当前格覆盖']]){const o=el('option',t);o.value=v;scopes.append(o);}scopes.value=scope;scopes.onchange=()=>{scope=scopes.value;render();};root.append(scopes);
 const pn=el('input');pn.type='number';pn.min=1;pn.value=pw.value;pn.style.width='60px';pn.onchange=()=>{pw.value=Math.max(1,parseInt(pn.value)||1);render();};root.append(el('span',' 当前格 '),pn);
 const pick=el('select');for(const a of state.characters){const o=el('option',a.id+' '+(a.identity||''));o.value=a.id;pick.append(o);}actorId=actor()?.id||'';pick.value=actorId;pick.onchange=()=>{actorId=pick.value;render();};root.append(pick);
 root.append(button('添加人物',()=>{push();let n=1;while(state.characters.some(a=>a.id==='actor'+n))n++;state.characters.push({id:'actor'+n,identity:'',outfit:'',action:'',expression:'',gaze:''});actorId='actor'+n;save();render();}));
 if(!actor()){root.append(el('div','请添加人物'));return;}
 input('身份（稳定 ID '+actor().id+'）',actor().identity,v=>actor().identity=v);
 if(scope==='page'){
  const defTip=el('div','人物默认服装是第1格起点；之后每格默认沿用上一格已结算服装。动作/表情/视线仍按本格填写，不沿用上格。');
  defTip.style.cssText='opacity:.85;margin:2px 0 6px;color:#cde';root.append(defTip);
 }
 const fields=[['outfit','服装'],['action','动作'],['expression','表情'],['gaze','视线']];
 const dst=target();
 const panelNo=Number(pw.value)||1;
 let outfitPanelUi=null;
 for(const [k,title]of fields){
  if(k==='outfit' && scope==='panel'){
   const inh=visibleOutfit(panelNo, actor().id);
   const hasOv=Object.prototype.hasOwnProperty.call(dst,'outfit');
   const srcLabel=hasOv?'本格覆盖':(inh.source==='character'?'继承自人物默认':`继承自第${inh.sourcePanel}格`);
   const inp=input(title+`（${srcLabel}；按分格创建顺序继承）`, hasOv?dst.outfit:inh.value, v=>dst[k]=v);
   const tip=el('div',`当前生效服装：${(hasOv?dst.outfit:inh.value)||'（空）'} · ${srcLabel}`);
   tip.style.cssText='opacity:.85;margin:2px 0 6px;color:#cde';root.append(tip);
   outfitPanelUi={inp,tip,title};
   root.append(button(title+'恢复继承（沿用上格/默认）',()=>{push();delete target()[k];save();render();}));
  }else{
   input(title+(scope==='panel'?'（空值也是覆盖；可点恢复继承）':''),dst[k]??actor()[k],v=>dst[k]=v);
   if(scope==='panel')root.append(button(title+'恢复继承',()=>{push();delete target()[k];save();render();}));
  }
 }
 const maxP=slots().length||Math.max(panelNo, ...Object.keys(state.panels||{}).map(n=>parseInt(n,10)||0), 1);
 const tl=outfitRowsForSlots(state,slots(),actor().id,maxP);
 const line=el('div','服装沿革：'+tl.map(r=>{
  const mark=r.source==='override'?'覆盖':(r.source==='character'&&r.n===1?'默认':'沿用');
  return `第${r.n}格[${mark}] ${(r.value||'（空）')}`;
 }).join(' → '));
 line.style.cssText='margin:6px 0;padding:6px;background:#1c1c22;border:1px solid #445;border-radius:4px;line-height:1.4';
 root.append(line);
 refreshDerived=()=>{
  const aid=actor()?.id||'';
  if(pick){
   for(const o of pick.options){const a=state.characters.find(x=>x.id===o.value);if(a)o.textContent=a.id+' '+(a.identity||'');}
   const cur=actor()?.id||'';if(pick.value!==cur)pick.value=cur;
  }
  const tl2=outfitRowsForSlots(state,slots(),aid,maxP);
  line.textContent='服装沿革：'+tl2.map(r=>{
   const mark=r.source==='override'?'覆盖':(r.source==='character'&&r.n===1?'默认':'沿用');
   return `第${r.n}格[${mark}] ${(r.value||'（空）')}`;
  }).join(' → ');
  if(outfitPanelUi){
   const inh2=visibleOutfit(panelNo, aid);
   const hasOv2=Object.prototype.hasOwnProperty.call(dst,'outfit');
   const srcLabel2=hasOv2?'本格覆盖':(inh2.source==='character'?'继承自人物默认':`继承自第${inh2.sourcePanel}格`);
   if(outfitPanelUi.inp._labelNode)outfitPanelUi.inp._labelNode.textContent=outfitPanelUi.title+`（${srcLabel2}；按分格创建顺序继承） `;
   outfitPanelUi.tip.textContent=`当前生效服装：${(hasOv2?dst.outfit:inh2.value)||'（空）'} · ${srcLabel2}`;
  }
 };
 if(scope==='panel'){const p=panel();input('当前格镜头',p.camera,v=>p.camera=v);const enable=el('input');enable.type='checkbox';enable.checked=target().enabled!==false;enable.onchange=()=>{push();target().enabled=enable.checked;save();};root.append(el('span','本格出现此人物 '),enable);}
 root.append(el('hr'));
 const showVocab=(vocabCapability!==false)&&vocabUI;
 root.append(button((vocabCapability===false?'（未装词库插件）':'')+(vocabUI?'收起选词面板':'展开选词面板（可选）'),()=>{vocabUI=!vocabUI;render();}));
 if(showVocab){const modeSel=el('select');for(const [v,t]of [['precision','精准搜索'],['category','分类搜索']]){const o=el('option',t);o.value=v;modeSel.append(o);}modeSel.value=searchMode;modeSel.onchange=()=>{searchMode=modeSel.value;results();};root.append(modeSel);
 const cats=el('select');for(const [v,t]of [['hide','隐藏 R18（默认）'],['show','显示全部（含 R18）'],['only','只看 R18']]){const o=el('option',t);o.value=v;cats.append(o);}cats.value=category||'hide';cats.onchange=()=>{category=cats.value;results();};root.append(cats);
 const query=el('input');query.placeholder=searchMode==='category'?'分类：服装 / 动作 / 表情 / 背景…':'精准：具体中英文词条';query.value=search;query.oninput=()=>{search=query.value;clearTimeout(queryTimer);querySerial++;queryTimer=setTimeout(results,180);};root.append(query);
 const dest=el('select');for(const [k,title]of [['identity','当前角色身份'],...fields,['scene','整页场景'],['style','整页风格'],['camera','当前格镜头']]){const o=el('option',title);o.value=k;dest.append(o);}dest.value=destination;dest.onchange=()=>destination=dest.value;root.append(el('div','插入目标须明确选择；不会自动判断多人归属：'),dest);}
 const bridge=el('div','选词是可选的：装了词库插件才会出现搜索框。也可手动把文字放进 vocab_transfer，再应用到明确目标；不会自动猜测角色归属。');root.append(bridge);
 const applyValue=(key, val, replace)=>{
  let obj; if(key==='scene'||key==='style')obj=state;else if(key==='camera')obj=panel();else if(key==='identity')obj=actor();else obj=target();
  let prior=Object.prototype.hasOwnProperty.call(obj,key)?String(obj[key]||''):'';
  if(!replace && !prior && key==='outfit' && scope==='panel' && !Object.prototype.hasOwnProperty.call(obj,'outfit')) prior=inheritedPrior('outfit');
  obj[key]=replace||!prior?val:prior+', '+val;
 };
 const transfer=(replace)=>{if(!tw){alert('后端需重启以出现 vocab_transfer');return;}const val=String(tw.value||'').trim();if(!val)return;push();applyValue(destination,val,replace);save();render();};
 root.append(button('应用上游缓冲词：追加到所选目标',()=>transfer(false)),button('应用上游缓冲词：替换所选目标',()=>transfer(true)));
 if(bw){let binding={};try{binding=JSON.parse(bw.value||'{}')}catch{}const status=el('div',binding.enabled?`Anima连线生成时应用：${binding.actor_id||'整页'} / ${binding.scope==='page'?'整页默认':'第'+binding.panel+'格'} / ${binding.field}（原字段不回写）`:'Anima连线尚未绑定到字段');status.style.color='#8fdaff';root.append(status);
 root.append(button('将Anima连线词追加到当前目标（生成时）',()=>{bw.value=JSON.stringify({enabled:true,actor_id:actor().id,scope,panel:Number(pw.value),panel_id:slot(),field:destination,mode:'append'});bw.callback?.(bw.value);app.graph?.setDirtyCanvas(true,true);render();}),button('停用连线绑定',()=>{bw.value='{}';bw.callback?.(bw.value);render();}));}
 if(showVocab){
 const list=el('div');list.style.cssText='max-height:170px;overflow:auto';root.append(list);
 async function results(){const serial=++querySerial;list.replaceChildren();const term=search.trim();if(!term){list.append(el('div','输入关键词检索 Anima 同源通用词库；不加载个人素材，不显示默认私人建议。'));return;}list.append(el('div','正在查询通用词库…'));try{const r=await fetch('/moss_vocab/search',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({query:term,scope:category==='only'?'r18':'all',hide_nsfw:category!=='show',source:'all',mode:searchMode,limit:40,offset:0})});if(!r.ok)throw Error('HTTP '+r.status);const data=await r.json();if(data.success!==true||!Array.isArray(data.tags))throw Error('词库响应无效');if(serial!==querySerial)return;list.replaceChildren();if(data.matched===false){list.append(el('div',data.message||'未识别分类'));return;}list.append(el('div',`${searchMode==='category'?'分类':'精准'} ${data.main_zh||''} ${data.version||''} · 返回 ${(data.tags||[]).length} 条`));for(const v of (data.tags||[])){const b=button((v.cn||v.translation||'')+' · '+v.tag,()=>{push();applyValue(destination,v.tag,false);save();render();});b.title='来源：'+v.src+' | 分类：'+v.status+' | '+(v.semantic_group||'');list.append(b);}}catch(e){if(serial!==querySerial)return;list.replaceChildren();list.append(el('div','通用词库不可用：'+e.message+'。未回退到个人素材；已有角色/剧情数据不变。'));}}
 results();root.append(el('div','与 Anima 同一 /moss_vocab/search。分类模式浏览语义类；R18带徽标可出现在各类。未映射不假装已分类。'));
 }else if(vocabUI&&vocabCapability===false){const note=el('div','未检测到词库插件（/moss_vocab/search 不可用），选词面板已隐藏。人物绑定、服装继承、生成链路都不受影响；安装词库插件后刷新页面即可出现。');note.style.cssText='opacity:.85;margin:8px 0;padding:6px;background:#1c1c22;border:1px solid #445;border-radius:4px;line-height:1.4;color:#c9a';root.append(note);}
 if(tw){
  if(vocabUI){tw.hidden=false;delete tw.computeSize;if(tw.element)tw.element.style.display='';}
  else{tw.hidden=true;tw.computeSize=()=>[0,-4];if(tw.element)tw.element.style.display='none';}
 }
 if(vocabCapability===null)probeVocab();

 }
 const dw=node.addDOMWidget('moss_roles','MOSS_STRUCTURED',root,{serialize:false,hideOnZoom:false});dw.computeLayoutSize=()=>({minWidth:600,minHeight:560});node.setSize([Math.max(node.size?.[0]||0,620),Math.max(node.size?.[1]||0,850)]);
 let showRawJson=false;
 const setStateJsonHidden=(hidden)=>{
  if(!sw)return;
  if(hidden){sw.hidden=true;sw.computeSize=()=>[0,-4];if(sw.element)sw.element.style.display='none';}
  else{sw.hidden=false;delete sw.computeSize;if(sw.element)sw.element.style.display='';}
 };
 setStateJsonHidden(true);

 const oldStateCallback=sw.callback;sw.callback=function(){const r=oldStateCallback?.apply(this,arguments);if(!suppressRender)render();return r;};const oldPanelCallback=pw.callback;pw.callback=function(){const r=oldPanelCallback?.apply(this,arguments);render();return r;};const oldConfigure=node.onConfigure;node.onConfigure=function(){const r=oldConfigure?.apply(this,arguments);queueMicrotask(render);return r;};
 const onPanelEvt = (e) => {
    if(e?.detail?.origin && String(findLayoutSource()?.id)!==String(e.detail.origin.id))return;
    applyLayoutPanelSelection(pw, e?.detail?.panel);
    render();
  };
  const bus = (typeof window !== 'undefined' ? window : globalThis);
  bus.addEventListener(PANEL_SELECTED_EVENT, onPanelEvt);
 const onVocabCap=()=>{render();};
 bus.addEventListener(MOSS_VOCAB_EVENT, onVocabCap);
  const oldRemoved = node.onRemoved;
  node.onRemoved = function () {
    bus.removeEventListener(PANEL_SELECTED_EVENT, onPanelEvt);
    bus.removeEventListener(MOSS_VOCAB_EVENT, onVocabCap);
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
  window.MOSS_STRUCTURED_TEST = { BUILD, resolvedOutfit, outfitTimeline, visibleOutfitForSlots, outfitRowsForSlots, applyLayoutPanelSelection, PANEL_SELECTED_EVENT, isStateJson, isPanelNumber, canonicalizeRecord, canonicalizeArray, canonicalizeFromNodeInfo, collectWidgetsByName, applyWidgetsByName, repairGraphNodes, normalizeCharacterCards, mergeCharacterCards };
}
