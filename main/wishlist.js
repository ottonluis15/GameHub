const {createSteam} = require("./steamStore");
const {transfer} = require("./transfer");
const {url, get, save} = require("./wishlistStore");
const {shell,dialog,net} = require("electron");
function bindWishlist({dir,store,covers,window,handle,emit,string}) {
  const steam = createSteam(dir,() => net.isOnline());
  const files = transfer(dir,store,dialog,window);
  const pending = new Map();
  let workers = 0;
  function queue(items) {
    for (const item of items) if (!item.coverLocal) pending.set(item.id,item);
    while (pending.size && workers < 3) void worker();
  }
  async function worker() {
    workers++;
    try {
      while (pending.size) {
        const [id,item] = pending.entries().next().value;
        pending.delete(id);
        try {
          const found = item.cover ? {cover:item.cover,coverLocal:await covers.remote(item.cover)} :
            await covers.search(item.name,[],item.steamAppId,true);
          if (!found) continue;
          await store.wishlistChange(list => {
            const current = list.find(g => g.id === id);
            if (current && current.name === item.name && current.cover === item.cover && !current.coverLocal) Object.assign(current,found);
          });
          emit("wishlist");
        } catch { /* A capa permanece opcional quando a rede está indisponível. */ }
      }
    } finally { workers--; }
  }
  const record = async (id,steamId,result) => {
    const steamName = typeof result.data.name === "string" ? result.data.name.trim() : "";
    const needsUpdate = item => item.id === id && item.steamAppId === steamId &&
      (item.lastDetailsAt == null || item.lastDetailsAt < result.at ||
        (item.lastDetailsAt === result.at && item.steamName !== steamName));
    if (!store.wishlist().some(needsUpdate)) return;
    await store.wishlistChange(list => {
      const i = list.find(needsUpdate);
      if (i) Object.assign(i,{steamName,lastDetailsAt:result.at,price:result.data.price});
    });
    emit("wishlist");
  };
  handle("wishlist:list",0,() => store.wishlist());
  async function persist(raw,id) {
    const item = await store.wishlistChange(list => save(list,raw,id));
    queue([item]); emit("wishlist");
    if (item.steamAppId) {
      void steam.details(item.steamAppId,false)
        .then(result => record(item.id,item.steamAppId,result))
        .catch(() => {}); // O nome cadastrado continua disponível sem a Steam.
    }
    return item;
  }
  handle("wishlist:add",1,raw => persist(raw));
  handle("wishlist:update",2,(id,raw) => { get(store.wishlist(),id); return persist(raw,id); });
  handle("wishlist:remove",1,id => store.wishlistChange(list => {list.splice(list.indexOf(get(list,id)),1);}));
  handle("wishlist:lookup",2,steam.details);
  handle("wishlist:details",2,async (id,force) => {
    const item = get(store.wishlist(),id);
    const result = await steam.details(item.steamAppId,force);
    await record(id,item.steamAppId,result);
    return result;
  });
  handle("wishlist:search-steam",1,name => steam.search(string(name,512)));
  handle("wishlist:find-cover",1,name => covers.search(string(name,512),[],null,true));
  handle("wishlist:image",1,href => covers.remote(url(href)));
  handle("shell:open-external",1,href => shell.openExternal(url(href)));
  handle("wishlist:export",0,files.exportList);
  handle("wishlist:import",1,async mode => {
    const result = await files.importList(mode);
    if (result) {emit("wishlist"); queue(store.wishlist());}
    return result;
  });
  let job;
  handle("wishlist:cancel-prices",0,() => {if (job) job.cancelled = true;});
  handle("wishlist:refresh-prices",0,async () => {
    if (job) throw Error("Já existe uma atualização em andamento.");
    job = {cancelled:false};
    const items = store.wishlist().filter(i => i.steamAppId);
    let done = 0, failed = 0;
    try {
      for (const item of items) {
        if (job.cancelled) break;
        emit("prices",{done,total:items.length});
        try {
          const result = await steam.details(item.steamAppId,true);
          if (result.offline) failed++;
          await record(item.id,item.steamAppId,result);
        } catch { failed++; }
        done++;
      }
      return {done,failed,cancelled:job.cancelled};
    } finally {job = null; emit("prices",null);}
  });
}
module.exports = {bindWishlist};

