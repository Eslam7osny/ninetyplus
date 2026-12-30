import {
  TOP5_LEAGUES, esc, formatLocalTime, getLeagueLeaders, getLeagueNews, getStandings, getUclKnockoutFixtures, leagueBySlug, safeHttpsUrl,
} from "../api.js";
import { getFavoriteClub, getSelectedLeague, setSelectedLeague } from "../store.js";
import { leagueNameFor, leagueShortFor, t } from "../i18n.js";
import { initPlayerAvatars, playerAvatarHtml, teardownPlayerAvatars } from "../components/playerAvatar.js";

// Vivid, distinct zone palette (overrides ESPN's faded/identical hexes):
// CL/Top-4 green #22C55E, Europa blue #3B82F6, Conference/Playoffs amber
// #F59E0B, Relegation red #EF4444, Relegation Playoff purple #A855F7.
const ZONE_COLORS = {
  cl: "#22C55E", uel: "#3B82F6", uecl: "#F59E0B", playoff: "#F59E0B",
  rel: "#EF4444", relplayoff: "#A855F7", elim: "#EF4444", none: "rgba(255,255,255,0.12)",
};
const ZONE_LABELS = {
  cl: "zone.championsLeague", uel: "zone.europaLeague", uecl: "zone.conference",
  playoff: "zone.playoffs", rel: "zone.relegation", relplayoff: "zone.relegationPlayoff",
  elim: "zone.eliminated", none: "",
};
function zoneKindFor(rank, leagueSlug, total) {
  if (leagueSlug === "uefa.champions") {
    if (rank <= 8) return "cl";
    if (rank <= 24) return "playoff";
    return "elim";
  }
  if (rank <= 4) return "cl";
  if (leagueSlug === "ger.1") {
    if (rank === 5) return "uel";
    if (rank === 6) return "uecl";
    if (rank === total - 1) return "relplayoff";
    if (rank >= total) return "rel";
    return "none";
  }
  if (rank === 5) return "uel";
  if ((leagueSlug === "esp.1" || leagueSlug === "ita.1") && rank === 6) return "uecl";
  if (rank > total - 3) return "rel";
  return "none";
}
function zoneFor(entry, leagueSlug, total) {
  const kind = zoneKindFor(entry.rank, leagueSlug, total);
  // Color always comes from the vivid palette; an ESPN note only supplies
  // the legend label (its faded hex is deliberately ignored).
  return { color: ZONE_COLORS[kind], label: entry.note?.description || ZONE_LABELS[kind] || "" };
}

const fmtGD = (v) => (v === null || v === undefined ? "—" : v > 0 ? `+${v}` : String(v));
const perMatch = (v, p) => (v === null || v === undefined || !p ? "—" : (v / p).toFixed(2));

