/* Codex Prism · GPL-3.0-only · desktop renderer regressions.
 * Run with npm run test:renderer. Only this optional suite uses playwright-core.
 * It creates an isolated browser context, never connects to a Codex session. */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { compileRuntimeBundle } from '../src/runtime/bundle-compiler.mjs';
import { SPECTRUM } from '../src/config/spectrum.mjs';
import { transferWallpaper } from '../src/daemon/wallpaper-media.mjs';
import { normalizeConfig } from '../src/config/schema.mjs';

const { chromium } = createRequire(import.meta.url)('playwright-core');
const launch = process.env.PRISM_BROWSER_PATH
  ? { executablePath:process.env.PRISM_BROWSER_PATH } : { channel:'msedge' };
let browser;
before(async () => { browser = await chromium.launch({ ...launch, headless:true }); });
after(async () => { await browser?.close(); });

// The windows app paints a sibling behind main and two inset pseudo-elements
// on a wrapper outside the footer. A simple <main> fixture misses all three.
const html = `<!doctype html><html data-theme="dark" lang="zh-CN"><style>
  *{box-sizing:border-box} body,p{margin:0} body{font:14px/20px system-ui}
  [data-app-shell-frame]{display:flex;height:100vh;padding-top:36px}
  header{position:absolute;inset:0 0 auto;height:36px}
  [data-app-shell-surface-backing]{position:absolute;inset:36px 0 0 268px;background:#0e0e11}
  [data-app-shell-surface-backing]::before{content:"";position:absolute;inset:0;background:#0e0e11}
  aside{width:268px} main{flex:1;position:relative;isolation:isolate}
  [data-app-shell-fade]{position:absolute;inset:46px 0 auto;height:40px;background:linear-gradient(#0e0e11,transparent)}
  .host-footer{position:absolute;inset:auto 0 0;pointer-events:none}
  .host-footer::before,.host-footer::after{content:"";position:absolute;inset:49px 16px 16px;background:linear-gradient(transparent,#0e0e11)}
  .host-footer::after{inset:auto 16px 0;height:16px;background:#0e0e11}
  [data-thread-scroll-footer]{position:relative;padding:0 16px 16px}
  [data-composer-surface-variant]{position:relative;pointer-events:auto;margin:auto;max-width:736px;min-height:98px;padding-top:12px}
  [data-composer-input-layout]{overflow:auto;padding:0 12px;max-height:72px}
  /* Desktop applies its two-row minimum to every child, including overlays. */
  [data-rich-text-layout] > * {min-height:var(--composer-editor-min-height,40px)}
  .vertical-scroll-fade-mask {mask-image:linear-gradient(black calc(100% - 10px),transparent)}
  .ProseMirror{min-height:40px;outline:0;white-space:pre-wrap;overflow-wrap:anywhere}
</style><div id="root"><div data-app-shell-frame data-app-shell-page-surface="true">
  <header data-app-shell-titlebar></header><div data-app-shell-surface-backing></div>
  <aside data-app-shell-left-panel-appearance></aside><main data-app-shell-main-surface>
  <div data-app-shell-fade="true"></div><div data-app-action-timeline-scroll>
    <div class="host-footer"><div data-thread-scroll-footer><div data-thread-composer-backdrop>
      <div data-composer-placement="thread"><div data-composer-surface-variant="default">
        <div data-composer-input-layout data-rich-text-layout class="vertical-scroll-fade-mask"><div class="ProseMirror" contenteditable="true"><p><br></p></div></div>
      </div></div>
    </div></div></div>
  </div></main></div></div></html>`;

async function fixture(t, settings={}) {
  const page = await browser.newPage({viewport:{width:1920,height:1032}});
  const errors = [];
  page.on('pageerror', err => errors.push(err.message));
  t.after(async () => { await page.close(); assert.deepEqual(errors,[]); });
  await page.setContent(html);
  const { script } = compileRuntimeBundle({ motionLevel:'ultra', mascot:{enabled:false}, ...settings });
  await page.evaluate(source => {
    window.__codexPrismHostCall = () => {};
    // Supply a synthetic renderer location to the unmodified production script.
    Function('location', source)({ protocol:'app:',host:'-',pathname:'/index.html',search:'' });
  }, script);
  await page.waitForSelector('#codex-prism-dock-host',{state:'attached',timeout:3000});
  return page;
}

test('System shows local support codes only on request and leaves starring to GitHub',async t => {
  const page = await fixture(t,{language:'zh-CN',dockWidth:380});
  page.setDefaultTimeout(4000);
  const requests = [];
  page.on('request',request=>requests.push(request.url()));
  await page.setViewportSize({width:1060,height:550});
  await page.keyboard.press('Alt+Shift+p');
  await page.locator('[data-tab=system]').click();
  const repo='https://github.com/XiGuaOhh/codex-prism';
  const star=page.getByRole('link',{name:'GitHub Star'});
  assert.equal(await star.getAttribute('href'),repo);
  assert.equal(await star.getAttribute('target'),'_blank');
  assert.equal(await star.getAttribute('rel'),'noopener noreferrer');
  await page.evaluate(()=>Object.defineProperty(navigator,'clipboard',{
    configurable:true, value:{writeText:async value=>{window.copied=value;}}
  }));
  await page.getByRole('button',{name:'复制仓库链接'}).click();
  assert.equal(await page.evaluate(()=>window.copied),repo);
  const open=page.getByRole('button',{name:'赞助',exact:true});
  const code=page.locator('.support-code img');
  assert.equal(await open.getAttribute('aria-expanded'),'false');
  assert.equal(await code.getAttribute('src'),null);
  await open.press('Enter');
  assert.equal(await open.getAttribute('aria-expanded'),'true');
  for (const [method,w,h] of [['微信赞赏',1037,1037],['支付宝',1080,1620],['微信赞赏',1037,1037]]) {
    const option=page.getByRole('button',{name:method,exact:true});
    await option.press('Space');
    assert.equal(await option.getAttribute('aria-pressed'),'true');
    assert.deepEqual(await code.evaluate(async img=>{
      await img.decode();
      return [img.src.startsWith('data:image/'),img.naturalWidth,img.naturalHeight];
    }),[true,w,h]);
    const box=await page.locator('.support-paper').boundingBox();
    assert.ok(box.y>0 && box.y+box.height<=550 && box.width===box.height);
  }
  await open.click();
  assert.equal(await code.getAttribute('src'),null);
  await open.click();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Alt+Shift+p');
  assert.equal(await open.getAttribute('aria-expanded'),'false');
  assert.equal(await code.getAttribute('src'),null);
  assert.deepEqual(requests,[]);
});

test('Prism Spectrum goes from an offline poster to the actual looping MP4 and back to a landscape',async t=>{
  const page=await fixture(t,{language:'zh-CN',dockWidth:380});
  page.setDefaultTimeout(8000);
  const requests=[];
  page.on('request',request=>{if (/^https?:/.test(request.url())) requests.push(request.url());});
  await page.evaluate(()=>{
    window.patches=[];
    window.__codexPrismHostCall=raw=>window.patches.push(JSON.parse(raw).patch);
  });
  await page.keyboard.press('Alt+Shift+p');
  await page.locator('[data-tab=wallpaper]').click();
  const tile=page.getByRole('button',{name:'极光流光',exact:true});
  assert.equal(await page.locator('.scene-tile').count(),7);
  assert.equal(await page.locator('.scene-tile').first().locator('.preview').getAttribute('aria-label'),'极光流光');
  assert.equal(await page.locator('video').count(),0);
  await tile.locator('img').evaluate(img=>img.decode());
  await page.getByRole('button',{name:'收藏 极光流光'}).click();
  await page.getByRole('button',{name:'收藏',exact:true}).click();
  await tile.click();
  const patches=await page.evaluate(()=>window.patches);
  assert.deepEqual(patches[0].wallpaper.favorites,[SPECTRUM.file]);
  assert.deepEqual(patches[1].wallpaper.recent,[SPECTRUM.file]);
  assert.equal(patches[1].wallpaper.file,SPECTRUM.file);
  const cfg=normalizeConfig({language:'zh-CN',dockWidth:380,mascot:{enabled:false},
    wallpaper:{...patches[0].wallpaper,...patches[1].wallpaper}});
  const poster=page.locator('img.cp-wp-media');
  await poster.evaluate(img=>img.decode());
  assert.equal(await poster.evaluate(img=>img.naturalWidth),640);
  // Exercise the daemon's actual local chunk transport in this isolated page.
  await transferWallpaper({evaluate:expression=>page.evaluate(expression)},cfg);
  await page.evaluate(settings=>window.__codexPrismApplyHostState(settings,true),cfg);
  const video=page.locator('video.cp-wp-media');
  await page.waitForFunction(()=>document.querySelector('video.cp-wp-media')?.currentTime>0);
  assert.deepEqual(await video.evaluate(v=>[v.videoWidth,v.videoHeight,v.duration,v.loop,v.muted,v.paused,
    v.src.startsWith('blob:'),window.__codexPrismIncomingMedia===undefined]),[1920,1080,12,true,true,false,true,true]);
  await page.waitForSelector('html[data-codex-prism-tint="1"]');
  const hide=hidden=>page.evaluate(value=>{
    Object.defineProperty(document,'hidden',{configurable:true,value});
    document.dispatchEvent(new Event('visibilitychange'));
  },hidden);
  await hide(true);
  assert.equal(await video.evaluate(v=>v.paused),true);
  await hide(false);
  await page.waitForFunction(()=>!document.querySelector('video.cp-wp-media').paused);
  // Watch playback cross the original 12 s boundary without a native seek.
  // Speed up this regression, but don't alter currentTime or skip the seam.
  await video.evaluate(v=>{
    window.seam={src:v.src,seeks:0};
    v.addEventListener('seeking',()=>window.seam.seeks++);
    v.playbackRate=2;
  });
  await page.waitForFunction(()=>document.querySelector('video.cp-wp-media')?.currentTime>12.25,null,{timeout:13000});
  assert.deepEqual(await video.evaluate(v=>[v.src===window.seam.src,window.seam.seeks,v.buffered.length,
    v.buffered.start(0)>0,v.buffered.end(0)>13,v.buffered.end(0)<20,v.paused]),[true,0,1,true,true,true,false]);
  await page.getByRole('button',{name:'最近',exact:true}).click();
  assert.equal(await tile.getAttribute('aria-pressed'),'true');
  await page.getByRole('button',{name:'本地',exact:true}).click();
  assert.equal(await tile.count(),0);
  await page.getByRole('button',{name:'精选',exact:true}).click();
  await page.getByRole('button',{name:'极光湾',exact:true}).click();
  await poster.evaluate(img=>img.decode());
  assert.equal(await poster.getAttribute('data-source'),'aurora');
  assert.equal(await video.count(),0);
  assert.deepEqual(requests,[]);
});

test('Prism Spectrum falls back to a muted native loop when the stream cannot open',async t=>{
  const cfg=normalizeConfig({mascot:{enabled:false},wallpaper:{...SPECTRUM,enabled:true}});
  const page=await fixture(t,cfg);
  await page.evaluate(()=>{
    window.streamAttempts=0;
    MediaSource.prototype.addSourceBuffer=()=>{window.streamAttempts++;throw new Error('buffer unavailable');};
  });
  await transferWallpaper({evaluate:expression=>page.evaluate(expression)},cfg);
  await page.evaluate(settings=>window.__codexPrismApplyHostState(settings,true),cfg);
  await page.waitForFunction(()=>document.querySelector('video.cp-wp-media')?.currentTime>0.1,null,{timeout:8000});
  const native=page.locator('video.cp-wp-media');
  assert.deepEqual(await native.evaluate(v=>[window.streamAttempts,v.duration,v.muted,v.loop,v.paused,v.error]),[1,12,true,true,false,null]);
  await page.waitForSelector('html[data-codex-prism-tint="1"]');
});

const transparent = 'rgba(0, 0, 0, 0)';
test('class-based sidebar shares the chat mask without extra wallpaper blur',async t => {
  const page = await fixture(t,{wallpaper:{enabled:true,scene:'aurora',blur:0,panelAlpha:56,convOverlay:25}});
  await page.evaluate(()=>{
    const sidebar=document.querySelector('aside');
    sidebar.removeAttribute('data-app-shell-left-panel-appearance');
    sidebar.classList.add('app-shell-left-panel');
  });
  const styles=await page.evaluate(()=>{
    const side=getComputedStyle(document.querySelector('aside'));
    const main=getComputedStyle(document.querySelector('main'));
    return [side.backdropFilter,side.backgroundColor,main.backgroundColor,side.backgroundImage,main.backgroundImage];
  });
  assert.equal(styles[0],'none');
  assert.equal(styles[1],styles[2]);
  assert.equal(styles[3],styles[4]);
});

