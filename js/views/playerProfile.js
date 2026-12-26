import {
  esc, formatDateLabel, formatLocalTime, getNextTeamMatches, getPlayerGameLog, getPlayerOverview, getPlayerSeasonStats,
  getStandings, getTeamRoster, leagueBySlug, localYYYYMMDDOfISO,
} from "../api.js";
import { openCyberCard } from "../components/cyberCard.js";
import { posGroup, zonePitchSvg } from "../components/svgPitch.js";
import { initPlayerAvatars, playerAvatarHtml, teardownPlayerAvatars } from "../components/playerAvatar.js";

const RADAR_DEFS = [
  { key: "appearances", label: "Apps" },
  { key: "totalGoals", label: "Goals" },
  { key: "goalAssists", label: "Assists" },
  { key: "totalShots", label: "Shots" },
  { key: "shotsOnTarget", label: "On Target" },
  { key: "yellowCards", label: "Yellow Cards" },
];
const fmtVal = (v) => (v === null || v === undefined ? "—" : String(v));

export function mountPlayerProfile(root, leagueSlug, teamId, playerId) {
  let player = null;
  let rosterPlayers = [];
  let team = null;
  let coach = null;
  let standingEntry = null;
  let nextMatch = null;
  let compareId = null;
  let careerTotals = null;
  let careerRows = [];
  let gameLogRows = [];
  let latestSeasonYear = null;
  const coreStatsByPlayer = {}; // playerId -> core season stat map (radar source)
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
    const facts = [
      ["Jersey", p.jersey !== "" && p.jersey != null ? `#${p.jersey}` : "—"],
      ["Position", p.position || p.posAbbr || "—"],
      ["Age", p.age != null ? String(p.age) : "—"],
      ["Height", p.height || "—"],
      ["Weight", p.weight || "—"],
      ["Nationality", p.nationality || "—"],
      ["Date of Birth", p.dob ? formatDateLabel(localYYYYMMDDOfISO(p.dob) || "") : "—"],
      ["Club", null], // rendered as link below
    ];
    const factsHtml = facts.map(([label, value]) => label === "Club"
      ? `<div class="bg-white/[0.03] border border-white/[0.07] rounded-xl px-3 py-2.5"><p class="text-[10px] font-display uppercase tracking-wider text-slate-500">${label}</p><a href="#club/${esc(leagueSlug)}/${esc(teamId)}" class="flex items-center gap-2 mt-1 group">${team?.logo ? `<img src="${esc(team.logo)}" alt="" loading="lazy" decoding="async" class="w-6 h-6 object-contain" onerror="this.remove()">` : ""}<span class="text-sm font-semibold text-white group-hover:text-[#00F0FF] transition truncate">${esc(team?.name || "Club")}</span></a></div>`
      : `<div class="bg-white/[0.03] border border-white/[0.07] rounded-xl px-3 py-2.5"><p class="text-[10px] font-display uppercase tracking-wider text-slate-500">${label}</p><p class="font-display font-bold text-white text-sm mt-1 truncate">${esc(value)}</p></div>`
    ).join("");
    return `<section class="glass rounded-2xl p-4 sm:p-5 pp-enter h-full" aria-label="Player identity">
      <div class="flex items-start gap-4">
        ${playerAvatarHtml(p, { sizeClass: "w-16 h-16 sm:w-20 sm:h-20", textClass: "text-xl", style: "border:1px solid rgba(0,240,255,0.5)", teamName: team?.name || "" })}
        <div class="min-w-0 flex-1">
          <h2 class="font-display font-bold text-white text-2xl leading-tight">${esc(p.name)}</h2>
          <p class="text-sm text-slate-400 mt-1 flex flex-wrap items-center gap-1.5">
            ${p.flag ? `<img src="${esc(p.flag)}" alt="" loading="lazy" decoding="async" class="w-5 h-5 object-contain" onerror="this.remove()">` : ""}
            <span>${esc(team?.name || "Club")}</span><span class="text-slate-600">·</span><span>${esc(league.name)}</span>
          </p>
          <button type="button" data-open-cyber-card class="mt-3 flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold text-[#04121A] bg-gradient-to-r from-[#00F0FF] via-[#8B5CF6] to-[#EC4899] hover:brightness-110 transition shadow-[0_0_18px_rgba(139,92,246,0.35)]">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="9" cy="10" r="2"/><path d="M5 17c1-2 2.4-3 4-3s3 1 4 3M16 8h3m-3 4h3"/></svg>
            Share / Export Cyber Card
          </button>
        </div>
        ${p.jersey !== "" && p.jersey != null ? `<span class="font-display font-bold text-4xl text-white/[0.14] shrink-0" aria-hidden="true">#${esc(p.jersey)}</span>` : ""}
      </div>
      <div class="grid grid-cols-2 sm:grid-cols-4 gap-2 mt-4">${factsHtml}</div>
      ${coach ? `<p class="text-xs text-slate-500 mt-3">Head Coach: <span class="text-slate-300">${esc(coach.name)}</span></p>` : ""}
    </section>`;
  }

  function clubContextHtml() {
    const rankLine = standingEntry
      ? `<span class="font-display font-bold text-white">#${esc(standingEntry.rank)}</span> in ${esc(league.name)} · <span class="font-display font-bold text-white">${esc(standingEntry.stats.Pts ?? "—")}</span> pts`
      : `<span class="text-slate-500">League rank not available right now</span>`;
    const nextHtml = nextMatch ? (() => {
      const isHome = String(nextMatch.home.id) === String(teamId);
      const opp = isHome ? nextMatch.away : nextMatch.home;
      return `<a href="#match/${esc(leagueSlug)}/${esc(nextMatch.id)}" class="pp-match-row flex items-center gap-3 rounded-xl border border-white/[0.08] px-3 py-2.5 mt-2 hover:border-[#00F0FF]/35">
        ${opp.logo ? `<img src="${esc(opp.logo)}" alt="" loading="lazy" decoding="async" class="w-9 h-9 object-contain shrink-0" onerror="this.remove()">` : ""}
        <span class="min-w-0"><span class="block text-sm font-medium text-white truncate">${esc(isHome ? "vs" : "at")} ${esc(opp.name)}</span><span class="block text-[11px] text-slate-500">${esc(formatDateLabel(localYYYYMMDDOfISO(nextMatch.dateISO) || ""))} · ${esc(formatLocalTime(nextMatch.dateISO))} local${nextMatch.venue ? ` · ${esc(nextMatch.venue)}` : ""}</span></span>
        <span class="ml-auto text-[#00F0FF] text-sm shrink-0">→</span></a>`;
    })() : `<p class="text-sm text-slate-500 mt-2">Next match not available right now.</p>`;
    return `<section class="glass rounded-2xl p-4 sm:p-5 pp-enter" aria-label="Club context">
      <h3 class="font-display font-bold text-white tracking-wide">Club Context</h3>
      <p class="text-sm text-slate-300 mt-2 flex items-center gap-2">${team?.logo ? `<img src="${esc(team.logo)}" alt="" loading="lazy" decoding="async" class="w-6 h-6 object-contain" onerror="this.remove()">` : ""}<span>${rankLine}</span></p>
      <p class="text-[10px] font-display uppercase tracking-[0.14em] text-slate-500 mt-4">Next match</p>
      ${nextHtml}
    </section>`;
  }

  function statVal(p, key) {
    const core = coreStatsByPlayer[String(p?.id)];
    if (core && core[key] !== null && core[key] !== undefined) return core[key];
    return p?.stats?.[key]?.value ?? null;
  }
  function radarAxes(a, b) {
    const axes = [];
    for (const def of RADAR_DEFS) {
      const av = statVal(a, def.key), bv = statVal(b, def.key);
      if (av === null || av === undefined || bv === null || bv === undefined) continue;
      axes.push({ ...def, av, bv });
    }
    return axes;
  }

  function radarHtml() {
    const other = rosterPlayers.find((p) => String(p.id) === String(compareId)) || null;
    const axes = other ? radarAxes(player, other) : [];
    const options = rosterPlayers.filter((p) => String(p.id) !== String(playerId))
      .map((p) => `<option value="${esc(p.id)}" ${String(p.id) === String(compareId) ? "selected" : ""}>${esc(p.name)}${p.jersey !== "" && p.jersey != null ? ` (#${esc(p.jersey)})` : ""}</option>`).join("");
    let body;
    if (!other) {
      body = `<p class="text-sm text-slate-400 mt-3">Pick a teammate to compare.</p>`;
    } else if (axes.length < 3) {
      body = `<p class="text-sm text-slate-400 mt-3 leading-relaxed">Detailed season statistics aren't available for ${esc(other.name)} and ${esc(player.name)} yet, so a radar comparison isn't available. Identity details above are unaffected.</p>`;
    } else {
      body = `<div class="relative h-72 mt-2"><canvas id="pp-radar-canvas" aria-label="Radar comparison chart"></canvas></div>
        <p class="text-[11px] text-slate-500 mt-1">Axes normalized to the pair's maximum per stat; raw values below.</p>
        <div class="grid sm:grid-cols-2 gap-x-6 gap-y-1 mt-3 text-xs">
          ${axes.map((a) => `<div class="flex items-center gap-2 py-1 border-b border-white/[0.05]"><span class="text-slate-400 w-24 shrink-0">${esc(a.label)}</span><span class="font-display font-bold text-[#00F0FF]">${esc(fmtVal(a.av))}</span><span class="text-slate-600">vs</span><span class="font-display font-bold text-[#EC4899]">${esc(fmtVal(a.bv))}</span></div>`).join("")}
        </div>`;
    }
    return `<section class="glass rounded-2xl p-4 sm:p-5 pp-enter" aria-label="Radar comparison">
      <div class="flex flex-wrap items-center gap-2">
        <h3 class="font-display font-bold text-white tracking-wide">Radar Comparison</h3>
        <label class="ml-auto flex items-center gap-2 text-xs text-slate-400">Compare with
          <select id="pp-radar-select" aria-label="Player to compare" class="rounded-xl border border-white/12 bg-[#0E1320] px-2.5 py-2 text-sm text-white outline-none focus:border-[#00F0FF]/50 max-w-[230px]">${options}</select>
        </label>
      </div>
      <div id="pp-radar-body">${body}</div>
    </section>`;
  }

  function careerKpiHtml() {
    if (!careerTotals) return "";
    const items = [
      ["Appearances", careerTotals.apps],
      ["Goals", careerTotals.goals],
      ["Assists", careerTotals.assists],
      ["Yellow Cards", careerTotals.yellow],
      ["Red Cards", careerTotals.red],
    ].filter(([, v]) => v !== null && v !== undefined);
    if (!items.length) return "";
    return `<section class="glass rounded-2xl p-4 sm:p-5 pp-enter" aria-label="Career totals">
      <h3 class="font-display font-bold text-white tracking-wide mb-3">Career Totals</h3>
      <div class="grid grid-cols-2 sm:grid-cols-5 gap-2">
        ${items.map(([label, v]) => `<div class="bg-white/[0.03] border border-white/[0.07] rounded-xl px-3 py-3 text-center"><p class="font-display font-bold text-2xl text-white">${esc(v)}</p><p class="text-[10px] font-display uppercase tracking-wider text-slate-500 mt-1">${esc(label)}</p></div>`).join("")}
      </div>
    </section>`;
  }

  function matrixHtml() {
    if (!careerRows.length) return "";
    const rows = careerRows.map((r) => `<tr class="border-b border-white/[0.05] last:border-b-0 hover:bg-white/[0.03]">
      <td class="py-2.5 px-3 font-display font-semibold text-white whitespace-nowrap">${esc(r.season)}</td>
      <td class="py-2.5 px-3 text-slate-200">${esc(r.club)}</td>
      <td class="py-2.5 px-3 text-slate-400">${esc(r.competition)}</td>
      ${[r.apps, r.goals, r.assists, r.yellow, r.red].map((v) => `<td class="py-2.5 px-3 text-right font-display ${v === null ? "text-slate-600" : "text-slate-100"}">${v ?? "—"}</td>`).join("")}
    </tr>`).join("");
    return `<section class="glass rounded-2xl p-4 sm:p-5 pp-enter" aria-label="Season by season">
      <h3 class="font-display font-bold text-white tracking-wide mb-2">Season by Season</h3>
      <div class="overflow-x-auto pp-scroll"><table class="w-full min-w-[560px] text-sm">
        <thead><tr class="border-b border-white/[0.08] text-[11px] uppercase tracking-wider text-slate-500 font-display">
          <th class="text-left py-2 px-3 font-medium">Season</th><th class="text-left py-2 px-3 font-medium">Club</th><th class="text-left py-2 px-3 font-medium">Competition</th>
          ${["Apps", "Goals", "Assists", "YC", "RC"].map((h) => `<th class="text-right py-2 px-3 font-medium">${h}</th>`).join("")}
        </tr></thead><tbody>${rows}</tbody>
      </table></div>
    </section>`;
  }

  function gameLogHtml() {
    const card = (inner) => `<section class="glass rounded-2xl p-4 sm:p-5 pp-enter h-full" aria-label="Recent match log"><h3 class="font-display font-bold text-white tracking-wide mb-3">Recent Match Log</h3>${inner}</section>`;
    if (!gameLogRows.length) return card(`<p class="text-sm text-slate-400">No recent match log is available for this player yet.</p>`);
    const chip = (label, v, cls) => (v !== null && v !== undefined && v !== 0)
      ? `<span class="text-[10px] font-display font-bold rounded px-1.5 py-0.5 border ${cls}">${esc(label)} ${esc(v)}</span>` : "";
    const rows = gameLogRows.slice(0, 10).map((g) => {
      const mins = g.stats.minutes ?? g.stats.minutesPlayed ?? null;
      return `<li class="flex items-center gap-2.5 py-2 border-b border-white/[0.05] last:border-b-0">
        <span class="text-[11px] font-display text-slate-500 w-[74px] shrink-0">${esc(formatDateLabel(localYYYYMMDDOfISO(g.dateISO) || ""))}</span>
        <span class="min-w-0 flex-1"><span class="block text-sm text-slate-100 truncate">${esc(g.atVs === "@" ? "at" : "vs")} ${esc(g.opponent.name)}</span><span class="block text-[11px] text-slate-500">${esc(g.score)}${g.leagueName ? ` · ${esc(g.leagueName)}` : ""}</span></span>
        <span class="text-[11px] font-display text-slate-400 shrink-0">${mins != null ? `${esc(mins)}'` : "—"}</span>
        ${chip("G", g.stats.totalGoals, "text-[#10B981] border-[#10B981]/40")}
        ${chip("A", g.stats.goalAssists, "text-[#00F0FF] border-[#00F0FF]/40")}
        ${chip("YC", g.stats.yellowCards, "text-amber-300 border-amber-300/40")}
        ${chip("RC", g.stats.redCards, "text-[#FF2E63] border-[#FF2E63]/40")}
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
    chart = new window.Chart(canvas, {
      type: "radar",
      data: {
        labels: axes.map((a) => a.label),
        datasets: [
          { label: player.name, data: axes.map((a) => norm(a.av, a.bv)), backgroundColor: "rgba(0,240,255,0.18)", borderColor: "#00F0FF", pointBackgroundColor: "#00F0FF", pointBorderColor: "#04121A", borderWidth: 2 },
          { label: other.name, data: axes.map((a) => norm(a.bv, a.av)), backgroundColor: "rgba(236,72,153,0.16)", borderColor: "#EC4899", pointBackgroundColor: "#EC4899", pointBorderColor: "#04121A", borderWidth: 2 },
        ],
      },
      options: {
        responsive: true, maintainAspectRatio: false,
        plugins: { legend: { labels: { color: "#CBD5E1", font: { family: "'Space Grotesk', sans-serif" } } } },
        scales: {
          r: {
            min: 0, max: 100,
            ticks: { display: false },
            grid: { color: "rgba(255,255,255,0.10)" },
            angleLines: { color: "rgba(255,255,255,0.10)" },
            pointLabels: { color: "#94A3B8", font: { family: "'Chakra Petch', sans-serif", size: 11 } },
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
        <p class="text-sm text-slate-400 text-center">Loading player profile…</p></div>`;
      return;
    }
    if (notFound || !player) {
      root.innerHTML = `<div class="space-y-3">
        <a href="#club/${esc(leagueSlug)}/${esc(teamId)}" class="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-300 hover:text-white border border-white/12 rounded-xl px-3 py-2 hover:border-[#00F0FF]/40 transition"><span aria-hidden="true">←</span> Club Hub</a>
        <div class="glass rounded-2xl px-5 py-10 text-center pp-enter">
          <p class="font-display font-bold text-white text-lg">Player not found</p>
          <p class="text-sm text-slate-400 mt-1.5 max-w-md mx-auto">This player isn't in the club's current squad list. Browse the roster to find the right profile.</p>
          <div class="mt-4 flex flex-wrap justify-center gap-2">
            <a href="#club/${esc(leagueSlug)}/${esc(teamId)}" class="rounded-xl px-4 py-2 text-sm font-semibold border border-[#00F0FF]/40 text-[#00F0FF] hover:bg-[#00F0FF]/10 transition">Open Club Hub</a>
            <a href="#players" class="rounded-xl px-4 py-2 text-sm font-semibold border border-white/15 text-slate-300 hover:text-white transition">Players Explorer</a>
          </div>
        </div></div>`;
      return;
    }
    root.innerHTML = `<div class="space-y-3.5">
      <a href="#club/${esc(leagueSlug)}/${esc(teamId)}" class="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-300 hover:text-white border border-white/12 rounded-xl px-3 py-2 hover:border-[#00F0FF]/40 transition"><span aria-hidden="true">←</span> ${esc(team?.name || "Club Hub")}</a>
      <div class="grid lg:grid-cols-5 gap-3.5 items-start">
        <div class="lg:col-span-3">${identityHtml()}</div>
        <section class="lg:col-span-2 glass rounded-2xl p-4 pp-enter" aria-label="Position zone">
          <h3 class="font-display font-bold text-white tracking-wide mb-2">Natural Position Zone</h3>
          ${zonePitchSvg(Math.min(3, Math.max(0, posGroup(player))))}
        </section>
      </div>
      ${careerKpiHtml()}
      <div class="grid lg:grid-cols-5 gap-3.5 items-start">
        <div class="lg:col-span-3">${matrixHtml()}</div>
        <div class="lg:col-span-2">${clubContextHtml()}</div>
      </div>
      <div class="grid lg:grid-cols-5 gap-3.5 items-start">
        <div class="lg:col-span-3" id="pp-radar-wrap">${radarHtml()}</div>
        <div class="lg:col-span-2">${gameLogHtml()}</div>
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
        const byComboCount = new Map();
        for (const s of ov.splits) {
          const y = parseInt(String(s.displayName || "").slice(0, 4), 10);
          if (!Number.isNaN(y) && s.leagueSlug) byComboCount.set(`${y}|${s.leagueSlug}`, (byComboCount.get(`${y}|${s.leagueSlug}`) || 0) + 1);
        }
        const combos = [...byComboCount.keys()]
          .map((k) => { const [y, slug] = k.split("|"); return { year: Number(y), slug, key: k }; })
          .sort((a, b) => b.year - a.year).slice(0, 10);
        latestSeasonYear = combos[0]?.year || null;
        const coreResults = await Promise.allSettled(combos.map((c) => getPlayerSeasonStats(c.slug, playerId, c.year, { bypassCache: bypass })));
        if (!mounted || mySeq !== seq) return;
        const appsByCombo = {};
        combos.forEach((c, i) => {
          const r = coreResults[i];
          if (r.status === "fulfilled" && r.value) {
            appsByCombo[c.key] = r.value.appearances ?? null;
            if (i === 0) coreStatsByPlayer[String(playerId)] = r.value;
          }
        });
        const sumSplit = (key) => ov.splits.reduce((acc, s) => (s.stats[key] == null ? acc : acc + s.stats[key]), null);
        const appsFromCore = Object.values(appsByCombo).filter((v) => v !== null);
        careerTotals = {
          apps: appsFromCore.length ? appsFromCore.reduce((a, b) => a + b, 0) : sumSplit("starts"),
          goals: sumSplit("totalGoals"),
          assists: sumSplit("goalAssists"),
          yellow: sumSplit("yellowCards"),
          red: sumSplit("redCards"),
        };
        careerRows = [...ov.splits]
          .sort((a, b) => String(b.displayName).localeCompare(String(a.displayName)))
          .map((s) => {
            const year = parseInt(String(s.displayName || "").slice(0, 4), 10);
            const comboKey = `${year}|${s.leagueSlug}`;
            const seasonMatch = String(s.displayName || "").match(/^(\d{4}-\d{2})/);
            return {
              season: seasonMatch ? seasonMatch[1] : (s.displayName || ""),
              club: ov.teamsById[String(s.teamId)] || (s.teamSlug ? s.teamSlug.replace(/-/g, " ") : ""),
              competition: ov.leaguesById[String(s.leagueId)] || String(s.displayName || "").replace(/^\d{4}-\d{2}\s*/, ""),
              apps: byComboCount.get(comboKey) === 1 ? (appsByCombo[comboKey] ?? null) : null,
              goals: s.stats.totalGoals ?? null,
              assists: s.stats.goalAssists ?? null,
              yellow: s.stats.yellowCards ?? null,
              red: s.stats.redCards ?? null,
            };
          });
        // Prime the radar comparison with the teammate's core season stats too.
        if (compareId && latestSeasonYear && !coreStatsByPlayer[String(compareId)]) {
          const cs = await getPlayerSeasonStats(leagueSlug, compareId, latestSeasonYear, { bypassCache: bypass }).catch(() => null);
          if (!mounted || mySeq !== seq) return;
          if (cs) coreStatsByPlayer[String(compareId)] = cs;
        }
      }
    }
    loading = false;
    render();
  }

  function onRootClick(e) {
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
      if (compareId && latestSeasonYear && !coreStatsByPlayer[String(compareId)]) {
        const cs = await getPlayerSeasonStats(leagueSlug, compareId, latestSeasonYear).catch(() => null);
        if (!mounted) return;
        if (cs) coreStatsByPlayer[String(compareId)] = cs;
        rebuild();
      }
    }
  }
  const abort = new AbortController();
  root.addEventListener("click", onRootClick, { signal: abort.signal });
  root.addEventListener("change", onRootChange, { signal: abort.signal });

  render();
  load(false);

  return function unmount() {
    mounted = false;
    seq += 1;
    destroyChart();
    // Root element is reused across routes — always detach view listeners.
    abort.abort();
    teardownPlayerAvatars();
  };
}
