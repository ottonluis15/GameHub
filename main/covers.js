const fs = require("node:fs/promises");
const path = require("node:path");
const { createHash, randomUUID } = require("node:crypto");
const { score } = require("./scanner");
const {artworkURL,publicImageURL,assertPublicHost}=require("./artwork");
const cached = /^covers\/[a-f0-9]{64}\.(jpg|png|webp)$/;
const bytesLimit = 12 * 1024 * 1024;
function normalizeTitle(value) {
  return value.replace(/[®™©]/g, "").normalize("NFKC").replace(/\b(?:v(?:ersion)?\.?\s*\d+(?:\.\d+)*|\d+(?:\.\d+)+|(?:game of the year|definitive|standard|deluxe|ultimate|complete|special|enhanced|collector.s)?\s*edition)\b/gi, " ").replace(/[._]+/g, " ").replace(/\s+/g, " ").trim();
}
function createCovers(dir, getKey, legendary,searchSteam,lookup) {
  let active = 0;
  const approved=url=>artworkURL(url,{gridKey:Boolean(getKey()),legendary});
  async function resolveTarget(url, allowCustom) {
    try { return new URL(approved(url)); }
    catch (err) {
      if (!allowCustom) throw err;
      const next = new URL(publicImageURL(url));
      await assertPublicHost(next.hostname, lookup);
      return next;
    }
  }
  const waiting = [];
  // As buscas manuais e automáticas compartilham os três lugares.
  async function request(url, options, read, allowCustom = false) {
    if (active >= 3) await new Promise(resolve => waiting.push(resolve));
    else active++;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      let target = await resolveTarget(url, allowCustom);
      for (let hops = 0; hops < 4; hops++) {
        const response = await fetch(target.href, { ...options, redirect: "manual", signal: controller.signal });
        if (response.ok) return await read(response);
        const location = response.headers.get("location");
        if (response.status < 300 || response.status >= 400 || !location) break;
        const next = new URL(location, target);
        const badProto = allowCustom ? !["http:", "https:"].includes(next.protocol) : next.protocol !== "https:";
        if (badProto || next.username || next.password || (options?.headers?.Authorization && next.origin !== target.origin)) break;
        await response.body?.cancel();
        target = await resolveTarget(next.href, allowCustom);
      }
      throw Error("Não foi possível baixar a imagem ou consultar a loja.");
    } finally {
      controller.abort();
      clearTimeout(timer);
      if (waiting.length) waiting.shift()();
      else active--;
    }
  }
  const json = (url, options) => request(url, options, r => r.json());
  async function download(url, { allowCustom = false } = {}) {
    const parsed = new URL(url);
    if (!["http:", "https:"].includes(parsed.protocol) || parsed.username || parsed.password) throw Error("Informe uma URL HTTP ou HTTPS.");
    const bytes = await request(url, { headers: { Accept: "image/webp,image/png,image/jpeg,image/*;q=0.8" } }, async r => {
      if (Number(r.headers.get("content-length")) > bytesLimit) throw Error("Capa muito grande.");
      const chunks = [];
      let size = 0;
      for await (const part of r.body) {
        size += part.length;
        if (size > bytesLimit) throw Error("Capa muito grande.");
        chunks.push(part);
      }
      return Buffer.concat(chunks);
    }, allowCustom);
    let ext;
    if (bytes.subarray(0,3).equals(Buffer.from([255,216,255]))) ext = "jpg";
    if (bytes.subarray(0,8).equals(Buffer.from("89504e470d0a1a0a","hex"))) ext = "png";
    if (bytes.toString("ascii",0,4) === "RIFF" && bytes.toString("ascii",8,12) === "WEBP") ext = "webp";
    if (!ext) throw Error("Use uma imagem JPEG, PNG ou WebP.");
    const relative = "covers/" + createHash("sha256").update(bytes).digest("hex") + "." + ext;
    const target = path.join(dir, relative);
    await fs.mkdir(path.dirname(target), { recursive: true });
    const tmp = target + "." + randomUUID() + ".tmp";
    try {
      await fs.writeFile(tmp, bytes);
      await fs.rename(tmp, target);
    } finally { await fs.rm(tmp, { force: true }).catch(() => {}); }
    return relative;
  }
  async function search(title, excluded = [], steamId, portable = false, background=false) {
    const term = normalizeTitle(title) || title;
    async function tryImages(urls) {
      for (const url of urls) {
        try {
          const local = await download(url);
          if (!excluded.includes(local)) return portable ? { cover: url, coverLocal: local } : local;
        } catch {}
      }
    }
    async function steamArt(id) {
      if (!/^\d+$/.test(String(id))) return;
      const root = "https://shared.steamstatic.com/store_item_assets/steam/apps/" + id + "/";
      const direct = await tryImages([root + "library_600x900.jpg"]);
      if (direct) return direct;
      try {
        const input = JSON.stringify({
          ids: [{ appid: Number(id) }],
          context: { language: "portuguese", country_code: "BR" },
          data_request: { include_assets: true }
        });
        const data = await json("https://api.steampowered.com/IStoreBrowseService/GetItems/v1/?input_json=" + encodeURIComponent(input));
        const assets = data?.response?.store_items?.[0]?.assets;
        const fmt = assets?.asset_url_format;
        if (typeof fmt === "string" && fmt.startsWith("steam/apps/") && fmt.includes("${FILENAME}") && !fmt.includes("..")) {
          const files = [...new Set([
            assets.library_capsule_2x, assets.library_capsule,
            assets.header_2x, assets.header,
            assets.main_capsule_2x, assets.main_capsule
          ].filter(f => typeof f === "string" && f.trim() && !f.includes("..") && !f.includes("://")))];
          const hashed = await tryImages(files.map(f => "https://shared.steamstatic.com/store_item_assets/" + fmt.replace("${FILENAME}", f)));
          if (hashed) return hashed;
        }
      } catch {}
      return tryImages([root + "header.jpg"]);
    }
    if (steamId) {
      const cover = await steamArt(steamId);
      if (cover) return cover;
    }
    const rank = list => list.map(item => ({ item, rank: score(term, normalizeTitle(item.name || "")) }))
      .filter(hit => hit.rank >= 0.45).sort((a,b) => b.rank - a.rank).slice(0,3).map(hit => hit.item);
    if (!steamId) {
      try {
        const hits = await searchSteam(term,undefined,background);
        for (const item of rank(hits)) {
          const cover = await steamArt(item.id);
          if (cover) return cover;
        }
      } catch {}
    }
    const key = getKey();
    if (key) {
      const options = { headers: { Authorization: "Bearer " + key } };
      const root = "https://www.steamgriddb.com/api/v2/";
      if (steamId && /^\d+$/.test(String(steamId))) {
        try {
          const grids = await json(root + "grids/steam/" + Number(steamId) + "?dimensions=600x900", options);
          const cover = await tryImages((grids.data || []).slice(0,8).map(g => g.url));
          if (cover) return cover;
        } catch {}
      }
      try {
        const hits = await json(root + "search/autocomplete/" + encodeURIComponent(term), options);
        for (const hit of rank(hits.data || [])) {
          const grids = await json(root + "grids/game/" + Number(hit.id) + "?dimensions=600x900", options);
          const cover = await tryImages((grids.data || []).slice(0,8).map(g => g.url));
          if (cover) return cover;
        }
      } catch {}
    }
    return "";
  }
  const images = new Map();
  async function cachedRemote(url, allowCustom = false) {
    const index = path.join(dir,"cache","images");
    const name = createHash("sha256").update(url).digest("hex");
    await fs.mkdir(index,{recursive:true});
    const files = require("./jsonFiles").jsonFiles(index);
    const local = await files.read(name,null,v => typeof v === "string" && cached.test(v));
    if (local && await fs.access(path.join(dir,local)).then(() => true,() => false)) return local;
    const downloaded = await download(url, { allowCustom });
    await files.write(name,downloaded);
    return downloaded;
  }
  function remote(url, { allowCustom = false } = {}) {
    const key = (allowCustom ? "c:" : "t:") + url;
    if (!images.has(key)) images.set(key,cachedRemote(url, allowCustom).finally(() => images.delete(key)));
    return images.get(key);
  }
  return { search, download, remote };
}
module.exports = { createCovers, cached, normalizeTitle };
