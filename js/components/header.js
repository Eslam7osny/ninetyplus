import { TOP5_LEAGUES, esc, formatLocalTime, getCachedRosterPlayers, getExactScoreboard, getLeagueClubIndex, getLoadedMatches, getRoster, localYYYYMMDDOfISO, registerLoadedMatches, toYYYYMMDD } from "../api.js";
import { getFavoriteClub, setFavoriteClub, setSelectedDate } from "../store.js";

function hl(text, q) {
  const safe = esc(text);
  if (!q) return safe;
  const i = safe.toLowerCase().indexOf(esc(q).toLowerCase());
  if (i < 0) return safe;
  return `${safe.slice(0, i)}<mark class="pp-hl">${safe.slice(i, i + q.length)}</mark>${safe.slice(i + q.length)}`;
}

const TITLES = { matches: "Matches Hub", players: "Players Explorer", player: "Player Profile", standings: "Standings", news: "News & Transfers" };

export function renderHeader(root) {
  if (!root) return;
  root.innerHTML = `
  <div class="sticky top-0 z-20 glass-strong border-b border-white/[0.08]">
    <div class="flex items-center gap-2 sm:gap-3 px-3 sm:px-5 h-16 max-w-[1400px] mx-auto">
      <button type="button" data-act="open-drawer" aria-label="Open menu" class="lg:hidden w-10 h-10 grid place-items-center rounded-xl border border-white/10 text-slate-200 hover:bg-white/5">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 7h16M4 12h16M4 17h16"/></svg>
      </button>
      <h1 id="pp-page-title" class="font-display font-bold text-base sm:text-lg tracking-wide text-white truncate">Matches Hub</h1>
      <span id="pp-live-chip" class="hidden items-center gap-1.5 text-[11px] font-display font-semibold text-[#FF2E63] border border-[#FF2E63]/40 rounded-full px-2 py-0.5 shrink-0"><span class="live-dot w-1.5 h-1.5 rounded-full"></span>LIVE</span>

      <button type="button" data-act="open-search" class="ml-auto flex items-center gap-2.5 flex-1 max-w-md rounded-xl border border-white/10 bg-white/[0.04] hover:border-[#00F0FF]/40 transition px-3 py-2 text-left text-sm text-slate-400 min-w-0">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" class="shrink-0"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>
        <span class="truncate">Search clubs, players, matches…</span>
        <kbd class="ml-auto shrink-0 text-[10px] font-display border border-white/15 rounded px-1.5 py-0.5 text-slate-400 hidden sm:block">Ctrl K</kbd>
      </button>

      <button type="button" data-act="refresh" title="Refresh Live Data (bypass cache)" class="shrink-0 flex items-center gap-2 rounded-xl px-3 py-2 text-sm font-semibold text-[#04121a] bg-gradient-to-r from-[#00F0FF] to-[#10B981] hover:brightness-110 transition">
        <svg id="pp-refresh-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M20 12a8 8 0 11-2.3-5.6M20 3v5h-5"/></svg>
        <span class="hidden md:inline">Refresh Live Data</span>
      </button>
    </div>
  </div>

  <div id="pp-search-overlay" class="fixed inset-0 z-50 hidden items-start justify-center px-3 pt-[8vh] bg-black/70 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label="Global search">
    <div class="glass-strong rounded-2xl w-full max-w-xl shadow-2xl overflow-hidden pp-enter">
      <div class="flex items-center gap-3 px-4 py-3.5 border-b border-white/10">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#00F0FF" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>
        <input id="pp-search-input" type="text" autocomplete="off" spellcheck="false" placeholder="Search clubs, players, loaded matches…" class="flex-1 bg-transparent outline-none text-[15px] text-white placeholder:text-slate-500 min-w-0">
        <kbd class="text-[10px] font-display border border-white/15 rounded px-1.5 py-0.5 text-slate-400">ESC</kbd>
      </div>
      <div id="pp-search-results" class="pp-scroll max-h-[55vh] overflow-y-auto p-2"></div>
      <p class="px-4 py-2.5 border-t border-white/[0.07] text-[11px] text-slate-500">Tip: selecting a club pins it as <span class="text-slate-300">My Club</span>. Players are searched across clubs in loaded matches<span id="pp-search-scope-note"></span>.</p>
    </div>
  </div>
  <div id="pp-toast" class="fixed bottom-5 left-1/2 -translate-x-1/2 z-[60] hidden glass-strong rounded-xl px-4 py-2.5 text-sm text-white shadow-2xl border border-[#00F0FF]/30"></div>`;

  const overlay = root.querySelector("#pp-search-overlay");
  const input = root.querySelector("#pp-search-input");
  const resultsEl = root.querySelector("#pp-search-results");
  const toast = root.querySelector("#pp-toast");
  const refreshIcon = root.querySelector("#pp-refresh-icon");
  let clubIndex = null;
  let clubIndexPromise = null;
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
        .then((rs) => { clubIndex = rs.flatMap((r) => (r.status === "fulfilled" ? r.value : [])); return clubIndex; })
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
    return `<p class="px-3 pt-3 pb-1 text-[11px] uppercase tracking-[0.14em] text-slate-500 font-display">${title}</p>${rows.join("")}`;
  }
  function setActive(idx) {
    activeIdx = idx;
    resultsEl.querySelectorAll("[data-result]").forEach((el, i) => {
      el.style.background = i === idx ? "rgba(0,240,255,0.09)" : "";
      el.style.borderColor = i === idx ? "rgba(0,240,255,0.35)" : "transparent";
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
        <span class="text-sm text-white font-medium">${esc(m.home.shortName)} <span class="text-[#00F0FF] font-display">${esc(m.home.score ?? 0)}–${esc(m.away.score ?? 0)}</span> ${esc(m.away.shortName)}</span>
        <span class="ml-auto text-[11px] font-display text-[#FF2E63]">${esc(m.displayClock || m.statusDetail)}</span></button>`;
    });
    resultsEl.innerHTML = `
      <div class="px-3 py-3 text-sm text-slate-400 leading-relaxed">
        Start typing to search <span class="text-slate-200">clubs</span> (top-5 leagues), <span class="text-slate-200">players</span> and <span class="text-slate-200">matches currently loaded</span>.
        ${fav ? `<div class="mt-2 text-xs">My Club: <span class="text-white font-medium">${esc(fav.name)}</span></div>` : ""}
      </div>${section("Live now", rows)}`;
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
    resultsEl.innerHTML = `<p class="px-3 py-6 text-sm text-slate-400 flex items-center gap-2"><span class="pp-spinning inline-block">⟳</span> Searching…</p>`;
    const standingsClubs = await ensureClubIndex();
    if (mySeq !== seq) return;
    // Union with clubs from loaded matches (covers Nations League / Friendlies + UCL extras).
    const clubPool = new Map(standingsClubs.map((c) => [`${c.leagueSlug}:${c.id}`, c]));
    getLoadedMatches().forEach((m) => {
      for (const side of [m.home, m.away]) {
        const k = `${m.leagueSlug}:${side.id}`;
        if (side.id && !clubPool.has(k)) clubPool.set(k, { id: side.id, name: side.name, shortName: side.shortName, abbr: side.abbr, logo: side.logo, leagueSlug: m.leagueSlug, leagueName: m.leagueName });
      }
    });
    const clubs = [...clubPool.values()];
    const ql = q.toLowerCase();
    actions = [];
    const clubRows = clubs.filter((c) => c.name.toLowerCase().includes(ql)).slice(0, 6).map((c) => {
      actions.push(() => {
        setFavoriteClub({ id: c.id, name: c.name, logo: c.logo, abbr: c.abbr, leagueSlug: c.leagueSlug, leagueName: c.leagueName });
        closeSearch();
        showToast(`${c.name} pinned as My Club`);
      });
      const i = actions.length - 1;
      return `<button type="button" data-result="${i}" class="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl border border-transparent text-left hover:bg-white/[0.04]">
        ${c.logo ? `<img src="${esc(c.logo)}" alt="" class="w-7 h-7 object-contain shrink-0" loading="lazy" decoding="async" onerror="this.remove()">` : ""}
        <span class="min-w-0"><span class="block text-sm text-white truncate">${hl(c.name, q)}</span><span class="block text-[11px] text-slate-500">${esc(c.leagueName)} · tap to pin as My Club</span></span>
        <span class="ml-auto text-[10px] font-display text-slate-500 shrink-0">${esc(c.abbr)}</span></button>`;
    });
    // From any view: if no matches are loaded yet (deep link), preload today's top-5 fixtures (cached).
    if (!getLoadedMatches().length) {
      const today = toYYYYMMDD();
      const pre = await Promise.allSettled(TOP5_LEAGUES.map((l) => getExactScoreboard(l.slug, today)));
      if (mySeq !== seq) return;
      const preloaded = pre.flatMap((r) => (r.status === "fulfilled" ? r.value.matches : []));
      if (preloaded.length) registerLoadedMatches(preloaded);
    }
    const matchRows = getLoadedMatches()
      .filter((m) => `${m.home.name} ${m.away.name} ${m.leagueName}`.toLowerCase().includes(ql))
      .slice(0, 6).map((m) => {
        actions.push(() => jumpToMatch(m));
        const i = actions.length - 1;
        const score = m.status === "upcoming" ? formatLocalTime(m.dateISO) : `${m.home.score ?? 0}–${m.away.score ?? 0}`;
        const chip = m.status === "live" ? `<span class="text-[#FF2E63] font-display">${esc(m.displayClock || "LIVE")}</span>` : m.status === "finished" ? `<span class="text-slate-500 font-display">${esc(m.statusDetail)}</span>` : `<span class="text-slate-400">${esc(score)}</span>`;
        return `<button type="button" data-result="${i}" class="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl border border-transparent text-left hover:bg-white/[0.04]">
          ${m.home.logo ? `<img src="${esc(m.home.logo)}" alt="" class="w-6 h-6 object-contain shrink-0" loading="lazy" decoding="async" onerror="this.remove()">` : ""}
          <span class="text-sm text-slate-200 truncate">${hl(m.home.shortName, q)} <span class="text-slate-500">vs</span> ${hl(m.away.shortName, q)}</span>
          <span class="ml-auto text-[11px] shrink-0 flex items-center gap-2"><span class="text-slate-500 hidden sm:inline">${esc(m.leagueShort)}</span>${chip}</span></button>`;
      });

    // Players: (1) rosters already in the session cache (zero network), then
    // (2) rosters of clubs in loaded matches + My Club (ESPN-cached).
    let playerRows = [];
    const seenPlayers = new Set();
    const pushPlayer = (leagueSlugP, teamIdP, teamNameP, p) => {
      if (playerRows.length >= 6) return;
      const key = `${leagueSlugP}:${teamIdP}:${p.id}`;
      if (seenPlayers.has(key) || !p.name.toLowerCase().includes(ql)) return;
      seenPlayers.add(key);
      const idx = actions.length;
      actions.push(() => { closeSearch(); location.hash = `#player/${leagueSlugP}/${teamIdP}/${p.id}`; });
      playerRows.push(`<button type="button" data-result="${idx}" class="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl border border-transparent text-left hover:bg-white/[0.04]">
        <span class="w-7 h-7 grid place-items-center rounded-full bg-white/[0.06] text-[10px] font-display font-bold text-[#00F0FF] shrink-0">${esc(p.position || "?")}</span>
        <span class="min-w-0"><span class="block text-sm text-white truncate">${hl(p.name, q)}</span><span class="block text-[11px] text-slate-500">${esc(teamNameP)}${p.jersey !== "" && p.jersey != null ? ` · #${esc(p.jersey)}` : ""}</span></span></button>`);
    };
    const cachedTeams = new Set();
    for (const cr of getCachedRosterPlayers()) {
      cachedTeams.add(`${cr.leagueSlug}:${cr.teamId}`);
      for (const p of cr.players) pushPlayer(cr.leagueSlug, cr.teamId, cr.teamName || cr.teamId, p);
      if (playerRows.length >= 6) break;
    }
    if (playerRows.length < 6) {
      const scope = new Map();
      getLoadedMatches().forEach((m) => {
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
        for (const p of r.value.players) pushPlayer(r.value.leagueSlug, r.value.teamId, r.value.teamName, p);
        if (playerRows.length >= 6) break;
      }
    }

    if (mySeq !== seq) return;
    const empty = !clubRows.length && !matchRows.length && !playerRows.length;
    resultsEl.innerHTML = empty
      ? `<div class="px-3 py-8 text-center"><p class="text-white font-display font-semibold">No results for “${esc(q)}”</p><p class="text-sm text-slate-500 mt-1">Try a club name, a player in today’s fixtures, or check the spelling.</p></div>`
      : section("Clubs", clubRows) + section("Matches", matchRows) + section("Players", playerRows);
    setActive(actions.length ? 0 : -1);
  }

  input.addEventListener("input", () => { clearTimeout(debounce); debounce = setTimeout(() => runSearch(input.value), 180); });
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
  });
  window.addEventListener("pp:open-search", openSearch);

  root.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-act]");
    if (!btn) return;
    if (btn.dataset.act === "open-search") openSearch();
    else if (btn.dataset.act === "open-drawer") document.body.classList.toggle("pp-drawer-open");
    else if (btn.dataset.act === "refresh") {
      refreshIcon.classList.add("pp-spinning");
      window.dispatchEvent(new CustomEvent("pp:refresh"));
      setTimeout(() => refreshIcon.classList.remove("pp-spinning"), 1200);
    }
  });
  window.addEventListener("pp:route-changed", (e) => {
    const route = e.detail?.route || "matches";
    const t = root.querySelector("#pp-page-title");
    if (t) t.textContent = TITLES[route] || "PitchPulse";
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
