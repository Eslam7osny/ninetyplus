import {
  esc, formatDateLabel, formatLocalTime, getLeagueLeaders, getNextTeamMatches, getStandings, getTeamNews,
  getTeamRoster, getTeamSchedule, leagueBySlug, localYYYYMMDDOfISO, safeHttpsUrl,
} from "../api.js";
import { getFavoriteClub, setFavoriteClub } from "../store.js";
import { posGroup } from "../components/svgPitch.js";
import { coachCardHtml, initPlayerAvatars, playerAvatarHtml, teardownPlayerAvatars } from "../components/playerAvatar.js";
import { leagueNameFor, t } from "../i18n.js";

const GROUPS = [
  { key: 0, labelKey: "groups.gk", shortKey: "groups.gkShort" },
  { key: 1, labelKey: "groups.def", shortKey: "groups.defShort" },
  { key: 2, labelKey: "groups.mid", shortKey: "groups.midShort" },
  { key: 3, labelKey: "groups.fwd", shortKey: "groups.fwdShort" },
];
function groupOf(p) {
  const g = posGroup(p);
  return g >= 0 && g <= 3 ? g : 2;
}
const wdlBadge = (r) => `<span class="w-6 h-6 grid place-items-center rounded-full font-display text-[11px] font-bold shrink-0 ${r === "W" ? "bg-[#22C55E] text-[#14161C]" : r === "L" ? "bg-[#EF4444] text-white" : "bg-white/15 text-slate-200"}">${esc(r)}</span>`;
const fmtGD = (v) => (v === null || v === undefined ? "—" : v > 0 ? `+${v}` : String(v));

