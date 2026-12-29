import { esc } from "../api.js";
import { t } from "../i18n.js";

// Native-like mobile shell (<768px): fixed bottom bar with the four primary
// destinations. Hidden at >=768px where the sidebar takes over. Active route
// arrives via pp:route-changed (router already maps match/club -> matches
// and player -> players), labels refresh on pp:lang-changed.
const TABS = [
  { route: "matches", key: "nav.matches", href: "#matches", icon: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="9"/><path d="M12 8l2.7 2-1 3.2h-3.4l-1-3.2L12 8zM12 3v5m6.5 4L15 11M5.5 12L9 11"/></svg>' },
  { route: "standings", key: "nav.standings", href: "#standings", icon: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 20V10m6 10V4m6 16v-8m4 8H2"/></svg>' },
  { route: "players", key: "nav.players", href: "#players", icon: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/></svg>' },
  { route: "news", key: "nav.news", href: "#news", icon: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="4" width="15" height="16" rx="2"/><path d="M18 8h2a1 1 0 011 1v9a2 2 0 01-2 2H6M7 8h7m-7 4h7m-7 4h4"/></svg>' },
];

export function renderBottomNav(root) {
  if (!root) return;
  let activeRoute = "matches";
  root.innerHTML = `
    <nav class="pp-bottom-nav fixed bottom-0 inset-x-0 z-40 md:hidden glass-strong border-t border-white/10" aria-label="Primary mobile">
      <div class="grid grid-cols-4 max-w-[640px] mx-auto">
        ${TABS.map((tab) => `
          <a href="${esc(tab.href)}" data-bottom-nav="${esc(tab.route)}" aria-current="${tab.route === activeRoute ? "page" : "false"}" class="pp-bottom-tab flex flex-col items-center justify-center gap-1 py-2.5 min-h-[56px] text-slate-400 transition ${tab.route === activeRoute ? "text-[#E5B84B]" : ""}">
            <span class="shrink-0 leading-none">${tab.icon}</span>
            <span data-bottom-label="${esc(tab.route)}" class="text-[11px] font-medium leading-none">${esc(t(tab.key))}</span>
          </a>`).join("")}
      </div>
    </nav>`;

  function paint() {
    root.querySelectorAll("[data-bottom-nav]").forEach((a) => {
      const on = a.dataset.bottomNav === activeRoute;
      a.setAttribute("aria-current", on ? "page" : "false");
      a.classList.toggle("text-[#E5B84B]", on);
      a.classList.toggle("text-slate-400", !on);
    });
  }
  paint();
  window.addEventListener("pp:route-changed", (e) => { activeRoute = e.detail?.route || "matches"; paint(); });
  window.addEventListener("pp:lang-changed", () => {
    root.querySelectorAll("[data-bottom-label]").forEach((el) => {
      const tab = TABS.find((tb) => tb.route === el.dataset.bottomLabel);
      if (tab) el.textContent = t(tab.key);
    });
    paint();
  });
  root.addEventListener("click", (e) => {
    if (e.target.closest("[data-bottom-nav]")) document.body.classList.remove("pp-drawer-open");
  });
}
