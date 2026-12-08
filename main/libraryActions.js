const {randomUUID}=require("node:crypto");
const {spawn}=require("node:child_process");
const path=require("node:path"),fs=require("node:fs/promises");
const {shell}=require("electron");
const {appId}=require("./wishlistStore");
const {component}=require("./integrations/epic");
const {normalize,override}=require("../shared/roulette");
const {uuid}=require("./librarySync");

function textField(value,max) {
  if(typeof value!=="string" || !value.trim() || value.length>max || /[\x00-\x1f]/.test(value)) throw Error("Texto inválido ou muito longo.");
  return value.trim();
}
function tags(values,max=20,length=30) {
  if(!Array.isArray(values) || values.length>max) throw Error("Quantidade de tags inválida.");
  const unique=new Map();
  for(const v of values){const name=textField(v,length);if(!unique.has(normalize(name)))unique.set(normalize(name),name);}
  return [...unique.values()];
}
function filters(f) {
  if(!f || !["","manual","Steam","Epic","GOG"].includes(f.source) || !["any","all"].includes(f.mode) ||
      ["onlyInstalled","includePlayed","noRepeat"].some(k=>typeof f[k]!=="boolean")) throw Error("Filtros inválidos.");
  return {source:f.source,mode:f.mode,tags:tags(f.tags,100,120),onlyInstalled:f.onlyInstalled,includePlayed:f.includePlayed,noRepeat:f.noRepeat};
}
function libraryActions({store,handle,emit,gameById,steam,enricher}) {
  async function update(ids,kind,value) {
    if(!Array.isArray(ids) || ids.length>100000 || !ids.length || ids.some(id=>typeof id!=="string" || !uuid.test(id))) throw Error("Seleção inválida.");
    const selected=new Set(ids);
    const changes={};
    switch(kind) {
      case "state":
        if(!["auto","played","unplayed"].includes(value)) throw Error("Estado inválido.");
        changes.playStateSource=value==="auto" ? "auto" : "manual";
        if(value!=="auto") changes.playState=value;
        break;
      case "override":
        if(![null,"include","exclude"].includes(value)) throw Error("Opção de roleta inválida.");
        changes.rouletteOverride=value;break;
      case "membership":
        if(!value || typeof value.include!=="boolean" || typeof value.includePlayed!=="boolean") throw Error("Opção inválida.");
        break;
      case "tags": changes.userTags=tags(value);break;
      case "steam": changes.steamAppId=appId(value);changes.genreCheckedAt=0;changes.spyCheckedAt=0;break;
      default:throw Error("Alteração desconhecida.");
    }
    await store.gamesChange(list=>{
      const targets=list.filter(g=>selected.has(g.id));
      if(targets.length!==selected.size)throw Error("Um jogo da seleção foi removido.");
      for(const g of targets) {
        if(kind==="steam" && g.source==="Steam" && g.steamAppId && value!==g.steamAppId)throw Error("O identificador é definido pela conta Steam.");
        if(kind==="membership")g.rouletteOverride=override(g,value.include,value.includePlayed);
        else Object.assign(g,changes);
      }
    });
    emit("library");if(kind==="steam")enricher.plan();
  }
  handle("library:list",0,store.games);
  handle("library:bulk-update",3,update);
  handle("library:update-game",3,(id,kind,value)=>update([id],kind,value));
  handle("library:details",2,(id,force)=>steam.details(gameById(id).steamAppId,force,false));
  async function launch(id,install) {
    const g=gameById(id);
    if(install!==!g.installed) throw Error("A instalação mudou. Atualize a biblioteca.");
    if(g.source==="Steam" && g.steamAppId) await shell.openExternal("steam://"+(install?"install/":"rungameid/")+appId(g.steamAppId));
    else if(g.source==="Epic" && install) await shell.openExternal("com.epicgames.launcher://store");
    else if(g.source==="Epic" && [g.epicNamespace,g.epicCatalogItemId,g.epicAppName].every(component)) {
      const parts=[g.epicNamespace,g.epicCatalogItemId,g.epicAppName].map(encodeURIComponent);
      await shell.openExternal("com.epicgames.launcher://apps/"+parts.join("%3A")+"?action=launch&silent=true");
    } else {
      if(install || !path.isAbsolute(g.exe) || !/\.exe$/i.test(g.exe) || !(await fs.stat(g.exe).catch(()=>null))?.isFile()) return {missing:true};
      await new Promise((resolve,reject)=>{
        const child=spawn(g.exe,[],{cwd:path.dirname(g.exe),detached:true,stdio:"ignore",shell:false});
        child.once("error",()=>reject(Error("O Windows não conseguiu iniciar o jogo.")));
        child.once("spawn",()=>{child.unref();resolve();});
      });
    }
    if(!install) await store.gamesChange(list=>{
      const item=list.find(i=>i.id===id);if(item)item.lastPlayed=item.lastLaunchedAt=Date.now();
    });
    emit("library");return {missing:false};
  }
  handle("library:launch",1,id=>launch(id,false));handle("library:install",1,id=>launch(id,true));
  handle("tags:list",0,()=>[...new Map(store.games().flatMap(g=>g.userTags).map(t=>[normalize(t),t])).values()]);
  async function manage(old,next,merge=false) {
    old=normalize(textField(old,30));
    if(next!==null)next=textField(next,30);
    await store.gamesChange(list=>{
      const known=new Set(list.flatMap(g=>g.userTags.map(normalize)));
      if(!known.has(old))throw Error("A tag de origem não existe mais.");
      if(merge && !known.has(normalize(next)))throw Error("Escolha uma tag existente como destino.");
      for(const g of list)if(g.userTags.some(t=>normalize(t)===old)) {
      g.userTags=tags(g.userTags.map(t=>normalize(t)===old ? next : t).filter(Boolean));
    }});emit("library");
  }
  handle("tags:rename",2,(a,b)=>manage(a,textField(b,30)));
  handle("tags:merge",2,(a,b)=>manage(a,textField(b,30),true));
  handle("tags:delete",1,a=>manage(a,null));
  handle("genres:progress",0,enricher.status);
  handle("genres:enrich-start",0,()=>enricher.pause(false));handle("genres:enrich-pause",0,()=>enricher.pause(true));
  handle("library:preferences",2,async (key,value)=>{
    if(!(key==="steamSpy" && typeof value==="boolean") && !(key==="playLimit" && Number.isInteger(value) && value>=1 && value<=100000))throw Error("Configuração inválida.");
    await store.settingsChange(s=>{s[key]=value;});
    if(key==="steamSpy") await store.gamesChange(list=>{for(const g of list)g.tags=[...new Set([...(g.categories||[]),...(value?g.communityTags||[]:[])])];});
    emit("library");enricher.plan();
  });
  handle("roulette:history",0,()=>store.roulette().history);
  handle("roulette:add-history",1,id=>{
    const g=gameById(id);return store.rouletteChange(r=>{r.history.unshift({id,name:g.name,at:Date.now()});r.history.length=Math.min(20,r.history.length);});
  });
  handle("roulette:clear-history",0,()=>store.rouletteChange(r=>{r.history=[];}));
  handle("roulette:presets-list",0,()=>store.roulette().presets);
  handle("roulette:presets-save",3,(id,name,f)=>{
    name=textField(name,60);const config=filters(f);
    if(id!==null && (typeof id!=="string" || !uuid.test(id)))throw Error("Preset inválido.");
    return store.rouletteChange(r=>{
      if(r.presets.some(p=>p.id!==id && normalize(p.name)===normalize(name)))throw Error("Já existe um preset com esse nome.");
      if(id){const p=r.presets.find(p=>p.id===id);if(!p)throw Error("Preset removido.");Object.assign(p,{name,filters:config});}
      else {if(r.presets.length>=100)throw Error("Limite de 100 presets.");r.presets.push({id:randomUUID(),name,filters:config});}
    });
  });
  handle("roulette:presets-delete",1,id=>{
    if(typeof id!=="string" || !uuid.test(id))throw Error("Preset inválido.");
    return store.rouletteChange(r=>{r.presets=r.presets.filter(p=>p.id!==id);});
  });
}
module.exports={libraryActions,tags,filters};
