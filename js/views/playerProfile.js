import {
  esc, formatDateLabel, formatLocalTime, getNextTeamMatches, getPlayerGameLog, getPlayerOverview, getPlayerSeasonStats,
  getStandings, getTeamRoster, leagueBySlug, localYYYYMMDDOfISO,
} from "../api.js";
import { openCyberCard } from "../components/cyberCard.js";
import { posGroup, zonePitchSvg } from "../components/svgPitch.js";
import { initPlayerAvatars, playerAvatarHtml, teardownPlayerAvatars } from "../components/playerAvatar.js";
import { leagueNameFor, t } from "../i18n.js";

const RADAR_DEFS = [
  { key: "appearances", labelKey: "profile.axisApps" },
  { key: "totalGoals", labelKey: "profile.axisGoals" },
  { key: "goalAssists", labelKey: "profile.axisAssists" },
  { key: "totalShots", labelKey: "profile.axisShots" },
  { key: "shotsOnTarget", labelKey: "profile.axisOnTarget" },
  { key: "yellowCards", labelKey: "profile.axisYellow" },
];
// Position-aware radar axes per group (GK 0 / DEF 1 / MID 2 / FWD 3). Each def
// tries its candidate stat keys in order; axes with no data for either player
// are dropped, and the generic set tops up sparse groups to a minimum.
const RADAR_BY_GROUP = {
  0: [
    { keys: ["appearances"], labelKey: "profile.axisApps" },
    { keys: ["minutesPlayed", "minutes"], labelKey: "profile.axisMinutes" },
    { keys: ["saves", "totalSaves", "goalkeepingSaves", "shotsSaved"], labelKey: "profile.axisSaves" },
    { keys: ["cleanSheets", "cleanSheet", "shutouts"], labelKey: "profile.axisCleanSheets" },
    { keys: ["goalsConceded", "concededGoals", "goalsAgainst"], labelKey: "profile.axisConceded" },
    { keys: ["yellowCards"], labelKey: "profile.axisYellow" },
    { keys: ["redCards"], labelKey: "profile.axisRed" },
  ],
  1: [
    { keys: ["appearances"], labelKey: "profile.axisApps" },
    { keys: ["tacklesWon", "totalTackles", "tackles"], labelKey: "profile.axisTackles" },
    { keys: ["interceptions"], labelKey: "profile.axisInterceptions" },
    { keys: ["clearances"], labelKey: "profile.axisClearances" },
    { keys: ["totalGoals"], labelKey: "profile.axisGoals" },
    { keys: ["foulsCommitted", "fouls"], labelKey: "profile.axisFouls" },
    { keys: ["yellowCards"], labelKey: "profile.axisYellow" },
  ],
  2: [
    { keys: ["appearances"], labelKey: "profile.axisApps" },
    { keys: ["goalAssists"], labelKey: "profile.axisAssists" },
    { keys: ["accuratePasses", "passesCompleted", "completedPasses"], labelKey: "profile.axisPasses" },
    { keys: ["keyPasses", "chancesCreated"], labelKey: "profile.axisKeyPasses" },
    { keys: ["totalGoals"], labelKey: "profile.axisGoals" },
    { keys: ["tacklesWon", "totalTackles", "tackles"], labelKey: "profile.axisTackles" },
    { keys: ["yellowCards"], labelKey: "profile.axisYellow" },
  ],
  3: [
    { keys: ["appearances"], labelKey: "profile.axisApps" },
    { keys: ["totalGoals"], labelKey: "profile.axisGoals" },
    { keys: ["goalAssists"], labelKey: "profile.axisAssists" },
    { keys: ["totalShots"], labelKey: "profile.axisShots" },
    { keys: ["shotsOnTarget"], labelKey: "profile.axisOnTarget" },
    { keys: ["foulsCommitted", "fouls"], labelKey: "profile.axisFouls" },
    { keys: ["yellowCards"], labelKey: "profile.axisYellow" },
  ],
};
const GROUP_LABEL_KEYS = ["groups.gk", "groups.def", "groups.mid", "groups.fwd"];
const fmtVal = (v) => (v === null || v === undefined ? "—" : String(v));

// --- Player-statistics accuracy helpers (pure, scope-explicit) ---
// Minimum-minutes qualification for any Per-90 rate: 450 minutes = five full
// matches. Below one match a single event dominates a rate (one goal in 45'
// reads as 2.00/90); at 450' one event moves a rate by at most 0.20/90, the
// smallest sample at which a rate is a statistic rather than an anecdote.
// Raw totals are ALWAYS shown untouched; only the derived rate is excluded.
export const PER90_MIN_MINUTES = 450;

/**
 * Four-state display decision for one stat value.
 * state "value": genuine value (0 is genuine: "0" total, "0.00" qualified rate)
 * state "missing": provider omitted/null for this stat
 * state "unavailable": Per-90 requested but no minutes in the same scope
 * state "belowMin": minutes exist but < PER90_MIN_MINUTES (rate excluded)
 */
export function rateDisplay(stat, minutes, per90) {
  const statMissing = stat === null || stat === undefined || (typeof stat === "number" && Number.isNaN(stat));
  if (!per90) return statMissing ? { state: "missing", text: "—" } : { state: "value", text: String(stat) };
  if (minutes === null || minutes === undefined || (typeof minutes === "number" && Number.isNaN(minutes))) return { state: "unavailable", text: "—" };
  if (statMissing) return { state: "missing", text: "—" };
  if (minutes < PER90_MIN_MINUTES) return { state: "belowMin", text: "—" };
  return { state: "value", text: ((stat / minutes) * 90).toFixed(2) };
}