test('wallpaper shows through the backing and the conversation, then restores the shell',async t => {
  const page = await fixture(t,{wallpaper:{enabled:true,scene:'aurora'}});
  await page.locator('.cp-wp-media').evaluate(img=>img.decode());
  // Compare rendered pixels to catch an opaque sibling even if the main
  // element's computed background looks correct.
  async function sample() {
    const png = await page.screenshot({clip:{x:0,y:495,width:1920,height:4}});
    return page.evaluate(async encoded => {
      const img = new Image();
      img.src='data:image/png;base64,'+encoded;
      await img.decode();
      const canvas=document.createElement('canvas');
      canvas.width=img.width;
      const ctx=canvas.getContext('2d');
      ctx.drawImage(img,0,0);
      return [125,780,1600].map(x=>[...ctx.getImageData(x,1,1,1).data].slice(0,3));
    },png.toString('base64'));
  }
  const painted=await sample();
  const paint = () => page.evaluate(() => {
    const style = sel => getComputedStyle(document.querySelector(sel));
    return [style('[data-app-shell-surface-backing]').backgroundColor,
      style('main').backgroundColor,style('[data-app-shell-fade]').backgroundImage,
      getComputedStyle(document.querySelector('[data-app-shell-surface-backing]'),'::before').backgroundColor];
  });
  const [back,main,fade,fill] = await paint();
  assert.equal(back,transparent);
  assert.equal(fill,transparent);
  assert.doesNotMatch(main,/^rgb\(/);
  assert.doesNotMatch(fade,/\brgb\(/);
  await page.evaluate(cfg=>window.__codexPrismApplyHostState(cfg,false),normalizeConfig({mascot:{enabled:false}}));
  assert.equal((await paint())[0],'rgb(14, 14, 17)');
  assert.equal((await paint())[3],'rgb(14, 14, 17)');
  assert.equal(await page.locator('#codex-prism-wallpaper-layer').count(),0);
  const plain=await sample();
  painted.forEach((sample,i)=>{
    const delta=sample.reduce((sum,channel,k)=>sum+Math.abs(channel-plain[i][k]),0);
    assert.ok(delta>10,'no scene behind sample '+i);
  });
});

test('composer glow has no opaque inset strips across window sizes',async t => {
  const page = await fixture(t);
  for (const width of [1920,1081]) {
    await page.setViewportSize({width,height:800});
    const layers = await page.locator('.host-footer').evaluate(footer =>
      ['::before','::after'].map(pseudo=>{
        const cs=getComputedStyle(footer,pseudo);
        return [cs.content,cs.left,cs.right,cs.backgroundColor,cs.backgroundImage];
      }));
    for (const [content,left,right,color,image] of layers) {
      if (content==='none' || content==='normal') continue;
      assert.deepEqual([left,right],['0px','0px']);
      assert.equal(color,transparent);
      assert.doesNotMatch(image,/\brgb\(/);
    }
  }
});

async function editor(t) {
  const page=await fixture(t,{intensity:0});
  await page.locator('.ProseMirror').focus();
  await page.waitForSelector('[data-codex-prism-caret-visible]',{timeout:2500});
  return page;
}
async function caret(page) {
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
  return page.evaluate(()=>{
    const node=document.querySelector('[data-codex-prism-caret-visible]');
    const pos=getSelection().getRangeAt(0).getBoundingClientRect();
    return { visible:!!node, native:getComputedStyle(document.querySelector('.ProseMirror p')).caretColor,
      x:node?.getBoundingClientRect().left, target:pos.left, y:node?.getBoundingClientRect().top };
  });
}
test('Chinese composition keeps one moving caret, commits in place and respects selection',async t => {
  const page=await editor(t);
  const ime=await page.context().newCDPSession(page);
  await page.keyboard.type('abc');
  for (const text of ['n','ni','nihao']) {
    await ime.send('Input.imeSetComposition',{text,selectionStart:text.length,selectionEnd:text.length});
    const state=await caret(page);
    assert.equal(state.visible,true,'lost the Prism caret while composing '+text);
    assert.equal(state.native,transparent);
  }
  await ime.send('Input.insertText',{text:'你好'});
  await page.waitForTimeout(210);
  const end=await caret(page);
  assert.equal(await page.locator('.ProseMirror').textContent(),'abc你好');
  assert.ok(Math.abs(end.target-end.x)<1.5);
  await page.keyboard.press('Shift+ArrowLeft');
  assert.equal((await caret(page)).visible,false);
  await page.keyboard.press('ArrowRight');
  assert.equal((await caret(page)).visible,true);
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.waitForSelector('.cp-smooth-caret',{state:'detached',timeout:2000});
  assert.notEqual((await caret(page)).native,transparent);
});

test('hard line break and empty paragraph do not lose the caret',async t => {
  const page=await editor(t);
  await page.keyboard.type('text');
  const start=await caret(page);
  await page.keyboard.press('Shift+Enter');
  const next=await caret(page);
  assert.equal(next.visible,true);
  assert.ok(next.y>start.y+12);
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Backspace');
  assert.equal((await caret(page)).visible,true);
});

test('continuous typing animates horizontally and stays aligned after a multiline scroll',async t => {
  const page=await editor(t);
  await page.keyboard.type('alpha');
  await page.waitForTimeout(220);
  await page.evaluate(()=>{
    window.motionSeen = false;
    document.addEventListener('transitionrun',ev=>{
      if (ev.target.matches('.cp-smooth-caret') && ev.propertyName==='transform') window.motionSeen=true;
    });
  });
  await page.keyboard.type('beta');
  await page.waitForFunction(()=>window.motionSeen,null,{timeout:2000});
  await page.keyboard.insertText(('\n测试换行').repeat(10));
  await page.keyboard.type('xy');
  await page.waitForTimeout(200);
  const pos=await page.evaluate(()=>{
    const r=document.querySelector('[data-codex-prism-caret-visible]').getBoundingClientRect();
    const line=getSelection().getRangeAt(0).getBoundingClientRect();
    const parent=document.querySelector('[data-composer-input-layout]');
    return {dy:Math.abs((r.y+r.height/2)-(line.y+line.height/2)),dx:Math.abs(r.x-line.x),scroll:parent.scrollTop};
  });
  assert.ok(pos.scroll>0);
  assert.ok(pos.dx<1.5 && pos.dy<1.5,JSON.stringify(pos));
});

test('14px editor keeps a compact caret even next to a tall placeholder and attachments',async t=>{
  const page=await editor(t);
  const size=()=>page.evaluate(()=>{
    const ed=document.querySelector('.ProseMirror');
    const mark=document.querySelector('[data-codex-prism-caret-visible]');
    const r=mark?.getBoundingClientRect();
    return [r?.height,r?.width,r?.top-ed.getBoundingClientRect().top];
  });
  await page.evaluate(()=>{
    const ed=document.querySelector('.ProseMirror');
    const attachment=document.createElement('div');
    attachment.style.height='132px';
    ed.closest('[data-composer-surface-variant]').prepend(attachment);
    ed.innerHTML='<p><span style="font:30px/40px system-ui"><br></span></p>';
    getSelection().collapse(ed.firstChild.firstChild,0);
    ed.dispatchEvent(new InputEvent('input',{bubbles:true}));
  });
  await caret(page);
  await page.waitForTimeout(170);
  const [h,w,top]=await size();
  assert.ok(h>=13 && h<=15 && w<=1.6 && top>=0 && top+h<=21,JSON.stringify({h,w,top}));
  await page.evaluate(()=>{
    const ed=document.querySelector('.ProseMirror');
    ed.innerHTML='<p><br></p>';
    getSelection().collapse(ed.firstChild,0);
  });
  const ime=await page.context().newCDPSession(page);
  await ime.send('Input.imeSetComposition',{text:'ni',selectionStart:2,selectionEnd:2});
  await caret(page);
  const [height,width,y]=await size();
  assert.ok(height<=15 && width<=1.6 && y+height<=20);
});

test('wallpaper sample drives the host and dock, respects overrides and clears stale color',async t=>{
  const page=await fixture(t,{wallpaper:{enabled:true,scene:'aurora'}});
  const palette=()=>page.evaluate(()=>{
    const root=document.documentElement;
    const dock=document.getElementById('codex-prism-dock-host');
    return [root.dataset.codexPrismTint || '',getComputedStyle(root).getPropertyValue('--cp-tint').trim(),
      getComputedStyle(dock).getPropertyValue('--accent').trim(),root.style.getPropertyValue('--codex-prism-tone-1')];
  });
  const ready=()=>page.waitForSelector('html[data-codex-prism-tint="1"]',{timeout:3600});
  await ready();
  const cold=await palette();
  assert.equal(cold[1],cold[2]);
  assert.equal(cold[1],cold[3]);
  const change=cfg=>page.evaluate(c=>window.__codexPrismApplyHostState(c,false),normalizeConfig({mascot:{enabled:false},...cfg}));
  const wallpaper={enabled:true,scene:'ember'};
  await change({wallpaper});
  await ready();
  assert.notEqual((await palette())[1],cold[1]);
  await change({wallpaper,accent:'iris'});
  assert.equal((await palette())[0],'');
  await change({wallpaper,autoTint:false});
  assert.equal((await palette())[3],'');
  await change({});
  assert.equal((await palette())[3],'');
});

test('glass follows the pointer, resizes with attachments and releases its filter',async t=>{
  const page=await fixture(t,{intensity:0});
  const box=page.locator('[data-composer-surface-variant]');
  const r=await box.boundingBox();
  const map=()=>page.locator('#codex-prism-lens feImage').getAttribute('href');
  assert.equal(await box.getAttribute('data-cp-glass'),'lens');
  const initial=await map();
  assert.ok(initial.startsWith('data:image/png;base64,'));
  await page.mouse.move(r.x+100,r.y+40);
  await page.waitForFunction(()=>document.querySelector('.cp-glass-light').style.getPropertyValue('--cp-hot')==='1.00');
  assert.equal(await page.locator('.ProseMirror .cp-glass-light').count(),0);
  await box.evaluate(el=>el.style.minHeight='230px');
  await page.waitForFunction(src=>document.querySelector('#codex-prism-lens feImage').getAttribute('href')!==src,initial);
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.waitForFunction(()=>!document.querySelector('.cp-glass-light').style.getPropertyValue('--cp-hot'));
  await box.evaluate(el=>{
    const copy=el.cloneNode(true);
    copy.hidden=true;
    el.parentElement.append(copy);
  });
  await page.evaluate(cfg=>window.__codexPrismApplyHostState(cfg,false),normalizeConfig({liquidGlass:false,mascot:{enabled:false}}));
  assert.equal(await page.locator('#codex-prism-lens-defs,.cp-glass-light,[data-cp-glass]').count(),0);
});

test('task reactions follow the current turn, not history or manual stop',async t=>{
  const page=await fixture(t,{intensity:0,mascot:{enabled:true,group:'solo',species:'dragon'}});
  const phase=value=>page.waitForSelector('#codex-prism-mascot-host[data-task="'+value+'"]',{state:'attached',timeout:2600});
  const begin=()=>page.evaluate(()=>{
    const turn=document.createElement('div');
    turn.setAttribute('data-turn-transcript','');
    turn.innerHTML='<div data-live-response-surface></div>';
    document.querySelector('main').append(turn);
    const stop=document.createElement('button');
    stop.setAttribute('aria-label','停止');
    document.querySelector('[data-composer-surface-variant]').append(stop);
  });
  const finish=value=>page.evaluate(status=>{
    const last=[...document.querySelectorAll('[data-turn-transcript]')].at(-1);
    const stop=document.querySelector('button[aria-label="停止"]');
    if (status==='cancel') stop.click();
    if (status==='error') last.setAttribute('data-turn-error','true');
    if (status==='done' || status==='cancel') last.firstChild.setAttribute('data-final-response','true');
    stop.remove();
  },value);
  await page.evaluate(()=>{
    const prev=document.createElement('div');
    prev.dataset.turnTranscript='';
    prev.setAttribute('data-turn-error','true');
    document.querySelector('main').append(prev);
  });
  await phase('idle');
  for(const [event,expect] of [['done','done'],['error','error'],['cancel','stopped']]){
    await begin();await phase('working');await finish(event);await phase(expect);
  }
  await begin();await phase('working');
  await finish('unknown');
  await phase('idle');
  await page.evaluate(cfg=>window.__codexPrismApplyHostState(cfg,false),normalizeConfig({mascot:{taskReactions:false}}));
  await begin();
  await page.waitForTimeout(250);
  await phase('idle');
  await page.evaluate(()=>window.__codexPrismDispose());
  assert.equal(await page.locator('[id^=codex-prism-],.cp-glass-light').count(),0);
});

test('a 14px caret never creates overflow or a tapered second line in the real frame',async t=>{
  const page=await editor(t);
  await page.locator('[data-composer-input-layout]').evaluate(n=>n.style.maxHeight='40px');
  const read=async()=>{
    await caret(page);
    return page.evaluate(()=>{
      const el=document.querySelector('[data-codex-prism-caret-visible]');
      const frame=document.querySelector('[data-composer-input-layout]');
      const a=el.getBoundingClientRect(),b=frame.getBoundingClientRect();
      return {height:a.height,overflow:frame.scrollHeight-frame.clientHeight,scroll:frame.scrollTop,
        top:a.top-b.top,base:a.bottom-b.top,mask:getComputedStyle(frame).maskImage};
    });
  };
  const empty=await read();
  assert.ok(empty.height<=14.5 && empty.overflow===0,JSON.stringify(empty));
  await page.keyboard.insertText('第一行');
  await page.keyboard.press('Shift+Enter');
  await page.keyboard.insertText('第二行');
  const two=await read();
  assert.ok(two.overflow===0 && two.top>=20 && two.base<=40 && two.mask==='none',JSON.stringify(two));
  await page.locator('.ProseMirror').blur();
  assert.equal(await page.locator('[data-composer-input-layout]').evaluate(el=>getComputedStyle(el).maskImage),'none');
  await page.locator('.ProseMirror').focus();
  // Simulate IMEs updating a document before the platform scrolls the editor.
  await page.evaluate(()=>{
    const ed=document.querySelector('.ProseMirror');
    ed.innerHTML='<p>一</p><p>二</p><p>三</p><p>四</p>';
    getSelection().collapse(ed.lastChild.firstChild,1);
    ed.parentElement.scrollTop=0;
    ed.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:'insertCompositionText'}));
  });
  const end=await read();
  assert.ok(end.scroll>=39 && end.top>=19 && end.base<=40,JSON.stringify(end));
});

test('soft wrapping Chinese text keeps the whole second line visible alongside attachments',async t=>{
  const page=await editor(t);
  await page.locator('[data-composer-input-layout]').evaluate(el=>{
    el.style.maxHeight='40px';
    el.insertAdjacentHTML('beforebegin','<div data-composer-attachments style="height:132px"></div>');
  });
  await page.keyboard.insertText('这是一段用来验证自动换行的中文。'.repeat(4));
  await caret(page);
  const result=await page.evaluate(()=>{
    const frame=document.querySelector('[data-composer-input-layout]'),r=frame.getBoundingClientRect();
    const glyph=getSelection().getRangeAt(0).getBoundingClientRect();
    const mark=document.querySelector('[data-codex-prism-caret-visible]').getBoundingClientRect();
    return {overflow:frame.scrollHeight-frame.clientHeight,offset:mark.top-r.top,
      bottom:Math.max(glyph.bottom,mark.bottom)-r.bottom,height:mark.height};
  });
  assert.ok(result.overflow===0 && result.offset>=19 && result.bottom<=.5 && result.height<=14.5,JSON.stringify(result));
});

