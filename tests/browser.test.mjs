import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { readFile, mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from 'playwright-core';

const port = Number(process.env.TEST_PORT ?? 7414);
const base = 'http://127.0.0.1:' + port;
let server, browser, page, context;
const errors = [];
let primary;
const images = process.env.CAPTURE_DIR;

async function until(fn, label) {
  for (let i = 0; i < 45; i++) {
    if (await fn()) return;
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw Error(label);
}
async function saved(p = page) {
  await until(async () => (await p.locator('#save-status').textContent()) === 'Saved on this device', 'Workspace did not save');
}
async function showBoards(p = page) {
  const button = p.getByRole('button',{name:'Show boards',exact:true});
  if (await button.getAttribute('aria-expanded') !== 'true') await button.click();
}
async function snapshotBackup(p = page) {
  await showBoards(p);
  await p.locator('#workspace-menu summary').click();
  const pending = p.waitForEvent('download');
  await p.getByRole('button', {name: 'Export workspace JSON', exact: true}).click();
  const download = await pending;
  assert.equal(download.suggestedFilename(), 'threadboard.backup.json');
  return JSON.parse(await readFile(await download.path(), 'utf8'));
}
async function importBackup(p, value) {
  await p.locator('#backup-input').setInputFiles({
    name: 'backup.json', mimeType: 'application/json', buffer: Buffer.from(typeof value === 'string' ? value : JSON.stringify(value))
  });
  if (typeof value !== 'string') {
    await p.getByRole('heading',{name:'Review backup',exact:true}).waitFor();
    assert.match(await p.locator('#confirm-counts').innerText(), /Notes/);
    await p.getByRole('button',{name:'Import backup',exact:true}).click();
    await p.locator('#confirm-change').waitFor({state:'hidden'});
  }
}
async function seedLegacy(p, skipCleanup = false) {
  const url = base + '/__test_fixture__';
  await p.route(url, route => route.fulfill({
    contentType: 'text/html',
    body: '<!doctype html><title>Test fixture</title><link rel="icon" href="/mark.svg">'
  }));
  await p.goto(url);
  await p.evaluate(async skip => {
    const { demoWorkspace } = await import('/js/demo.js');
    const { saveWorkspace } = await import('/js/storage.js');
    if (skip) localStorage.setItem('threadboard.welcome.v1','1');
    await saveWorkspace(demoWorkspace());
  }, skipCleanup);
}
before(async () => {
  server = spawn(process.execPath, ['scripts/server.mjs'], {env:{...process.env, PORT:String(port)}, stdio:'ignore'});
  await until(async () => { try { return (await fetch(base)).ok; } catch { return false; } }, 'Server did not start');
  browser = await chromium.launch({headless:true,channel:'chrome'});
  context = await browser.newContext({viewport:{width:1300,height:780}, deviceScaleFactor:1.25, acceptDownloads:true});
  page = await context.newPage();
  page.on('pageerror', e=>errors.push(e.message));
  page.on('console', m=>{ if(m.type()==='error') errors.push(m.location().url + ": " + m.text()); });
  page.on('dialog', d=>d.accept());
  await seedLegacy(page,true);
  await page.goto(base);
  await page.locator('[data-placement-id="p-railcar"]').waitFor();
  if (images) await mkdir(resolve(images),{recursive:true});
});
after(async () => {
  await browser?.close();
  server?.kill();
});

test('one note across two boards and the table, survives a new tab', async () => {
  const card = page.locator('[data-placement-id="p-railcar"]');
  if (images) await page.screenshot({path:resolve(images,'01-board.png')});
  await card.dblclick();
  assert.equal(await page.getByRole('textbox',{name:'Note title'}).inputValue(),'Railcar R211T');
  if (images) {
    await page.getByRole('button',{name:'Fit board',exact:true}).click();
    await page.getByRole('button',{name:'Preview',exact:true}).click();
    await page.screenshot({path:resolve(images,'02-editor.png')});
  }
  await page.getByRole('button',{name:'Close',exact:true}).click();
  await page.getByRole('button',{name:'Table',exact:true}).click();
  const status = page.getByRole('button',{name:'Status for Railcar R211T',exact:true});
  await status.click();
  await page.getByRole('listbox',{name:'Status for Railcar R211T'}).getByRole('option',{name:'Done',exact:true}).click();
  await page.getByRole('textbox',{name:'Tags for Railcar R211T'}).fill('Rolling stock, High priority');
  await page.getByRole('textbox',{name:'Tags for Railcar R211T'}).press('Enter');
  await saved();
  if (images) await page.screenshot({path:resolve(images,'03-table.png')});
  await page.getByRole('button',{name:'Board',exact:true}).click();
  assert.equal(await card.locator('[data-status]').getAttribute('data-status'),'done');
  await showBoards();
  await page.getByRole('button',{name:'Launch plan',exact:true}).click();
  const twin = page.locator('[data-placement-id="l-railcar"]');
  assert.match(await twin.innerText(),/High priority/);
  await page.reload();
  await showBoards();
  await page.getByRole('button',{name:'Launch plan',exact:true}).click();
  assert.match(await twin.innerText(),/High priority/);
  assert.equal(await twin.locator('[data-status]').getAttribute('data-status'),'done');
  primary = await snapshotBackup();
  assert.equal(primary.notes.filter(n=>n.id==='railcar').length,1);
});

test('creation, independent geometry and placement-only deletion with undo', async () => {
  await showBoards();
  await page.getByRole('button',{name:'Production',exact:true}).click();
  await page.getByRole('button',{name:'New note',exact:true}).click();
  await page.getByRole('textbox',{name:'Note title'}).fill('Timing notes');
  await page.getByRole('textbox',{name:'Note body'}).fill('The mock train departs at seven bells.');
  await page.getByRole('button',{name:'Close',exact:true}).click();
  assert.equal(await page.locator('.tb-canvas-card').filter({hasText:'Timing notes'}).count(),1);
  await showBoards();
  await page.getByRole('button',{name:'Launch plan',exact:true}).click();
  await page.getByRole('button',{name:'Add existing',exact:true}).click();
  await page.getByRole('searchbox',{name:'Search notes'}).fill('Timing notes');
  await page.locator('#picker-results').getByRole('button',{name:/Timing notes/}).click();
  assert.equal(await page.locator('.tb-canvas-card').filter({hasText:'Timing notes'}).count(),1);

  const card = page.locator('[data-placement-id="l-railcar"]');
  await page.getByRole('button',{name:'Fit board',exact:true}).click();
  const position = await card.boundingBox();
  await page.mouse.move(position.x+22,position.y+19);
  await page.mouse.down();
  await page.mouse.move(position.x+52,position.y+50,{steps:10});
  await page.mouse.up();
  await saved();
  const state = await snapshotBackup();
  const specified = id => state.placements.find(p=>p.id===id);
  const old = id => primary.placements.find(p=>p.id===id);
  assert.notEqual(specified('l-railcar').x,old('l-railcar').x);
  assert.equal(specified('p-railcar').x,old('p-railcar').x);
  await card.click();
  await page.getByRole('button',{name:'Remove from board',exact:true}).click();
  assert.equal(await card.count(),0);
  await page.getByRole('button',{name:'Undo',exact:true}).click();
  assert.equal(await card.count(),1);
  await page.getByRole('button',{name:'Redo',exact:true}).click();
  assert.equal(await card.count(),0);
  await page.getByRole('button',{name:'Undo',exact:true}).click();
  await saved();
});

test('search body text, stable wiki link, backlinks and inert Markdown', async () => {
  await showBoards();
  await page.keyboard.press(process.platform==='darwin'?'Meta+k':'Control+k');
  await page.getByRole('searchbox',{name:'Search notes'}).fill('seven bells');
  await page.locator('#picker-results').getByRole('button',{name:/Timing notes/}).click();
  const name = page.getByRole('textbox',{name:'Note title'});
  assert.equal(await name.inputValue(),'Timing notes');
  const body = page.getByRole('textbox',{name:'Note body'});
  await body.fill('This note contains some raw markup: <img src=x onerror=alert(1)>\n');
  await page.getByRole('button',{name:'Link note',exact:true}).click();
  await page.getByRole('textbox',{name:'Find note to link'}).fill('Railcar R211T');
  await page.locator('.ed-link-choice').filter({hasText:'Railcar R211T'}).click();
  await page.getByRole('button',{name:'Preview',exact:true}).click();
  assert.equal(await page.locator('.ed-preview img').count(),0);
  await page.locator('.ed-preview').getByRole('button',{name:'Railcar R211T'}).click();
  assert.equal(await name.inputValue(),'Railcar R211T');
  assert.equal(await page.locator('.ed-backlinks').getByRole('button',{name:'Timing notes'}).count(),1);
  await name.fill('Railcar R211T revised');
  await page.locator('.ed-backlinks').getByRole('button',{name:'Timing notes'}).click();
  await page.getByRole('button',{name:'Preview',exact:true}).click();
  await page.locator('.ed-preview').getByRole('button',{name:'Railcar R211T revised'}).click();
  assert.equal(await name.inputValue(),'Railcar R211T revised');
  await page.getByRole('button',{name:'Close',exact:true}).click();
  await saved();
});

test('backup roundtrip, corrupt import protection and a 200-card interaction', async t => {
  const full = await snapshotBackup();
  const other = await browser.newContext({viewport:{width:1440,height:950}, acceptDownloads:true});
  const p = await other.newPage();
  p.on('pageerror', e=>errors.push(e.message));
  p.on('console', m=>{if(m.type()==='error') errors.push(m.location().url + ": " + m.text());});
  p.on('dialog',d=>d.accept());
  await p.goto(base);
  await showBoards(p);
  await p.getByRole('button',{name:'My board',exact:true}).waitFor();
  await p.locator('#workspace-menu summary').click();
  await p.getByRole('button',{name:'Start an empty workspace',exact:true}).click();
  await p.getByRole('button',{name:'Replace workspace',exact:true}).click();
  await p.locator('#confirm-change').waitFor({state:'hidden'});
  await saved(p);
  assert.match(await p.locator('#note-count').innerText(),/^0$/);
  await importBackup(p,full);
  await p.getByRole('button',{name:'Launch plan',exact:true}).waitFor();
  await saved(p);
  assert.deepEqual(await snapshotBackup(p),full);
  await importBackup(p,'{"version":1,"notes":[null]}');
  await p.getByText(/Import failed/).waitFor();
  assert.deepEqual(await snapshotBackup(p),full);

  const stress = { version:1, boards:[{id:'stress', title:'Capacity test'}], placements:[], notes:[], edges:[] };
  for(let i=0;i<200;i++) {
    stress.notes.push({id:'n'+i,title:'Card '+i,body:'Synthetic performance test row.',tags:['Test'],status:'todo',updatedAt:'2026-12-20T00:00:00Z',links:[]});
    stress.placements.push({id:'p'+i,boardId:'stress',noteId:'n'+i,x:35+i%12*240,y:30+Math.floor(i/12)*152,width:210,height:120,color:'sage'});
    if(i%12!==0) stress.edges.push({id:'e'+i,boardId:'stress',from:'p'+(i-1),to:'p'+i});
  }
  await importBackup(p,stress);
  await until(async()=>await p.locator('.tb-canvas-card').count()===200,'Expected 200 rendered cards');
  const metrics = [];
  for (const glass of [true, false]) {
    await p.locator('#appearance summary').click();
    await p.locator('#glass-choice').setChecked(glass);
    assert.equal(await p.locator('html').getAttribute('data-glass'), glass ? 'on' : 'off');
    await p.locator('#appearance summary').click();
    const blur = await p.locator('.tb-canvas-tools').evaluate(el => getComputedStyle(el).backdropFilter);
    if (glass) assert.match(blur,/blur\(/);
    else assert.equal(blur, 'none');
    const board = p.locator('.tb-canvas');
    await board.hover({position:{x:240,y:230}});
    const start = performance.now();
    const transform = await p.locator('.tb-canvas-world').evaluate(el=>el.style.transform);
    await p.mouse.wheel(0,-250);
    await until(async()=>await p.locator('.tb-canvas-world').evaluate(el=>el.style.transform)!==transform,'Wheel did not update camera');
    await p.getByRole('button',{name:'Fit board',exact:true}).click();
    const c = p.locator('[data-placement-id="p1"]');
    const previous = await c.evaluate(el=>el.style.left);
    const rect = await c.boundingBox();
    await p.mouse.move(rect.x+8,rect.y+8); await p.mouse.down();
    await p.mouse.move(rect.x+26,rect.y+17,{steps:8}); await p.mouse.up();
    await until(async()=>await c.evaluate(el=>el.style.left)!==previous,'Card did not move');
    await saved(p);
    metrics.push(`${glass?'glass':'opaque'}: ${Math.round(performance.now()-start)}ms`);
  }
  const after = await snapshotBackup(p);
  assert.notEqual(after.placements[1].x,stress.placements[1].x);
  await p.reload();
  await p.locator('#view-title').waitFor();
  assert.equal(await p.locator('html').getAttribute('data-glass'),'off');
  t.diagnostic(`Chrome ${browser.version()} on ${process.platform}/${process.arch}: 200 cards, ${stress.edges.length} arrows; ${metrics.join(', ')}. Interaction automation wall time, not FPS.`);
  await other.close();
  assert.deepEqual(errors,[]);
});

test('Air drawers leave the canvas at window width; annotations persist with Undo and erase', async () => {
  await showBoards();
  await page.getByRole('button',{name:'Production',exact:true}).click();
  const stage = page.locator('.tb-canvas');
  const original = await stage.evaluate(e=>e.getBoundingClientRect().width);
  await page.getByRole('button',{name:'Hide sidebar',exact:true}).click();
  assert.equal(await byDrawer('sidebar-toggle'),'false');
  assert.equal(await stage.evaluate(e=>e.getBoundingClientRect().width),original);
  const card=page.locator('[data-placement-id=p-railcar]');
  await card.dblclick();
  assert.equal(await page.getByRole('textbox',{name:'Note title'}).inputValue(),'Railcar R211T revised');
  assert.equal(await stage.evaluate(e=>e.getBoundingClientRect().width),original);
  await page.getByRole('button',{name:'Close',exact:true}).click();
  await page.getByRole('button',{name:'Show note inspector',exact:true}).click();
  assert.equal(await page.getByRole('textbox',{name:'Note title'}).inputValue(),'Railcar R211T revised');
  await page.getByRole('button',{name:'Close',exact:true}).click();
  await page.getByRole('button',{name:'Pen',exact:true}).click();
  await page.mouse.move(465,530); await page.mouse.down();
  await page.mouse.move(488,555,{steps:5}); await page.mouse.move(534,532,{steps:5}); await page.mouse.up();
  assert.equal(await page.locator('[data-mark-kind=pen]').count(),1);
  await page.getByRole('button',{name:'Draw rectangle',exact:true}).click();
  await page.mouse.move(590,490); await page.mouse.down();
  await page.mouse.move(660,530,{steps:8}); await page.mouse.up();
  assert.equal(await page.locator('[data-mark-kind=rect]').count(),1);
  await page.getByRole('button',{name:'Add canvas text',exact:true}).click();
  await page.mouse.click(690,505);
  const text=page.locator('.tb-canvas-text-entry textarea');
  await text.fill('QA text only');
  await text.press('Enter');
  assert.equal(await page.locator('[data-mark-kind=text] text').textContent(),'QA text only');
  await page.getByRole('button',{name:'Undo',exact:true}).click();
  assert.equal(await page.locator('[data-mark-kind=text]').count(),0);
  await page.getByRole('button',{name:'Redo',exact:true}).click();
  assert.equal(await page.locator('[data-mark-kind=text]').count(),1);
  await saved();
  await page.reload();
  await page.locator('[data-mark-kind=pen]').waitFor();
  assert.equal(await page.locator('[data-mark-kind=text] text').textContent(),'QA text only');
  await page.getByRole('button',{name:'Erase annotation',exact:true}).click();
  const rectHit = await page.locator('[data-mark-kind=rect] .tb-canvas-mark-hit').boundingBox();
  await page.mouse.click(rectHit.x+rectHit.width/2,rectHit.y+0.5);
  assert.equal(await page.locator('[data-mark-kind=rect]').count(),0);
  assert.deepEqual(errors,[]);
  async function byDrawer(id){return page.locator('#'+id).getAttribute('aria-expanded');}
});

test('keyboard capture and selective recovery survive reload, without replacing later work', async () => {
  await showBoards();
  await page.getByRole('button',{name:'Production',exact:true}).click();
  await page.keyboard.press(process.platform==='darwin'?'Meta+k':'Control+k');
  const query = page.getByRole('searchbox',{name:'Search notes'});
  await query.fill('Brake test brief');
  await query.press('Enter');
  const field = page.getByRole('textbox',{name:'Note body'});
  await field.waitFor();
  assert.equal(await page.getByRole('textbox',{name:'Note title'}).inputValue(),'Brake test brief');
  await until(async()=>await field.evaluate(el=>el===document.activeElement),'Quick capture did not focus Markdown');
  await page.keyboard.type('Use this as a real working draft.');
  await page.getByRole('button',{name:'Delete note',exact:true}).click();
  await page.locator('#confirm-change').getByRole('button',{name:'Delete note',exact:true}).click();
  await page.locator('#confirm-change').waitFor({state:'hidden'});
  await saved();
  const deleted = await snapshotBackup();
  assert.equal(deleted.notes.some(n=>n.title==='Brake test brief'),false);
  await page.getByRole('button',{name:'New note',exact:true}).click();
  await page.getByRole('textbox',{name:'Note title'}).fill('Later edit to keep');
  await page.getByRole('button',{name:'Close',exact:true}).click();
  await saved();
  await page.reload();
  await showBoards();
  await page.locator('#workspace-menu summary').click();
  await page.getByRole('button',{name:'Recover earlier work'}).click();
  await page.getByRole('button',{name:'Review Deleted note: Brake test brief'}).click();
  await page.getByRole('button',{name:'Restore note',exact:true}).click();
  await page.locator('#confirm-change').waitFor({state:'hidden'});
  assert.equal(await page.getByRole('textbox',{name:'Note title'}).inputValue(),'Brake test brief');
  assert.equal(await page.getByRole('textbox',{name:'Note body'}).inputValue(),'Use this as a real working draft.');
  await page.getByRole('button',{name:'Close',exact:true}).click();
  const restored = await snapshotBackup();
  assert.equal(restored.notes.some(n=>n.title==='Later edit to keep'),true);
  assert.equal(restored.placements.some(p=>restored.notes.find(n=>n.title==='Brake test brief').id===p.noteId),true);
});

test('camera restores after reload and restores a different board camera when switching', async () => {
  await showBoards();
  await page.getByRole('button',{name:'Production',exact:true}).click();
  await page.getByRole('button',{name:'Zoom in',exact:true}).click();
  await page.getByRole('button',{name:'Zoom in',exact:true}).click();
  const transform = await page.locator('.tb-canvas-world').evaluate(e=>e.style.transform);
  await page.getByRole('button',{name:'Launch plan',exact:true}).click();
  await page.getByRole('button',{name:'Zoom out',exact:true}).click();
  const other = await page.locator('.tb-canvas-world').evaluate(e=>e.style.transform);
  assert.notEqual(other,transform);
  await page.getByRole('button',{name:'Production',exact:true}).click();
  assert.equal(await page.locator('.tb-canvas-world').evaluate(e=>e.style.transform),transform);
  await page.reload();
  await page.locator('[data-placement-id=p-railcar]').waitFor();
  assert.equal(await page.locator('.tb-canvas-world').evaluate(e=>e.style.transform),transform);
  assert.deepEqual(errors,[]);
});

test('first launch is empty and the guide reopens; old demos are backed up and removed', async () => {
  for (const legacy of [false, true]) {
    const isolated = await browser.newContext({viewport:{width:1280,height:800}});
    try {
      const p = await isolated.newPage();
      if (legacy) await seedLegacy(p);
      await p.goto(base);
      await p.getByText('Welcome to Threadboard',{exact:true}).waitFor();
      assert.equal(await p.locator('[data-placement-id]').count(), 0);
      await p.getByRole('button',{name:'Read the quick guide',exact:true}).click();
      const guide = p.getByRole('region',{name:'Quick guide'});
      await guide.waitFor();
      assert.equal(await guide.locator('article').count(), 11);
      await guide.getByText('Notes and Markdown',{exact:true}).click();
      assert.equal(await guide.getByText(/Double-click a card/).isVisible(),true);
      await p.keyboard.press('Escape');
      await guide.waitFor({state:'hidden'});
      await p.getByRole('button',{name:'Quick guide',exact:true}).click();
      await guide.waitFor();
      await guide.getByRole('button',{name:'Open search',exact:true}).click();
      await p.locator('#picker').waitFor();
      await p.keyboard.press('Escape');
      if (legacy) {
        const entries = await p.evaluate(async () => (await import('/js/storage.js')).listRecovery());
        assert.equal(entries[0]?.notes, 6);
      }
      await p.reload();
      await p.getByText('Welcome to Threadboard',{exact:true}).waitFor();
      assert.equal(await p.locator('[data-placement-id]').count(), 0);
    } finally { await isolated.close(); }
  }
});

test('editing a note does not replace unrelated cards or arrows', async () => {
  await showBoards();
  await page.getByRole('button',{name:'Production',exact:true}).click();
  await page.getByRole('button',{name:'Hide sidebar',exact:true}).click();
  await page.getByRole('button',{name:'Fit board',exact:true}).click();
  const supporting = page.locator('[data-placement-id="p-station"]');
  const arrow = page.locator('g[data-edge-id="e-controls"]');
  await supporting.evaluate(n=>{window.qaUnrelatedCard=n;});
  await arrow.evaluate(n=>{window.qaUnrelatedArrow=n;});
  await page.locator('[data-placement-id="p-railcar"]').dblclick();
  await page.getByRole('textbox',{name:'Note body'}).fill('Typing does not recreate the whole board.');
  assert.equal(await supporting.evaluate(n=>n===window.qaUnrelatedCard),true);
  assert.equal(await arrow.evaluate(n=>n===window.qaUnrelatedArrow),true);
  await page.getByRole('button',{name:'Close',exact:true}).click();
  await saved();
});

test('custom menus support keyboard, Escape, and outside clicks', async () => {
  await page.getByRole('button',{name:'Table',exact:true}).click();
  const status = page.getByRole('button',{name:'Filter by status',exact:true});
  await status.focus();
  await page.keyboard.press('ArrowDown');
  const menu = page.getByRole('listbox',{name:'Filter by status'});
  await menu.waitFor();
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  assert.equal(await page.locator('#table-status').inputValue(),'done');
  const statuses = await page.locator('#table-body select').evaluateAll(items=>items.map(i=>i.value));
  assert.ok(statuses.length > 0 && statuses.every(value=>value==='done'));
  assert.equal(await status.evaluate(b=>document.activeElement===b),true);
  await status.click();
  await page.keyboard.press('Home');
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('#table-status').inputValue(),'done');
  const tags = page.getByRole('button',{name:'Filter by tag',exact:true});
  await tags.click();
  await page.getByRole('listbox',{name:'Filter by tag'}).waitFor();
  await page.getByRole('searchbox',{name:'Filter notes'}).click();
  assert.equal(await page.getByRole('listbox').count(),0);
  await status.click();
  await page.getByRole('option',{name:'All statuses',exact:true}).click();
});

test('draws an extra shape with custom ink and keeps the canvas text font after reload', async () => {
  await page.getByRole('button',{name:'Board',exact:true}).click();
  if (await page.locator('#sidebar-toggle').getAttribute('aria-expanded') === 'true') {
    await page.getByRole('button',{name:'Hide sidebar',exact:true}).click();
  }
  await page.getByRole('button',{name:'More shapes',exact:true}).click();
  await page.getByRole('option',{name:'Star',exact:true}).click();
  await page.getByRole('button',{name:'Annotation color',exact:true}).click();
  const palette = page.getByRole('dialog',{name:'Color palette'});
  await palette.getByRole('textbox',{name:'HEX color'}).fill('#D45173');
  await palette.getByRole('button',{name:'Apply',exact:true}).click();
  await page.getByRole('button',{name:'Annotation size',exact:true}).click();
  await page.getByRole('option',{name:'7 px',exact:true}).click();
  const stage = await page.locator('.tb-canvas').boundingBox();
  await page.mouse.move(stage.x+620,stage.y+270);
  await page.mouse.down();
  await page.mouse.move(stage.x+710,stage.y+360,{steps:6});
  await page.mouse.up();
  const star = page.locator('[data-mark-kind="star"]').last().locator('polygon.tb-canvas-mark-shape');
  assert.equal(await star.getAttribute('stroke'),'#d45173');
  assert.equal(await star.getAttribute('stroke-width'),'7');
  await page.getByRole('button',{name:'Add canvas text',exact:true}).click();
  await page.getByRole('button',{name:'Font family',exact:true}).click();
  await page.getByRole('option',{name:'Menlo',exact:true}).click();
  await page.getByRole('button',{name:'Font size',exact:true}).click();
  await page.getByRole('option',{name:'32 px',exact:true}).click();
  await page.mouse.click(stage.x+620,stage.y+405);
  await page.getByRole('textbox',{name:'Annotation text'}).fill('Canvas typography');
  await page.getByRole('button',{name:'Add text',exact:true}).click();
  await saved();
  await page.reload();
  const label = page.locator('[data-mark-kind=text] text').filter({hasText:'Canvas typography'});
  assert.equal(await label.getAttribute('font-size'),'32');
  assert.match(await label.getAttribute('style'),/Menlo/);
  assert.equal(await star.count(),1);
});

test('deletes one or all boards with confirmation and restores only chosen boards', async () => {
  const isolated = await browser.newContext({viewport:{width:1280,height:800},acceptDownloads:true});
  try {
    const p = await isolated.newPage();
    await seedLegacy(p,true);
    await p.goto(base);
    await p.locator('#board-actions summary').click();
    await p.getByRole('button',{name:'Delete board…',exact:true}).click();
    await p.getByRole('button',{name:'Cancel',exact:true}).click();
    assert.equal(await p.locator('#view-title').textContent(),'Production');
    await p.locator('#board-actions summary').click();
    await p.getByRole('button',{name:'Delete board…',exact:true}).click();
    await p.getByRole('button',{name:'Delete board',exact:true}).click();
    await p.getByRole('heading',{name:'Launch plan',exact:true}).waitFor();
    await showBoards(p);
    await p.locator('#workspace-menu summary').click();
    await p.getByRole('button',{name:'Delete all boards…',exact:true}).click();
    await p.getByRole('button',{name:'Delete all boards',exact:true}).click();
    await p.getByRole('heading',{name:'All notes',exact:true}).waitFor();
    assert.equal(await p.locator('#table-body tr').count(),6);
    await p.reload();
    await showBoards(p);
    assert.equal(await p.locator('#board-list button').count(),0);
    await p.locator('#workspace-menu summary').click();
    await p.getByRole('button',{name:'Recover earlier work'}).click();
    await p.getByRole('button',{name:'Review Deleted board: Production',exact:true}).click();
    await p.getByRole('button',{name:'Restore boards',exact:true}).click();
    await p.getByRole('heading',{name:'Production',exact:true}).waitFor();
    assert.equal(await p.locator('#board-list button').count(),1);
    assert.equal(await p.locator('[data-placement-id="p-railcar"]').count(),1);
    assert.equal(await p.locator('#note-count').innerText(),'6');
  } finally { await isolated.close(); }
});
