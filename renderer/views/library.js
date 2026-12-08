"use strict";
function tagSelector(container,onChange) {
  const search=node("input"),mode=node("select"),choices=node("div");
  search.type="search";search.placeholder="Buscar gênero ou tag";search.setAttribute("aria-label",search.placeholder);
  mode.setAttribute("aria-label","Combinar gêneros e tags");
  mode.append(new Option("Qualquer uma","any"),new Option("Todas","all"));
  const selected=new Set();let counts=[];
  function paint(){
    choices.replaceChildren();
    for(const [name,count] of counts) {
      if(!normalize(name).includes(normalize(search.value)))continue;
      const key=normalize(name),label=node("label",name+" ("+count+")"),input=node("input");
      input.type="checkbox";input.checked=selected.has(key);label.prepend(input);
      input.onchange=()=>{if(input.checked)selected.add(key);else selected.delete(key);onChange();};
      choices.append(label);
    }
  }
  function refresh(){
    const map=new Map();
    for(const g of Hub.games())for(const tag of GameRules.labels(g)){
      const key=normalize(tag),pair=map.get(key)||[tag,0];pair[1]++;map.set(key,pair);
    }
    for(const key of selected)if(!map.has(key))map.set(key,[key,0]);
    counts=[...map.values()].sort((a,b)=>a[0].localeCompare(b[0],"pt-BR"));paint();
  }
  choices.className="tag-choices";container.append(search,mode,choices);
  search.oninput=paint;mode.onchange=onChange;refresh();window.addEventListener("gamehub-library",refresh);
  return {get:()=>({tags:[...selected],mode:mode.value}),set(f){selected.clear();for(const t of f.tags||[])selected.add(normalize(t));mode.value=f.mode||"any";refresh();}};
}
const libSelection=tagSelector($("libTags"),()=>Hub.render());
let libraryEditing;
async function editLibraryOptions(id) {
  libraryEditing=id;
  const g=Hub.games().find(game=>game.id===id);
  if(!g)return;
  $("optionsName").textContent=g.name;$("gameTagInput").value="";
  $("libraryCandidates").replaceChildren();
  $("stateActions").replaceChildren(node("span",(g.playState==="played"?"Jogado":"Não jogado")+" · "+(g.playStateSource==="manual"?"Manual":"Automático")));
  const change=async(kind,value)=>{await window.api.library.update(id,kind,value);await Hub.refresh();await editLibraryOptions(id);};
  $("stateActions").append(button(g.playState==="played"?"Marcar como não jogado":"Marcar como jogado",()=>change("state",g.playState==="played"?"unplayed":"played")),
    button("Voltar ao automático",()=>change("state","auto")));
  $("gameUserTags").replaceChildren(...g.userTags.map(t=>button(t+" ×",()=>change("tags",g.userTags.filter(v=>v!==t)))));
  $("gameTagAdd").onclick=guarded(()=>change("tags",[...g.userTags,$("gameTagInput").value]));
  $("linkSteam").hidden=g.source==="Steam" && Boolean(g.steamAppId);
  $("linkSteam").onclick=guarded(async()=>{
    const hits=await wishes.search(g.name);if(libraryEditing!==id)return;
    $("libraryCandidates").replaceChildren(...hits.map(h=>button(h.name,()=>change("steam",h.id))));
    if(!hits.length)toast("Nenhum jogo encontrado na Steam.");
  });
  await knownTags();
  if(!$("libraryOptions").open)show("libraryOptions");
}
async function knownTags(){
  const names=await window.api.tags.list();$("knownTags").replaceChildren(...names.map(t=>new Option(t,t)));return names;
}
action("allTags",async()=>{
  const names=await knownTags();$("oldTag").replaceChildren(...names.map(t=>new Option(t,t)));$("newTag").value="";show("tagManager");
});
for(const [id,method] of [["renameTag","rename"],["mergeTag","merge"],["deleteTag","remove"]])action(id,()=>{
  const from=$("oldTag").value,to=$("newTag").value;
  if(!from || (method!=="remove" && !to.trim()))return toast("Escolha a tag e preencha o destino.");
  confirmWish("Alterar tag em todos os jogos?",method==="remove" ? from : from+" → "+to,async()=>{
    await window.api.tags[method](...(method==="remove"?[from]:[from,to]));await Hub.refresh();toast("Tags atualizadas.");
  });
});
window.libraryView={edit:editLibraryOptions,filters:libSelection.get,clear:()=>libSelection.set({})};