async function controls(t) {
  const page=await fixture(t,{intensity:0,darkPalette:'warm'});
  await page.evaluate(()=>{
    const box=document.querySelector('[data-composer-surface-variant]');
    box.insertAdjacentHTML('beforeend',`<div data-composer-trailing-controls>
      <span><span class="icon-xs" aria-label="上下文用量：79%" aria-describedby="context">
        <svg width="16" height="16"><circle cx="8" cy="8" r="6" stroke-dasharray="10 2"/></svg></span>
        <button data-selected-reasoning-effort>Model</button></span>
      <button class="size-token-button-composer rounded-full" aria-label="提交消息">↑</button>
      <button class="size-token-button-composer rounded-full" aria-label="停止">■</button>
      <button data-dictation-button>Voice</button>
    </div>`);
    document.body.insertAdjacentHTML('beforeend',`<div role="tooltip" id="context" data-side="top"><div><span>上下文窗口</span><span>79% 已用</span>已用 203k，共 258k</div></div>
      <div role="tooltip" id="other">Other</div>
      <div role="menu" id="models" data-state="open"><div data-model-picker-view="simple">
        <div data-model-picker-power-slider><span class="Track-example"><span class="Range-example"></span></span></div>
        <div data-active="true"><div data-model-picker-list><div role="menuitemradio" aria-checked="true">Model</div></div></div>
      </div></div><div role="menu" id="files">Files</div>`);
  });
  await page.waitForSelector('[data-cp-context-panel]',{timeout:1800});
  return page;
}
test('primary action, usage tooltip and model picker share the accent without recoloring other controls',async t=>{
  const page=await controls(t);
  const snap=()=>page.evaluate(()=>{
    const css=(selector,pseudo)=>getComputedStyle(document.querySelector(selector),pseudo);
    return {send:css('[aria-label="提交消息"]').backgroundImage,stop:css('[aria-label="停止"]').backgroundImage,
      voice:css('[data-dictation-button]').backgroundImage,slider:css('.Range-example').backgroundImage,
      panel:css('#models').animationName,other:css('#files').animationName,tip:css('#context').animationName,
      plain:css('#other').animationName,progress:css('#context').getPropertyValue('--cp-usage').trim()};
  });
  const one=await snap();
  assert.match(one.send,/linear-gradient/);
  assert.equal(one.send,one.slider);
  assert.deepEqual([one.stop,one.voice,one.other,one.plain],['none','none','none','none']);
  assert.equal(one.tip,'cp-panel-in');
  assert.equal(one.panel,one.tip);
  assert.equal(one.progress,'79%');
  assert.equal(await page.locator('#context > div').evaluate(el=>getComputedStyle(el,'::before').backgroundSize),'79% 100%, auto');
  const fills=new Set([one.send]);
  for (const accent of ['cobalt','iris','amber','mono']) {
    await page.evaluate(cfg=>window.__codexPrismApplyHostState(cfg,false),normalizeConfig({intensity:0,accent,mascot:{enabled:false}}));
    const state=await snap();
    assert.equal(state.send,state.slider);
    fills.add(state.send);
  }
  for(const palette of [{themeMode:'dark',darkPalette:'obsidian'},{themeMode:'light'},{themeMode:'light',lightPreset:'alabaster'}]) {
    await page.evaluate(cfg=>window.__codexPrismApplyHostState(cfg,false),normalizeConfig({...palette,intensity:0,mascot:{enabled:false}}));
    const state=await snap();
    assert.equal(state.send,state.slider);
    fills.add(state.send);
  }
  assert.equal(fills.size,8);
  await page.locator('.icon-xs').evaluate(el=>el.setAttribute('aria-label','Context usage: 93%'));
  await page.waitForSelector('[data-cp-context-panel="high"]',{timeout:1200});
  assert.equal((await snap()).progress,'93%');
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.waitForFunction(()=>document.documentElement.dataset.codexPrismMotion==='off');
  assert.equal((await snap()).panel,'none');
  await page.evaluate(()=>window.__codexPrismDispose());
  assert.equal(await page.locator('[data-cp-context],[data-cp-context-panel]').count(),0);
});

test('six image cards fit, later attachments auto-reveal, and native delete buttons remain hit-testable',async t=>{
  const page=await fixture(t,{intensity:0});
  await page.addStyleTag({content:`
    [data-composer-attachments-scroll-container]{display:flex;gap:8px;overflow-x:auto;padding-inline:12px;mask-image:linear-gradient(90deg,black 90%,transparent)}
    .tile{position:relative;flex:none;width:122px;height:122px;background:tan}
    .tile button{position:absolute;right:-6px;top:0;opacity:0;pointer-events:none;}
    .tile:hover button{opacity:1;pointer-events:auto}
  `});
  await page.evaluate(()=>{
    const b=document.querySelector('[data-composer-surface-variant]');
    b.insertAdjacentHTML('afterbegin','<div data-composer-attachments><div data-composer-attachments-scroll-container></div></div>');
    window.addTiles=count=>{
      for(let i=0;i<count;i++){
        const tile=document.createElement('div');
        tile.className='tile group/composer-attachment';
        tile.innerHTML='<div class="composer-attachment-surface"></div><button aria-label="删除图片">×</button>';
        tile.querySelector('button').onclick=()=>tile.remove();
        document.querySelector('[data-composer-attachments-scroll-container]').append(tile);
      }
    };
    window.addTiles(6);
  });
  await page.waitForSelector('[data-cp-rail]',{timeout:1800});
  const verify=async()=>{
    const tile=page.locator('.tile').last();
    const inside=await tile.evaluate(el=>{
      const rail=el.parentElement.getBoundingClientRect(),a=el.getBoundingClientRect(),b=el.querySelector('button').getBoundingClientRect();
      return a.left>=rail.left && a.right<=rail.right && b.right<=a.right && b.top>=a.top;
    });
    assert.equal(inside,true);
    await tile.hover();
    await tile.locator('button').click({timeout:1600});
  };
  assert.equal(await page.locator('[data-cp-rail]').evaluate(el=>el.scrollWidth-el.clientWidth),0);
  await verify();
  assert.equal(await page.locator('.tile').count(),5);
  await page.setViewportSize({width:660,height:720});
  await page.waitForTimeout(120);
  await page.evaluate(()=>window.addTiles(3));
  await page.waitForFunction(()=>{
    const rail=document.querySelector('[data-cp-rail]');
    return rail.lastElementChild.hasAttribute('data-cp-tile') && rail.scrollLeft>0;
  },null,{timeout:1600});
  await verify();
  assert.equal(await page.locator('.tile').count(),7);
  // Removing a tail card must not be mistaken for appending a new one.
  // The preceding scroll offset can be nonzero before our observer runs.
  await page.locator('[data-cp-rail]').evaluate(el=>{
    el.scrollLeft=0;
    el.lastElementChild.remove();
  });
  await page.evaluate(()=>new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(()=>ok()))));
  assert.equal(await page.locator('[data-cp-rail]').evaluate(el=>el.scrollLeft),0);
  await page.evaluate(()=>window.__codexPrismDispose());
  assert.equal(await page.locator('[data-cp-tile],[data-cp-remove],[data-cp-rail],[data-cp-thumb]').count(),0);
});

test('a separately wrapped remove button stays inside its own preview',async t=>{
  const page=await fixture(t,{intensity:0});
  await page.evaluate(()=>{
    const box=document.querySelector('[data-composer-surface-variant]');
    const slot=`<div class="slot" style="flex:none;width:122px;height:122px">
      <button class="composer-attachment-surface" style="display:block;width:122px;height:122px"></button>
      <span style="position:absolute;width:22px;height:22px;right:-6px;top:-5px"><button aria-label="Remove image">×</button></span>
    </div>`;
    box.insertAdjacentHTML('afterbegin','<div data-composer-attachments><div data-composer-attachments-scroll-container style="display:flex;overflow-x:auto;gap:8px;padding-inline:12px">'+slot.repeat(6)+'</div></div>');
    for(const tile of box.querySelectorAll('.slot')) tile.querySelector('[aria-label]').onclick=()=>tile.remove();
  });
  await page.waitForSelector('[data-cp-remove-wrap]',{state:'attached',timeout:1600});
  const last=page.locator('.slot').last();
  assert.equal(await last.evaluate(el=>{
    const b=el.querySelector('[aria-label]').getBoundingClientRect(), a=el.firstElementChild.getBoundingClientRect();
    const edge=el.parentElement.getBoundingClientRect();
    return b.right<=a.right && a.right<=edge.right && b.top>=a.top && b.left>=a.left;
  }),true);
  await last.locator('[aria-label]').click({timeout:1500});
  assert.equal(await page.locator('.slot').count(),5);
});

test('localized context usage clears the heading and the picker animates as a single list',async t=>{
  const page=await controls(t);
  await page.evaluate(()=>{
    document.querySelector('#context>div').innerHTML='<span>背景信息窗口:</span><span>36% 已用（剩余 64%）</span>已用 93k 标记，共 258k';
    document.querySelector('.icon-xs').setAttribute('aria-label','上下文用量：36%');
    const list=document.querySelector('[data-model-picker-list]');
    list.innerHTML+='<div role="menuitemradio" aria-checked="false">Option</div>'.repeat(30);
  });
  await page.waitForTimeout(300);
  // Collapse the desktop sidebar at phone widths just as the host does.
  // Otherwise the fixture leaves a zero-width composer and detaches its tooltip.
  await page.addStyleTag({content:'@media(max-width:500px){aside{display:none}}'});
  for(const width of [1366,240]){
    await page.setViewportSize({width,height:720});
    await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))));
    assert.ok(await page.locator('[data-composer-surface-variant]').evaluate(el=>el.offsetWidth>90));
    const metrics=await page.evaluate(()=>{
      const el=document.querySelector('#context'),a=el.querySelector('span'),b=a.nextElementSibling;
      const rect=span=>{ const r=document.createRange();r.selectNodeContents(span);return r.getBoundingClientRect(); };
      const ar=rect(a),br=rect(b);
      return {gap:Math.round(br.left-ar.right),below:br.top>=ar.bottom,overflow:el.scrollWidth-el.clientWidth,
        layer:getComputedStyle(document.querySelector('#models')).backdropFilter,
        items:[...document.querySelectorAll('[role=menuitemradio]')].filter(e=>getComputedStyle(e).animationName!=='none').length};
    });
    assert.ok((metrics.gap>=10 || metrics.below) && !metrics.overflow,JSON.stringify(metrics));
    assert.equal(metrics.items,0);
    assert.equal(metrics.layer,'none');
  }
});

test('typing, swapping send and opening the model picker do not restart the horizon or rescan the shell',async t=>{
  const page=await fixture(t,{ambientGlow:true,motionLevel:'ultra',ripple:'off'});
  await page.evaluate(()=>{
    const box=document.querySelector('[data-composer-surface-variant]');
    box.insertAdjacentHTML('beforeend','<div data-composer-trailing-controls><button data-selected-reasoning-effort>Max</button><button aria-label="Voice">○</button></div>');
    document.querySelector('.ProseMirror').focus();
  });
  await page.waitForTimeout(900);
  await page.evaluate(()=>{
    window.counts={scans:0,draws:0,encodes:0};
    const root=document.getElementById('root'),query=root.querySelectorAll;
    root.querySelectorAll=function(s){if(s==='[data-composer-surface-variant]') counts.scans++;return query.call(this,s)};
    for(const [proto,key] of [[WebGL2RenderingContext.prototype,'drawArrays'],[CanvasRenderingContext2D.prototype,'clearRect']]){
      const prev=proto[key];proto[key]=function(...args){if(this.canvas.matches?.('.cp-horizon')) counts.draws++;return prev.apply(this,args)};
    }
    const png=HTMLCanvasElement.prototype.toDataURL;
    HTMLCanvasElement.prototype.toDataURL=function(...args){counts.encodes++;return png.apply(this,args)};
  });
  await page.keyboard.insertText('你');
  await page.evaluate(()=>{
    const node=document.querySelector('[data-composer-trailing-controls]');
    node.lastElementChild.outerHTML='<button aria-label="发送">↑</button>';
    node.firstElementChild.focus();
    node.firstElementChild.setAttribute('aria-expanded','true');
  });
  await page.waitForTimeout(220);
  assert.deepEqual(await page.evaluate(()=>window.counts),{scans:0,draws:0,encodes:0});
});

test('lightweight optics and Codex transitions can be toggled independently without losing settings',async t=>{
  const page=await fixture(t,{performanceMode:true,ripple:'all',mascot:{enabled:true,group:'solo'}});
  const state=()=>page.evaluate(()=>{
    const box=document.querySelector('[data-composer-surface-variant]');
    return {glass:!!document.querySelector('#codex-prism-lens-defs'),canvases:document.querySelectorAll('.cp-atmosphere canvas,.cp-prism-rim-cv').length,
      light:document.documentElement.dataset.codexPrismPerfMode,pet:!!document.querySelector('#codex-prism-mascot-host'),
      blur:getComputedStyle(box).backdropFilter,fade:getComputedStyle(document.querySelector('.sidebar-item')).transitionDuration};
  });
  await page.evaluate(()=>document.querySelector('aside').innerHTML='<button class="sidebar-item" style="transition:background 350ms">Item</button>');
  assert.deepEqual(await state(),{glass:false,canvases:0,light:'performance',pet:true,blur:'none',fade:'0.35s'});
  await page.locator('.ProseMirror').focus();
  await page.waitForSelector('[data-codex-prism-caret-visible]',{timeout:1800});
  await page.evaluate(cfg=>window.__codexPrismApplyHostState(cfg,false),normalizeConfig({reduceCodexMotion:true}));
  await page.waitForSelector('#codex-prism-lens-defs',{state:'attached',timeout:1800});
  const regular=await state();
  assert.ok(regular.glass && regular.canvases>0 && regular.fade==='0s',JSON.stringify(regular));
  await page.evaluate(cfg=>window.__codexPrismApplyHostState(cfg,false),normalizeConfig({enabled:false,performanceMode:true,reduceCodexMotion:true}));
  assert.equal((await state()).fade,'0.35s');
  assert.equal((await state()).light,undefined);
});

async function scrollFixture(t, settings={}) {
  const page=await fixture(t,{ambientGlow:true,liquidGlass:true,...settings});
  await page.evaluate(()=>{
    const scroller=document.querySelector('[data-app-action-timeline-scroll]');
    scroller.style.cssText='height:100%;overflow:auto;scrollbar-width:none';
    scroller.insertAdjacentHTML('afterbegin','<div style="height:4400px"></div>');
  });
  await page.waitForSelector('[data-cp-glass="lens"]',{timeout:2500});
  return page;
}

test('scrolling the transcript pauses refraction without changing the footer, glass tint or blur',async t=>{
  const page=await scrollFixture(t);
  const state=()=>page.evaluate(()=>{
    const box=getComputedStyle(document.querySelector('[data-composer-surface-variant]'));
    const footer=getComputedStyle(document.querySelector('.host-footer'),'::before');
    return {lens:box.backdropFilter,tint:box.backgroundColor,paint:box.backgroundImage,
      footer:footer.backdropFilter,overlay:footer.backgroundImage,base:footer.backgroundColor};
  });
  const before=await state();
  assert.match(before.lens,/codex-prism-lens/);
  assert.match(before.footer,/blur/);
  const scroller=page.locator('[data-app-action-timeline-scroll]');
  await scroller.evaluate(el=>el.scrollTop=480);
  await page.waitForSelector('[data-cp-scrolling]',{state:'attached',timeout:1700});
  assert.deepEqual(await state(),{...before,lens:before.lens.split(' url(')[0]});
  await page.waitForSelector('[data-cp-scrolling]',{state:'detached',timeout:1700});
  assert.deepEqual(await state(),before);
  assert.equal(await scroller.evaluate(el=>el.scrollTop),480);
});

