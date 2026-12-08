"use strict";
const wheelApi=window.api.roulette, canvas=$("wheel"), ctx=canvas.getContext("2d");
const tau=2*Math.PI, seen=new Set(), tabs=["Na roleta","Fora: já jogados","Fora: removidos por mim"];
let holdWheel=false,pool=[], animation=null, slices=[], angle=0, frame=0, presets=[], historyRows=[], tab=0, pageSize=60;
const wheelTags=tagSelector($("wheelTags"),refreshWheel);
function wheelFilters(){return {...wheelTags.get(),source:$("wheelSource").value,onlyInstalled:$("onlyInstalled").checked,
  includePlayed:$("includePlayed").checked,noRepeat:$("noRepeat").checked};}
function applyFilters(f={}){
  wheelTags.set(f);$("wheelSource").value=f.source || "";$("onlyInstalled").checked=Boolean(f.onlyInstalled);
  $("includePlayed").checked=Boolean(f.includePlayed);$("noRepeat").checked=f.noRepeat!==false;refreshWheel();
}
function paintWheel(){
  const r=canvas.width/2;ctx.clearRect(0,0,canvas.width,canvas.height);
  ctx.save();ctx.translate(r,r);
  if(!slices.length){ctx.fillStyle="#263332";ctx.beginPath();ctx.arc(0,0,r-5,0,tau);ctx.fill();}
  const step=tau/slices.length;
  slices.forEach((g,i)=>{
    const a=-Math.PI/2+angle+i*step;
    ctx.fillStyle="hsl("+((i*137.508+155)%360)+" 42% "+(27+(i%3)*3)+"%)";
    ctx.beginPath();ctx.moveTo(0,0);ctx.arc(0,0,r-5,a,a+step);ctx.closePath();ctx.fill();
    ctx.strokeStyle="#cedbd6";ctx.lineWidth=1.2;ctx.stroke();
    ctx.save();ctx.rotate(a+step/2);ctx.translate(r*.64,0);
    if(Math.cos(a+step/2)<0)ctx.rotate(Math.PI);
    ctx.fillStyle="#fff";ctx.textAlign="center";ctx.textBaseline="middle";ctx.font="600 18px system-ui";
    ctx.fillText(g.name.length>20?g.name.slice(0,19)+"…":g.name,0,0,r*.63);ctx.restore();
  });
  ctx.fillStyle="#14211f";ctx.beginPath();ctx.arc(0,0,r*.095,0,tau);ctx.fill();ctx.restore();
}
function poolFor(f){return Hub.games().filter(g=>GameRules.eligible(g,f,seen));}
function refreshWheel(){
  const f=wheelFilters();pool=poolFor(f);const n=pool.length;
  $("homePool").textContent=n+(n===1?" jogo elegível":" jogos elegíveis");
  $("poolCount").textContent=n+(n===1?" jogo na roleta":" jogos na roleta");
  $("poolEmpty").textContent=n?"":Hub.games().length && Hub.games().every(g=>g.playState==="played") && !f.includePlayed?
    "Todos os jogos estão marcados como jogados. Inclua jogados ou gerencie a roleta.":"Nenhum jogo atende aos filtros. Limpe os filtros ou o histórico da sessão.";
  $("spin").disabled=!n || Boolean(animation);
  if(!animation && !holdWheel && currentView==="roulette"){slices=pool.slice(0,24);angle=0;paintWheel();}
  $("wheelSample").textContent=n>24?"Roda mostra uma amostra; o sorteio considera todos os "+n+" jogos.":"";
  if(currentView==="roulette")renderPresets();
  if($("wheelManager").open)renderManager();
}
function classification(g) {
  if(g.rouletteOverride==="exclude")return 2;
  if(g.rouletteOverride==="include" || g.playState!=="played" || $("includePlayed").checked)return 0;
  return 1;
}
function managerList(){
  const q=normalize($("managerSearch").value),f=wheelFilters();
  return Hub.games().filter(g=>classification(g)===tab && normalize(g.name).includes(q) &&
    (!f.source || f.source===g.source) && (!f.onlyInstalled || g.installed && !g.hidden) && GameRules.matchTags(g,f));
}
function renderManager(){
  const list=managerList(), box=$("managerRows");box.replaceChildren();
  for(const g of list.slice(0,pageSize)){
    const row=node("div"),img=node("img"),info=node("span");row.className="manager-row";
    img.alt="";img.loading="lazy";image(img,g.cover);info.append(node("strong",g.name),node("small",[g.source,...GameRules.labels(g)].join(" · ")));
    row.append(img,info,button(tab===0?"Excluir":"Incluir",()=>membership([g.id],tab!==0)));box.append(row);
  }
  if(!list.length)box.append(node("p","Nenhum jogo nesta seleção."));
  $("managerMore").hidden=list.length<=pageSize;
  Array.from($("managerTabs").children).forEach((b,i)=>b.setAttribute("aria-pressed",String(i===tab)));
}
async function membership(ids,include){
  if(!ids.length)return;
  await window.api.library.bulk(ids,"membership",{include,includePlayed:$("includePlayed").checked});await Hub.refresh();
}
tabs.forEach((name,i)=>$("managerTabs").append(button(name,()=>{tab=i;pageSize=60;renderManager();})));
function openManager(query=""){pageSize=60;$("managerSearch").value=query;show("wheelManager");renderManager();$("managerSearch").focus();}
action("manageWheel",()=>openManager());window.openWheelSearch=openManager;
$("managerSearch").oninput=()=>{pageSize=60;renderManager();};
action("managerMore",()=>{pageSize+=60;renderManager();});
for(const [id,include] of [["managerInclude",true],["managerExclude",false]])action(id,()=>{
  const ids=managerList().map(g=>g.id);
  if(ids.length)confirmWish((include?"Incluir ":"Excluir ")+ids.length+" jogos?",tabs[tab],async()=>{await membership(ids,include);openManager();});
});
action("managerClear",()=>confirmWish("Limpar todos os overrides?","A participação volta a seguir o estado de cada jogo.",async()=>{
  const ids=Hub.games().filter(g=>g.rouletteOverride).map(g=>g.id);
  if(ids.length)await window.api.library.bulk(ids,"override",null);await Hub.refresh();openManager();
}));
async function fetchDiary(){[presets,historyRows]=await Promise.all([wheelApi.presets(),wheelApi.history()]);renderPresets();
  $("wheelHistory").replaceChildren(...historyRows.map(h=>node("li",h.name+" · "+stamp.format(h.at))));
}
function renderPresets(){
  const list=$("presetList");list.replaceChildren();
  for(const p of presets){
    const row=node("div");row.className="actions";
    row.append(button(p.name+" ("+poolFor(p.filters).length+")",()=>{applyFilters(p.filters);$("presetName").value=p.name;}),
      button("Renomear",async()=>{await wheelApi.save(p.id,$("presetName").value,p.filters);await fetchDiary();}),
      button("Excluir",()=>confirmWish("Excluir preset?",p.name,async()=>{await wheelApi.remove(p.id);await fetchDiary();})));
    list.append(row);
  }
}
action("presetSave",async()=>{await wheelApi.save(null,$("presetName").value,wheelFilters());await fetchDiary();});
action("resetSession",()=>{seen.clear();refreshWheel();});
action("historyClear",()=>confirmWish("Limpar o histórico de sorteios?","Os últimos sorteios serão removidos.",async()=>{await wheelApi.clear();await fetchDiary();}));
action("resetFilters",()=>applyFilters());
for(const id of ["wheelSource","onlyInstalled","includePlayed","noRepeat"])$(id).onchange=refreshWheel;
async function result(g){
  const current=Hub.games().find(i=>i.id===g.id);
  if(!current || !GameRules.eligible(current,wheelFilters(),seen)){toast("A participação do jogo mudou durante o sorteio. Gire novamente.");refreshWheel();return;}
  g=current;seen.add(g.id);await wheelApi.record(g.id);
  $("winnerName").textContent=g.name;image($("winnerCover"),g.cover);
  $("winnerInfo").textContent=[g.source,g.installed?"Instalado":"Não instalado",...GameRules.labels(g),
    Number.isFinite(g.playtimeMinutes)?(g.playtimeMinutes/60).toLocaleString("pt-BR",{maximumFractionDigits:1})+" h":""].filter(Boolean).join(" · ");
  const actions=$("winnerActions");actions.replaceChildren();
  actions.append(button(g.installed?"Jogar agora":g.source==="Epic"?"Abrir Epic Games Launcher":"Instalar",async()=>{
    const r=await window.api.library[g.installed?"launch":"install"](g.id);
    if(r.missing)toast("Executável indisponível. Confira o caminho na Biblioteca.");
    else {$("wheelResult").close();await Hub.refresh();}
  }),button("Girar de novo",()=>{$("wheelResult").close();return spin();}),
  button("Excluir da roleta",async()=>{await window.api.library.update(g.id,"override","exclude");$("wheelResult").close();await Hub.refresh();}),
  button("Já joguei",async()=>{await window.api.library.update(g.id,"state","played");$("wheelResult").close();await Hub.refresh();}));
  if(g.steamAppId)actions.append(button("Ver detalhes",()=>openDetails(g,false,false,true)));
  await fetchDiary();if(currentView==="roulette"){show("wheelResult");actions.querySelector("button").focus();}
}
async function finish(){
  if(!animation)return;
  const current=animation;animation=null;holdWheel=true;cancelAnimationFrame(frame);
  angle=current.end;paintWheel();$("skipSpin").hidden=true;
  try{await result(current.winner);}finally{holdWheel=$("wheelResult").open;refreshWheel();}
}
async function spin(){
  if(animation || !pool.length)return;
  holdWheel=false;
  const {winner,slices:sample,target}=GameRules.draw(pool);slices=sample;
  const end=tau*5+tau-(target+.5)*tau/slices.length;
  animation={winner,end};angle=0;$("spin").disabled=true;
  if(sample.length===1 || matchMedia("(prefers-reduced-motion: reduce)").matches)return finish();
  $("skipSpin").hidden=false;const start=performance.now();
  function step(now){if(!animation)return;const t=Math.min(1,(now-start)/5000);
    angle=end*(1-(1-t)**4);paintWheel();
    if(t<1)frame=requestAnimationFrame(step);else guarded(finish)();
  }
  frame=requestAnimationFrame(step);
}
$("wheelResult").addEventListener("close",()=>{holdWheel=false;refreshWheel();});
action("spin",spin);action("skipSpin",finish);
window.addEventListener("gamehub-library",refreshWheel);
window.addEventListener("gamehub-navigation",()=>{
  if(currentView!=="roulette"){cancelAnimationFrame(frame);animation=null;$("skipSpin").hidden=true;}
  refreshWheel();if(currentView==="roulette")guarded(fetchDiary)();
});
refreshWheel();
