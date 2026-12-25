import { TOP5_LEAGUES, esc, formatLocalTime, getApiStatus, onApiStatus } from "../api.js";
import { getFavoriteClub, setFavoriteClub, getSidebarCollapsed, setSidebarCollapsed, getSelectedLeague, setSelectedLeague } from "../store.js";

const ICONS = {
  matches: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="9"/><path d="M12 7l3 2.2-1.2 3.5h-3.6L9 9.2 12 7zm0 0v-3m-6 5.8L3phi"/></svg>',
  players: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/></svg>',
  standings: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 20V10m6 10V4m6 16v-8m4 8H2"/></svg>',
  news: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="4" width="15" height="16" rx="2"/><path d="M18 8h2a1 1 0 011 1v9a2 2 0 01-2 2H6M7 8h7m-7 4h7m-7 4h4"/></svg>',
  collapse: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 5l-7 7 7 7M20 5l-7 7 7 7"/></svg>',
  pulse: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="url(#ppGrad)" stroke-width="2.2"><defs><linearGradient id="ppGrad" x1="0" y1="0" x2="24" y2="0"><stop stop-color="#00F0FF"/><stop offset="1" stop-color="#EC4899"/></linearGradient></defs><path d="M2 12h4l2.5-6 4 12L15 12h7"/></svg>',
};
ICONS.matches = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="9"/><path d="M12 8l2.7 2-1 3.2h-3.4l-1-3.2L12 8zM12 3v5m6.5 4L15 11M5.5 12L9 11"/></svg>';

const NAV = [
  { route: "matches", label: "Matches", href: "#matches", icon: ICONS.matches },
  { route: "players", label: "Players", href: "#players", icon: ICONS.players, soon: "S2" },
  { route: "standings", label: "Standings", href: "#standings", icon: ICONS.standings, soon: "S3" },
  { route: "news", label: "News", href: "#news", icon: ICONS.news, soon: "S4" },
];

let activeRoute = "matches";

function favCardHtml() {
  const fav = getFavoriteClub();
  if (!fav) {
    return `<div class="pp-side-extra glass rounded-2xl p-3">
      <p class="text-[11px] uppercase tracking-[0.14em] text-slate-400 font-display">My Club</p>
      <p class="text-sm text-slate-300 mt-1.5 leading-snug">No club pinned yet.</p>
      <button type="button" data-act="set-club" class="mt-2.5 w-full text-sm font-semibold rounded-xl px-3 py-2 text-[#04121a] bg-gradient-to-r from-[#00F0FF] to-[#8B5CF6] hover:brightness-110 transition">Set my club</button>
    </div>`;
  }
  return `<div class="pp-side-extra glass rounded-2xl p-3">
    <div class="flex items-center justify-between">
      <p class="text-[11px] uppercase tracking-[0.14em] text-slate-400 font-display">My Club</p>
      <button type="button" data-act="clear-club" title="Remove club" aria-label="Remove favorite club" class="text-slate-500 hover:text-[#FF2E63] transition text-base leading-none px-1">×</button>
    </div>
    <a href="#club/${esc(fav.leagueSlug)}/${esc(fav.id)}" class="flex items-center gap-2.5 mt-2 group">
      ${fav.logo ? `<img src="${esc(fav.logo)}" alt="" class="w-9 h-9 object-contain shrink-0" loading="lazy" decoding="async" onerror="this.remove()">` : ""}
      <span class="min-w-0">
        <span class="block text-sm font-semibold text-white truncate group-hover:text-[#00F0FF] transition">${esc(fav.name)}</span>
        <span class="block text-[11px] text-slate-400 truncate">${esc(fav.leagueName || "")}</span>
      </span>
    </a>
    <button type="button" data-act="set-club" class="mt-2.5 w-full text-xs font-semibold rounded-xl px-3 py-2 border border-white/10 text-slate-300 hover:border-[#00F0FF]/50 hover:text-white transition">Change club</button>
  </div>`;
}

function apiStatusHtml() {
  const { state, updatedAt } = getApiStatus();
  const map = {
    idle: { dot: "bg-slate-500", text: "Live data · Idle" },
    loading: { dot: "bg-amber-400 animate-pulse", text: "Live data · Connecting…" },
    ok: { dot: "bg-[#10B981]", text: "Live data · Connected" },
    error: { dot: "bg-[#FF2E63]", text: "Live data · Offline" },
  };
  const m = map[state] || map.idle;
  const time = updatedAt ? ` · ${formatLocalTime(updatedAt)}` : "";
  return `<span class="w-2 h-2 rounded-full ${m.dot} shrink-0"></span><span class="pp-side-label text-xs text-slate-300">${m.text}<span class="text-slate-500">${time}</span></span>`;
}