test('warm glow and particles stay equally bright during a scroll without a shell rescan',async t=>{
  const page=await scrollFixture(t,{darkPalette:'warm',accent:'amber',intensity:81,glassStrength:58,reduceCodexMotion:true});
  const clip={x:268,y:1032-278,width:1920-268,height:278};
  async function brightness() {
    const png=await page.screenshot({clip});
    return page.evaluate(async encoded=>{
      const img=new Image();
      img.src='data:image/png;base64,'+encoded;
      await img.decode();
      const canvas=document.createElement('canvas');
      canvas.width=img.width;canvas.height=img.height;
      const ctx=canvas.getContext('2d');
      ctx.drawImage(img,0,0);
      // Left and right glow, inside the glass, and the particle field above it.
      return [[150,190],[img.width-300,190],[img.width/2-240,202],[150,74]].map(([x,y])=>{
        const px=ctx.getImageData(x,y,128,40).data;
        let sum=0;
        for(let i=0;i<px.length;i+=4) sum+=.213*px[i]+.715*px[i+1]+.072*px[i+2];
        return sum/(px.length/4);
      });
    },png.toString('base64'));
  }
  await page.waitForTimeout(650);
  const before=await brightness();
  assert.ok(before[0]>25 && before[1]>25,'expected a visible glow');
  await page.evaluate(()=>{
    const root=document.getElementById('root'),query=root.querySelectorAll;
    window.scans=0;
    root.querySelectorAll=function(s){if(s==='[data-composer-surface-variant]') window.scans++;return query.call(this,s)};
    const scroller=document.querySelector('[data-app-action-timeline-scroll]');
    function move(){scroller.scrollTop+=5;window.scrollFrame=requestAnimationFrame(move)}
    move();
  });
  await page.waitForSelector('[data-cp-scrolling]',{state:'attached',timeout:1700});
  const during=await brightness();
  await page.evaluate(()=>cancelAnimationFrame(window.scrollFrame));
  await page.waitForSelector('[data-cp-scrolling]',{state:'detached',timeout:1700});
  const after=await brightness();
  for(const sample of [during,after]) {
    assert.ok(sample.every((v,i)=>Math.abs(v-before[i])<3),JSON.stringify({before,during,after}));
  }
  assert.equal(await page.evaluate(()=>window.scans),0);
});

test('intermediate composer heights do not encode new lens maps and returning to a cached size reuses it',async t=>{
  const page=await fixture(t,{intensity:0});
  await page.evaluate(()=>{
    const src=HTMLCanvasElement.prototype.toDataURL;window.encodes=0;
    HTMLCanvasElement.prototype.toDataURL=function(...args){window.encodes++;return src.apply(this,args)};
  });
  const size=h=>page.locator('[data-composer-surface-variant]').evaluate((el,h)=>el.style.minHeight=h+'px',h);
  for(const h of [113,127,154,170]){await size(h);await page.waitForTimeout(40)}
  await page.waitForTimeout(350);
  assert.equal(await page.evaluate(()=>window.encodes),1);
  await size(98);
  await page.waitForTimeout(300);
  assert.equal(await page.evaluate(()=>window.encodes),1);
});

test('native picker changes height once without stacking transitions and particle loops',async t=>{
  const page=await controls(t);
  const result=await page.evaluate(()=>{
    const menu=document.querySelector('#models [data-model-picker-view]'), layer=menu.querySelector('[data-active]');
    menu.dataset.transitionsReady='true';
    menu.style.transition='height .32s ease';
    layer.style.transition='opacity .18s ease,translate .32s ease';
    const slider=menu.querySelector('[data-model-picker-power-slider]');
    slider.innerHTML+='<div class="FastTrackParticles-test"><i class="FastTrackParticlePath-test" style="animation:cp-blink 2s infinite"></i></div>';
    const find=node=>getComputedStyle(node);
    return [find(menu).transitionDuration,find(layer).transitionDuration,find(slider.querySelector('i')).animationName,
      find(layer.firstElementChild).animationName];
  });
  assert.deepEqual(result,['0s','0s','none','cp-choice-in']);
  // Chromium expands a nested :has() parent into each selector below it.
  // Verify the real stylesheet's structure instead of asserting a machine-
  // specific frame time. A portal condition must stay on the surface alone.
  const nested=await page.evaluate(()=>[...document.getElementById('codex-prism-styles').sheet.cssRules]
    .filter(r=>r.selectorText?.includes('[role="menu"]:has(') && r.cssRules.length)
    .map(r=>r.cssRules.length));
  assert.deepEqual(nested,[]);
});

test('an empty composer aligns the caret with the first line on either side of a suggestion',async t=>{
  const page=await editor(t);
  await page.addStyleTag({content:`
    .ProseMirror{font:14px/20px -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}
    .ProseMirror p.placeholder{position:relative;display:flow-root}
    .placeholder::before{content:attr(data-placeholder);position:absolute;inset:0;white-space:nowrap}
    .placeholder:has([data-cumberbatch])::before{content:none}
    .ProseMirror [data-cumberbatch]{float:inline-start;width:100%;margin-inline-end:-100%}
    .cumberbatch-content>p:last-child{display:inline}
  `});
  const ed=page.locator('.ProseMirror');
  const snap=async()=>{
    await caret(page);
    return ed.evaluate(el=>{
      const row=el.firstElementChild, area=row.getBoundingClientRect();
      const mark=el.parentElement.querySelector('[data-codex-prism-caret-visible]')?.getBoundingClientRect();
      const hint=row.querySelector('[data-cumberbatch]');
      const css=hint?getComputedStyle(hint):getComputedStyle(row,'::before');
      return {x:mark?.left-area.left,y:mark?.top-area.top,h:mark?.height,gap:parseFloat(css.paddingInlineStart),
        height:el.parentElement.scrollHeight,offset:getSelection().anchorOffset};
    });
  };
  const hint=async(offset,tall=false)=>{
    await ed.evaluate((el,{offset,tall})=>{
      el.innerHTML='<p class="placeholder" data-empty-paragraph="true" data-placeholder="输入消息"><br></p>';
      const row=el.firstElementChild;
      if(offset!==null){
        const ghost=document.createElement('span');
        ghost.setAttribute('contenteditable','false');
        ghost.setAttribute('data-cumberbatch','');
        ghost.innerHTML='<span class="cumberbatch-content"><p>试试另一种配色</p></span>';
        if(tall)ghost.style.height='40px';
        row.prepend(ghost);
      }
      getSelection().collapse(row,offset??0);
      el.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:'deleteContentBackward'}));
    },{offset,tall});
    return snap();
  };
  for(const [offset,tall] of [[0,false],[1,false],[0,true],[null,false]]){
    const pos=await hint(offset,tall);
    assert.ok(pos.x===0 && pos.y===3 && pos.h===14 && pos.height===40,JSON.stringify(pos));
    assert.equal(pos.offset,offset??0);
    assert.ok(pos.gap>=2 && pos.gap<=4,JSON.stringify(pos));
  }
  // During IME composition the placeholder attributes may survive a commit.
  await ed.evaluate(el=>{
    const row=el.firstElementChild;
    row.textContent='中文';
    getSelection().collapse(row.firstChild,2);
    el.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:'insertCompositionText'}));
  });
  await page.waitForTimeout(190);
  const typed=await snap();
  assert.ok(typed.x>20 && Math.abs(typed.y-3)<=1,JSON.stringify(typed));
  const cleared=await hint(0);
  assert.equal(cleared.x,0);
  assert.equal(cleared.y,3);
  await hint(null);
  const ime=await page.context().newCDPSession(page);
  await ime.send('Input.imeSetComposition',{text:'ni',selectionStart:2,selectionEnd:2});
  await page.waitForTimeout(185);
  const active=await snap();
  assert.ok(active.x>0 && active.h===14,JSON.stringify(active));
  await ime.send('Input.imeSetComposition',{text:'',selectionStart:0,selectionEnd:0});
  const cancelled=await snap();
  assert.equal(await ed.textContent(),'');
  assert.ok(cancelled.x===0 && cancelled.y===3 && cancelled.h===14,JSON.stringify(cancelled));
});

const workSettings={language:'zh-CN',darkPalette:'warm',accent:'amber',reduceCodexMotion:true,motionLevel:'ultra',
  mascot:{enabled:true,group:'solo',species:'dragon',taskReactions:false}};
const hostPatch=(page,extra)=>page.evaluate(cfg=>window.__codexPrismApplyHostState(cfg,false),normalizeConfig({...workSettings,...extra}));
async function taskStart(page) {
  await page.evaluate(()=>{
    const t=document.createElement('article');t.dataset.turnTranscript='';
    t.innerHTML='<div data-live-response-surface><span data-activity-text-slot>正在编辑</span></div>';
    document.querySelector('main').append(t);
    const button=document.createElement('button');
    button.setAttribute('aria-label','停止');document.querySelector('[data-composer-surface-variant]').append(button);
  });
}
test('the island, a single perimeter sweep and workbench use live evidence and separate switches',async t=>{
  const page=await fixture(t,workSettings);
  await taskStart(page);
  const island=page.locator('#codex-prism-task-island'),pet=page.locator('#codex-prism-mascot-host');
  await page.waitForSelector('.cp-task-flow',{state:'attached',timeout:2200});
  await page.waitForSelector('[data-workbench="editing"]',{state:'attached',timeout:2200});
  assert.equal(await island.getAttribute('data-phase'),'editing');
  assert.equal(await island.evaluate(n=>getComputedStyle(n).pointerEvents),'none');
  assert.doesNotMatch(await island.innerText(),/文件|通过/);
  assert.equal(await pet.getAttribute('data-task'),'idle');
  await hostPatch(page,{taskFlow:false});
  assert.equal(await page.locator('.cp-task-flow').count(),0);
  await page.evaluate(()=>{
    const t=document.querySelector('article');
    t.dataset.testStatus='running';t.dataset.changedFileCount='3';
  });
  await page.waitForSelector('[data-workbench="testing"]',{timeout:1800});
  assert.match(await island.innerText(),/3 个文件/);
  await hostPatch(page,{taskIsland:false});
  assert.equal(await island.count(),0);
  assert.equal(await pet.getAttribute('data-workbench'),'testing');
  await hostPatch(page,{petWorkbench:false});
  assert.equal(await pet.getAttribute('data-workbench'),null);
  assert.equal(await island.getAttribute('data-phase'),'testing');
  await hostPatch(page,{});
  await page.locator('article').evaluate(n=>n.dataset.approvalPending='true');
  await page.waitForSelector('[data-workbench="approval"]',{timeout:1800});
  await page.evaluate(()=>{
    const t=document.querySelector('article');
    t.dataset.approvalPending='false';t.dataset.testStatus='passed';t.dataset.turnStatus='completed';
    document.querySelector('button[aria-label="停止"]').remove();
  });
  await page.waitForSelector('.cp-task-flow[data-finish=true]',{state:'attached',timeout:1800});
  assert.equal(await island.getAttribute('data-phase'),'done');
  assert.match(await island.innerText(),/测试通过/);
  await page.waitForSelector('#codex-prism-task-island',{state:'detached',timeout:3600});
  assert.equal(await page.locator('.cp-task-flow').count(),0);
});
test('manual stop and reduced motion never trigger a success sweep',async t=>{
  const page=await fixture(t,workSettings);
  await page.emulateMedia({reducedMotion:'reduce'});
  await taskStart(page);
  await page.waitForSelector('#codex-prism-task-island[data-still]',{timeout:1800});
  assert.equal(await page.locator('.cp-task-flow,[data-workbench]').count(),0);
  await page.evaluate(()=>{
    const stop=document.querySelector('button[aria-label="停止"]');
    stop.click();stop.remove();
    document.querySelector('article').dataset.turnStatus='completed';
  });
  await page.waitForSelector('#codex-prism-task-island[data-phase="stopped"]',{timeout:1800});
  assert.equal(await page.locator('.cp-task-flow').count(),0);
});

test('the dock persists each motion switch and previews stay local',async t=>{
  const page=await fixture(t,workSettings);
  await page.evaluate(()=>{
    window.requests=[];window.__codexPrismHostCall=s=>window.requests.push(JSON.parse(s));
    window.sends=0;document.querySelector('main').addEventListener('click',()=>window.sends++);
  });
  await page.keyboard.press('Alt+Shift+p');
  await page.locator('[data-tab=motion]').click({timeout:2400});
  const controls=page.locator('[data-setting]');
  assert.deepEqual((await controls.evaluateAll(list=>list.map(b=>b.dataset.setting))).sort(),
    ['adaptiveFps','highRefresh','longChat','deepSleep','taskFlow','taskIsland','petWorkbench','blurSaver','inputPriority','onDemand','smartVideo','freezeOnScroll'].sort());
  for(const key of await controls.evaluateAll(list=>list.map(b=>b.dataset.setting))){
    const control=page.locator('[data-setting="'+key+'"]');
    await control.click({timeout:2000});
    assert.equal(await control.getAttribute('aria-checked'),'false');
    assert.deepEqual(await page.evaluate(()=>window.requests.at(-1)),{type:'patchConfig',patch:{[key]:false}});
    await control.click({timeout:2000});
    assert.equal(await control.getAttribute('aria-checked'),'true');
  }
  await page.locator('[data-activity=testing]').click();
  await page.waitForSelector('#codex-prism-task-island[data-phase=testing]',{timeout:1800});
  assert.match(await page.locator('#codex-prism-task-island').innerText(),/预览/);
  assert.equal(await page.evaluate(()=>window.sends),0);
  await page.evaluate(()=>window.__codexPrismDispose());
  assert.equal(await page.locator('.cp-task-flow,#codex-prism-task-island,#codex-prism-mascot-host').count(),0);
});

test('hidden windows release renderers, restore once and respect the opt-out',async t=>{
  const page=await fixture(t,workSettings);
  const hidden=flag=>page.evaluate(value=>{
    Object.defineProperty(document,'hidden',{configurable:true,value});
    document.dispatchEvent(new Event('visibilitychange'));
  },flag);
  const list=['.cp-horizon','.cp-glass-light','#codex-prism-lens-defs','#codex-prism-mascot-host'];
  const count=()=>page.evaluate(keys=>keys.map(k=>document.querySelectorAll(k).length),list);
  await taskStart(page);await page.waitForSelector('#codex-prism-task-island',{timeout:2000});
  for(let i=0;i<2;i++){
    await hidden(true);assert.deepEqual(await count(),[0,0,0,0]);
    assert.equal(await page.locator('.cp-prism-rim-cv,.cp-task-flow,#codex-prism-task-island').count(),0);
    await hidden(false);assert.deepEqual(await count(),[1,1,1,1]);
    assert.equal(await page.locator('#codex-prism-task-island').count(),1);
    assert.equal(await page.locator('.cp-task-flow').count(),0);
  }
  await hostPatch(page,{deepSleep:false});
  await hidden(true);assert.deepEqual(await count(),[1,1,1,1]);
  await hidden(false);
  await page.evaluate(()=>window.__codexPrismDispose());
  await hidden(true);await hidden(false);
  assert.deepEqual(await count(),[0,0,0,0]);
});