/** Sum present values; null only when every input is null (never invents 0). */
export function sumNullable(values) {
  let seen = false;
  let total = 0;
  for (const v of values) {
    if (v !== null && v !== undefined && !Number.isNaN(Number(v))) { seen = true; total += Number(v); }
  }
  return seen ? total : null;
}

export function parseSeasonYear(displayName) {
  const m = String(displayName || "").match(/^(\d{4})/);
  return m ? Number(m[1]) : null;
}

function splitSeasonOf(s) {
  const m = String(s?.displayName || "").match(/^(\d{4}(?:-\d{2})?)/);
  return { year: parseSeasonYear(s?.displayName), label: m ? m[1] : String(s?.displayName || "") };
}

function splitValue(s, key) {
  const v = s?.stats?.[key];
  return v === undefined ? null : v;
}

/**
 * Group provider overview splits into one row per season×competition.
 * Overview splits are per team×competition (multiple team splits in the same
 * season+competition = mid-season transfer): their count stats are disjoint
 * and summed. Appearances/Minutes come ONCE per group from the Core
 * league-season Total for that exact competition (coreByCombo keyed
 * `${year}|${leagueSlug}`), falling back to same-split overview fields when
 * the provider supplies them; Starts stays distinct from Appearances.
 */
export function buildPlayerStatRows(splits, teamsById = {}, leaguesById = {}, coreByCombo = {}) {
  const groups = new Map();
  for (const s of splits || []) {
    const { year, label } = splitSeasonOf(s);
    const competition = leaguesById[String(s.leagueId || "")] || String(s.displayName || "").replace(/^\d{4}(?:-\d{2})?\s*/, "") || s.leagueSlug || "";
    const compKey = String(s.leagueId || "") || String(s.leagueSlug || "") || competition;
    const key = `${label}|${compKey}`;
    if (!groups.has(key)) groups.set(key, { year, season: label, competition, leagueSlug: s.leagueSlug || "", clubs: [], parts: [] });
    const g = groups.get(key);
    if (!g.leagueSlug && s.leagueSlug) g.leagueSlug = s.leagueSlug;
    const club = teamsById[String(s.teamId || "")] || String(s.teamSlug || "").replace(/-/g, " ");
    if (club && !g.clubs.includes(club)) g.clubs.push(club);
    g.parts.push(s);
  }
  const rows = [...groups.values()].map((g) => {
    const core = g.year && g.leagueSlug ? coreByCombo[`${g.year}|${g.leagueSlug}`] : null;
    const coreApps = core && core.appearances !== null && core.appearances !== undefined ? core.appearances : null;
    const coreMinutes = core ? (core.minutes ?? core.minutesPlayed ?? null) : null;
    const coreStarts = core && core.starts !== null && core.starts !== undefined ? core.starts : null;
    return {
      season: g.season,
      year: g.year,
      club: g.clubs.join(" + "),
      competition: g.competition,
      leagueSlug: g.leagueSlug,
      apps: coreApps ?? sumNullable(g.parts.map((s) => splitValue(s, "appearances"))),
      starts: coreStarts ?? sumNullable(g.parts.map((s) => splitValue(s, "starts"))),
      minutes: coreMinutes ?? sumNullable(g.parts.map((s) => splitValue(s, "minutesPlayed") ?? splitValue(s, "minutes"))),
      goals: sumNullable(g.parts.map((s) => splitValue(s, "totalGoals"))),
      assists: sumNullable(g.parts.map((s) => splitValue(s, "goalAssists"))),
      yellow: sumNullable(g.parts.map((s) => splitValue(s, "yellowCards"))),
      red: sumNullable(g.parts.map((s) => splitValue(s, "redCards"))),
    };
  });
  rows.sort((a, b) => ((b.year ?? -1) - (a.year ?? -1)) || String(b.season).localeCompare(String(a.season)) || String(a.competition).localeCompare(String(b.competition)));
  return rows;
}

/**
 * Totals over grouped rows. Count totals sum every row's present values.
 * Per-90 inputs (rateGoals/...) sum ONLY rows that carry minutes, so the
 * numerator and denominator always share the same competition scope; a
 * missing component stat inside that subset makes the rate stat null
 * (missing), never a partial sum presented as complete.
 */
export function aggregatePlayerTotals(rows) {
  const list = rows || [];
  const rateRows = list.filter((r) => r.minutes !== null && r.minutes !== undefined);
  const sumKey = (keyName, subset = list) => sumNullable(subset.map((r) => r[keyName]));
  const rateStat = (keyName) => {
    if (!rateRows.length) return null;
    if (rateRows.some((r) => r[keyName] === null || r[keyName] === undefined)) return null;
    return rateRows.reduce((acc, r) => acc + Number(r[keyName]), 0);
  };
  return {
    apps: sumKey("apps"),
    starts: sumKey("starts"),
    goals: sumKey("goals"),
    assists: sumKey("assists"),
    yellow: sumKey("yellow"),
    red: sumKey("red"),
    minutes: sumKey("minutes"),
    rateGoals: rateStat("goals"),
    rateAssists: rateStat("assists"),
    rateYellow: rateStat("yellow"),
    rateRed: rateStat("red"),
    rateMinutes: rateRows.length ? sumKey("minutes", rateRows) : null,
    coverage: {
      rows: list.length,
      seasons: new Set(list.map((r) => (r.year !== null && r.year !== undefined ? r.year : r.season))).size,
      competitions: new Set(list.map((r) => r.competition)).size,
      rowsWithMinutes: rateRows.length,
      rowsWithApps: list.filter((r) => r.apps !== null && r.apps !== undefined).length,
    },
  };
}