function bracketSvg(bracket) {
  const cols = [
    { key: "r16", labelKey: "standings.r16", slots: 8 },
    { key: "qf", labelKey: "standings.qf", slots: 4 },
    { key: "sf", labelKey: "standings.sf", slots: 2 },
    { key: "final", labelKey: "standings.final", slots: 1 },
  ];
  const W = 920, H = 392, top = 44, plotH = 330, colW = 198, colX = [14, 246, 478, 710];
  const tiesByCol = cols.map((c) => bracket?.ties?.[c.key] || []);
  const centers = cols.map((c, ci) => Array.from({ length: c.slots }, (_, i) => top + ((i + 0.5) * plotH) / c.slots));
  let svg = "";
  cols.forEach((c, ci) => {
    svg += `<text x="${colX[ci] + colW / 2}" y="24" text-anchor="middle" font-size="13" font-weight="700" fill="#F3F4F6" style="font-family:'Chakra Petch',sans-serif">${esc(t(c.labelKey).toUpperCase())}</text>`;
    centers[ci].forEach((cy, si) => {
      const tie = tiesByCol[ci][si];
      const x = colX[ci], y = cy - 21;
      if (tie) {
        const isFinal = c.key === "final";
        const hWin = tie.winnerTeam && String(tie.winnerTeam.id) === String(tie.home.id);
        const aWin = tie.winnerTeam && String(tie.winnerTeam.id) === String(tie.away.id);
        const hName = esc(tie.home.shortName || tie.home.abbr || tie.home.name);
        const aName = esc(tie.away.shortName || tie.away.abbr || tie.away.name);
        const hFill = hWin ? "#E5B84B" : "#FFFFFF";
        const aFill = aWin ? "#E5B84B" : "#CBD5E1";
        let hScore, aScore;
        if (tie.aggregate) { hScore = tie.aggregate[tie.home.id] ?? "–"; aScore = tie.aggregate[tie.away.id] ?? "–"; }
        else { hScore = ""; aScore = tie.status === "upcoming" ? formatLocalTime(tie.dateISO) : ""; }
        svg += `<rect x="${x}" y="${y}" width="${colW}" height="42" rx="8" fill="${isFinal ? "rgba(229,184,75,0.09)" : "rgba(229,184,75,0.07)"}" stroke="${isFinal ? "rgba(229,184,75,0.65)" : "rgba(229,184,75,0.45)"}" stroke-width="${isFinal ? 1.6 : 1}"/>
          <text x="${x + 10}" y="${y + 17}" font-size="11.5" font-weight="${hWin ? "700" : "400"}" fill="${hFill}">${hName}</text>
          <text x="${x + 10}" y="${y + 34}" font-size="11.5" font-weight="${aWin ? "700" : "400"}" fill="${aFill}">${aName}</text>
          <text x="${x + colW - 10}" y="${y + 17}" text-anchor="end" font-size="12" font-weight="700" fill="${hWin ? "#E5B84B" : "#E5E7EB"}" style="font-family:'Chakra Petch',sans-serif">${esc(hScore)}</text>
          <text x="${x + colW - 10}" y="${y + 34}" text-anchor="end" font-size="12" font-weight="700" fill="${aWin ? "#E5B84B" : "#E5E7EB"}" style="font-family:'Chakra Petch',sans-serif">${esc(aScore)}</text>`;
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
  return `<svg class="pp-pitch-svg w-full h-auto" viewBox="0 0 ${W} ${H}" role="img" aria-label="UEFA Champions League knockout bracket">${svg}</svg>`;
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
  let viewTab = "overview"; // "overview" | "table" | "leaders" | "news"
  let leaders = null;
  let leadersLoading = false;
  let leadersError = false;
  let leadersSeq = 0;
  let leagueNews = null;
  let newsLoading = false;
  let newsError = false;
  let newsSeq = 0;

  const allEntries = () => (data?.groups || []).flatMap((g) => g.entries);

  // Leaders rows use the shared playerAvatar resolver (ESPN CDN ->
  // TheSportsDB -> Wikipedia, lazy with initials fallback). Photos resolve
  // via initPlayerAvatars(root) at the end of render() below.
  function leaderRow(row, mainValue, mainLabel, extraHtml = "") {
    // NOTE: team var must NOT be named `t` — it would shadow the i18n t()
    // function used below for the matches count (threw "t is not a function"
    // inside render(), leaving the loading skeletons on screen forever).
    const p = row.player, tm = row.team;
    return `<li class="flex items-center gap-2.5 py-2 border-b border-white/[0.05] last:border-b-0">
      <span class="font-display font-bold text-slate-500 w-5 shrink-0">${esc(row.rank)}</span>
      ${p.id ? `<a href="#player/${esc(leagueSlug)}/${esc(tm.id)}/${esc(p.id)}" class="shrink-0 rounded-full hover:ring-2 hover:ring-[#E5B84B]/60 transition" aria-label="${esc(p.name || "Player")} profile">${playerAvatarHtml(p, { sizeClass: "w-9 h-9", textClass: "text-[11px]", teamName: tm.name || "" })}</a>` : playerAvatarHtml(p, { sizeClass: "w-9 h-9", textClass: "text-[11px]", teamName: tm.name || "" })}
      <span class="min-w-0">
        ${p.id ? `<a href="#player/${esc(leagueSlug)}/${esc(tm.id)}/${esc(p.id)}" class="block text-sm font-medium text-white hover:text-[#E5B84B] transition truncate">${esc(p.name)}</a>` : `<span class="block text-sm text-white truncate">${esc(p.name)}</span>`}
        ${tm.id ? `<a href="#club/${esc(leagueSlug)}/${esc(tm.id)}" class="flex items-center gap-1.5 text-[11px] text-slate-500 hover:text-slate-300 transition truncate">${tm.logo ? `<img src="${esc(tm.logo)}" alt="" loading="lazy" decoding="async" class="w-4 h-4 object-contain shrink-0">` : ""}<span class="truncate">${esc(tm.name)}</span></a>` : `<span class="block text-[11px] text-slate-500 truncate">${esc(tm.name)}</span>`}
      </span>
      <span class="ml-auto text-right shrink-0">
        <span class="font-display font-bold text-lg text-white">${esc(mainValue ?? "—")}</span>
        <span class="block text-[10px] text-slate-500">${esc(mainLabel)}${row.matches != null ? ` · ${esc(t("matches.count", { n: row.matches }))}` : ""}</span>
      </span>${extraHtml}</li>`;
  }

  function leadersHtml() {
    if (leadersLoading && !leaders) {
      return `<div class="grid lg:grid-cols-3 gap-3.5" aria-label="Loading league leaders">${[1, 2, 3].map(() => `<div class="glass rounded-2xl p-4"><div class="pp-skeleton h-4 w-36 rounded"></div><div class="pp-skeleton h-64 rounded-xl mt-3"></div></div>`).join("")}</div>`;
    }
    if (leadersError && !leaders) {
      return `<div class="glass rounded-2xl px-5 py-10 text-center pp-enter"><p class="font-display font-bold text-white text-lg">${esc(t("standings.leadersUnavailable"))}</p><p class="text-sm text-slate-400 mt-1.5 max-w-md mx-auto">${esc(t("standings.leadersUnavailableHint"))}</p><button type="button" data-leaders-retry class="mt-4 rounded-xl px-4 py-2 text-sm font-semibold text-[#14161C] bg-gradient-to-r from-[#E5B84B] to-[#F0C965] hover:brightness-110 transition">${esc(t("common.retry"))}</button></div>`;
    }
    if (!leaders) return "";
    const board = (title, rows, renderRow, footer = "") => `<section class="glass rounded-2xl p-4 sm:p-5 pp-enter" aria-label="${esc(title)}">
      <h3 class="font-display font-bold text-white tracking-wide mb-1">${esc(title)}</h3>
      ${rows?.length ? `<ol class="list-none">${rows.map(renderRow).join("")}</ol>` : `<p class="text-sm text-slate-500 py-3">${esc(t("standings.noData"))}</p>`}${footer}
    </section>`;
    return `<div class="grid lg:grid-cols-3 gap-3.5 items-start">
      ${board(t("standings.topScorers"), leaders.scorers, (r) => leaderRow(r, r.value, t("standings.goals")))}
      ${board(t("standings.topAssists"), leaders.assists, (r) => leaderRow(r, r.value, t("standings.assists")))}
      ${board(t("standings.discipline"), leaders.discipline, (r) => leaderRow(r, r.yellow, t("standings.yellowCards"), r.red != null ? `<span class="shrink-0 text-[10px] font-display font-bold text-[#EF4444] border border-[#EF4444]/40 rounded px-1.5 py-0.5">${esc(r.red)} ${esc(t("standings.red"))}</span>` : ""))}
    </div>`;
  }

  function boardSection(title, rows, renderRow, footer = "") {
    return `<section class="glass rounded-2xl p-4 sm:p-5 pp-enter" aria-label="${esc(title)}">
      <h3 class="font-display font-bold text-white tracking-wide mb-1">${esc(title)}</h3>
      ${rows?.length ? `<ol class="list-none">${rows.map(renderRow).join("")}</ol>` : `<p class="text-sm text-slate-500 py-3">${esc(t("standings.noData"))}</p>`}${footer}
    </section>`;
  }

  function miniTableHtml() {
    const firstGroup = data.groups?.[0];
    const entries = [...(firstGroup?.entries || allEntries())].sort((a, b) => a.rank - b.rank).slice(0, 5);
    const total = firstGroup?.entries?.length || entries.length;
    const rows = entries.map((e) => {
      const zone = zoneFor(e, leagueSlug, total);
      const fav = getFavoriteClub();
      const isFav = fav && String(fav.id) === String(e.team.id);
      return `<tr class="border-b border-white/[0.05] last:border-b-0 ${isFav ? "bg-[rgba(229,184,75,0.10)]" : ""}">
        <td class="py-2 pl-2 pr-1 w-11"><span class="inline-block w-1.5 h-6 rounded-full align-middle mr-1.5" style="background:${esc(zone.color)}"></span><span class="font-display font-bold ${isFav ? "text-[#E5B84B]" : "text-white"}">${esc(e.rank)}</span></td>
        <td class="py-2 px-1.5 min-w-0">${e.team.id ? `<a href="#club/${esc(leagueSlug)}/${esc(e.team.id)}" class="flex items-center gap-2 min-w-0 group">${e.team.logo ? `<img src="${esc(e.team.logo)}" alt="" loading="lazy" decoding="async" class="w-6 h-6 object-contain shrink-0">` : ""}<span class="truncate text-sm ${isFav ? "text-[#E5B84B] font-bold" : "text-slate-100 group-hover:text-[#E5B84B]"} transition">${esc(e.team.name)}</span></a>` : `<span class="text-sm text-slate-200 truncate">${esc(e.team.name)}</span>`}</td>
        <td class="py-2 px-1.5 text-right font-display text-slate-200">${esc(e.stats.P ?? "—")}</td>
        <td class="py-2 px-1.5 text-right font-display ${e.stats.GD === null ? "text-slate-600" : e.stats.GD > 0 ? "text-[#22C55E]" : e.stats.GD < 0 ? "text-[#EF4444]" : "text-slate-200"}">${esc(fmtGD(e.stats.GD))}</td>
        <td class="py-2 px-1.5 text-right font-display font-bold text-white">${esc(e.stats.Pts ?? "—")}</td>
      </tr>`;
    }).join("");
    return `<section class="glass rounded-2xl overflow-hidden pp-enter" aria-label="${esc(t("standings.tabOverview"))}">
      <div class="overflow-x-auto pp-scroll"><table class="w-full text-sm">
        <thead><tr class="border-b border-white/[0.08] text-[11px] uppercase tracking-wider text-slate-500 font-display">
          <th class="text-left py-2.5 pl-2 pr-1 font-medium">#</th>
          <th class="text-left py-2.5 px-1.5 font-medium">${esc(t("standings.thTeam"))}</th>
          <th class="text-right py-2.5 px-1.5 font-medium">${esc(t("standings.thPL"))}</th>
          <th class="text-right py-2.5 px-1.5 font-medium">${esc(t("standings.thGD"))}</th>
          <th class="text-right py-2.5 px-1.5 font-medium">${esc(t("standings.thPTS"))}</th>
        </tr></thead>
        <tbody>${rows || `<tr><td colspan="5" class="py-4 px-3 text-sm text-slate-500">${esc(t("standings.noData"))}</td></tr>`}</tbody>
      </table></div>
      <div class="px-3 py-2.5 border-t border-white/[0.06]">
        <button type="button" data-overview-table class="w-full rounded-xl px-3 py-2 text-sm font-semibold border border-[#E5B84B]/50 text-[#E5B84B] hover:bg-[#E5B84B]/10 transition">${esc(t("standings.seeFullTable"))}</button>
      </div>
    </section>`;
  }

  function overviewLeadersHtml() {
    const allBtn = `<button type="button" data-overview-leaders class="mt-3 text-sm font-semibold text-[#E5B84B] hover:brightness-125 transition">${esc(t("common.all"))}</button>`;
    if (leadersLoading && !leaders) {
      return `<div class="grid sm:grid-cols-2 gap-3.5" aria-label="Loading top performers">${[1, 2].map(() => `<div class="glass rounded-2xl p-4"><div class="pp-skeleton h-4 w-36 rounded"></div><div class="pp-skeleton h-36 rounded-xl mt-3"></div></div>`).join("")}</div>`;
    }
    if (!leaders) {
      return `<div class="grid sm:grid-cols-2 gap-3.5">
        ${boardSection(t("standings.topScorers"), [], null, allBtn)}
        ${boardSection(t("standings.topAssists"), [], null, allBtn)}
      </div>`;
    }
    return `<div class="grid sm:grid-cols-2 gap-3.5 items-start">
      ${boardSection(t("standings.topScorers"), (leaders.scorers || []).slice(0, 3), (r) => leaderRow(r, r.value, t("standings.goals")), allBtn)}
      ${boardSection(t("standings.topAssists"), (leaders.assists || []).slice(0, 3), (r) => leaderRow(r, r.value, t("standings.assists")), allBtn)}
    </div>`;
  }

  function leagueNewsHtmlInner() {
    if (newsLoading && !leagueNews) {
      return `<div class="grid sm:grid-cols-2 lg:grid-cols-3 gap-3.5" aria-label="Loading league news">${[1, 2, 3].map(() => `<div class="glass rounded-2xl overflow-hidden"><div class="pp-skeleton h-36"></div><div class="p-4"><div class="pp-skeleton h-4 w-3/4 rounded"></div><div class="pp-skeleton h-3 w-full rounded mt-2"></div></div></div>`).join("")}</div>`;
    }
    if (newsError && !leagueNews) {
      return `<div class="glass rounded-2xl px-5 py-10 text-center pp-enter"><p class="font-display font-bold text-white text-lg">${esc(t("news.unavailable"))}</p><p class="text-sm text-slate-400 mt-1.5 max-w-md mx-auto">${esc(t("news.unavailableHint"))}</p><button type="button" data-league-news-retry class="mt-4 rounded-xl px-4 py-2 text-sm font-semibold text-[#14161C] bg-gradient-to-r from-[#E5B84B] to-[#F0C965] hover:brightness-110 transition">${esc(t("common.retry"))}</button></div>`;
    }
    const articles = (leagueNews || []).slice(0, 6);
    if (!articles.length) {
      return `<div class="glass rounded-2xl px-5 py-10 text-center pp-enter"><p class="text-sm text-slate-400">${esc(t("standings.newsEmpty"))}</p></div>`;
    }
    const league = leagueBySlug(leagueSlug);
    const cards = articles.map((a) => {
      const imgSrc = safeHttpsUrl(a.image);
      const linkHref = safeHttpsUrl(a.link);
      return `<article class="glass rounded-2xl overflow-hidden pp-enter flex flex-col hover:border-[#E5B84B]/35 transition">
        ${imgSrc ? `<img src="${esc(imgSrc)}" alt="" loading="lazy" decoding="async" class="w-full h-36 object-cover">` : `<span class="w-full h-36 grid place-items-center font-display font-bold text-2xl" style="background:linear-gradient(135deg, ${league.accent}26, transparent); color:${league.accent}">${esc(league.short)}</span>`}
        <div class="p-4 flex flex-col flex-1">
          <h4 class="font-display font-bold text-white leading-snug">${esc(a.headline)}</h4>
          ${a.description ? `<p class="text-sm text-slate-400 leading-relaxed mt-1.5 line-clamp-3">${esc(a.description)}</p>` : ""}
          <p class="text-[11px] text-slate-500 mt-auto pt-3"><span class="pp-ltr">${esc(formatLocalTime(a.published))}</span> ${esc(t("common.local"))}</p>
          ${linkHref ? `<a href="${esc(linkHref)}" target="_blank" rel="noopener noreferrer" class="mt-2 text-sm font-semibold text-[#E5B84B] hover:brightness-125 transition">${esc(t("news.readStory"))}</a>` : ""}
        </div></article>`;
    }).join("");
    return `<div class="grid sm:grid-cols-2 lg:grid-cols-3 gap-3.5">${cards}</div>`;
  }

  function render() {
    if (!mounted) return;
    const y = window.scrollY;
    if (loading && !data) {
      root.innerHTML = `<div class="space-y-3" aria-label="Loading standings">
        <div class="glass rounded-2xl p-5"><div class="pp-skeleton h-5 w-56 rounded"></div><div class="pp-skeleton h-72 rounded-xl mt-4"></div></div>
        <p class="text-sm text-slate-400 text-center">Loading standings…</p></div>`;
      return;
    }
    if (error || !data) {
      root.innerHTML = `<div class="space-y-3.5">
        <div class="glass rounded-2xl p-3 sm:p-4 pp-enter">
          <div class="flex flex-wrap items-center gap-2" role="tablist" aria-label="Choose league">
            ${TOP5_LEAGUES.map((l) => `<button type="button" data-league-tab="${esc(l.slug)}" aria-pressed="${leagueSlug === l.slug}" class="flex items-center gap-2 rounded-full px-3.5 py-1.5 text-sm font-medium border transition ${leagueSlug === l.slug ? "bg-[#E5B84B] border-[#E5B84B] text-[#14161C] font-semibold" : "border-white/10 text-slate-300 hover:border-white/30 hover:text-white"}"><span class="w-2 h-2 rounded-full shrink-0" style="background:${l.accent}"></span>${esc(l.short)}</button>`).join("")}
          </div>
        </div>
        <div class="glass rounded-2xl px-5 py-10 text-center pp-enter">
          <p class="font-display font-bold text-white text-lg">Standings unavailable</p>
          <p class="text-sm text-slate-400 mt-1.5 max-w-md mx-auto">This league table couldn't be loaded. Check your connection, try again, or pick another league above.</p>
          <button type="button" data-standings-retry class="mt-4 rounded-xl px-4 py-2 text-sm font-semibold text-[#14161C] bg-gradient-to-r from-[#E5B84B] to-[#F0C965] hover:brightness-110 transition">Retry</button>
        </div>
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
    const optionHtml = [`<option value="" ${seasonYear === null ? "selected" : ""}>${esc(t("standings.current"))}${currentLabel ? ` · ${esc(currentLabel)}` : ""}</option>`]
      .concat(seasonOpts.filter((s) => s.year !== currentYear)
        .map((s) => `<option value="${esc(s.year)}" ${seasonYear === s.year ? "selected" : ""}>${esc(s.label)}</option>`)).join("");

    const viewToggle = `<div class="flex gap-1 sm:gap-2 mb-3 border-b border-white/[0.08] overflow-x-auto pp-no-scrollbar" role="tablist" aria-label="League sections">
      ${[["overview", "standings.tabOverview"], ["table", "standings.tabTable"], ["leaders", "standings.tabLeaders"], ["news", "standings.tabNews"]].map(([k, labelKey]) => {
        const active = viewTab === k;
        return `<button type="button" role="tab" data-view-tab="${k}" aria-selected="${active}" aria-pressed="${active}" class="relative shrink-0 px-3 sm:px-4 py-2.5 text-sm font-display font-semibold whitespace-nowrap transition ${active ? "text-white" : "text-slate-400 hover:text-white"}">${esc(t(labelKey))}${active ? '<span class="absolute inset-x-3 -bottom-px h-[2px] rounded-full" style="background:#E5B84B" aria-hidden="true"></span>' : ""}</button>`;
      }).join("")}
    </div>`;
    const toolbar = `<div class="glass rounded-2xl p-3 sm:p-4 pp-enter">
      ${viewToggle}
      <div class="flex flex-wrap items-center gap-2" role="tablist" aria-label="Choose league">
        ${TOP5_LEAGUES.map((l) => `<button type="button" role="tab" data-league-tab="${esc(l.slug)}" aria-pressed="${leagueSlug === l.slug}" class="flex items-center gap-2 rounded-full px-3.5 py-1.5 text-sm font-medium border transition ${leagueSlug === l.slug ? "bg-[#E5B84B] border-[#E5B84B] text-[#14161C] font-semibold" : "border-white/10 text-slate-300 hover:border-white/30 hover:text-white"}"><span class="w-2 h-2 rounded-full shrink-0" style="background:${l.accent}"></span>${esc(leagueShortFor(l.slug))}</button>`).join("")}
        <span class="flex flex-wrap items-center gap-2 min-w-0 max-w-full basis-full sm:basis-auto sm:ml-auto">
          <label class="flex flex-wrap items-center gap-2 text-xs text-slate-400 min-w-0 max-w-full flex-1 sm:flex-none">${esc(t("standings.season"))}
            <select id="pp-season-select" aria-label="Season archive" class="rounded-xl border border-white/12 bg-[#16181F] px-2.5 py-2 text-sm text-white outline-none focus:border-[#E5B84B]/50 min-w-0 w-full sm:w-auto max-w-full flex-1 sm:flex-none truncate">${optionHtml}</select>
          </label>
          <button type="button" data-standings-refresh class="shrink-0 flex items-center gap-2 rounded-xl px-3 py-2 text-sm font-semibold border border-white/12 text-slate-200 hover:border-[#E5B84B]/50 hover:text-white transition ${loading ? "opacity-60 pointer-events-none" : ""}">
            <svg class="${loading ? "pp-spinning" : ""}" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M20 12a8 8 0 11-2.3-5.6M20 3v5h-5"/></svg>
            ${esc(t("common.refresh"))}
          </button>
        </span>
      </div>
      <p class="text-xs text-slate-500 mt-2.5">${esc(leagueNameFor(leagueSlug))} · ${esc(effectiveLabel)} · ${esc(t("standings.zoneLine"))}</p>
    </div>`;

    const tablesHtml = data.groups.map((g) => {
      const total = g.entries.length;
      const zones = new Map();
      const rows = g.entries.map((e) => {
        const zone = zoneFor(e, leagueSlug, total);
        if (zone.label) zones.set(`${zone.label}|${zone.color}`, zone);
        const isFav = fav && String(fav.id) === String(e.team.id);
        const num = (v) => `<td class="py-2.5 px-2 text-right font-display ${v === null ? "text-slate-600" : "text-slate-200"}">${esc(v ?? "—")}</td>`;
        return `<tr class="border-b border-white/[0.05] last:border-b-0 ${isFav ? "bg-[rgba(229,184,75,0.10)]" : "hover:bg-white/[0.03]"}">
          <td class="py-2.5 pl-3 pr-2 w-14" title="${esc(zone.label.includes(".") ? t(zone.label) : zone.label)}"><span class="inline-block w-1.5 h-6 rounded-full align-middle mr-2" style="background:${esc(zone.color)}"></span><span class="font-display font-bold ${isFav ? "text-[#E5B84B]" : "text-white"}">${esc(e.rank)}</span></td>
          <td class="py-2.5 px-2">
            ${e.team.id ? `<a href="#club/${esc(leagueSlug)}/${esc(e.team.id)}" class="flex items-center gap-2.5 min-w-0 group">${e.team.logo ? `<img src="${esc(e.team.logo)}" alt="" class="w-7 h-7 object-contain shrink-0" loading="lazy" decoding="async">` : ""}<span class="truncate ${isFav ? "text-[#E5B84B] font-bold" : "text-slate-100 group-hover:text-[#E5B84B]"} transition">${esc(e.team.name)}</span>${isFav ? `<span class="text-[9px] font-display font-bold text-[#14161C] bg-[#E5B84B] rounded px-1 py-px shrink-0">${esc(t("standings.myClubChip"))}</span>` : ""}</a>` : `<span class="text-slate-200">${esc(e.team.name)}</span>`}
          </td>
          ${num(e.stats.P)}${num(e.stats.W)}${num(e.stats.D)}${num(e.stats.L)}${num(e.stats.GF)}${num(e.stats.GA)}
          <td class="py-2.5 px-2 text-right font-display ${e.stats.GD === null ? "text-slate-600" : e.stats.GD > 0 ? "text-[#22C55E]" : e.stats.GD < 0 ? "text-[#EF4444]" : "text-slate-200"}">${esc(fmtGD(e.stats.GD))}</td>
          <td class="py-2.5 px-2 text-right font-display font-bold text-white">${esc(e.stats.Pts ?? "—")}</td>
        </tr>`;
      }).join("");
      const legend = zones.size ? `<div class="flex flex-wrap gap-x-4 gap-y-1.5 px-4 py-3 border-t border-white/[0.06]">${[...zones.values()].map((z) => `<span class="flex items-center gap-1.5 text-[11px] text-slate-400"><span class="w-2 h-2 rounded-full" style="background:${esc(z.color)}"></span>${esc(z.label.includes(".") ? t(z.label) : z.label)}</span>`).join("")}</div>` : "";
      return `<section class="glass rounded-2xl overflow-hidden pp-enter" aria-label="${esc(g.name || league.name)} standings">
        ${data.groups.length > 1 ? `<h2 class="font-display font-bold text-white px-4 pt-4">${esc(g.name)}</h2>` : ""}
        <div class="overflow-x-auto pp-scroll"><table class="w-full min-w-[620px] text-sm">
          <thead><tr class="border-b border-white/[0.08] text-[11px] uppercase tracking-wider text-slate-500 font-display">
            <th class="text-left py-2.5 pl-3 pr-2 w-14 font-medium">#</th><th class="text-left py-2.5 px-2 font-medium">${esc(t("standings.thClub"))}</th>
            ${["standings.thP", "standings.thW", "standings.thD", "standings.thL", "standings.thGF", "standings.thGA", "standings.thGD", "standings.thPts"].map((h) => `<th class="text-right py-2.5 px-2 font-medium">${esc(t(h))}</th>`).join("")}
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
      ${e.team.logo ? `<img src="${esc(e.team.logo)}" alt="" class="w-6 h-6 object-contain shrink-0" loading="lazy" decoding="async">` : ""}
      ${e.team.id ? `<a href="#club/${esc(leagueSlug)}/${esc(e.team.id)}" class="text-sm text-slate-100 hover:text-[#E5B84B] transition truncate">${esc(e.team.shortName || e.team.name)}</a>` : `<span class="text-sm text-slate-100 truncate">${esc(e.team.shortName || e.team.name)}</span>`}
      <span class="ml-auto text-right shrink-0"><span class="font-display font-bold text-white">${esc(main)}</span> <span class="text-[11px] text-slate-500">${esc(sub)}</span></span></li>`;
    const attacksHtml = topAttack.length ? topAttack.map((e, i) => anaRow(e, i, e.stats.GF, t("standings.perMatch", { v: perMatch(e.stats.GF, e.stats.P) }))).join("") : `<li class="text-sm text-slate-500 py-2">${esc(t("detail.noStatsUnavailable"))}</li>`;
    const defensesHtml = bestDef.length ? bestDef.map((e, i) => anaRow(e, i, e.stats.GA, t("standings.perMatch", { v: perMatch(e.stats.GA, e.stats.P) }))).join("") : `<li class="text-sm text-slate-500 py-2">${esc(t("detail.noStatsUnavailable"))}</li>`;
    let titleHtml = "";
    if (data.groups.length === 1 && entries.length) {
      const sorted = [...entries].sort((a, b) => (b.stats.Pts ?? -1) - (a.stats.Pts ?? -1) || (b.stats.GD ?? -99) - (a.stats.GD ?? -99));
      const leaderPts = sorted[0].stats.Pts ?? 0;
      const rows = sorted.slice(0, 5).map((e, i) => {
        const gap = (leaderPts ?? 0) - (e.stats.Pts ?? 0);
        return `<li class="flex items-center gap-2.5 py-2 border-b border-white/[0.05] last:border-b-0">
          <span class="font-display font-bold ${i === 0 ? "text-[#E5B84B]" : "text-slate-500"} w-5 shrink-0">${i + 1}</span>
          ${e.team.logo ? `<img src="${esc(e.team.logo)}" alt="" class="w-6 h-6 object-contain shrink-0" loading="lazy" decoding="async">` : ""}
          <span class="text-sm text-slate-100 truncate">${esc(e.team.shortName || e.team.name)}</span>
          <span class="ml-auto font-display font-bold text-white shrink-0">${esc(e.stats.Pts ?? "—")} <span class="text-[10px] text-slate-500 font-normal">${esc(t("standings.pts"))}</span></span>
          <span class="text-[11px] font-display shrink-0 w-20 text-right ${gap === 0 ? "text-[#22C55E]" : "text-slate-400"}">${gap === 0 ? esc(t("standings.leader")) : esc(t("standings.behind", { n: gap }))}</span>
          <span class="text-[11px] font-display shrink-0 w-14 text-right ${e.stats.GD > 0 ? "text-[#22C55E]" : e.stats.GD < 0 ? "text-[#EF4444]" : "text-slate-400"}">${esc(t("standings.gd", { v: fmtGD(e.stats.GD) }))}</span></li>`;
      }).join("");
      titleHtml = `<section class="glass rounded-2xl p-4 sm:p-5 pp-enter"><h3 class="font-display font-bold text-white tracking-wide mb-1">${esc(t("standings.titleRace"))}</h3><ol class="list-none">${rows}</ol></section>`;
    }

    const tieCount = bracket ? Object.values(bracket.ties || {}).reduce((a, t) => a + t.length, 0) : 0;
    const championHtml = bracket?.champion ? `<div class="flex justify-end mt-2">
      <span class="pp-champion-badge flex items-center gap-2.5 rounded-full pl-2 pr-4 py-1.5">
        ${bracket.champion.logo ? `<img src="${esc(bracket.champion.logo)}" alt="" loading="lazy" decoding="async" class="w-7 h-7 object-contain">` : ""}
        <span class="text-left leading-tight"><span class="block text-[9px] font-display font-bold tracking-[0.18em] text-[#7A5A00]">${esc(t("standings.champion"))}</span><span class="block font-display font-bold text-[#1A1200] text-sm">${esc(bracket.champion.name)}</span></span>
      </span></div>` : "";
    const bracketHtml = leagueSlug === "uefa.champions" ? `<section class="glass rounded-2xl p-4 sm:p-5 pp-enter" aria-label="UCL knockout bracket">
      <div class="flex flex-wrap items-baseline gap-x-3 gap-y-1 mb-3">
        <h3 class="font-display font-bold text-white tracking-wide">${esc(t("standings.knockout"))}</h3>
        <span class="text-xs text-slate-400">${esc(effectiveLabel)}</span>
      </div>
      ${bracket === null ? `<div class="pp-skeleton h-56 rounded-xl"></div><p class="text-sm text-slate-400 mt-3">${esc(t("standings.checkingKnockout"))}</p>` : `${bracketSvg(bracket)}${championHtml}
      <p class="text-sm text-slate-400 mt-3 leading-relaxed">${bracket.isKnockout ? esc(t("standings.knockoutPlotted", { n: tieCount })) : esc(t("standings.knockoutPending"))}</p>`}
    </section>` : "";

    const analyticsHtml = `<div class="grid ${titleHtml ? "lg:grid-cols-3" : "lg:grid-cols-2"} gap-3.5 items-start">
        <section class="glass rounded-2xl p-4 sm:p-5 pp-enter"><h3 class="font-display font-bold text-white tracking-wide mb-1">${esc(t("standings.topAttacks"))}</h3><ol class="list-none">${attacksHtml}</ol></section>
        <section class="glass rounded-2xl p-4 sm:p-5 pp-enter"><h3 class="font-display font-bold text-white tracking-wide mb-1">${esc(t("standings.bestDefenses"))}</h3><ol class="list-none">${defensesHtml}</ol></section>
        ${titleHtml}
      </div>`;
    const bodyHtml = viewTab === "leaders" ? leadersHtml()
      : viewTab === "news" ? leagueNewsHtmlInner()
      : viewTab === "table" ? `${tablesHtml}
      <div class="space-y-3.5">${analyticsHtml}${bracketHtml}</div>`
      : `${miniTableHtml()}
      ${overviewLeadersHtml()}
      <div class="hidden md:block space-y-3.5">${analyticsHtml}${bracketHtml}</div>`;
    root.innerHTML = `<div class="space-y-3.5">${toolbar}${bodyHtml}</div>`;
    initPlayerAvatars(root);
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
    if ((viewTab === "leaders" || viewTab === "overview") && data) await loadLeaders(bypass);
    if (viewTab === "news" && data) await loadLeagueNews(bypass);
  }

  async function loadLeagueNews(bypass = false) {
    const mySeqN = ++newsSeq;
    newsLoading = true;
    newsError = false;
    render();
    let timer = null;
    try {
      const timeout = new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error("League news load timeout")), 8000);
      });
      const list = await Promise.race([getLeagueNews(leagueSlug, { bypassCache: bypass }), timeout]);
      if (!mounted || mySeqN !== newsSeq) return;
      leagueNews = list || [];
    } catch {
      if (!mounted || mySeqN !== newsSeq) return;
      newsError = true;
    } finally {
      if (timer) clearTimeout(timer);
      if (mounted && mySeqN === newsSeq) {
        newsLoading = false;
        render();
      }
    }
  }

  async function loadLeaders(bypass = false) {
    const mySeqL = ++leadersSeq;
    leadersLoading = true;
    leadersError = false;
    render();
    let timer = null;
    try {
      // Hard deadline: skeletons must NEVER hang indefinitely — on timeout
      // (or any failure) the finally block clears loading and renders the
      // error/retry card. Healthy path resolves in well under 2s.
      const timeout = new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error("League leaders load timeout")), 8000);
      });
      const res = await Promise.race([
        getLeagueLeaders(leagueSlug, seasonYear ?? data?.seasonYear, { bypassCache: bypass }),
        timeout,
      ]);
      if (!mounted || mySeqL !== leadersSeq) return;
      leaders = res;
    } catch {
      if (!mounted || mySeqL !== leadersSeq) return;
      leadersError = true;
    } finally {
      if (timer) clearTimeout(timer);
      if (mounted && mySeqL === leadersSeq) {
        leadersLoading = false;
        render();
      }
    }
  }

  function onRefresh() { load(true); }
  function onFavorite() { if (mounted && data) render(); }
  const abort = new AbortController();
  window.addEventListener("pp:refresh", onRefresh);
  window.addEventListener("pp:favorite-changed", onFavorite);

  root.addEventListener("click", (e) => {
    const viewToggle = e.target.closest("[data-view-tab]");
    if (viewToggle) {
      const tabKey = viewToggle.dataset.viewTab;
      if (tabKey !== viewTab) {
        viewTab = tabKey;
        if (tabKey === "leaders") loadLeaders(false);
        else if (tabKey === "news") loadLeagueNews(false);
        else render();
      }
      return;
    }
    if (e.target.closest("[data-overview-table]")) { viewTab = "table"; render(); return; }
    if (e.target.closest("[data-overview-leaders]")) {
      viewTab = "leaders";
      if (leaders) render(); else loadLeaders(false);
      return;
    }
    if (e.target.closest("[data-league-news-retry]")) { loadLeagueNews(true); return; }
    if (e.target.closest("[data-leaders-retry]")) { loadLeaders(true); return; }
    const tab = e.target.closest("[data-league-tab]");
    if (tab) {
      const slug = tab.dataset.leagueTab;
      if (slug === leagueSlug) return;
      leagueSlug = slug;
      seasonYear = null;
      data = null; bracket = null; leaders = null; leagueNews = null; newsError = false; error = false;
      setSelectedLeague(slug);
      load(false);
      return;
    }
    if (e.target.closest("[data-standings-refresh]")) { load(true); return; }
    if (e.target.closest("[data-standings-retry]")) { load(true); }
  }, { signal: abort.signal });
  root.addEventListener("change", (e) => {
    if (e.target.id === "pp-season-select") {
      seasonYear = e.target.value ? Number(e.target.value) : null;
      data = null; bracket = null; leaders = null; leagueNews = null; newsError = false;
      load(false);
    }
  }, { signal: abort.signal });

  render();
  load(false);

  return function unmount() {
    mounted = false;
    abort.abort();
    seq += 1;
    leadersSeq += 1;
    newsSeq += 1;
    teardownPlayerAvatars();
    window.removeEventListener("pp:refresh", onRefresh);
    window.removeEventListener("pp:favorite-changed", onFavorite);
  };
}
