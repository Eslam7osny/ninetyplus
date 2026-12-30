import { TOP5_LEAGUES, esc, formatLocalTime, getCachedRosterPlayers, getExactScoreboard, getLeagueClubIndex, getLoadedMatches, getRoster, localYYYYMMDDOfISO, registerLoadedMatches, toYYYYMMDD } from "../api.js";
import { isSoundMuted, setSoundMuted } from "./goalToast.js";
import { getLang, leagueNameFor, setLang, t } from "../i18n.js";
import { getTheme, setTheme } from "../store.js";
import { filterBySearch, normalizeSearch, prepareSearchText, scoreSearch } from "../utils/search.js";
import { brandMarkSvg } from "./brandMark.js";

const SOUND_ON_ICON = '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M11 5L6 9H3v6h3l5 4V5z" fill="currentColor" stroke="none"/><path d="M15.5 8.5a5 5 0 010 7M18.5 5.5a9 9 0 010 13"/></svg>';
const SOUND_OFF_ICON = '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M11 5L6 9H3v6h3l5 4V5z" fill="currentColor" stroke="none"/><path d="M16 9l6 6M22 9l-6 6"/></svg>';
import { getFavoriteClub, setFavoriteClub, setSelectedDate, tryManualRefresh } from "../store.js";

function leagueNameOf(c) { return c?.leagueSlug ? leagueNameFor(c.leagueSlug) : (c?.leagueName || ""); }

function hl(text, q) {
  const safe = esc(text);
  if (!q) return safe;
  const i = safe.toLowerCase().indexOf(esc(q).toLowerCase());
  if (i >= 0) return `${safe.slice(0, i)}<mark class="pp-hl">${safe.slice(i, i + q.length)}</mark>${safe.slice(i + q.length)}`;
  // Forgiving fallback: locate the normalized query (diacritics/Arabic folded)
  // in the normalized text and highlight the matching span of the raw text.
  // Lengths line up for NFC text; mismatched shapes simply skip highlighting.
  try {
    const nq = normalizeSearch(q);
    const nt = normalizeSearch(text);
    const needles = nq && nt.includes(nq) ? [nq] : nq.split(" ").filter((tok) => tok && nt.includes(tok));
    for (const needle of needles) {
      const ni = nt.indexOf(needle);
      if (ni < 0 || ni + needle.length > text.length) continue;
      return `${esc(text.slice(0, ni))}<mark class="pp-hl">${esc(text.slice(ni, ni + needle.length))}</mark>${esc(text.slice(ni + needle.length))}`;
    }
  } catch { /* highlight is cosmetic */ }
  return safe;
}

const TITLE_KEYS = { matches: "header.page.matches", players: "header.page.players", player: "header.page.player", standings: "header.page.standings", news: "header.page.news" };
const SUN_ICON = '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.9 4.9l1.4 1.4m11.4 11.4 1.4 1.4M2 12h2m16 0h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>';
const MOON_ICON = '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 12.8A9 9 0 1111.2 3a7 7 0 009.8 9.8z"/></svg>';

