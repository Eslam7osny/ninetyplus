import { esc, formatLocalTime, formatDateLabel, getTeamSchedule, localYYYYMMDDOfISO } from "../api.js";
import { getFavoriteClub, getStarred } from "../store.js";
import { leagueNameFor, t } from "../i18n.js";

export function renderMyClubBanner(root) {
  if (!root) return;
  let seq = 0;
  // Cache the last painted schedule per club so route changes / star toggles
  // never refetch (the API layer also caches it for 5 minutes).
  let cachedGames = null;
  let cachedKey = "";

  function paintDetail(games) {
    const detail = root.querySelector("#pp-banner-detail");
    if (!detail) return;
    const now = Date.now();
    const live = games.find((g) => g.status === "live");
    const next = games.find((g) => g.status === "upcoming" && new Date(g.dateISO).getTime() > now);
    const last = [...games].reverse().find((g) => g.status === "finished");
    const fmtGame = (label, g) => `${label}: <span class="text-white font-medium">${esc(g.home.shortName)} ${esc(t("common.vs"))} ${esc(g.away.shortName)}</span> <span class="text-slate-500">· ${esc(formatDateLabel(localYYYYMMDDOfISO(g.dateISO) || ""))} · ${esc(formatLocalTime(g.dateISO))}</span>`;
    if (live) {
      detail.innerHTML = `<span class="live-dot inline-block w-2 h-2 rounded-full mr-1.5 align-middle"></span><span class="text-[#FF2E63] font-display font-semibold text-xs tracking-wide">${esc(t("banner.liveNow"))}</span> ${fmtGame("", live)} <span class="font-display text-[#00F0FF] pp-ltr inline-block">${esc(live.home.score ?? 0)}–${esc(live.away.score ?? 0)}</span>`;
    } else if (next) {
      detail.innerHTML = fmtGame(t("banner.nextMatch"), next);
    } else if (last) {
      detail.innerHTML = `${fmtGame(t("banner.lastMatch"), last)} <span class="font-display text-slate-300 pp-ltr inline-block">${esc(last.home.score ?? "")}–${esc(last.away.score ?? "")}</span>`;
    } else {
      detail.textContent = t("banner.noFixtures");
    }
  }

  async function render(bypass = false) {
    const fav = getFavoriteClub();
    if (!fav) { root.innerHTML = ""; cachedGames = null; cachedKey = ""; return; }
    const mySeq = ++seq;
    const key = `${fav.leagueSlug}:${fav.id}`;
    root.innerHTML = `
      <section class="glass rounded-2xl px-4 py-3.5 flex flex-wrap items-center gap-x-4 gap-y-2 pp-enter" aria-label="My Club Pulse">
        <span class="flex items-center gap-2.5 min-w-0">
          ${fav.logo ? `<img src="${esc(fav.logo)}" alt="" class="w-10 h-10 object-contain shrink-0" loading="lazy" decoding="async" onerror="this.remove()">` : ""}
          <span class="min-w-0">
            <span class="block font-display font-bold text-white truncate">${esc(fav.name)}</span>
            <span class="block text-[11px] text-slate-400">${esc(fav.leagueSlug ? leagueNameFor(fav.leagueSlug) : (fav.leagueName || ""))} · ${esc(t("banner.myClubPulse"))}</span>
          </span>
        </span>
        <span id="pp-banner-detail" class="text-sm text-slate-300">${esc(t("banner.loading"))}</span>
        <span class="ml-auto flex items-center gap-2 shrink-0">
          <span id="pp-banner-starred" class="text-[11px] font-display text-amber-300 border border-amber-300/25 rounded-full px-2 py-0.5">${esc(t("banner.starred", { n: getStarred().length }))}</span>
          <a href="#club/${esc(fav.leagueSlug)}/${esc(fav.id)}" class="text-sm font-semibold text-[#00F0FF] hover:brightness-125 transition">${esc(t("banner.clubHub"))}</a>
        </span>
      </section>`;
    if (!bypass && cachedGames && cachedKey === key) {
      paintDetail(cachedGames); // instant paint from cache — no refetch on navigation
      return;
    }
    try {
      const games = await getTeamSchedule(fav.leagueSlug, fav.id, { bypassCache: bypass });
      if (mySeq !== seq) return;
      cachedGames = games;
      cachedKey = key;
      paintDetail(games);
    } catch {
      if (mySeq !== seq) return;
      if (cachedGames && cachedKey === key) { paintDetail(cachedGames); return; }
      const detail = root.querySelector("#pp-banner-detail");
      if (detail) detail.textContent = t("banner.unavailable");
    }
  }

  window.addEventListener("pp:lang-changed", () => render(false));
  window.addEventListener("pp:favorite-changed", () => render(false));
  window.addEventListener("pp:starred-changed", () => {
    // Count-only update — no refetch, no re-render.
    const el = root.querySelector("#pp-banner-starred");
    if (el) el.textContent = t("banner.starred", { n: getStarred().length });
  });
  window.addEventListener("pp:refresh", () => render(true));
  render(false);
}
