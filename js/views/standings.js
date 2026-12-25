import {
  TOP5_LEAGUES, esc, formatLocalTime, getStandings, getUclKnockoutFixtures, leagueBySlug, localYYYYMMDDOfISO,
} from "../api.js";
import { getFavoriteClub, getSelectedLeague, setSelectedLeague } from "../store.js";

function zoneFor(entry, leagueSlug, total) {
  if (entry.note) return { color: entry.note.color || "#64748B", label: entry.note.description || "" };
  const r = entry.rank;
  if (leagueSlug === "uefa.champions") {
    if (r <= 8) return { color: "#81D6AC", label: "Round of 16" };
    if (r <= 24) return { color: "#B5E7CE", label: "Knockout playoffs" };
    return { color: "#FF7F84", label: "Eliminated" };
  }
  const CL = { color: "#81D6AC", label: "Champions League" };
  const UEL = { color: "#B5E7CE", label: "Europa League" };
  const UECL = { color: "#7DD3FC", label: "Conference League" };
  const REL = { color: "#FF7F84", label: "Relegation" };
  if (r <= 4) return CL;
  if (leagueSlug === "ger.1") {
    if (r === 5) return UEL;
    if (r === 6) return UECL;
    if (r === total - 1) return { color: "#FB923C", label: "Relegation playoff" };
    if (r >= total) return REL;
    return { color: "rgba(255,255,255,0.12)", label: "" };
  }
  if (r === 5) return UEL;
  if ((leagueSlug === "esp.1" || leagueSlug === "ita.1") && r === 6) return UECL;
  if (r > total - 3) return REL;
  return { color: "rgba(255,255,255,0.12)", label: "" };
}

const fmtGD = (v) => (v === null || v === undefined ? "—" : v > 0 ? `+${v}` : String(v));
const perMatch = (v, p) => (v === null || v === undefined || !p ? "—" : (v / p).toFixed(2));

