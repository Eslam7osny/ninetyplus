import { renderSidebar } from "./components/sidebar.js";
import { renderHeader } from "./components/header.js";
import { renderBottomNav } from "./components/bottomNav.js";
import { renderMyClubBanner } from "./components/myClubBanner.js";
import { initGoalToasts } from "./components/goalToast.js";
import { applyStaticI18n, initLangFromStorage } from "./i18n.js";
import { startRouter } from "./router.js";

// CSP-safe replacements for the former inline onerror/onload handlers:
// broken remote images remove themselves; data-fade-in photos fade in on load.
document.addEventListener("error", (e) => {
  const el = e.target;
  if (el && (el.tagName === "IMG" || el.tagName === "image")) el.remove();
}, true);
document.addEventListener("load", (e) => {
  const el = e.target;
  if (el && el.dataset && el.dataset.fadeIn !== undefined) el.style.opacity = "1";
}, true);

initLangFromStorage();
renderSidebar(document.getElementById("sidebar-root"));
renderHeader(document.getElementById("app-header"));
renderMyClubBanner(document.getElementById("my-club-banner"));
renderBottomNav(document.getElementById("bottom-nav-root"));
initGoalToasts();
applyStaticI18n();
const routerCtl = startRouter(document.getElementById("app-view"));
window.addEventListener("pp:lang-changed", () => {
  applyStaticI18n();
  routerCtl?.rerender();
});

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  });
}
