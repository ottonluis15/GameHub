"use strict";
const journal = window.api.reviews;
const statusNames = {playing:"Jogando",finished:"Terminou",dropped:"Dropou"};
let reviewItems = [], reviewTimer, reviewQuery = "", reviewVersion = 0;

function reviewStatus(item) {
  const badge = node("span",statusNames[item.status]);
  badge.className = "status-badge "+item.status;
  return badge;
}
function reviewRating(item) {
  const stars = node("span",item.rating ? "★".repeat(item.rating)+"☆".repeat(5-item.rating) : "Sem nota");
  stars.className = "review-rating";
  stars.setAttribute("aria-label",item.rating ? item.rating+" de 5 estrelas" : "Sem nota");
  return stars;
}
function removeReview(item) {
  confirmWish("Remover avaliação?",item.name,async () => {
    await journal.remove(item.id); await refreshReviews(); toast("Avaliação removida.");
  });
}
function appendReviewDetails(body,item) {
  const info = node("div"), tools = node("div"), text = node("p",item.review);
  info.className = tools.className = "actions"; text.className = "full-review";
  info.append(reviewStatus(item),reviewRating(item));
  for (const [label,value] of [["Início",item.startedAt],["Término",item.finishedAt]]) {
    if (value) info.append(node("small",label+" · "+value.split("-").reverse().join("/")));
  }
  tools.append(button("Editar avaliação",() => editReview(item)),button("Remover",() => removeReview(item)));
  body.append(info,text,tools);
}
function renderReviews() {
  const filter = $("reviewFilter").value, order = $("reviewSort").value;
  const list = reviewItems.filter(i => (!filter || i.status === filter) && normalize(i.name).includes(reviewQuery));
  list.sort((a,b) => {
    if (order === "az") return a.name.localeCompare(b.name,"pt-BR");
    if (order === "high") return (b.rating || 0)-(a.rating || 0);
    if (order === "low") return (a.rating || 6)-(b.rating || 6);
    return b.updatedAt.localeCompare(a.updatedAt);
  });
  const cards = document.createDocumentFragment();
  for (const item of list) {
    const card = node("article"), art = node("span"), img = node("img"), caption = node("span");
    const open = button("",() => openDetails(item,false,false));
    open.className = "card"; card.className = "wish-card"; art.className = "art"; caption.className = "caption";
    img.alt = ""; img.loading = "lazy"; image(img,item.coverLocal);
    art.append(img); caption.append(node("strong",item.name),reviewRating(item),reviewStatus(item));
    const preview = node("small",item.review); preview.className = "review-preview"; caption.append(preview);
    open.append(art,caption);
    const tools = node("div"); tools.className = "actions tools-small";
    tools.append(button("Editar",() => editReview(item)),button("Remover",() => removeReview(item)));
    card.append(open,tools); cards.append(card);
  }
  $("reviewGrid").replaceChildren(cards); $("reviewEmpty").hidden = list.length > 0;
  $("reviewEmpty").querySelector("h2").textContent = reviewItems.length ? "Nenhuma avaliação encontrada" : "Qual jogo você quer avaliar primeiro?";
  const rated = reviewItems.filter(i => i.rating);
  const avg = rated.length ? (rated.reduce((sum,i) => sum+i.rating,0)/rated.length).toLocaleString("pt-BR",{maximumFractionDigits:1}) : "—";
  $("reviewSummary").textContent = Object.entries(statusNames).map(([s,label]) => label+" "+reviewItems.filter(i => i.status === s).length).join(" · ")+" · Nota média "+avg;
  $("homeReviews").textContent = reviewItems.length+(reviewItems.length === 1 ? " avaliação" : " avaliações");
}
async function refreshReviews() {
  const version = ++reviewVersion, list = await journal.list();
  if (version === reviewVersion) { reviewItems = list; renderReviews(); if (window.libraryView) await Hub.refresh(); }
}
function setReviewSearch(value) {
  $("reviewSearch").value = value;
  if (currentView === "reviews") $("fixedSearch").value = value;
  clearTimeout(reviewTimer);
  reviewTimer = setTimeout(() => {reviewQuery = normalize(value.trim()); renderReviews();},150);
}
$("reviewSearch").oninput = e => setReviewSearch(e.target.value);
$("reviewFilter").onchange = $("reviewSort").onchange = renderReviews;
for (const id of ["reviewAdd","reviewMenuAdd","reviewEmptyAdd"]) action(id,() => editReview());
function openImport(journalMode) {
  $("importTitle").textContent = journalMode ? "Importar avaliações" : "Importar wishlist";
  $("importDialog").querySelector("p").textContent = journalMode ? "Mesclar mantém a avaliação mais recente. Substituir tudo salva uma cópia da lista atual." :
    "Mesclar preserva seus jogos e completa os links. Substituir salva uma cópia da lista atual antes da troca.";
  show("importDialog"); $("mergeWish").focus();
}
action("reviewImport",() => openImport(true));
async function importReviews(mode) {
  const r = await journal.importList(mode);
  if (!r) return;
  $("importDialog").close(); await refreshReviews();
  toast(r.added+" adicionados, "+r.updated+" atualizados, "+r.existing+" mantidos (já mais recentes), "+r.invalid+" inválidos.");
}
action("reviewExport",async () => {
  $("drawer").close(); const count = await journal.exportList();
  if (count !== null) toast(count ? count+" avaliações exportadas." : "Nenhuma avaliação para exportar.");
});
window.api.onUpdate(guarded(async ({type}) => {
  if (type === "reviews") await refreshReviews();
  if (type === "open-wishlist") navigate("wishlist");
}));
guarded(refreshReviews)();
