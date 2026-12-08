"use strict";
let detailsVersion = 0;
const stamp = new Intl.DateTimeFormat("pt-BR",{dateStyle:"short",timeStyle:"short"});
async function openDetails(item,force = false, showPrice = true,libraryGame = false) {
  const version = ++detailsVersion;
  const active = () => version === detailsVersion && $("detailDialog").open;
  const body = $("detailBody"), art = node("img"), status = node("div");
  art.className = "detail-art"; art.alt = ""; image(art,item.coverLocal || item.cover);
  status.setAttribute("role","status"); status.className = "actions";
  const spinner = node("span"); spinner.className = "spinner";
  status.append(spinner,node("span","Consultando a Steam…"));
  $("detailTitle").textContent = item.name;
  body.replaceChildren(art);
  const match=Hub.games().find(g=>g.id===item.libraryGameId || (item.steamAppId && g.steamAppId===item.steamAppId) || normalize(g.name)===normalize(item.name));
  if(match?.userTags?.length) {const group=node("div");group.className="actions";for(const t of match.userTags){const chip=node("span",t);chip.className="chip";group.append(chip);}body.append(group);}
  if (item.notes) body.append(node("p",item.notes));
  if (showPrice) body.append(linksFor(item));
  else if(!libraryGame) appendReviewDetails(body,item);
  body.append(status);
  if (!$("detailDialog").open) show("detailDialog");
  function steamButtons() {
    const group = node("div"); group.className = "actions";
    group.append(button("Abrir na Steam",() => wishes.external("https://store.steampowered.com/app/"+item.steamAppId+"/")),
      button("Abrir no SteamDB",() => wishes.external("https://steamdb.info/app/"+item.steamAppId+"/")));
    body.append(group);
  }
  if (item.steamAppId) steamButtons();
  try {
    if (!item.steamAppId) {
      const candidates = await wishes.search(item.name);
      if (!active()) return;
      status.replaceChildren(node("p",candidates.length ? "Qual destes jogos é o seu? Confirme para vincular à Steam." :
        "Este jogo não foi encontrado na Steam; exibindo dados cadastrados"));
      for (const hit of candidates) {
        const b = button(hit.name,async () => {
          const current = (showPrice ? wishlist : reviewItems).find(i => i.id === item.id);
          if (!current) throw Error("Jogo removido.");
          const saved = showPrice ? await wishes.update(item.id,{...current,steamAppId:hit.id}) : await journal.link(item.id,hit.id);
          if (saved.duplicate) return offerDuplicate(saved.duplicate);
          if (!showPrice) await refreshReviews();
          if (active()) await openDetails(saved,false,showPrice);
        });
        b.className = "candidate";
        const img = node("img"); img.alt = ""; image(img,hit.cover); b.prepend(img); body.append(b);
      }
      body.append(button("Tentar novamente",() => openDetails(item,true,showPrice,libraryGame)));
      return;
    }
    const result = libraryGame ? await window.api.library.details(item.id,force) : await (showPrice ? wishes : journal).details(item.id,force);
    if (!active()) return;
    const d = result.data;
    $("detailTitle").textContent = d.name;
    if (d.header) {
      wishes.image(d.header).then(local => {if (active()) image(art,local);}).catch(() => {});
    }
    status.replaceChildren(node("small","Dados de "+stamp.format(result.at)+(result.offline ? " (offline)" : "")));
    const genres = node("div"); genres.className = "actions";
    for (const genre of d.genres) { const chip = node("span",genre); chip.className = "chip"; genres.append(chip); }
    body.append(node("p",d.description),genres);
    if (showPrice) body.append(node("small","Preço na Steam (Brasil)"),priceBox(d.price));
    if (d.release) body.append(node("p","Lançamento: "+d.release));
    if (d.developers.length) body.append(node("p","Desenvolvedora: "+d.developers.join(", ")));
    if (d.publishers.length) body.append(node("p","Distribuidora: "+d.publishers.join(", ")));
    body.append(button(result.offline ? "Tentar novamente" : "Atualizar",() => openDetails(item,true,showPrice,libraryGame)));
  } catch {
    if (active()) status.replaceChildren(node("p","Steam indisponível. Exibindo os dados cadastrados."),button("Tentar novamente",() => openDetails(item,true,showPrice,libraryGame)));
  }
}
