const interval = 6*3600000;
function batchPrice(row,previous) {
  if (row?.success !== true || !row.data || typeof row.data !== "object") return null;
  const p = row.data.price_overview;
  if (p === undefined) return {free:row.data.is_free === true || previous?.free === true,initial:null,final:null,discount:0,currency:null};
  if (!p || p.currency !== "BRL" || ![p.final,p.initial,p.discount_percent].every(n => Number.isSafeInteger(n) && n >= 0) ||
      p.final > p.initial || p.discount_percent > 100) return null;
  return {free:false,initial:p.initial,final:p.final,discount:p.discount_percent,currency:p.currency};
}
function recordPrice(item,price,at) {
  const old = item.price;
  const prior = Number.isFinite(old?.final) ? old.final : null;
  const cheaper = prior !== null && Number.isFinite(price.final) && price.final < prior;
  const sale = old && old.discount === 0 && price.discount > 0;
  if (!item.lowestSeen && prior !== null && (item.priceCheckedAt || item.lastDetailsAt))
    item.lowestSeen = {final:prior,at:item.priceCheckedAt || item.lastDetailsAt};
  if (Number.isFinite(price.final) && (!item.lowestSeen || price.final < item.lowestSeen.final))
    item.lowestSeen = {final:price.final,at};
  Object.assign(item,{previousFinal:prior,price,priceCheckedAt:at});
  return {cheaper,notify:cheaper || sale};
}
function createUpdater({store,steam,online,publish,notify}) {
  let job, controller, first, timer, closed = false;
  function lastCheck() {
    return store.wishlist().reduce((t,i) => Math.max(t,i.priceCheckedAt || i.lastDetailsAt || 0),0);
  }
  let state = {running:false,offline:!online(),last:lastCheck()};
  function send(extra) { state = {...state,...extra}; publish(state); }
  async function update(signal) {
    const ids = [...new Set(store.wishlist().filter(i => i.steamAppId &&
      Date.now()-(i.priceCheckedAt || i.lastDetailsAt || 0) >= interval).map(i => i.steamAppId))];
    let cheaper = 0, promos = 0, alerts = 0, failed = 0;
    send({running:true,finished:false});
    try {
      for (let start = 0; start < ids.length && online(); start += 25) {
        const batch = ids.slice(start,start+25);
        let data;
        try { data = await steam.prices(batch,signal); }
        catch (err) { signal.throwIfAborted(); failed += batch.length; continue; }
        const catalog = new Map(store.wishlist().map(i => [i.steamAppId,i]));
        for (const id of batch) {
          const row = data?.[id];
          if (row?.success !== true || !row.data || typeof row.data !== "object" ||
              row.data.price_overview !== undefined || typeof catalog.get(id)?.price?.free === "boolean") continue;
          try {
            const {data:details} = await steam.details(id,false,false,signal);
            row.data.is_free = details.free === true;
          } catch { signal.throwIfAborted(); }
        }
        signal.throwIfAborted();
        await store.wishlistChange(list => {
          signal.throwIfAborted();
          for (const item of list) {
            if (!batch.includes(item.steamAppId)) continue;
            const price = batchPrice(data?.[item.steamAppId],item.price);
            if (!price) { failed++; continue; }
            const change = recordPrice(item,price,Date.now());
            if (change.cheaper) cheaper++;
            if (change.notify) alerts++;
            if (price.discount) promos++;
          }
        });
        send({running:true});
      }
    } catch { failed++; }
    finally {
      if (!closed) {
        const last = lastCheck();
        send({running:false,cancelled:signal.aborted,offline:!online() || (!signal.aborted && failed>0),last,promos,cheaper,finished:!signal.aborted && ids.length>0});
      }
    }
    const settings = store.settings();
    if (!signal.aborted && alerts && settings.notifyPrices && Date.now()-settings.notifiedAt >= interval && notify(alerts))
      await store.settingsChange(s => {s.notifiedAt = Date.now();});
    return state;
  }
  function run() {
    if (closed) return Promise.resolve(state);
    if (!job) {
      controller = new AbortController();
      job = update(controller.signal).finally(() => {job = null;});
    }
    return job;
  }
  async function auto() {
    try { if (store.settings().autoPrices) await run(); }
    finally { if (!closed) timer = setTimeout(() => auto().catch(() => {}),interval); }
  }
  return {run,status:() => state,cancel:() => controller?.abort(),
    start() {first = setTimeout(() => auto().catch(() => {}),3000);},
    close() {closed = true; clearTimeout(first); clearTimeout(timer); controller?.abort();}};
}
module.exports = {createUpdater,recordPrice};
