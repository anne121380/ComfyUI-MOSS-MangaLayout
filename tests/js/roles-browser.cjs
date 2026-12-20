// Optional integration test: NODE_PATH must contain playwright-core. Uses Edge and local ComfyUI.
const {chromium}=require('playwright-core');
const assert=require('node:assert/strict');
const workflow=require('../../workflows/moss_manga_page.json');
(async()=>{
  const browser=await chromium.launch({channel:'msedge',headless:true});
  try {
    const p=await browser.newPage({viewport:{width:1920,height:1800}});
    p.setDefaultTimeout(8500);
    await p.route('**/*',route=>{
      const req=route.request();
      if(req.method()==='GET'||req.method()==='HEAD')return route.continue();
      return route.fulfill({status:200,json:{}});
    });
    p.on('pageerror',e=>{if(e.stack?.includes('structured_ui.js'))console.error(e.stack);});
    await p.goto('http://127.0.0.1:8188/',{waitUntil:'domcontentloaded'});
    await p.waitForFunction(()=>window.app?.graph && window.MOSS_STRUCTURED_TEST,null,{timeout:45000});
    const root=p.locator('.moss-roles:visible').first();
    const label=name=>root.getByLabel(name,{exact:true});
    const click=name=>root.getByRole('button',{name,exact:true}).click();
    const values=()=>p.evaluate(()=>app.graph._nodes.find(n=>n.type==='MOSSStructuredPrompt').serialize().widgets_values);
    const state=async()=>JSON.parse((await values())[0]);
    async function load(graph){
      await p.evaluate(async graph=>{
        await app.loadGraphData(graph,true,true);
        const n=app.graph._nodes.find(n=>n.type==='MOSSStructuredPrompt');
        app.canvas.ds.scale=1;app.canvas.centerOnNode(n);
      },graph);
      await root.waitFor();
    }
    await load(workflow);
    console.log('Loaded',await root.innerText());
    const before=await values();assert.equal(before.length,4);
    assert.equal(await root.locator('textarea[aria-label="身份 / 外观"],textarea[aria-label="原始 JSON"]').count(),0);
    await label('当前格').selectOption('2');assert.equal((await values())[0],before[0]);
    await click('＋ 新角色');assert(await label('身份 / 外观').evaluate(e=>document.activeElement===e));
    const id=await label('角色').inputValue();
    await label('身份 / 外观').fill('original actor');await label('默认服装').fill('blue coat');await click('完成');
    await click('编辑角色资料');assert.equal(await label('默认服装').inputValue(),'blue coat');await click('完成');
    const action=label('动作');await action.pressSequentially('walking');
    assert(await action.evaluate(e=>document.activeElement===e));
    await click('撤销');assert.equal(await action.inputValue(),'');await click('重做');assert.equal(await action.inputValue(),'walking');
    await label('本格换装').check();assert.equal(await label('本格服装').inputValue(),'blue coat');await label('本格服装').fill('');
    const read=async()=>(await state()).panels['2'].actors[id];
    assert.deepEqual(await read(),{action:'walking',outfit_mode:'override',outfit:''});
    const saved=await values();await load(await p.evaluate(()=>app.graph.serialize()));
    assert.deepEqual(await values(),saved);await label('角色').selectOption(id);
    assert(await label('本格换装').isChecked());await label('沿用').check();
    assert.deepEqual(await read(),{action:'walking',outfit_mode:'inherit'});
    await label('本格出场').uncheck();assert.equal(await action.count(),0);await label('本格出场').check();
    await action.fill('tag'.repeat(180));assert(await root.evaluate(e=>e.scrollWidth<=e.clientWidth && [...e.querySelectorAll('textarea')].every(t=>t.scrollWidth<=t.clientWidth+1)));
    await click('更多 ▾');await click('词库与 Anima 连线绑定');await click('生成时追加到目标');
    const binding=JSON.parse((await values())[3]);assert.equal(binding.actor_id,id);assert.equal(binding.panel_id,2);
    // malformed state falls back to the raw JSON editor and recovers
    const setStateRaw=v=>p.evaluate(v=>{const n=app.graph._nodes.find(n=>n.type==='MOSSStructuredPrompt');const w=n.widgets.find(w=>w.name==='state_json');w.value=v;w.callback?.(v);},v);
    for(const bad of [JSON.stringify({characters:[null],panels:{}}),JSON.stringify({characters:[{id:'a'}],panels:{'1':{actors:{a:[]}}}}),JSON.stringify({characters:[{id:'a'},{id:'a'}],panels:{}})]){
      await setStateRaw(bad);
      assert.equal(await root.getByText('人物数据无效').count(),1);
      assert.equal(await root.getByLabel('原始 JSON',{exact:true}).count(),1);
    }
    await root.getByLabel('原始 JSON',{exact:true}).fill(JSON.stringify({characters:[{id:'actor1',identity:'restored',outfit:'coat'}],panels:{}}));
    await root.getByRole('button',{name:'应用 JSON',exact:true}).click();
    assert.equal(await label('角色').inputValue(),'actor1');
    console.log('PASS: P0 workflow, profile, focus, undo, outfit, reload, presence, wrapping, binding, malformed-state fallback');
  } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
