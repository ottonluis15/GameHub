const {randomUUID} = require("node:crypto");
const path = require("node:path");
const {safeStorage,shell,dialog} = require("electron");
const {secrets} = require("../secrets");
const {owned,sanitize} = require("./steamLibrary");
const epic = require("./epic");
const scanner = require("../scanner");
const {mergeLibrary} = require("../librarySync");
function integrations({store,handle,emit,queueCovers,window}) {
  const vault=secrets(store,safeStorage), jobs=new Map();
  let timer,closed=false;
  const legendary=()=>epic.detect(store.settings().legendaryPath);
  async function sync(source,account=true) {
    if (jobs.has(source)) return jobs.get(source).promise;
    const controller=new AbortController(), signal=controller.signal;
    const report = stage => {signal.throwIfAborted();emit("sync",{source,stage});};
    async function run() {
      let rows=[],invalid=0,note="";
      report("Consultando "+source);
      if (source==="Steam" && account) {
        if (!vault.key()) throw Error("Salve uma chave de API da Steam primeiro.");
        rows=await owned(vault.key(),store.settings().steamProfile,signal);
      }
      if (source==="Epic" && account) {
        const v2Dir = await epic.resolveV2Dir(signal);
        const v2 = await epic.v2Library(v2Dir, signal);
        signal.throwIfAborted();
        if (v2.hasLibrary && v2.games.length) {
          rows = v2.games;
          invalid = v2.invalid;
        } else {
          const file=await legendary(), status=await epic.status(file,signal);signal.throwIfAborted();
          if (status.authenticated) {
            try {const extra=await epic.library(file,signal); rows=extra.games;invalid=extra.invalid;}
            catch {signal.throwIfAborted();note="O Legendary não retornou a biblioteca. Foram verificados os jogos instalados localmente.";}
          } else {
            note = v2.found
              ? "Apenas jogos instalados localmente. Entre na conta no Epic Games Launcher ou autentique o Legendary para incluir toda a biblioteca."
              : "Apenas manifestos locais. Para incluir a conta, entre no Epic Games Launcher ou autentique o Legendary.";
          }
        }
      }
      report("Verificando instalações locais");
      const local=await scanner[source.toLowerCase()](()=>signal.throwIfAborted(),signal);
      report("Mesclando jogos");
      const records=[...local,...rows].map(g=>({...g,id:randomUUID()}));
      const result=await store.gamesChange(list=>{
        signal.throwIfAborted();
        const {games,...summary}=mergeLibrary(list,records,{source,at:Date.now(),installedSnapshot:true});
        list.splice(0,list.length,...games);
        return summary;
      });
      if (source==="Steam" && account && !signal.aborted) await store.settingsChange(s=>{s.steamSyncAt=Date.now();});
      emit("library");
      queueCovers(store.games().filter(g=>g.source===source && !g.userEdited?.cover && !g.cover));
      return {...result,invalid,note};
    }
    const promise=run().then(r=>{emit("sync",{source,summary:r});return r;}).catch(e=>{
      const message=signal.aborted ? "Sincronização cancelada." : sanitize(e.message);
      emit("sync",{source,error:message});throw Error(message);
    }).finally(()=>jobs.delete(source));
    jobs.set(source,{controller,promise});return promise;
  }
  function steamStatus() {
    const s=store.settings();return {profile:s.steamProfile,hasKey:Boolean(vault.key()),persistent:Boolean(s.steamCipher),auto:s.steamAuto,last:s.steamSyncAt};
  }
  handle("integrations:steam:status",0,steamStatus);
  handle("integrations:steam:save-credentials",3,async (profile,key,auto)=>{
    if (jobs.has("Steam")) throw Error("Aguarde ou cancele a sincronização antes de trocar a conta.");
    return vault.save(profile,key,auto);
  });
  handle("integrations:steam:clear",0,async ()=>{
    const job=jobs.get("Steam");if(job){job.controller.abort();await job.promise.catch(()=>{});}
    await vault.clear();
  });
  handle("integrations:steam:test",2,async (profile,key)=>{
    if(typeof key!=="string" || (key && !/^[a-f\d]{32}$/i.test(key)))throw Error("Chave de API inválida.");
    const secret=key || vault.key();
    if(!secret)throw Error("Informe a chave de API da Steam para testar.");
    return (await owned(secret,profile)).length;
  });
  handle("integrations:steam:help",0,()=>shell.openExternal("https://steamcommunity.com/dev/apikey"));
  handle("integrations:epic:help",0,()=>shell.openExternal("https://github.com/derrod/legendary"));
  async function epicStatusPayload() {
    const [v2Dir, file] = await Promise.all([epic.resolveV2Dir(), legendary()]);
    const [launcher, leg] = await Promise.all([epic.v2Status(v2Dir), epic.status(file)]);
    return { ...leg, launcher };
  }
  handle("integrations:epic:detect",0,async ()=>{
    const r=await dialog.showOpenDialog(window(),{properties:["openFile"],filters:[{name:"Legendary",extensions:["exe"]}]});
    if (!r.canceled) {
      const file=r.filePaths[0];
      if (path.basename(file).toLowerCase()!=="legendary.exe") throw Error("Selecione legendary.exe.");
      await store.settingsChange(s=>{s.legendaryPath=file;});
    }
    return epicStatusPayload();
  });
  handle("integrations:epic:status",0,epicStatusPayload);
  for(const source of ["Steam","Epic","GOG"]) handle("integrations:"+source.toLowerCase()+":sync",0,()=>sync(source));
  handle("integrations:cancel",1,source=>{
    if(!["Steam","Epic","GOG"].includes(source)) throw Error("Loja inválida.");
    jobs.get(source)?.controller.abort();
  });
  return {sync,start(){
    const auto=()=>{
      const s=store.settings();
      if(!closed && s.steamAuto && s.steamProfile && vault.key() && Date.now()-s.steamSyncAt>=86400000) sync("Steam").catch(()=>{});
    };
    timer=setTimeout(auto,4500);
  },close(){closed=true;clearTimeout(timer);for(const j of jobs.values())j.controller.abort();}};
}
module.exports={integrations};
