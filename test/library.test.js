const test=require("node:test"),assert=require("node:assert/strict");
const {randomUUID}=require("node:crypto");
const {mkdtemp,readFile,readdir,writeFile,rm}=require("node:fs/promises");
const path=require("node:path"),os=require("node:os");
const rules=require("../shared/roulette");
const {migrate,mergeLibrary}=require("../main/librarySync");
const {tags}=require("../main/libraryActions");
const {confident}=require("../main/genreEnricher");
const {manifest,parseList}=require("../main/integrations/epic");
const {parseProfile,sanitize,owned}=require("../main/integrations/steamLibrary");
const {createStore}=require("../main/store");
const {secrets}=require("../main/secrets");
const {artworkURL}=require("../main/artwork");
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
