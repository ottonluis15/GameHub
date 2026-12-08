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
  const foreground=[],background=[];
  let draining=false,last=0,retryAt=0,backoff=1500;
  async function drain() {
    if(draining)return;
    draining=true;
    try {
      while(foreground.length || background.length) {
        await wait(Math.max(0,last+1500-Date.now()));
        const task=foreground.shift() || background.shift();
        try {
          task.signal?.throwIfAborted();
          if(Date.now()<retryAt)throw Error("A Steam limitou as consultas. Tente novamente mais tarde.");
          last=Date.now();
          const timeout=AbortSignal.timeout(8000);
          const response=await fetch("https://store.steampowered.com/api/"+task.endpoint,{redirect:"error",
            signal:task.signal?AbortSignal.any([task.signal,timeout]):timeout});
          if(response.status===429){
            backoff=Math.min(300000,backoff*2);
            retryAt=Date.now()+Math.max(backoff,(Number(response.headers.get("retry-after"))||0)*1000);
          }
          if(!response.ok)throw Error("A Steam está indisponível.");
          backoff=1500;task.resolve(await response.json());
        } catch(err){task.reject(err);}
      }
    } finally {draining=false;}
  }
  function request(endpoint,signal,low=false) {
    return new Promise((resolve,reject)=>{
      (low?background:foreground).push({endpoint,signal,resolve,reject});void drain();
    });
  }
  async function search(name,signal,low=false) {
    const term = normalizeTitle(name) || name;
    const data = await request("storesearch/?l=portuguese&cc=br&term="+encodeURIComponent(term),signal,low);
    if (!Array.isArray(data.items)) throw Error("Resposta inesperada da Steam.");
    return data.items.filter(i => Number.isSafeInteger(i.id) && i.id > 0 && typeof i.name === "string")
      .map(i => ({id:i.id,name:i.name,cover:i.tiny_image || "",rank:score(term,normalizeTitle(i.name))}))
      .sort((a,b) => b.rank-a.rank).slice(0,5);
  }
  const pending = new Map();
  async function load(id,force,showPrice,signal,low) {
    await fs.mkdir(folder,{recursive:true});
    const file = id+".json";
    const old = await files.read(file,null,v => v && v.data && Number.isFinite(v.at) && Number.isFinite(v.metadataAt));
    if (old && !online()) return {...old, offline:true};
    if (!force && old && Array.isArray(old.data.categories) && (!showPrice || Date.now()-old.at < 6*hour) && Date.now()-old.metadataAt < 168*hour) return old;
    try {
      const result = await request("appdetails?cc=br&l=portuguese&appids="+id+(showPrice ? "" : "&filters=basic,genres,categories,release_date,developers,publishers"),signal,low);
      const raw = result[id]?.data;
      if (!result[id]?.success || !raw?.name) throw Error("Detalhes indisponíveis na Steam.");
      const at = Date.now();
      const keep = !force && old && at-old.metadataAt < 168*hour;
      const data = keep ? {...old.data} : {
        name:raw.name,description:String(raw.short_description || "").replace(/<[^>]*>/g,"").replace(/&amp;/g,"&").replace(/&quot;/g,'"'),
        genres:(raw.genres || []).map(g => g.description),developers:raw.developers || [],
        publishers:raw.publishers || [],release:raw.release_date?.date || "",header:raw.header_image || ""
      };
      data.categories = (raw.categories || []).map(c => c.description).filter(v => typeof v === "string");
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
  function details(id,force,showPrice = true,signal,low=false) {
    appId(id);
    if (typeof force !== "boolean") throw Error("Atualização inválida.");
    const key = id+":"+force+":"+showPrice+(signal ? (low ? ":background" : ":abortable") : "");
    if (!pending.has(key)) pending.set(key,(async () => {
      await Promise.allSettled([...pending].filter(([k]) => k.startsWith(id+":")).map(([,p]) => p));
      signal?.throwIfAborted();
      const entry = await load(id,force,showPrice,signal,low);
      if (showPrice) return entry;
      const {price,...data} = entry.data;
      return {...entry,at:entry.metadataAt,data:{...data,free:data.free ?? price?.free}};
    })().finally(() => pending.delete(key)));
    return pending.get(key);
  }
  return {busy:() => draining || Date.now() < retryAt,search,details, prices:(ids,signal) => request("appdetails?filters=price_overview&cc=br&appids="+ids.join(","),signal)};
}
module.exports = {createSteam};
