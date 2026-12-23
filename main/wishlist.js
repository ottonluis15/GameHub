const {transfer} = require("./transfer");
const {url, get, save} = require("./wishlistStore");
const {createUpdater,recordPrice} = require("./priceUpdater");
const reviews = require("./reviewsStore");
const {shell,dialog,net,Notification} = require("electron");
function bindWishlist({dir,store,covers,window,handle,emit,string,steam}) {

  const files = transfer(dir,store,dialog,window);
  const pending = new Map();
  let workers = 0;
  function queue(items,type = "wishlist") {
    for (const item of items) if (!item.coverLocal) pending.set(item.id,{item,type});
    while (pending.size && workers < 3) void worker();
  }
  async function worker() {
    workers++;
    try {
      while (pending.size) {
        const [id,{item,type}] = pending.entries().next().value;
        pending.delete(id);
        try {
          const found = item.cover ? {cover:item.cover,coverLocal:await covers.remote(item.cover, { allowCustom: true })} :
            await covers.search(item.name,[],item.steamAppId,true,true);
          if (!found) continue;
          await store[type+"Change"](list => {
            const current = list.find(g => g.id === id);
            if (current && current.name === item.name && current.cover === item.cover && !current.coverLocal) Object.assign(current,found);
          });
          emit(type);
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
      if (i) {
        if (result.data.price && result.at > (i.priceCheckedAt || i.lastDetailsAt || 0)) recordPrice(i,{...result.data.price,currency:result.data.price.final != null ? "BRL" : null},result.at);
        Object.assign(i,{steamName,lastDetailsAt:result.at});
      }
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
    const latest = store.wishlist().find(g => g.id === id && g.steamAppId === item.steamAppId);
    if (latest?.priceCheckedAt > result.at) return {...result,data:{...result.data,price:latest.price}};
    return result;
  });
  handle("wishlist:search-steam",1,name => steam.search(string(name,512)));
  handle("wishlist:find-cover",1,name => covers.search(string(name,512),[],null,true));
  handle("wishlist:image",1,href => covers.remote(url(href), { allowCustom: true }));
  handle("shell:open-external",1,href => shell.openExternal(url(href)));
  handle("wishlist:export",0,files.exportList);
  handle("wishlist:import",1,async mode => {
    const result = await files.importList(mode);
    if (result) {emit("wishlist"); queue(store.wishlist());}
    return result;
  });
  const journal = transfer(dir,store,dialog,window,"reviews");
  handle("reviews:list",0,store.reviews);
  async function saveReview(raw,id) {
    const item = await store.reviewsChange(list => reviews.save(list,raw,id,store.games()));
    if (!item.duplicate) {queue([item],"reviews"); emit("reviews");}
    return item;
  }
  handle("reviews:add",1,raw => saveReview(raw));
  handle("reviews:update",2,(id,raw) => {get(store.reviews(),id); return saveReview(raw,id);});
  handle("reviews:link",2,(id,steamAppId) => store.reviewsChange(list => {
    const item = get(list,id);
    return reviews.save(list,{...item,steamAppId},id,store.games());
  }));
  handle("reviews:details",2,(id,force) => steam.details(get(store.reviews(),id).steamAppId,force,false));
  handle("reviews:remove",1,id => store.reviewsChange(list => {list.splice(list.indexOf(get(list,id)),1);}));
  handle("reviews:export",0,journal.exportList);
  handle("reviews:import",1,async mode => {
    const result = await journal.importList(mode);
    if (result) {queue(store.reviews(),"reviews"); emit("reviews");}
    return result;
  });
  const updater = createUpdater({store,steam,online:() => net.isOnline(),publish:state => {
    const w = window();
    if (w && !w.isDestroyed()) w.webContents.send("prices:on-progress",state);
  },notify:count => {
    if (!Notification.isSupported()) return false;
    const note = new Notification({title:"GameHub · Wishlist",body:count === 1 ? "Um jogo ficou mais barato ou entrou em promoção." :
      count+" jogos ficaram mais baratos ou entraram em promoção."});
    note.on("click",() => {
      const w = window();
      if (!w || w.isDestroyed()) return;
      if (w.isMinimized()) w.restore();
      w.show(); w.focus(); emit("open-wishlist");
    });
    note.show(); return true;
  }});
  handle("prices:status",0,updater.status);
  handle("prices:run-now",0,updater.run);
  handle("prices:cancel",0,updater.cancel);
  handle("prices:setting",2,(key,value) => {
    if (!["autoPrices","notifyPrices"].includes(key) || typeof value !== "boolean") throw Error("Configuração inválida.");
    return store.settingsChange(s => {s[key] = value;});
  });
  const startPrices = updater.start.bind(updater);
  updater.start = () => {
    startPrices();
    if (net.isOnline()) {
      queue(store.wishlist().filter(i => i.cover && !i.coverLocal), "wishlist");
      queue(store.reviews().filter(i => i.cover && !i.coverLocal), "reviews");
    }
  };
  return updater;
}
module.exports = {bindWishlist};
