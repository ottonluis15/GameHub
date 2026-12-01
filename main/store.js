const fs = require("node:fs/promises");
const path = require("node:path");
const { randomUUID } = require("node:crypto");

const {portable:validateReview} = require("./reviewsStore");
const { jsonFiles } = require("./jsonFiles");
function createStore(dir) {
  let tail = Promise.resolve();
  function run(task) {
    const result = tail.then(task);
    tail = result.catch(() => {});
    return result;
  }
  const { read, write } = jsonFiles(dir);
  let games, settings, wishlist, reviews;
  const ready = run(async () => {
    await fs.mkdir(dir, { recursive: true });
    wishlist = await read("wishlist.json", [], value => Array.isArray(value) && value.every(item => item && typeof item.id === "string" && typeof item.name === "string" && Array.isArray(item.links)), true);
    reviews = await read("reviews.json", [], value => Array.isArray(value) && value.every(item => {
      try { validateReview(item); return typeof item.id === "string"; } catch { return false; }
    }));
    const old = await read("games.json", [], Array.isArray);
    const ids = new Set();
    games = old.filter(g => g && typeof g.exe === "string").map(g => {
      const id = typeof g.id === "string" && /^[\da-f-]{36}$/i.test(g.id) && !ids.has(g.id) ? g.id : randomUUID();
      ids.add(id);
      return { ...g, id, name: typeof g.name === "string" && g.name.trim() ? g.name : path.parse(g.exe).name,
        cover: typeof g.cover === "string" ? g.cover : "",
        source: g.source || "manual", lastPlayed: Number.isFinite(g.lastPlayed) ? g.lastPlayed : 0 };
    });
    if (JSON.stringify(old) !== JSON.stringify(games)) await write("games.json", games);
    const stored = await read("settings.json", {}, v => v && typeof v === "object" && !Array.isArray(v));
    settings = { columns: [1,2,3,4,5].includes(stored.columns) ? stored.columns : 3,
      folders: Array.isArray(stored.folders) ? stored.folders.filter(f => typeof f === "string" && path.isAbsolute(f)) : [],
      autoPrices: stored.autoPrices !== false, notifyPrices: stored.notifyPrices !== false,
      notifiedAt: Number.isFinite(stored.notifiedAt) ? stored.notifiedAt : 0,
      guideSeen: stored.guideSeen === true,
      key: typeof stored.key === "string" ? stored.key : "" };
    if (!Object.keys(stored).length) await write("settings.json", settings);
  });
  async function change(kind, edit) {
    return run(async () => {
      await ready;
      const next = structuredClone(kind === "games" ? games : kind === "wishlist" ? wishlist : kind === "reviews" ? reviews : settings);
      const result = await edit(next);
      await write(kind + ".json", next);
      if (kind === "games") games = next;
      else if (kind === "wishlist") wishlist = next;
      else if (kind === "reviews") reviews = next;
      else settings = next;
      return result;
    });
  }
  return { ready, reviews: () => reviews, reviewsChange: edit => change("reviews",edit), wishlist: () => wishlist, wishlistChange: edit => change("wishlist", edit), games: () => games, settings: () => settings,
    gamesChange: edit => change("games", edit), settingsChange: edit => change("settings", edit) };
}
module.exports = { createStore };
