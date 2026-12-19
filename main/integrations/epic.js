const path = require("node:path");
const fs = require("node:fs/promises");
const exec = require("node:util").promisify(require("node:child_process").execFile);
const component = v => typeof v === "string" && /^[a-zA-Z0-9._-]{1,128}$/.test(v) && v !== "." && v !== "..";
function executable(root,relative) {
  if (typeof root !== "string" || !path.win32.isAbsolute(root) || typeof relative !== "string" || !/\.exe$/i.test(relative)) return "";
  const file = path.win32.resolve(root,relative), rel = path.win32.relative(root,file);
  return rel && !rel.startsWith("..") && !path.win32.isAbsolute(rel) ? file : "";
}
function manifest(raw) {
  if (!raw || raw.bIsIncompleteInstall || raw.MainGameAppName && raw.MainGameAppName !== raw.AppName ||
      !component(raw.AppName) || typeof raw.DisplayName !== "string" || !raw.DisplayName.trim()) return null;
  const exe = executable(raw.InstallLocation,raw.LaunchExecutable);
  if (!exe) return null;
  return {source:"Epic",name:raw.DisplayName.trim().slice(0,512),installed:true,exe,epicAppName:raw.AppName,
    epicNamespace:component(raw.CatalogNamespace) ? raw.CatalogNamespace : undefined,
    epicCatalogItemId:component(raw.CatalogItemId) ? raw.CatalogItemId : undefined};
}
function coverFromImages(images) {
  if (!Array.isArray(images)) return undefined;
  for (const type of ["DieselGameBoxTall","DieselGameBox","Thumbnail"]) {
    const image = images.find(i => i?.type === type && typeof i.url === "string" && i.url.length <= 4096 && /^https:\/\//i.test(i.url));
    if (image) return image.url;
  }
}
function isNonGame(catalogItem, namespace) {
  if (namespace === "ue") return true;
  if (catalogItem?.mainGameItem) return true;
  const cats = Array.isArray(catalogItem?.categories) ? catalogItem.categories : [];
  if (cats.some(c => { const p = typeof c === "string" ? c : c?.path; return p === "engines" || String(p || "").startsWith("engines/"); })) return true;
  const platforms = (Array.isArray(catalogItem?.releaseInfo) ? catalogItem.releaseInfo : [])
    .flatMap(r => Array.isArray(r?.platform) ? r.platform : [])
    .filter(p => typeof p === "string" && p.trim());
  if (platforms.length && !platforms.some(p => /^win(dows|32|64)?$/i.test(p.trim()))) return true;
  return false;
}
function parseInstallations(raw) {
  if (typeof raw !== "string") return [];
  const entries = new Map();
  for (const line of raw.replace(/^\uFEFF/, "").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    let row;
    try { row = JSON.parse(trimmed); } catch { continue; }
    if (!row || typeof row !== "object" || typeof row.installationId !== "string" || !row.installationId.trim()) continue;
    const id = row.installationId.trim();
    if (row.removed === true || row.deleted === true || row.tombstone === true || Boolean(row.removedAt) || row.op === "remove" || row.type === "remove") {
      entries.delete(id);
    } else {
      entries.set(id, row);
    }
  }
  return [...entries.values()].filter(row =>
    row.complete === true &&
    !row.parentInstallationId &&
    (!row.platform || /^win(dows|32|64)?$/i.test(String(row.platform))) &&
    component(row.artifactId) &&
    typeof row.dir === "string" && path.win32.isAbsolute(row.dir)
  );
}
function buildCatalogMap(catalogData) {
  const map = new Map();
  if (!catalogData?.items || typeof catalogData.items !== "object") return map;
  for (const [id, entry] of Object.entries(catalogData.items)) {
    const item = entry?.item || entry;
    if (item && typeof item === "object") map.set(id, item);
  }
  return map;
}
function buildPlaytimeMap(playtimeData) {
  const map = new Map();
  if (!Array.isArray(playtimeData?.items)) return map;
  for (const row of playtimeData.items) {
    if (component(row?.artifactId) && Number.isFinite(row.totalTime) && row.totalTime >= 0) {
      map.set(row.artifactId, Math.floor(row.totalTime / 60));
    }
  }
  return map;
}
function buildLastPlayedMap(lastPlayedData, accountId) {
  const map = new Map();
  if (!lastPlayedData || typeof lastPlayedData !== "object") return map;
  const buckets = accountId && lastPlayedData[accountId] && typeof lastPlayedData[accountId] === "object"
    ? [lastPlayedData[accountId]]
    : Object.values(lastPlayedData).filter(v => v && typeof v === "object" && !Array.isArray(v));
  const record = (k, ms) => {
    const prev = map.get(k);
    if (prev == null || ms > prev) map.set(k, ms);
  };
  for (const bucket of buckets) {
    for (const [key, value] of Object.entries(bucket)) {
      const ms = typeof value === "string" ? Date.parse(value) : NaN;
      if (!Number.isFinite(ms) || ms <= 0) continue;
      record(key, ms);
      const appName = key.split(":").at(-1);
      if (component(appName)) record(appName, ms);
    }
  }
  return map;
}
function parseV2Library(libraryData, catalogData, playtimeData, lastPlayedData, accountId) {
  if (!Array.isArray(libraryData?.items)) return { games: [], invalid: 0 };
  const catalogByItem = buildCatalogMap(catalogData);
  const playtimeByApp = buildPlaytimeMap(playtimeData);
  const lastPlayedByKey = buildLastPlayedMap(lastPlayedData, accountId);
  let invalid = 0;
  const games = [];
  for (const row of libraryData.items) {
    if (!row || typeof row !== "object") { invalid++; continue; }
    if (row.owned === false || (row.recordType && row.recordType !== "APPLICATION")) continue;
    const ns = row.appId?.namespaceId, itemId = row.appId?.itemId, appName = row.appId?.appName;
    if (!component(appName)) { invalid++; continue; }
    const catItem = catalogByItem.get(itemId);
    if (isNonGame(catItem, ns)) continue;
    const name = (typeof catItem?.title === "string" && catItem.title.trim()) || (typeof row.title === "string" && row.title.trim());
    if (!name) { invalid++; continue; }
    const storeCover = coverFromImages(catItem?.keyImages);
    const playtimeMinutes = playtimeByApp.get(appName);
    const lastPlayedAt = lastPlayedByKey.get(row.relationshipId) ?? lastPlayedByKey.get(appName);
    games.push({
      name: name.trim().slice(0, 512),
      source: "Epic",
      epicAppName: appName,
      epicNamespace: component(ns) ? ns : undefined,
      epicCatalogItemId: component(itemId) ? itemId : undefined,
      installed: false,
      storeCover,
      playtimeMinutes,
      lastPlayedAt
    });
  }
  return { games, invalid };
}
function parseList(value,installed=false) {
  const unpacked = value?.games ?? value?.installed_games ?? value?.installed ?? value;
  if (!unpacked || typeof unpacked !== "object") throw Error("Formato de lista do Legendary desconhecido.");
  const rows = Array.isArray(unpacked) ? unpacked : Object.values(unpacked);
  let invalid = 0;
  const games = [];
  for (const entry of rows) {
    const row=entry?.game ? {...entry.game,...entry.install,...(typeof entry.installed==="object" ? entry.installed : {})} : entry;
    const data = row?.metadata || {}, name = row?.app_title || row?.title || data.title;
    if (!component(row?.app_name) || typeof name !== "string" || !name.trim() || row.is_dlc || data.mainGameItem) { invalid++; continue; }
    const storeCover = coverFromImages(data.keyImages);
    const ns = row.namespace || data.namespace, catalog = row.catalog_item_id || data.id;
    games.push({name:name.trim().slice(0,512),source:"Epic",epicAppName:row.app_name,installed,storeCover,
      epicNamespace:component(ns) ? ns : undefined,epicCatalogItemId:component(catalog) ? catalog : undefined,
      exe:installed ? executable(row.install_path,row.executable) : ""});
  }
  return {games,invalid};
}
async function queryRegValue(key, value, signal) {
  try {
    const { stdout } = await exec("reg.exe", ["query", key, "/v", value], { signal, windowsHide: true, shell: false, timeout: 12000 });
    const match = stdout.match(new RegExp("^\\s*" + value + "\\s+REG_(?:EXPAND_)?SZ\\s+([^\\r\\n]+)", "mi"));
    return match ? match[1].trim() : "";
  } catch { return ""; }
}
async function resolveV2Dir(signal) {
  const fromReg = await queryRegValue("HKCU\\Software\\Epic Games\\EpicGamesLauncher", "AppDataPath", signal);
  const candidates = [
    fromReg,
    process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, "com.epicgames.eglv2") : ""
  ];
  for (const dir of candidates) {
    if (dir && path.isAbsolute(dir) && (await fs.stat(dir).catch(() => null))?.isDirectory()) return dir;
  }
  return null;
}
async function readJson(file) {
  try {
    const raw = await fs.readFile(file, "utf8");
    return JSON.parse(raw.replace(/^\uFEFF/, ""));
  } catch { return null; }
}
async function pickAccount(v2Dir, signal) {
  const accountRoot = path.join(v2Dir, "cache", "prod", "account");
  const entries = await fs.readdir(accountRoot, { withFileTypes: true }).catch(() => []);
  const dirs = entries.filter(e => e.isDirectory()).map(e => ({ accountId: e.name, dir: path.join(accountRoot, e.name) }));
  if (!dirs.length) return null;
  if (dirs.length === 1) return dirs[0];
  const activeId = await queryRegValue("HKCU\\Software\\Epic Games\\Unreal Engine\\Identifiers", "AccountId", signal);
  if (activeId) {
    const match = dirs.find(d => d.accountId.toLowerCase() === activeId.toLowerCase());
    if (match && (await fs.stat(path.join(match.dir, "library-cache.json")).catch(() => null))?.isFile()) return match;
  }
  let best = dirs[0], bestStamp = -1;
  for (const candidate of dirs) {
    const libPath = path.join(candidate.dir, "library-cache.json");
    const stat = await fs.stat(libPath).catch(() => null);
    if (!stat?.isFile()) continue;
    const data = await readJson(libPath);
    const stamp = Number.isFinite(data?.cachedAt) ? data.cachedAt : stat.mtimeMs;
    if (stamp > bestStamp) { best = candidate; bestStamp = stamp; }
  }
  return best;
}
async function loadV2Caches(v2Dir, signal) {
  const [catalogData, lastPlayedData, account] = await Promise.all([
    readJson(path.join(v2Dir, "cache", "prod", "catalog-cache.json")),
    readJson(path.join(v2Dir, "last-played.json")),
    pickAccount(v2Dir, signal)
  ]);
  const [libraryData, playtimeData] = account ? await Promise.all([
    readJson(path.join(account.dir, "library-cache.json")),
    readJson(path.join(account.dir, "playtime-cache.json"))
  ]) : [null, null];
  return { catalogData, lastPlayedData, libraryData, playtimeData, accountId: account?.accountId || null };
}
async function v2Installed(v2Dir, progress, signal, fallbackExe) {
  const raw = await fs.readFile(path.join(v2Dir, "installations.jsonl"), "utf8").catch(() => null);
  if (!raw) return [];
  const entries = parseInstallations(raw);
  if (!entries.length) return [];
  const caches = await loadV2Caches(v2Dir, signal);
  const catalogByItem = buildCatalogMap(caches.catalogData);
  const playtimeByApp = buildPlaytimeMap(caches.playtimeData);
  const lastPlayedByKey = buildLastPlayedMap(caches.lastPlayedData, caches.accountId);
  const libraryByItem = new Map(), libraryByApp = new Map();
  if (Array.isArray(caches.libraryData?.items)) {
    for (const item of caches.libraryData.items) {
      if (item?.appId?.itemId) libraryByItem.set(item.appId.itemId, item);
      if (item?.appId?.appName) libraryByApp.set(item.appId.appName, item);
    }
  }
  const games = [];
  for (const entry of entries) {
    signal?.throwIfAborted();
    const catItem = catalogByItem.get(entry.itemId);
    const libItem = libraryByItem.get(entry.itemId) || libraryByApp.get(entry.artifactId);
    if (isNonGame(catItem, entry.namespace)) continue;
    const name = (
      (typeof catItem?.title === "string" && catItem.title.trim()) ||
      (typeof libItem?.title === "string" && libItem.title.trim()) ||
      path.win32.basename(entry.dir) ||
      entry.artifactId
    ).trim().slice(0, 512);
    progress?.(name);
    let exe = executable(entry.dir, entry.launchExecutable);
    if (!exe || !(await fs.stat(exe).catch(() => null))?.isFile()) {
      exe = "";
      if (fallbackExe && (await fs.stat(entry.dir).catch(() => null))?.isDirectory()) {
        const found = await fallbackExe(entry.dir, name, signal);
        if (found && (await fs.stat(found).catch(() => null))?.isFile()) exe = found;
      }
    }
    if (!exe) continue;
    const relKey = [entry.namespace, entry.itemId, entry.artifactId].filter(Boolean).join(":");
    games.push({
      source: "Epic",
      name,
      installed: true,
      exe,
      epicAppName: entry.artifactId,
      epicNamespace: component(entry.namespace) ? entry.namespace : undefined,
      epicCatalogItemId: component(entry.itemId) ? entry.itemId : undefined,
      storeCover: coverFromImages(catItem?.keyImages),
      playtimeMinutes: playtimeByApp.get(entry.artifactId),
      lastPlayedAt: lastPlayedByKey.get(relKey) ?? lastPlayedByKey.get(entry.artifactId)
    });
  }
  return games;
}
async function v2Library(v2Dir, signal) {
  if (!v2Dir) return { found: false, hasLibrary: false, games: [], invalid: 0 };
  const caches = await loadV2Caches(v2Dir, signal);
  if (!caches.libraryData || !Array.isArray(caches.libraryData.items)) {
    return { found: true, hasLibrary: false, games: [], invalid: 0 };
  }
  return { found: true, hasLibrary: true, ...parseV2Library(caches.libraryData, caches.catalogData, caches.playtimeData, caches.lastPlayedData, caches.accountId) };
}
async function v2Status(v2Dir, signal) {
  if (!v2Dir) return { found: false, hasLibrary: false, libraryCount: 0, installedCount: 0 };
  const [lib, raw] = await Promise.all([
    v2Library(v2Dir, signal),
    fs.readFile(path.join(v2Dir, "installations.jsonl"), "utf8").catch(() => null)
  ]);
  const installedCount = raw ? parseInstallations(raw).length : 0;
  return { found: true, hasLibrary: lib.hasLibrary, libraryCount: lib.games.length, installedCount };
}
async function detect(configured) {
  const paths = [configured,...(process.env.PATH || "").split(path.delimiter).filter(p => path.isAbsolute(p)).map(p => path.join(p,"legendary.exe")),
    path.join(process.env.LOCALAPPDATA || "", "Programs/Legendary/legendary.exe"),"C:/Program Files/Legendary/legendary.exe","C:/Legendary/legendary.exe"];
  for (const file of paths) if (file && path.isAbsolute(file) && path.basename(file).toLowerCase() === "legendary.exe" && (await fs.stat(file).catch(()=>null))?.isFile()) return file;
  return null;
}
async function command(file,args,signal) {
  try {return (await exec(file,args,{windowsHide:true,shell:false,timeout:60000,maxBuffer:48*1024*1024,signal})).stdout;}
  catch {signal?.throwIfAborted(); throw Error("O Legendary não concluiu a consulta. Confira a autenticação e a versão.");}
}
async function status(file,signal) {
  if (!file) return {found:false};
  const version = (await command(file,["--version"],signal).catch(()=>"")).match(/\d+\.\d+(?:\.\d+)?/)?.[0] || "desconhecida";
  let authenticated = false;
  try {
    let raw;
    try { raw = await command(file,["status","--json","--offline"],signal); }
    catch { signal?.throwIfAborted(); raw = await command(file,["status","--json"],signal); }
    const data = JSON.parse(raw);
    const account=data.account ?? data.account_name ?? data.accountName;
    const name=typeof account==="object" ? account?.displayName : account;
    authenticated = typeof name === "string" && Boolean(name.trim()) && !/^(?:<not logged in>|not logged in|n\/a|none)$/i.test(name);
  } catch {}
  return {found:true,version,authenticated};
}
async function library(file,signal) {
  let raw;
  try {raw=await command(file,["list","--json"],signal);}
  catch {signal?.throwIfAborted();raw=await command(file,["list-games","--json"],signal);}
  const games=parseList(JSON.parse(raw));
  const installed = parseList(JSON.parse(await command(file,["list-installed","--json"],signal)),true);
  return {games:[...games.games,...installed.games],invalid:games.invalid+installed.invalid};
}
module.exports = {component,manifest,parseList,parseInstallations,parseV2Library,resolveV2Dir,v2Installed,v2Library,v2Status,detect,status,library};
