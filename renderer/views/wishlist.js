"use strict";
const {$,node,guarded,action,toast,image,show,normalize} = Hub;
const wishes = window.api.wishlist;
const stores = {
  "Steam":["store.steampowered.com"],"Epic Games":["epicgames.com"],"GOG":["gog.com"],
  "Xbox/Microsoft Store":["xbox.com","microsoft.com"],"PlayStation Store":["playstation.com"],
  "Nintendo eShop":["nintendo.com","nintendo.com.br"],"Humble":["humblebundle.com"],"Outra":[]
};
const money = new Intl.NumberFormat("pt-BR",{style:"currency",currency:"BRL"});
let wishlist = [], wishQuery = "", wishTimer, listVersion = 0, draft, formVersion = 0;
function button(label,fn) {
  const b = node("button",label);
  b.type = "button"; b.onclick = guarded(fn); return b;
}
function linksFor(item) {
  const group = node("div"); group.className = "actions";
  for (const link of item.links) {
    const b = button(link.store,() => wishes.external(link.url));
    b.className = "chip"; b.title = link.url; group.append(b);
  }
  return group;
}
function priceBox(p) {
  const box = node("div"); box.className = "price";
  if (!p) return box;
  if (p.free) box.append(node("strong","Gratuito"));
  else if (!Number.isFinite(p.final)) box.append(node("small","Sem preço disponível / não lançado"));
  else {
    if (p.discount > 0) {
      if (Number.isFinite(p.initial)) box.append(node("del",money.format(p.initial/100)));
      const badge = node("span","-"+p.discount+"%"); badge.className = "chip"; box.append(badge);
    }
    box.append(node("strong",money.format(p.final/100)));
  }
  return box;
}
function confirmWish(title,description,fn) {
  $("confirmTitle").textContent = title; $("confirmText").textContent = description;
  $("confirmYes").onclick = guarded(async () => { $("confirmDialog").close(); await fn(); });
  show("confirmDialog");
}
const wishTitle = item => item.steamName || item.name;
function renderWishes() {
  const sort = $("wishSort").value;
  const items = wishlist.filter(i => [wishTitle(i),i.name].some(name => normalize(name).includes(wishQuery))).sort((a,b) =>
    sort === "recent" ? Date.parse(b.addedAt)-Date.parse(a.addedAt) : (sort === "za" ? -1 : 1)*wishTitle(a).localeCompare(wishTitle(b),"pt-BR"));
  const fragment = document.createDocumentFragment();
  for (const item of items) {
    const card = node("article"); card.className = "wish-card";
    const open = button("",() => openDetails(item)); open.className = "card";
    const art = node("span"), img = node("img"), caption = node("span");
    art.className = "art"; img.alt = ""; img.loading = "lazy"; image(img,item.coverLocal);
    art.append(img); caption.className = "caption"; caption.append(node("strong",wishTitle(item))); open.append(art,caption);
    const tools = node("div"); tools.className = "actions tools-small";
    tools.append(button("Editar",() => editWish(item)),button("Remover",() => confirmWish("Remover da wishlist?",wishTitle(item),async () => {
      await wishes.remove(item.id); await refreshWishes(); toast("Jogo removido.");
    })));
    card.onclick = guarded(e => { if (!e.target.closest("button")) return openDetails(item); });
    const price = priceBox(item.price);
    const checked = item.priceCheckedAt || item.lastDetailsAt;
    if (checked) price.title = "Atualizado em "+stamp.format(checked);
    if (item.lowestSeen && item.price?.final === item.lowestSeen.final) {
      const badge = node("small","Menor preço registrado"); badge.className = "chip";
      badge.title = stamp.format(item.lowestSeen.at); price.append(badge);
    }
    card.append(open,price,linksFor(item),tools); fragment.append(card);
  }
  $("wishGrid").replaceChildren(fragment);
  $("wishCount").textContent = items.length + (items.length === 1 ? " jogo" : " jogos");
  $("wishEmpty").hidden = Boolean(items.length);
  $("wishEmpty").querySelector("h2").textContent = wishlist.length ? "Nenhum jogo encontrado" : "Quais jogos você quer jogar?";
  $("homeWishes").textContent = wishlist.length + (wishlist.length === 1 ? " item" : " itens");
}
async function refreshWishes() {
  const version = ++listVersion, list = await wishes.list();
  if (version === listVersion) {wishlist = list; renderWishes();}
}
function setWishSearch(value) {
  $("wishSearch").value = value;
  if (currentView === "wishlist") $("fixedSearch").value = value;
  clearTimeout(wishTimer);
  wishTimer = setTimeout(() => {wishQuery = normalize(value.trim()); renderWishes();},150);
}
$("wishSearch").oninput = e => setWishSearch(e.target.value);
$("wishSort").onchange = renderWishes;
function steamLink(value) {
  try {
    const u = new URL(value);
    if (u.hostname === "store.steampowered.com" && ["http:","https:"].includes(u.protocol))
      return Number(u.pathname.match(/^\/app\/(\d+)(?:\/|$)/)?.[1]) || null;
  } catch {}
  return null;
}
function row(link) {
  const group = node("div"), select = node("select"), input = node("input");
  group.className = "link-row"; select.setAttribute("aria-label","Loja");
  for (const name of Object.keys(stores)) select.append(new Option(name,name));
  select.value = link?.store || "Outra"; input.type = "url"; input.placeholder = "https://"; input.maxLength = 4096;
  input.setAttribute("aria-label","URL da loja"); input.value = link?.url || "";
  let lastId;
  input.oninput = guarded(async () => {
    let u;
    try {u = new URL(input.value);} catch {return;}
    const detected = Object.entries(stores).find(([,domains]) => domains.some(d => u.hostname === d || u.hostname.endsWith("."+d)));
    if (detected) select.value = detected[0];
    const id = steamLink(input.value), version = formVersion;
    if (!id || id === lastId) return;
    lastId = id;
    try {
      const {data} = await wishes.lookup(id,false);
      if (!group.isConnected || version !== formVersion || steamLink(input.value) !== id || !$("wishDialog").open) return;
      if (!$("wishName").value.trim()) $("wishName").value = data.name;
      if (!$("wishCover").value.trim() && !draft.coverLocal) {
        $("wishCover").value = data.header; image($("wishPreview"),data.header);
      }
    } catch { if (group.isConnected && version === formVersion && $("wishDialog").open) toast("Steam indisponível. Você pode preencher o nome e salvar."); }
  });
  group.append(select,input,button("Remover link",() => group.remove())); $("wishLinks").append(group);
}
function editWish(item) {
  formVersion++; draft = {...item}; $("wishForm").reset();
  $("wishTitle").textContent = item ? "Editar wishlist" : "Adicionar à wishlist";
  $("wishName").value = item?.name || ""; $("wishCover").value = item?.cover || ""; $("wishNotes").value = item?.notes || "";
  image($("wishPreview"),item?.coverLocal || item?.cover);
  $("wishLinks").replaceChildren(); (item?.links.length ? item.links : [null]).forEach(row);
  show("wishDialog"); $("wishName").focus();
}
$("wishCover").oninput = () => {draft.coverLocal = "";};
$("wishCover").onchange = () => {
  const value = $("wishCover").value.trim();
  if (!/^https?:\/\//i.test(value)) return image($("wishPreview"), value);
  const version = formVersion;
  wishes.image(value).then(local => {
    if (version !== formVersion || !$("wishDialog").open || $("wishCover").value.trim() !== value) return;
    draft.coverLocal = local;
    image($("wishPreview"), local);
  }).catch(err => {
    if (version === formVersion && $("wishDialog").open) {
      image($("wishPreview"), "");
      toast(String(err.message || err).replace(/^.*?Error:\s*(?:Error:\s*)?/, ""));
    }
  });
};
action("wishFind",async () => {
  const name = $("wishName").value, version = formVersion, before = $("wishCover").value;
  if (!name.trim()) return toast("Digite o nome para buscar a capa.");
  $("wishFind").classList.add("busy");
  try {
    const hit = await wishes.findCover(name);
    if (version !== formVersion || !$("wishDialog").open || $("wishName").value !== name || before !== $("wishCover").value) return;
    if (!hit) return toast("Nenhuma capa encontrada.");
    draft.coverLocal = hit.coverLocal; $("wishCover").value = hit.cover; image($("wishPreview"),hit.coverLocal);
  } finally {$("wishFind").classList.remove("busy");}
});
action("linkAdd",() => row());
for (const id of ["wishAdd","wishMenuAdd","wishEmptyAdd"]) action(id,() => editWish());
$("wishForm").onsubmit = guarded(async e => {
  e.preventDefault();
  const links = Array.from($("wishLinks").children,el => ({store:el.querySelector("select").value,url:el.querySelector("input").value.trim()})).filter(l => l.url);
  const steamAppId = links.map(l => steamLink(l.url)).find(Boolean) || draft.steamAppId || null;
  const data = {name:$("wishName").value,cover:$("wishCover").value.trim(),notes:$("wishNotes").value,coverLocal:draft.coverLocal || "",links,steamAppId};
  if (draft.id) await wishes.update(draft.id,data); else await wishes.add(data);
  $("wishDialog").close(); await refreshWishes(); toast("Jogo salvo na wishlist.");
});
action("wishExport",async () => {
  $("drawer").close(); const count = await wishes.exportList();
  if (count !== null) toast(count+" item(ns) exportado(s).");
});
action("wishImport",() => openImport(false));
async function importWish(mode) {
  const result = await wishes.importList(mode);
  if (!result) return;
  $("importDialog").close(); await refreshWishes();
  toast(result.added+" adicionados, "+result.existing+" já existiam, "+result.invalid+" inválidos.");
}
action("mergeWish",() => currentView === "reviews" ? importReviews("merge") : importWish("merge"));
action("replaceWish",() => confirmWish(currentView === "reviews" ? "Substituir todas as avaliações?" : "Substituir toda a wishlist?","A lista atual será salva em um backup antes da importação.",() => currentView === "reviews" ? importReviews("replace") : importWish("replace")));
action("wishPrices",async () => {
  $("drawer").close();
  const result = await window.api.prices.run();
  if (result.cancelled) toast("Atualização cancelada.");
  else if (!result.finished && !result.offline) toast("Os preços já estão atualizados.");
});
action("cancelPrices",() => window.api.prices.cancel());
window.api.onUpdate(guarded(async ({type}) => {
  if (type === "wishlist") await refreshWishes();
}));
function priceProgress(state,announce) {
  const offline = state.last ? "Preços de "+new Intl.DateTimeFormat("pt-BR",{day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit"}).format(state.last)+" (offline)" : "Sem preços em cache (offline)";
  const label = state.running ? "Atualizando preços…" : state.offline ? offline : "";
  for (const id of ["priceStatus","homePrices"]) {
    const el = $(id);
    el.hidden = !label; el.classList.toggle("checking",state.running);
    (id === "priceStatus" ? el.querySelector("span") : el).textContent = label;
  }
  $("cancelPrices").hidden = !state.running;
  if (announce && state.finished && !state.offline) toast("Preços atualizados: "+state.promos+" em promoção, "+state.cheaper+" com queda de preço.");
}
window.api.prices.onProgress(guarded(async state => {priceProgress(state,true); await refreshWishes();}));
guarded(async () => priceProgress(await window.api.prices.status(),false))();
guarded(refreshWishes)();