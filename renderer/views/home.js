"use strict";
const Hub = window.GameHub;
let currentView = "home";
function navigate(view) {
  if (Hub.$("reviewDialog").open) return leaveReview(() => navigate(view));
  if (!["home","library","wishlist","reviews","roulette"].includes(view)) return;
  for (const d of document.querySelectorAll("dialog[open]")) d.close();
  currentView = view;
  for (const section of document.querySelectorAll("[data-view]")) section.hidden = section.dataset.view !== view;
  for (const link of document.querySelectorAll("[data-nav]")) {
    if (link.dataset.nav === view) link.setAttribute("aria-current","page");
    else link.removeAttribute("aria-current");
  }
  Hub.setSearch("");
  setWishSearch("");
  setReviewSearch("");
  window.dispatchEvent(new Event("gamehub-navigation"));
  window.scrollTo(0,0);
  document.body.classList.remove("scrolled");
  Hub.$("compact").inert = Hub.$("up").inert = true;
  document.querySelector("main[data-view='"+view+"'] h1").focus({preventScroll:true});
}
for (const dialog of document.querySelectorAll("dialog")) {
  const brand = document.querySelector(".mast .brand").cloneNode(true);
  brand.classList.add("dialog-brand");
  dialog.prepend(brand);
}
for (const link of document.querySelectorAll("[data-nav]")) link.onclick = () => navigate(link.dataset.nav);
window.addEventListener("keydown",e => {
  if (e.altKey && e.key === "Home") { e.preventDefault(); navigate("home"); }
});
Hub.$("fixedSearch").oninput = e => currentView==="roulette" ? window.openWheelSearch(e.target.value) : currentView === "wishlist" ? setWishSearch(e.target.value) : currentView === "reviews" ? setReviewSearch(e.target.value) : Hub.setSearch(e.target.value);
