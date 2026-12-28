import {
  esc, formatDateLabel, formatLocalTime, getMatchSummary, localYYYYMMDDOfISO, registerLoadedMatches,
} from "../api.js";
import { isStarred, toggleStar } from "../store.js";
import { createPitch } from "../components/svgPitch.js";
import { initPlayerAvatars, playerAvatarHtml } from "../components/playerAvatar.js";
import { leagueNameFor, t } from "../i18n.js";

const STAT_DEFS = [
  { key: "possessionPct", labelKey: "detail.possession", suffix: "%", decimals: 1 },
  { key: "totalShots", labelKey: "detail.shots" },
  { key: "shotsOnTarget", labelKey: "detail.shotsOnTarget" },
  { key: "wonCorners", labelKey: "detail.corners" },
  { key: "foulsCommitted", labelKey: "detail.fouls" },
  { key: "passPct", labelKey: "detail.passAccuracy", ratio: true, suffix: "%" },
];
const BALL_ICON = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#10B981" stroke-width="1.8"><circle cx="12" cy="12" r="9"/><path d="M12 8l3 2.2-1.2 3.8h-3.6L9 10.2 12 8zm0 0V4m5.4 4.5l3.1-1" fill="rgba(16,185,129,0.25)"/></svg>';
function cardIcon(kind) {
  const fill = kind === "red" ? "#FF2E63" : "#FBBF24";
  return `<svg width="15" height="18" viewBox="0 0 15 18"><rect x="1.5" y="1.5" width="12" height="15" rx="2" fill="${fill}" stroke="rgba(255,255,255,0.7)" stroke-width="1"/></svg>`;
}
const SUB_ICON = '<span class="font-display font-bold text-[#10B981] text-base leading-none" aria-label="Substitution">↕</span>';
const VAR_BADGE = '<span class="text-[9px] font-display font-bold tracking-wider text-white bg-[#8B5CF6] rounded px-1.5 py-0.5">VAR</span>';
const DETAIL_TABS = [
  { key: "events", labelKey: "detail.tabEvents" },
  { key: "stats", labelKey: "detail.tabStats" },
  { key: "lineups", labelKey: "detail.tabLineups" },
  { key: "h2h", labelKey: "detail.tabH2h" },
];

function num(v) { return v === null || v === undefined || Number.isNaN(Number(v)) ? null : Number(v); }
function fmtStat(v, def) {
  if (v === null) return "—";
  const n = def.ratio && v <= 1 ? v * 100 : v;
  const s = def.decimals ? String(Math.round(n * 10) / 10) : String(Math.round(n));
  return s + (def.suffix || "");
}