export function mountClub(root, leagueSlug, teamId) {
  let rosterData = null;
  let schedule = null;
  let upcomingExtra = [];
  let standingEntry = null;
  let standingsData = null;
  let fixturesSegment = "upcoming"; // "upcoming" | "finished"
  let seasonYear = null;
  let loading = true;
  let activeTab = "overview"; // overview | table | fixtures | squad | news
  let mounted = true;
  let seq = 0;
  // Stats & News tab lazy data (top scorer + club news), loaded on first open.
  let topScorer = null;
  let topScorerState = "idle"; // idle | loading | done | error
  let topScorerFor = null;
  let scorerSeq = 0;
  let clubNews = null;
  let newsLoading = false;
  let newsError = false;
  let newsForKey = null;
  let newsSeq = 0;
  const league = leagueBySlug(leagueSlug);

  function teamIdentity() {
    if (rosterData?.team?.name) return rosterData.team;
    if (standingEntry?.team?.name) return { ...standingEntry.team, abbr: standingEntry.team.abbr || "" };
    const fromSchedule = (schedule || []).find((m) => String(m.home.id) === String(teamId) || String(m.away.id) === String(teamId));
    if (fromSchedule) {
      const side = String(fromSchedule.home.id) === String(teamId) ? fromSchedule.home : fromSchedule.away;
      return side;
    }
    return { id: String(teamId), name: "Club", shortName: "", abbr: "", logo: "" };
  }
  const isFavClub = () => {
    const fav = getFavoriteClub();
    return !!fav && String(fav.id) === String(teamId);
  };

  function headerHtml() {
    const team = teamIdentity();
    const favOn = isFavClub();
    const rankLine = standingEntry
      ? `<span class="font-display font-bold text-white">#${esc(standingEntry.rank)}</span> ${esc(t("club.rankLine", { rank: "", league: leagueNameFor(leagueSlug), pts: standingEntry.stats.Pts ?? "—" }).replace(/^#\s*/, ""))}`
      : `<span class="text-slate-500">${esc(t("club.rankNA"))}</span>`;
    return `<section class="glass rounded-2xl px-4 sm:px-6 py-5 pp-enter" aria-label="Club header">
      <div class="flex flex-wrap items-center gap-3">
        <a href="#matches" class="flex items-center gap-1.5 text-sm font-semibold text-slate-300 hover:text-white border border-white/12 rounded-xl px-3 py-2 hover:border-[#E5B84B]/40 transition"><span aria-hidden="true">←</span> ${esc(t("club.backHub"))}</a>
        <span class="text-[11px] font-display font-bold px-2 py-1 rounded-full border shrink-0" style="color:${league.accent};border-color:${league.accent}55">${esc(leagueNameFor(leagueSlug))}</span>
        <button type="button" data-fav-toggle aria-pressed="${favOn}" class="ml-auto flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition ${favOn ? "bg-[#E5B84B] text-[#1A1200] hover:brightness-110" : "text-[#14161C] bg-gradient-to-r from-[#E5B84B] to-[#F0C965] hover:brightness-110"}">
          <span aria-hidden="true">★</span>${favOn ? esc(t("club.isFav")) : esc(t("club.setFav"))}
        </button>
      </div>
      <div class="flex flex-wrap items-center gap-4 sm:gap-5 mt-5">
        ${team.logo ? `<img src="${esc(team.logo)}" alt="" loading="lazy" decoding="async" class="w-20 h-20 sm:w-24 sm:h-24 object-contain shrink-0">` : `<span class="w-20 h-20 sm:w-24 sm:h-24 grid place-items-center font-display font-bold text-3xl text-slate-500 shrink-0">${esc(team.abbr || "?")}</span>`}
        <div class="min-w-0">
          <h2 class="font-display font-bold text-white text-2xl sm:text-3xl leading-tight">${esc(team.name)}</h2>
          <p class="text-sm text-slate-400 mt-1.5">${rankLine}</p>
          ${rosterData?.coach ? `<p class="text-sm text-slate-400 mt-0.5">${esc(t("club.headCoach"))}: <span class="text-slate-200 font-medium">${esc(rosterData.coach.name)}</span></p>` : ""}
        </div>
      </div>
    </section>`;
  }

  function tabsHtml() {
    const tabs = [
      ["overview", "club.tabOverview"],
      ["table", "club.tabTable"],
      ["fixtures", "club.tabFixtures"],
      ["squad", "club.tabSquad"],
      ["news", "club.tabNews"],
    ];
    return `<div class="flex gap-1 sm:gap-2 border-b border-white/[0.08] overflow-x-auto pp-no-scrollbar" role="tablist" aria-label="Club sections">
      ${tabs.map(([key, labelKey]) => {
        const active = activeTab === key;
        return `<button type="button" role="tab" data-club-tab="${key}" aria-selected="${active}" aria-pressed="${active}" class="relative shrink-0 px-3 sm:px-4 py-2.5 text-sm font-display font-semibold whitespace-nowrap transition ${active ? "text-white" : "text-slate-400 hover:text-white"}">${esc(t(labelKey))}${active ? '<span class="absolute inset-x-3 -bottom-px h-[2px] rounded-full" style="background:#E5B84B" aria-hidden="true"></span>' : ""}</button>`;
      }).join("")}
    </div>`;
  }

  function rosterHtml() {
    if (!rosterData) return `<section class="glass rounded-2xl p-5 pp-enter"><p class="text-sm text-slate-400">${esc(t("club.rosterUnavailable"))}</p></section>`;
    const players = rosterData.players;
    if (!players.length) return `<section class="glass rounded-2xl p-5 pp-enter"><p class="text-sm text-slate-400">${esc(t("club.noPlayers"))}</p></section>`;
    const identityName = teamIdentity().name || "";
    const sections = GROUPS.map((g) => {
      const list = players.filter((p) => groupOf(p) === g.key);
      if (!list.length) return "";
      const rows = list.map((p) => `<li class="flex items-center gap-3 py-2 border-b border-white/[0.05] last:border-b-0">
        ${playerAvatarHtml(p, { sizeClass: "w-9 h-9", textClass: "text-[11px]", badge: p.jersey !== "" && p.jersey != null ? p.jersey : null, teamName: identityName })}
        ${p.flag ? `<img src="${esc(p.flag)}" alt="${esc(p.nationality || "")}" title="${esc(p.nationality || "")}" class="w-5 h-5 object-contain shrink-0" loading="lazy" decoding="async">` : ""}
        <a href="#player/${esc(leagueSlug)}/${esc(teamId)}/${esc(p.id)}" class="text-sm text-white font-medium hover:text-[#E5B84B] transition truncate">${esc(p.name)}</a>
        <span class="ml-auto flex items-center gap-2 shrink-0 text-[11px] text-slate-500">
          ${p.height ? `<span class="hidden sm:inline">${esc(p.height)}</span>` : ""}
          ${p.age !== null && p.age !== undefined ? `<span class="hidden md:inline">${esc(t("players.age"))} ${esc(p.age)}</span>` : ""}
          <span class="font-display font-bold text-slate-300 border border-white/12 rounded px-1.5 py-0.5">${esc(t(g.shortKey))}</span>
        </span></li>`).join("");
      return `<div><h3 class="font-display font-bold text-white tracking-wide flex items-center gap-2">${esc(t(g.labelKey))}<span class="text-[10px] font-display text-slate-500 border border-white/12 rounded-full px-1.5 py-px">${list.length}</span></h3><ol class="list-none mt-2">${rows}</ol></div>`;
    }).join("");
    return `<div class="space-y-3.5">
      ${rosterData.coach ? coachCardHtml(rosterData.coach, identityName) : ""}
      ${rosterData.rosterNoteKey ? `<p class="text-xs text-slate-500">${esc(t(rosterData.rosterNoteKey))}</p>` : ""}
      <section class="glass rounded-2xl p-4 sm:p-5 pp-enter" aria-label="Squad roster">
        <div class="grid md:grid-cols-2 gap-x-8 gap-y-6">${sections}</div>
      </section>
    </div>`;
  }

  function fixtureRow(m, badge) {
    const isHome = String(m.home.id) === String(teamId);
    const oppSide = isHome ? m.away : m.home;
    const score = m.status === "upcoming" ? t("common.vs") : `${m.home.score ?? 0} – ${m.away.score ?? 0}`;
    const when = m.status === "upcoming"
      ? `${esc(formatDateLabel(localYYYYMMDDOfISO(m.dateISO) || ""))} · ${esc(formatLocalTime(m.dateISO))}`
      : `${esc(formatDateLabel(localYYYYMMDDOfISO(m.dateISO) || ""))} · ${esc(m.statusDetail)}`;
    return `<li><a href="#match/${esc(leagueSlug)}/${esc(m.id)}" class="pp-match-row flex items-center gap-3 px-3 py-3 rounded-xl border border-white/[0.06] hover:border-[#E5B84B]/35">
      ${badge || ""}
      <span class="min-w-0 flex items-center gap-2.5">
        ${oppSide.logo ? `<img src="${esc(oppSide.logo)}" alt="" class="w-8 h-8 object-contain shrink-0" loading="lazy" decoding="async">` : ""}
        <span class="min-w-0"><span class="block text-sm font-medium text-white truncate">${esc(isHome ? t("common.vs") : t("common.at"))} ${esc(oppSide.name)}</span><span class="block text-[11px] text-slate-500 truncate">${esc(when)}${m.venue ? ` · ${esc(m.venue)}` : ""}</span></span>
      </span>
      <span class="ml-auto font-display font-bold pp-ltr ${m.status === "live" ? "text-[#EF4444]" : "text-white"} shrink-0">${esc(score)}</span>
    </a></li>`;
  }

  function matchResult(m) {
    const isHome = String(m.home.id) === String(teamId);
    const gf = isHome ? m.home.score : m.away.score;
    const ga = isHome ? m.away.score : m.home.score;
    if (gf === null || ga === null || gf === undefined || ga === undefined) return "D";
    return gf > ga ? "W" : gf < ga ? "L" : "D";
  }
  const finishedMatches = () => (schedule || []).filter((m) => m.status === "finished").sort((a, b) => new Date(b.dateISO) - new Date(a.dateISO));
  const liveMatches = () => (schedule || []).filter((m) => m.status === "live");
  function upcomingMatches() {
    const up = (schedule || []).filter((m) => m.status === "upcoming");
    const seen = new Set(up.map((m) => m.key));
    return [...up, ...upcomingExtra.filter((m) => !seen.has(m.key))].sort((a, b) => new Date(a.dateISO) - new Date(b.dateISO));
  }

  // Group a pre-sorted match list by competition, then by calendar date.
  function groupedFixturesHtml(list, badgeFor) {
    if (!list.length) return "";
    const byComp = new Map();
    for (const m of list) {
      const comp = m.leagueName || leagueNameFor(m.leagueSlug || leagueSlug);
      if (!byComp.has(comp)) byComp.set(comp, []);
      byComp.get(comp).push(m);
    }
    return [...byComp.entries()].map(([comp, matches]) => {
      const byDate = new Map();
      for (const m of matches) {
        const d = localYYYYMMDDOfISO(m.dateISO) || "";
        if (!byDate.has(d)) byDate.set(d, []);
        byDate.get(d).push(m);
      }
      const dateBlocks = [...byDate.entries()].map(([d, dayMatches]) => `
        <div class="mt-3 first:mt-0">
          <p class="text-[10px] font-display uppercase tracking-[0.14em] text-slate-500">${esc(formatDateLabel(d))}</p>
          <ol class="list-none mt-2 space-y-2">${dayMatches.map((m) => fixtureRow(m, badgeFor(m))).join("")}</ol>
        </div>`).join("");
      return `<section class="glass rounded-2xl p-4 sm:p-5 pp-enter" aria-label="${esc(comp)}">
        <h3 class="font-display font-bold text-white tracking-wide">${esc(comp)}</h3>
        <div class="mt-3 space-y-3">${dateBlocks}</div>
      </section>`;
    }).join("");
  }

  function fixturesSegmentHtml() {
    const btn = (key, labelKey) => `<button type="button" data-fixtures-segment="${key}" aria-pressed="${fixturesSegment === key}" class="rounded-full px-4 py-1.5 text-sm font-display font-semibold border transition ${fixturesSegment === key ? "bg-[#E5B84B] border-[#E5B84B] text-[#14161C]" : "border-white/10 text-slate-300 hover:border-white/35 hover:text-white"}">${esc(t(labelKey))}</button>`;
    return `<div class="flex justify-center" role="group" aria-label="${esc(t("club.tabFixtures"))}">
      <div class="inline-flex items-center gap-1.5 rounded-full border border-white/12 bg-white/[0.03] p-1 max-w-full">${btn("upcoming", "club.segUpcoming")}${btn("finished", "club.segFinished")}</div>
    </div>`;
  }

  function fixturesHtml() {
    if (!schedule) return `<section class="glass rounded-2xl p-5 pp-enter"><p class="text-sm text-slate-400">${esc(t("club.fixturesUnavailable"))}</p></section>`;
    const toggle = fixturesSegmentHtml();
    if (fixturesSegment === "finished") {
      const finished = finishedMatches();
      const body = finished.length
        ? groupedFixturesHtml(finished, (m) => wdlBadge(matchResult(m)))
        : `<section class="glass rounded-2xl p-5 pp-enter"><p class="text-sm text-slate-500">${esc(t("club.noFinished"))}</p></section>`;
      return `<div class="space-y-3.5">${toggle}${body}</div>`;
    }
    const live = liveMatches();
    const upcoming = upcomingMatches();
    const liveHtml = live.length
      ? `<section class="glass rounded-2xl p-4 sm:p-5 pp-enter" style="border-color:rgba(239,68,68,0.3)"><h3 class="font-display font-bold text-[#EF4444] tracking-wide flex items-center gap-2"><span class="live-dot w-2 h-2 rounded-full"></span>${esc(t("club.liveNow"))}</h3><ol class="list-none mt-3 space-y-2">${live.map((m) => fixtureRow(m, wdlBadge("D"))).join("")}</ol></section>`
      : "";
    const body = upcoming.length
      ? groupedFixturesHtml(upcoming, () => "")
      : (live.length ? "" : `<section class="glass rounded-2xl p-5 pp-enter"><p class="text-sm text-slate-500">${esc(t("club.noUpcoming"))}</p></section>`);
    if (!live.length && !upcoming.length && !finishedMatches().length) {
      return `<div class="space-y-3.5">${toggle}<section class="glass rounded-2xl p-5 pp-enter"><p class="text-sm text-slate-400">${esc(t("club.noFixtures"))}</p></section></div>`;
    }
    return `<div class="space-y-3.5">${toggle}${liveHtml}${body}</div>`;
  }

  function standingHighlightHtml() {
    if (!standingEntry) {
      return `<section class="glass rounded-2xl p-4 sm:p-5 pp-enter"><h3 class="font-display font-bold text-white tracking-wide">${esc(t("club.standingHighlight"))}</h3><p class="text-sm text-slate-500 mt-2">${esc(t("club.rankNA"))}</p></section>`;
    }
    const st = standingEntry.stats || {};
    const team = teamIdentity();
    const wdl = st.W !== null && st.W !== undefined ? `${esc(t("standings.thW"))} ${esc(st.W)} · ${esc(t("standings.thD"))} ${esc(st.D ?? "—")} · ${esc(t("standings.thL"))} ${esc(st.L ?? "—")}` : "";
    return `<section class="glass rounded-2xl p-4 sm:p-5 pp-enter" aria-label="${esc(t("club.standingHighlight"))}">
      <div class="flex items-center gap-4">
        <span class="font-display font-bold text-4xl text-[#E5B84B] shrink-0">#${esc(standingEntry.rank)}</span>
        <div class="min-w-0">
          <p class="text-[10px] font-display uppercase tracking-[0.14em] text-slate-500">${esc(t("club.standingHighlight"))}</p>
          <p class="font-display font-bold text-white truncate mt-0.5">${esc(leagueNameFor(leagueSlug))}</p>
          <p class="text-xs text-slate-400 mt-0.5 truncate">${esc(team.name)}${wdl ? ` · ${wdl}` : ""} · GD ${esc(fmtGD(st.GD))} · <span class="font-display font-bold text-white">${esc(st.Pts ?? "—")} ${esc(t("standings.pts"))}</span></p>
        </div>
        <button type="button" data-club-goto="table" class="ml-auto shrink-0 rounded-xl px-3 py-2 text-sm font-semibold border border-[#E5B84B]/50 text-[#E5B84B] hover:bg-[#E5B84B]/10 transition">${esc(t("standings.seeFullTable"))}</button>
      </div>
    </section>`;
  }

  function nextMatchCardHtml() {
    const next = liveMatches()[0] || upcomingMatches()[0] || null;
    if (!next) {
      return `<section class="glass rounded-2xl p-4 sm:p-5 pp-enter h-full min-w-0"><h3 class="font-display font-bold text-white tracking-wide">${esc(t("club.nextMatch"))}</h3><p class="text-sm text-slate-500 mt-2">${esc(t("club.noUpcoming"))}</p></section>`;
    }
    const isLive = next.status === "live";
    return `<section class="glass rounded-2xl p-4 sm:p-5 pp-enter h-full min-w-0" aria-label="${esc(t("club.nextMatch"))}">
      <h3 class="font-display font-bold text-white tracking-wide flex items-center gap-2">${esc(t("club.nextMatch"))}${isLive ? `<span class="flex items-center gap-1.5 text-[10px] font-display font-bold text-[#EF4444]"><span class="live-dot w-1.5 h-1.5 rounded-full"></span>${esc(t("club.liveNow"))}</span>` : ""}</h3>
      <ol class="list-none mt-3">${fixtureRow(next, "")}</ol>
    </section>`;
  }

  function teamFormHtml() {
    const last5 = finishedMatches().slice(0, 5);
    return `<section class="glass rounded-2xl p-4 sm:p-5 pp-enter h-full min-w-0" aria-label="${esc(t("club.teamForm"))}">
      <h3 class="font-display font-bold text-white tracking-wide">${esc(t("club.teamForm"))}</h3>
      ${last5.length ? `<ol class="list-none mt-3 space-y-2">${last5.map((m) => fixtureRow(m, wdlBadge(matchResult(m)))).join("")}</ol>` : `<p class="text-sm text-slate-500 mt-2">${esc(t("club.noFinished"))}</p>`}
    </section>`;
  }

  function overviewHtml() {
    return `<div class="space-y-3.5">
      ${standingHighlightHtml()}
      <div class="grid lg:grid-cols-2 gap-3.5 items-start">${nextMatchCardHtml()}${teamFormHtml()}</div>
      ${seasonStatsHtml()}
    </div>`;
  }

  // Vivid zone palette (mirrors standings.js): CL green, Europa blue,
  // Conference/Playoffs amber, relegation red, relegation playoff purple.
  function zoneColorFor(rank, total) {
    if (leagueSlug === "uefa.champions") {
      if (rank <= 8) return "#22C55E";
      if (rank <= 24) return "#F59E0B";
      return "#EF4444";
    }
    if (rank <= 4) return "#22C55E";
    if (rank === 5) return "#3B82F6";
    if (leagueSlug === "ger.1" && rank === total - 1) return "#A855F7";
    if ((leagueSlug === "esp.1" || leagueSlug === "ita.1") && rank === 6) return "#F59E0B";
    if (rank > total - 3) return "#EF4444";
    return "rgba(255,255,255,0.12)";
  }

  function tableTabHtml() {
    if (!standingsData?.groups?.length) {
      return `<section class="glass rounded-2xl p-5 pp-enter"><p class="text-sm text-slate-400">${esc(t("standings.unavailable"))}</p></section>`;
    }
    const num = (v) => `<td class="py-2.5 px-2 text-right font-display ${v === null || v === undefined ? "text-slate-600" : "text-slate-200"}">${esc(v ?? "—")}</td>`;
    const blocks = standingsData.groups.map((g) => {
      const total = g.entries.length;
      const rows = g.entries.map((e) => {
        const isThis = String(e.team.id) === String(teamId);
        const color = zoneColorFor(e.rank, total); // vivid palette overrides ESPN note hex
        return `<tr class="border-b border-white/[0.05] last:border-b-0 ${isThis ? "bg-[rgba(229,184,75,0.10)]" : "hover:bg-white/[0.03]"}">
          <td class="py-2.5 pl-3 pr-2 w-14"><span class="inline-block w-1.5 h-6 rounded-full align-middle mr-2" style="background:${esc(color)}"></span><span class="font-display font-bold ${isThis ? "text-[#E5B84B]" : "text-white"}">${esc(e.rank)}</span></td>
          <td class="py-2.5 px-2">${e.team.id ? `<a href="#club/${esc(leagueSlug)}/${esc(e.team.id)}" class="flex items-center gap-2.5 min-w-0 group">${e.team.logo ? `<img src="${esc(e.team.logo)}" alt="" class="w-7 h-7 object-contain shrink-0" loading="lazy" decoding="async">` : ""}<span class="truncate ${isThis ? "text-[#E5B84B] font-bold" : "text-slate-100 group-hover:text-[#E5B84B]"} transition">${esc(e.team.name)}</span></a>` : `<span class="text-slate-200">${esc(e.team.name)}</span>`}</td>
          ${num(e.stats.P)}${num(e.stats.W)}${num(e.stats.D)}${num(e.stats.L)}${num(e.stats.GF)}${num(e.stats.GA)}
          <td class="py-2.5 px-2 text-right font-display ${e.stats.GD === null ? "text-slate-600" : e.stats.GD > 0 ? "text-[#22C55E]" : e.stats.GD < 0 ? "text-[#EF4444]" : "text-slate-200"}">${esc(fmtGD(e.stats.GD))}</td>
          <td class="py-2.5 px-2 text-right font-display font-bold text-white">${esc(e.stats.Pts ?? "—")}</td>
        </tr>`;
      }).join("");
      return `<section class="glass rounded-2xl overflow-hidden pp-enter" aria-label="${esc(g.name || league.name)} standings">
        ${standingsData.groups.length > 1 ? `<h2 class="font-display font-bold text-white px-4 pt-4">${esc(g.name)}</h2>` : ""}
        <div class="overflow-x-auto pp-scroll"><table class="w-full min-w-[560px] text-sm">
          <thead><tr class="border-b border-white/[0.08] text-[11px] uppercase tracking-wider text-slate-500 font-display">
            <th class="text-left py-2.5 pl-3 pr-2 w-14 font-medium">#</th><th class="text-left py-2.5 px-2 font-medium">${esc(t("standings.thClub"))}</th>
            ${["standings.thP", "standings.thW", "standings.thD", "standings.thL", "standings.thGF", "standings.thGA", "standings.thGD", "standings.thPts"].map((h) => `<th class="text-right py-2.5 px-2 font-medium">${esc(t(h))}</th>`).join("")}
          </tr></thead><tbody>${rows}</tbody>
        </table></div></section>`;
    }).join("");
    return `<div class="space-y-3.5">${blocks}</div>`;
  }

  // ---- Season Stats & club news (Stats & News tab) ----
  function cleanSheetsInfo() {
    if (!schedule) return null;
    let clean = 0, counted = 0;
    for (const m of schedule) {
      if (m.status !== "finished") continue;
      const isHome = String(m.home.id) === String(teamId);
      const gf = isHome ? m.home.score : m.away.score;
      const ga = isHome ? m.away.score : m.home.score;
      if (gf === null || ga === null || gf === undefined || ga === undefined) continue;
      counted += 1;
      if (ga === 0) clean += 1;
    }
    return counted ? { clean, counted } : null;
  }

  function kpiTile(labelKey, value, sub = "", valueClass = "text-white") {
    return `<div class="glass rounded-2xl p-4 pp-enter min-w-0">
      <p class="text-[11px] font-display uppercase tracking-wider text-slate-500 truncate">${esc(t(labelKey))}</p>
      <p class="font-display font-bold text-2xl mt-1.5 ${valueClass}">${esc(value)}</p>
      ${sub ? `<p class="text-xs text-slate-500 mt-1 truncate">${esc(sub)}</p>` : ""}
    </div>`;
  }

  function scorerTileHtml() {
    const row = topScorer;
    let body = "";
    if (topScorerState === "loading" || topScorerState === "idle") {
      body = `<div class="pp-skeleton h-9 w-44 rounded-xl"></div>`;
    } else if (row?.player?.name) {
      const p = row.player;
      const inner = `${playerAvatarHtml(p, { sizeClass: "w-12 h-12", textClass: "text-sm", teamName: teamIdentity().name || "" })}
        <span class="min-w-0">
          <span class="block text-sm font-semibold text-white truncate">${esc(p.name)}</span>
          <span class="block text-[11px] text-slate-500">${esc(t("standings.goals"))}${row.matches != null ? ` · ${esc(t("matches.count", { n: row.matches }))}` : ""}</span>
        </span>
        <span class="ml-auto font-display font-bold text-3xl text-[#22C55E] shrink-0">${esc(row.value ?? "—")}</span>`;
      body = p.id
        ? `<a href="#player/${esc(leagueSlug)}/${esc(teamId)}/${esc(p.id)}" class="flex items-center gap-3 rounded-xl hover:bg-white/[0.04] transition min-w-0">${inner}</a>`
        : `<div class="flex items-center gap-3 min-w-0">${inner}</div>`;
    } else {
      body = `<p class="text-sm text-slate-500">${esc(t("club.topScorerNA"))}</p>`;
    }
    return `<section class="glass rounded-2xl p-4 sm:p-5 pp-enter" aria-label="${esc(t("club.kpiTopScorer"))}">
      <p class="text-[11px] font-display uppercase tracking-wider text-slate-500">${esc(t("club.kpiTopScorer"))}</p>
      <div class="mt-3 min-w-0">${body}</div>
    </section>`;
  }

  function seasonStatsHtml() {
    const st = standingEntry?.stats;
    const cs = cleanSheetsInfo();
    if (!st && !cs) {
      return `<section class="glass rounded-2xl p-5 pp-enter"><h3 class="font-display font-bold text-white tracking-wide">${esc(t("club.seasonStats"))}</h3><p class="text-sm text-slate-400 mt-2">${esc(t("club.statsUnavailable"))}</p></section>`;
    }
    const dash = "—";
    const P = st?.P ?? null, W = st?.W ?? null, D = st?.D ?? null, L = st?.L ?? null;
    const GF = st?.GF ?? null, GA = st?.GA ?? null, GD = st?.GD ?? null, Pts = st?.Pts ?? null;
    const winRate = W !== null && P ? `${Math.round((W / P) * 100)}%` : dash;
    const perMatch = (v) => (v === null || !P ? dash : t("club.perMatch", { v: (v / P).toFixed(2) }));
    const gdText = GD === null ? dash : GD > 0 ? `+${GD}` : String(GD);
    const gdClass = GD === null ? "text-white" : GD > 0 ? "text-[#22C55E]" : GD < 0 ? "text-[#EF4444]" : "text-white";
    const tiles = [
      kpiTile("club.kpiRank", standingEntry ? `#${standingEntry.rank}` : dash),
      kpiTile("club.kpiPoints", Pts ?? dash),
      kpiTile("club.kpiPlayed", P ?? dash, W !== null ? t("club.recordLine", { w: W ?? dash, d: D ?? dash, l: L ?? dash }) : ""),
      kpiTile("club.kpiWinRate", winRate),
      kpiTile("club.kpiGoalsFor", GF ?? dash, perMatch(GF), "text-[#E5B84B]"),
      kpiTile("club.kpiGoalsAgainst", GA ?? dash, perMatch(GA), "text-[#93A5BB]"),
      kpiTile("club.kpiGD", gdText, "", gdClass),
      kpiTile("club.kpiCleanSheets", cs ? cs.clean : dash, cs ? t("club.cleanSheetsFrom", { n: cs.counted }) : ""),
    ].join("");
    return `<section aria-label="${esc(t("club.seasonStats"))}">
      <h3 class="font-display font-bold text-white tracking-wide px-1">${esc(t("club.seasonStats"))}</h3>
      <div class="grid grid-cols-2 lg:grid-cols-4 gap-3 mt-3">${tiles}</div>
      <div class="mt-3">${scorerTileHtml()}</div>
    </section>`;
  }

  function newsCardsHtml() {
    const articles = (clubNews || []).slice(0, 6);
    if (!articles.length) {
      return `<div class="glass rounded-2xl px-5 py-10 text-center pp-enter"><p class="text-sm text-slate-400">${esc(t("club.newsEmpty"))}</p></div>`;
    }
    return `<div class="grid sm:grid-cols-2 gap-3.5">${articles.map((a) => { const imgSrc = safeHttpsUrl(a.image); const linkHref = safeHttpsUrl(a.link); return `<article class="glass rounded-2xl overflow-hidden pp-enter flex flex-col hover:border-[#E5B84B]/35 transition">
      ${imgSrc ? `<img src="${esc(imgSrc)}" alt="" loading="lazy" decoding="async" class="w-full h-36 object-cover">` : `<span class="w-full h-36 grid place-items-center font-display font-bold text-2xl" style="background:linear-gradient(135deg, ${league.accent}26, transparent); color:${league.accent}">${esc(league.short)}</span>`}
      <div class="p-4 flex flex-col flex-1">
        <h4 class="font-display font-bold text-white leading-snug">${esc(a.headline)}</h4>
        ${a.description ? `<p class="text-sm text-slate-400 leading-relaxed mt-1.5 line-clamp-3">${esc(a.description)}</p>` : ""}
        <p class="text-[11px] text-slate-500 mt-auto pt-3">${esc(formatDateLabel(localYYYYMMDDOfISO(a.published) || ""))} · <span class="pp-ltr">${esc(formatLocalTime(a.published))}</span> ${esc(t("common.local"))}</p>
        ${linkHref ? `<a href="${esc(linkHref)}" target="_blank" rel="noopener noreferrer" class="mt-2 text-sm font-semibold text-[#E5B84B] hover:brightness-125 transition">${esc(t("news.readStory"))}</a>` : ""}
      </div></article>`; }).join("")}</div>`;
  }

  function clubNewsHtml() {
    let body;
    if (newsLoading && !clubNews) {
      body = `<div class="grid sm:grid-cols-2 gap-3.5" aria-label="Loading club news">${[1, 2].map(() => `<div class="glass rounded-2xl overflow-hidden"><div class="pp-skeleton h-36"></div><div class="p-4"><div class="pp-skeleton h-4 w-3/4 rounded"></div><div class="pp-skeleton h-3 w-full rounded mt-2"></div></div></div>`).join("")}</div>`;
    } else if (newsError && !clubNews) {
      body = `<div class="glass rounded-2xl px-5 py-8 text-center pp-enter"><p class="font-display font-bold text-white">${esc(t("club.newsUnavailable"))}</p><p class="text-sm text-slate-400 mt-1.5 max-w-md mx-auto">${esc(t("club.newsUnavailableHint"))}</p><button type="button" data-club-news-retry class="mt-4 rounded-xl px-4 py-2 text-sm font-semibold text-[#14161C] bg-gradient-to-r from-[#E5B84B] to-[#F0C965] hover:brightness-110 transition">${esc(t("common.retry"))}</button></div>`;
    } else {
      body = newsCardsHtml();
    }
    return `<section aria-label="${esc(t("club.newsHeading"))}">
      <h3 class="font-display font-bold text-white tracking-wide px-1">${esc(t("club.newsHeading"))}</h3>
      <div class="mt-3">${body}</div>
    </section>`;
  }

  function ensureTabData(forceNews = false) {
    if (activeTab === "overview") ensureTopScorer();
    else if (activeTab === "news") ensureNews(forceNews);
  }

  function fallbackSeasonYear() {
    const now = new Date();
    return now.getMonth() >= 6 ? now.getFullYear() : now.getFullYear() - 1;
  }

  function ensureTopScorer() {
    const key = `${leagueSlug}:${teamId}:${seasonYear ?? ""}`;
    if (topScorerFor === key && (topScorerState === "loading" || topScorerState === "done")) return;
    topScorerFor = key;
    topScorerState = "loading";
    topScorer = null;
    const mySeq = ++scorerSeq;
    getLeagueLeaders(leagueSlug, seasonYear || fallbackSeasonYear(), { bypassCache: false })
      .then((leaders) => {
        if (!mounted || mySeq !== scorerSeq) return;
        topScorer = (leaders.scorers || []).find((r) => String(r.team?.id) === String(teamId)) || null;
        topScorerState = "done";
        render();
      })
      .catch(() => {
        if (!mounted || mySeq !== scorerSeq) return;
        topScorerState = "error";
        render();
      });
  }

  function ensureNews(force = false) {
    const key = `${leagueSlug}:${teamId}`;
    if (!force && newsForKey === key && (newsLoading || clubNews)) return;
    newsForKey = key;
    newsLoading = true;
    newsError = false;
    const mySeq = ++newsSeq;
    const team = teamIdentity();
    const names = [team.name, team.shortName].filter((n, i, arr) => n && n !== "Club" && arr.indexOf(n) === i);
    getTeamNews(leagueSlug, teamId, names, { bypassCache: force })
      .then((list) => {
        if (!mounted || mySeq !== newsSeq) return;
        clubNews = list || [];
        newsLoading = false;
        render();
      })
      .catch(() => {
        if (!mounted || mySeq !== newsSeq) return;
        newsLoading = false;
        newsError = true;
        render();
      });
  }

  function render() {
    if (!mounted) return;
    const y = window.scrollY;
    if (loading && !rosterData && !schedule) {
      root.innerHTML = `<div class="space-y-3" aria-label="Loading club hub">
        <div class="glass rounded-2xl p-5"><div class="pp-skeleton h-6 w-64 rounded"></div><div class="pp-skeleton h-20 rounded-xl mt-4"></div></div>
        <div class="glass rounded-2xl p-5"><div class="pp-skeleton h-4 w-40 rounded"></div><div class="pp-skeleton h-56 rounded-xl mt-3"></div></div>
        <p class="text-sm text-slate-400 text-center">${esc(t("club.loading"))}</p></div>`;
      return;
    }
    const body = activeTab === "overview" ? overviewHtml()
      : activeTab === "table" ? tableTabHtml()
      : activeTab === "squad" ? rosterHtml()
      : activeTab === "news" ? clubNewsHtml()
      : fixturesHtml();
    root.innerHTML = `<div class="space-y-3.5">${headerHtml()}${tabsHtml()}${body}</div>`;
    initPlayerAvatars(root);
    if (Math.abs(window.scrollY - y) > 4) window.scrollTo(0, y);
  }

  async function load(bypass = false) {
    const mySeq = ++seq;
    if (bypass) {
      scorerSeq += 1; newsSeq += 1;
      topScorer = null; topScorerState = "idle"; topScorerFor = null;
      clubNews = null; newsLoading = false; newsError = false; newsForKey = null;
    }
    loading = true;
    if (!rosterData && !schedule) render();
    const [rRoster, rSchedule, rStandings] = await Promise.allSettled([
      getTeamRoster(leagueSlug, teamId, { bypassCache: bypass }),
      getTeamSchedule(leagueSlug, teamId, { bypassCache: bypass }),
      getStandings(leagueSlug, null, { bypassCache: bypass }),
    ]);
    if (!mounted || mySeq !== seq) return;
    rosterData = rRoster.status === "fulfilled" ? rRoster.value : null;
    schedule = rSchedule.status === "fulfilled" ? rSchedule.value : null;
    standingEntry = null;
    seasonYear = rStandings.status === "fulfilled" ? (rStandings.value.seasonYear ?? null) : null;
    standingsData = rStandings.status === "fulfilled" ? rStandings.value : null;
    if (rStandings.status === "fulfilled") {
      for (const g of rStandings.value.groups || []) {
        const found = g.entries.find((e) => String(e.team.id) === String(teamId));
        if (found) { standingEntry = found; break; }
      }
    }
    // The schedule feed may contain only played matches; top up upcoming
    // fixtures from real exact-date scoreboards (shared helper, cached).
    upcomingExtra = [];
    if (schedule && schedule.filter((m) => m.status === "upcoming").length < 5) {
      const upcoming = await getNextTeamMatches(leagueSlug, teamId, { days: 21, limit: 5, bypassCache: bypass }).catch(() => []);
      if (!mounted || mySeq !== seq) return;
      const seen = new Set(schedule.map((m) => m.key));
      upcomingExtra = upcoming.filter((m) => !seen.has(m.key));
    }
    loading = false;
    render();
    ensureTabData(bypass);
  }

  function onFavorite() { if (mounted) render(); }
  function onRefresh() { load(true); }
  const abort = new AbortController();
  window.addEventListener("pp:favorite-changed", onFavorite);
  window.addEventListener("pp:refresh", onRefresh);

  root.addEventListener("click", (e) => {
    const seg = e.target.closest("[data-fixtures-segment]");
    if (seg) {
      const v = seg.dataset.fixturesSegment;
      if ((v === "upcoming" || v === "finished") && v !== fixturesSegment) { fixturesSegment = v; render(); }
      return;
    }
    const gotoTab = e.target.closest("[data-club-goto]");
    if (gotoTab) {
      activeTab = gotoTab.dataset.clubGoto;
      render();
      ensureTabData();
      return;
    }
    const tab = e.target.closest("[data-club-tab]");
    if (tab) {
      activeTab = tab.dataset.clubTab;
      render();
      ensureTabData();
      return;
    }
    if (e.target.closest("[data-club-news-retry]")) { ensureNews(true); render(); return; }
    if (e.target.closest("[data-fav-toggle]")) {
      if (isFavClub()) {
        setFavoriteClub(null);
      } else {
        const t = teamIdentity();
        setFavoriteClub({
          id: String(teamId),
          name: t.name && t.name !== "Club" ? t.name : `Club ${teamId}`,
          logo: t.logo || "",
          abbr: t.abbr || "",
          leagueSlug,
          leagueName: league.name,
        });
      }
    }
  }, { signal: abort.signal });

  render();
  load(false);

  return function unmount() {
    mounted = false;
    abort.abort();
    seq += 1;
    scorerSeq += 1;
    newsSeq += 1;
    teardownPlayerAvatars();
    window.removeEventListener("pp:favorite-changed", onFavorite);
    window.removeEventListener("pp:refresh", onRefresh);
  };
}
