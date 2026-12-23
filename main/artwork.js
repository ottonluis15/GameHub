// URLs de imagem da Steam usam a mesma árvore de assets em diferentes CDNs.
function artworkURL(raw,{gridKey,legendary}={}) {
  const u=new URL(raw);
  if(!["http:","https:"].includes(u.protocol) || u.username || u.password || u.port) throw Error("URL de capa inválida.");
  const h=u.hostname;
  if(h.endsWith(".steamstatic.com") || h.endsWith(".steamcontent.com") || h==="cdn.steamstatic.com") {
    u.protocol="https:";u.hostname="shared.cloudflare.steamstatic.com";
    return u.href;
  }
  if(h==="store.steampowered.com" || /^cdn\d*\.steamgriddb\.com$/i.test(h) ||
      h==="www.steamgriddb.com" && gridKey || legendary?.(u.href)) {
    if(u.protocol==="https:")return u.href;
  }
  throw Error("A origem desta capa não está entre as integrações habilitadas.");
}
module.exports={artworkURL};