export function mountMatchDetail(root, leagueSlug, eventId) {
  let summary = null;
  let loading = true;
  let error = false;
  let mounted = true;
  let seq = 0;
  let pulseTimer = null;
  let pitchCtl = null;
  let activeTab = null; // null until first summary loads -> smart default below
  const matchKey = `${leagueSlug}:${eventId}`;

  function statRows() {
    if (!summary) return [];
    const rows = [];
    for (const def of STAT_DEFS) {
      let hv = num(summary.stats.home?.[def.key]?.value);
      let av = num(summary.stats.away?.[def.key]?.value);
      if (def.key === "passPct" && (hv === null || av === null)) {
        const calc = (m) => {
          const acc = num(m.accuratePasses?.value), tot = num(m.totalPasses?.value);
          return acc !== null && tot ? acc / tot : null;
        };
        hv = hv ?? calc(summary.stats.home);
        av = av ?? calc(summary.stats.away);
      }
      if (hv === null || av === null) continue;
      rows.push({ def, hv, av });
    }
    return rows;
  }

  function teamLinkHtml(team, side) {
    const inner = `
      ${team.logo ? `<img src="${esc(team.logo)}" alt="" class="w-16 h-16 sm:w-20 sm:h-20 object-contain mx-auto" loading="lazy" decoding="async" onerror="this.remove()">` : `<span class="w-16 h-16 sm:w-20 sm:h-20 mx-auto grid place-items-center font-display font-bold text-2xl text-slate-500">${esc(team.abbr || "?")}</span>`}
      <span class="block mt-2 font-display font-bold text-base sm:text-xl ${team.id ? "text-white" : "text-slate-200"} leading-tight">${esc(team.name)}</span>
      ${team.record ? `<span class="block text-[11px] text-slate-500 mt-0.5">${esc(team.record)}</span>` : ""}`;
    return team.id
      ? `<a href="#club/${esc(leagueSlug)}/${esc(team.id)}" class="block group min-w-0" title="Open ${esc(team.name)} club hub">${inner}</a>`
      : `<div class="min-w-0">${inner}</div>`;
  }

  function headerHtml() {
    const s = summary;
    const starred = isStarred(matchKey);
    let statusChip;
    if (s.status === "live") statusChip = `<span class="flex items-center gap-1.5 text-xs font-display font-bold text-[#FF2E63] border border-[#FF2E63]/45 rounded-full px-2.5 py-1"><span class="live-dot w-1.5 h-1.5 rounded-full"></span>${esc(s.displayClock || s.statusDetail || "LIVE")}</span>`;
    else if (s.status === "finished") statusChip = `<span class="text-xs font-display font-bold text-[#10B981] border border-[#10B981]/40 rounded-full px-2.5 py-1">${esc(s.statusDetail || "FT")}</span>`;
    else statusChip = `<span class="text-xs font-display font-semibold text-slate-200 border border-white/15 rounded-full px-2.5 py-1"><span class="pp-ltr">${esc(formatLocalTime(s.dateISO))}</span> ${esc(t("detail.kickoff"))}</span>`;
    const center = s.status === "upcoming"
      ? `<span class="font-display font-bold text-2xl sm:text-3xl text-slate-500">${esc(t("common.vs"))}</span><span class="block text-[11px] text-slate-500 mt-1">${esc(formatDateLabel(localYYYYMMDDOfISO(s.dateISO) || ""))}</span>`
      : `<span class="pp-ltr inline-block font-display font-bold text-4xl sm:text-6xl ${s.status === "live" ? "text-[#FF2E63]" : "text-white"}">${esc(s.home.score ?? 0)}<span class="text-slate-600 mx-1.5 sm:mx-2.5">–</span>${esc(s.away.score ?? 0)}</span>`;
    const meta = [
      s.venue.name ? `${esc(s.venue.name)}${s.venue.city ? `, ${esc(s.venue.city)}` : ""}${s.venue.country ? `, ${esc(s.venue.country)}` : ""}` : "",
      s.attendance ? esc(t("detail.attendance", { n: Number(s.attendance).toLocaleString() })) : "",
      esc(t("detail.kickoffLine", { date: formatDateLabel(localYYYYMMDDOfISO(s.dateISO) || ""), time: formatLocalTime(s.dateISO) })),
      s.officials.length ? `${esc(t("detail.referee"))}: ${s.officials.map(esc).join(", ")}` : esc(t("detail.refereeNA")),
    ].filter(Boolean).join('<span class="text-slate-600 mx-2">·</span>');
    return `<section class="glass rounded-2xl px-4 sm:px-6 pt-4 pb-5 pp-enter" aria-label="Scoreboard">
      <div class="flex flex-wrap items-center gap-2">
        <a href="#matches" class="flex items-center gap-1.5 text-sm font-semibold text-slate-300 hover:text-white border border-white/12 rounded-xl px-3 py-2 hover:border-[#00F0FF]/40 transition"><span aria-hidden="true">←</span> ${esc(t("detail.backHub"))}</a>
        <span class="text-[11px] font-display font-bold px-2 py-1 rounded-full border shrink-0" style="color:${s.accent};border-color:${s.accent}55">${esc(leagueNameFor(s.leagueSlug))}</span>
        ${statusChip}
        <span class="ml-auto flex items-center gap-2">
          <button type="button" data-star-detail aria-pressed="${starred}" aria-label="${starred ? "Unstar match" : "Star match"}" title="${starred ? "Starred — tap to remove" : "Star this match"}" class="w-9 h-9 grid place-items-center rounded-xl border border-white/12 text-lg leading-none transition hover:bg-white/[0.06] ${starred ? "pp-star-on" : "text-slate-500"}">★</button>
          <button type="button" data-refresh-detail class="flex items-center gap-2 rounded-xl px-3 py-2 text-sm font-semibold text-[#04121a] bg-gradient-to-r from-[#00F0FF] to-[#10B981] hover:brightness-110 transition" title="${esc(t("header.refresh"))}">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M20 12a8 8 0 11-2.3-5.6M20 3v5h-5"/></svg>
            <span class="hidden sm:inline">${esc(t("header.refresh"))}</span>
          </button>
        </span>
      </div>
      <div class="grid grid-cols-[1fr_auto_1fr] items-center gap-2 sm:gap-6 mt-5">
        <div class="text-center min-w-0">${teamLinkHtml(s.home, "home")}</div>
        <div class="text-center min-w-[92px] sm:min-w-[180px]">${center}${s.status === "live" ? `<span class="block text-[11px] font-display text-[#FF2E63] mt-1.5 tracking-wide">${esc(t("detail.liveNow"))}</span>` : ""}</div>
        <div class="text-center min-w-0">${teamLinkHtml(s.away, "away")}</div>
      </div>
      <p class="text-center text-xs sm:text-sm text-slate-400 mt-5 pt-4 border-t border-white/[0.07] leading-relaxed">${meta}</p>
    </section>`;
  }

  // Smart default: Events for live/finished, Lineups for upcoming (H2H when
  // lineups aren't published yet but head-to-head history exists).
  function defaultTabFor(s) {
    if (!s || s.status === "live" || s.status === "finished") return "events";
    const hasLineups = s.homeLineup?.starters?.length || s.awayLineup?.starters?.length;
    if (!hasLineups && s.h2h) return "h2h";
    return "lineups";
  }

  function tabsHtml() {
    return `<div class="glass-strong rounded-2xl p-1.5 sticky top-16 z-10" role="tablist" aria-label="${esc(t("detail.tabLabel"))}">
      <div class="grid grid-cols-4 gap-1.5">
        ${DETAIL_TABS.map((tab) => `<button type="button" role="tab" data-detail-tab="${tab.key}" aria-selected="${activeTab === tab.key}" tabindex="${activeTab === tab.key ? 0 : -1}" class="pp-detail-tab">${esc(t(tab.labelKey))}</button>`).join("")}
      </div>
    </div>`;
  }

  function panelHtml() {
    let body = "";
    if (activeTab === "stats") body = statsHtml();
    else if (activeTab === "lineups") {
      body = `<section class="glass rounded-2xl p-4 sm:p-5 pp-enter" aria-label="Pitch view">
        <h2 class="font-display font-bold text-white tracking-wide mb-3">${esc(t("detail.pitchViews"))}</h2>
        <div id="pp-pitch"></div>
      </section>${lineupsHtml()}`;
    } else if (activeTab === "h2h") {
      body = `<div class="grid lg:grid-cols-2 gap-3.5 items-start">${h2hHtml()}${formHtml()}</div>`;
    } else body = timelineHtml(); // events (default)
    return `<div role="tabpanel" class="space-y-3.5">${body}</div>`;
  }

  function statsHtml() {
    const rows = statRows();
    if (!rows.length) {
      return `<section class="glass rounded-2xl p-5 pp-enter"><h2 class="font-display font-bold text-white tracking-wide">${esc(t("detail.stats"))}</h2><p class="text-sm text-slate-400 mt-2">${esc(t("detail.statsEmpty"))}</p></section>`;
    }
    const body = rows.map(({ def, hv, av }) => {
      const max = Math.max(def.ratio ? (hv <= 1 ? hv * 100 : hv) : hv, def.ratio ? (av <= 1 ? av * 100 : av) : av, 0.0001);
      const hpct = ((def.ratio && hv <= 1 ? hv * 100 : hv) / max) * 100;
      const apct = ((def.ratio && av <= 1 ? av * 100 : av) / max) * 100;
      return `<div class="grid grid-cols-[52px_1fr_118px_1fr_52px] sm:grid-cols-[64px_1fr_150px_1fr_64px] items-center gap-2 sm:gap-3 py-2">
        <span class="text-right font-display font-bold text-[#00F0FF]">${esc(fmtStat(hv, def))}</span>
        <span class="flex justify-end h-2 rounded-full bg-white/[0.06] overflow-hidden"><span class="pp-bar pp-bar-home block" style="width:${hpct.toFixed(1)}%"></span></span>
        <span class="text-center text-[11px] sm:text-xs font-display uppercase tracking-wider text-slate-400">${esc(t(def.labelKey))}</span>
        <span class="flex h-2 rounded-full bg-white/[0.06] overflow-hidden"><span class="pp-bar pp-bar-away block" style="width:${apct.toFixed(1)}%"></span></span>
        <span class="font-display font-bold text-[#EC4899]">${esc(fmtStat(av, def))}</span>
      </div>`;
    }).join("");
    return `<section class="glass rounded-2xl p-4 sm:p-5 pp-enter" aria-label="Team statistics">
      <div class="flex items-center justify-between gap-3">
        <h2 class="font-display font-bold text-white tracking-wide">${esc(t("detail.stats"))}</h2>
        <span class="text-xs font-display"><span class="text-[#00F0FF] font-semibold">${esc(summary.home.shortName || summary.home.abbr)}</span><span class="text-slate-600 mx-1.5">${esc(t("common.vs"))}</span><span class="text-[#EC4899] font-semibold">${esc(summary.away.shortName || summary.away.abbr)}</span></span>
      </div>
      <div class="mt-3">${body}</div>
    </section>`;
  }

  function lineupColumn(team, lineup, side) {
    const accent = side === "home" ? "#00F0FF" : "#EC4899";
    const playerRow = (p, isBench) => `
      <li>
        <a href="#player/${esc(leagueSlug)}/${esc(team.id)}/${esc(p.id)}" class="flex items-center gap-2.5 py-1.5 px-1.5 -mx-1.5 rounded-lg border-b border-white/[0.04] last:border-b-0 cursor-pointer hover:bg-white/[0.05] transition ${isBench ? "opacity-75" : ""}" aria-label="${esc(p.name)} profile">
          ${playerAvatarHtml(p, { sizeClass: "w-9 h-9", textClass: "text-[11px]", badge: p.jersey !== "" && p.jersey != null ? p.jersey : null, teamName: team.name || "" })}
          <span class="text-sm ${isBench ? "text-slate-300" : "text-white"} truncate">${esc(p.name)}</span>
          ${p.subbedOut ? `<span class="ml-auto text-[9px] font-display font-bold text-[#FF2E63] border border-[#FF2E63]/40 rounded px-1 py-px shrink-0">${esc(t("detail.off"))}</span>` : ""}
          ${p.subbedIn && isBench ? `<span class="ml-auto text-[9px] font-display font-bold text-[#10B981] border border-[#10B981]/40 rounded px-1 py-px shrink-0">${esc(t("detail.on"))}</span>` : ""}
          ${p.posAbbr || p.position ? `<span class="${(p.subbedOut || (p.subbedIn && isBench)) ? "" : "ml-auto"} text-[10px] font-display text-slate-500 shrink-0">${esc(p.posAbbr || p.position)}</span>` : ""}
        </a>
      </li>`;
    const starters = lineup?.starters || [];
    const bench = lineup?.bench || [];
    return `<div class="min-w-0">
      <div class="flex items-center gap-2.5 pb-2 border-b border-white/[0.08]">
        ${team.logo ? `<img src="${esc(team.logo)}" alt="" class="w-8 h-8 object-contain" loading="lazy" decoding="async" onerror="this.remove()">` : ""}
        <h3 class="font-display font-bold text-white truncate">${esc(team.name)}</h3>
        ${lineup?.formation ? `<span class="ml-auto text-[11px] font-display font-bold rounded px-1.5 py-0.5 shrink-0" style="color:${accent};border:1px solid ${accent}55">${esc(lineup.formation)}</span>` : ""}
      </div>
      ${starters.length ? `<p class="text-[10px] font-display uppercase tracking-[0.14em] text-slate-500 mt-3 mb-1">${esc(t("detail.startingXI"))}</p><ol class="list-none">${starters.map((p) => playerRow(p, false)).join("")}</ol>` : `<p class="text-sm text-slate-500 py-3">${esc(t("detail.startingNotPublished"))}</p>`}
      ${bench.length ? `<p class="text-[10px] font-display uppercase tracking-[0.14em] text-slate-500 mt-3 mb-1">${esc(t("detail.substitutes"))}</p><ol class="list-none">${bench.map((p) => playerRow(p, true)).join("")}</ol>` : ""}
    </div>`;
  }

  function lineupsHtml() {
    const hasAny = summary.homeLineup.starters.length || summary.awayLineup.starters.length;
    if (!hasAny) {
      return `<section class="glass rounded-2xl p-5 pp-enter"><h2 class="font-display font-bold text-white tracking-wide">${esc(t("detail.lineups"))}</h2><p class="text-sm text-slate-400 mt-2">${esc(t("detail.lineupsEmpty"))}</p></section>`;
    }
    return `<section class="glass rounded-2xl p-4 sm:p-5 pp-enter" aria-label="Official lineups">
      <h2 class="font-display font-bold text-white tracking-wide mb-4">${esc(t("detail.lineups"))}</h2>
      <div class="grid md:grid-cols-2 gap-6 md:gap-8">${lineupColumn(summary.home, summary.homeLineup, "home")}${lineupColumn(summary.away, summary.awayLineup, "away")}</div>
    </section>`;
  }

  function timelineHtml() {
    // ESPN summary events arrive chronological (minute asc). Live: newest
    // first so the latest action is at the top; finished: chronological.
    const evts = summary.status === "live" ? [...summary.events].reverse() : summary.events;
    if (!evts.length) {
      return `<section class="glass rounded-2xl p-5 pp-enter"><h2 class="font-display font-bold text-white tracking-wide">${esc(t("detail.events"))}</h2><p class="text-sm text-slate-400 mt-2">${esc(summary.status === "upcoming" ? t("detail.eventsEmptyUpcoming") : t("detail.eventsEmpty"))}</p></section>`;
    }
    const rows = evts.map((e) => {
      let icon, main, sub = "";
      const teamName = e.teamSide === "home" ? summary.home.shortName : summary.away.shortName;
      const dotColor = e.teamSide === "home" ? "#00F0FF" : "#EC4899";
      if (e.kind === "goal") {
        const scorer = e.participants[0] || e.shortText || "Goal";
        const assist = e.participants[1];
        icon = BALL_ICON;
        main = `<span class="text-white font-semibold">${esc(scorer)}</span>${assist ? ` <span class="text-slate-400 text-xs">${esc(t("detail.goalAssist", { name: assist }))}</span>` : ""}${e.penalty ? ` <span class="text-[10px] font-display text-slate-400 border border-white/15 rounded px-1 py-px">${esc(t("detail.penalty"))}</span>` : ""}${e.ownGoal ? ` <span class="text-[10px] font-display text-amber-300 border border-amber-300/30 rounded px-1 py-px">${esc(t("detail.ownGoal"))}</span>` : ""}`;
        sub = e.text;
      } else if (e.kind === "yellow" || e.kind === "red") {
        icon = cardIcon(e.kind);
        main = `<span class="text-white font-medium">${esc(e.participants[0] || e.shortText)}</span> <span class="text-slate-400 text-xs">${e.kind === "red" ? esc(t("detail.redCard")) : esc(t("detail.yellowCard"))} · ${esc(teamName)}</span>`;
        sub = e.text;
      } else if (e.kind === "sub") {
        icon = SUB_ICON;
        main = e.participants.length >= 2
          ? `<span class="text-white font-medium">${esc(e.participants[0])}</span> <span class="text-slate-400 text-xs">${esc(t("detail.subFor", { name: e.participants[1] }))} · ${esc(teamName)}</span>`
          : `<span class="text-white font-medium">${esc(e.shortText || "Substitution")}</span>`;
        sub = e.text;
      } else {
        icon = VAR_BADGE;
        main = `<span class="text-white font-medium">${esc(e.shortText || t("detail.varDecision"))}</span>`;
        sub = e.text;
      }
      return `<li class="flex gap-3 py-2.5 border-b border-white/[0.05] last:border-b-0" style="border-left:3px solid transparent">
        <span class="pp-event-minute shrink-0 inline-block min-w-[46px] text-center rounded-full border border-white/12 bg-white/[0.05] px-2 py-0.5 font-display font-bold text-xs ${e.kind === "goal" ? "text-[#10B981]" : "text-[#00F0FF]"}">${esc(e.minute || "—")}</span>
        <span class="shrink-0 w-6 grid place-items-center" style="border-left:2px solid ${dotColor}55;padding-left:10px">${icon}</span>
        <span class="min-w-0"><span class="block text-sm leading-snug">${main}</span>${sub && e.kind !== "sub" ? `<span class="block text-xs text-slate-500 mt-0.5 leading-relaxed">${esc(sub)}</span>` : ""}</span>
      </li>`;
    }).join("");
    return `<section class="glass rounded-2xl p-4 sm:p-5 pp-enter" aria-label="Match events timeline">
      <h2 class="font-display font-bold text-white tracking-wide mb-2">${esc(t("detail.events"))}</h2>
      <ol class="list-none">${rows}</ol>
    </section>`;
  }

  function formHtml() {
    const entries = summary.form;
    if (!entries.length) {
      return `<section class="glass rounded-2xl p-5 pp-enter h-full"><h2 class="font-display font-bold text-white tracking-wide">${esc(t("detail.form"))}</h2><p class="text-sm text-slate-400 mt-2">${esc(t("detail.formEmpty"))}</p></section>`;
    }
    const chip = (r) => `<span class="w-6 h-6 grid place-items-center rounded-full font-display text-[11px] font-bold ${r === "W" ? "bg-[#10B981] text-[#04121A]" : r === "L" ? "bg-[#FF2E63] text-white" : "bg-white/15 text-slate-200"}">${esc(r || "?")}</span>`;
    const blocks = entries.map((f) => {
      const team = String(f.teamId) === String(summary.home.id) ? summary.home : String(f.teamId) === String(summary.away.id) ? summary.away : null;
      const rows = f.results.map((r) => `
        <li class="flex items-center gap-2.5 py-1.5 border-b border-white/[0.04] last:border-b-0">
          ${chip(r.result)}
          ${r.eventId ? `<a href="#match/${esc(leagueSlug)}/${esc(r.eventId)}" class="text-sm text-slate-200 hover:text-[#00F0FF] transition truncate">${esc(r.atVs === "@" ? t("common.at") : t("common.vs"))} ${esc(r.opponent)}</a>` : `<span class="text-sm text-slate-200 truncate">${esc(r.atVs === "@" ? t("common.at") : t("common.vs"))} ${esc(r.opponent)}</span>`}
          <span class="ml-auto font-display text-sm text-white shrink-0">${esc(r.score)}</span>
          <span class="text-[10px] text-slate-500 shrink-0 hidden sm:inline">${esc(formatDateLabel(localYYYYMMDDOfISO(r.dateISO) || ""))}</span>
        </li>`).join("");
      return `<div>
        <div class="flex items-center gap-2 pb-2 border-b border-white/[0.08]">
          ${team?.logo ? `<img src="${esc(team.logo)}" alt="" class="w-7 h-7 object-contain" loading="lazy" decoding="async" onerror="this.remove()">` : ""}
          <h3 class="font-display font-bold text-white truncate">${esc(f.teamName)}</h3>
          <span class="ml-auto flex gap-1 shrink-0">${f.results.map((r) => chip(r.result)).join("")}</span>
        </div>
        <ol class="list-none mt-1">${rows}</ol>
      </div>`;
    }).join("");
    return `<section class="glass rounded-2xl p-4 sm:p-5 pp-enter h-full" aria-label="Recent form">
      <h2 class="font-display font-bold text-white tracking-wide mb-4">${esc(t("detail.form"))}</h2>
      <div class="space-y-6">${blocks}</div>
    </section>`;
  }

  function h2hHtml() {
    const h = summary.h2h;
    if (!h) {
      return `<section class="glass rounded-2xl p-5 pp-enter h-full"><h2 class="font-display font-bold text-white tracking-wide">${esc(t("detail.h2h"))}</h2><p class="text-sm text-slate-400 mt-2">${esc(t("detail.h2hEmpty"))}</p></section>`;
    }
    const rows = h.games.map((g) => `
      <li><a href="#match/${esc(leagueSlug)}/${esc(g.id)}" class="pp-match-row grid grid-cols-[86px_1fr_auto_1fr] items-center gap-2 py-2.5 px-2 rounded-lg border-b border-white/[0.05]">
        <span class="text-[11px] text-slate-500 font-display">${esc(formatDateLabel(localYYYYMMDDOfISO(g.dateISO) || ""))}</span>
        <span class="text-right text-sm truncate ${g.home.winner ? "text-white font-semibold" : "text-slate-300"}">${esc(g.home.shortName || g.home.name)}</span>
        <span class="font-display font-bold text-sm ${g.home.winner || g.away.winner ? "text-white" : "text-slate-300"} min-w-[44px] text-center">${esc(g.home.score ?? "–")}<span class="text-slate-600 mx-1">–</span>${esc(g.away.score ?? "–")}</span>
        <span class="text-sm truncate ${g.away.winner ? "text-white font-semibold" : "text-slate-300"}">${esc(g.away.shortName || g.away.name)}</span>
      </a></li>`).join("");
    return `<section class="glass rounded-2xl p-4 sm:p-5 pp-enter h-full" aria-label="Head to head">
      <div class="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h2 class="font-display font-bold text-white tracking-wide">${esc(t("detail.h2h"))}</h2>
        ${h.summary ? `<span class="text-xs text-slate-400">${esc(h.summary)}</span>` : ""}
        ${h.seriesScore ? `<span class="ml-auto font-display font-bold text-[#00F0FF]">${esc(h.seriesScore)}</span>` : ""}
      </div>
      <ol class="list-none mt-2">${rows}</ol>
    </section>`;
  }

  function render() {
    if (!mounted) return;
    if (pitchCtl) { pitchCtl.destroy(); pitchCtl = null; }
    if (loading && !summary) {
      root.innerHTML = `<div class="space-y-3" aria-label="Loading match summary">
        <div class="glass rounded-2xl p-5"><div class="pp-skeleton h-5 w-52 rounded"></div><div class="pp-skeleton h-24 rounded-xl mt-4"></div></div>
        <div class="glass rounded-2xl p-5"><div class="pp-skeleton h-4 w-40 rounded"></div><div class="pp-skeleton h-64 rounded-xl mt-3"></div></div>
        <p class="text-sm text-slate-400 text-center">Loading match details…</p></div>`;
      return;
    }
    if (error || !summary) {
      root.innerHTML = `<div class="space-y-3">
        <a href="#matches" class="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-300 hover:text-white border border-white/12 rounded-xl px-3 py-2 hover:border-[#00F0FF]/40 transition"><span aria-hidden="true">←</span> Matches Hub</a>
        <div class="glass rounded-2xl px-5 py-10 text-center pp-enter">
          <p class="font-display font-bold text-white text-lg">Match details unavailable</p>
          <p class="text-sm text-slate-400 mt-1.5 max-w-md mx-auto">This match's details couldn't be loaded. Check your connection, then try again.</p>
          <button type="button" data-retry-summary class="mt-4 rounded-xl px-4 py-2 text-sm font-semibold text-[#04121a] bg-gradient-to-r from-[#00F0FF] to-[#10B981] hover:brightness-110 transition">Retry</button>
        </div></div>`;
      return;
    }
    if (!activeTab) activeTab = defaultTabFor(summary);
    root.innerHTML = `<div class="space-y-3.5">
      ${headerHtml()}
      ${tabsHtml()}
      ${panelHtml()}
    </div>`;
    const pitchEl = activeTab === "lineups" ? root.querySelector("#pp-pitch") : null;
    if (pitchEl) {
      pitchCtl = createPitch(pitchEl, {
        homeLineup: summary.homeLineup,
        awayLineup: summary.awayLineup,
        formation: summary.homeLineup.formation,
        events: summary.events,
        stats: summary.stats,
        leagueSlug,
        homeTeamId: summary.home.id,
        awayTeamId: summary.away.id,
        homeTeamName: summary.home.name,
        awayTeamName: summary.away.name,
        homeName: summary.home.shortName || summary.home.name,
        awayName: summary.away.shortName || summary.away.name,
        homeFormation: summary.homeLineup.formation,
        awayFormation: summary.awayLineup.formation,
      });
    }
    initPlayerAvatars(root);
  }

  function syncPulse() {
    if (pulseTimer) { clearInterval(pulseTimer); pulseTimer = null; }
    if (!mounted || summary?.status !== "live") return;
    pulseTimer = setInterval(() => {
      if (!mounted || document.visibilityState !== "visible") return;
      load(true, true);
    }, 60000);
  }

  async function load(bypass = false, keep = false) {
    const mySeq = ++seq;
    loading = true;
    if (!summary && !keep) render();
    try {
      const s = await getMatchSummary(leagueSlug, eventId, { bypassCache: bypass });
      if (!mounted || mySeq !== seq) return;
      summary = s;
      error = false;
      const registryMatch = {
        key: matchKey, id: summary.eventId, leagueSlug, leagueName: summary.leagueName, leagueShort: summary.leagueShort,
        accent: summary.accent, dateISO: summary.dateISO, name: `${summary.home.name} vs ${summary.away.name}`,
        venue: summary.venue.name, status: summary.status, statusDetail: summary.statusDetail,
        displayClock: summary.displayClock, period: null, home: summary.home, away: summary.away,
      };
      registerLoadedMatches([registryMatch]);
      window.dispatchEvent(new CustomEvent("pp:matches-updated", { detail: { matches: [registryMatch], source: "detail" } }));
    } catch {
      if (!mounted || mySeq !== seq) return;
      error = true;
      if (!summary) summary = null;
    }
    if (!mounted || mySeq !== seq) return;
    loading = false;
    render();
    syncPulse();
    window.dispatchEvent(new CustomEvent("pp:live-count", { detail: { count: summary?.status === "live" ? 1 : 0 } }));
  }

  function onRefresh() { load(true, true); }
  function onStarredChanged() {
    const btn = root.querySelector("[data-star-detail]");
    if (!btn) return;
    const starred = isStarred(matchKey);
    btn.setAttribute("aria-pressed", String(starred));
    btn.classList.toggle("pp-star-on", starred);
    btn.classList.toggle("text-slate-500", !starred);
  }
  const abort = new AbortController();
  window.addEventListener("pp:refresh", onRefresh);
  window.addEventListener("pp:starred-changed", onStarredChanged);

  root.addEventListener("click", (e) => {
    const tabBtn = e.target.closest("[data-detail-tab]");
    if (tabBtn) {
      const key = tabBtn.dataset.detailTab;
      if (DETAIL_TABS.some((tab) => tab.key === key) && key !== activeTab) {
        activeTab = key;
        render();
        root.querySelector(`[data-detail-tab="${key}"]`)?.focus();
      }
      return;
    }
    if (e.target.closest("[data-refresh-detail]")) { load(true, true); return; }
    if (e.target.closest("[data-retry-summary]")) { load(true); return; }
    if (e.target.closest("[data-star-detail]")) { toggleStar(matchKey); }
  }, { signal: abort.signal });

  render();
  load(false);

  return function unmount() {
    mounted = false;
    abort.abort();
    seq += 1;
    if (pulseTimer) { clearInterval(pulseTimer); pulseTimer = null; }
    if (pitchCtl) { pitchCtl.destroy(); pitchCtl = null; }
    window.removeEventListener("pp:refresh", onRefresh);
    window.removeEventListener("pp:starred-changed", onStarredChanged);
    window.dispatchEvent(new CustomEvent("pp:live-count", { detail: { count: 0 } }));
  };
}