test('long conversations bound bubble queries and keep native scroll height and selection',async t=>{
  const page=await fixture(t,workSettings);
  const rail=page.locator('[data-app-action-timeline-scroll]');
  const height=await rail.evaluate(el=>{
    el.style.cssText='height:100%;overflow:auto';
    const rows=Array.from({length:160},(_,i)=>'<section data-turn-transcript style="height:220px"><div data-user-message-bubble>Turn '+i+'</div></section>');
    el.insertAdjacentHTML('afterbegin',rows.join(''));
    return el.scrollHeight;
  });
  await page.waitForSelector('[data-cp-distant]',{state:'attached',timeout:2200});
  const visible=()=>page.locator('[data-turn-transcript]:not([data-cp-distant])').count();
  const n=await visible();
  assert.ok(n<16 && n>=4,String(n));
  await page.evaluate(()=>{
    const query=document.querySelectorAll;
    window.fullBubbles=0;
    document.querySelectorAll=function(selector){if(selector==='[data-user-message-bubble]')window.fullBubbles++;return query.call(this,selector)};
  });
  await rail.evaluate(el=>el.scrollTop=220*83);
  await page.waitForFunction(()=>document.querySelectorAll('section')[0].hasAttribute('data-cp-distant') && !document.querySelectorAll('section')[83].hasAttribute('data-cp-distant'));
  await page.mouse.move(600,160);
  await page.waitForTimeout(310);
  assert.ok(await visible()<16);
  assert.equal(await page.evaluate(()=>window.fullBubbles),0);
  assert.equal(await rail.evaluate(el=>el.scrollHeight),height);
  assert.equal(await rail.evaluate(el=>el.scrollTop),220*83);
  const selected=await rail.evaluate(el=>{
    const selection=getSelection();selection.selectAllChildren(el.querySelector('section'));return selection.toString();
  });
  assert.equal(selected,'Turn 0');
  await hostPatch(page,{longChat:false});
  assert.equal(await visible(),160);
  assert.equal(await rail.evaluate(el=>el.scrollHeight),height);
});


test('a new thread can replace the home editor during send and report activity without a stop button while awaiting approval',async t=>{
  const page=await fixture(t,workSettings);
  await page.locator('.ProseMirror').focus();
  await page.keyboard.press('Enter');
  await page.evaluate(()=>{
    const box=document.querySelector('[data-composer-surface-variant]');
    box.replaceWith(box.cloneNode(true));
  });
  await taskStart(page);
  await page.waitForSelector('.cp-task-flow',{state:'attached',timeout:1800});
  const turn=page.locator('article');
  await turn.evaluate(n=>{
    n.insertAdjacentHTML('beforeend','<div data-turn-summary-slot aria-label="已修改 4 个文件"></div>');
    n.querySelector('[data-activity-text-slot]').firstChild.data='正在测试';
  });
  await page.waitForSelector('[data-workbench=testing]',{timeout:1700});
  assert.match(await page.locator('#codex-prism-task-island').innerText(),/4 个文件/);
  await turn.evaluate(n=>n.querySelector('[data-activity-text-slot]').firstChild.data='Running command');
  await page.waitForSelector('[data-workbench=running]',{timeout:1700});
  await turn.evaluate(n=>{
    n.dataset.approvalPending='true';
    document.querySelector('button[aria-label="停止"]').remove();
  });
  await page.waitForSelector('[data-workbench=approval]',{timeout:1700});
  await page.waitForTimeout(1260);
  assert.equal(await page.locator('#codex-prism-task-island').getAttribute('data-phase'),'approval');
  await turn.evaluate(n=>{n.dataset.approvalPending='false';n.dataset.turnStatus='failed';});
  await page.waitForSelector('#codex-prism-task-island[data-phase=error]',{timeout:1800});
  assert.equal(await page.locator('.cp-task-flow').count(),0);
});

async function homeAndDot(t) {
  const page=await fixture(t,{language:'zh-CN',darkPalette:'warm',accent:'amber',intensity:0});
  await page.addStyleTag({content:`
    .mock-rail {margin-inline:13px;display:flex;background:var(--color-background-composer-action-bar);border-radius:16px 16px 0 0}
    [data-composer-utility-bar-scroll-area] {display:flex;gap:6px;min-width:0;padding:6px 8px;overflow-x:auto}
    [data-composer-utility-bar-scroll-area] button {border:none;background:none;display:flex;align-items:center;height:28px;gap:6px;white-space:nowrap;padding:0 8px;font:13px/1.3 system-ui}
    [data-composer-dropdown-foreground]{--composer-dropdown-label-color:var(--color-text-tertiary);color:var(--composer-dropdown-label-color)}
    .bg-composer-primary {background:rgb(0,177,255);color:#fff;border:0;width:28px;height:28px}
    .opacity-50 {opacity:.5}
  `});
  await page.evaluate(()=>{
    const box=document.querySelector('[data-composer-surface-variant]');
    const wrapper=box.parentElement;
    wrapper.dataset.composerPlacement='home';
    wrapper.style.cssText='max-width:736px;margin:100px auto 0';
    document.querySelector('main').append(wrapper);
    const stage=document.createElement('div');
    stage.style.position='relative';wrapper.append(stage);stage.append(box);
    wrapper.insertAdjacentHTML('afterbegin',`<div class="mock-rail" data-composer-utility-rail data-composer-rail-placement="responsive">
      <div data-responsive-home-utility-bar><div data-composer-utility-bar-scroll-area>
        <button id="device" data-composer-navigation-target="environment" aria-haspopup="menu">
          <svg width="16" height="16" viewBox="0 0 16 16" stroke="currentColor" fill="none"><rect x="2" y="3" width="12" height="9" rx="1.5"/><path d="M1 14h14"/></svg>此计算机</button>
        <button id="project" data-composer-navigation-target="project" aria-expanded="false">
          <svg width="16" height="16" viewBox="0 0 16 16" stroke="currentColor" fill="none"><path d="M1.5 4q0-1.5 1.5-1.5h4l1.5 2H13q1.5 0 1.5 1.5v6q0 1.5-1.5 1.5H3q-1.5 0-1.5-1.5Z M2 6h12"/></svg>
          <span data-composer-dropdown-foreground="tertiary">选择项目</span></button>
      </div></div></div>`);
    const dot=document.createElement('div');
    dot.className='composer-wrap';
    dot.innerHTML=`<div data-role="composer"><div data-codex-composer-root><div data-composer-surface-variant="default">
      <div data-composer-body><div data-composer-trailing-controls>
        <button id="dot-send" aria-label="发送" class="size-token-button-composer rounded-full bg-composer-primary opacity-50" disabled aria-disabled="true">
          <svg class="icon-primary-action" width="20" height="20"><path d="M10 16V4M4 10l6-6 6 6" fill="none" stroke="currentColor"/></svg></button>
        <button id="dictation" data-dictation-button disabled>Mic</button><button id="stop-dot" class="size-token-button-composer rounded-full" aria-label="停止" disabled>■</button>
      </div></div></div></div></div>`;
    document.querySelector('main').prepend(dot);
    document.querySelector('aside').innerHTML='<button id="other-project" aria-label="选择项目">选择项目</button>';
  });
  return page;
}

test('Dot send follows the accent while empty, aria-disabled and ready without enabling other actions',async t=>{
  const page=await homeAndDot(t);
  const send=page.locator('#dot-send');
  const style=()=>send.evaluate(b=>{
    const s=getComputedStyle(b);
    return [s.backgroundColor,s.backgroundImage,s.color,s.opacity,b.offsetWidth,b.offsetHeight];
  });
  const warm=await style();
  assert.notEqual(warm[0],'rgb(0, 177, 255)');
  assert.equal(await send.isDisabled(),true);
  assert.deepEqual(warm.slice(4),[28,28]);
  await send.evaluate(b=>{b.disabled=false;b.classList.remove('opacity-50');b.setAttribute('aria-label','Send')});
  assert.deepEqual(await style(),warm);
  await send.evaluate(b=>b.removeAttribute('aria-disabled'));
  const ready=await style();
  assert.match(ready[1],/linear-gradient/);
  assert.notDeepEqual(ready,warm);
  await send.evaluate(b=>b.disabled=true);
  await hostPatch(page,{themeMode:'light',accent:'iris'});
  assert.notDeepEqual(await style(),warm);
  for(const id of ['#dictation','#stop-dot'])assert.equal(await page.locator(id).evaluate(b=>getComputedStyle(b).backgroundImage),'none');
  await hostPatch(page,{enabled:false});
  assert.equal((await style())[0],'rgb(0, 177, 255)');
});

test('new chat utility bar follows palette and focus without changing the native layout',async t=>{
  const page=await homeAndDot(t);
  page.setDefaultTimeout(2500);
  const project=page.locator('#project'),bar=page.locator('.mock-rail');
  const state=()=>page.evaluate(()=>{
    const css=s=>getComputedStyle(document.querySelector(s));
    return {face:css('.mock-rail').backgroundImage,inside:css('[data-responsive-home-utility-bar]').backgroundImage,
      icon:css('#device svg').color,text:css('#device').color,project:css('#project').backgroundColor};
  });
  const start=await state();
  assert.match(start.face,/gradient/);
  assert.equal(start.inside,'none');
  assert.equal(await page.locator('#other-project').evaluate(n=>getComputedStyle(n).backgroundImage),'none');
  assert.notEqual(start.icon,start.text);
  const dims=await project.boundingBox();
  await project.hover();
  await page.waitForTimeout(260);
  assert.notEqual((await state()).project,start.project);
  await page.mouse.move(4,4);
  await project.evaluate(b=>b.setAttribute('aria-expanded','true'));
  await page.waitForTimeout(260);
  assert.notEqual((await state()).project,start.project);
  assert.deepEqual(await project.boundingBox(),dims);
  await hostPatch(page,{themeMode:'light',accent:'iris',performanceMode:true});
  const light=await state();
  assert.notEqual(light.face,start.face);assert.notEqual(light.icon,start.icon);
  assert.equal(await bar.evaluate(b=>getComputedStyle(b).backdropFilter),'none');
  await page.setViewportSize({width:674,height:680});
  assert.ok(await project.isVisible());
  await bar.evaluate(b=>b.dataset.composerRailPlacement='below');
  const width=await bar.evaluate(b=>b.offsetWidth);
  assert.deepEqual(await bar.evaluate(b=>{
    const s=getComputedStyle(b);return [s.borderTopLeftRadius,s.borderBottomLeftRadius];
  }),['0px','18px']);
  await hostPatch(page,{accent:'follow',wallpaper:{enabled:true,scene:'aurora'}});
  await page.waitForSelector('[data-codex-prism-tint="1"]');
  assert.notEqual((await state()).icon,start.icon);
  await bar.evaluate(b=>b.removeAttribute('data-composer-utility-rail'));
  assert.match((await state()).inside,/gradient/);
  await hostPatch(page,{enabled:false});
  assert.equal((await state()).face,'none');
  assert.equal((await state()).inside,'none');
  assert.equal(await bar.evaluate(b=>b.offsetWidth),width);
});

async function playingPaper(t,overrides={}) {
  const cfg=normalizeConfig({language:'zh-CN',mascot:{enabled:false},wallpaper:{...SPECTRUM,enabled:true,pauseOnBlur:false},...overrides});
  const page=await fixture(t,cfg);
  page.setDefaultTimeout(4500);
  await transferWallpaper({evaluate:s=>page.evaluate(s)},cfg);
  const update=async(patch={},load=false)=>page.evaluate(([c,media])=>window.__codexPrismApplyHostState(c,media),[Object.assign(cfg,patch),load]);
  await update({},true);
  await page.waitForFunction(()=>document.querySelector('video.cp-wp-media')?.currentTime>0);
  const video=page.locator('video.cp-wp-media');
  const scroll=()=>page.locator('[data-app-action-timeline-scroll]').dispatchEvent('scroll');
  return {page,video,scroll,update};
}

test('scroll freeze holds the current frame and resumes the same video even with lightweight optics',async t=>{
  const {page,video,scroll,update}=await playingPaper(t,{performanceMode:true});
  const src=await video.evaluate(v=>v.src);
  await page.locator('.ProseMirror').dispatchEvent('scroll');
  assert.equal(await video.evaluate(v=>v.paused),false);
  await scroll();
  assert.deepEqual(await video.evaluate(v=>[v.paused,v.readyState>=2,v.src]),[true,true,src]);
  await page.waitForFunction(()=>!document.querySelector('video').paused);
  assert.equal(await video.evaluate(v=>v.src),src);
  await scroll();
  await update({freezeOnScroll:false});
  await scroll();
  assert.equal(await video.evaluate(v=>v.paused),false);
});

test('blur saver keeps the last visible frame and never overrides a manual pause or an active scroll',async t=>{
  const {page,video,scroll,update}=await playingPaper(t);
  const focus=value=>page.evaluate(focused=>{
    Object.defineProperty(document,'hasFocus',{configurable:true,value:()=>focused});
    window.dispatchEvent(new Event(focused?'focus':'blur'));
  },value);
  const paused=()=>video.evaluate(v=>v.paused);
  await focus(false);
  assert.equal(await paused(),false);
  assert.equal(await page.locator('.cp-horizon').count(),1);
  await update({blurSaver:false});
  assert.equal(await paused(),false);
  await scroll();
  await focus(true);
  assert.equal(await paused(),true);
  await page.waitForFunction(()=>!document.querySelector('video').paused);
  await update({blurSaver:true,wallpaper:{...SPECTRUM,enabled:true,kind:'video',pauseOnBlur:true}});
  await focus(false);
  assert.equal(await paused(),true);
  await focus(true);
  assert.equal(await paused(),false);
});

