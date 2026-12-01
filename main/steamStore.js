const path = require("node:path");
const fs = require("node:fs/promises");
const { jsonFiles } = require("./jsonFiles");
const { normalizeTitle } = require("./covers");
const { score } = require("./scanner");
const { appId } = require("./wishlistStore");
const hour = 3600000;
const {setTimeout:wait} = require("node:timers/promises");
function createSteam(dir, online = () => true) {
  const folder = path.join(dir,"cache","appdetails");
  const files = jsonFiles(folder);
  let tail = Promise.resolve(), last = 0;
  function request(endpoint,signal) {
    const result = tail.then(async () => {
      signal?.throwIfAborted();
      await wait(Math.max(0,last + 1500 - Date.now()),undefined,{signal});
      signal?.throwIfAborted();
      last = Date.now();
      const response = await fetch("https://store.steampowered.com/api/" + endpoint, {signal:signal ? AbortSignal.any([signal,AbortSignal.timeout(8000)]) : AbortSignal.timeout(8000)});
      if (!response.ok) throw Error("A Steam está indisponível.");
      return response.json();
    });
    tail = result.catch(() => {});
    return result;
  }
  async function search(name) {
    const term = normalizeTitle(name) || name;
    const data = await request("storesearch/?l=portuguese&cc=br&term="+encodeURIComponent(term));
    if (!Array.isArray(data.items)) throw Error("Resposta inesperada da Steam.");
    return data.items.filter(i => Number.isSafeInteger(i.id) && i.id > 0 && typeof i.name === "string")
      .map(i => ({id:i.id,name:i.name,cover:i.tiny_image || "",rank:score(term,normalizeTitle(i.name))}))
      .sort((a,b) => b.rank-a.rank).slice(0,5);
  }
  const pending = new Map();
  async function load(id,force,showPrice,signal) {
    await fs.mkdir(folder,{recursive:true});
    const file = id+".json";
    const old = await files.read(file,null,v => v && v.data && Number.isFinite(v.at) && Number.isFinite(v.metadataAt));
    if (old && !online()) return {...old, offline:true};
    if (!force && old && (!showPrice || Date.now()-old.at < 6*hour) && Date.now()-old.metadataAt < 168*hour) return old;
    try {
      const result = await request("appdetails?cc=br&l=portuguese&appids="+id+(showPrice ? "" : "&filters=basic,genres,release_date,developers,publishers"),signal);
      const raw = result[id]?.data;
      if (!result[id]?.success || !raw?.name) throw Error("Detalhes indisponíveis na Steam.");
      const at = Date.now();
      const keep = !force && old && at-old.metadataAt < 168*hour;
      const data = keep ? {...old.data} : {
        name:raw.name,description:String(raw.short_description || "").replace(/<[^>]*>/g,"").replace(/&amp;/g,"&").replace(/&quot;/g,'"'),
        genres:(raw.genres || []).map(g => g.description),developers:raw.developers || [],
        publishers:raw.publishers || [],release:raw.release_date?.date || "",header:raw.header_image || ""
      };
      data.free = raw.is_free === true;
      if (showPrice) {
        const p = raw.price_overview;
        data.price = { free:raw.is_free === true, initial:p?.currency === "BRL" ? p.initial : null,
        final:p?.currency === "BRL" ? p.final : null, discount:p?.discount_percent || 0,
        initialFormatted:p?.initial_formatted || "",finalFormatted:p?.final_formatted || "" };
      } else if (old?.data.price) data.price = old.data.price;
      const entry = {at:showPrice ? at : old?.at || 0,metadataAt:keep ? old.metadataAt : at,data};
      await files.write(file,entry);
      return entry;
    } catch (err) {
      if (old) return {...old,offline:true};
      throw Error("Não foi possível consultar a Steam. Confira sua conexão.");
    }
  }
  function details(id,force,showPrice = true,signal) {
    appId(id);
    if (typeof force !== "boolean") throw Error("Atualização inválida.");
    const key = id+":"+force+":"+showPrice;
    if (!pending.has(key)) pending.set(key,(async () => {
      await Promise.allSettled([...pending].filter(([k]) => k.startsWith(id+":")).map(([,p]) => p));
      signal?.throwIfAborted();
      const entry = await load(id,force,showPrice,signal);
      if (showPrice) return entry;
      const {price,...data} = entry.data;
      return {...entry,at:entry.metadataAt,data:{...data,free:data.free ?? price?.free}};
    })().finally(() => pending.delete(key)));
    return pending.get(key);
  }
  return {search,details, prices:(ids,signal) => request("appdetails?filters=price_overview&cc=br&appids="+ids.join(","),signal)};
}
module.exports = {createSteam};

