const {normalize} = require("../shared/roulette");
const path = require("node:path");
const uuid = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i;
function migrate(g) {
  const source = ["Steam","Epic","GOG"].includes(g.source) ? g.source : "manual";
  const steam = Number(g.steamAppId || g.steamId);
  return {...g,source,exe:g.exe || "",cover:g.cover || "",installed:g.installed ?? Boolean(g.exe),
    steamAppId:Number.isSafeInteger(steam) && steam > 0 ? steam : null,
    lastLaunchedAt:g.lastLaunchedAt ?? g.lastPlayed ?? 0,
    userEdited:g.userEdited ?? {name:true,cover:Boolean(g.cover)},
    userTags:g.userTags || [],genres:g.genres || [],tags:g.tags || [],
    playState:g.playState || "unplayed",playStateSource:g.playStateSource || "auto",rouletteOverride:g.rouletteOverride || null};
}
function keys(g) {
  return [g.steamAppId && "s:"+g.steamAppId,g.epicAppName && "e:"+g.epicAppName,g.gogGameId && "g:"+g.gogGameId,
    g.exe && "p:"+path.win32.normalize(g.exe).toLowerCase(),"n:"+g.source+":"+normalize(g.name)].filter(Boolean);
}
function compatible(a,b) {
  return ["steamAppId","epicAppName","gogGameId"].every(k => !a[k] || !b[k] || a[k] === b[k]);
}
// Quando duas lojas apontam para o mesmo jogo, uma varredura só altera a instalação daquela loja.
function platforms(game,row,installed) {
  if (!game.platforms && (row.source===game.source || row.source==="manual" || game.source==="manual")) return null;
  const states={...(game.platforms || {[game.source]:{installed:game.installed,exe:game.exe}})};
  const before=states[row.source];
  states[row.source]={installed,exe:row.exe || before?.exe || ""};
  const order=["Steam","Epic","GOG","manual"].filter(s=>states[s]);
  const source=order.find(s=>states[s].installed) || order[0];
  if(game.platforms && before?.installed===installed && before.exe===states[row.source].exe) return {platforms:game.platforms,source,installed:states[source].installed,exe:states[source].exe};
  return {platforms:states,source,installed:states[source].installed,exe:states[source].exe};
}
// O chamador fornece ids e horário para manter esta operação determinística.
function mergeLibrary(current,rows,{at,source,installedSnapshot=false} = {}) {
  const games = current.map(g => ({...g})), index = new Map(), touched = new Set(), installed = new Set();
  const added = new Set(), changed = new Set();
  function indexGame(g) {
    for (const k of keys(g)) {
      if (!index.has(k)) index.set(k,new Set());
      index.get(k).add(g);
    }
  }
  games.forEach(indexGame);
  for (const row of rows) {
    let game;
    for (const key of keys(row)) {
      game = Array.from(index.get(key) || []).find(g => keys(g).includes(key) && compatible(g,row));
      if (game) break;
    }
    if (!game) {
      game = migrate({...row,userEdited:{name:false,cover:false}});
      games.push(game); added.add(game.id);
    }
    const fields = {};
    for (const k of ["steamAppId","epicAppName","epicNamespace","epicCatalogItemId","gogGameId","playtimeMinutes","lastPlayedAt","storeCover","folderName","steamIcon"]) {
      if (row[k] != null && row[k] !== "") fields[k] = row[k];
    }
    if (row.source !== "manual") fields.source = row.source;
    if (row.installed === true) installed.add(game.id+":"+row.source);
    if (row.installed != null) fields.installed = installed.has(game.id+":"+row.source) || row.installed;
    if (row.installed && row.exe) fields.exe = row.exe;
    const combined=platforms(game,row,fields.installed ?? game.installed);
    if(combined) Object.assign(fields,combined);
    if (!game.userEdited?.name) fields.name = row.name;
    if (!game.userEdited?.cover && row.cover) fields.cover=row.cover;
    if (!game.userEdited?.cover && row.storeCover && game.storeCover!==row.storeCover) fields.cover="";
    if (Object.keys(fields).some(k => game[k] !== fields[k])) changed.add(game.id);
    Object.assign(game,fields,{syncedAt:at}); touched.add(game.id); indexGame(game);
  }
  if (installedSnapshot) for (const g of games) {
    if ((g.platforms ? g.platforms[source]?.installed : g.source===source && g.installed) && !installed.has(g.id+":"+source)) {
      if(g.platforms)Object.assign(g,platforms(g,{source},false));
      else g.installed=false;
      g.syncedAt = at; changed.add(g.id); touched.add(g.id);
    }
  }
  // A conta pode dizer "não instalado" antes do manifesto local na mesma sincronização.
  const previous = new Map(current.map(g => [g.id,g]));
  const updated = games.filter(g => changed.has(g.id) && previous.has(g.id) &&
    Object.keys(g).some(k => k !== "syncedAt" && g[k] !== previous.get(g.id)[k])).length;
  return {games,added:added.size,updated,existing:touched.size-added.size-updated};
}
module.exports = {uuid,migrate,mergeLibrary};
