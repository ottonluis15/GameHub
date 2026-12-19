const test=require("node:test"),assert=require("node:assert/strict");
const path=require("node:path"),os=require("node:os"),fs=require("node:fs/promises");
const {randomUUID}=require("node:crypto");
const external=[],electronPath=require.resolve("electron");
require.cache[electronPath]={id:electronPath,loaded:true,exports:{
  safeStorage:{isEncryptionAvailable:()=>false},shell:{openExternal:async uri=>external.push(uri)},
  dialog:{},net:{isOnline:()=>false},Notification:{isSupported:()=>false}
}};
const scan=require("../main/scanner");
const {createStore}=require("../main/store"),{migrate,mergeLibrary}=require("../main/librarySync");
const {libraryActions}=require("../main/libraryActions"),{integrations}=require("../main/integrations");
const {transfer}=require("../main/transfer");
async function harness(t) {
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),"gh-integration-"));t.after(()=>fs.rm(dir,{recursive:true,force:true}));
  const store=createStore(dir);await store.ready;
  const routes=new Map(),events=[];
  const ctx={dir,store,handle:(key,n,fn)=>routes.set(key,fn),emit:(type,data)=>events.push({type,data}),
    gameById:id=>{const g=store.games().find(g=>g.id===id);if(!g)throw Error("ID inválido.");return g;},
    queueCovers:()=>{},enricher:{status:()=>({}),plan(){},pause(){}},window:()=>null,steam:{}};
  libraryActions(ctx);const sync=integrations(ctx);t.after(sync.close);
  return {dir,store,events,call:(name,...args)=>routes.get(name)(...args)};
}
test("sincronização Steam por IPC mescla instalado, mantém id e libera o lock ao cancelar",async t=>{
  const h=await harness(t),profile="76561198000000001";
  await h.call("integrations:steam:save-credentials",profile,"e".repeat(32),true);
  let requests=0;
  t.mock.method(global,"fetch",async()=>{requests++;return {ok:true,json:async()=>({response:{games:[
    {appid:1,name:"Um",playtime_forever:31},{appid:2,name:"Dois",playtime_forever:0}]}})};});
  t.mock.method(scan,"steam",async()=>[{name:"Um",source:"Steam",installed:true,steamAppId:1,exe:"C:\\Um.exe"}]);
  const [one,two]=await Promise.all([h.call("integrations:steam:sync"),h.call("integrations:steam:sync")]);
  assert.equal(requests,1);assert.deepEqual(one,two);assert.equal(one.added,2);
  const [installed,remote]=h.store.games();assert(installed.installed);assert.equal(installed.playState,"played");assert(!remote.installed);
  await h.call("library:update-game",installed.id,"state","unplayed");
  await h.call("library:update-game",installed.id,"tags",["Coop"]);
  const again=await h.call("integrations:steam:sync");assert.equal(again.existing,2);assert.equal(h.store.games()[0].id,installed.id);
  assert.equal(h.store.games()[0].playState,"unplayed");assert.deepEqual(h.store.games()[0].userTags,["Coop"]);
  const pending=h.call("integrations:steam:sync");h.call("integrations:cancel","Steam");await assert.rejects(pending,/cancelada/);
  await h.call("library:install",remote.id);await h.call("library:launch",installed.id);
  assert.deepEqual(external.slice(-2),["steam://install/2","steam://rungameid/1"]);
  assert(h.store.games()[0].lastLaunchedAt>0);assert.equal(h.store.games()[1].lastLaunchedAt,0);
  assert.equal(JSON.stringify(await h.call("integrations:steam:status")).includes("eeeeeeee"),false);
  await h.call("integrations:steam:clear");assert.equal(h.store.games().length,2);assert(!h.call("integrations:steam:status").hasKey);
});
test("Epic monta o URI no main; histórico e presets sobrevivem à reabertura",async t=>{
  const h=await harness(t),id=randomUUID();
  await h.store.gamesChange(list=>list.push(migrate({id,name:"Epic teste",source:"Epic",installed:true,epicAppName:"APP",epicCatalogItemId:"CAT",epicNamespace:"NS"})));
  await h.call("library:launch",id);assert.equal(external.at(-1),"com.epicgames.launcher://apps/NS%3ACAT%3AAPP?action=launch&silent=true");
  await assert.rejects(h.call("library:launch","steam://install/1"));
  for(let i=0;i<22;i++)await h.call("roulette:add-history",id);
  const filters={source:"Epic",tags:["Ação"],mode:"all",onlyInstalled:false,includePlayed:false,noRepeat:true};
  await h.call("roulette:presets-save",null,"Coop",filters);
  const reopened=createStore(h.dir);await reopened.ready;assert.equal(reopened.roulette().history.length,20);
  assert.deepEqual(reopened.roulette().presets[0].filters,filters);
  assert.throws(()=>h.call("roulette:presets-save",null,"Inválido",{...filters,source:"exe"}));
});
test("as transferências continuam isoladas da conta e recusam o tipo trocado",async t=>{
  const h=await harness(t),file=path.join(h.dir,"export.json");
  await h.store.settingsChange(s=>{s.steamCipher="TESTE-CONFIDENCIAL";});
  await h.store.wishlistChange(list=>list.push({id:randomUUID(),name:"Teste",steamAppId:null,cover:"",links:[],addedAt:new Date().toISOString()}));
  const dlg={showSaveDialog:async()=>({filePath:file}),showOpenDialog:async()=>({filePaths:[file]})};
  const wish=transfer(h.dir,h.store,dlg,()=>null),review=transfer(h.dir,h.store,dlg,()=>null,"reviews");
  await wish.exportList();assert(!(await fs.readFile(file,"utf8")).includes("TESTE-CONFIDENCIAL"));
  await assert.rejects(review.importList("replace"),/wishlist/);
});
test("3000 jogos e segunda sincronização conservam identidade e contagem",()=>{
  const rows=Array.from({length:3000},(_,i)=>({id:randomUUID(),source:"Steam",steamAppId:i+1,name:"Jogo "+i,installed:false}));
  const a=mergeLibrary([],rows,{at:1}),b=mergeLibrary(a.games,rows,{at:2});assert.equal(a.added,3000);assert.equal(b.existing,3000);assert.equal(b.updated,0);
});
test("sincronização Epic EGL v2 via IPC importa instalados e biblioteca sem Legendary e preserva edições",async t=>{
  const epicMod=require("../main/integrations/epic");
  const h=await harness(t);
  t.mock.method(epicMod,"resolveV2Dir",async()=>h.dir);
  t.mock.method(epicMod,"detect",async()=>null);
  t.mock.method(scan,"epic",async()=>[{source:"Epic",name:"Jogo Instalado",installed:true,exe:"C:\\Games\\One.exe",
    epicAppName:"app1",epicNamespace:"ns1",epicCatalogItemId:"it1",storeCover:"https://cdn.test/1.jpg",playtimeMinutes:45,lastPlayedAt:1700000000000}]);
  t.mock.method(epicMod,"v2Library",async()=>({found:true,hasLibrary:true,invalid:0,games:[
    {source:"Epic",name:"Jogo Instalado",installed:false,epicAppName:"app1",epicNamespace:"ns1",epicCatalogItemId:"it1",
      storeCover:"https://cdn.test/1.jpg",playtimeMinutes:45,lastPlayedAt:1700000000000},
    {source:"Epic",name:"Jogo Nuvem",installed:false,epicAppName:"app2",epicNamespace:"ns2",epicCatalogItemId:"it2",
      storeCover:"https://cdn.test/2.jpg",playtimeMinutes:10}
  ]}));
  t.mock.method(epicMod,"v2Status",async()=>({found:true,hasLibrary:true,libraryCount:2,installedCount:1}));
  const st=await h.call("integrations:epic:status");
  assert.deepEqual(st.launcher,{found:true,hasLibrary:true,libraryCount:2,installedCount:1});
  assert.equal(st.found,false);
  const first=await h.call("integrations:epic:sync");
  assert.equal(first.added,2);
  const inst=h.store.games().find(g=>g.epicAppName==="app1");
  const cloud=h.store.games().find(g=>g.epicAppName==="app2");
  assert(inst.installed);assert.equal(inst.playState,"played");assert.equal(inst.storeCover,"https://cdn.test/1.jpg");assert.equal(inst.lastPlayedAt,1700000000000);
  assert(!cloud.installed);assert.equal(cloud.playState,"unplayed");
  await h.call("library:update-game",inst.id,"tags",["Favorito"]);
  t.mock.method(scan,"epic",async()=>[]);
  await h.call("integrations:epic:sync");
  const after=h.store.games().find(g=>g.epicAppName==="app1");
  assert.equal(after.id,inst.id);assert(!after.installed);assert.deepEqual(after.userTags,["Favorito"]);
});
test("sincronização Epic cai para Legendary quando EGL v2 não tem library-cache.json",async t=>{
  const epicMod=require("../main/integrations/epic");
  const h=await harness(t);
  t.mock.method(epicMod,"resolveV2Dir",async()=>h.dir);
  t.mock.method(epicMod,"v2Library",async()=>({found:true,hasLibrary:false,games:[],invalid:0}));
  t.mock.method(epicMod,"detect",async()=>"C:\\Tools\\legendary.exe");
  t.mock.method(epicMod,"status",async()=>({found:true,version:"0.20.34",authenticated:true}));
  t.mock.method(epicMod,"library",async()=>({invalid:0,games:[
    {source:"Epic",name:"Jogo Legendary",installed:false,epicAppName:"leg1",epicNamespace:"ns",epicCatalogItemId:"cat"}
  ]}));
  t.mock.method(scan,"epic",async()=>[]);
  const res=await h.call("integrations:epic:sync");
  assert.equal(res.added,1);
  assert.equal(h.store.games()[0].name,"Jogo Legendary");
});
