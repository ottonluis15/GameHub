const fs = require("node:fs/promises");
const path = require("node:path");
const {randomUUID} = require("node:crypto");
const {jsonFiles} = require("./jsonFiles");
const wish = require("./wishlistStore");
const reviews = require("./reviewsStore");
const max = 5*1024*1024;
const filters = [{name:"Dados do GameHub",extensions:["json"]}];

async function readTransfer(filename,type) {
  const file = await fs.open(filename,"r");
  let data;
  try {
    if ((await file.stat()).size > max) throw Error("Limite de 5 MB excedido.");
    const bytes = Buffer.alloc(max+1);
    let size = 0;
    while (size <= max) {
      const {bytesRead} = await file.read(bytes,size,bytes.length-size,null);
      if (!bytesRead) break;
      size += bytesRead;
    }
    if (size > max) throw Error("Limite de 5 MB excedido.");
    try { data = JSON.parse(bytes.toString("utf8",0,size).replace(/^\uFEFF/,"")); }
    catch { throw Error("Arquivo JSON inválido."); }
  } finally { await file.close(); }
  if (data?.app !== "GameHub") throw Error("Este arquivo não pertence ao GameHub.");
  const labels = new Map([["reviews","avaliações"],["wishlist","wishlist"]]);
  if (data.type !== type) throw Error("Este arquivo é de "+(labels.get(data.type) || "outro tipo")+", não de "+labels.get(type)+".");
  if (data.version !== 1) throw Error("Versão incompatível. Atualize o GameHub.");
  if (!Array.isArray(data.items) || data.items.length > 5000) throw Error("Lista inválida ou com mais de 5000 itens.");
  return data.items;
}
async function backup(dir,type,list) {
  const stamp = new Date().toISOString().replace(/[-:]/g,"").replace("T","-").slice(0,15);
  for (let suffix = 0;;suffix++) {
    const file = path.join(dir,type+".backup-"+stamp+(suffix ? "-"+suffix : "")+".json");
    try { await fs.writeFile(file,JSON.stringify(list,null,2),{flag:"wx"}); return; }
    catch (e) { if (e.code !== "EEXIST") throw e; }
  }
}
function transfer(dir,store,dialog,window,type = "wishlist") {
  const journal = type === "reviews";
  async function exportList() {
    const now = new Date().toISOString();
    const items = store[type]().map(item => journal ? reviews.portable(item) : wish.portable(item));
    if (journal && !items.length) return 0;
    const defaultPath = "gamehub-"+(journal ? "avaliacoes" : "wishlist")+"-"+now.slice(0,10)+".json";
    const result = await dialog.showSaveDialog(window(),{filters,defaultPath});
    if (result.canceled) return null;
    await jsonFiles(path.dirname(result.filePath)).write(path.basename(result.filePath),{app:"GameHub",type,version:1,exportedAt:now,items});
    return items.length;
  }
  async function importList(mode) {
    if (!["merge","replace"].includes(mode)) throw Error("Modo de importação inválido.");
    const result = await dialog.showOpenDialog(window(),{properties:["openFile"],filters});
    if (result.canceled) return null;
    const rows = await readTransfer(result.filePaths[0],type);
    return store[type+"Change"](async list => {
      let added = 0, updated = 0, existing = 0, invalid = 0;
      const original = list.slice();
      let backedUp = false;
      if (mode === "replace") {
        await backup(dir,type,original); backedUp = true; list.length = 0;
      }
      const library = journal && new Map(store.games().map(g => [wish.normalize(g.name),g.id]));
      for (const raw of rows) {
        let item;
        try {
          item = journal ? {...reviews.portable(raw,true),id:randomUUID()} : wish.fresh(wish.portable(raw));
          if (journal) item.libraryGameId = library.get(wish.normalize(item.name));
        } catch { invalid++; continue; }
        const match = journal ? list.find(g => reviews.matches(g,item,false)) : wish.duplicate(list,item);
        if (!match) { list.push(item); added++; continue; }
        if (journal && item.updatedAt > match.updatedAt) {
          if (!backedUp && item.review !== match.review) { await backup(dir,type,original); backedUp = true; }
          item.id = match.id;
          item.libraryGameId ||= match.libraryGameId;
          if (item.cover === match.cover) item.coverLocal = match.coverLocal;
          list[list.indexOf(match)] = item;
          updated++;
        } else {
          existing++;
          if (!journal) for (const link of item.links) {
            if (match.links.length < 100 && !match.links.some(l => l.url === link.url)) match.links.push(link);
          }
        }
      }
      return {added,updated,existing,invalid};
    });
  }
  return {exportList,importList};
}
module.exports = {transfer};
