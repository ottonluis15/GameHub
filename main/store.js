const fs = require("node:fs/promises");
const path = require("node:path");
const { randomUUID } = require("node:crypto");

const {portable:validateReview} = require("./reviewsStore");
const {migrate,uuid} = require("./librarySync");
const {reviewsIndex,playState} = require("../shared/roulette");
const { jsonFiles } = require("./jsonFiles");
function createStore(dir) {
  let tail = Promise.resolve();
  function run(task) {
    const result = tail.then(task);
    tail = result.catch(() => {});
    return result;
  }
  const { read, write } = jsonFiles(dir);
  let games, settings, wishlist, reviews, roulette, reviewKeys;
  const ready = run(async () => {
    await fs.mkdir(dir, { recursive: true });
    wishlist = await read("wishlist.json", [], value => Array.isArray(value) && value.every(item => item && typeof item.id === "string" && typeof item.name === "string" && Array.isArray(item.links)), true);
    reviews = await read("reviews.json", [], value => Array.isArray(value) && value.every(item => {
      try { validateReview(item); return typeof item.id === "string"; } catch { return false; }
    }));
    reviewKeys = reviewsIndex(reviews);
    roulette = await read("roulette.json",{history:[],presets:[]},v => v && Array.isArray(v.history) && Array.isArray(v.presets));
    const old = await read("games.json", [], Array.isArray);
    const ids = new Set();
    games = old.filter(g => g && typeof g === "object" && (g.exe || g.name)).map(g => {
      const id = uuid.test(g.id) && !ids.has(g.id) ? g.id : randomUUID();
      ids.add(id);
      return migrate({...g,id,name:g.name || path.parse(g.exe).name});
    });
    const stored = await read("settings.json", {}, v => v && typeof v === "object" && !Array.isArray(v));
    settings = {steamCipher:typeof stored.steamCipher === "string" ? stored.steamCipher : "",steamProfile:stored.steamProfile || "",
      steamAuto:stored.steamAuto !== false,steamSyncAt:Number(stored.steamSyncAt) || 0,
      legendaryPath:stored.legendaryPath || "",steamSpy:stored.steamSpy === true,genresPaused:stored.genresPaused === true,
      playLimit:Number.isInteger(stored.playLimit) && stored.playLimit > 0 ? stored.playLimit : 30, columns: [1,2,3,4,5].includes(stored.columns) ? stored.columns : 3,
      folders: Array.isArray(stored.folders) ? stored.folders.filter(f => typeof f === "string" && path.isAbsolute(f)) : [],
      autoPrices: stored.autoPrices !== false, notifyPrices: stored.notifyPrices !== false,
      notifiedAt: Number.isFinite(stored.notifiedAt) ? stored.notifiedAt : 0,
      guideSeen: stored.guideSeen === true,
      key: typeof stored.key === "string" ? stored.key : "" };
    for (const g of games) g.playState = playState(g,reviewKeys,settings.playLimit);
    if (JSON.stringify(old) !== JSON.stringify(games)) await write("games.json",games);
    if (!Object.keys(stored).length) await write("settings.json", settings);
  });
  async function change(kind, edit) {
    return run(async () => {
      await ready;
      const next = structuredClone(kind === "games" ? games : kind === "wishlist" ? wishlist : kind === "reviews" ? reviews : kind === "roulette" ? roulette : settings);
      const result = await edit(next);
      if (kind === "games") for (const g of next) g.playState = playState(g,reviewKeys,settings.playLimit);
      await write(kind + ".json", next);
      if (kind === "games") games = next;
      else if (kind === "wishlist") wishlist = next;
      else if (kind === "reviews") reviews = next;
      else if (kind === "roulette") roulette = next;
      else settings = next;
      if (kind === "reviews" || kind === "settings") {
        if (kind === "reviews") reviewKeys = reviewsIndex(reviews);
        const states = games.map(g => playState(g,reviewKeys,settings.playLimit));
        if (games.some((g,i) => g.playState !== states[i])) {
          const updated = games.map((g,i) => ({...g,playState:states[i]}));
          await write("games.json",updated); games = updated;
        }
      }
      return result;
    });
  }
  return { ready, roulette:() => roulette,rouletteChange:edit => change("roulette",edit),reviews: () => reviews, reviewsChange: edit => change("reviews",edit), wishlist: () => wishlist, wishlistChange: edit => change("wishlist", edit), games: () => games, settings: () => settings,
    gamesChange: edit => change("games", edit), settingsChange: edit => change("settings", edit) };
}
module.exports = { createStore };