function bracketSvg(bracket) {
  const cols = [
    { key: "r16", label: "Round of 16", slots: 8 },
    { key: "qf", label: "Quarter-finals", slots: 4 },
    { key: "sf", label: "Semi-finals", slots: 2 },
    { key: "final", label: "Final", slots: 1 },
  ];
  const W = 920, H = 392, top = 44, plotH = 330, colW = 198, colX = [14, 246, 478, 710];
  const tiesByCol = cols.map((c) => bracket?.ties?.[c.key] || []);
  const centers = cols.map((c, ci) => Array.from({ length: c.slots }, (_, i) => top + ((i + 0.5) * plotH) / c.slots));
  let svg = "";
  cols.forEach((c, ci) => {
    svg += `<text x="${colX[ci] + colW / 2}" y="24" text-anchor="middle" font-size="13" font-weight="700" fill="#E6EAF2" style="font-family:'Chakra Petch',sans-serif">${esc(c.label.toUpperCase())}</text>`;
    centers[ci].forEach((cy, si) => {
      const tie = tiesByCol[ci][si];
      const x = colX[ci], y = cy - 21;
      if (tie) {
        const isFinal = c.key === "final";
        const hWin = tie.winnerTeam && String(tie.winnerTeam.id) === String(tie.home.id);
        const aWin = tie.winnerTeam && String(tie.winnerTeam.id) === String(tie.away.id);
        const hName = esc(tie.home.shortName || tie.home.abbr || tie.home.name);
        const aName = esc(tie.away.shortName || tie.away.abbr || tie.away.name);
        const hFill = hWin ? "#FFC53D" : "#FFFFFF";
        const aFill = aWin ? "#FFC53D" : "#CBD5E1";
        let hScore, aScore;
        if (tie.aggregate) { hScore = tie.aggregate[tie.home.id] ?? "–"; aScore = tie.aggregate[tie.away.id] ?? "–"; }
        else { hScore = ""; aScore = tie.status === "upcoming" ? formatLocalTime(tie.dateISO) : ""; }
        svg += `<rect x="${x}" y="${y}" width="${colW}" height="42" rx="8" fill="${isFinal ? "rgba(255,197,61,0.09)" : "rgba(0,240,255,0.07)"}" stroke="${isFinal ? "rgba(255,197,61,0.65)" : "rgba(0,240,255,0.45)"}" stroke-width="${isFinal ? 1.6 : 1}"/>
          <text x="${x + 10}" y="${y + 17}" font-size="11.5" font-weight="${hWin ? "700" : "400"}" fill="${hFill}">${hName}</text>
          <text x="${x + 10}" y="${y + 34}" font-size="11.5" font-weight="${aWin ? "700" : "400"}" fill="${aFill}">${aName}</text>
          <text x="${x + colW - 10}" y="${y + 17}" text-anchor="end" font-size="12" font-weight="700" fill="${hWin ? "#FFC53D" : "#E2E8F0"}" style="font-family:'Chakra Petch',sans-serif">${esc(hScore)}</text>
          <text x="${x + colW - 10}" y="${y + 34}" text-anchor="end" font-size="12" font-weight="700" fill="${aWin ? "#FFC53D" : "#E2E8F0"}" style="font-family:'Chakra Petch',sans-serif">${esc(aScore)}</text>`;
      } else {
        svg += `<rect x="${x}" y="${y}" width="${colW}" height="42" rx="8" fill="rgba(255,255,255,0.03)" stroke="rgba(255,255,255,0.18)" stroke-dasharray="5 4"/>
          <text x="${x + colW / 2}" y="${cy + 4}" text-anchor="middle" font-size="12" fill="#64748B" style="font-family:'Chakra Petch',sans-serif">TBD</text>`;
      }
    });
  });
  for (let ci = 0; ci < cols.length - 1; ci++) {
    const x1 = colX[ci] + colW, x2 = colX[ci + 1], midX = x1 + (x2 - x1) / 2;
    centers[ci].forEach((cy, si) => {
      const nextCy = centers[ci + 1][Math.floor(si / 2)];
      if (nextCy === undefined) return;
      svg += `<path d="M${x1} ${cy} H${midX} V${nextCy} H${x2}" fill="none" stroke="rgba(255,255,255,0.22)" stroke-width="1.3"/>`;
    });
  }
  return `<svg class="w-full h-auto" viewBox="0 0 ${W} ${H}" role="img" aria-label="UEFA Champions League knockout bracket">${svg}</svg>`;
}