export function renderHeader(root) {
  if (!root) return;
  root.innerHTML = `
  <div class="sticky top-0 z-20 glass-strong border-b border-white/[0.08]">
    <div class="flex items-center gap-1.5 md:gap-3 px-2.5 md:px-5 h-16 max-w-[1400px] mx-auto min-w-0">
      <button type="button" data-act="open-drawer" aria-label="Open menu" class="hidden md:grid lg:hidden shrink-0 w-9 h-9 lg:w-10 lg:h-10 place-items-center rounded-xl border border-white/10 text-slate-200 hover:bg-white/5">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 7h16M4 12h16M4 17h16"/></svg>
      </button>
      <span class="flex md:hidden items-center gap-2 min-w-0 shrink-0" aria-hidden="true">${brandMarkSvg("npHdr", 30)}<span class="font-display font-bold text-lg tracking-wide text-white leading-none">90<span class="text-[#E5B84B]">+</span></span></span>
      <h1 id="pp-page-title" class="hidden md:block font-display font-bold text-base lg:text-lg tracking-wide text-white truncate min-w-0 shrink">${esc(t("header.page.matches"))}</h1>
      <span id="pp-live-chip" class="hidden max-md:hidden items-center gap-1.5 text-[11px] font-display font-semibold text-[#EF4444] border border-[#EF4444]/40 rounded-full px-2 py-0.5 shrink-0"><span class="live-dot w-1.5 h-1.5 rounded-full"></span>LIVE</span>

      <button type="button" data-act="open-search" aria-label="${esc(t("header.searchPlaceholder"))}" class="ml-auto shrink-0 md:shrink flex items-center justify-center md:justify-start gap-2.5 w-9 h-9 md:w-auto md:h-auto md:flex-1 md:max-w-md rounded-xl border border-white/10 bg-white/[0.04] hover:border-[#E5B84B]/40 transition px-0 py-0 md:px-3 md:py-2 text-left text-sm text-slate-400 min-w-0">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" class="shrink-0"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>
        <span class="hidden md:block truncate">${esc(t("header.searchPlaceholder"))}</span>
        <kbd class="ml-auto shrink-0 text-[10px] font-display border border-white/15 rtl:ml-0 rtl:mr-auto rounded px-1.5 py-0.5 text-slate-400 hidden lg:block">Ctrl K</kbd>
      </button>

      <button type="button" data-act="open-settings" data-gear-icon aria-label="${esc(t("header.settings"))}" aria-expanded="false" aria-haspopup="true" class="md:hidden shrink-0 w-9 h-9 grid place-items-center rounded-xl border border-white/12 text-slate-300 hover:border-[#E5B84B]/40 hover:text-white transition">
        <svg width="19" height="19" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><g><rect x="10.85" y="1.7" width="2.3" height="4.4" rx="0.8"/><rect x="10.85" y="1.7" width="2.3" height="4.4" rx="0.8" transform="rotate(45 12 12)"/><rect x="10.85" y="1.7" width="2.3" height="4.4" rx="0.8" transform="rotate(90 12 12)"/><rect x="10.85" y="1.7" width="2.3" height="4.4" rx="0.8" transform="rotate(135 12 12)"/><rect x="10.85" y="1.7" width="2.3" height="4.4" rx="0.8" transform="rotate(180 12 12)"/><rect x="10.85" y="1.7" width="2.3" height="4.4" rx="0.8" transform="rotate(225 12 12)"/><rect x="10.85" y="1.7" width="2.3" height="4.4" rx="0.8" transform="rotate(270 12 12)"/><rect x="10.85" y="1.7" width="2.3" height="4.4" rx="0.8" transform="rotate(315 12 12)"/></g><circle cx="12" cy="12" r="6.4"/><circle cx="12" cy="12" r="2.7" style="fill:var(--pp-base)"/></svg>
      </button>

      <button type="button" data-theme-toggle class="hidden md:grid shrink-0 w-9 h-9 lg:w-10 lg:h-10 place-items-center rounded-xl border border-white/12 text-slate-300 hover:border-white/35 hover:text-white transition" aria-label="Toggle theme">
        <span data-theme-icon aria-hidden="true" class="grid place-items-center"></span>
      </button>
      <button type="button" data-lang-toggle class="hidden md:grid shrink-0 h-9 lg:h-10 min-w-9 px-2 lg:px-2.5 place-items-center rounded-xl border border-white/12 text-slate-300 hover:border-white/35 hover:text-white transition font-display text-xs" aria-label="Language">
        <span><span data-lang-en>EN</span><span data-lang-sep class="text-slate-600 mx-0.5 hidden lg:inline">/</span><span data-lang-ar>عربي</span></span>
      </button>
      <button type="button" data-sound-toggle aria-pressed="false" title="Goal sounds" class="hidden md:grid shrink-0 w-9 h-9 lg:w-10 lg:h-10 place-items-center rounded-xl border border-white/12 text-slate-300 hover:border-white/35 hover:text-white transition" aria-label="Toggle goal sound">
        <span data-sound-icon aria-hidden="true" class="grid place-items-center"></span>
      </button>
      <button type="button" data-act="refresh" title="${esc(t("header.refresh"))}" aria-label="${esc(t("header.refresh"))}" class="hidden md:flex shrink-0 w-9 h-9 lg:w-auto lg:h-auto place-items-center items-center gap-2 rounded-xl px-0 py-0 lg:px-3 lg:py-2 text-sm font-semibold text-[#14161C] bg-gradient-to-r from-[#E5B84B] to-[#F0C965] hover:bg-[#F0C965] transition">
        <svg id="pp-refresh-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M20 12a8 8 0 11-2.3-5.6M20 3v5h-5"/></svg>
        <span class="hidden lg:inline">${esc(t("header.refresh"))}</span>
      </button>
    </div>
  </div>

  <div id="pp-settings-scrim" class="fixed inset-0 z-30 bg-black/50 hidden md:hidden"></div>
  <div id="pp-settings-popover" class="fixed inset-x-3 top-[72px] z-40 md:hidden hidden glass-strong rounded-2xl p-2 pp-enter shadow-2xl" role="dialog" aria-label="${esc(t("header.settings"))}">
    <p class="px-3 pt-2 pb-1 text-[11px] uppercase tracking-[0.14em] text-slate-500 font-display" data-settings-title>${esc(t("header.settings"))}</p>
    <button type="button" data-set-theme class="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-left text-sm text-slate-200 hover:bg-white/5 transition">
      <span data-set-theme-icon class="shrink-0 grid place-items-center w-8 h-8 rounded-lg border border-white/10 text-slate-300" aria-hidden="true"></span>
      <span data-set-theme-label class="font-medium"></span>
      <span data-set-theme-value class="ml-auto text-xs font-display font-semibold text-[#E5B84B]"></span>
    </button>
    <button type="button" data-set-lang class="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-left text-sm text-slate-200 hover:bg-white/5 transition">
      <span class="shrink-0 grid place-items-center w-8 h-8 rounded-lg border border-white/10 text-slate-300" aria-hidden="true"><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.6 3.8 5.7 3.8 9S14.5 18.4 12 21c-2.5-2.6-3.8-5.7-3.8-9S9.5 5.6 12 3z"/></svg></span>
      <span data-set-lang-label class="font-medium"></span>
      <span data-set-lang-value class="ml-auto text-xs font-display font-semibold text-[#E5B84B]"></span>
    </button>
    <button type="button" data-set-sound aria-pressed="false" class="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-left text-sm text-slate-200 hover:bg-white/5 transition">
      <span data-set-sound-icon class="shrink-0 grid place-items-center w-8 h-8 rounded-lg border border-white/10 text-slate-300" aria-hidden="true"></span>
      <span data-set-sound-label class="font-medium"></span>
      <span data-set-sound-value class="ml-auto text-xs font-display font-semibold text-[#E5B84B]"></span>
    </button>
    <button type="button" data-set-refresh class="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-left text-sm text-slate-200 hover:bg-white/5 transition">
      <span class="shrink-0 grid place-items-center w-8 h-8 rounded-lg border border-white/10 text-slate-300" aria-hidden="true"><svg data-set-refresh-icon width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M20 12a8 8 0 11-2.3-5.6M20 3v5h-5"/></svg></span>
      <span data-set-refresh-label class="font-medium"></span>
    </button>
  </div>

  <div id="pp-search-overlay" class="fixed inset-0 z-50 hidden items-start justify-center px-3 pt-[8vh] bg-black/70 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label="Global search">
    <div class="glass-strong rounded-2xl w-full max-w-xl shadow-2xl overflow-hidden pp-enter">
      <div class="flex items-center gap-3 px-4 py-3.5 border-b border-white/10">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#E5B84B" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>
        <input id="pp-search-input" type="text" autocomplete="off" spellcheck="false" placeholder="${esc(t("header.searchInputPlaceholder"))}" class="flex-1 bg-transparent outline-none text-[15px] text-white placeholder:text-slate-500 min-w-0">
        <kbd class="text-[10px] font-display border border-white/15 rounded px-1.5 py-0.5 text-slate-400">ESC</kbd>
      </div>
      <div id="pp-search-results" class="pp-scroll max-h-[55vh] overflow-y-auto p-2"></div>
      <p class="px-4 py-2.5 border-t border-white/[0.07] text-[11px] text-slate-500">${esc(t("omni.tip"))}</p>
    </div>
  </div>
  <div id="pp-toast" class="fixed bottom-24 md:bottom-5 left-1/2 -translate-x-1/2 z-[60] hidden glass-strong rounded-xl px-4 py-2.5 text-sm text-white shadow-2xl border border-[#E5B84B]/30"></div>`;

  const overlay = root.querySelector("#pp-search-overlay");
  const input = root.querySelector("#pp-search-input");
  const resultsEl = root.querySelector("#pp-search-results");
  const toast = root.querySelector("#pp-toast");
  const refreshIcon = root.querySelector("#pp-refresh-icon");
  const settingsPop = root.querySelector("#pp-settings-popover");
  const settingsScrim = root.querySelector("#pp-settings-scrim");
  const settingsBtn = root.querySelector('[data-act="open-settings"]');
  function isSettingsOpen() { return settingsPop && !settingsPop.classList.contains("hidden"); }
  function openSettings() {
    if (!settingsPop) return;
    paintSettings();
    settingsPop.classList.remove("hidden");
    settingsScrim?.classList.remove("hidden");
    settingsBtn?.setAttribute("aria-expanded", "true");
  }
  function closeSettings() {
    settingsPop?.classList.add("hidden");
    settingsScrim?.classList.add("hidden");
    settingsBtn?.setAttribute("aria-expanded", "false");
  }
  function paintSettings() {
    if (!settingsPop) return;
    const light = getTheme() === "light";
    const themeIcon = settingsPop.querySelector("[data-set-theme-icon]");
    if (themeIcon) themeIcon.innerHTML = light ? MOON_ICON : SUN_ICON;
    const setText = (sel, val) => { const el = settingsPop.querySelector(sel); if (el) el.textContent = val; };
    setText("[data-settings-title]", t("header.settings"));
    setText("[data-set-theme-label]", t("header.theme"));
    setText("[data-set-theme-value]", light ? t("header.lightMode") : t("header.darkMode"));
    setText("[data-set-lang-label]", t("header.language"));
    setText("[data-set-lang-value]", getLang() === "ar" ? "العربية" : "English");
    setText("[data-set-sound-label]", t("header.sound"));
    setText("[data-set-sound-value]", isSoundMuted() ? t("header.soundOff") : t("header.soundOn"));
    setText("[data-set-refresh-label]", t("header.refresh"));
    const soundIcon = settingsPop.querySelector("[data-set-sound-icon]");
    if (soundIcon) soundIcon.innerHTML = isSoundMuted() ? SOUND_OFF_ICON : SOUND_ON_ICON;
    settingsPop.querySelector("[data-set-sound]")?.setAttribute("aria-pressed", String(!isSoundMuted()));
    settingsPop.setAttribute("aria-label", t("header.settings"));
    settingsBtn?.setAttribute("aria-label", t("header.settings"));
  }
  settingsScrim?.addEventListener("click", closeSettings);
  let clubIndex = null;
  let clubIndexPromise = null;
  const playerSearchCache = new Map(); // league:team:id -> prepared search text (bounded)
  function preparedForPlayer(leagueSlugP, teamIdP, teamNameP, p) {
    const key = `${leagueSlugP}:${teamIdP}:${p.id}`;
    let prepared = playerSearchCache.get(key);
    if (!prepared) {
      prepared = prepareSearchText(p.name, p.shortName || "", teamNameP);
      if (playerSearchCache.size >= 1000) playerSearchCache.clear(); // bounded: drop all, rebuild lazily
      playerSearchCache.set(key, prepared);
    }
    return prepared;
  }
  let debounce = null;
  let actions = [];
  let activeIdx = -1;
  let seq = 0;

  function showToast(msg) {
    toast.textContent = msg;
    toast.classList.remove("hidden");
    setTimeout(() => toast.classList.add("hidden"), 2600);
  }

  async function ensureClubIndex() {
    if (clubIndex) return clubIndex;
    if (!clubIndexPromise) {
      clubIndexPromise = Promise.allSettled(TOP5_LEAGUES.map((l) => getLeagueClubIndex(l.slug)))
        .then((rs) => {
          clubIndex = rs.flatMap((r) => (r.status === "fulfilled" ? r.value : []));
          // Precompute normalized search strings once, when the index loads.
          for (const c of clubIndex) c._search = prepareSearchText(c.name, c.shortName, c.abbr, leagueNameOf(c));
          return clubIndex;
        })
        .catch(() => { clubIndex = []; return clubIndex; });
    }
    return clubIndexPromise;
  }

  function openSearch() {
    overlay.classList.remove("hidden");
    overlay.classList.add("flex");
    input.value = "";
    renderIdle();
    setTimeout(() => input.focus(), 30);
    ensureClubIndex().then(() => { if (input.value) runSearch(input.value); else renderIdle(); });
  }
  function closeSearch() {
    overlay.classList.add("hidden");
    overlay.classList.remove("flex");
  }
  function isOpen() { return !overlay.classList.contains("hidden"); }

  function section(title, rows) {
    if (!rows.length) return "";
    return `<p class="px-3 pt-3 pb-1 text-[11px] uppercase tracking-[0.14em] text-slate-500 font-display">${esc(title)}</p>${rows.join("")}`;
  }
  function setActive(idx) {
    activeIdx = idx;
    resultsEl.querySelectorAll("[data-result]").forEach((el, i) => {
      el.style.background = i === idx ? "rgba(229,184,75,0.09)" : "";
      el.style.borderColor = i === idx ? "rgba(229,184,75,0.35)" : "transparent";
    });
  }

  function renderIdle() {
    actions = [];
    const fav = getFavoriteClub();
    const live = getLoadedMatches().filter((m) => m.status === "live").slice(0, 4);
    const rows = live.map((m) => {
      actions.push(() => jumpToMatch(m));
      const i = actions.length - 1;
      return `<button type="button" data-result="${i}" class="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl border border-transparent text-left hover:bg-white/[0.04]">
        <span class="live-dot w-2 h-2 rounded-full shrink-0"></span>
        <span class="text-sm text-white font-medium">${esc(m.home.shortName)} <span class="text-[#E5B84B] font-display">${esc(m.home.score ?? 0)}–${esc(m.away.score ?? 0)}</span> ${esc(m.away.shortName)}</span>
        <span class="ml-auto text-[11px] font-display text-[#EF4444]">${esc(m.displayClock || m.statusDetail)}</span></button>`;
    });
    resultsEl.innerHTML = `
      <div class="px-3 py-3 text-sm text-slate-400 leading-relaxed">
        ${esc(t("omni.intro"))}
        ${fav ? `<div class="mt-2 text-xs">${esc(t("omni.myClub"))}: <span class="text-white font-medium">${esc(fav.name)}</span></div>` : ""}
      </div>${section(t("omni.liveNow"), rows)}`;
    activeIdx = -1;
  }

  function jumpToMatch(m) {
    closeSearch();
    const date = localYYYYMMDDOfISO(m.dateISO);
    if (date) setSelectedDate(date);
    if (location.hash === "#matches") window.dispatchEvent(new CustomEvent("pp:jump-to-match", { detail: { key: m.key, date } }));
    else location.hash = "#matches";
  }

  async function runSearch(raw) {
    const q = raw.trim();
    const mySeq = ++seq;
    if (!q) { renderIdle(); return; }
    resultsEl.innerHTML = `<p class="px-3 py-6 text-sm text-slate-400 flex items-center gap-2"><span class="pp-spinning inline-block">⟳</span> ${esc(t("omni.searching"))}</p>`;
    const standingsClubs = await ensureClubIndex();
    if (mySeq !== seq) return;
    // Union with clubs from loaded matches (covers Nations League / Friendlies + UCL extras).
    const clubPool = new Map(standingsClubs.map((c) => [`${c.leagueSlug}:${c.id}`, c]));
    let loadedMatches = getLoadedMatches();
    loadedMatches.forEach((m) => {
      for (const side of [m.home, m.away]) {
        const k = `${m.leagueSlug}:${side.id}`;
        if (side.id && !clubPool.has(k)) clubPool.set(k, { id: side.id, name: side.name, shortName: side.shortName, abbr: side.abbr, logo: side.logo, leagueSlug: m.leagueSlug, leagueName: m.leagueName });
      }
    });
    const clubs = [...clubPool.values()];
    actions = [];
    const clubRows = filterBySearch(clubs, q, (c) => (c._search ||= prepareSearchText(c.name, c.shortName, c.abbr, leagueNameOf(c)))).slice(0, 6).map((c) => {
      actions.push(() => {
        setFavoriteClub({ id: c.id, name: c.name, logo: c.logo, abbr: c.abbr, leagueSlug: c.leagueSlug, leagueName: c.leagueName });
        closeSearch();
        showToast(t("omni.pinned", { name: c.name }));
      });
      const i = actions.length - 1;
      return `<button type="button" data-result="${i}" class="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl border border-transparent text-left hover:bg-white/[0.04]">
        ${c.logo ? `<img src="${esc(c.logo)}" alt="" class="w-7 h-7 object-contain shrink-0" loading="lazy" decoding="async">` : ""}
        <span class="min-w-0"><span class="block text-sm text-white truncate">${hl(c.name, q)}</span><span class="block text-[11px] text-slate-500">${esc(leagueNameOf(c))} · ${esc(t("omni.pinHint"))}</span></span>
        <span class="ml-auto text-[10px] font-display text-slate-500 shrink-0">${esc(c.abbr)}</span></button>`;
    });
    // From any view: if no matches are loaded yet (deep link), preload today's top-5 fixtures (cached).
    if (!loadedMatches.length) {
      const today = toYYYYMMDD();
      const pre = await Promise.allSettled(TOP5_LEAGUES.map((l) => getExactScoreboard(l.slug, today)));
      if (mySeq !== seq) return;
      const preloaded = pre.flatMap((r) => (r.status === "fulfilled" ? r.value.matches : []));
      if (preloaded.length) { registerLoadedMatches(preloaded); loadedMatches = getLoadedMatches(); }
    }
    const matchRows = filterBySearch(loadedMatches, q, (m) => (m._search ||= prepareSearchText(m.home.name, m.away.name, m.home.shortName, m.away.shortName, leagueNameOf(m))))
      .slice(0, 6).map((m) => {
        actions.push(() => jumpToMatch(m));
        const i = actions.length - 1;
        const score = m.status === "upcoming" ? formatLocalTime(m.dateISO) : `${m.home.score ?? 0}–${m.away.score ?? 0}`;
        const chip = m.status === "live" ? `<span class="text-[#EF4444] font-display">${esc(m.displayClock || "LIVE")}</span>` : m.status === "finished" ? `<span class="text-slate-500 font-display">${esc(m.statusDetail)}</span>` : `<span class="text-slate-400">${esc(score)}</span>`;
        return `<button type="button" data-result="${i}" class="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl border border-transparent text-left hover:bg-white/[0.04]">
          ${m.home.logo ? `<img src="${esc(m.home.logo)}" alt="" class="w-6 h-6 object-contain shrink-0" loading="lazy" decoding="async">` : ""}
          <span class="text-sm text-slate-200 truncate">${hl(m.home.shortName, q)} <span class="text-slate-500">${esc(t("common.vs"))}</span> ${hl(m.away.shortName, q)}</span>
          <span class="ml-auto text-[11px] shrink-0 flex items-center gap-2"><span class="text-slate-500 hidden sm:inline">${esc(leagueNameOf(m))}</span>${chip}</span></button>`;
      });

    // Players: (1) rosters already in the session/SWR cache (zero network),
    // then (2) rosters of clubs in loaded matches + My Club (cached).
    // Candidates are collected and ranked by smart-search score (stable for
    // ties) instead of keeping whichever roster was scanned first.
    const playerCandidates = [];
    const seenPlayers = new Set();
    const considerPlayer = (leagueSlugP, teamIdP, teamNameP, p) => {
      const key = `${leagueSlugP}:${teamIdP}:${p.id}`;
      if (seenPlayers.has(key)) return;
      seenPlayers.add(key);
      const score = scoreSearch(q, preparedForPlayer(leagueSlugP, teamIdP, teamNameP, p));
      if (score > 0) playerCandidates.push({ leagueSlugP, teamIdP, teamNameP, p, score, order: playerCandidates.length });
    };
    const cachedTeams = new Set();
    for (const cr of getCachedRosterPlayers()) {
      cachedTeams.add(`${cr.leagueSlug}:${cr.teamId}`);
      for (const p of cr.players) considerPlayer(cr.leagueSlug, cr.teamId, cr.teamName || cr.teamId, p);
    }
    if (playerCandidates.length < 6) {
      const scope = new Map();
      loadedMatches.forEach((m) => {
        if (m.home.id) scope.set(`${m.leagueSlug}:${m.home.id}`, { leagueSlug: m.leagueSlug, teamId: m.home.id, teamName: m.home.name });
        if (m.away.id) scope.set(`${m.leagueSlug}:${m.away.id}`, { leagueSlug: m.leagueSlug, teamId: m.away.id, teamName: m.away.name });
      });
      const favClub = getFavoriteClub();
      if (favClub?.id) scope.set(`${favClub.leagueSlug}:${favClub.id}`, { leagueSlug: favClub.leagueSlug, teamId: favClub.id, teamName: favClub.name });
      const scopeList = [...scope.values()].filter((s) => !cachedTeams.has(`${s.leagueSlug}:${s.teamId}`));
      const rosterResults = await Promise.allSettled(scopeList.map((s) => getRoster(s.leagueSlug, s.teamId).then((players) => ({ ...s, players }))));
      if (mySeq !== seq) return;
      for (const r of rosterResults) {
        if (r.status !== "fulfilled") continue;
        for (const p of r.value.players) considerPlayer(r.value.leagueSlug, r.value.teamId, r.value.teamName, p);
      }
    }

    const playerRows = playerCandidates
      .sort((a, b) => b.score - a.score || a.order - b.order)
      .slice(0, 6)
      .map(({ leagueSlugP, teamIdP, teamNameP, p }) => {
        const idx = actions.length;
        actions.push(() => { closeSearch(); location.hash = `#player/${leagueSlugP}/${teamIdP}/${p.id}`; });
        return `<button type="button" data-result="${idx}" class="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl border border-transparent text-left hover:bg-white/[0.04]">
          <span class="w-7 h-7 grid place-items-center rounded-full bg-white/[0.06] text-[10px] font-display font-bold text-[#E5B84B] shrink-0">${esc(p.position || "?")}</span>
          <span class="min-w-0"><span class="block text-sm text-white truncate">${hl(p.name, q)}</span><span class="block text-[11px] text-slate-500">${esc(teamNameP)}${p.jersey !== "" && p.jersey != null ? ` · #${esc(p.jersey)}` : ""}</span></span></button>`;
      });

    if (mySeq !== seq) return;
    const empty = !clubRows.length && !matchRows.length && !playerRows.length;
    resultsEl.innerHTML = empty
      ? `<div class="px-3 py-8 text-center"><p class="text-white font-display font-semibold">${esc(t("omni.noResults", { q }))}</p><p class="text-sm text-slate-500 mt-1">${esc(t("omni.noResultsHint"))}</p></div>`
      : section(t("omni.clubs"), clubRows) + section(t("omni.matches"), matchRows) + section(t("omni.players"), playerRows);
    setActive(actions.length ? 0 : -1);
  }

  input.addEventListener("input", () => { clearTimeout(debounce); debounce = setTimeout(() => runSearch(input.value), 150); });
  input.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown") { e.preventDefault(); setActive(Math.min(actions.length - 1, activeIdx + 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setActive(Math.max(0, activeIdx - 1)); }
    else if (e.key === "Enter" && activeIdx >= 0 && actions[activeIdx]) { e.preventDefault(); actions[activeIdx](); }
  });
  resultsEl.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-result]");
    if (btn) actions[Number(btn.dataset.result)]?.();
  });
  resultsEl.addEventListener("mouseover", (e) => {
    const btn = e.target.closest("[data-result]");
    if (btn) setActive(Number(btn.dataset.result));
  });
  overlay.addEventListener("click", (e) => { if (e.target === overlay) closeSearch(); });

  document.addEventListener("keydown", (e) => {
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === "k") { e.preventDefault(); isOpen() ? closeSearch() : openSearch(); }
    if (e.key === "Escape" && isOpen()) closeSearch();
    if (e.key === "Escape" && isSettingsOpen()) closeSettings();
  });
  window.addEventListener("pp:open-search", openSearch);

  function paintSoundToggle() {
    const toggle = root.querySelector("[data-sound-toggle]");
    const icon = root.querySelector("[data-sound-icon]");
    if (!toggle || !icon) return;
    const muted = isSoundMuted();
    toggle.setAttribute("aria-pressed", String(!muted));
    toggle.title = muted ? t("header.soundOff") : t("header.soundOn");
    icon.innerHTML = muted ? SOUND_OFF_ICON : SOUND_ON_ICON;
  }
  paintSoundToggle();
  window.addEventListener("pp:sound-changed", () => { paintSoundToggle(); paintSettings(); });

  function paintThemeToggle() {
    const toggle = root.querySelector("[data-theme-toggle]");
    const icon = root.querySelector("[data-theme-icon]");
    if (!toggle || !icon) return;
    const light = getTheme() === "light";
    toggle.title = light ? t("header.themeToDark") : t("header.themeToLight");
    icon.innerHTML = light ? MOON_ICON : SUN_ICON;
  }
  function paintLangToggle() {
    const en = root.querySelector("[data-lang-en]");
    const ar = root.querySelector("[data-lang-ar]");
    const sep = root.querySelector("[data-lang-sep]");
    if (!en || !ar) return;
    const isAr = getLang() === "ar";
    // <1024px (desktop toggle visible only >=768px) shows only the active
    // language, keeping the pill compact next to search/theme/sound/refresh.
    en.className = isAr ? "text-slate-500 hidden lg:inline" : "text-white font-bold";
    ar.className = isAr ? "text-white font-bold" : "text-slate-500 hidden lg:inline";
    if (sep) sep.className = "text-slate-600 mx-0.5 hidden lg:inline";
  }
  paintThemeToggle();
  paintLangToggle();
  paintSettings();
  window.addEventListener("pp:theme-changed", () => { paintThemeToggle(); paintSettings(); });
  window.addEventListener("pp:lang-changed", () => { paintLangToggle(); paintSettings(); });

  root.addEventListener("click", (e) => {
    if (e.target.closest("[data-set-theme]")) { setTheme(getTheme() === "light" ? "dark" : "light"); paintThemeToggle(); paintSettings(); return; }
    if (e.target.closest("[data-set-lang]")) { setLang(getLang() === "ar" ? "en" : "ar"); paintLangToggle(); paintSettings(); return; }
    if (e.target.closest("[data-set-sound]")) { setSoundMuted(!isSoundMuted()); paintSoundToggle(); paintSettings(); return; }
    if (e.target.closest("[data-set-refresh]")) {
      if (!tryManualRefresh()) return;
      refreshIcon?.classList.add("pp-spinning");
      root.querySelector("[data-set-refresh-icon]")?.classList.add("pp-spinning");
      window.dispatchEvent(new CustomEvent("pp:refresh"));
      setTimeout(() => { refreshIcon?.classList.remove("pp-spinning"); root.querySelector("[data-set-refresh-icon]")?.classList.remove("pp-spinning"); }, 1200);
      closeSettings();
      return;
    }
    if (e.target.closest("[data-theme-toggle]")) { setTheme(getTheme() === "light" ? "dark" : "light"); paintThemeToggle(); return; }
    if (e.target.closest("[data-lang-toggle]")) { setLang(getLang() === "ar" ? "en" : "ar"); paintLangToggle(); return; }
    if (e.target.closest("[data-sound-toggle]")) { setSoundMuted(!isSoundMuted()); paintSoundToggle(); return; }
    const btn = e.target.closest("[data-act]");
    if (!btn) return;
    if (btn.dataset.act === "open-search") openSearch();
    else if (btn.dataset.act === "open-settings") { isSettingsOpen() ? closeSettings() : openSettings(); }
    else if (btn.dataset.act === "open-drawer") document.body.classList.toggle("pp-drawer-open");
    else if (btn.dataset.act === "refresh") {
      if (!tryManualRefresh()) return; // 3s cooldown — ignore rapid-click spam
      refreshIcon.classList.add("pp-spinning");
      window.dispatchEvent(new CustomEvent("pp:refresh"));
      setTimeout(() => refreshIcon.classList.remove("pp-spinning"), 1200);
    }
  });
  let currentRoute = "matches";
  window.addEventListener("pp:route-changed", (e) => {
    // Close the settings sheet on real navigation only — a language toggle
    // re-renders the current route, which must not dismiss the open sheet.
    const nextRoute = e.detail?.route || "matches";
    if (nextRoute !== currentRoute) closeSettings();
    currentRoute = nextRoute;
    const titleEl = root.querySelector("#pp-page-title");
    if (titleEl) titleEl.textContent = t(TITLE_KEYS[currentRoute] || "header.page.matches");
  });
  window.addEventListener("pp:lang-changed", () => {
    const titleEl = root.querySelector("#pp-page-title");
    if (titleEl) titleEl.textContent = t(TITLE_KEYS[currentRoute] || "header.page.matches");
    const searchLabel = root.querySelector('[data-act="open-search"] span.truncate');
    if (searchLabel) searchLabel.textContent = t("header.searchPlaceholder");
    const refreshLabel = root.querySelector('[data-act="refresh"] span');
    if (refreshLabel) refreshLabel.textContent = t("header.refresh");
    if (input) input.placeholder = t("header.searchInputPlaceholder");
    const tip = overlay?.querySelector("p");
    if (tip) tip.textContent = t("omni.tip");
    paintSoundToggle();
    paintThemeToggle();
    paintLangToggle();
    paintSettings();
    if (isOpen()) renderIdle();
  });
  window.addEventListener("pp:live-count", (e) => {
    const chip = root.querySelector("#pp-live-chip");
    if (!chip) return;
    const n = e.detail?.count || 0;
    chip.classList.toggle("hidden", !n);
    chip.classList.toggle("flex", !!n);
    if (n) chip.lastChild.textContent = `${n} LIVE`;
  });
}
