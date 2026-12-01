const { randomUUID } = require("node:crypto");
const { cached } = require("./covers");
const stores = ["Steam","Epic Games","GOG","Xbox/Microsoft Store","PlayStation Store","Nintendo eShop","Humble","Outra"];
function url(value) {
  if (typeof value !== "string" || value.length > 4096) throw Error("URL inválida.");
  let parsed;
  try { parsed = new URL(value.trim()); } catch { throw Error("Informe uma URL completa."); }
  if (!["https:", "http:"].includes(parsed.protocol) || parsed.username || parsed.password) throw Error("Use um link HTTP ou HTTPS sem credenciais.");
  return parsed.href;
}
function appId(id) {
  if (!Number.isSafeInteger(id) || id <= 0) throw Error("ID da Steam inválido.");
  return id;
}
const normalize = name => name.normalize("NFD").replace(/\p{M}/gu, "").trim().toLowerCase().replace(/\s+/g, " ");
function field(value, max) {
  if (typeof value !== "string" || value.includes("\0")) throw Error("Campo de texto inválido.");
  return value.trim().slice(0,max);
}
function portable(raw) {
  if (!raw || typeof raw !== "object") throw Error("Item inválido.");
  const name = field(raw.name,512);
  if (!name || !Array.isArray(raw.links) || raw.links.length > 100) throw Error("Nome ou lista de links inválidos.");
  const links = [];
  let steamAppId = raw.steamAppId === null ? null : appId(raw.steamAppId);
  for (const link of raw.links) {
    if (!link || !stores.includes(link.store)) throw Error("Loja inválida.");
    const href = url(link.url);
    const parsed = new URL(href);
    const match = parsed.hostname === "store.steampowered.com" && parsed.pathname.match(/^\/app\/(\d+)(?:\/|$)/);
    if (match && !steamAppId) steamAppId = appId(Number(match[1]));
    if (!links.some(l => l.url === href)) links.push({store:link.store, url:href});
  }
  if (typeof raw.addedAt !== "string" || !/^\d{4}-\d\d-\d\dT/.test(raw.addedAt) || raw.addedAt.length > 35 || !Number.isFinite(Date.parse(raw.addedAt))) throw Error("Data inválida.");
  return { name, cover:raw.cover === "" ? "" : url(raw.cover), steamAppId, links,
    notes:field(raw.notes === undefined ? "" : raw.notes,6000), addedAt:new Date(raw.addedAt).toISOString() };
}
const duplicate = (list,item) => list.find(g => g.id !== item.id && (normalize(g.name) === normalize(item.name) || (item.steamAppId && item.steamAppId === g.steamAppId)));
function fresh(item) {
  return { ...item, id:randomUUID(), coverLocal:"", lastDetailsAt:null };
}
function get(list,id) {
  if (typeof id !== "string" || !/^[a-f0-9-]{36}$/i.test(id)) throw Error("Identificador inválido.");
  const item = list.find(g => g.id === id);
  if (!item) throw Error("Item não encontrado.");
  return item;
}
function save(list,raw,id) {
  const old = id === undefined ? null : get(list,id);
  const data = portable({...raw,addedAt:old?.addedAt || new Date().toISOString()});
  const item = fresh(data);
  if (old) item.id = old.id;
  if (duplicate(list,item)) throw Error("Esse jogo já está na wishlist.");
  if (raw.coverLocal && (typeof raw.coverLocal !== "string" || !cached.test(raw.coverLocal))) throw Error("Capa local inválida.");
  item.coverLocal = raw.coverLocal || (old?.cover === item.cover ? old.coverLocal : "") || "";
  if (old && old.steamAppId === item.steamAppId) {
    item.lastDetailsAt = old.lastDetailsAt;
    for (const key of ["price","priceCheckedAt","previousFinal","lowestSeen"]) item[key] = old[key];
    item.steamName = old.steamName;
  }
  if (old) list[list.indexOf(old)] = item;
  else list.push(item);
  return item;
}
module.exports = { url, appId, normalize, portable, fresh, duplicate, get, save };

