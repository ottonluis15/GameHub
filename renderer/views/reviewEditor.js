"use strict";
let editingReview, baseline, linkedLibrary, linkedSteam, localArt, rating, editorVersion = 0;
const reviewForm = $("reviewForm");
function reviewData() {
  return {name:$("reviewName").value,cover:$("reviewCover").value,coverLocal:localArt,libraryGameId:linkedLibrary,
    steamAppId:linkedSteam,status:reviewForm.elements.reviewStatus.value,rating,review:$("reviewText").value,
    startedAt:$("reviewStart").value || null,finishedAt:$("reviewEnd").value || null};
}
function paintStars(preview = rating) {
  for (const b of $("reviewStars").children) {
    const n = Number(b.value);
    b.classList.toggle("lit",n <= preview); b.tabIndex = n === (rating || 1) ? 0 : -1;
    b.setAttribute("aria-checked",String(n === rating));
  }
}
for (let n = 1; n <= 5; n++) {
  const b = button("",() => {rating = rating === n ? null : n; paintStars();});
  b.value = n; b.setAttribute("role","radio"); b.setAttribute("aria-label",n+" de 5 estrelas");
  const svg = document.createElementNS("http://www.w3.org/2000/svg","svg");
  svg.setAttribute("viewBox","0 0 24 24"); svg.setAttribute("aria-hidden","true");
  const path = document.createElementNS(svg.namespaceURI,"path");
  path.setAttribute("d","m12 2 3 6.4 7 .9-5.1 5 1.2 7L12 18l-6.1 3.3 1.2-7-5.1-5 7-.9z");
  svg.append(path); b.append(svg);
  b.onmouseenter = () => paintStars(n); b.onmouseleave = () => paintStars();
  b.onkeydown = e => {
    if (!["ArrowLeft","ArrowRight"].includes(e.key)) return;
    e.preventDefault(); rating = (n-1+(e.key === "ArrowLeft" ? 4 : 1))%5+1;
    paintStars(); $("reviewStars").children[rating-1].focus();
  };
  $("reviewStars").append(b);
}
function updateEditor() {
  paintStars();
  $("reviewCounter").textContent = $("reviewText").value.length+"/5000";
  $("reviewToday").hidden = reviewForm.elements.reviewStatus.value === "playing" || Boolean($("reviewEnd").value);
}
reviewForm.oninput = updateEditor;
action("reviewToday",() => {
  const now = new Date(); now.setMinutes(now.getMinutes()-now.getTimezoneOffset());
  $("reviewEnd").value = now.toISOString().slice(0,10); updateEditor();
});
function selectGame(name,cover,steamId,libraryId) {
  editorVersion++;
  $("reviewName").value = name;
  $("reviewCover").value = /^https?:\/\//i.test(cover) ? cover : "";
  localArt = /^covers\//.test(cover) ? cover : "";
  linkedSteam = steamId || null; linkedLibrary = libraryId || null;
  $("reviewHits").replaceChildren();
}
function fromLibrary(game) { selectGame(game.name,game.cover,Number(game.steamAppId || game.steamId) || null,game.id); }
function editReview(item = null,game = null) {
  editorVersion++; editingReview = item; reviewForm.reset();
  selectGame(item?.name || "",item?.cover || "",item?.steamAppId,item?.libraryGameId);
  localArt = item?.coverLocal || ""; rating = item?.rating || null;
  if (game) fromLibrary(game);
  $("reviewTitle").textContent = item ? "Editar avaliação" : "Avaliar um jogo";
  reviewForm.elements.reviewStatus.value = item?.status || "playing";
  $("reviewStart").value = item?.startedAt || ""; $("reviewEnd").value = item?.finishedAt || "";
  $("reviewText").value = item?.review || ""; updateEditor();
  baseline = JSON.stringify(reviewData()); show("reviewDialog"); $("reviewName").focus();
}
function leaveReview(next) {
  const leave = () => {editorVersion++; $("reviewDialog").close(); if (next) next();};
  if (JSON.stringify(reviewData()) === baseline) return leave();
  $("confirmTitle").textContent = "Descartar alterações?";
  $("confirmText").textContent = "As alterações desta avaliação ainda não foram salvas.";
  $("confirmYes").onclick = () => {$("confirmDialog").close(); leave();};
  if (!$("confirmDialog").open) $("confirmDialog").showModal();
}
action("reviewClose",() => leaveReview());
$("reviewDialog").oncancel = e => {e.preventDefault(); leaveReview();};
$("reviewName").oninput = () => {editorVersion++; linkedLibrary = linkedSteam = null; $("reviewHits").replaceChildren();};
$("reviewCover").oninput = () => {editorVersion++; localArt = "";};
async function candidates(library) {
  const version = ++editorVersion, name = $("reviewName").value.trim(), hits = $("reviewHits");
  if (!library && !name) return toast("Digite o nome para buscar na Steam.");
  hits.textContent = "Buscando jogos…";
  let rows;
  try {
    rows = library ? (await window.api.state()).games.filter(g => normalize(g.name).includes(normalize(name))) : await wishes.search(name);
  } catch (err) {if (editorVersion === version) hits.textContent = ""; throw err;}
  if (version !== editorVersion || !$("reviewDialog").open) return;
  hits.replaceChildren();
  if (!rows.length) hits.textContent = "Nenhum jogo encontrado.";
  for (const hit of rows) {
    const b = button(hit.name,() => library ? fromLibrary(hit) : selectGame(hit.name,hit.cover,hit.id,null));
    b.className = "candidate";
    const img = node("img"); img.alt = ""; image(img,hit.cover); b.prepend(img); hits.append(b);
  }
}
action("reviewLibrary",() => candidates(true)); action("reviewSteam",() => candidates(false));
action("reviewFind",async () => {
  const version = ++editorVersion;
  const hit = await wishes.findCover($("reviewName").value);
  if (version !== editorVersion || !$("reviewDialog").open) return;
  if (!hit) return toast("Nenhuma capa encontrada.");
  $("reviewCover").value = hit.cover; localArt = hit.coverLocal;
});
function offerDuplicate(id) {
  toast("Este jogo já tem uma avaliação.",[["Abrir avaliação",async () => {
    const open = guarded(async () => {
      await refreshReviews(); const existing = reviewItems.find(i => i.id === id);
      if (existing) await openDetails(existing,false,false);
    });
    if ($("reviewDialog").open) leaveReview(open); else await open();
  }]]);
}
reviewForm.onsubmit = guarded(async e => {
  e.preventDefault();
  const data = reviewData();
  if (!data.rating && data.status !== "playing") return toast("Selecione uma nota de 1 a 5.");
  const submit = reviewForm.querySelector("button.primary");
  if (submit.disabled) return;
  submit.disabled = true;
  let saved;
  try { saved = editingReview ? await journal.update(editingReview.id,data) : await journal.add(data); }
  finally { submit.disabled = false; }
  if (saved.duplicate) return offerDuplicate(saved.duplicate);
  $("reviewDialog").close(); await refreshReviews(); toast("Avaliação salva.");
});
