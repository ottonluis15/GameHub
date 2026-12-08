const {normalize} = require("../shared/roulette");
const week = 7*86400000, month = 30*86400000;
function confident(name,choices) {
  const exact = choices.filter(c => normalize(c.name) === normalize(name));
  if (exact.length) return exact.length === 1 ? exact[0] : null;
  const close = choices.filter(c => c.rank >= .97);
  return close.length === 1 && choices.filter(c => c.rank >= .90).length === 1 ? close[0] : null;
}
function enrich({store,steam,emit,online}) {
  let timer, controller, closed = false, cursor = 0;
  let state = {running:false,done:0,total:0};
  function plan(ms=1800) {
    clearTimeout(timer);
    if (!closed && !store.settings().genresPaused && !controller) timer = setTimeout(tick,ms);
  }
  function publish(running,done,total) {state={running,done,total}; emit("genres",state);}
  async function tick() {
    if (controller || closed || store.settings().genresPaused) return;
    if (!online() || steam.busy()) {plan(3500);return;}
    const games = store.games(), now = Date.now(), spy = store.settings().steamSpy;
    const due = games.filter(g => (g.genreCheckedAt || 0)+week < now ||
      (spy && g.steamAppId && (g.spyCheckedAt || 0)+month < now));
    if (!due.length) {publish(false,games.length,games.length);plan(60000);return;}
    const g = due[cursor % due.length], patch = {};
    controller = new AbortController();
    const signal = controller.signal;
    publish(true,games.length-due.length,games.length);
    try {
      let id = g.steamAppId;
      if ((g.genreCheckedAt || 0)+week < now) {
        if (!id) id = confident(g.name,await steam.search(g.name,signal,true))?.id;
        if (id) {
          const result = await steam.details(id,false,false,signal,true);
          if (result.offline) throw Error("Offline");
          patch.steamAppId=id; patch.genres=result.data.genres;
          patch.categories=result.data.categories || [];
        }
        patch.genreCheckedAt=now;
      }
      if (id && spy && (g.spyCheckedAt || 0)+month < now) {
        try {
          const r = await fetch("https://steamspy.com/api.php?request=appdetails&appid="+id,{redirect:"error",signal:AbortSignal.any([signal,AbortSignal.timeout(8000)])});
          if (r.ok) {
            const tags = (await r.json()).tags;
            patch.communityTags = Object.entries(tags || {}).filter(([t,v]) => t.length <= 80 && Number.isFinite(v) && v>0)
              .sort((a,b)=>b[1]-a[1]).slice(0,8).map(([t])=>t);
          }
        } catch {}
        patch.spyCheckedAt=now;
      }
      signal.throwIfAborted();
      await store.gamesChange(list => {
        signal.throwIfAborted();
        const current=list.find(i=>i.id===g.id);
        if (!current || current.name!==g.name || current.steamAppId!==g.steamAppId) return;
        Object.assign(current,patch);
        current.tags=[...new Set([...(current.categories || []),...(store.settings().steamSpy ? current.communityTags || [] : [])])];
      });
      emit("library");
    } catch {cursor++;}
    finally {controller=null;plan();}
  }
  return {plan,status:()=>state,async pause(value) {
    controller?.abort();clearTimeout(timer);
    await store.settingsChange(s=>{s.genresPaused=value;});publish(false,state.done,state.total);
    if (!value) plan();
  },close(){closed=true;clearTimeout(timer);controller?.abort();}};
}
module.exports={enrich,confident};
