/* Codex Prism · GPL-3.0-only · 2026-12-14 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { createDefaultConfig, normalizeConfig, MAX_LIBRARY, SCENES, HABITATS } from '../src/config/schema.mjs';
import { saveWallpaperBuffer, clearWallpaper, updateConfigPatch, readConfig, readPreviews, ensureDataDirs, resolveWallpaperFilePath } from '../src/config/store.mjs';
import { SPECTRUM } from '../src/config/spectrum.mjs';
import { activeMediaKey, selectWallpaperFile, transferWallpaper } from '../src/daemon/wallpaper-media.mjs';
import { compileRuntimeBundle } from '../src/runtime/bundle-compiler.mjs';

test('older settings preserve the linked image and do not turn on a wallpaper', () => {
  const old = { wallpaper:{ enabled:false, file:'migrated-background.png', mime:'image/png' }, mascot:{ species:'whale', size:'sm' } };
  const cfg = normalizeConfig(old);
  assert.equal(cfg.wallpaper.enabled,false);
  assert.equal(cfg.wallpaper.library[0].file,old.wallpaper.file);
  assert.equal(cfg.mascot.species,'whale');
  assert.equal(cfg.mascot.size,'sm');
  assert.equal(cfg.mascot.group,'pair');
  assert.deepEqual(normalizeConfig(cfg),cfg);
  assert.deepEqual(normalizeConfig(null),createDefaultConfig());
  assert.deepEqual(createDefaultConfig(),JSON.parse(fs.readFileSync(new URL('../config.example.json',import.meta.url))));
});

test('the dock has bounded width, a reachable system tab and validated visual settings', () => {
  const settings = normalizeConfig({
    dockWidth:876, hiddenTabs:['appearance','wallpaper','system','wallpaper','other'], motionLevel:'ultra',
    themeMode:'light', accent:'iris', intensity:500, mascot:{ group:'quad',habitat:'unknown',minis:true },
    wallpaper:{ enabled:true, scene:'aurora', favorites:['aurora','aurora','../../hidden.png'], recent:['moon','x'],
      library:[{file:'../escape.png',mime:'image/png'}, {file:'file.bin',mime:'text/html'}] },
  });
  assert.equal(settings.dockWidth,560);
  assert.equal(normalizeConfig({dockWidth:0}).dockWidth,380);
  assert.deepEqual(settings.hiddenTabs,['appearance','wallpaper']);
  assert.equal(settings.intensity,100);
  assert.equal(settings.themeMode,'light');
  assert.equal(settings.mascot.habitat,'auto');
  assert.equal(settings.mascot.group,'quad');
  assert.equal(settings.motionLevel,'ultra');
  assert.deepEqual(settings.wallpaper.library,[]);
  assert.equal(settings.wallpaper.enabled,true);
  assert.deepEqual(settings.wallpaper.favorites,['aurora']);
  assert.deepEqual(settings.wallpaper.recent,['moon']);
  assert.equal(normalizeConfig({wallpaper:{scene:'../other',enabled:true}}).wallpaper.enabled,false);
});

function isolated(t) {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'codex-prism-gallery-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  return dir;
}
test('library deduplicates, stores thumbnails separately and preserves the migrated backup', t => {
  const home=isolated(t);
  const migrated='migrated-background.png';
  const backup=path.join(ensureDataDirs(home).wallpapersDir,migrated);
  fs.writeFileSync(backup,'kept');
  updateConfigPatch({wallpaper:{file:migrated,mime:'image/png'}},home);
  const sample={buffer:Buffer.from([1,2,3]),name:'lake.jpg',mime:'image/jpeg',thumb:'/9j/4AAQ'};
  const a=saveWallpaperBuffer(sample,home);
  const b=saveWallpaperBuffer({...sample,name:'sea.jpg',buffer:Buffer.from([8,9])},home);
  assert.ok(fs.existsSync(a.target));
  assert.equal(saveWallpaperBuffer(sample,home).fileName,a.fileName);
  const {wallpaper}=readConfig(home);
  assert.equal(wallpaper.library.length,3);
  assert.deepEqual(wallpaper.recent,[a.fileName,b.fileName]);
  assert.equal(readPreviews(wallpaper,home)[a.fileName],'data:image/jpeg;base64,'+sample.thumb);
  assert.ok(!JSON.stringify(wallpaper).includes(sample.thumb));
  updateConfigPatch({wallpaper:{scene:'moon',favorites:['moon',a.fileName]}},home);
  clearWallpaper(home,migrated);
  assert.equal(fs.readFileSync(backup,'utf8'),'kept');
  const after=clearWallpaper(home,a.fileName);
  assert.ok(!fs.existsSync(a.target));
  assert.ok(!fs.existsSync(a.target+'.preview'));
  assert.ok(fs.existsSync(b.target));
  assert.equal(after.wallpaper.enabled,true);
  assert.equal(after.wallpaper.scene,'moon');
  assert.deepEqual(after.wallpaper.favorites,['moon']);
  clearWallpaper(home,'not-registered');
  assert.deepEqual(readConfig(home),after);
});

test('full gallery does not evict saved files', t => {
  const home=isolated(t);
  const add=n=>saveWallpaperBuffer({buffer:Buffer.from([n]),name:'image',mime:'image/webp'},home);
  const first=add(0);
  for(let i=1;i<MAX_LIBRARY;i++) add(i);
  assert.throws(()=>add(100),/library-full/);
  assert.ok(fs.existsSync(first.target));
  assert.equal(add(0).fileName,first.fileName);
  assert.equal(readConfig(home).wallpaper.library.length,MAX_LIBRARY);
});

test('the built-in video persists outside the import limit and only accepts trusted metadata', t=>{
  const home=isolated(t);
  const library=Array.from({length:MAX_LIBRARY},(_,i)=>({file:i+'.jpg',name:i+'.jpg',mime:'image/jpeg'}));
  const patch={file:SPECTRUM.file,kind:'image',name:'fake',mime:'text/html',library:[]};
  selectWallpaperFile({library},patch);
  assert.deepEqual(patch,SPECTRUM);
  const keys=[SPECTRUM.file,library[0].file,'@unknown'];
  updateConfigPatch({wallpaper:{...patch,enabled:true,library,recent:keys,favorites:keys}},home);
  const cfg=readConfig(home);
  assert.equal(activeMediaKey(cfg,home),SPECTRUM.file);
  assert.equal(cfg.wallpaper.kind,'video');
  assert.deepEqual(cfg.wallpaper.library,library);
  assert.deepEqual(cfg.wallpaper.favorites,keys.slice(0,2));
  assert.deepEqual(cfg.wallpaper.recent,keys.slice(0,2));
  assert.equal(resolveWallpaperFilePath(SPECTRUM.file,home),null);
  assert.deepEqual(clearWallpaper(home,SPECTRUM.file),cfg);
  assert.equal(activeMediaKey({...cfg,enabled:false},home),'');
  for (const override of [{scene:'aurora'},{enabled:false}]) {
    assert.equal(activeMediaKey({...cfg,wallpaper:{...cfg.wallpaper,...override}},home),'');
  }
  const untrusted={file:'@unknown',name:'bad file',mime:'video/mp4',library:[]};
  selectWallpaperFile(cfg.wallpaper,untrusted);
  assert.deepEqual(untrusted,{});
  const local={file:library[1].file,mime:'video/mp4'};
  selectWallpaperFile(cfg.wallpaper,local);
  assert.deepEqual(local,library[1]);
  const {script}=compileRuntimeBundle(cfg);
  assert.ok(script.includes('data:image/jpeg;base64,'));
  assert.ok(!script.includes('data:video/mp4') && script.length < 2_000_000);
});

test('a local import still transfers in independently decodable slices',async t=>{
  const home=isolated(t);
  const buffer=Buffer.alloc(315_011,0xa7);
  const {config,fileName}=saveWallpaperBuffer({buffer,mime:'video/mp4',name:'loop.mp4'},home);
  assert.ok(activeMediaKey(config,home).startsWith(fileName+':'));
  const context={window:{}};
  await transferWallpaper({evaluate:source=>vm.runInNewContext(source,context)},config,home);
  const chunks=context.window.__codexPrismIncomingMedia;
  assert.ok(chunks.length>1);
  assert.deepEqual(Buffer.concat(chunks.map(c=>Buffer.from(c,'base64'))),buffer);
});

test('compiled renderer exits without side effects for unsupported windows', () => {
  const {script,version}=compileRuntimeBundle();
  assert.equal(compileRuntimeBundle({accent:'amber',uiFont:'name $$ $&'}).version,version);
  assert.ok(!script.includes('data-testid='));
  for (const [kind,search,protocol] of [['extension','','app:'],['avatar','','app:'],['pet','','app:'],['electron','?initialRoute=/avatar-overlay','app:'],['electron','','https:']]) {
    const window={};window.top=window;
    vm.runInNewContext(script,{window,document:{documentElement:{dataset:{codexWindowType:kind}}},location:{protocol,host:'-',pathname:'/index.html',search},URLSearchParams});
    assert.deepEqual(Object.keys(window),['top']);
  }
});

test('the local rig, gallery, and motion presets stay in sync with desktop settings', () => {
  const read=file=>fs.readFileSync(new URL('../src/runtime/optics/'+file+'.js',import.meta.url),'utf8');
  const context=vm.createContext({window:{},performance});
  vm.runInContext(read('rig')+'\n'+read('spring'),context);
  assert.deepEqual([...vm.runInContext('mascotRig.HABITAT_MODES',context)],HABITATS.slice(1));
  const spring=vm.runInContext('springLinear("snappy")',context);
  assert.equal(spring.samples[0],0);
  assert.equal(spring.samples.at(-1),1);
  assert.ok(spring.durationMs>0);
  const scenes=fs.readFileSync(new URL('../src/runtime/scenes.js',import.meta.url),'utf8');
  assert.deepEqual([...vm.runInContext(scenes+'\nObject.keys(landscapePalettes)',context)],SCENES);
});

test('existing setups pick up glass, wallpaper colors and task reactions with independent opt-outs',()=>{
  const older=normalizeConfig({accent:'iris',mascot:{species:'dragon',group:'solo'}});
  assert.equal(older.accent,'iris');
  assert.equal(older.mascot.group,'solo');
  assert.equal(older.autoTint && older.liquidGlass && older.mascot.taskReactions,true);
  const off=normalizeConfig({autoTint:false,liquidGlass:false,glassStrength:200,mascot:{taskReactions:false}});
  assert.deepEqual([off.autoTint,off.liquidGlass,off.mascot.taskReactions,off.glassStrength],[false,false,false,100]);
  assert.equal(normalizeConfig({glassStrength:-8}).glassStrength,0);
});

test('wallpaper colors handle transparent, neutral, cold and warm media at both contrasts',()=>{
  const src=fs.readFileSync(new URL('../src/runtime/optics/color.js',import.meta.url),'utf8');
  const palette=vm.runInNewContext(src+'\nderiveWallpaperPalette');
  const channels=hex=>hex.slice(1).match(/../g).map(x=>parseInt(x,16));
  const lum=hex=>channels(hex).reduce((v,n,i)=>{
    const s=n/255;
    return v+[.2126,.7152,.0722][i]*(s<=.04045?s/12.92:((s+.055)/1.055)**2.4);
  },0);
  for(const light of [true,false]) {
    for(const sample of [[],[0,0,0,0],[230,230,230,255],[11,255,90,255],[255,100,20,255],[70,35,240,255]]){
      const tones=palette(sample,light);
      assert.equal(tones.length,4);
      for(const v of tones) assert.match(v,/^#[a-f0-9]{6}$/);
      for(const v of tones.slice(1,3)) {
        const y=lum(v), bg=lum(light?'#f4f7fb':'#18191e');
        assert.ok((Math.max(y,bg)+.05)/(Math.min(y,bg)+.05)>4.5);
      }
    }
    const [r,,b]=channels(palette([20,120,220,255],light)[1]);
    assert.ok(b>r);
    assert.deepEqual(palette([10,120,240,0,220,100,20,255],light),palette([220,100,20,255],light));
  }
});

test('performance preferences are opt-in and independent of saved optical settings',()=>{
  const before=normalizeConfig({liquidGlass:true,glassStrength:75,ripple:'all',motionLevel:'ultra'});
  assert.equal(before.performanceMode,false);
  assert.equal(before.reduceCodexMotion,false);
  assert.equal(normalizeConfig({performanceMode:'0',reduceCodexMotion:'false'}).performanceMode,false);
  for(const enabled of [{performanceMode:true},{reduceCodexMotion:true},{performanceMode:true,reduceCodexMotion:true}]){
    const next=normalizeConfig({...before,...enabled});
    assert.deepEqual(next,{...before,...enabled});
    assert.deepEqual(normalizeConfig({...next,performanceMode:false,reduceCodexMotion:false}),before);
  }
});

test('repeated daemon polls reuse only a matching runtime and settings snapshot',()=>{
  const defaults=compileRuntimeBundle();
  const repeat=compileRuntimeBundle(createDefaultConfig());
  assert.equal(defaults.version,repeat.version);
  assert.equal(defaults.script,repeat.script);
  const changed=compileRuntimeBundle({performanceMode:true});
  assert.equal(changed.version,defaults.version);
  assert.ok(changed.script!==defaults.script && changed.script.includes('"performanceMode":true'));
  assert.equal(compileRuntimeBundle().script,defaults.script);
});

test('each rendering and feedback setting survives an independent restart',t=>{
  const home=isolated(t);
  const keys=['adaptiveFps','longChat','deepSleep','highRefresh','freezeOnScroll','blurSaver','inputPriority','onDemand','smartVideo','nativeExport','taskFlow','taskIsland','petWorkbench'];
  updateConfigPatch({accent:'amber',mascot:{species:'dragon'},reduceCodexMotion:true},home);
  for (const key of keys) {
    assert.equal(readConfig(home)[key],true);
    updateConfigPatch({[key]:false},home);
    const cfg=readConfig(home);
    assert.equal(cfg.accent,'amber');assert.equal(cfg.mascot.species,'dragon');
    assert.equal(cfg.reduceCodexMotion,true);
    for(const name of keys)assert.equal(cfg[name],name!==key);
    updateConfigPatch({[key]:true},home);
  }
});

test('display pacing tracks high refresh signals, sheds work under load and recovers',()=>{
  const src=fs.readFileSync(new URL('../src/runtime/scheduling.js',import.meta.url),'utf8');
  const config={adaptiveFps:true,highRefresh:true};
  const pace=vm.runInNewContext(src+'\ncreateFramePacer()',{config,motion:()=> 'ultra'});
  let now=0;
  function frames(hz,n,slow=false){
    for(let i=0;i<n;i++){
      now+=1000/hz*(slow && i%3===0?3:1);
      pace.gap(now);
      pace.gap(now,'sky'); // Multiple callbacks in one display frame count once.
    }
  }
  for(const rate of [60,90,120,144,165,240]){
    pace.reset();frames(rate,75);
    assert.equal(pace.stats().hz,rate);
    assert.equal(pace.stats().tier,0);
    assert.ok(pace.gap(now)<=1000/rate);
    if(rate>=100)assert.ok(pace.gap(now,'sky')>1000/rate);
  }
  pace.reset();frames(144,60);frames(144,80,true);
  assert.equal(pace.stats().tier,2);
  assert.ok(pace.gap(now)>30);
  config.adaptiveFps=false;
  assert.ok(pace.gap(now)<7);
  config.adaptiveFps=true;
  frames(144,210);assert.equal(pace.stats().tier,0);
  now+=5500;pace.gap(now);
  assert.equal(pace.stats().tier,0);
  config.highRefresh=false;
  assert.ok(pace.gap(now)>16);
  config.adaptiveFps=false;assert.equal(pace.gap(now),16);
});

test('Dot and titlebar preferences, custom team and winter selections survive independent switches',t=>{
  const home=fs.mkdtempSync(path.join(os.tmpdir(),'prism-stage-'));
  t.after(()=>fs.rmSync(home,{recursive:true,force:true}));
  const old=normalizeConfig({mascot:{group:'pair',species:'dragon',winter:true}});
  assert.equal(old.mascot.customTeam,false);
  assert.equal(old.mascot.snow,true);
  assert.equal(old.mascot.group,'pair');
  updateConfigPatch({dotBackground:false,immersiveTitle:true,titleStyle:'mist',
    mascot:{customTeam:true,lineup:['dragon','cat','whale','cat','bad'],winter:true,snow:false,winterPets:['cat','whale','whale']}},home);
  const one=readConfig(home);
  assert.deepEqual(one.mascot.lineup,['dragon','cat','whale']);
  assert.deepEqual(one.mascot.winterPets,['cat','whale']);
  assert.equal(one.mascot.snow,false);
  updateConfigPatch({dotBackground:true,immersiveTitle:false,mascot:{customTeam:false,winter:false,snow:true}},home);
  const two=readConfig(home);
  assert.deepEqual([two.dotBackground,two.immersiveTitle,two.titleStyle],[true,false,'mist']);
  assert.deepEqual(two.mascot.lineup,one.mascot.lineup);
  assert.deepEqual(two.mascot.winterPets,one.mascot.winterPets);
  assert.equal(two.mascot.snow,true);
  assert.equal(normalizeConfig({mascot:{lineup:[],customTeam:true}}).mascot.lineup.length,1);
  assert.equal(normalizeConfig({titleStyle:'weird'}).titleStyle,'veil');
  assert.deepEqual(normalizeConfig({mascot:{winter:true,winterPets:['unknown']}}).mascot.winterPets,
    createDefaultConfig().mascot.winterPets);
});

test('all four winter sprites follow poses, preserve eyes, use real palette keys and reuse layers',()=>{
  const files=['winter','rig'].map(f=>fs.readFileSync(new URL('../src/runtime/optics/'+f+'.js',import.meta.url),'utf8'));
  const art=vm.runInNewContext(files.join('\n')+'\nmascotRig.mascotArt',{window:{},performance});
  for(const kind of ['cat','clawd','whale','dragon']){
    for(const pose of ['idle','sleep','walk','taskLab','happy','typing','peek','flat']){
      const base=art.buildClipLayers(kind,pose,0,{winter:false});
      const warm=art.buildClipLayers(kind,pose,0,{winter:true});
      const extra=warm.filter(part=>!base.includes(part));
      if(pose==='idle'){
        assert.ok(extra.length>=2,kind);
        const again=art.buildClipLayers(kind,pose,0,{winter:true});
        assert.ok(extra.every(part=>again.includes(part)));
      }
      for(const part of extra)for(const row of part.rows)for(const ch of row)if(ch!=='.')assert.ok(art.PALETTES[kind][ch],ch);
      const eye=base.find(f=>f.rows.some(r=>r.includes('o')));
      if(eye)assert.ok(warm.includes(eye));
    }
  }
});