export function renderSidebar(root) {
  if (!root) return;
  document.body.classList.toggle("pp-collapsed", getSidebarCollapsed());
  root.innerHTML = `
    <div id="pp-scrim" class="fixed inset-0 bg-black/60 backdrop-blur-sm z-30 lg:hidden" data-act="close-drawer"></div>
    <aside class="pp-sidebar fixed inset-y-0 left-0 z-40 w-[268px] glass-strong border-r border-white/10 flex flex-col" aria-label="Primary">
      <div class="flex items-center gap-2.5 px-4 h-16 border-b border-white/[0.07] shrink-0">
        <span class="shrink-0">${ICONS.pulse}</span>
        <a href="#matches" class="pp-side-label font-display font-bold text-[17px] tracking-wide brand-gradient truncate">PITCHPULSE</a>
        <span class="pp-side-label ml-auto text-[10px] font-display px-1.5 py-0.5 rounded border border-[#00F0FF]/30 text-[#00F0FF]">S1</span>
        <button type="button" data-act="toggle-collapse" title="Collapse sidebar" aria-label="Collapse sidebar" class="pp-side-label ml-1 hidden lg:grid place-items-center w-8 h-8 rounded-lg text-slate-400 hover:text-white hover:bg-white/5 transition">${ICONS.collapse}</button>
        <button type="button" data-act="close-drawer" aria-label="Close menu" class="ml-auto lg:hidden w-8 h-8 grid place-items-center rounded-lg text-slate-300 hover:bg-white/5 text-xl leading-none">×</button>
      </div>

      <nav class="px-3 pt-4 space-y-1" aria-label="Main sections">
        ${NAV.map((n) => `
          <a href="${n.href}" data-nav="${n.route}" title="${n.label}" class="pp-nav-item flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition ${n.route === activeRoute ? "bg-[rgba(0,240,255,0.10)] text-white border border-[#00F0FF]/25" : "text-slate-400 hover:text-white hover:bg-white/[0.04] border border-transparent"}">
            <span class="shrink-0">${n.icon}</span>
            <span class="pp-side-label">${n.label}</span>
            ${n.soon ? `<span class="pp-side-label ml-auto text-[10px] font-display text-slate-500 border border-white/10 rounded px-1 py-px">${n.soon}</span>` : ""}
          </a>`).join("")}
      </nav>

      <div class="pp-side-section px-3 mt-6">
        <p class="px-2 text-[11px] uppercase tracking-[0.16em] text-slate-500 font-display">Top leagues</p>
        <div class="mt-2 space-y-1" id="pp-league-shortcuts">
          ${TOP5_LEAGUES.map((l) => `
            <button type="button" data-league="${esc(l.slug)}" title="${esc(l.name)}" class="w-full flex items-center gap-3 rounded-xl px-3 py-2 text-sm transition ${getSelectedLeague() === l.slug ? "text-white bg-white/[0.06]" : "text-slate-400 hover:text-white hover:bg-white/[0.04]"}">
              <span class="w-2 h-2 rounded-full shrink-0" style="background:${l.accent}"></span>
              <span class="pp-side-label truncate">${esc(l.name)}</span>
              <span class="pp-side-label ml-auto text-[10px] font-display text-slate-500">${esc(l.short)}</span>
            </button>`).join("")}
        </div>
      </div>

      <div class="px-3 mt-6" id="pp-fav-card">${favCardHtml()}</div>

      <div class="mt-auto px-4 py-4 border-t border-white/[0.07] shrink-0">
        <div class="flex items-center gap-2.5" id="pp-api-status">${apiStatusHtml()}</div>
        <p class="pp-side-label text-[11px] text-slate-600 mt-2">Live scores &amp; stats · auto-refreshing</p>
      </div>
    </aside>`;

  const refreshNav = () => {
    root.querySelectorAll("[data-nav]").forEach((a) => {
      const on = a.dataset.nav === activeRoute;
      a.className = a.className.replace(/bg-\[rgba\(0,240,255,0\.10\)\] text-white border border-\[#00F0FF\]\/25|text-slate-400 hover:text-white hover:bg-white\/\[0\.04\] border border-transparent/g, "").trim();
      a.classList.toggle("bg-[rgba(0,240,255,0.10)]", on);
      a.classList.toggle("text-white", on);
      a.classList.toggle("border-[#00F0FF]/25", on);
      a.classList.toggle("text-slate-400", !on);
    });
  };
  window.addEventListener("pp:route-changed", (e) => { activeRoute = e.detail?.route || "matches"; refreshNav(); });
  window.addEventListener("pp:favorite-changed", () => { const el = root.querySelector("#pp-fav-card"); if (el) el.innerHTML = favCardHtml(); });
  onApiStatus(() => { const el = root.querySelector("#pp-api-status"); if (el) el.innerHTML = apiStatusHtml(); });

  root.addEventListener("click", (e) => {
    const actBtn = e.target.closest("[data-act]");
    const leagueBtn = e.target.closest("[data-league]");
    if (leagueBtn) {
      setSelectedLeague(leagueBtn.dataset.league);
      if (location.hash !== "#matches") location.hash = "#matches";
      else window.dispatchEvent(new CustomEvent("pp:league-jump", { detail: { leagueSlug: leagueBtn.dataset.league } }));
      document.body.classList.remove("pp-drawer-open");
      root.querySelectorAll("[data-league]").forEach((b) => b.classList.toggle("bg-white/[0.06]", b === leagueBtn));
      return;
    }
    if (!actBtn) return;
    const act = actBtn.dataset.act;
    if (act === "toggle-collapse") {
      const next = !document.body.classList.contains("pp-collapsed");
      document.body.classList.toggle("pp-collapsed", next);
      setSidebarCollapsed(next);
    } else if (act === "close-drawer") {
      document.body.classList.remove("pp-drawer-open");
    } else if (act === "set-club") {
      document.body.classList.remove("pp-drawer-open");
      window.dispatchEvent(new CustomEvent("pp:open-search", { detail: { focus: "clubs" } }));
    } else if (act === "clear-club") {
      setFavoriteClub(null);
    }
  });
  root.querySelectorAll('aside a[href^="#"]').forEach((a) => a.addEventListener("click", () => document.body.classList.remove("pp-drawer-open")));
}
