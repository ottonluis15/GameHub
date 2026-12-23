const test=require("node:test"),assert=require("node:assert/strict");
const {randomUUID}=require("node:crypto");
const {mkdtemp,readFile,readdir,writeFile,rm}=require("node:fs/promises");
const path=require("node:path"),os=require("node:os");
const rules=require("../shared/roulette");
const {migrate,mergeLibrary}=require("../main/librarySync");
const {tags}=require("../main/libraryActions");
const {confident}=require("../main/genreEnricher");
const {manifest,parseList,parseInstallations,parseV2Library,v2Installed,v2Library,v2Status}=require("../main/integrations/epic");
const {parseProfile,sanitize,owned}=require("../main/integrations/steamLibrary");
const {createStore}=require("../main/store");
const {secrets}=require("../main/secrets");
const {artworkURL,publicImageURL,isPrivateIP,assertPublicHost}=require("../main/artwork");
const game=(fields={})=>migrate({id:randomUUID(),name:"Água",source:"Steam",...fields});
async function profile(t){
  const dir=await mkdtemp(path.join(os.tmpdir(),"gamehub-test-"));
  t.after(()=>rm(dir,{recursive:true,force:true}));return dir;
}
test("normalização e limites preservam a primeira grafia da tag",()=>{
  assert.equal(rules.normalize("  AÇÃO   RÁPIDA "),"acao rapida");
  assert.deepEqual(tags([" Ação ","ACAO","RPG"]),["Ação","RPG"]);
  assert.throws(()=>tags(["a".repeat(31)]));assert.throws(()=>tags(Array(21).fill("rpg")));
});
test("migração protege nomes e capas antigos, inclusive registros sem exe",()=>{
  const g=game({steamId:"17",cover:"capa",lastPlayed:112,exe:""});
  assert.equal(g.steamAppId,17);assert.equal(g.lastLaunchedAt,112);assert(!g.installed);
  assert.deepEqual(g.userEdited,{name:true,cover:true});
});
test("mesclagem pura, estável, preserva as edições e combina conta e instalação",()=>{
  const original=game({steamAppId:10,exe:"C:/PC/Game.exe",cover:"minha",userTags:["Coop"],
    playStateSource:"manual",playState:"unplayed",rouletteOverride:"include"});
  const old=[original,game({source:"GOG"})];
  const rows=[{id:randomUUID(),source:"Steam",steamAppId:10,installed:false,name:"Loja",playtimeMinutes:170,cover:"remota"},
    {id:randomUUID(),source:"Steam",steamAppId:10,installed:true,exe:"D:/Game.exe",name:"Loja"}];
  const snap=structuredClone(old);
  for(const order of [rows,[...rows].reverse()]){
    const result=mergeLibrary(old,order,{at:12,source:"Steam",installedSnapshot:true});
    assert.deepEqual(old,snap);assert.equal(result.games.length,2);assert.equal(result.updated,1);
    const g=result.games[0];assert.equal(g.id,original.id);assert(g.installed);assert.equal(g.name,"Água");
    assert.equal(g.cover,"minha");assert.equal(g.exe,"D:/Game.exe");assert.equal(g.playtimeMinutes,170);
    assert.deepEqual(g.userTags,["Coop"]);assert.equal(g.playStateSource,"manual");assert.equal(g.rouletteOverride,"include");
    const repeat=mergeLibrary(result.games,order,{at:15,source:"Steam",installedSnapshot:true});
    assert.deepEqual([repeat.added,repeat.updated,repeat.existing],[0,0,1]);
    assert.equal(mergeLibrary(repeat.games,[],{source:"Steam",installedSnapshot:true}).games[0].installed,false);
  }
});
test("identidades Epic/GOG, caminhos e nomes normalizados e IDs distintos",()=>{
  for(const [source,fields] of [["Epic",{epicAppName:"abc"}],["GOG",{gogGameId:"34"}],["manual",{exe:"C:/TESTE/a.exe"}],["manual",{}]]){
    const g=game({source,...fields}),row={...fields,source,id:randomUUID(),name:"agua",installed:true};
    if(row.exe){row.exe="c:\\teste\\A.EXE";row.name="Outro";}
    assert.equal(mergeLibrary([g],[row]).games.length,1);
  }
  const g=game({steamAppId:11});assert.equal(mergeLibrary([g],[{...g,id:randomUUID(),steamAppId:12}]).added,1);
});
test("roleta considera horas, lançamento e os três vínculos de avaliação",()=>{
  const g=game({steamAppId:10});
  const state=(game,reviews=[])=>rules.playState(game,rules.reviewsIndex(reviews),30);
  assert.equal(state(g),"unplayed");assert.equal(state({...g,playtimeMinutes:29}),"unplayed");
  assert.equal(state({...g,playtimeMinutes:30}),"played");assert.equal(state({...g,lastLaunchedAt:1}),"played");
  for(const status of ["playing","finished","dropped"])for(const key of [{name:"agua"},{libraryGameId:g.id},{steamAppId:10}])
    assert.equal(state(g,[{status,...key}]),"played");
  assert.equal(state({...g,playStateSource:"manual",playtimeMinutes:42}),"unplayed");
});
test("elegibilidade, tags qualquer/todas, históricos e overrides reversíveis",()=>{
  const g=game({installed:false,genres:["Ação"],tags:["Solo"],userTags:["Curto"]});
  assert(rules.eligible(g));assert(!rules.eligible(g,{onlyInstalled:true}));assert(!rules.eligible({...g,hidden:true,installed:true},{onlyInstalled:true}));
  assert(rules.eligible(g,{tags:["acao","RPG"],mode:"any"}));assert(!rules.eligible(g,{tags:["acao","RPG"],mode:"all"}));
  assert(rules.eligible(g,{tags:["SOLO","curto"],mode:"all"}));assert(!rules.eligible(g,{source:"Epic"}));
  assert(!rules.eligible(g,{},new Set([g.id])));assert(rules.eligible(g,{noRepeat:false},new Set([g.id])));
  assert(!rules.eligible({...g,playState:"played"}));assert(rules.eligible({...g,playState:"played",rouletteOverride:"include"}));
  assert(rules.eligible({...g,playState:"played"},{includePlayed:true}));assert(!rules.eligible({...g,rouletteOverride:"exclude"},{includePlayed:true}));
  assert.equal(rules.override(g,true),null);assert.equal(rules.override(g,false),"exclude");
  assert.equal(rules.override({...g,playState:"played"},true),"include");
});
test("sorteio rejeita o intervalo excedente e inclui o vencedor exatamente uma vez",()=>{
  const words=[0xffffffff,5];assert.equal(rules.randomIndex(3,a=>{a[0]=words.shift();}),2);assert.equal(words.length,0);
  assert.throws(()=>rules.draw([]));assert.equal(rules.draw(["único"]).winner,"único");
  const pool=Array.from({length:3000},(_,i)=>i);
  for(let n=0;n<50;n++){const {winner,slices,target}=rules.draw(pool);assert.equal(slices.length,24);
    assert.equal(new Set(slices).size,24);assert.equal(slices[target],winner);assert(pool.includes(winner));}
});
test("SteamID, vanity e sanitização de chaves",()=>{
  const id="76561198000000001";assert.deepEqual(parseProfile(id),{id});assert.deepEqual(parseProfile("https://steamcommunity.com/profiles/"+id+"/"),{id});
  assert.deepEqual(parseProfile("https://steamcommunity.com/id/abc-42"),{vanity:"abc-42"});
  for(const p of ["http://steamcommunity.com/id/test","https://example.org/id/abc","https://steamcommunity.com/id/a?key=x","100",123])assert.throws(()=>parseProfile(p));
  assert.equal(sanitize("https://teste/?foo=a&KEY=abc#fim"),"https://teste/?foo=a&KEY=[oculta]#fim");
});
test("Steam resolve vanity, interpreta minutos e segundos e explica perfil privado",async t=>{
  const id="76561198000000001",payload=[{success:1,steamid:id},{games:[{appid:10,name:"Um",playtime_forever:40,rtime_last_played:2}]},{}];
  t.mock.method(global,"fetch",async url=>{assert.equal(url.hostname,"api.steampowered.com");return {ok:true,json:async()=>({response:payload.shift()})};});
  const [g]=await owned("teste","https://steamcommunity.com/id/teste");assert.equal(g.playtimeMinutes,40);assert.equal(g.lastPlayedAt,2000);
  await assert.rejects(owned("teste",id),/privacidade/);
});
test("manifestos e listagens Legendary pulam DLCs e entradas malformadas",()=>{
  const raw={DisplayName:"Jogo",AppName:"app",InstallLocation:"C:\\Jogos",LaunchExecutable:"bin/jogo.exe",CatalogNamespace:"ns",CatalogItemId:"id"};
  assert.equal(manifest(raw).exe,"C:\\Jogos\\bin\\jogo.exe");
  for(const bad of [{bIsIncompleteInstall:true},{MainGameAppName:"outro"},{LaunchExecutable:"../fora.exe"},{AppName:"bad:uri"}])assert.equal(manifest({...raw,...bad}),null);
  const result=parseList({games:[null,{app_name:"app",app_title:"Jogo",metadata:{keyImages:[{type:"Thumbnail",url:"https://img/t"},{type:"DieselGameBoxTall",url:"https://img/v"}]}}]});
  assert.equal(result.invalid,1);assert.equal(result.games[0].storeCover,"https://img/v");assert(!result.games[0].installed);assert.throws(()=>parseList("erro"));
});
test("vínculo automático exige candidato inequívoco e capas respeitam a origem",()=>{
  assert.equal(confident("Ação",[{id:1,name:"Acao",rank:1}]).id,1);
  assert.equal(confident("Ação",[{name:"a",rank:.98},{name:"b",rank:.96}]),null);
  assert.throws(()=>artworkURL("https://qualquer.test/capa"));assert.equal(artworkURL("https://imagem.test/a",{legendary:u=>u.endsWith("/a")}),"https://imagem.test/a");
  assert.equal(artworkURL("https://cdn2.steamgriddb.com/grid/abc.png"),"https://cdn2.steamgriddb.com/grid/abc.png");
  assert.equal(artworkURL("https://cdn.steamgriddb.com/grid/abc.jpg"),"https://cdn.steamgriddb.com/grid/abc.jpg");
  assert.throws(()=>artworkURL("http://cdn2.steamgriddb.com/grid/abc.png"));
  assert.throws(()=>artworkURL("https://www.steamgriddb.com/api/v2/grids/game/1"));
  assert.equal(artworkURL("https://www.steamgriddb.com/api/v2/grids/game/1",{gridKey:true}),"https://www.steamgriddb.com/api/v2/grids/game/1");
  assert.equal(artworkURL("https://shared.steamstatic.com/store_item_assets/steam/apps/499170/header.jpg"),"https://shared.steamstatic.com/store_item_assets/steam/apps/499170/header.jpg");
  assert.equal(artworkURL("http://shared.akamai.steamstatic.com/a.jpg"),"https://shared.akamai.steamstatic.com/a.jpg");
});
test("SteamGridDB baixa capa via cdn2 e serve de fallback quando steamId não tem capa na Steam",async t=>{
  const {createCovers,cached}=require("../main/covers");
  const dir=await profile(t);
  const png=Buffer.from("89504e470d0a1a0a0000000d49484452","hex");
  const makeResp=(body,ok=true)=>({ok,status:ok?200:404,headers:new Headers(),json:async()=>body,body:(async function*(){yield png;})()});
  const calls=[];
  t.mock.method(global,"fetch",async url=>{
    calls.push(String(url));
    if(url.startsWith("https://shared.steamstatic.com/"))return makeResp({},false);
    if(url.startsWith("https://www.steamgriddb.com/api/v2/search/autocomplete/"))return makeResp({data:[{id:42,name:"Portal"}]});
    if(url.startsWith("https://www.steamgriddb.com/api/v2/grids/game/42"))return makeResp({data:[{url:"https://cdn2.steamgriddb.com/grid/portal.png"}]});
    if(url.startsWith("https://www.steamgriddb.com/api/v2/grids/steam/620"))return makeResp({data:[{url:"https://cdn2.steamgriddb.com/grid/portal-steam.png"}]});
    if(url.startsWith("https://cdn2.steamgriddb.com/grid/"))return makeResp({});
    return makeResp({},false);
  });
  const covers=createCovers(dir,()=>"sgdb-key",()=>false,async()=>[]);
  const byName=await covers.search("Portal");
  assert.match(byName,cached);
  assert(byName.endsWith(".png"));
  assert(calls.some(u=>u==="https://cdn2.steamgriddb.com/grid/portal.png"));
  calls.length=0;
  const bySteam=await covers.search("Portal",[],620);
  assert.match(bySteam,cached);
  assert(calls.some(u=>u.startsWith("https://www.steamgriddb.com/api/v2/grids/steam/620")));
  assert(calls.some(u=>u==="https://cdn2.steamgriddb.com/grid/portal-steam.png"));
  assert(!calls.some(u=>u.includes("search/autocomplete/")));
});
test("publicImageURL, isPrivateIP e assertPublicHost bloqueiam endereços privados e inseguros",async()=>{
  assert.equal(publicImageURL("https://example.org/cover.jpg"),"https://example.org/cover.jpg");
  assert.equal(publicImageURL("http://example.org/cover.png"),"http://example.org/cover.png");
  for(const ip of ["127.0.0.1","10.0.0.1","192.168.1.1","169.254.169.254","172.16.0.1","::1","fc00::1","fe80::1","::ffff:127.0.0.1"]){
    assert.equal(isPrivateIP(ip),true,ip);
  }
  assert.equal(isPrivateIP("93.184.216.34"),false);
  for(const bad of [
    "http://localhost/a.png","https://127.0.0.1/a.png","https://10.0.0.1/a.png","https://192.168.1.1/a.png",
    "https://169.254.169.254/latest/meta-data","https://172.16.0.1/a.png","https://[::1]/a.png",
    "https://[fc00::1]/a.png","https://[fe80::1]/a.png","https://[::ffff:127.0.0.1]/a.png",
    "https://example.org:8080/a.png","https://user:pass@example.org/a.png"
  ]) assert.throws(()=>publicImageURL(bad),bad);
  await assert.rejects(assertPublicHost("priv.example",async()=>[{address:"127.0.0.1"}]));
  await assert.doesNotReject(assertPublicHost("pub.example",async()=>[{address:"93.184.216.34"}]));
});
test("covers descobre capa Steam com hash via IStoreBrowseService e aceita URL customizada pública",async t=>{
  const {createCovers,cached}=require("../main/covers");
  const dir=await profile(t);
  const jpg=Buffer.from([0xff,0xd8,0xff,0xe0,0x00,0x10]);
  const png=Buffer.from("89504e470d0a1a0a0000000d49484452","hex");
  const makeResp=(body,bytes,ok=true)=>({ok,status:ok?200:404,headers:new Headers(),json:async()=>body,body:(async function*(){yield bytes;})()});
  const hashedUrl="https://shared.steamstatic.com/store_item_assets/steam/apps/499170/e061e66565700812fd6e4ac87fe32cc6a4683827/library_capsule_2x.jpg?t=1797353099";
  t.mock.method(global,"fetch",async url=>{
    const href=String(url);
    if(href.startsWith("https://api.steampowered.com/IStoreBrowseService/GetItems/v1/")){
      return makeResp({response:{store_items:[{assets:{
        asset_url_format:"steam/apps/499170/${FILENAME}?t=1797353099",
        library_capsule_2x:"e061e66565700812fd6e4ac87fe32cc6a4683827/library_capsule_2x.jpg"
      }}]}},jpg);
    }
    if(href===hashedUrl)return makeResp({},jpg);
    if(href==="https://imagens.exemplo.test/capa.png")return makeResp({},png);
    return makeResp({},jpg,false);
  });
  let resolved="93.184.216.34";
  const covers=createCovers(dir,()=>"",()=>false,async()=>[],async()=>[{address:resolved}]);
  const steamCover=await covers.search("Order of the Sinking Star",[],499170);
  assert.match(steamCover,cached);assert(steamCover.endsWith(".jpg"));
  await assert.rejects(covers.download("https://imagens.exemplo.test/capa.png"));
  const custom=await covers.download("https://imagens.exemplo.test/capa.png",{allowCustom:true});
  assert.match(custom,cached);assert(custom.endsWith(".png"));
  resolved="127.0.0.1";
  await assert.rejects(covers.download("https://imagens.exemplo.test/capa.png",{allowCustom:true}));
});
test("persistência reavalia jogado e preserva o manual após reabrir",async t=>{
  const dir=await profile(t),s=createStore(dir);await s.ready;
  const g=game();await s.gamesChange(list=>list.push(g));
  const review={id:randomUUID(),name:g.name,cover:"",steamAppId:null,status:"playing",rating:null,review:""};
  await s.reviewsChange(list=>list.push(review));assert.equal(s.games()[0].playState,"played");
  await s.gamesChange(list=>Object.assign(list[0],{playState:"unplayed",playStateSource:"manual"}));
  const reopened=createStore(dir);await reopened.ready;assert.equal(reopened.games()[0].playState,"unplayed");
});
test("chave só na sessão sem criptografia e ausência de chave em backups",async t=>{
  const dir=await profile(t),s=createStore(dir);await s.ready;
  let available=false;
  const crypto={isEncryptionAvailable:()=>available,encryptString:()=>Buffer.from("cifrado"),decryptString:b=>{if(b.toString()==="cifrado")return "a".repeat(32);throw Error();}};
  const vault=secrets(s,crypto),key="a".repeat(32),id="76561198000000001";
  assert.equal(await vault.save(id,key,true),false);assert.equal(vault.key(),key);
  const file=path.join(dir,"settings.json");assert(!(await readFile(file,"utf8")).includes(key));
  available=true;await vault.save(id,"",false);const disk=await readFile(file,"utf8");assert(!disk.includes(key));
  assert.equal(secrets(s,crypto).key(),key);
  await writeFile(file,disk+"{");const reopened=createStore(dir);await reopened.ready;
  const bak=(await readdir(dir)).find(f=>f.endsWith(".bak"));assert(bak);assert(!(await readFile(path.join(dir,bak),"utf8")).includes(s.settings().steamCipher));
  await vault.clear();assert.equal(vault.key(),"");
});

