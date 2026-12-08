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
    const images = Array.isArray(data.keyImages) ? data.keyImages : [];
    let storeCover;
    for (const type of ["DieselGameBoxTall","DieselGameBox","Thumbnail"]) {
      const image = images.find(i => i?.type === type && typeof i.url === "string" && i.url.length <= 4096 && /^https:\/\//i.test(i.url));
      if (image) {storeCover=image.url;break;}
    }
    const ns = row.namespace || data.namespace, catalog = row.catalog_item_id || data.id;
    games.push({name:name.trim().slice(0,512),source:"Epic",epicAppName:row.app_name,installed,storeCover,
      epicNamespace:component(ns) ? ns : undefined,epicCatalogItemId:component(catalog) ? catalog : undefined,
      exe:installed ? executable(row.install_path,row.executable) : ""});
  }
  return {games,invalid};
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
    const data = JSON.parse(await command(file,["status","--json"],signal));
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
module.exports = {component,manifest,parseList,detect,status,library};
