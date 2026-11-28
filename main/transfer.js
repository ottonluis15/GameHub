const fs = require("node:fs/promises");
const path = require("node:path");
const { jsonFiles } = require("./jsonFiles");
const { portable, duplicate, fresh } = require("./wishlistStore");
const max = 5*1024*1024;
const filters = [{name:"Wishlist do GameHub",extensions:["json"]}];
function transfer(dir,store,dialog,window) {
  async function exportList() {
    const now = new Date().toISOString();
    const result = await dialog.showSaveDialog(window(),{filters,defaultPath:"gamehub-wishlist-"+now.slice(0,10)+".json"});
    if (result.canceled) return null;
    const items = store.wishlist().map(portable);
    await jsonFiles(path.dirname(result.filePath)).write(path.basename(result.filePath),{app:"GameHub",type:"wishlist",version:1,exportedAt:now,items});
    return items.length;
  }
  async function importList(mode) {
    if (!["merge","replace"].includes(mode)) throw Error("Modo de importação inválido.");
    const result = await dialog.showOpenDialog(window(),{properties:["openFile"],filters});
    if (result.canceled) return null;
    const file = await fs.open(result.filePaths[0],"r");
    let data;
    try {
      if ((await file.stat()).size > max) throw Error("Limite de 5 MB excedido.");
      const chunks = [];
      let size = 0;
      for await (const part of file.createReadStream({autoClose:false})) {
        size += part.length;
        if (size > max) throw Error("Limite de 5 MB excedido.");
        chunks.push(part);
      }
      try { data = JSON.parse(Buffer.concat(chunks).toString("utf8").replace(/^\uFEFF/,"")); }
      catch { throw Error("Arquivo JSON inválido."); }
    } finally { await file.close(); }
    if (data?.app !== "GameHub" || data.type !== "wishlist" || data.version !== 1 || !Array.isArray(data.items) || data.items.length > 5000) throw Error("Formato de wishlist inválido ou versão incompatível.");
    return store.wishlistChange(async list => {
      if (mode === "replace") {
        const stamp = new Date().toISOString().replace(/[-:]/g,"").replace("T","-").slice(0,15);
        let suffix = 0;
        while (true) {
          const backup = path.join(dir,"wishlist.backup-"+stamp+(suffix ? "-"+suffix : "")+".json");
          try { await fs.writeFile(backup,JSON.stringify(list,null,2),{flag:"wx"}); break; }
          catch (e) { if (e.code !== "EEXIST") throw e; suffix++; }
        }
        list.length = 0;
      }
      let added = 0, existing = 0, invalid = 0;
      for (const raw of data.items) {
        let item;
        try { item = fresh(portable(raw)); } catch { invalid++; continue; }
        const match = duplicate(list,item);
        if (match) {
          existing++;
          for (const l of item.links) if (match.links.length < 100 && !match.links.some(x => x.url === l.url)) match.links.push(l);
        } else { list.push(item); added++; }
      }
      return {added,existing,invalid};
    });
  }
  return {exportList,importList};
}
module.exports = {transfer};

