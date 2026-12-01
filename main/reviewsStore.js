const {randomUUID} = require("node:crypto");
const {appId, url, normalize, get} = require("./wishlistStore");
const {cached} = require("./covers");

function date(value) {
  if (value == null || value === "") return null;
  if (typeof value !== "string" || !/^\d{4}-\d\d-\d\d$/.test(value) || !Number.isFinite(Date.parse(value)) ||
      new Date(value).toISOString().slice(0,10) !== value) throw Error("Data inválida.");
  return value;
}
function timestamp(value) {
  if (typeof value === "string" && /^\d{4}-\d\d-\d\dT/.test(value) && value.length <= 35 && Number.isFinite(Date.parse(value))) {
    date(value.slice(0,10));
    return new Date(value).toISOString();
  }
  return new Date().toISOString();
}
function portable(raw, importing = false) {
  if (!raw || typeof raw.name !== "string" || !raw.name.trim() || typeof raw.review !== "string" ||
      raw.review.includes("\0") || raw.name.includes("\0")) throw Error("Nome ou resenha inválidos.");
  if (!importing && (raw.name.length > 512 || raw.review.length > 5000)) throw Error("Nome ou resenha excede o limite.");
  if (!["playing","finished","dropped"].includes(raw.status)) throw Error("Status inválido.");
  if (!(raw.rating === null && raw.status === "playing") &&
      !(Number.isInteger(raw.rating) && raw.rating >= 1 && raw.rating <= 5)) throw Error("Selecione uma nota de 1 a 5.");
  const startedAt = date(raw.startedAt), finishedAt = date(raw.finishedAt);
  if (startedAt && finishedAt && startedAt > finishedAt) throw Error("A data de término deve ser posterior ou igual ao início.");
  return {name:raw.name.trim().slice(0,512),cover:raw.cover === "" ? "" : url(raw.cover),
    steamAppId:raw.steamAppId === null ? null : appId(raw.steamAppId),status:raw.status,rating:raw.rating,
    review:raw.review.slice(0,5000),startedAt,finishedAt,createdAt:timestamp(raw.createdAt),updatedAt:timestamp(raw.updatedAt)};
}
function matches(a,b,includeLibrary = true) {
  return normalize(a.name) === normalize(b.name) || Boolean(a.steamAppId && a.steamAppId === b.steamAppId) ||
    Boolean(includeLibrary && a.libraryGameId && a.libraryGameId === b.libraryGameId);
}
function save(list,raw,id,games) {
  const old = id === undefined ? null : get(list,id);
  const item = portable({...raw,createdAt:old?.createdAt,updatedAt:null});
  if (raw.libraryGameId != null) {
    if (raw.libraryGameId !== old?.libraryGameId) get(games,raw.libraryGameId);
    item.libraryGameId = raw.libraryGameId;
  }
  if (raw.coverLocal != null && (typeof raw.coverLocal !== "string" || raw.coverLocal.length > 128)) throw Error("Capa local inválida.");
  if (raw.coverLocal && (typeof raw.coverLocal !== "string" || !cached.test(raw.coverLocal))) throw Error("Capa local inválida.");
  item.coverLocal = raw.coverLocal || "";
  const existing = list.find(other => other !== old && matches(other,item));
  if (existing) return {duplicate:existing.id};
  item.id = old?.id || randomUUID();
  if (old) list[list.indexOf(old)] = item;
  else list.push(item);
  return item;
}
module.exports = {portable,matches,save};