test('input priority protects IME composition, keeps the caret line and releases on cancel or opt-out',async t=>{
  const {page,video,update}=await playingPaper(t,{freezeOnScroll:false});
  const editor=page.locator('.ProseMirror');
  const paused=()=>video.evaluate(v=>v.paused);
  await editor.focus();
  await editor.dispatchEvent('compositionstart');
  await page.waitForTimeout(460);
  assert.equal(await paused(),true);
  await editor.dispatchEvent('compositionend');
  await page.waitForFunction(()=>!document.querySelector('video').paused);
  await page.keyboard.insertText('打字测试');
  assert.equal(await paused(),true);
  assert.equal(await editor.innerText(),'打字测试');
  await update({inputPriority:false});
  await page.keyboard.insertText('A');
  assert.equal(await paused(),false);
  await update({inputPriority:true});
  await editor.dispatchEvent('compositionstart');
  await editor.blur();
  await page.waitForFunction(()=>!document.querySelector('video').paused);
  assert.equal(await editor.innerText(),'打字测试A');
});

test('on demand holds idle pet frames without removing the scene, wakes for work and respects opt-out',async t=>{
  const page=await fixture(t,{...workSettings,smartVideo:false});
  const stage=page.locator('#codex-prism-mascot-host');
  const rest=()=>page.waitForSelector('#codex-prism-mascot-host[data-cp-resting]',{state:'attached',timeout:7800});
  await stage.evaluate(s=>window.petReference=s);
  await rest();
  assert.equal(await page.locator('.cp-horizon').count(),1);
  await page.mouse.move(400,275);
  assert.equal(await stage.getAttribute('data-cp-resting'),null);
  await rest();
  await page.locator('[data-composer-surface-variant]').evaluate(b=>b.insertAdjacentHTML('beforeend','<button data-stop-response>Stop</button>'));
  await page.waitForSelector('#codex-prism-mascot-host[data-workbench]',{state:'attached',timeout:2200});
  assert.equal(await stage.getAttribute('data-cp-resting'),null);
  await hostPatch(page,{onDemand:false,smartVideo:false});
  await page.locator('[data-stop-response]').evaluate(b=>b.remove());
  assert.equal(await stage.evaluate(s=>s===window.petReference),true);
  assert.equal(await stage.getAttribute('data-cp-resting'),null);
});

test('smart Spectrum really switches decode cadence on one timeline and keeps normal speed',async t=>{
  const {page,video,update}=await playingPaper(t,{onDemand:false});
  const src=await video.evaluate(v=>{window.seeks=0; v.addEventListener('seeking',()=>window.seeks++); return v.src;});
  const sample=()=>video.evaluate(async v=>{
    const start=v.currentTime, q=v.getVideoPlaybackQuality();
    await new Promise(r=>setTimeout(r,1350));
    const dt=v.currentTime-start;
    return (v.getVideoPlaybackQuality().totalVideoFrames-q.totalVideoFrames)/dt;
  });
  await page.mouse.move(430,260);
  assert.ok(await sample()>49);
  await page.waitForTimeout(5450);
  const idle=await sample();
  assert.ok(idle>=25 && idle<=36,'expected about 30 decoded frames/s, got '+idle);
  await page.mouse.move(460,280);
  await page.waitForTimeout(1650);
  assert.ok(await sample()>49);
  await update({smartVideo:false});
  await page.waitForTimeout(5100);
  assert.ok(await sample()>49);
  assert.deepEqual(await video.evaluate(v=>[v.src,v.playbackRate,window.seeks,v.currentTime>12]),[src,1,0,true]);
});

test('native theme export is explicit, theme-only, supports light, auto tint and clipboard fallback',async t=>{
  const page=await fixture(t,{...workSettings,uiFont:'Inter',codeFont:'Cascadia Code'});
  page.setDefaultTimeout(3500);
  const external=[];
  page.on('request',req=>{if (/^https?:/.test(req.url())) external.push(req.url());});
  await page.evaluate(()=>{
    window.copies=[];
    Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async v=>window.copies.push(v)}});
  });
  await page.keyboard.press('Alt+Shift+p');
  const toggle=page.getByRole('switch',{name:'原生主题导出',exact:true});
  const copy=page.getByRole('button',{name:'复制原生主题',exact:true});
  assert.equal(await toggle.getAttribute('aria-checked'),'true');
  await toggle.click();
  assert.equal(await copy.count(),0);
  await toggle.click();
  assert.deepEqual(await page.evaluate(()=>window.copies),[]);
  await copy.click();
  const unpack=s=>{
    assert.ok(s.startsWith('codex-theme-v1:'));
    const json=JSON.parse(s.slice('codex-theme-v1:'.length));
    assert.deepEqual(Object.keys(json).sort(),['codeThemeId','theme','variant']);
    assert.deepEqual(Object.keys(json.theme).sort(),['accent','contrast','fonts','ink','opaqueWindows','semanticColors','surface']);
    assert.equal(json.codeThemeId,'codex');
    return json;
  };
  const dark=unpack(await page.evaluate(()=>window.copies.at(-1)));
  assert.equal(dark.variant,'dark');assert.equal(dark.theme.surface,'#141413');
  assert.equal(dark.theme.accent,'#f5bc67');assert.equal(dark.theme.ink,'#f5f0e6');
  assert.deepEqual(dark.theme.fonts,{ui:'Inter',code:'Cascadia Code'});
  await hostPatch(page,{themeMode:'light',accent:'follow',wallpaper:{enabled:true,scene:'aurora',name:'private-file.png'}});
  await page.waitForSelector('html[data-codex-prism-tint="1"]');
  await page.evaluate(()=>{navigator.clipboard.writeText=async()=>{throw Error('not available')}});
  await copy.click();
  const value=await page.getByRole('textbox',{name:'主题导入码'}).inputValue();
  assert.ok(!value.includes('private-file') && !value.includes('aurora'));
  const light=unpack(value);
  assert.equal(light.variant,'light');assert.equal(light.theme.surface,'#f4f7fb');
  assert.equal(light.theme.accent,await page.evaluate(()=>getComputedStyle(document.documentElement).getPropertyValue('--codex-prism-tone-1').trim()));
  assert.deepEqual(external,[]);
});

test('standalone theme picker produces four offline imports without the daemon, network or automatic clipboard use',async t=>{
  const page=await browser.newPage({viewport:{width:380,height:730},locale:'zh-CN'});
  t.after(()=>page.close());
  const traffic=[];
  page.on('request',r=>{if(!r.url().startsWith('file:'))traffic.push(r.url())});
  await page.addInitScript(()=>{
    window.copies=[];
    Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async s=>window.copies.push(s)}});
  });
  await page.goto(new URL('../native-themes.html',import.meta.url).href);
  page.setDefaultTimeout(1800);
  for(const [skin,surface,mode] of [
    ['obsidian','#0e0e11','dark'],['warm','#141413','dark'],['crystal','#f4f7fb','light'],['alabaster','#f6f4ee','light']]){
    await page.locator('[data-skin="'+skin+'"]').click();
    await page.locator('[data-accent="iris"]').click();
    const code=await page.locator('#code').inputValue();
    assert.equal(code.slice(0,15),'codex-theme-v1:');
    const obj=JSON.parse(code.slice(15));
    assert.deepEqual([obj.variant,obj.theme.surface,obj.theme.accent],[mode,surface,mode==='light'?'#7543bd':'#b398fa']);
  }
  assert.deepEqual(await page.evaluate(()=>[window.copies,window.__codexPrismVersion,document.body.scrollWidth<=innerWidth]),[[],undefined,true]);
  await page.locator('#copy').click();
  assert.deepEqual(await page.evaluate(()=>window.copies),[await page.locator('#code').inputValue()]);
  assert.deepEqual(traffic,[]);
});

test('a high-rate local import caps presentation while reading and returns to the same decoder on interaction',async t=>{
  const settings=normalizeConfig({mascot:{enabled:false},onDemand:false,
    wallpaper:{enabled:true,file:'local.mp4',name:'local.mp4',mime:'video/mp4'}});
  const page=await fixture(t,settings);
  // Reuse the known 60 fps fixture as an ordinary import, with no companion rendition.
  await transferWallpaper({evaluate:expression=>page.evaluate(expression)},normalizeConfig({wallpaper:{...SPECTRUM,enabled:true}}));
  await page.evaluate(cfg=>window.__codexPrismApplyHostState(cfg,true),settings);
  const video=page.locator('video.cp-wp-media');
  await page.waitForFunction(()=>document.querySelector('video')?.currentTime>.1,null,{timeout:5000});
  const src=await video.evaluate(v=>v.src);
  await page.mouse.move(400,460);
  const canvas=page.locator('canvas.cp-reading-frame');
  await canvas.waitFor({state:'visible',timeout:7500});
  assert.equal(await video.evaluate(v=>v.playbackRate),1);
  await page.mouse.move(460,430);
  assert.equal(await canvas.count(),0);
  assert.deepEqual(await video.evaluate(v=>[v.src,v.paused,v.style.opacity]),[src,false,'']);
});

test('30 fps imports stay on the original presentation surface',async t=>{
  const cfg=normalizeConfig({onDemand:false,mascot:{enabled:false},wallpaper:{enabled:true,file:'already-30.mp4',mime:'video/mp4'}});
  const page=await fixture(t,cfg);
  await transferWallpaper({evaluate:expression=>page.evaluate(expression)},normalizeConfig({wallpaper:{...SPECTRUM,enabled:true}}));
  await page.evaluate(settings=>{
    window.__codexPrismIncomingMedia=window.__codexPrismIncomingMedia.low;
    window.__codexPrismApplyHostState(settings,true);
  },cfg);
  await page.waitForFunction(()=>document.querySelector('video')?.currentTime>.1,null,{timeout:5000});
  await page.mouse.move(200,200);
  await page.waitForTimeout(5700);
  assert.equal(await page.locator('canvas.cp-reading-frame').count(),0);
  assert.deepEqual(await page.locator('video').evaluate(v=>[v.style.opacity,v.paused,v.currentTime>4]),['',false,true]);
});

test('on demand keeps the scheduled sleeping pose without recurring idle draws',async t=>{
  const page=await fixture(t,{onDemand:false,smartVideo:false});
  await page.clock.install({time:new Date('2026-06-18T11:15:00')});
  await hostPatch(page,{smartVideo:false,mascot:{enabled:true,species:'dragon',group:'solo',sleepOnIdle:true}});
  const pose=()=>page.evaluate(()=>document.querySelector('[data-mascot-id] canvas').toDataURL());
  await page.clock.fastForward(5500);
  await page.clock.runFor(1800);
  const idle=await pose();
  await page.clock.fastForward(46500);
  await page.clock.runFor(2500);
  assert.ok((await pose())!==idle,'the pet should still enter its sleeping pose');
  await page.mouse.move(300,280);
  assert.equal(await page.locator('#codex-prism-mascot-host').getAttribute('data-cp-resting'),null);
});

test('temporary menu masking preserves the visible editor, optics, live task and pet on open and close',async t=>{
  const page=await fixture(t,workSettings);
  await taskStart(page);
  await page.waitForSelector('#codex-prism-task-island[data-phase="editing"]',{timeout:2400});
  const result=await page.evaluate(async()=>{
    const wait=async phase=>{
      const until=performance.now()+750;
      do { await new Promise(r=>requestAnimationFrame(r)); }
      while (original[3]?.dataset.phase!==phase && performance.now()<until);
    };
    const root=document.getElementById('root'), box=root.querySelector('[data-composer-surface-variant]');
    const turn=root.querySelector('[data-turn-transcript]');
    const surfaces=['.cp-horizon','#codex-prism-lens-defs','#codex-prism-mascot-host','#codex-prism-task-island'];
    const original=surfaces.map(s=>document.querySelector(s));
    const stable=()=>original.every((node,i)=>node?.isConnected && document.querySelector(surfaces[i])===node);
    const results=[];
    for(const type of ['model','permission','quota']){
      const button=document.createElement('button');button.setAttribute('aria-haspopup','menu');
      if(type==='model')button.setAttribute('data-selected-reasoning-effort','');
      (type==='quota'?root.querySelector('aside'):box).append(button);
      button.focus();button.setAttribute('aria-expanded','true');
      const mask=type==='permission'?box.closest('main'):root;
      mask.setAttribute('aria-hidden','true');
      if(mask!==root)mask.setAttribute('data-aria-hidden','true');
      document.body.dataset.scrollLocked='1';
      document.body.insertAdjacentHTML('beforeend','<div data-radix-popper-content-wrapper><div role="menu" tabindex="-1" data-state="open"><div role="menuitemradio">Choice</div></div></div>');
      const menu=document.querySelector('[role=menu]');menu.focus();
      turn.setAttribute('data-tool-kind','test');
      await wait('testing');
      results.push([stable(),original[3]?.dataset.phase]);
      menu.parentNode.remove();mask.removeAttribute('aria-hidden');mask.removeAttribute('data-aria-hidden');
      delete document.body.dataset.scrollLocked;
      button.setAttribute('aria-expanded','false');button.focus();turn.setAttribute('data-tool-kind','edit');
      await wait('editing');
      results.push([stable(),original[3]?.dataset.phase]);button.remove();
    }
    return results;
  });
  for(const [index,state] of result.entries())assert.deepEqual(state,[true,index%2===0?'testing':'editing']);
  await page.locator('[data-composer-placement]').evaluate(e=>{
    e.setAttribute('aria-hidden','true');
    e.setAttribute('data-app-shell-active-page','false');
  });
  await page.waitForSelector('#codex-prism-lens-defs',{state:'detached',timeout:1800});
});

test('menu triggers and portals leave pointer optics still, then release them on dismissal',async t=>{
  const page=await fixture(t,{motionLevel:'ultra',liquidGlass:true});
  await page.evaluate(()=>{
    const box=document.querySelector('[data-composer-surface-variant]');
    box.insertAdjacentHTML('beforeend','<button data-selected-reasoning-effort>Model</button><button aria-haspopup="menu" id="permissions">Permissions</button><span data-context-usage aria-label="Context usage 45%">Gauge</span>');
    document.querySelector('aside').innerHTML='<button aria-haspopup="menu" id="quota">Quota</button>';
    document.body.insertAdjacentHTML('beforeend','<div data-radix-popper-content-wrapper><div role="menu"><span role="menuitem">Option</span></div></div>');
    window.point=(selector,x)=>{
      const r=box.getBoundingClientRect();
      document.querySelector(selector).dispatchEvent(new PointerEvent('pointermove',{bubbles:true,pointerType:'mouse',clientX:r.left+x,clientY:r.top+30}));
    };
  });
  await page.waitForSelector('[data-cp-context]',{timeout:1800});
  const regular='.ProseMirror';
  const light=()=>page.locator('.cp-glass-light').evaluate(el=>el.style.getPropertyValue('--cp-x'));
  const point=async(selector,x)=>{
    await page.evaluate(([s,x])=>window.point(s,x),[selector,x]);
    await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
  };
  await page.waitForFunction(s=>{
    window.point(s,80);
    return document.querySelector('.cp-glass-light')?.style.getPropertyValue('--cp-x')==='80px';
  },regular,{timeout:2000});
  assert.equal(await light(),'80px');
  for(const selector of ['[data-selected-reasoning-effort]','#permissions','#quota','[data-cp-context]','[role=menuitem]']){
    await point(selector,240);
    assert.equal(await light(),'80px',selector);
  }
  // Keyboard-driven opening produces no pointerdown. Keep the light still
  // even after the short click budget, and release it if the trigger unmounts.
  await page.locator('#permissions').evaluate(el=>el.setAttribute('aria-expanded','true'));
  await page.waitForTimeout(350);
  await point(regular,280);
  assert.equal(await light(),'80px');
  await page.locator('#permissions').evaluate(el=>{
    el.remove();
    // An accessible description can outlive the visible tooltip.
    document.body.insertAdjacentHTML('beforeend','<div hidden role="tooltip" id="usage">Usage</div>');
    document.querySelector('[data-cp-context]').setAttribute('aria-describedby','usage');
  });
  await page.waitForTimeout(300);
  await point(regular,320);
  assert.equal(await light(),'320px');
});