test("uma licença Steam também presente na Epic conserva a instalação da outra loja",()=>{
  const epic=game({source:"Epic",epicAppName:"game",steamAppId:7,installed:true,exe:"C:/Epic/Game.exe"});
  const row={id:randomUUID(),name:"Água",source:"Steam",steamAppId:7,installed:false};
  const result=mergeLibrary([epic],[row],{source:"Steam",installedSnapshot:true});
  assert.equal(result.games.length,1);assert(result.games[0].installed);assert.equal(result.games[0].source,"Epic");
  const removed=mergeLibrary(result.games,[],{source:"Epic",installedSnapshot:true});
  assert.equal(removed.games.length,1);assert(!removed.games[0].installed);
});
test("erros HTTP da Steam são legíveis e omitem a chave",async t=>{
  let status=401;const key="f".repeat(32);
  t.mock.method(global,"fetch",async()=>({ok:false,status}));
  for(const [code,message] of [[401,/chave/],[403,/chave/],[429,/limitou/],[503,/indisponível/]]){
    status=code;
    await assert.rejects(owned(key,"76561198000000001"),err=>message.test(err.message) && !err.message.includes(key));
  }
});
test("EGL v2 parseInstallations aplica replay, tombstones e filtra inválidos",()=>{
  const raw="\uFEFF"+[
    JSON.stringify({version:1,entries:6}),
    "linha-corrompida",
    JSON.stringify({installationId:"a",complete:false,dir:"C:\\Games\\A",platform:"Windows",artifactId:"appA"}),
    JSON.stringify({installationId:"a",complete:true,dir:"C:\\Games\\A",platform:"Windows",namespace:"ns",itemId:"itA",artifactId:"appA",launchExecutable:"A.exe"}),
    JSON.stringify({installationId:"b",complete:true,dir:"C:\\Games\\B",platform:"Windows",artifactId:"appB"}),
    JSON.stringify({installationId:"b",removed:true}),
    JSON.stringify({installationId:"c",complete:true,dir:"C:\\Games\\C",platform:"Windows",artifactId:"appC"}),
    JSON.stringify({installationId:"c",removedAt:"2026-12-19T00:00:00Z"}),
    JSON.stringify({installationId:"d",complete:true,dir:"C:\\Games\\D",platform:"Windows",artifactId:"appD"}),
    JSON.stringify({installationId:"d",op:"remove"}),
    JSON.stringify({installationId:"e",complete:true,dir:"C:\\Games\\E",platform:"Windows",artifactId:"appE",parentInstallationId:"a"}),
    JSON.stringify({installationId:"f",complete:true,dir:"C:\\Games\\F",platform:"Mac",artifactId:"appF"}),
    JSON.stringify({installationId:"g",complete:true,dir:"relativa\\G",platform:"Windows",artifactId:"appG"}),
    JSON.stringify({installationId:"h",complete:true,dir:"C:\\Games\\H",platform:"Windows",artifactId:"bad:id"})
  ].join("\r\n");
  const rows=parseInstallations(raw);
  assert.deepEqual(rows.map(r=>r.artifactId),["appA"]);
});
test("EGL v2 parseV2Library prioriza título localizado, capas, tempo e filtra DLC/engine/Android",()=>{
  const libraryData={items:[
    null,
    {relationshipId:"ns:it1:app1",appId:{namespaceId:"ns",itemId:"it1",appName:"app1"},recordType:"APPLICATION",owned:true,title:"English Title"},
    {relationshipId:"ns:it2:app2",appId:{namespaceId:"ns",itemId:"it2",appName:"app2"},recordType:"APPLICATION",owned:true,title:"DLC"},
    {relationshipId:"ue:it3:app3",appId:{namespaceId:"ue",itemId:"it3",appName:"app3"},recordType:"APPLICATION",owned:true,title:"UE5"},
    {relationshipId:"ns:it4:app4",appId:{namespaceId:"ns",itemId:"it4",appName:"app4"},recordType:"APPLICATION",owned:true,title:"Mobile"},
    {relationshipId:"ns:it5:app5",appId:{namespaceId:"ns",itemId:"it5",appName:"app5"},recordType:"APPLICATION",owned:true,title:"Engine Cat"},
    {relationshipId:"ns:it6:app6",appId:{namespaceId:"ns",itemId:"it6",appName:"app6"},recordType:"APPLICATION",owned:false,title:"Not Owned"},
    {relationshipId:"ns:it7:bad:id",appId:{namespaceId:"ns",itemId:"it7",appName:"bad:id"},recordType:"APPLICATION",owned:true,title:"Bad"}
  ]};
  const catalogData={items:{
    it1:{item:{title:"Título PT-BR",keyImages:[
      {type:"Thumbnail",url:"https://cdn.test/thumb.jpg"},
      {type:"DieselGameBox",url:"https://cdn.test/wide.jpg"},
      {type:"DieselGameBoxTall",url:"https://cdn.test/tall.jpg"}
    ],releaseInfo:[{platform:["Windows"]}]}},
    it2:{item:{title:"DLC",mainGameItem:{id:"it1"}}},
    it4:{item:{title:"Mobile",releaseInfo:[{platform:["Android"]}]}},
    it5:{item:{title:"Engine Cat",categories:[{path:"engines/ue5"}]}}
  }};
  const playtimeData={items:[{artifactId:"app1",totalTime:2150}]};
  const lastPlayedData={acc1:{"ns:it1:app1":"2026-12-18T22:53:57.000Z"}};
  const res=parseV2Library(libraryData,catalogData,playtimeData,lastPlayedData,"acc1");
  assert.equal(res.invalid,2);
  assert.equal(res.games.length,1);
  assert.deepEqual(res.games[0],{
    name:"Título PT-BR",source:"Epic",epicAppName:"app1",epicNamespace:"ns",epicCatalogItemId:"it1",
    installed:false,storeCover:"https://cdn.test/tall.jpg",playtimeMinutes:35,lastPlayedAt:Date.parse("2026-12-18T22:53:57.000Z")
  });
});
test("EGL v2 v2Installed/v2Library/v2Status leem diretório mock, pulam exe ausente e aceitam fallback",async t=>{
  const fs=require("node:fs/promises");
  const v2Dir=await profile(t);
  const gameDir1=path.join(v2Dir,"Game1"),gameDir2=path.join(v2Dir,"Game2"),gameDir3=path.join(v2Dir,"Game3");
  await fs.mkdir(gameDir1,{recursive:true});await fs.mkdir(gameDir2,{recursive:true});await fs.mkdir(gameDir3,{recursive:true});
  const exe1=path.join(gameDir1,"Game1.exe"),exe2=path.join(gameDir2,"Found.exe");
  await writeFile(exe1,"");await writeFile(exe2,"");
  await fs.mkdir(path.join(v2Dir,"cache","prod","account","acc1"),{recursive:true});
  await writeFile(path.join(v2Dir,"installations.jsonl"),[
    JSON.stringify({version:1,entries:3}),
    JSON.stringify({installationId:"1",complete:true,dir:gameDir1,platform:"Windows",namespace:"ns1",itemId:"it1",artifactId:"app1",launchExecutable:"Game1.exe"}),
    JSON.stringify({installationId:"2",complete:true,dir:gameDir2,platform:"Windows",namespace:"ns2",itemId:"it2",artifactId:"app2",launchExecutable:""}),
    JSON.stringify({installationId:"3",complete:true,dir:gameDir3,platform:"Windows",namespace:"ns3",itemId:"it3",artifactId:"app3",launchExecutable:"Missing.exe"})
  ].join("\n"));
  await writeFile(path.join(v2Dir,"cache","prod","catalog-cache.json"),JSON.stringify({items:{
    it1:{item:{title:"Jogo Um",keyImages:[{type:"DieselGameBoxTall",url:"https://cdn.test/1.jpg"}]}},
    it2:{item:{title:"Jogo Dois"}},
    it3:{item:{title:"Jogo Ausente"}}
  }}));
  await writeFile(path.join(v2Dir,"cache","prod","account","acc1","library-cache.json"),JSON.stringify({cachedAt:100,items:[
    {relationshipId:"ns1:it1:app1",appId:{namespaceId:"ns1",itemId:"it1",appName:"app1"},recordType:"APPLICATION",owned:true,title:"Game One"},
    {relationshipId:"ns2:it2:app2",appId:{namespaceId:"ns2",itemId:"it2",appName:"app2"},recordType:"APPLICATION",owned:true,title:"Game Two"}
  ]}));
  await writeFile(path.join(v2Dir,"cache","prod","account","acc1","playtime-cache.json"),JSON.stringify({items:[{artifactId:"app1",totalTime:1800}]}));
  await writeFile(path.join(v2Dir,"last-played.json"),JSON.stringify({acc1:{"ns1:it1:app1":"2026-12-18T12:00:00Z"}}));
  const installed=await v2Installed(v2Dir,undefined,undefined,async dir=>dir===gameDir2?exe2:null);
  assert.equal(installed.length,2);
  assert.equal(installed[0].name,"Jogo Um");assert.equal(installed[0].exe,exe1);assert.equal(installed[0].playtimeMinutes,30);
  assert.equal(installed[0].storeCover,"https://cdn.test/1.jpg");assert.equal(installed[0].lastPlayedAt,Date.parse("2026-12-18T12:00:00Z"));
  assert.equal(installed[1].name,"Jogo Dois");assert.equal(installed[1].exe,exe2);
  const lib=await v2Library(v2Dir);assert.equal(lib.hasLibrary,true);assert.equal(lib.games.length,2);
  const st=await v2Status(v2Dir);assert.deepEqual(st,{found:true,hasLibrary:true,libraryCount:2,installedCount:3});
});
