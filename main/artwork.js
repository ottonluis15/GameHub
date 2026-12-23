const dns = require("node:dns/promises");
const net = require("node:net");

// URLs de imagem da Steam usam a mesma árvore de assets em diferentes CDNs.
function artworkURL(raw,{gridKey,legendary}={}) {
  const u=new URL(raw);
  if(!["http:","https:"].includes(u.protocol) || u.username || u.password || u.port) throw Error("URL de capa inválida.");
  const h=u.hostname;
  if(h.endsWith(".steamstatic.com") || h.endsWith(".steamcontent.com") || h==="steamstatic.com") {
    u.protocol="https:";
    return u.href;
  }
  if(h==="store.steampowered.com" || h==="api.steampowered.com" || /^cdn\d*\.steamgriddb\.com$/i.test(h) ||
      h==="www.steamgriddb.com" && gridKey || legendary?.(u.href)) {
    if(u.protocol==="https:")return u.href;
  }
  throw Error("A origem desta capa não está entre as integrações habilitadas.");
}
function isPrivateIP(rawIp) {
  const ip = String(rawIp || "").trim().replace(/^\[|\]$/g, "").toLowerCase();
  const kind = net.isIP(ip);
  if (kind === 4) {
    const [a, b, c] = ip.split(".").map(Number);
    return a === 0 || a === 10 || a === 127 || a >= 224 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 192 && b === 0 && (c === 0 || c === 2)) ||
      (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) ||
      (a === 203 && b === 0 && c === 113);
  }
  if (kind === 6) {
    const v4 = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip);
    if (v4) return isPrivateIP(v4[1]);
    const hex = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i.exec(ip);
    if (hex) {
      const hi = parseInt(hex[1], 16), lo = parseInt(hex[2], 16);
      return isPrivateIP(`${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`);
    }
    return ip === "::" || ip === "::1" || /^(?:0*:){0,7}0*1$/.test(ip) || /^(?:fc|fd|fe[89ab]|ff)/i.test(ip);
  }
  return false;
}
function publicImageURL(raw) {
  const u = new URL(raw);
  if (!["http:", "https:"].includes(u.protocol) || u.username || u.password ||
      (u.port && !(u.protocol === "https:" && u.port === "443") && !(u.protocol === "http:" && u.port === "80"))) {
    throw Error("URL de capa inválida.");
  }
  const host = u.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (!host || host === "localhost" || /\.(?:localhost|local|internal)$/i.test(host) || (net.isIP(host) && isPrivateIP(host))) {
    throw Error("Endereço de imagem não permitido.");
  }
  return u.href;
}
async function assertPublicHost(hostname, lookup = dns.lookup) {
  const host = String(hostname || "").replace(/^\[|\]$/g, "").toLowerCase();
  if (!host || host === "localhost" || /\.(?:localhost|local|internal)$/i.test(host)) {
    throw Error("Endereço de imagem não permitido.");
  }
  if (net.isIP(host)) {
    if (isPrivateIP(host)) throw Error("Endereço de imagem não permitido.");
    return;
  }
  let records;
  try { records = await lookup(host, { all: true }); }
  catch { throw Error("Não foi possível resolver o endereço da imagem."); }
  if (!Array.isArray(records) || !records.length || records.some(r => !r?.address || isPrivateIP(r.address))) {
    throw Error("Endereço de imagem não permitido.");
  }
}
module.exports={artworkURL,publicImageURL,isPrivateIP,assertPublicHost};