test('the System card checks only on trusted clicks, confirms updates and can roll back without a page reload',async t=>{
  const page=await fixture(t,{language:'zh-CN',dockWidth:380});
  page.setDefaultTimeout(4800);
  const {UI_PARTS,UPDATE_ACCESS,BASE_VERSION}=await import('../src/runtime/bundle-compiler.mjs');
  const fs=await import('node:fs');
  const files=Object.fromEntries(UI_PARTS.map(name=>[name,fs.readFileSync(new URL('../src/runtime/'+name,import.meta.url),'utf8')]));
  const version='8001.0.1',bytes=835205;
  const requests=[];
  page.on('request',req=>requests.push(req.url()));
  await page.setViewportSize({width:900,height:670});
  await page.evaluate(()=>{
    window.changes=[];
    window.__codexPrismHostCall=s=>{const msg=JSON.parse(s);if(msg.type==='uiUpdate')window.changes.push(msg);};
    window.savedEditor=document.querySelector('.ProseMirror');
    savedEditor.firstChild.textContent='保留输入';
  });
  await page.keyboard.press('Alt+Shift+p');
  await page.locator('[data-tab=system]').click();
  const card=page.locator('.update-card');
  const check=card.getByRole('button',{name:'检查更新'});
  const actions=()=>page.evaluate(()=>window.changes.map(m=>m.action));
  await check.evaluate(b=>{b.click();b.onclick({isTrusted:true,currentTarget:b});});
  assert.deepEqual(await actions(),[]);
  await check.click();
  assert.deepEqual(await actions(),['check']);
  assert.equal(await check.isDisabled(),true);
  const state={phase:'available',available:version,current:BASE_VERSION,bytes};
  await page.evaluate(s=>window.__codexPrismUpdateState(s),state);
  const install=card.getByRole('button',{name:/更新到/});
  await install.click();
  await page.getByRole('button',{name:'取消',exact:true}).click();
  assert.deepEqual(await actions(),['check']);
  await install.click();
  await page.getByRole('alertdialog').getByRole('button',{name:/更新到/}).click();
  assert.deepEqual(await actions(),['check','install']);
  const valid=await page.evaluate(({access,version})=>changes.every(m=>m.access===access)&&changes[1].version===version,
    {access:UPDATE_ACCESS,version});
  assert.equal(valid,true);
  const switchTo=async(ui,state)=>{
    const {script}=compileRuntimeBundle(normalizeConfig({language:'zh-CN',dockWidth:380}),ui);
    await page.evaluate(({source,state})=>{
      Function('location',source)({protocol:'app:',host:'-',pathname:'/index.html',search:''});
      window.__codexPrismUpdateState(state,true);
    },{source:script,state});
    assert.equal(await page.locator('#codex-prism-dock-host').count(),1);
    assert.equal(await page.locator('#codex-prism-styles').count(),1);
    assert.ok(await page.evaluate(()=>savedEditor===document.querySelector('.ProseMirror') && savedEditor.textContent==='保留输入'));
    assert.equal(await card.evaluate(c=>c.scrollWidth<=c.clientWidth+1),true);
  };
  await switchTo({version,files},{phase:'installed',current:version,previous:BASE_VERSION,bytes:0});
  await card.getByRole('button',{name:/回退到/}).click();
  await page.getByRole('alertdialog').getByRole('button',{name:/回退到/}).click();
  assert.deepEqual(await actions(),['check','install','rollback']);
  await switchTo(null,{phase:'rolledBack',current:BASE_VERSION,bytes:0});
  assert.equal(await card.getByRole('button',{name:/回退到/}).count(),0);
  assert.deepEqual(requests.filter(url=>/^https?:/.test(url)),[]);
});

test('a new daemon instance rebinds a surviving Dock once even for an identical build',async t=>{
  const page=await fixture(t);
  const fresh=await import('../src/runtime/bundle-compiler.mjs?restart');
  const built=fresh.compileRuntimeBundle();
  const result=await page.evaluate(({script,version,instance})=>{
    const before=document.getElementById('codex-prism-dock-host');
    for(let i=0;i<2;i++){
      Function('location',script)({protocol:'app:',host:'-',pathname:'/index.html',search:''});
      if(!i)window.secondDock=document.getElementById('codex-prism-dock-host');
    }
    return [!before.isConnected,secondDock.isConnected,window.__codexPrismInstance===instance,window.__codexPrismVersion===version];
  },{...built,instance:fresh.UI_INSTANCE});
  assert.deepEqual(result,[true,true,true,true]);
});

test('Dot wallpaper crosses nested panes without erasing bubbles or leaking onto other screens',async t=>{
  const cfg={language:'zh-CN',themeMode:'dark',wallpaper:{enabled:true,scene:'aurora'},mascot:{enabled:false}};
  const page=await fixture(t,cfg);
  page.setDefaultTimeout(4000);
  await page.addStyleTag({content:`
    .messaging-root,.thread-pane,.message-list,.conversation-footer{background:#fff}
    .messaging-root .messaging-root,.messaging-root .thread-pane{background:#0e0e11}
    .message-bubble{background:#723456;color:white}
    .combined-test{background:linear-gradient(transparent,black)}
  `});
  await page.locator('[data-app-shell-main-surface]').evaluate(main=>main.insertAdjacentHTML('beforeend',`
    <div class="thread-pane" id="other"></div>
    <div class="messaging-root messaging-embedded"><div class="workspace"><main class="thread-pane">
      <div class="messaging-root messaging-embedded"><div class="thread-pane">
        <div class="message-list"><div class="message-bubble"></div></div>
        <div class="conversation-footer"><div class="composer-wrap" data-role="composer">
          <div data-codex-composer-root><div class="transcriptBackdrop-test">
            <div class="pointer-events-none background-test combined-test"></div>
          </div></div>
        </div></div>
      </div></div>
    </main></div></div>`));
  const colors=()=>page.locator('.messaging-root,.messaging-root :is(.workspace,.thread-pane,.message-list,.conversation-footer)')
    .evaluateAll(nodes=>nodes.map(n=>getComputedStyle(n).backgroundColor));
  const paint=sel=>page.locator(sel).evaluate(n=>getComputedStyle(n).backgroundColor);
  const backdrop=()=>page.locator('.combined-test').evaluate(n=>getComputedStyle(n).backgroundImage);
  await page.waitForSelector('html[data-codex-prism-wallpaper="1"]');
  assert.deepEqual(await colors(),Array(7).fill(transparent));
  assert.equal(await backdrop(),'none');
  assert.equal(await paint('.message-bubble'),'rgb(114, 52, 86)');
  assert.equal(await paint('#other'),'rgb(255, 255, 255)');
  await page.keyboard.press('Alt+Shift+p');
  await page.locator('[data-tab=appearance]').click();
  await page.getByRole('switch',{name:'Dot 背景适配',exact:true}).click();
  assert.equal((await colors())[0],'rgb(255, 255, 255)');
  assert.equal((await colors())[3],'rgb(14, 14, 17)');
  assert.match(await backdrop(),/linear-gradient/);
  assert.equal(await page.locator('html').getAttribute('data-codex-prism-title-style'),'veil');
  await hostPatch(page,{...cfg,themeMode:'light',immersiveTitle:false});
  assert.deepEqual(await colors(),Array(7).fill(transparent));
  await hostPatch(page,{...cfg,wallpaper:{enabled:false}});
  assert.notEqual((await colors())[0],transparent);
  assert.equal((await colors())[3],transparent);
});

test('Immersive title bar keeps the host menu and drag region live in each style',async t=>{
  const cfg={language:'zh-CN',themeMode:'dark',wallpaper:{enabled:true,scene:'aurora'},mascot:{enabled:false}};
  const page=await fixture(t,cfg);
  page.setDefaultTimeout(4000);
  await page.addStyleTag({content:`
    .h-toolbar-sm{position:absolute;inset:0 0 auto;height:36px;z-index:99;background:var(--codex-titlebar-tint,#050505);-webkit-app-region:drag}
    .h-toolbar-sm button{-webkit-app-region:no-drag}
  `});
  await page.locator('[data-app-shell-frame]').evaluate(frame=>{
    frame.dataset.appShellApplicationMenuBar='true';
    frame.insertAdjacentHTML('afterbegin','<div class="h-toolbar-sm"><div role="menubar"><button>文件</button></div></div>');
    frame.querySelector('button').onclick=e=>e.target.dataset.used='1';
  });
  const bar=page.locator('.h-toolbar-sm');
  const view=()=>bar.evaluate(node=>{
    const s=getComputedStyle(node);
    return [s.backgroundColor,s.backdropFilter,s.webkitAppRegion,getComputedStyle(node.firstChild).opacity,
      getComputedStyle(node.parentElement).backgroundImage];
  });
  await page.mouse.move(200,250);
  await page.waitForSelector('html[data-codex-prism-wallpaper="1"]');
  const veil=await view();
  assert.deepEqual(veil.slice(0,4),[transparent,'none','drag','0.84']);
  await bar.locator('button').click();
  assert.equal(await bar.locator('button').getAttribute('data-used'),'1');
  await page.mouse.move(200,250);
  await page.waitForFunction(()=>getComputedStyle(document.querySelector('[role=menubar]')).opacity==='1');
  await page.keyboard.press('Alt+Shift+p');
  await page.locator('[data-tab=appearance]').click();
  const modes=page.getByRole('group',{name:'标题栏样式'});
  await modes.getByRole('button',{name:'通透'}).click();
  const clear=await view();
  assert.notEqual(clear[4],veil[4]);
  assert.deepEqual(clear.slice(0,4),[transparent,'none','drag','1']);
  await modes.getByRole('button',{name:'磨砂'}).click();
  const mist=await view();
  assert.notEqual(mist[0],transparent);
  assert.match(mist[1],/blur\(12px\)/);
  await page.getByRole('switch',{name:'沉浸式标题栏'}).click();
  assert.equal(await modes.count(),0);
  assert.notEqual((await view())[0],transparent);
  assert.equal(await page.locator('html').getAttribute('data-codex-prism-dot-background'),'1');
  await hostPatch(page,{...cfg,titleStyle:'mist',performanceMode:true});
  assert.equal((await view())[1],'none');
});

test('Free team supports 1–4 members, keyboard and drag reorder, per-pet outfits and the old solo preset',async t=>{
  const cfg={language:'zh-CN',dockWidth:380,motionLevel:'off',mascot:{enabled:true,group:'solo',species:'dragon'}};
  const page=await fixture(t,cfg);
  page.setDefaultTimeout(4500);
  await page.keyboard.press('Alt+Shift+p');
  await page.locator('[data-tab=mascot]').click();
  const toggle=name=>page.getByRole('switch',{name,exact:true});
  const actor=kind=>page.locator('[data-mascot-id="'+kind+'"]');
  const add=kind=>page.locator('.pet-gallery button[data-species="'+kind+'"]').click();
  const chip=kind=>page.locator('.team-slot[data-species="'+kind+'"]');
  const order=()=>page.locator('[data-mascot-id]').evaluateAll(els=>els
    .sort((a,b)=>a.getBoundingClientRect().left-b.getBoundingClientRect().left).map(a=>a.dataset.mascotId));
  const pose=kind=>actor(kind).locator('canvas').evaluate(c=>c.toDataURL());
  assert.deepEqual(await order(),['dragon']);
  await toggle('自由编队').click();
  await add('dragon');
  assert.deepEqual(await order(),['dragon']);
  await add('whale');
  await add('cat');
  assert.deepEqual(await order(),['dragon','whale','cat']);
  assert.equal(await actor('clawd').count(),0);
  await chip('cat').press('ArrowLeft');
  assert.deepEqual(await order(),['dragon','cat','whale']);
  await chip('whale').click();
  assert.deepEqual(await order(),['whale','dragon','cat']);
  await add('clawd');
  await chip('clawd').dragTo(chip('dragon'));
  assert.deepEqual(await order(),['whale','clawd','dragon','cat']);
  assert.equal(await page.locator('.team-slots').evaluate(row=>row.scrollWidth<=row.clientWidth),true);
  const plain=await Promise.all(['cat','whale','clawd','dragon'].map(pose));
  await toggle('全员冬装').click();
  const warm=await Promise.all(['cat','whale','clawd','dragon'].map(pose));
  assert.ok(plain.every((p,i)=>p!==warm[i]),'each actor must repaint in its own costume');
  assert.equal(await toggle('打字落雪').getAttribute('aria-checked'),'false');
  await page.getByRole('button',{name:'紫猫冬装',exact:true}).click();
  assert.equal(await pose('cat'),plain[0]);
  assert.equal(await pose('dragon'),warm[3]);
  await toggle('自由编队').click();
  assert.deepEqual(await order(),['dragon']);
  assert.equal(await pose('dragon'),warm[3]);
  await toggle('自由编队').click();
  assert.deepEqual(await order(),['whale','clawd','dragon','cat']);
  await toggle('全员冬装').click();
  assert.equal(await pose('dragon'),plain[3]);
});

test('Typing snow can run without costumes, stops on disable and respects reduced motion',async t=>{
  const cfg={motionLevel:'smooth',mascot:{enabled:true,group:'solo',species:'dragon',snow:true,winter:false}};
  const page=await fixture(t,cfg);
  page.setDefaultTimeout(4000);
  const stage=page.locator('#codex-prism-mascot-host');
  await stage.waitFor({state:'attached'});
  const type=()=>page.locator('.ProseMirror').evaluate(editor=>{
    editor.dispatchEvent(new InputEvent('input',{bubbles:true,data:'!'}));
    return document.querySelectorAll('.cp-flake').length;
  });
  assert.equal(await type(),3);
  await hostPatch(page,{...cfg,mascot:{...cfg.mascot,winter:true,snow:false}});
  assert.equal(await type(),0);
  await hostPatch(page,{...cfg,motionLevel:'off'});
  assert.equal(await type(),0);
});

