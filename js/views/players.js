import {
  TOP5_LEAGUES, esc, getLeagueTeams, getTeamRoster,
} from "../api.js";
import { getFavoriteClub, getPlayersSelection, setPlayersSelection } from "../store.js";
import { posGroup } from "../components/svgPitch.js";
import { coachCardHtml, initPlayerAvatars, playerAvatarHtml, teardownPlayerAvatars } from "../components/playerAvatar.js";
import { leagueShortFor, t } from "../i18n.js";
import { prepareSearchText, scoreSearch } from "../utils/search.js";

const POS_FILTERS = ["All", "GK", "DEF", "MID", "FWD"];
const POS_LABEL_KEYS = { All: "common.all", GK: "groups.gkShort", DEF: "groups.defShort", MID: "groups.midShort", FWD: "groups.fwdShort" };
const POS_KEY = { GK: 0, DEF: 1, MID: 2, FWD: 3 };
const GROUP_COLORS = ["#E5B84B", "#7AA2C4", "#9CA3AF", "#D08C4A"];
export function mountPlayersExplorer(root) {
  const saved = getPlayersSelection();
  let leagueSlug = TOP5_LEAGUES.some((l) => l.slug === saved?.leagueSlug) ? saved.leagueSlug : "eng.1";
  let teamId = saved?.teamId || null;
  let teams = [];
  let teamsById = new Map(); // O(1) club lookup by id (was teams.find per render)
  let players = [];
  let searchTimer = null;
  let coach = null;
  let rosterNote = "";
  let search = "";
  let posFilter = "All";
  let loadingTeams = true;
  let loadingRoster = false;
  let rosterError = false;
  let mounted = true;
  let seq = 0;

  function shellHtml() {
    const teamOptions = teams.map((t) => `<option value="${esc(t.id)}" ${String(t.id) === String(teamId) ? "selected" : ""}>${esc(t.name)}</option>`).join("");
    return `<div class="space-y-3.5">
      <section class="glass rounded-2xl p-3 sm:p-4 pp-enter" aria-label="Players explorer controls">
        <div class="flex flex-wrap items-center gap-2" role="tablist" aria-label="Choose league">
          ${TOP5_LEAGUES.map((l) => `<button type="button" data-players-league="${esc(l.slug)}" aria-pressed="${leagueSlug === l.slug}" class="flex items-center gap-2 rounded-full px-3.5 py-1.5 text-sm font-medium border transition ${leagueSlug === l.slug ? "bg-[#E5B84B] border-[#E5B84B] text-[#14161C] font-semibold" : "border-white/10 text-slate-300 hover:border-white/30 hover:text-white"}"><span class="w-2 h-2 rounded-full shrink-0" style="background:${l.accent}"></span>${esc(leagueShortFor(l.slug))}</button>`).join("")}
          <label class="flex flex-wrap items-center gap-2 min-w-0 max-w-full basis-full sm:basis-auto sm:ml-auto text-xs text-slate-400">${esc(t("players.club"))}
            <select id="pp-players-club" aria-label="Choose club" ${loadingTeams || !teams.length ? "disabled" : ""} class="rounded-xl border border-white/12 bg-[#16181F] px-2.5 py-2 text-sm text-white outline-none focus:border-[#E5B84B]/50 min-w-0 w-full sm:w-auto flex-1 sm:flex-none max-w-full truncate">
              ${teamOptions || `<option value="">${esc(t("players.loadingClubs"))}</option>`}
            </select>
          </label>
        </div>
        <div class="flex flex-wrap items-center gap-2 mt-3">
          <label class="flex items-center gap-2 flex-1 min-w-0 max-w-full basis-full sm:basis-auto rounded-xl border border-white/12 bg-white/[0.04] px-3 py-2 focus-within:border-[#E5B84B]/50 transition">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#E5B84B" stroke-width="2" class="shrink-0"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>
            <input id="pp-players-search" type="text" value="${esc(search)}" autocomplete="off" placeholder="${esc(t("players.searchPlaceholder"))}" aria-label="Search players" class="flex-1 bg-transparent outline-none text-sm text-white placeholder:text-slate-500 min-w-0">
          </label>
          <span class="flex flex-wrap gap-1.5" role="group" aria-label="Position filter">
            ${POS_FILTERS.map((f) => `<button type="button" data-pos-filter="${f}" aria-pressed="${posFilter === f}" class="rounded-full px-3 py-1.5 text-xs font-display font-semibold border transition ${posFilter === f ? "bg-[#7C8DA6] border-[#7C8DA6] text-white" : "border-white/12 text-slate-300 hover:border-white/35 hover:text-white"}">${esc(t(POS_LABEL_KEYS[f]))}</button>`).join("")}
          </span>
        </div>
      </section>
      <div id="pp-players-grid"></div>
    </div>`;
  }

  function gridHtml() {
    if (loadingTeams) return `<div class="glass rounded-2xl p-5"><div class="pp-skeleton h-5 w-52 rounded"></div><div class="grid sm:grid-cols-2 lg:grid-cols-3 gap-3 mt-4">${[1, 2, 3, 4, 5, 6].map(() => `<div class="pp-skeleton h-28 rounded-2xl"></div>`).join("")}</div><p class="text-sm text-slate-400 mt-3">${esc(t("players.loadingClubs"))}</p></div>`;
    if (loadingRoster) return `<div class="glass rounded-2xl p-5"><div class="pp-skeleton h-5 w-44 rounded"></div><div class="grid sm:grid-cols-2 lg:grid-cols-3 gap-3 mt-4">${[1, 2, 3, 4, 5, 6].map(() => `<div class="pp-skeleton h-28 rounded-2xl"></div>`).join("")}</div><p class="text-sm text-slate-400 mt-3">${esc(t("players.loadingSquad"))}</p></div>`;
    if (rosterError) return `<div class="glass rounded-2xl px-5 py-10 text-center pp-enter"><p class="font-display font-bold text-white text-lg">${esc(t("players.squadUnavailable"))}</p><p class="text-sm text-slate-400 mt-1.5 max-w-md mx-auto">${esc(t("players.squadUnavailableHint"))}</p><button type="button" data-players-retry class="mt-4 rounded-xl px-4 py-2 text-sm font-semibold text-[#14161C] bg-gradient-to-r from-[#E5B84B] to-[#F0C965] hover:brightness-110 transition">${esc(t("common.retry"))}</button></div>`;
    const q = search.trim();
    // _search/_pos are precomputed once at roster load (no per-keystroke
    // normalization/posGroup scans). Smart search folds diacritics/Arabic,
    // resolves aliases, matches tokens in any order, and tolerates 1-edit
    // typos; results rank by score within each position section.
    let visible = players.filter((p) => posFilter === "All" || p._pos === POS_KEY[posFilter]);
    if (q) {
      visible = visible
        .map((p) => ({ p, s: scoreSearch(q, p._search) }))
        .filter((x) => x.s > 0)
        .sort((a, b) => b.s - a.s)
        .map((x) => x.p);
    }
    const team = teamsById.get(String(teamId));
    if (!visible.length) {
      return `<div class="glass rounded-2xl px-5 py-10 text-center pp-enter"><p class="font-display font-bold text-white text-lg">${esc(t("players.noPlayers"))}</p><p class="text-sm text-slate-400 mt-1.5 max-w-md mx-auto">${esc(q ? t("players.noPlayersMatch", { q: search }) : t("players.noPlayersFilter"))} ${esc(t("players.inSquad", { team: team?.name || "" }))}</p></div>`;
    }
    const cardFor = (p) => {
      const g = p._g;
      const color = GROUP_COLORS[g];
      return `<a href="#player/${esc(leagueSlug)}/${esc(teamId)}/${esc(p.id)}" class="glass rounded-2xl p-4 relative overflow-hidden group hover:border-[#E5B84B]/40 transition pp-enter block" aria-label="${esc(p.name)} profile">
        <span class="absolute -right-1 -top-3 font-display font-bold text-6xl text-white/[0.06] select-none pointer-events-none" aria-hidden="true">${esc(p.jersey !== "" && p.jersey != null ? p.jersey : "")}</span>
        <span class="relative flex items-start gap-3">
          ${playerAvatarHtml(p, { sizeClass: "w-12 h-12", textClass: "text-base", style: `border:1px solid ${color}`, teamName: team?.name || "" })}
          <span class="min-w-0">
            <span class="block font-display font-bold text-white leading-tight truncate group-hover:text-[#E5B84B] transition">${esc(p.name)}</span>
            <span class="flex items-center gap-1.5 mt-1.5 flex-wrap">
              <span class="text-[10px] font-display font-bold rounded px-1.5 py-0.5 border" style="color:${color};border-color:${color}66">${esc(p.posAbbr || p.position || POS_FILTERS[g + 1])}</span>
              ${p.jersey !== "" && p.jersey != null ? `<span class="text-[10px] font-display text-slate-400 border border-white/12 rounded px-1.5 py-0.5">#${esc(p.jersey)}</span>` : ""}
            </span>
            <span class="flex items-center gap-1.5 mt-2 text-[11px] text-slate-400">
              ${p.flag ? `<img src="${esc(p.flag)}" alt="" loading="lazy" decoding="async" class="w-4 h-4 object-contain">` : ""}
              ${[p.age != null ? `${esc(t("players.age"))} ${esc(p.age)}` : "", p.height ? esc(p.height) : "", p.nationality ? esc(p.nationality) : ""].filter(Boolean).join(" · ")}
            </span>
          </span>
        </span></a>`;
    };
    const SECTION_DEFS = [
      { key: 0, labelKey: "groups.gk" },
      { key: 1, labelKey: "groups.def" },
      { key: 2, labelKey: "groups.mid" },
      { key: 3, labelKey: "groups.fwd" },
    ];
    const sections = SECTION_DEFS
      .filter((sec) => posFilter === "All" || POS_KEY[posFilter] === sec.key)
      .map((sec) => {
        const list = visible.filter((p) => p._g === sec.key);
        if (!list.length) return "";
        return `<section aria-label="${esc(t(sec.labelKey))}">
          <h3 class="flex items-center gap-2 font-display font-bold text-white tracking-wide mb-2.5"><span class="w-2 h-2 rounded-full" style="background:${GROUP_COLORS[sec.key]}"></span>${esc(t(sec.labelKey))}<span class="text-[10px] font-display text-slate-400 border border-white/15 rounded-full px-1.5 py-px">${list.length}</span></h3>
          <div class="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">${list.map(cardFor).join("")}</div>
        </section>`;
      }).join("");
    return `<div class="space-y-6">
      ${coach ? coachCardHtml(coach, team?.name || "") : ""}
      ${rosterNote ? `<p class="text-xs text-slate-500">${esc(t(rosterNote))}</p>` : ""}
      <p class="text-xs text-slate-500 font-display">${esc(team?.name || "")} · ${esc(t("matches.count", { n: visible.length }))}${posFilter !== "All" || q ? ` · ${esc(t("players.shown"))}` : ""}</p>
      ${sections}
    </div>`;
  }

  function renderShell() {
    if (!mounted) return;
    root.innerHTML = shellHtml();
    updateGrid(true);
  }
  function updateGrid(keepFocus = false) {
    if (!mounted) return;
    const grid = root.querySelector("#pp-players-grid");
    if (grid) grid.innerHTML = gridHtml();
    initPlayerAvatars(grid);
    if (keepFocus) {
      const input = root.querySelector("#pp-players-search");
      if (input && search) { input.value = search; }
    }
  }

  async function loadRoster(bypass = false) {
    if (!teamId) { players = []; updateGrid(); return; }
    const mySeq = ++seq;
    loadingRoster = true;
    rosterError = false;
    updateGrid();
    try {
      const data = await getTeamRoster(leagueSlug, teamId, { bypassCache: bypass });
      if (!mounted || mySeq !== seq) return;
      const teamName = teamsById.get(String(teamId))?.name || data.team?.name || "";
      players = (data.players || []).map((p) => {
        const pos = posGroup(p);
        return { ...p, _search: prepareSearchText(p.name, p.shortName, teamName), _pos: pos, _g: Math.min(3, Math.max(0, pos)) };
      });
      coach = data.coach || null;
      rosterNote = data.rosterNoteKey || "";
    } catch {
      if (!mounted || mySeq !== seq) return;
      players = [];
      rosterError = true;
    }
    if (!mounted || mySeq !== seq) return;
    loadingRoster = false;
    updateGrid();
  }

  async function loadTeams(bypass = false) {
    const mySeq = ++seq;
    loadingTeams = true;
    renderShell();
    try {
      const list = await getLeagueTeams(leagueSlug, { bypassCache: bypass });
      if (!mounted || mySeq !== seq) return;
      teams = [...list].sort((a, b) => a.name.localeCompare(b.name));
    } catch {
      if (!mounted || mySeq !== seq) return;
      teams = [];
    }
    teamsById = new Map(teams.map((t) => [String(t.id), t]));
    if (!mounted || mySeq !== seq) return;
    // Default straight to the Favorite Club when it belongs to this league.
    const fav = getFavoriteClub();
    if (fav && fav.leagueSlug === leagueSlug && teams.some((t) => String(t.id) === String(fav.id))) teamId = fav.id;
    else if (!teams.some((t) => String(t.id) === String(teamId))) teamId = teams[0]?.id || null;
    setPlayersSelection(leagueSlug, teamId);
    loadingTeams = false;
    renderShell();
    await loadRoster(bypass);
  }

  const abort = new AbortController();
  root.addEventListener("click", (e) => {
    const leagueBtn = e.target.closest("[data-players-league]");
    if (leagueBtn) {
      const slug = leagueBtn.dataset.playersLeague;
      if (slug === leagueSlug) return;
      leagueSlug = slug;
      teamId = null;
      teams = []; teamsById = new Map(); // never leave the previous league's clubs in the dropdown
      players = [];
      loadingTeams = true;
      setPlayersSelection(slug, null);
      renderShell(); // dropdown immediately shows disabled "Loading clubs…"
      loadTeams(false);
      return;
    }
    const posBtn = e.target.closest("[data-pos-filter]");
    if (posBtn) { posFilter = posBtn.dataset.posFilter; renderShell(); return; }
    if (e.target.closest("[data-players-retry]")) { loadRoster(true); }
  }, { signal: abort.signal });
  root.addEventListener("input", (e) => {
    if (e.target.id === "pp-players-search") {
      search = e.target.value; // track immediately so shell re-renders keep the text…
      clearTimeout(searchTimer); // …but debounce the expensive grid re-render
      searchTimer = setTimeout(() => { if (mounted) updateGrid(); }, 150);
    }
  }, { signal: abort.signal });
  root.addEventListener("change", (e) => {
    if (e.target.id === "pp-players-club") {
      teamId = e.target.value || null;
      setPlayersSelection(leagueSlug, teamId);
      loadRoster(false);
    }
  }, { signal: abort.signal });

  renderShell();
  loadTeams(false);

  return function unmount() {
    mounted = false;
    abort.abort();
    clearTimeout(searchTimer);
    seq += 1;
    teardownPlayerAvatars();
  };
}