export function mountPlayerProfile(root, leagueSlug, teamId, playerId) {
  let player = null;
  let rosterPlayers = [];
  let team = null;
  let coach = null;
  let standingEntry = null;
  let nextMatch = null;
  let compareId = null;
  let statsMode = "total"; // "total" | "per90"
  let careerTotals = null;
  let careerRows = [];
  let gameLogRows = [];
  // Radar scope: ONE competition+season for BOTH compared players (Core types/1).
  let radarLeagueSlug = leagueSlug;
  let radarSeasonYear = null;
  const radarCoreByScope = new Map(); // `${league}|${year}|${playerId}` -> core stat map
  const radarKeyFor = (pid) => `${radarLeagueSlug}|${radarSeasonYear}|${pid}`;
  let loading = true;
  let notFound = false;
  let mounted = true;
  let seq = 0;
  let chart = null;
  const league = leagueBySlug(leagueSlug);

  function destroyChart() {
    if (chart) { try { chart.destroy(); } catch { /* noop */ } chart = null; }
  }

  function identityHtml() {
    const p = player;
    const tile = (labelKey, valueHtml) => `<div class="bg-white/[0.03] border border-white/[0.07] rounded-xl px-3 py-2.5 min-w-0"><p class="text-[10px] font-display uppercase tracking-wider text-slate-500 leading-snug">${esc(t(labelKey))}</p>${valueHtml}</div>`;
    const textVal = (v) => `<p class="font-display font-bold text-white text-sm mt-1 truncate">${esc(v)}</p>`;
    // Clean 2x3 bio grid: Position | Age | Height | Weight |
    // Preferred Foot/Nationality | Shirt/Club.
    const footNatHtml = p.foot
      ? textVal(p.foot)
      : `<p class="flex items-center gap-1.5 mt-1 min-w-0">${p.flag ? `<img src="${esc(p.flag)}" alt="" loading="lazy" decoding="async" class="w-5 h-5 object-contain shrink-0">` : ""}<span class="font-display font-bold text-white text-sm truncate">${esc(p.nationality || "—")}</span></p>`;
    const shirtClubHtml = `<a href="#club/${esc(leagueSlug)}/${esc(teamId)}" class="flex items-center gap-2 mt-1 group min-w-0">${p.jersey !== "" && p.jersey != null ? `<span class="font-display font-bold text-[#E5B84B] text-sm shrink-0">#${esc(p.jersey)}</span>` : ""}${team?.logo ? `<img src="${esc(team.logo)}" alt="" loading="lazy" decoding="async" class="w-6 h-6 object-contain shrink-0">` : ""}<span class="text-sm font-semibold text-white group-hover:text-[#E5B84B] transition truncate">${esc(team?.name || "Club")}</span></a>`;
    const factsHtml = [
      tile("profile.position", textVal(p.position || p.posAbbr || "—")),
      tile("profile.age", textVal(p.age != null ? String(p.age) : "—")),
      tile("profile.height", textVal(p.height || "—")),
      tile("profile.weight", textVal(p.weight || "—")),
      tile("profile.footNationality", footNatHtml),
      tile("profile.shirtClub", shirtClubHtml),
    ].join("");
    // Club-tinted matte hero banner fading into the surface (#16181F dark).
    return `<section class="glass rounded-2xl p-4 sm:p-5 pp-enter h-full" style="background:linear-gradient(120deg, ${esc(league.accent)}40, var(--pp-surface) 62%)" aria-label="Player identity">
      <div class="flex items-start gap-4">
        ${playerAvatarHtml(p, { sizeClass: "w-16 h-16 sm:w-20 sm:h-20", textClass: "text-xl", style: "border:1px solid rgba(229,184,75,0.5)", teamName: team?.name || "" })}
        <div class="min-w-0 flex-1">
          <h2 class="font-display font-bold text-white text-2xl leading-tight">${esc(p.name)}</h2>
          <p class="text-sm text-slate-400 mt-1 flex flex-wrap items-center gap-1.5">
            ${p.flag ? `<img src="${esc(p.flag)}" alt="" loading="lazy" decoding="async" class="w-5 h-5 object-contain">` : ""}
            <span>${esc(team?.name || "Club")}</span><span class="text-slate-600">·</span><span>${esc(leagueNameFor(leagueSlug))}</span>
          </p>
          <button type="button" data-open-cyber-card class="mt-3 flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold text-[#14161C] bg-gradient-to-r from-[#E5B84B] via-[#D9A83F] to-[#F0C965] hover:brightness-110 transition">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="9" cy="10" r="2"/><path d="M5 17c1-2 2.4-3 4-3s3 1 4 3M16 8h3m-3 4h3"/></svg>
            ${esc(t("profile.cyberCardBtn"))}
          </button>
        </div>
        ${p.jersey !== "" && p.jersey != null ? `<span class="font-display font-bold text-4xl text-white/[0.14] shrink-0" aria-hidden="true">#${esc(p.jersey)}</span>` : ""}
      </div>
      <div class="grid grid-cols-2 sm:grid-cols-3 gap-2 mt-4">${factsHtml}</div>
      ${coach ? `<p class="text-xs text-slate-500 mt-3">${esc(t("profile.coach"))}: <span class="text-slate-300">${esc(coach.name)}</span></p>` : ""}
    </section>`;
  }

  function clubContextHtml() {
    const rankLine = standingEntry
      ? `<span class="font-display font-bold text-white">#${esc(standingEntry.rank)}</span> ${esc(t("profile.rankLine", { rank: "", league: leagueNameFor(leagueSlug), pts: standingEntry.stats.Pts ?? "—" }).replace(/^#\s*/, ""))}`
      : `<span class="text-slate-500">${esc(t("profile.rankNA"))}</span>`;
    const nextHtml = nextMatch ? (() => {
      const isHome = String(nextMatch.home.id) === String(teamId);
      const opp = isHome ? nextMatch.away : nextMatch.home;
      return `<a href="#match/${esc(leagueSlug)}/${esc(nextMatch.id)}" class="pp-match-row flex items-center gap-3 rounded-xl border border-white/[0.08] px-3 py-2.5 mt-2 hover:border-[#E5B84B]/35">
        ${opp.logo ? `<img src="${esc(opp.logo)}" alt="" loading="lazy" decoding="async" class="w-9 h-9 object-contain shrink-0">` : ""}
        <span class="min-w-0"><span class="block text-sm font-medium text-white truncate">${esc(isHome ? t("common.vs") : t("common.at"))} ${esc(opp.name)}</span><span class="block text-[11px] text-slate-500">${esc(formatDateLabel(localYYYYMMDDOfISO(nextMatch.dateISO) || ""))} · ${esc(formatLocalTime(nextMatch.dateISO))} local${nextMatch.venue ? ` · ${esc(nextMatch.venue)}` : ""}</span></span>
        <span class="ml-auto text-[#E5B84B] text-sm shrink-0">→</span></a>`;
    })() : `<p class="text-sm text-slate-500 mt-2">${esc(t("profile.nextNA"))}</p>`;
    return `<section class="glass rounded-2xl p-4 sm:p-5 pp-enter" aria-label="Club context">
      <h3 class="font-display font-bold text-white tracking-wide">${esc(t("profile.clubContext"))}</h3>
      <p class="text-sm text-slate-300 mt-2 flex items-center gap-2">${team?.logo ? `<img src="${esc(team.logo)}" alt="" loading="lazy" decoding="async" class="w-6 h-6 object-contain">` : ""}<span>${rankLine}</span></p>
      <p class="text-[10px] font-display uppercase tracking-[0.14em] text-slate-500 mt-4">${esc(t("profile.nextMatch"))}</p>
      ${nextHtml}
    </section>`;
  }

  // Radar reads ONLY the shared-scope Core cache: both players' axes come
  // from the same competition+season (never roster splits of unknown scope).
  function statVal(p, key) {
    if (!radarSeasonYear || !p?.id) return null;
    const core = radarCoreByScope.get(radarKeyFor(String(p.id)));
    if (core && core[key] !== null && core[key] !== undefined) return core[key];
    return null;
  }
  function statValForDef(p, def) {
    const keys = def.keys || [def.key];
    for (const k of keys) {
      const v = statVal(p, k);
      if (v !== null && v !== undefined) return v;
    }
    return null;
  }
  function radarAxes(a, b) {
    const group = Math.min(3, Math.max(0, posGroup(a)));
    const axes = [];
    const used = new Set();
    const tryDef = (def) => {
      if (used.has(def.labelKey)) return;
      const av = statValForDef(a, def), bv = statValForDef(b, def);
      if (av === null || av === undefined || bv === null || bv === undefined) return;
      axes.push({ ...def, av, bv });
      used.add(def.labelKey);
    };
    (RADAR_BY_GROUP[group] || RADAR_DEFS).forEach(tryDef);
    if (axes.length < 3) RADAR_DEFS.forEach((d) => { if (axes.length < 6) tryDef(d); });
    return axes.slice(0, 7);
  }
  function secondaryGroups(p, primary) {
    const out = [];
    for (const seg of String(p.posAbbr || "").split("/")) {
      const g = posGroup({ posAbbr: seg.trim(), position: "" });
      if (g >= 0 && g <= 3 && g !== primary && !out.includes(g)) out.push(g);
    }
    return out;
  }
  // Total | Per-90 display with explicit 4-state distinction (value /
  // missing / unavailable / below-minimum-minutes); see rateDisplay().
  function stateTitle(state) {
    if (state === "missing") return t("profile.valMissing");
    if (state === "unavailable") return t("profile.valUnavailable");
    if (state === "belowMin") return t("profile.valBelowMin", { min: PER90_MIN_MINUTES });
    return "";
  }
  function displayStat(stat, mins) {
    const d = rateDisplay(stat, mins, statsMode === "per90");
    return { ...d, title: stateTitle(d.state) };
  }

  function radarHtml() {
    const other = rosterPlayers.find((p) => String(p.id) === String(compareId)) || null;
    const axes = other ? radarAxes(player, other) : [];
    const options = rosterPlayers.filter((p) => String(p.id) !== String(playerId))
      .map((p) => `<option value="${esc(p.id)}" ${String(p.id) === String(compareId) ? "selected" : ""}>${esc(p.name)}${p.jersey !== "" && p.jersey != null ? ` (#${esc(p.jersey)})` : ""}</option>`).join("");
    let body;
    if (!other) {
      body = `<p class="text-sm text-slate-400 mt-3">${esc(t("profile.pickTeammate"))}</p>`;
    } else if (axes.length < 3) {
      body = `<p class="text-sm text-slate-400 mt-3 leading-relaxed">${esc(t("profile.radarUnavailable", { other: other.name, player: player.name }))}</p>`;
    } else {
      body = `<div class="relative h-72 mt-2"><canvas id="pp-radar-canvas" aria-label="Radar comparison chart"></canvas></div>
        <p class="text-[11px] text-slate-500 mt-1">${esc(t("profile.radarNote"))}</p>
        <div class="grid sm:grid-cols-2 gap-x-6 gap-y-1 mt-3 text-xs">
          ${axes.map((a) => `<div class="flex items-center gap-2 py-1 border-b border-white/[0.05]"><span class="text-slate-400 w-24 shrink-0">${esc(t(a.labelKey))}</span><span class="font-display font-bold text-[#E5B84B]">${esc(fmtVal(a.av))}</span><span class="text-slate-600">${esc(t("common.vs"))}</span><span class="font-display font-bold text-[#93A5BB]">${esc(fmtVal(a.bv))}</span></div>`).join("")}
        </div>`;
    }
    const groupKey = GROUP_LABEL_KEYS[Math.min(3, Math.max(0, posGroup(player)))];
    return `<section class="glass rounded-2xl p-4 sm:p-5 pp-enter" aria-label="Radar comparison">
      <div class="flex flex-wrap items-center gap-2">
        <h3 class="font-display font-bold text-white tracking-wide">${esc(t("profile.radar"))}</h3>
        <span class="text-[10px] font-display font-bold px-2 py-0.5 rounded-full border border-[#E5B84B]/50 text-[#E5B84B]">${esc(t(groupKey))}</span>
        <label class="flex flex-wrap items-center gap-2 text-xs text-slate-400 min-w-0 max-w-full basis-full sm:basis-auto sm:ml-auto">${esc(t("profile.compareWith"))}
          <select id="pp-radar-select" aria-label="Player to compare" class="rounded-xl border border-white/12 bg-[#16181F] px-2.5 py-2 text-sm text-white outline-none focus:border-[#E5B84B]/50 min-w-0 w-full sm:w-auto max-w-full sm:max-w-[230px] flex-1 sm:flex-none truncate">${options}</select>
        </label>
      </div>
      <div id="pp-radar-body">${body}</div>
    </section>`;
  }

  function statsModeToggleHtml() {
    const btn = (mode, labelKey) => `<button type="button" data-stats-mode="${mode}" aria-pressed="${statsMode === mode}" class="rounded-full px-3.5 py-1.5 text-sm font-display font-semibold border transition ${statsMode === mode ? "bg-[#E5B84B] border-[#E5B84B] text-[#14161C]" : "border-white/10 text-slate-300 hover:border-white/35 hover:text-white"}">${esc(t(labelKey))}</button>`;
    return `<div class="inline-flex items-center gap-1.5 rounded-full border border-white/12 bg-white/[0.03] p-1 max-w-full" role="group" aria-label="${esc(t("profile.careerTotals"))}">${btn("total", "profile.statsTotal")}${btn("per90", "profile.statsPer90")}</div>`;
  }

  function careerKpiHtml() {
    if (!careerTotals) return "";
    const per90 = statsMode === "per90";
    // Apps/Starts are counts in both modes (never rate-converted, never conflated).
    // Rate tiles in Per-90 mode use rate* totals: same-scope rows only (see
    // aggregatePlayerTotals), with the minimum-minutes gate applied to rateMinutes.
    const countTile = (v) => (v === null || v === undefined ? { state: "missing", text: "—", title: t("profile.valMissing") } : { state: "value", text: String(v), title: "" });
    const rateTile = (totalKey, rateKey) => displayStat(per90 ? careerTotals[rateKey] : careerTotals[totalKey], per90 ? careerTotals.rateMinutes : null);
    const items = [
      ["profile.kpiApps", countTile(careerTotals.apps)],
      ["profile.kpiStarts", countTile(careerTotals.starts)],
      ["profile.kpiGoals", rateTile("goals", "rateGoals")],
      ["profile.kpiAssists", rateTile("assists", "rateAssists")],
      ["profile.kpiYellow", rateTile("yellow", "rateYellow")],
      ["profile.kpiRed", rateTile("red", "rateRed")],
    ];
    const cov = careerTotals.coverage;
    const notes = [t("profile.coverageLine", { rows: cov.rows, seasons: cov.seasons, comps: cov.competitions })];
    if (per90 && cov.rowsWithMinutes < cov.rows) notes.push(t("profile.rateScopeNote", { a: cov.rowsWithMinutes, b: cov.rows }));
    if (per90 && careerTotals.rateMinutes !== null && careerTotals.rateMinutes < PER90_MIN_MINUTES) notes.push(t("profile.minMinutesNote", { min: PER90_MIN_MINUTES }));
    return `<section class="glass rounded-2xl p-4 sm:p-5 pp-enter" aria-label="Tracked totals">
      <div class="flex flex-wrap items-center gap-2 mb-3">
        <h3 class="font-display font-bold text-white tracking-wide">${esc(t("profile.careerTotals"))}</h3>
        <span class="ml-auto">${statsModeToggleHtml()}</span>
      </div>
      <div class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
        ${items.map(([key, d]) => `<div class="bg-white/[0.03] border border-white/[0.07] rounded-xl px-3 py-3 text-center" ${d.title ? `title="${esc(d.title)}"` : ""}><p class="font-display font-bold text-2xl text-white">${esc(d.text)}</p><p class="text-[10px] font-display uppercase tracking-wider text-slate-500 mt-1">${esc(t(key))}</p></div>`).join("")}
      </div>
      <p class="text-[11px] text-slate-500 mt-2.5 leading-relaxed">${notes.map((n) => esc(n)).join(" ")}</p>
    </section>`;
  }

  function matrixHtml() {
    if (!careerRows.length) return "";
    const cell = (d) => `<td class="py-2.5 px-3 text-right font-display ${d.state === "value" ? "text-slate-100" : "text-slate-600"}" ${d.title ? `title="${esc(d.title)}"` : ""}>${esc(d.text)}</td>`;
    const appsCell = (r) => (r.apps === null || r.apps === undefined
      ? { state: "missing", text: "—", title: t("profile.valMissing") }
      : { state: "value", text: String(r.apps), title: "" });
    const rows = careerRows.map((r) => `<tr class="border-b border-white/[0.05] last:border-b-0 hover:bg-white/[0.03]">
      <td class="py-2.5 px-3 font-display font-semibold text-white whitespace-nowrap">${esc(r.season)}</td>
      <td class="py-2.5 px-3 text-slate-200">${esc(r.club)}</td>
      <td class="py-2.5 px-3 text-slate-400">${esc(r.competition)}</td>
      ${cell(appsCell(r))}${cell(displayStat(r.goals, r.minutes))}${cell(displayStat(r.assists, r.minutes))}${cell(displayStat(r.yellow, r.minutes))}${cell(displayStat(r.red, r.minutes))}
    </tr>`).join("");
    return `<section class="glass rounded-2xl p-4 sm:p-5 pp-enter" aria-label="Season by season">
      <h3 class="font-display font-bold text-white tracking-wide mb-2">${esc(t("profile.matrix"))}</h3>
      <div class="overflow-x-auto pp-scroll"><table class="w-full min-w-[560px] text-sm">
        <thead><tr class="border-b border-white/[0.08] text-[11px] uppercase tracking-wider text-slate-500 font-display">
          <th class="text-left py-2 px-3 font-medium">${esc(t("profile.thSeason"))}</th><th class="text-left py-2 px-3 font-medium">${esc(t("profile.thClub"))}</th><th class="text-left py-2 px-3 font-medium">${esc(t("profile.thCompetition"))}</th>
          ${["profile.thApps", "profile.thGoals", "profile.thAssists", "standings.thGoalsShort", "standings.thGoalsShort"].map((h, hi) => `<th class="text-right py-2 px-3 font-medium">${hi === 3 ? "YC" : hi === 4 ? "RC" : esc(t(h))}</th>`).join("")}
        </tr></thead><tbody>${rows}</tbody>
      </table></div>
    </section>`;
  }

  function gameLogHtml() {
    const card = (inner) => `<section class="glass rounded-2xl p-4 sm:p-5 pp-enter h-full" aria-label="Recent match log"><h3 class="font-display font-bold text-white tracking-wide mb-3">${esc(t("profile.gameLog"))}</h3>${inner}</section>`;
    if (!gameLogRows.length) return card(`<p class="text-sm text-slate-400">${esc(t("profile.gameLogEmpty"))}</p>`);
    const chip = (label, v, cls) => (v !== null && v !== undefined && v !== 0)
      ? `<span class="text-[10px] font-display font-bold rounded px-1.5 py-0.5 border ${cls}">${esc(label)} ${esc(v)}</span>` : "";
    const rows = gameLogRows.slice(0, 10).map((g) => {
      const mins = g.stats.minutes ?? g.stats.minutesPlayed ?? null;
      return `<li class="flex items-center gap-2.5 py-2 border-b border-white/[0.05] last:border-b-0">
        <span class="text-[11px] font-display text-slate-500 w-[74px] shrink-0">${esc(formatDateLabel(localYYYYMMDDOfISO(g.dateISO) || ""))}</span>
        <span class="min-w-0 flex-1"><span class="block text-sm text-slate-100 truncate">${esc(g.atVs === "@" ? t("common.at") : t("common.vs"))} ${esc(g.opponent.name)}</span><span class="block text-[11px] text-slate-500 pp-ltr">${esc(g.score)}${g.leagueName ? ` · ${esc(g.leagueName)}` : ""}</span></span>
        <span class="text-[11px] font-display text-slate-400 shrink-0" ${mins != null ? "" : `title="${esc(t("profile.minutesNA"))}"`}>${mins != null ? `${esc(mins)}'` : "—"}</span>
        ${chip("G", g.stats.totalGoals, "text-[#22C55E] border-[#22C55E]/40")}
        ${chip("A", g.stats.goalAssists, "text-[#E5B84B] border-[#E5B84B]/40")}
        ${chip("YC", g.stats.yellowCards, "text-amber-300 border-amber-300/40")}
        ${chip("RC", g.stats.redCards, "text-[#EF4444] border-[#EF4444]/40")}
      </li>`;
    }).join("");
    return card(`<ol class="list-none">${rows}</ol>`);
  }

  function buildChart() {
    destroyChart();
    const canvas = root.querySelector("#pp-radar-canvas");
    if (!canvas || !window.Chart) return;
    const other = rosterPlayers.find((p) => String(p.id) === String(compareId));
    const axes = other ? radarAxes(player, other) : [];
    if (!other || axes.length < 3) return;
    const norm = (v, otherV) => { const m = Math.max(v, otherV); return m > 0 ? Math.round((v / m) * 100) : 0; };
    const isLight = document.documentElement.dataset.theme === "light";
    chart = new window.Chart(canvas, {
      type: "radar",
      data: {
        labels: axes.map((a) => t(a.labelKey)),
        datasets: [
          { label: player.name, data: axes.map((a) => norm(a.av, a.bv)), backgroundColor: "rgba(229,184,75,0.18)", borderColor: "#E5B84B", pointBackgroundColor: "#E5B84B", pointBorderColor: "#14161C", borderWidth: 2 },
          { label: other.name, data: axes.map((a) => norm(a.bv, a.av)), backgroundColor: "rgba(147,165,187,0.16)", borderColor: "#93A5BB", pointBackgroundColor: "#93A5BB", pointBorderColor: "#14161C", borderWidth: 2 },
        ],
      },
      options: {
        responsive: true, maintainAspectRatio: false,
        plugins: { legend: { labels: { color: isLight ? "#334155" : "#CBD5E1", font: { family: "'Space Grotesk', sans-serif" } } } },
        scales: {
          r: {
            min: 0, max: 100,
            ticks: { display: false },
            grid: { color: isLight ? "rgba(15,23,42,0.12)" : "rgba(255,255,255,0.10)" },
            angleLines: { color: isLight ? "rgba(15,23,42,0.12)" : "rgba(255,255,255,0.10)" },
            pointLabels: { color: isLight ? "#475569" : "#94A3B8", font: { family: "'Chakra Petch', sans-serif", size: 11 } },
          },
        },
      },
    });
  }

  function render() {
    if (!mounted) return;
    destroyChart();
    const y = window.scrollY;
    if (loading && !player) {
      root.innerHTML = `<div class="space-y-3" aria-label="Loading player profile">
        <div class="glass rounded-2xl p-5"><div class="pp-skeleton h-6 w-64 rounded"></div><div class="pp-skeleton h-32 rounded-xl mt-4"></div></div>
        <div class="glass rounded-2xl p-5"><div class="pp-skeleton h-4 w-40 rounded"></div><div class="pp-skeleton h-56 rounded-xl mt-3"></div></div>
        <p class="text-sm text-slate-400 text-center">${esc(t("profile.loading"))}</p></div>`;
      return;
    }
    if (notFound || !player) {
      root.innerHTML = `<div class="space-y-3">
        <a href="#club/${esc(leagueSlug)}/${esc(teamId)}" class="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-300 hover:text-white border border-white/12 rounded-xl px-3 py-2 hover:border-[#E5B84B]/40 transition"><span aria-hidden="true">←</span> Club Hub</a>
        <div class="glass rounded-2xl px-5 py-10 text-center pp-enter">
          <p class="font-display font-bold text-white text-lg">${esc(t("profile.notFound"))}</p>
          <p class="text-sm text-slate-400 mt-1.5 max-w-md mx-auto">${esc(t("profile.notFoundHint"))}</p>
          <div class="mt-4 flex flex-wrap justify-center gap-2">
            <a href="#club/${esc(leagueSlug)}/${esc(teamId)}" class="rounded-xl px-4 py-2 text-sm font-semibold border border-[#E5B84B]/40 text-[#E5B84B] hover:bg-[#E5B84B]/10 transition">${esc(t("profile.openClubHub"))}</a>
            <a href="#players" class="rounded-xl px-4 py-2 text-sm font-semibold border border-white/15 text-slate-300 hover:text-white transition">${esc(t("profile.playersExplorer"))}</a>
          </div>
        </div></div>`;
      return;
    }
    root.innerHTML = `<div class="space-y-3.5">
      <a href="#club/${esc(leagueSlug)}/${esc(teamId)}" class="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-300 hover:text-white border border-white/12 rounded-xl px-3 py-2 hover:border-[#E5B84B]/40 transition"><span aria-hidden="true">←</span> ${esc(team?.name || "Club Hub")}</a>
      <div class="grid lg:grid-cols-5 gap-3.5 items-start">
        <div class="lg:col-span-3 min-w-0">${identityHtml()}</div>
        <section class="lg:col-span-2 glass rounded-2xl p-4 pp-enter min-w-0" aria-label="Position zone">
          <h3 class="font-display font-bold text-white tracking-wide mb-2">${esc(t("profile.zone"))}</h3>
          ${zonePitchSvg(Math.min(3, Math.max(0, posGroup(player))), secondaryGroups(player, Math.min(3, Math.max(0, posGroup(player)))))}
          <p class="flex items-center gap-2 text-xs text-slate-400 mt-1.5"><span class="w-2.5 h-2.5 rounded-full shrink-0" style="background:#E5B84B" aria-hidden="true"></span><span>${esc(t("profile.primaryPosition"))}:</span><span class="font-semibold text-slate-100 truncate">${esc(player.position || player.posAbbr || "—")}</span></p>
        </section>
      </div>
      ${careerKpiHtml()}
      <div class="grid lg:grid-cols-5 gap-3.5 items-start">
        <div class="lg:col-span-3 min-w-0">${matrixHtml()}</div>
        <div class="lg:col-span-2 min-w-0">${clubContextHtml()}</div>
      </div>
      <div class="grid lg:grid-cols-5 gap-3.5 items-start">
        <div class="lg:col-span-3 min-w-0" id="pp-radar-wrap">${radarHtml()}</div>
        <div class="lg:col-span-2 min-w-0">${gameLogHtml()}</div>
      </div>
    </div>`;
    buildChart();
    initPlayerAvatars(root, { immediate: true });
    if (Math.abs(window.scrollY - y) > 4) window.scrollTo(0, y);
  }

  async function load(bypass = false) {
    const mySeq = ++seq;
    loading = true;
    if (!player) render();
    const [rRoster, rStandings, rNext] = await Promise.allSettled([
      getTeamRoster(leagueSlug, teamId, { bypassCache: bypass }),
      getStandings(leagueSlug, null, { bypassCache: bypass }),
      getNextTeamMatches(leagueSlug, teamId, { days: 14, limit: 1, bypassCache: bypass }),
    ]);
    if (!mounted || mySeq !== seq) return;
    if (rRoster.status === "fulfilled") {
      team = rRoster.value.team;
      coach = rRoster.value.coach;
      rosterPlayers = rRoster.value.players || [];
      player = rosterPlayers.find((p) => String(p.id) === String(playerId)) || null;
      notFound = !player;
      if (player && !compareId) {
        const peer = rosterPlayers.find((p) => String(p.id) !== String(playerId) && posGroup(p) === posGroup(player))
          || rosterPlayers.find((p) => String(p.id) !== String(playerId));
        compareId = peer?.id || null;
      }
      if (!team && player) team = { name: "Club", logo: "", abbr: "" };
    } else {
      notFound = true;
    }
    if (rStandings.status === "fulfilled") {
      for (const g of rStandings.value.groups || []) {
        const found = g.entries.find((e) => String(e.team.id) === String(teamId));
        if (found) { standingEntry = found; break; }
      }
    }
    nextMatch = rNext.status === "fulfilled" ? (rNext.value?.[0] || null) : null;

    // Career totals, season matrix, game log, and core season stats for the radar.
    careerTotals = null;
    careerRows = [];
    gameLogRows = [];
    if (player) {
      const [rOverview, rLog] = await Promise.allSettled([
        getPlayerOverview(leagueSlug, playerId, { bypassCache: bypass }),
        getPlayerGameLog(leagueSlug, playerId, { bypassCache: bypass }),
      ]);
      if (!mounted || mySeq !== seq) return;
      gameLogRows = rLog.status === "fulfilled" ? rLog.value : [];
      if (rOverview.status === "fulfilled") {
        const ov = rOverview.value;
        // One Core lookup per actual season×competition combo present in the
        // provider splits (no arbitrary cap: combos come from the payload).
        const comboByKey = new Map();
        for (const s of ov.splits) {
          const y = parseSeasonYear(s.displayName);
          if (y && s.leagueSlug) comboByKey.set(`${y}|${s.leagueSlug}`, { year: y, slug: s.leagueSlug, key: `${y}|${s.leagueSlug}` });
        }
        const combos = [...comboByKey.values()].sort((a, b) => b.year - a.year);
        const coreResults = await Promise.allSettled(combos.map((c) => getPlayerSeasonStats(c.slug, playerId, c.year, { bypassCache: bypass })));
        if (!mounted || mySeq !== seq) return;
        const coreByCombo = {};
        combos.forEach((c, i) => {
          const r = coreResults[i];
          if (r.status === "fulfilled" && r.value) coreByCombo[c.key] = r.value;
        });
        // Grouped rows carry Apps/Starts/Minutes truthfully (Core Total per
        // competition applied once per group; Starts never relabelled Apps).
        careerRows = buildPlayerStatRows(ov.splits, ov.teamsById, ov.leaguesById, coreByCombo);
        careerTotals = aggregatePlayerTotals(careerRows);
        // Radar scope: latest season of THIS league when present, else the
        // latest combo overall — one scope shared by both compared players.
        const radarCombo = combos.find((c) => c.slug === leagueSlug) || combos[0] || null;
        radarLeagueSlug = radarCombo?.slug || leagueSlug;
        radarSeasonYear = radarCombo?.year || null;
        if (radarCombo && coreByCombo[radarCombo.key]) {
          radarCoreByScope.set(radarKeyFor(String(playerId)), coreByCombo[radarCombo.key]);
        }
        // Prime the radar comparison with the teammate's same-scope stats.
        if (compareId && radarSeasonYear && !radarCoreByScope.has(radarKeyFor(String(compareId)))) {
          const cs = await getPlayerSeasonStats(radarLeagueSlug, compareId, radarSeasonYear, { bypassCache: bypass }).catch(() => null);
          if (!mounted || mySeq !== seq) return;
          if (cs) radarCoreByScope.set(radarKeyFor(String(compareId)), cs);
        }
      }
    }
    loading = false;
    render();
  }

  function onRootClick(e) {
    const modeBtn = e.target.closest("[data-stats-mode]");
    if (modeBtn) {
      const v = modeBtn.dataset.statsMode;
      if ((v === "total" || v === "per90") && v !== statsMode) { statsMode = v; render(); }
      return;
    }
    if (e.target.closest("[data-open-cyber-card]") && player) {
      openCyberCard({
        player,
        team: team || { name: "Club", logo: "", abbr: "" },
        leagueName: league.name,
        leagueShort: league.short,
        accent: league.accent,
      });
    }
  }
  async function onRootChange(e) {
    if (e.target.id === "pp-radar-select") {
      compareId = e.target.value;
      const rebuild = () => {
        const wrap = root.querySelector("#pp-radar-wrap");
        destroyChart();
        if (wrap) wrap.innerHTML = radarHtml();
        buildChart();
      };
      rebuild();
      if (compareId && radarSeasonYear && !radarCoreByScope.has(radarKeyFor(String(compareId)))) {
        const cs = await getPlayerSeasonStats(radarLeagueSlug, compareId, radarSeasonYear).catch(() => null);
        if (!mounted) return;
        if (cs) radarCoreByScope.set(radarKeyFor(String(compareId)), cs);
        rebuild();
      }
    }
  }
  const abort = new AbortController();
  root.addEventListener("click", onRootClick, { signal: abort.signal });
  root.addEventListener("change", onRootChange, { signal: abort.signal });
  const onThemeChanged = () => { if (mounted && player) render(); };
  window.addEventListener("pp:theme-changed", onThemeChanged);

  render();
  load(false);

  return function unmount() {
    mounted = false;
    seq += 1;
    destroyChart();
    // Root element is reused across routes — always detach view listeners.
    abort.abort();
    window.removeEventListener("pp:theme-changed", onThemeChanged);
    teardownPlayerAvatars();
  };
}
