"use strict";
const accountsApi=window.api.integrations, syncStages=new Map();
async function steamStatus(){
  const s=await accountsApi.steamStatus();
  $("steamKey").value="";$("steamKey").placeholder=s.hasKey ? (s.persistent?"••••••• salva":"••••••• nesta sessão") : "Chave de API";
  $("steamProfile").value=s.profile;$("steamAuto").checked=s.auto;
  $("accountSteamStatus").textContent="Última sincronização: "+(s.last?stamp.format(s.last):"ainda não realizada")+
    (s.hasKey && !s.persistent?" · Criptografia indisponível. Chave somente nesta sessão.":"");
}
function epicStatus(s){
  const parts=[];
  if(s.launcher?.hasLibrary){
    parts.push("Epic Games Launcher detectado · "+s.launcher.libraryCount+" jogos na biblioteca"+(s.launcher.installedCount?" ("+s.launcher.installedCount+" instalado(s))":""));
    if(s.found)parts.push("Legendary "+s.version+(s.authenticated?" (autenticado)":""));
    $("epicGuide").hidden=true;
  } else if(s.launcher?.found){
    parts.push("Epic Games Launcher detectado (entre na conta para sincronizar toda a biblioteca)");
    if(s.found)parts.push("Legendary "+s.version+" ("+(s.authenticated?"autenticado":"não autenticado")+")");
    $("epicGuide").hidden=s.authenticated===true;
  } else {
    parts.push(s.found?"Legendary encontrado (versão "+s.version+") · "+(s.authenticated?"autenticado":"não autenticado"):"Legendary não encontrado");
    $("epicGuide").hidden=s.authenticated===true;
  }
  $("accountEpicStatus").textContent=parts.join(" · ");
}
async function openAccounts(section){
  show("accounts");$("accountEpicStatus").textContent="Verificando Epic Games…";
  if(section)$(section).focus();
  await Promise.all([steamStatus(),accountsApi.epicStatus().then(epicStatus)]);
}
action("openAccounts",()=>openAccounts());
action("guideSteam",()=>openAccounts("steamSection"));
action("guideEpic",()=>openAccounts("epicSection"));
$("accounts").addEventListener("close",()=>{$("steamKey").value="";});
action("steamSave",async()=>{
  const persistent=await accountsApi.steamSave($("steamProfile").value,$("steamKey").value,$("steamAuto").checked);
  await steamStatus();toast(persistent?"Conta Steam salva.":"Criptografia indisponível. A chave ficará apenas nesta sessão.");
});
action("steamTest",async()=>{const n=await accountsApi.steamTest($("steamProfile").value,$("steamKey").value);toast("Conexão confirmada · "+n+" jogos na conta.");});
action("steamClear",()=>confirmWish("Remover chave e dados da conta?","O perfil e a chave serão removidos das configurações. Os jogos continuam na Biblioteca.",async()=>{
  await accountsApi.steamClear();await steamStatus();toast("Conta desconectada.");
}));
action("steamHelp",accountsApi.steamHelp);action("epicHelp",accountsApi.epicHelp);
action("epicDetect",async()=>epicStatus(await accountsApi.epicDetect()));
for(const [prefix,source] of [["steam","Steam"],["epic","Epic"],["gog","GOG"]]){
  action(prefix+"Sync",async()=>{
    try{await accountsApi[prefix+"Sync"]();}catch{return;}
    if(prefix==="steam")await steamStatus();
  });
  action(prefix+"Cancel",()=>accountsApi.cancel(source));
}
$("playLimit").onchange=guarded(async()=>{await window.api.library.preferences("playLimit",Number($("playLimit").value));await Hub.refresh();});
$("spy").onchange=guarded(async()=>{await window.api.library.preferences("steamSpy",$("spy").checked);await Hub.refresh();});
action("genreToggle",async()=>{
  const paused=Hub.settings().genresPaused;await window.api.genres[paused?"start":"pause"]();await Hub.refresh();
  $("genreToggle").textContent=paused?"Pausar carregamento de gêneros":"Retomar carregamento de gêneros";
});
function genreProgress(s){$("genreStatus").textContent=s.running?"Carregando gêneros… "+s.done+"/"+s.total:"";}
window.api.onUpdate(guarded(async({type,data})=>{
  if(type==="genres")genreProgress(data);
  if(type!=="sync")return;
  if(data.stage)syncStages.set(data.source,data.stage);
  else {
    syncStages.delete(data.source);
    const r=data.summary;toast(data.error || data.source+" · "+r.added+" novos, "+r.updated+" atualizados, "+r.existing+" já existiam."+(r.invalid?" "+r.invalid+" inválidos.":"")+(r.note?" "+r.note:""));
  }
  $("syncStatus").replaceChildren();for(const [source,stage] of syncStages){
    const bar=node("progress");bar.setAttribute("aria-label",source);
    $("syncStatus").append(bar,node("span",source+" · "+stage),button("Cancelar",()=>accountsApi.cancel(source)));
  }
}));
guarded(async()=>genreProgress(await window.api.genres.status()))();