export function mountStandings(root) {
  const initial = getSelectedLeague();
  let leagueSlug = TOP5_LEAGUES.some((l) => l.slug === initial) ? initial : "eng.1";
  let seasonYear = null; // null = current
  let data = null;
  let bracket = null;
  let loading = true;
  let error = false;
  let mounted = true;
  let seq = 0;

  const allEntries = () => (data?.groups || []).flatMap((g) => g.entries);

  function render() {
    if (!mounted) return;
    const y = window.scrollY;
    if (loading && !data) {
      root.innerHTML = `<div class="space-y-3" aria-label="Loading standings">
        <div class="glass rounded-2xl p-5"><div class="pp-skeleton h-5 w-56 rounded"></div><div class="pp-skeleton h-72 rounded-xl mt-4"></div></div>
        <p class="text-sm text-slate-400 text-center">Fetching live standings from ESPN…</p></div>`;
      return;
    }
    if (error || !data) {
      root.innerHTML = `<div class="glass rounded-2xl px-5 py-10 text-center pp-enter">
        <p class="font-display font-bold text-white text-lg">Standings unavailable</p>
        <p class="text-sm text-slate-400 mt-1.5 max-w-md mx-auto">This league table couldn’t be loaded from ESPN. Check your connection, then try again.</p>
        <button type="button" data-standings-retry class="mt-4 rounded-xl px-4 py-2 text-sm font-semibold text-[#04121a] bg-gradient-to-r from-[#00F0FF] to-[#10B981] hover:brightness-110 transition">Retry</button>
      </div>`;
      return;
    }
    const league = leagueBySlug(leagueSlug);
    const fav = getFavoriteClub();
    // Season state binding: "current" is derived from the newest season in the
    // archive list — never from the loaded table's season — so selecting an
    // older season can neither remove its own <option> nor relabel "Current".
    const seasonOpts = data.seasonOptions?.length ? data.seasonOptions : [{ year: data.seasonYear, label: data.seasonDisplay || String(data.seasonYear || "") }];
    const currentYear = Math.max(...seasonOpts.map((s) => s.year));
    const currentLabel = seasonOpts.find((s) => s.year === currentYear)?.label || data.seasonDisplay || "";
    const effectiveYear = seasonYear ?? data.seasonYear ?? currentYear;
    const effectiveLabel = seasonOpts.find((s) => s.year === effectiveYear)?.label || data.seasonDisplay || String(effectiveYear);
    const optionHtml = [`<option value="" ${seasonYear === null ? "selected" : ""}>Current${currentLabel ? ` · ${esc(currentLabel)}` : ""}</option>`]
      .concat(seasonOpts.filter((s) => s.year !== currentYear)
        .map((s) => `<option value="${esc(s.year)}" ${seasonYear === s.year ? "selected" : ""}>${esc(s.label)}</option>`)).join("");

    const toolbar = `<div class="glass rounded-2xl p-3 sm:p-4 pp-enter">
      <div class="flex flex-wrap items-center gap-2" role="tablist" aria-label="Choose league">
        ${TOP5_LEAGUES.map((l) => `<button type="button" role="tab" data-league-tab="${esc(l.slug)}" aria-pressed="${leagueSlug === l.slug}" class="flex items-center gap-2 rounded-full px-3.5 py-1.5 text-sm font-medium border transition ${leagueSlug === l.slug ? "bg-[#00F0FF] border-[#00F0FF] text-[#04121a] font-semibold" : "border-white/10 text-slate-300 hover:border-white/30 hover:text-white"}"><span class="w-2 h-2 rounded-full shrink-0" style="background:${l.accent}"></span>${esc(l.short)}</button>`).join("")}
        <span class="ml-auto flex items-center gap-2">
          <label class="flex items-center gap-2 text-xs text-slate-400">Season
            <select id="pp-season-select" aria-label="Season archive" class="rounded-xl border border-white/12 bg-[#0E1320] px-2.5 py-2 text-sm text-white outline-none focus:border-[#00F0FF]/50">${optionHtml}</select>
          </label>
          <button type="button" data-standings-refresh class="flex items-center gap-2 rounded-xl px-3 py-2 text-sm font-semibold border border-white/12 text-slate-200 hover:border-[#00F0FF]/50 hover:text-white transition ${loading ? "opacity-60 pointer-events-none" : ""}">
            <svg class="${loading ? "pp-spinning" : ""}" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M20 12a8 8 0 11-2.3-5.6M20 3v5h-5"/></svg>
            Refresh
          </button>
        </span>
      </div>
      <p class="text-xs text-slate-500 mt-2.5">${esc(league.name)} · ${esc(effectiveLabel)} · colored bar = qualification / relegation zone (per ESPN notes)</p>
    </div>`;

    const tablesHtml = data.groups.map((g) => {
      const total = g.entries.length;
      const zones = new Map();
      const rows = g.entries.map((e) => {
        const zone = zoneFor(e, leagueSlug, total);
        if (zone.label) zones.set(`${zone.label}|${zone.color}`, zone);
        const isFav = fav && String(fav.id) === String(e.team.id);
        const num = (v) => `<td class="py-2.5 px-2 text-right font-display ${v === null ? "text-slate-600" : "text-slate-200"}">${v ?? "—"}</td>`;
        return `<tr class="border-b border-white/[0.05] last:border-b-0 ${isFav ? "bg-[rgba(0,240,255,0.10)]" : "hover:bg-white/[0.03]"}">
          <td class="py-2.5 pl-3 pr-2 w-14" title="${esc(zone.label)}"><span class="inline-block w-1.5 h-4 rounded-full align-middle mr-2" style="background:${zone.color}"></span><span class="font-display font-bold ${isFav ? "text-[#00F0FF]" : "text-white"}">${esc(e.rank)}</span></td>
          <td class="py-2.5 px-2">
            ${e.team.id ? `<a href="#club/${esc(leagueSlug)}/${esc(e.team.id)}" class="flex items-center gap-2.5 min-w-0 group">${e.team.logo ? `<img src="${esc(e.team.logo)}" alt="" class="w-7 h-7 object-contain shrink-0" loading="lazy" decoding="async" onerror="this.remove()">` : ""}<span class="truncate ${isFav ? "text-[#00F0FF] font-bold" : "text-slate-100 group-hover:text-[#00F0FF]"} transition">${esc(e.team.name)}</span>${isFav ? '<span class="text-[9px] font-display font-bold text-[#04121A] bg-[#00F0FF] rounded px-1 py-px shrink-0">MY CLUB</span>' : ""}</a>` : `<span class="text-slate-200">${esc(e.team.name)}</span>`}
          </td>
          ${num(e.stats.P)}${num(e.stats.W)}${num(e.stats.D)}${num(e.stats.L)}${num(e.stats.GF)}${num(e.stats.GA)}
          <td class="py-2.5 px-2 text-right font-display ${e.stats.GD === null ? "text-slate-600" : e.stats.GD > 0 ? "text-[#10B981]" : e.stats.GD < 0 ? "text-[#FF2E63]" : "text-slate-200"}">${esc(fmtGD(e.stats.GD))}</td>
          <td class="py-2.5 px-2 text-right font-display font-bold text-white">${e.stats.Pts ?? "—"}</td>
        </tr>`;
      }).join("");
      const legend = zones.size ? `<div class="flex flex-wrap gap-x-4 gap-y-1.5 px-4 py-3 border-t border-white/[0.06]">${[...zones.values()].map((z) => `<span class="flex items-center gap-1.5 text-[11px] text-slate-400"><span class="w-2 h-2 rounded-full" style="background:${z.color}"></span>${esc(z.label)}</span>`).join("")}</div>` : "";
      return `<section class="glass rounded-2xl overflow-hidden pp-enter" aria-label="${esc(g.name || league.name)} standings">
        ${data.groups.length > 1 ? `<h2 class="font-display font-bold text-white px-4 pt-4">${esc(g.name)}</h2>` : ""}
        <div class="overflow-x-auto pp-scroll"><table class="w-full min-w-[620px] text-sm">
          <thead><tr class="border-b border-white/[0.08] text-[11px] uppercase tracking-wider text-slate-500 font-display">
            <th class="text-left py-2.5 pl-3 pr-2 w-14 font-medium">#</th><th class="text-left py-2.5 px-2 font-medium">Club</th>
            ${["P", "W", "D", "L", "GF", "GA", "GD", "Pts"].map((h) => `<th class="text-right py-2.5 px-2 font-medium">${h}</th>`).join("")}
          </tr></thead>
          <tbody>${rows}</tbody>
        </table></div>${legend}</section>`;
    }).join("");

    // Analytics computed from the real table
    const entries = allEntries();
    const byName = (a, b) => a.team.name.localeCompare(b.team.name);
    const topAttack = [...entries].filter((e) => e.stats.GF !== null).sort((a, b) => b.stats.GF - a.stats.GF || (b.stats.GD ?? -99) - (a.stats.GD ?? -99) || byName(a, b)).slice(0, 5);
    const bestDef = [...entries].filter((e) => e.stats.GA !== null).sort((a, b) => a.stats.GA - b.stats.GA || (b.stats.GD ?? -99) - (a.stats.GD ?? -99) || byName(a, b)).slice(0, 5);
    const anaRow = (e, i, main, sub) => `<li class="flex items-center gap-2.5 py-2 border-b border-white/[0.05] last:border-b-0">
      <span class="font-display font-bold text-slate-500 w-5 shrink-0">${i + 1}</span>
      ${e.team.logo ? `<img src="${esc(e.team.logo)}" alt="" class="w-6 h-6 object-contain shrink-0" loading="lazy" decoding="async" onerror="this.remove()">` : ""}
      ${e.team.id ? `<a href="#club/${esc(leagueSlug)}/${esc(e.team.id)}" class="text-sm text-slate-100 hover:text-[#00F0FF] transition truncate">${esc(e.team.shortName || e.team.name)}</a>` : `<span class="text-sm text-slate-100 truncate">${esc(e.team.shortName || e.team.name)}</span>`}
      <span class="ml-auto text-right shrink-0"><span class="font-display font-bold text-white">${esc(main)}</span> <span class="text-[11px] text-slate-500">${esc(sub)}</span></span></li>`;
    const attacksHtml = topAttack.length ? topAttack.map((e, i) => anaRow(e, i, e.stats.GF, `(${perMatch(e.stats.GF, e.stats.P)}/match)`)).join("") : `<li class="text-sm text-slate-500 py-2">Not available.</li>`;
    const defensesHtml = bestDef.length ? bestDef.map((e, i) => anaRow(e, i, e.stats.GA, `(${perMatch(e.stats.GA, e.stats.P)}/match)`)).join("") : `<li class="text-sm text-slate-500 py-2">Not available.</li>`;
    let titleHtml = "";
    if (data.groups.length === 1 && entries.length) {
      const sorted = [...entries].sort((a, b) => (b.stats.Pts ?? -1) - (a.stats.Pts ?? -1) || (b.stats.GD ?? -99) - (a.stats.GD ?? -99));
      const leaderPts = sorted[0].stats.Pts ?? 0;
      const rows = sorted.slice(0, 5).map((e, i) => {
        const gap = (leaderPts ?? 0) - (e.stats.Pts ?? 0);
        return `<li class="flex items-center gap-2.5 py-2 border-b border-white/[0.05] last:border-b-0">
          <span class="font-display font-bold ${i === 0 ? "text-[#FFC53D]" : "text-slate-500"} w-5 shrink-0">${i + 1}</span>
          ${e.team.logo ? `<img src="${esc(e.team.logo)}" alt="" class="w-6 h-6 object-contain shrink-0" loading="lazy" decoding="async" onerror="this.remove()">` : ""}
          <span class="text-sm text-slate-100 truncate">${esc(e.team.shortName || e.team.name)}</span>
          <span class="ml-auto font-display font-bold text-white shrink-0">${esc(e.stats.Pts ?? "—")} <span class="text-[10px] text-slate-500 font-normal">pts</span></span>
          <span class="text-[11px] font-display shrink-0 w-20 text-right ${gap === 0 ? "text-[#10B981]" : "text-slate-400"}">${gap === 0 ? "Leader" : `${gap} behind`}</span>
          <span class="text-[11px] font-display shrink-0 w-10 text-right ${e.stats.GD > 0 ? "text-[#10B981]" : e.stats.GD < 0 ? "text-[#FF2E63]" : "text-slate-400"}">GD ${esc(fmtGD(e.stats.GD))}</span></li>`;
      }).join("");
      titleHtml = `<section class="glass rounded-2xl p-4 sm:p-5 pp-enter"><h3 class="font-display font-bold text-white tracking-wide mb-1">Title &amp; GD Race</h3><ol class="list-none">${rows}</ol></section>`;
    }

    const tieCount = bracket ? Object.values(bracket.ties || {}).reduce((a, t) => a + t.length, 0) : 0;
    const championHtml = bracket?.champion ? `<div class="flex justify-end mt-2">
      <span class="pp-champion-badge flex items-center gap-2.5 rounded-full pl-2 pr-4 py-1.5">
        ${bracket.champion.logo ? `<img src="${esc(bracket.champion.logo)}" alt="" loading="lazy" decoding="async" class="w-7 h-7 object-contain" onerror="this.remove()">` : ""}
        <span class="text-left leading-tight"><span class="block text-[9px] font-display font-bold tracking-[0.18em] text-[#7A5A00]">★ CHAMPION</span><span class="block font-display font-bold text-[#1A1200] text-sm">${esc(bracket.champion.name)}</span></span>
      </span></div>` : "";
    const bracketHtml = leagueSlug === "uefa.champions" ? `<section class="glass rounded-2xl p-4 sm:p-5 pp-enter" aria-label="UCL knockout bracket">
      <div class="flex flex-wrap items-baseline gap-x-3 gap-y-1 mb-3">
        <h3 class="font-display font-bold text-white tracking-wide">Knockout Bracket</h3>
        <span class="text-xs text-slate-400">${esc(effectiveLabel)}</span>
      </div>
      ${bracket === null ? `<div class="pp-skeleton h-56 rounded-xl"></div><p class="text-sm text-slate-400 mt-3">Checking ESPN knockout fixtures…</p>` : `${bracketSvg(bracket)}${championHtml}
      <p class="text-sm text-slate-400 mt-3 leading-relaxed">${bracket.isKnockout ? `${tieCount} knockout tie(s) from ESPN plotted above — two-legged ties show aggregate scores, winners highlighted in gold.` : "Knockout stage matchups pending — ESPN hasn't published knockout fixtures for this season yet. This bracket populates automatically once the knockout rounds are drawn."}</p>`}
    </section>` : "";

    root.innerHTML = `<div class="space-y-3.5">${toolbar}${tablesHtml}
      <div class="grid ${titleHtml ? "lg:grid-cols-3" : "lg:grid-cols-2"} gap-3.5 items-start">
        <section class="glass rounded-2xl p-4 sm:p-5 pp-enter"><h3 class="font-display font-bold text-white tracking-wide mb-1">Top 5 Attacks</h3><ol class="list-none">${attacksHtml}</ol></section>
        <section class="glass rounded-2xl p-4 sm:p-5 pp-enter"><h3 class="font-display font-bold text-white tracking-wide mb-1">Best 5 Defenses</h3><ol class="list-none">${defensesHtml}</ol></section>
        ${titleHtml}
      </div>
      ${bracketHtml}
    </div>`;
    const sel = root.querySelector("#pp-season-select");
    if (sel) sel.value = seasonYear === null ? "" : String(seasonYear);
    if (Math.abs(window.scrollY - y) > 4) window.scrollTo(0, y);
  }

  async function load(bypass = false) {
    const mySeq = ++seq;
    loading = true;
    render();
    try {
      data = await getStandings(leagueSlug, seasonYear, { bypassCache: bypass });
      error = false;
    } catch {
      if (!mounted || mySeq !== seq) return;
      error = true;
      data = null;
    }
    if (!mounted || mySeq !== seq) return;
    loading = false;
    render();
    if (leagueSlug === "uefa.champions" && data) {
      const effectiveYear = seasonYear ?? data.seasonYear;
      try {
        const ko = await getUclKnockoutFixtures(effectiveYear, { bypassCache: bypass });
        if (!mounted || mySeq !== seq) return;
        bracket = ko;
      } catch {
        if (!mounted || mySeq !== seq) return;
        bracket = { ties: { r16: [], qf: [], sf: [], final: [] }, champion: null, isKnockout: false };
      }
      render();
    } else {
      bracket = null;
    }
  }

  function onRefresh() { load(true); }
  function onFavorite() { if (mounted && data) render(); }
  window.addEventListener("pp:refresh", onRefresh);
  window.addEventListener("pp:favorite-changed", onFavorite);

  root.addEventListener("click", (e) => {
    const tab = e.target.closest("[data-league-tab]");
    if (tab) {
      const slug = tab.dataset.leagueTab;
      if (slug === leagueSlug) return;
      leagueSlug = slug;
      seasonYear = null;
      data = null; bracket = null; error = false;
      setSelectedLeague(slug);
      load(false);
      return;
    }
    if (e.target.closest("[data-standings-refresh]")) { load(true); return; }
    if (e.target.closest("[data-standings-retry]")) { load(true); }
  });
  root.addEventListener("change", (e) => {
    if (e.target.id === "pp-season-select") {
      seasonYear = e.target.value ? Number(e.target.value) : null;
      data = null; bracket = null;
      load(false);
    }
  });

  render();
  load(false);

  return function unmount() {
    mounted = false;
    seq += 1;
    window.removeEventListener("pp:refresh", onRefresh);
    window.removeEventListener("pp:favorite-changed", onFavorite);
  };
}
