/* Regras compartilhadas pelo processo principal e pelo renderer sem bundler. */
(() => {
  const normalize = text => String(text ?? "").normalize("NFD").replace(/\p{M}/gu,"").toLowerCase().trim().replace(/\s+/g," ");
  const labels = game => [...new Map([...(game.genres || []),...(game.tags || []),...(game.userTags || [])].map(t => [normalize(t),t])).values()];
  function reviewsIndex(reviews) {
    const index = new Set();
    for (const r of reviews) {
      if (!["playing","finished","dropped"].includes(r.status)) continue;
      if (r.libraryGameId) index.add("id:"+r.libraryGameId);
      if (r.steamAppId) index.add("steam:"+r.steamAppId);
      index.add("name:"+normalize(r.name));
    }
    return index;
  }
  function playState(g,index,limit) {
    if (g.playStateSource === "manual") return g.playState;
    const reviewed = index.has("id:"+g.id) || index.has("steam:"+g.steamAppId) || index.has("name:"+normalize(g.name));
    return reviewed || g.lastLaunchedAt > 0 || g.playtimeMinutes >= limit ? "played" : "unplayed";
  }
  function matchTags(game,filters) {
    if (!filters.tags?.length) return true;
    const set = new Set(labels(game).map(normalize));
    return filters.tags[filters.mode === "all" ? "every" : "some"](tag => set.has(normalize(tag)));
  }
  function eligible(g,f = {},seen = new Set()) {
    if (f.source && f.source !== g.source || f.onlyInstalled && (!g.installed || g.hidden)) return false;
    if (f.noRepeat !== false && seen.has(g.id) || !matchTags(g,f)) return false;
    if (g.rouletteOverride) return g.rouletteOverride === "include";
    return g.playState !== "played" || Boolean(f.includePlayed);
  }
  function override(g,include,includePlayed=false) {
    return include === (g.playState !== "played" || includePlayed) ? null : include ? "include" : "exclude";
  }
  function randomIndex(size,fill = a => globalThis.crypto.getRandomValues(a)) {
    if (!Number.isSafeInteger(size) || size < 1 || size > 2**32) throw Error("Quantidade inválida.");
    const limit = 2**32 - 2**32 % size, word = new Uint32Array(1);
    do {fill(word);} while (word[0] >= limit);
    return word[0] % size;
  }
  function draw(pool) {
    const copy = [...pool], winner = copy.splice(randomIndex(copy.length),1)[0], slices = [winner];
    while (copy.length && slices.length < 24) {
      const i = randomIndex(copy.length);
      slices.push(copy[i]); copy[i] = copy[copy.length-1]; copy.pop();
    }
    const target = randomIndex(slices.length);
    [slices[0],slices[target]] = [slices[target],slices[0]];
    return {winner,slices,target};
  }
  const api = {normalize,labels,reviewsIndex,playState,matchTags,eligible,override,randomIndex,draw};
  if (typeof module === "object") module.exports = api;
  else window.GameRules = Object.freeze(api);
})();
