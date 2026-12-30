import {
  LEAGUES, addDays, esc, formatDateLabel, formatLocalTime, getExactScoreboard, getNearestScoreboard,
  localYYYYMMDDOfISO, parseYYYYMMDD, setLoadedMatchesForLeagues, toYYYYMMDD,
} from "../api.js";
import {
  getActiveFilter, getFavoriteClub, getSelectedDate, isStarred, setActiveFilter,
  setFavoriteClub, setSelectedDate, toggleStar, tryManualRefresh,
} from "../store.js";
import { getLang, leagueNameFor, t } from "../i18n.js";
import { mountMatchDetail } from "./matchDetail.js";

const FILTER_LABEL_KEYS = { All: "matches.all", LIVE: "matches.live", Upcoming: "matches.upcoming", Finished: "matches.finished", "My Favorites": "matches.favourites" };

const FILTERS = ["All", "LIVE", "Upcoming", "Finished", "My Favorites"];
const FILTER_KEY = { LIVE: "live", Upcoming: "upcoming", Finished: "finished" };

export function mountMatches(root) {
  const savedDate = getSelectedDate();
  let selectedDate = savedDate && parseYYYYMMDD(savedDate) ? savedDate : toYYYYMMDD();
  let filter = FILTERS.includes(getActiveFilter()) ? getActiveFilter() : "All";
  let groups = []; // { league, data:{matches,effectiveDate,isFallback}|null, error }
  let loading = true;
  let loadError = false;
  let mounted = true;
  let pulseTimer = null;
  let secondsToPulse = 60;
  let pendingJumpKey = null;
  let loadSeq = 0; // stale-load guard: rapid date changes can never overwrite newer results
  const nearestLeagues = new Set(); // leagues where the user explicitly opted into "Show Nearest Matchday"
  const expanded = new Set(LEAGUES.map((l) => l.slug));
  // Desktop split-pane preview (>=1024px): selected match shown beside the list.
  let selectedPreview = null; // { leagueSlug, id, key } | null
  let previewCleanup = null;
  let previewMountedKey = null;

  const todayStr = () => toYYYYMMDD(new Date());
  const allMatches = () => groups.flatMap((g) => g.data?.matches || []);
  const liveCount = () => allMatches().filter((m) => m.status === "live").length;
  const isFavMatch = (m, fav = getFavoriteClub()) =>
    !!fav && (String(m.home.id) === String(fav.id) || String(m.away.id) === String(fav.id));
  const STATUS_ORDER = { live: 0, upcoming: 1, finished: 2 };
  const sortMatches = (list) => [...list].sort((a, b) => {
    const byStatus = (STATUS_ORDER[a.status] ?? 3) - (STATUS_ORDER[b.status] ?? 3);
    if (byStatus !== 0) return byStatus;
    const da = new Date(a.dateISO).getTime() || 0, db = new Date(b.dateISO).getTime() || 0;
    return a.status === "finished" ? db - da : da - db; // upcoming: earliest first; finished: most recent first
  });
  const visibleInGroup = (g, fav = getFavoriteClub()) => {
    const list = g.data?.matches || [];
    if (filter === "All") return sortMatches(list);
    if (filter === "My Favorites") return sortMatches(list.filter((m) => isStarred(m.key) || isFavMatch(m, fav)));
    return sortMatches(list.filter((m) => m.status === FILTER_KEY[filter]));
  };
  const groupRank = (g) => {
    const ms = g.data?.matches || [];
    if (ms.some((m) => m.status === "live")) return 0;
    if (ms.some((m) => m.status === "upcoming")) return 1;
    return 2;
  };
  const filterCounts = () => {
    const all = allMatches();
    const fav = getFavoriteClub();
    let live = 0, upcoming = 0, finished = 0, favourites = 0;
    for (const m of all) {
      if (m.status === "live") live++;
      else if (m.status === "upcoming") upcoming++;
      else if (m.status === "finished") finished++;
      if (isStarred(m.key) || isFavMatch(m, fav)) favourites++;
    }
    return { All: all.length, LIVE: live, Upcoming: upcoming, Finished: finished, "My Favorites": favourites };
  };

  // ---------- rendering ----------
  function dateStripHtml() {
    const base = parseYYYYMMDD(selectedDate) || new Date();
    const cells = [];
    for (let off = -3; off <= 3; off++) {
      const d = addDays(base, off);
      const ds = toYYYYMMDD(d);
      const isSel = ds === selectedDate;
      const isToday = ds === todayStr();
      const loc = getLang() === "ar" ? "ar-EG-u-nu-latn" : undefined;
      const weekday = new Intl.DateTimeFormat(loc, { weekday: "short" }).format(d);
      const month = new Intl.DateTimeFormat(loc, { month: "short" }).format(d);
      cells.push(`<button type="button" data-date="${ds}" aria-pressed="${isSel}" class="shrink-0 w-[62px] rounded-xl px-1 py-2 text-center border transition ${isSel ? "bg-[rgba(229,184,75,0.12)] border-[#E5B84B]/50 text-white" : "border-white/[0.07] text-slate-400 hover:text-white hover:bg-white/[0.04]"}">
        <span class="block text-[10px] font-display uppercase tracking-wider ${isSel ? "text-[#E5B84B]" : "text-slate-500"}">${weekday}</span>
        <span class="block font-display font-bold text-lg leading-tight">${d.getDate()}</span>
        <span class="block text-[10px] text-slate-500">${month}${isToday ? ` · <span class="text-[#22C55E] font-semibold">${esc(t("common.today"))}</span>` : ""}</span>
      </button>`);
    }
    return cells.join("");
  }

  function toolbarHtml() {
    const counts = filterCounts();
    const anyEmptyLeague = !loading && groups.length > 0 && groups.some((g) => !g.error && g.data && !g.data.matches.length && !nearestLeagues.has(g.league.slug));
    const anyNearest = groups.some((g) => g.data?.isFallback);
    const calValue = `${selectedDate.slice(0, 4)}-${selectedDate.slice(4, 6)}-${selectedDate.slice(6, 8)}`;
    return `
    <div class="glass rounded-2xl p-3 sm:p-4 pp-enter">
      <div class="flex items-center gap-2 overflow-x-auto pp-no-scrollbar pb-1" role="group" aria-label="Choose date">
        ${dateStripHtml()}
        <label class="shrink-0 ml-1 flex flex-col gap-1">
          <span class="text-[10px] font-display uppercase tracking-wider text-slate-500 pl-1">${esc(t("matches.calendar"))}</span>
          <input id="pp-cal" type="date" value="${calValue}" class="rounded-xl border border-white/10 bg-white/[0.04] px-2.5 py-2 text-sm text-white outline-none focus:border-[#E5B84B]/50" aria-label="Pick a date">
        </label>
        ${selectedDate !== todayStr() ? `<button type="button" data-today class="shrink-0 self-end rounded-xl px-3 py-2.5 text-sm font-semibold border border-[#22C55E]/40 text-[#22C55E] hover:bg-[#22C55E]/10 transition">${esc(t("common.today"))}</button>` : ""}
      </div>
      <div class="flex flex-wrap items-center gap-2 mt-3">
        ${FILTERS.map((f) => `<button type="button" data-filter="${esc(f)}" aria-pressed="${filter === f}" class="flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-sm font-medium border transition ${filter === f ? (f === "LIVE" ? "bg-[#EF4444] border-[#EF4444] text-white" : "bg-[#E5B84B] border-[#E5B84B] text-[#14161C] font-semibold") : "border-white/10 text-slate-300 hover:border-white/30 hover:text-white"}">
          ${f === "LIVE" && counts.LIVE ? '<span class="live-dot w-1.5 h-1.5 rounded-full bg-white"></span>' : ""}${esc(t(FILTER_LABEL_KEYS[f] || f))}
          <span class="text-[11px] font-display ${filter === f ? "opacity-80" : "text-slate-500"}">${counts[f] ?? 0}</span>
        </button>`).join("")}
        <span class="ml-auto flex flex-wrap items-center gap-2 sm:gap-3 min-w-0 max-w-full">
          ${anyEmptyLeague ? `<button type="button" data-nearest-all class="flex items-center gap-1.5 rounded-xl px-3 py-2 text-sm font-semibold border border-amber-300/40 text-amber-300 hover:bg-amber-300/10 transition" title="${esc(t("matches.nearestBtn"))}">${esc(t("matches.nearestBtn"))}</button>` : ""}
          <span id="pp-pulse-chip" class="${liveCount() ? "flex" : "hidden"} items-center gap-2 text-xs font-display text-slate-300 border border-[#EF4444]/35 rounded-full px-2.5 py-1">
            <span class="live-dot w-1.5 h-1.5 rounded-full"></span><span>${esc(t("matches.livePulse"))} · <span id="pp-pulse-label" class="pp-ltr">60s</span></span>
          </span>
          <button type="button" data-refresh class="flex items-center gap-2 rounded-xl px-3 py-2 text-sm font-semibold border border-white/12 text-slate-200 hover:border-[#E5B84B]/50 hover:text-white transition ${loading ? "opacity-60 pointer-events-none" : ""}">
            <svg class="${loading ? "pp-spinning" : ""}" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M20 12a8 8 0 11-2.3-5.6M20 3v5h-5"/></svg>
            ${esc(t("header.refresh"))}
          </button>
        </span>
      </div>
      <p class="text-xs text-slate-500 mt-2.5">${esc(t("matches.showingOn", { date: formatDateLabel(selectedDate) }))}${anyNearest ? ` · <span class="text-amber-300">${esc(t("matches.nearestNote"))}</span>` : ""} · ${esc(t("matches.timesNote"))}</p>
    </div>`;
  }

  function teamCell(m, side) {
    const team = m[side];
    const fav = getFavoriteClub();
    const isFav = fav && String(team.id) === String(fav.id);
    const logo = team.logo ? `<img src="${esc(team.logo)}" alt="" loading="lazy" decoding="async" class="w-6 h-6 sm:w-8 sm:h-8 object-contain shrink-0">` : "";
    const name = `<span class="truncate ${isFav ? "text-white font-bold" : "text-slate-200 font-medium"}"><span class="sm:hidden">${esc(team.abbr || team.shortName)}</span><span class="hidden sm:inline">${esc(team.shortName)}</span></span>`;
    const pinBtn = team.id ? `<button type="button" data-pin-team="${esc(team.id)}" data-pin-league="${esc(m.leagueSlug)}" data-pin-name="${esc(team.name)}" data-pin-logo="${esc(team.logo)}" data-pin-abbr="${esc(team.abbr)}" data-pin-league-name="${esc(m.leagueName)}" title="Pin as My Club" aria-label="Pin ${esc(team.name)} as My Club" class="${selectedPreview ? "hidden" : "hidden md:inline"} shrink-0 opacity-60 hover:opacity-100 hover:text-[#E5B84B] text-slate-500 transition text-sm leading-none">◎</button>` : "";
    const clubLink = team.id
      ? `<a href="#club/${esc(m.leagueSlug)}/${esc(team.id)}" class="flex items-center gap-2 min-w-0 ${side === "home" ? "justify-end text-right" : ""}" title="Open ${esc(team.name)} Club Hub">${side === "home" ? `${name}${logo}` : `${logo}${name}`}</a>`
      : (side === "home" ? `${name}${logo}` : `${logo}${name}`);
    if (side === "home") return `<div class="flex items-center justify-end gap-2 min-w-0 text-right">${pinBtn}${clubLink}</div>`;
    return `<div class="flex items-center gap-2 min-w-0">${clubLink}${pinBtn}</div>`;
  }

  function liveRingInfo(m) {
    const raw = String(m.displayClock || m.statusDetail || "").trim();
    if (/^HT|half/i.test(raw)) return { label: "HT", progress: 0.5, half: t("matches.ringHt") };
    const plus = raw.match(/(\d+)\s*\+\s*(\d+)/);
    const plain = raw.match(/(\d+)/);
    const mins = plus ? Number(plus[1]) + Number(plus[2]) * 0.5 : plain ? Number(plain[1]) : null;
    const half = Number(m.period) === 1 ? t("matches.ring1h")
      : Number(m.period) >= 2 ? t("matches.ring2h")
      : mins !== null ? (mins <= 45 ? t("matches.ring1h") : t("matches.ring2h")) : "";
    return {
      label: mins !== null ? (raw.includes("'") ? raw.replace(/\s+/g, "") : `${Math.floor(mins)}'`) : "LIVE",
      progress: mins !== null ? Math.min(0.99, Math.max(0.04, mins / 95)) : 0.1,
      half,
    };
  }

  function liveRingHtml(m) {
    const info = liveRingInfo(m);
    const r = 18, C = 2 * Math.PI * r;
    const fontSize = info.label.length > 4 ? 8 : 10;
    return `<span class="flex flex-col items-center gap-0.5 w-full" title="${esc(info.half)} ${esc(info.label)}">
      <svg width="44" height="44" viewBox="0 0 44 44" role="img" aria-label="${esc(info.label)} ${esc(info.half)}" class="pp-live-ring shrink-0">
        <circle cx="22" cy="22" r="${r}" fill="none" stroke="rgba(255,255,255,0.12)" stroke-width="3.5"/>
        <circle cx="22" cy="22" r="${r}" fill="none" stroke="#22C55E" stroke-width="3.5" stroke-linecap="round" stroke-dasharray="${(C * info.progress).toFixed(1)} ${C.toFixed(1)}" transform="rotate(-90 22 22)"/>
        <text x="22" y="25.5" text-anchor="middle" font-size="${fontSize}" font-weight="700" fill="#22C55E" style="font-family:'Chakra Petch',sans-serif">${esc(info.label)}</text>
      </svg>
      <span class="text-[9px] font-display font-semibold text-slate-500 leading-none">${esc(info.half || t("matches.live"))}</span>
    </span>`;
  }

  function matchRow(m, isNearest = false) {
    const starred = isStarred(m.key);
    const isPreviewSelected = selectedPreview?.key === m.key;
    let timeHtml;
    if (m.status === "live") timeHtml = liveRingHtml(m);
    else if (m.status === "finished") timeHtml = `<span class="font-display font-semibold text-slate-300 text-sm whitespace-nowrap">${esc(m.statusDetail)}</span><span class="${selectedPreview ? "hidden" : "hidden sm:block"} text-[11px] text-slate-500 mt-0.5 whitespace-nowrap">${esc(formatLocalTime(m.dateISO))}</span>`;
    else timeHtml = `<span class="font-display font-semibold text-white text-sm whitespace-nowrap">${esc(formatLocalTime(m.dateISO))}</span>${isNearest ? "" : `<span class="${selectedPreview ? "hidden" : "hidden sm:block"} text-[11px] text-slate-500 mt-0.5 whitespace-nowrap">${esc(formatDateLabel(localYYYYMMDDOfISO(m.dateISO) || selectedDate))}</span>`}`;
    const score = /cancel|postpon/i.test(m.statusDetail || "")
      ? `<span class="font-display text-slate-600 text-sm font-bold">—</span>`
      : m.status === "upcoming"
      ? `<span class="font-display text-slate-600 text-sm font-bold">${esc(t("common.vs"))}</span>`
      : `<span class="font-display font-bold text-lg sm:text-xl ${m.status === "live" ? "text-[#EF4444]" : "text-white"}">${m.home.score ?? 0}<span class="text-slate-600 mx-1">–</span>${m.away.score ?? 0}</span>`;
    const actualDate = localYYYYMMDDOfISO(m.dateISO) || "";
    const actualBadge = isNearest ? `<span class="mt-1 inline-block text-[9px] font-display font-bold text-amber-300 border border-amber-300/40 rounded px-1 py-px whitespace-nowrap" title="Actual match date (nearest matchday)">${esc(formatDateLabel(actualDate))}</span>` : "";
    return `<article id="match-${esc(m.key.replaceAll(":", "-"))}" data-match-key="${esc(m.key)}" data-match-league="${esc(m.leagueSlug)}" data-match-id="${esc(m.id)}" data-actual-date="${esc(actualDate)}" data-is-nearest="${isNearest}" tabindex="0" role="button" aria-current="${isPreviewSelected}" aria-label="${esc(m.home.name)} versus ${esc(m.away.name)}${isNearest ? ` on ${esc(formatDateLabel(actualDate))}` : ""}" class="pp-match-row cursor-pointer flex items-center gap-1.5 sm:gap-3 px-3 sm:px-4 py-3 border-b border-white/[0.05] last:border-b-0 ${isPreviewSelected ? "bg-[rgba(229,184,75,0.08)]" : ""}">
      <div class="${selectedPreview ? "w-[52px]" : "w-[52px] sm:w-[84px]"} shrink-0">${timeHtml}${actualBadge}</div>
      <div class="flex-1 grid grid-cols-[1fr_auto_1fr] items-center gap-1.5 sm:gap-3 min-w-0">
        ${teamCell(m, "home")}
        <div class="${selectedPreview ? "min-w-[42px]" : "min-w-[42px] sm:min-w-[64px]"} text-center pp-ltr">${score}</div>
        ${teamCell(m, "away")}
      </div>
      <span class="${selectedPreview ? "hidden" : "hidden xl:block w-44"} shrink-0 text-right text-[11px] text-slate-500 truncate" title="${esc(m.venue)}">${esc(m.venue)}</span>
      <button type="button" data-star="${esc(m.key)}" aria-pressed="${starred}" aria-label="${starred ? "Unstar" : "Star"} match ${esc(m.home.shortName)} versus ${esc(m.away.shortName)}" title="${starred ? "Starred — tap to remove" : "Star this match"}" class="shrink-0 w-9 h-9 grid place-items-center rounded-lg text-lg leading-none transition hover:bg-white/[0.06] ${starred ? "pp-star-on" : "text-slate-600 hover:text-amber-300"}">★</button>
    </article>`;
  }

  function groupsHtml() {
    if (loading && !groups.length) {
      return `<div class="space-y-3 mt-4" aria-label="Loading matches">${[1, 2, 3].map(() => `<div class="glass rounded-2xl p-4"><div class="pp-skeleton h-4 w-44 rounded"></div><div class="pp-skeleton h-12 rounded-xl mt-3"></div><div class="pp-skeleton h-12 rounded-xl mt-2"></div></div>`).join("")}<p class="text-sm text-slate-400 text-center pt-1">Loading fixtures…</p></div>`;
    }
    if (loadError) {
      return `<div class="glass rounded-2xl mt-4 px-5 py-10 text-center pp-enter">
        <p class="font-display font-bold text-white text-lg">Couldn't load fixtures</p>
        <p class="text-sm text-slate-400 mt-1.5 max-w-md mx-auto">Live fixtures couldn't be loaded. Check your connection and try again.</p>
        <button type="button" data-refresh class="mt-4 rounded-xl px-4 py-2 text-sm font-semibold text-[#14161C] bg-gradient-to-r from-[#E5B84B] to-[#F0C965] hover:brightness-110 transition">Retry</button>
      </div>`;
    }
    // Compute each group's visible (filtered+sorted) rows once per render.
    const favClub = getFavoriteClub();
    const visibleByGroup = new Map(groups.map((g) => [g, visibleInGroup(g, favClub)]));
    // Progressive rendering keeps the LEAGUES order while any section is still
    // loading (a league's card never jumps around as faster leagues land);
    // once every section has settled, the Smart Match Sorting league order
    // (live first, then upcoming, then finished) applies as before.
    const anyPending = groups.some((g) => g.pending);
    const orderedGroups = groups
      .map((g, i) => ({ g, i }))
      .sort((a, b) => (anyPending ? a.i - b.i : groupRank(a.g) - groupRank(b.g) || a.i - b.i))
      .map(({ g }) => g);
    const blocks = orderedGroups.map((g) => {
      const visible = visibleByGroup.get(g);
      const total = g.data?.matches?.length || 0;
      if (filter !== "All" && visible.length === 0) return "";
      const open = expanded.has(g.league.slug);
      const liveN = (g.data?.matches || []).filter((m) => m.status === "live").length;
      const fallbackBadge = g.data?.isFallback ? `<span class="text-[10px] font-display font-semibold text-amber-300 border border-amber-300/30 rounded-full px-2 py-0.5 shrink-0" title="${esc(t("matches.nearestBtn"))}">${esc(t("matches.nearestBadge", { date: formatDateLabel(g.data.effectiveDate) }))}</span>` : "";
      let body;
      if (g.pending) body = `<div class="px-4 py-4 space-y-2" aria-label="Loading ${esc(g.league.name)}"><div class="pp-skeleton h-9 rounded-xl"></div><div class="pp-skeleton h-9 rounded-xl w-5/6"></div></div>`;
      else if (g.error) body = `<div class="px-4 py-5 text-sm text-slate-400 flex flex-wrap items-center gap-3">${esc(t("matches.leagueRetryHint"))}<button type="button" data-retry-league="${esc(g.league.slug)}" class="font-semibold text-[#E5B84B] hover:brightness-125">${esc(t("common.retry"))}</button></div>`;
      else if (!total) body = nearestLeagues.has(g.league.slug)
        ? `<p class="px-4 py-5 text-sm text-slate-500">${esc(t("matches.noNearest"))}</p>`
        : `<div class="px-4 py-5 flex flex-wrap items-center gap-x-4 gap-y-2"><p class="text-sm text-slate-400">${esc(t("matches.noMatchesOn", { date: formatDateLabel(selectedDate) }))} ${esc(t("matches.inLeague", { league: leagueNameFor(g.league.slug) }))}</p><button type="button" data-nearest-league="${esc(g.league.slug)}" class="rounded-lg px-3 py-1.5 text-xs font-semibold border border-amber-300/40 text-amber-300 hover:bg-amber-300/10 transition">${esc(t("matches.nearestBtn"))}</button></div>`;
      else if (!visible.length) body = `<p class="px-4 py-5 text-sm text-slate-500">${esc(t("matches.noMatchesFilter", { date: formatDateLabel(g.data.effectiveDate) }))}</p>`;
      else body = visible.map((m) => matchRow(m, g.data?.isFallback)).join("");
      return `<section id="league-${esc(g.league.slug)}" data-league-group="${esc(g.league.slug)}" class="glass rounded-2xl overflow-hidden pp-enter">
        <button type="button" data-collapse="${esc(g.league.slug)}" aria-expanded="${open}" class="w-full flex items-center gap-2.5 px-4 py-3.5 text-left hover:bg-white/[0.03] transition">
          <svg class="shrink-0 text-slate-400 transition-transform ${open ? "" : "-rotate-90"}" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M6 9l6 6 6-6"/></svg>
          <span class="w-2 h-2 rounded-full shrink-0" style="background:${g.league.accent}"></span>
          <span class="font-display font-bold text-white tracking-wide truncate min-w-0">${esc(leagueNameFor(g.league.slug))}</span>
          ${liveN ? `<span class="flex items-center gap-1.5 text-[10px] font-display font-bold text-[#EF4444] shrink-0"><span class="live-dot w-1.5 h-1.5 rounded-full"></span><span class="pp-ltr">${esc(liveN)} ${esc(t("matches.live"))}</span></span>` : ""}
          ${fallbackBadge}
          <span class="ml-auto text-xs text-slate-500 font-display shrink-0 hidden sm:inline">${esc(filter !== "All" ? t("matches.countOf", { n: visible.length, total }) : t("matches.count", { n: visible.length }))}</span>
        </button>
        ${open ? `<div>${body}</div>` : ""}
      </section>`;
    }).join("");

    const anyVisible = [...visibleByGroup.values()].some((v) => v.length > 0);
    if (!blocks || !anyVisible) {
      if (filter === "All" && blocks) {
        // Per-league cards already carry "No matches on <date>" + Show Nearest Matchday.
        return `<div class="space-y-3.5 mt-4">${blocks}</div>`;
      }
      return `<div class="glass rounded-2xl mt-4 px-5 py-10 text-center pp-enter">
        <p class="text-4xl text-slate-600" aria-hidden="true">◎</p>
        <p class="font-display font-bold text-white text-lg mt-2">${esc(t("matches.noMatchesFound"))}</p>
        <p class="text-sm text-slate-400 mt-1.5 max-w-md mx-auto">${filter === "My Favorites" ? esc(t("matches.favHint")) : esc(t("matches.nothingScheduled", { date: formatDateLabel(selectedDate) }))}</p>
        <button type="button" data-today class="mt-4 rounded-xl px-4 py-2 text-sm font-semibold border border-[#E5B84B]/40 text-[#E5B84B] hover:bg-[#E5B84B]/10 transition">${esc(t("matches.jumpToday"))}</button>
      </div>`;
    }
    return `<div class="space-y-3.5 mt-4">${blocks}</div>`;
  }

  function destroyPreview() {
    if (previewCleanup) { try { previewCleanup(); } catch { /* noop */ } previewCleanup = null; }
    previewMountedKey = null;
  }

  function syncSplitPane() {
    const layout = root.querySelector("#pp-split-layout");
    const pane = root.querySelector("#pp-split-pane");
    if (!layout || !pane) return;
    if (!selectedPreview) {
      destroyPreview();
      layout.classList.remove("pp-split-active");
      pane.className = "hidden";
      pane.innerHTML = "";
      return;
    }
    layout.classList.add("pp-split-active");
    pane.className = "hidden lg:block lg:sticky lg:top-20 mt-4 min-w-0";
    const key = selectedPreview.key;
    if (previewMountedKey !== key || !pane.querySelector("#pp-split-detail")) {
      destroyPreview();
      pane.innerHTML = `
        <div class="flex items-center gap-2 mb-3">
          <span class="font-display font-bold text-white tracking-wide text-sm">${esc(t("matches.preview"))}</span>
          <a href="#match/${esc(selectedPreview.leagueSlug)}/${esc(selectedPreview.id)}" data-expand-preview class="ml-auto flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-sm font-semibold text-[#14161C] bg-gradient-to-r from-[#E5B84B] to-[#F0C965] hover:brightness-110 transition shrink-0" title="${esc(t("matches.expand"))}"><span aria-hidden="true">⤢</span><span class="hidden xl:inline">${esc(t("matches.expand"))}</span></a>
          <button type="button" data-close-preview aria-label="${esc(t("matches.closePreview"))}" title="${esc(t("matches.closePreview"))}" class="w-8 h-8 grid place-items-center rounded-xl border border-white/12 text-slate-300 hover:border-white/35 hover:text-white transition shrink-0">✕</button>
        </div>
        <div id="pp-split-detail" class="min-w-0"></div>`;
      const detailRoot = pane.querySelector("#pp-split-detail");
      previewMountedKey = key;
      // Narrow side pane: force the vertical pitch + stacked coach cards so
      // avatars/names stay large and legible (full-page route stays landscape).
      previewCleanup = mountMatchDetail(detailRoot, selectedPreview.leagueSlug, selectedPreview.id, { compact: true, orientation: "vertical" }) || null;
    }
  }

  function activateMatchRow(row) {
    if (!row) return;
    const wide = window.matchMedia("(min-width: 1024px)").matches;
    if (wide) {
      const key = row.dataset.matchKey;
      if (selectedPreview?.key !== key) {
        selectedPreview = { leagueSlug: row.dataset.matchLeague, id: row.dataset.matchId, key };
      }
      render();
    } else {
      location.hash = `#match/${row.dataset.matchLeague}/${row.dataset.matchId}`;
    }
  }

  function render() {
    if (!mounted) return;
    const y = window.scrollY;
    if (!root.querySelector("#pp-matches-toolbar")) {
      root.innerHTML = `
      <div class="space-y-0">
        <div id="pp-matches-toolbar"></div>
        <div id="pp-split-layout" class="grid gap-4 items-start">
          <div id="pp-groups" class="min-w-0"></div>
          <aside id="pp-split-pane" aria-label="${esc(t("matches.preview"))}"></aside>
        </div>
      </div>`;
    }
    const toolbarEl = root.querySelector("#pp-matches-toolbar");
    const groupsEl = root.querySelector("#pp-groups");
    if (toolbarEl) toolbarEl.innerHTML = toolbarHtml();
    if (groupsEl) groupsEl.innerHTML = groupsHtml();
    syncSplitPane();
    if (Math.abs(window.scrollY - y) > 4) window.scrollTo(0, y);
    applyPendingJump();
  }

  function applyPendingJump() {
    if (!pendingJumpKey) return;
    const key = pendingJumpKey;
    pendingJumpKey = null;
    const rowId = `match-${key.replaceAll(":", "-")}`;
    requestAnimationFrame(() => {
      const el = document.getElementById(rowId);
      if (!el) return;
      el.scrollIntoView({ behavior: "smooth", block: "center" });
      el.style.boxShadow = "inset 0 0 0 1px rgba(229,184,75,0.55), 0 0 24px rgba(229,184,75,0.15)";
      el.style.background = "rgba(229,184,75,0.06)";
      setTimeout(() => { if (el.isConnected) { el.style.boxShadow = ""; el.style.background = ""; } }, 2400);
    });
  }

  // ---------- data ----------
  async function loadLeague(league, date, bypass, onUpdate) {
    try {
      // Exact selected date by default; nearest ONLY for leagues the user opted in.
      const fetcher = nearestLeagues.has(league.slug) ? getNearestScoreboard : getExactScoreboard;
      const data = await fetcher(league.slug, date, { bypassCache: bypass, ...(typeof onUpdate === "function" ? { onUpdate } : {}) });
      return { league, data, error: false };
    } catch {
      return { league, data: null, error: true };
    }
  }

  function syncRegistryAndPulse() {
    const slugs = groups.map((g) => g.league.slug);
    setLoadedMatchesForLeagues(allMatches(), slugs);
    window.dispatchEvent(new CustomEvent("pp:matches-updated", { detail: { matches: allMatches(), source: "hub" } }));
    window.dispatchEvent(new CustomEvent("pp:live-count", { detail: { count: liveCount() } }));
    if (liveCount() > 0 && mounted) startPulse(); else stopPulse();
  }

  async function load(bypass = false, keepGroups = false) {
    const mySeq = ++loadSeq;
    loading = true;
    if (!keepGroups) {
      // Never show the previous date's matches under a new date — but render
      // per-league skeleton cards instantly and fill each as it arrives.
      groups = LEAGUES.map((l) => ({ league: l, data: null, error: false, pending: true }));
      loadError = false;
      render();
    }
    // Parallel fetches; render progressively per league instead of blocking on the slowest.
    const tasks = LEAGUES.map((l, idx) => {
      // SWR: a stale localStorage entry renders instantly; when its background
      // revalidation lands a changed payload, refetch this one league from the
      // now-fresh caches (no onUpdate => no loop) and re-render just it.
      let swrHandled = false;
      const onSwrUpdate = () => {
        if (swrHandled || !mounted || mySeq !== loadSeq) return;
        swrHandled = true;
        loadLeague(l, selectedDate, false).then((res) => {
          if (!mounted || mySeq !== loadSeq) return;
          groups[idx] = res;
          syncRegistryAndPulse();
          render();
        });
      };
      return loadLeague(l, selectedDate, bypass, onSwrUpdate).then((res) => {
        if (!mounted || mySeq !== loadSeq) return;
        groups[idx] = res;
        syncRegistryAndPulse();
        render();
      });
    });
    await Promise.allSettled(tasks);
    if (!mounted || mySeq !== loadSeq) return; // a newer date/load superseded this one
    groups.forEach((g) => { g.pending = false; });
    loadError = groups.every((g) => g.error);
    loading = false;
    syncRegistryAndPulse();
    render();
  }

  function startPulse() {
    if (pulseTimer) return;
    secondsToPulse = 60;
    pulseTimer = setInterval(async () => {
      if (!mounted) return;
      if (document.visibilityState !== "visible") return;
      secondsToPulse -= 1;
      const label = root.querySelector("#pp-pulse-label");
      if (label) label.textContent = `${Math.max(0, secondsToPulse)}s`;
      if (secondsToPulse > 0) return;
      secondsToPulse = 60;
      const liveLeagues = groups.filter((g) => (g.data?.matches || []).some((m) => m.status === "live"));
      if (!liveLeagues.length) { stopPulse(); return; }
      const refreshed = await Promise.allSettled(liveLeagues.map((g) => loadLeague(g.league, g.data?.requestedDate || selectedDate, true)));
      if (!mounted) return;
      refreshed.forEach((r, i) => { if (r.status === "fulfilled" && !r.value.error) groups[groups.indexOf(liveLeagues[i])] = r.value; });
      syncRegistryAndPulse();
      render();
    }, 1000);
  }
  function stopPulse() {
    if (pulseTimer) { clearInterval(pulseTimer); pulseTimer = null; }
    window.dispatchEvent(new CustomEvent("pp:live-count", { detail: { count: liveCount() } }));
  }

  function setDate(ds, bypass = false) {
    if (!parseYYYYMMDD(ds)) return;
    selectedPreview = null;
    selectedDate = ds;
    nearestLeagues.clear(); // nearest opt-in applies to one selected date only
    setSelectedDate(ds);
    expanded.clear(); LEAGUES.forEach((l) => expanded.add(l.slug));
    load(bypass);
  }

  // ---------- events ----------
  function onRefresh() { load(true, true); }
  function onStarred() { if (mounted) render(); }
  function onFavorite() { if (mounted) render(); }
  function onLeagueJump(e) {
    const slug = e.detail?.leagueSlug;
    if (!slug || !mounted) return;
    expanded.add(slug);
    render();
    requestAnimationFrame(() => document.getElementById(`league-${slug}`)?.scrollIntoView({ behavior: "smooth", block: "start" }));
  }
  function onJumpToMatch(e) {
    if (!mounted) return;
    const { key, date } = e.detail || {};
    if (!key) return;
    pendingJumpKey = key;
    const leagueSlug = key.split(":")[0];
    expanded.add(leagueSlug);
    if (date && date !== selectedDate) { setDate(date); }
    else render();
  }
  const abort = new AbortController(); // root listeners below die with the view
  window.addEventListener("pp:refresh", onRefresh);
  window.addEventListener("pp:starred-changed", onStarred);
  window.addEventListener("pp:favorite-changed", onFavorite);
  window.addEventListener("pp:league-jump", onLeagueJump);
  window.addEventListener("pp:jump-to-match", onJumpToMatch);

  root.addEventListener("click", (e) => {
    if (e.target.closest('a[href^="#club/"]')) return; // club link: let the hash navigation happen
    const star = e.target.closest("[data-star]");
    if (star) { e.stopPropagation(); toggleStar(star.dataset.star); return; }
    const pin = e.target.closest("[data-pin-team]");
    if (pin) {
      e.stopPropagation();
      setFavoriteClub({ id: pin.dataset.pinTeam, name: pin.dataset.pinName, logo: pin.dataset.pinLogo, abbr: pin.dataset.pinAbbr, leagueSlug: pin.dataset.pinLeague, leagueName: pin.dataset.pinLeagueName });
      return;
    }
    const dateBtn = e.target.closest("[data-date]");
    if (dateBtn) { setDate(dateBtn.dataset.date); return; }
    if (e.target.closest("[data-today]")) { setDate(todayStr()); return; }
    const filterBtn = e.target.closest("[data-filter]");
    if (filterBtn) { filter = filterBtn.dataset.filter; setActiveFilter(filter); render(); return; }
    if (e.target.closest("[data-refresh]")) { if (tryManualRefresh()) load(true, true); return; }
    const nearestLeagueBtn = e.target.closest("[data-nearest-league]");
    if (nearestLeagueBtn) {
      const slug = nearestLeagueBtn.dataset.nearestLeague;
      const league = LEAGUES.find((l) => l.slug === slug);
      if (league) {
        nearestLeagues.add(slug);
        expanded.add(slug);
        const s = loadSeq;
        loadLeague(league, selectedDate, false).then((res) => { if (!mounted || s !== loadSeq) return; const i = groups.findIndex((g) => g.league.slug === slug); if (i >= 0) groups[i] = res; loadError = groups.every((g) => g.error); syncRegistryAndPulse(); render(); });
      }
      return;
    }
    if (e.target.closest("[data-nearest-all]")) {
      LEAGUES.forEach((l) => nearestLeagues.add(l.slug));
      load(false, true);
      return;
    }
    const retry = e.target.closest("[data-retry-league]");
    if (retry) {
      const league = LEAGUES.find((l) => l.slug === retry.dataset.retryLeague);
      if (league) { const s = loadSeq; loadLeague(league, selectedDate, true).then((res) => { if (!mounted || s !== loadSeq) return; const i = groups.findIndex((g) => g.league.slug === league.slug); if (i >= 0) groups[i] = res; loadError = groups.every((g) => g.error); syncRegistryAndPulse(); render(); }); }
      return;
    }
    const collapse = e.target.closest("[data-collapse]");
    if (collapse) { const s = collapse.dataset.collapse; expanded.has(s) ? expanded.delete(s) : expanded.add(s); render(); return; }
    if (e.target.closest("[data-close-preview]")) { selectedPreview = null; render(); return; }
    const row = e.target.closest("[data-match-key]");
    if (row) activateMatchRow(row);
  }, { signal: abort.signal });
  root.addEventListener("keydown", (e) => {
    const row = e.target.closest?.("[data-match-key]");
    if (row && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); activateMatchRow(row); }
  }, { signal: abort.signal });
  root.addEventListener("change", (e) => {
    if (e.target.id === "pp-cal" && e.target.value) setDate(e.target.value.replaceAll("-", ""));
  }, { signal: abort.signal });

  render();
  load(false);

  return function unmount() {
    mounted = false;
    abort.abort();
    destroyPreview();
    stopPulse();
    window.removeEventListener("pp:refresh", onRefresh);
    window.removeEventListener("pp:starred-changed", onStarred);
    window.removeEventListener("pp:favorite-changed", onFavorite);
    window.removeEventListener("pp:league-jump", onLeagueJump);
    window.removeEventListener("pp:jump-to-match", onJumpToMatch);
    window.dispatchEvent(new CustomEvent("pp:live-count", { detail: { count: 0 } }));
  };
}