test('Dot wallpaper reaches the anchored header and the 16px space under the editor',async t=>{
  const cfg={themeMode:'dark',wallpaper:{enabled:true,scene:'aurora'},mascot:{enabled:false}};
  const page=await fixture(t,cfg);
  page.setDefaultTimeout(4500);
  await page.waitForSelector('html[data-codex-prism-wallpaper="1"]');
  // Deliberately show one flat color behind Dot so a one-pixel seam is visible.
  // The pinned header belongs to the main pane, outside both messaging roots.
  await page.addStyleTag({content:`
    #dot-pane{position:relative;height:480px;background:#3286a8;isolation:isolate}
    #dot-pane .conversation-footer{position:absolute;inset:auto 0 0}
    #dot-pane .thread-pane{position:static}
    .composer-wrap{border-bottom:16px solid #0e0e11}
    .bg-surface{background:#0e0e11}
    .text-surface{position:absolute;inset:0 0 auto;height:144px;color:#0e0e11;
      background-image:var(--app-shell-content-fade,linear-gradient(currentColor,transparent))}
  `});
  await page.locator('[data-app-shell-main-surface]').evaluate(main=>main.insertAdjacentHTML('beforeend',`
    <div data-app-shell-main-pane id="dot-pane">
      <div class="messaging-root messaging-embedded"><main class="thread-pane">
        <div class="messaging-root messaging-embedded"></div>
        <div class="conversation-footer"><div class="composer-wrap"><div style="height:44px"></div></div></div>
      </main></div>
      <div style="display:contents">
        <div class="header-test pointer-events-none text-surface bg-[image:var(--app-shell-content-fade)]"
          style="position-anchor:--orbit-messaging-header-test"></div>
        <div class="header-test pointer-events-none" style="position-anchor:--orbit-messaging-header-test">
          <div class="group/orbit-profile"><span class="pointer-events-none absolute bg-surface"></span></div>
        </div>
      </div>
    </div>
    <div id="outside" hidden>
      <div class="header-test pointer-events-none text-surface bg-[image:var(--app-shell-content-fade)]" style="position-anchor:--other"></div>
      <div class="conversation-footer"><div class="composer-wrap"></div></div>
    </div>`));
  const styles=()=>page.evaluate(()=>{
    const css=s=>getComputedStyle(document.querySelector(s));
    const footer=css('#dot-pane .composer-wrap');
    return [css('#dot-pane .text-surface').backgroundImage,footer.borderBottomColor,
      footer.borderBottomWidth,css('#dot-pane .bg-surface').backgroundColor,
      css('#outside .text-surface').backgroundImage,css('#outside .composer-wrap').borderBottomColor];
  });
  const strip=async()=>{
    const rect=await page.locator('#dot-pane').boundingBox();
    const png=await page.screenshot({clip:{x:rect.x+50,y:rect.y,width:2,height:rect.height}});
    return page.evaluate(async encoded=>{
      const image=new Image();
      image.src='data:image/png;base64,'+encoded;
      await image.decode();
      const canvas=document.createElement('canvas');
      canvas.height=image.height;
      const ctx=canvas.getContext('2d');
      ctx.drawImage(image,0,0);
      const color=y=>Array.from(ctx.getImageData(0,y,1,1).data).slice(0,3);
      return [0,72,240,464,479].map(color);
    },png.toString('base64'));
  };
  assert.deepEqual(await strip(),Array(5).fill([50,134,168]));
  const [top,bottom,height,pill,otherTop,otherBottom]=await styles();
  assert.deepEqual([top,bottom,height],['none',transparent,'16px']);
  assert.notEqual(pill,'rgb(14, 14, 17)');
  assert.match(otherTop,/linear-gradient/);
  assert.equal(otherBottom,'rgb(14, 14, 17)');
  await hostPatch(page,{...cfg,themeMode:'light',immersiveTitle:false,performanceMode:true});
  assert.deepEqual((await styles()).slice(0,3),['none',transparent,'16px']);
  for(const reset of [{dotBackground:false},{wallpaper:{enabled:false}},{enabled:false}]){
    await hostPatch(page,{...cfg,...reset});
    assert.deepEqual((await styles()).slice(0,4),[otherTop,otherBottom,'16px',otherBottom]);
  }
});

test('v0.2.0 host accepts updated UI sources, keeps choices through sync, rollback and full installation',async t=>{
  const {UI_PARTS}=await import('../src/runtime/bundle-compiler.mjs');
  const files=Object.fromEntries(UI_PARTS.map(name=>[name,fs.readFileSync(new URL('../src/runtime/'+name,import.meta.url),'utf8')]));
  const cfg=normalizeConfig({language:'zh-CN',themeMode:'dark',motionLevel:'off',
    mascot:{species:'dragon',group:'solo',enabled:true,winter:true}});
  const legacy=structuredClone(cfg);
  for(const k of ['dotBackground','immersiveTitle','titleStyle'])delete legacy[k];
  for(const k of ['customTeam','lineup','winterPets','snow'])delete legacy.mascot[k];
  // CI can supply an unpacked v0.2.0 ZIP. A plain checkout exercises the
  // same renderer entry points with the seven extra settings removed.
  const old=process.env.PRISM_PREVIOUS_DIR;
  const compiler=old ? await import(pathToFileURL(path.join(old,'src/runtime/bundle-compiler.mjs')).href) : null;
  if(compiler){
    assert.equal(compiler.BASE_VERSION,'0.2.0');
    assert.deepEqual(compiler.UI_PARTS,UI_PARTS);
  }
  const update={version:'0.2.1',files};
  const script=compiler ? compiler.compileRuntimeBundle(legacy,update).script :
    compileRuntimeBundle(cfg,update).script.replace('const initial = '+JSON.stringify(cfg)+';',()=> 'const initial = '+JSON.stringify(legacy)+';');
  assert.ok(script.includes('const initial = '+JSON.stringify(legacy)+';'));
  const ctx=await browser.newContext();
  t.after(()=>ctx.close());
  await ctx.route('**/*',route=>route.fulfill({contentType:'text/html',body:html}));
  const errors=[];
  const load=async(page,source)=>{
    await page.evaluate(source=>{
      window.patches=[];
      window.__codexPrismHostCall=raw=>{
        const msg=JSON.parse(raw);
        if(msg.type==='patchConfig')window.patches.push(msg.patch);
        if(msg.type==='resetConfig')window.reset=true;
      };
      Function('location',source)({protocol:'app:',host:'-',pathname:location.pathname,search:''});
    },source);
    await page.waitForSelector('#codex-prism-dock-host',{state:'attached'});
  };
  const open=async name=>{
    const page=await ctx.newPage();
    page.setDefaultTimeout(4600);
    page.on('pageerror',e=>errors.push(e.message));
    await page.goto('https://prism.invalid/'+name+'.html');
    await page.evaluate(()=>localStorage.setItem('codex-prism:mascot-bond-v1',JSON.stringify({
      v:1,pets:{cat:{xp:105},dragon:{xp:17}},codex:{}})));
    await load(page,script);
    return page;
  };
  const panel=async(p,tab)=>{
    await p.keyboard.press('Alt+Shift+p');
    await p.locator('[data-tab='+tab+']').click();
  };
  const toggle=(p,name)=>p.getByRole('switch',{name,exact:true});
  const main=await open('index'), second=await open('detached-window');
  await panel(main,'mascot');
  assert.equal(await toggle(main,'打字落雪').getAttribute('aria-checked'),'true');
  await toggle(main,'打字落雪').click();
  await toggle(main,'自由编队').click();
  await main.locator('.pet-gallery [data-species=cat]').click();
  await main.locator('.team-slot[data-species=cat]').click();
  assert.equal(await main.locator('.bond small').innerText(),'105 XP');
  await main.getByRole('button',{name:'小龙冬装',exact:true}).click();
  await main.locator('[data-tab=appearance]').click();
  await toggle(main,'Dot 背景适配').click();
  await main.getByRole('group',{name:'标题栏样式'}).getByRole('button',{name:'磨砂'}).click();
  await second.waitForSelector('html[data-codex-prism-title-style=mist]:not([data-codex-prism-dot-background])');
  const inspect=async p=>{
    await p.evaluate(state=>window.__codexPrismApplyHostState(state,false),{...legacy,_revision:'legacy'});
    assert.equal(await p.locator('html').getAttribute('data-codex-prism-title-style'),'mist');
    await panel(p,'mascot');
    assert.deepEqual(await p.locator('.team-slot').evaluateAll(nodes=>nodes.map(n=>n.dataset.species)),['cat','dragon']);
    assert.equal(await toggle(p,'打字落雪').getAttribute('aria-checked'),'false');
    assert.equal(await p.getByRole('button',{name:'小龙冬装',exact:true}).getAttribute('aria-pressed'),'false');
  };
  await inspect(second);
  assert.deepEqual(await main.evaluate(()=>window.patches),[]);
  if(compiler){
    await load(main,compiler.compileRuntimeBundle(legacy).script);
    assert.equal(await main.locator('html').getAttribute('data-codex-prism-title-style'),null);
  }
  await main.reload();
  await load(main,script);
  await inspect(main);
  const full=compileRuntimeBundle(cfg).script;
  await main.reload();
  await load(main,full);
  await panel(main,'mascot');
  await toggle(main,'打字落雪').click();
  const migrated=await main.evaluate(()=>window.patches.at(-1));
  assert.deepEqual(migrated.mascot.lineup,['cat','dragon']);
  assert.equal(migrated.mascot.snow,true);
  assert.equal(migrated.dotBackground,false);
  assert.equal(migrated.titleStyle,'mist');
  assert.deepEqual(Object.keys(migrated).sort(),['dotBackground','immersiveTitle','mascot','titleStyle']);
  await main.reload();
  await load(main,full);
  assert.equal(await main.locator('html').getAttribute('data-codex-prism-title-style'),'veil');

  // A corrupt preference must never become a general host config patch.
  await second.evaluate(()=>localStorage.setItem('codex-prism:view-v1',JSON.stringify({
    enabled:false,titleStyle:'bad',mascot:{customTeam:true,lineup:['fake']}})));
  await second.reload();
  await load(second,script);
  await panel(second,'mascot');
  assert.equal(await toggle(second,'自由编队').getAttribute('aria-checked'),'false');
  await toggle(second,'全员冬装').click();
  assert.deepEqual(await second.evaluate(()=>window.patches),[]);
  await second.locator('[data-tab=system]').click();
  await second.getByRole('button',{name:'重置界面设置',exact:true}).click();
  await second.getByRole('button',{name:'重置',exact:true}).click();
  assert.deepEqual(await second.evaluate(()=>[window.reset,localStorage.getItem('codex-prism:view-v1')]),[true,null]);
  assert.deepEqual(errors,[]);
});

test('Changing the free team order returns stacked actors to their new slots',async t=>{
  const page=await fixture(t,{language:'zh-CN',motionLevel:'smooth',mascot:{enabled:true,customTeam:true,lineup:['cat','dragon']}});
  page.setDefaultTimeout(4600);
  await page.keyboard.press('Alt+Shift+p');
  await page.locator('[data-tab=mascot]').click();
  await page.getByRole('button',{name:'叠叠乐',exact:true}).click();
  await page.waitForFunction(()=>{
    const rect=k=>document.querySelector('[data-mascot-id='+k+']').getBoundingClientRect();
    return Math.abs(rect('cat').top-rect('dragon').top)>10;
  });
  await page.locator('.team-slot[data-species=dragon]').click();
  await page.waitForFunction(()=>{
    const rect=k=>document.querySelector('[data-mascot-id='+k+']').getBoundingClientRect();
    return rect('cat').left-rect('dragon').left>45 && Math.abs(rect('cat').top-rect('dragon').top)<5;
  });
});

test('Title bar also follows alternate menu rows and a direct menu without tinting unrelated menus',async t=>{
  const cfg={themeMode:'dark',wallpaper:{enabled:true,scene:'aurora'},motionLevel:'off',mascot:{enabled:false}};
  const page=await fixture(t,cfg);
  await page.mouse.move(150,300);
  await page.locator('[data-app-shell-frame]').evaluate(frame=>frame.insertAdjacentHTML('afterbegin',
    '<div data-app-shell-application-menu-bar><div role="menubar"><button>File</button></div></div>'+
    '<div role="menubar"><button>Edit</button></div><section><div role="menubar"></div></section>'));
  const menus=page.locator('[role=menubar]');
  const opacity=()=>menus.evaluateAll(items=>items.map(n=>getComputedStyle(n).opacity));
  assert.deepEqual(await opacity(),['0.84','0.84','1']);
  await menus.nth(1).locator('button').focus();
  assert.deepEqual(await opacity(),['0.84','1','1']);
  await hostPatch(page,{...cfg,titleStyle:'mist'});
  const glass=await menus.evaluateAll(([wrapped,direct,other])=>[wrapped.parentElement,direct,other].map(n=>getComputedStyle(n).backdropFilter));
  assert.match(glass[0],/blur/);
  assert.match(glass[1],/blur/);
  assert.equal(glass[2],'none');
});

test('Full install drops pending preferences on reset in either storage and host event order',async t=>{
  const cfg=normalizeConfig({language:'zh-CN',mascot:{enabled:false}});
  const {script}=compileRuntimeBundle(cfg);
  const page=await browser.newPage();
  t.after(()=>page.close());
  await page.route('**/*',r=>r.fulfill({contentType:'text/html',body:html}));
  await page.goto('https://prism.invalid/index.html');
  for(const hostFirst of [true,false]){
    const result=await page.evaluate(({script,cfg,hostFirst})=>{
      const key='codex-prism:view-v1';
      localStorage.setItem(key,JSON.stringify({dotBackground:false,immersiveTitle:true,titleStyle:'mist',
        mascot:{customTeam:false,lineup:[],winter:false,winterPets:['dragon'],snow:true}}));
      window.__codexPrismHostCall=()=>{};
      Function('location',script)({protocol:'app:',host:'-',pathname:'/index.html',search:''});
      const style=()=>document.documentElement.dataset.codexPrismTitleStyle;
      const first=style();
      const host=()=>window.__codexPrismApplyHostState(cfg,false);
      const storage=()=>{
        localStorage.removeItem(key);
        window.dispatchEvent(new StorageEvent('storage',{key,newValue:null}));
      };
      if(hostFirst){host();storage();}else{storage();host();}
      const last=style();
      window.__codexPrismDispose();
      return [first,last];
    },{script,cfg,hostFirst});
    assert.deepEqual(result,['mist','veil']);
  }
});
