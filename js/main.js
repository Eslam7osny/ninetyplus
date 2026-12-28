import { renderSidebar } from "./components/sidebar.js";
import { renderHeader } from "./components/header.js";
import { renderMyClubBanner } from "./components/myClubBanner.js";
import { initGoalToasts } from "./components/goalToast.js";
import { applyStaticI18n, initLangFromStorage } from "./i18n.js";
import { startRouter } from "./router.js";

initLangFromStorage();
renderSidebar(document.getElementById("sidebar-root"));
renderHeader(document.getElementById("app-header"));
renderMyClubBanner(document.getElementById("my-club-banner"));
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
