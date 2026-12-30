import {
  esc, formatDateLabel, formatLocalTime, getCurrentCoach, getMatchSummary, getStandings,
  localYYYYMMDDOfISO, registerLoadedMatches,
} from "../api.js";
import { isStarred, toggleStar, tryManualRefresh } from "../store.js";
import { createPitch } from "../components/svgPitch.js";
import { coachCardHtml, initPlayerAvatars, playerAvatarHtml } from "../components/playerAvatar.js";
import { leagueNameFor, t } from "../i18n.js";

const STAT_DEFS = [
  { key: "possessionPct", labelKey: "detail.possession", suffix: "%", decimals: 1 },
  { key: "totalShots", labelKey: "detail.shots" },
  { key: "shotsOnTarget", labelKey: "detail.shotsOnTarget" },
  { key: "wonCorners", labelKey: "detail.corners" },
  { key: "foulsCommitted", labelKey: "detail.fouls" },
  { key: "passPct", labelKey: "detail.passAccuracy", ratio: true, suffix: "%" },
];
const BALL_ICON = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#22C55E" stroke-width="1.8"><circle cx="12" cy="12" r="9"/><path d="M12 8l3 2.2-1.2 3.8h-3.6L9 10.2 12 8zm0 0V4m5.4 4.5l3.1-1" fill="rgba(34,197,94,0.25)"/></svg>';
function cardIcon(kind) {
  const fill = kind === "red" ? "#EF4444" : "#FBBF24";
  return `<svg width="15" height="18" viewBox="0 0 15 18"><rect x="1.5" y="1.5" width="12" height="15" rx="2" fill="${fill}" stroke="rgba(255,255,255,0.7)" stroke-width="1"/></svg>`;
}
const SUB_ICON = '<span class="inline-flex items-center gap-0.5 shrink-0" aria-label="Substitution"><svg width="10" height="15" viewBox="0 0 10 15" aria-hidden="true"><path d="M5 13V2.5M2.2 5.2L5 2.4l2.8 2.8" fill="none" stroke="#22C55E" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg><svg width="10" height="15" viewBox="0 0 10 15" aria-hidden="true"><path d="M5 2v10.5M2.2 9.8L5 12.6l2.8-2.8" fill="none" stroke="#EF4444" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg></span>';
const GOAL_ICON_WRAP = `<span class="w-7 h-7 grid place-items-center rounded-full border border-[#22C55E]/60 bg-[#22C55E]/10 shrink-0">${BALL_ICON}</span>`;
function cardReason(e) {
  const m = String(e.text || "").match(/shown (?:the )?(?:yellow|red) card(?: for (.+?))?\.?\s*$/i);
  if (!m || !m[1]) return "";
  const r = m[1].trim();
  return r ? r.charAt(0).toUpperCase() + r.slice(1) : "";
}
const VAR_BADGE = '<span class="text-[9px] font-display font-bold tracking-wider text-white bg-[#7C8DA6] rounded px-1.5 py-0.5">VAR</span>';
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

export function mountMatchDetail(root, leagueSlug, eventId, opts = {}) {
  // Compact = narrow container (desktop split-pane side preview): force the
  // vertical pitch and stack coach/lineup columns so names never truncate.
  // Full-page routes pass no opts and keep the wide landscape pitch >=768px.
  const isCompactPreview = opts.compact === true || opts.orientation === "vertical";
  let summary = null;
  let loading = true;
  let error = false;
  let mounted = true;
  let seq = 0;
  let pulseTimer = null;
  let pitchCtl = null;
  let activeTab = null; // null until first summary loads -> smart default below
  let coaches = { home: null, away: null };
  let coachSeq = 0;
  let miniEntries = null; // { home, away } standings entries once resolved
  let miniSeq = 0;
  let lineupTeamSide = "home"; // mobile bench switcher selection
  const matchKey = `${leagueSlug}:${eventId}`;
  const fmtGD = (v) => (v === null || v === undefined ? "—" : v > 0 ? `+${v}` : String(v));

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

  function liveMinuteInfo(s) {
    const raw = String(s.displayClock || s.statusDetail || "").trim();
    if (/^HT|half/i.test(raw)) return { label: "HT", progress: 0.5, half: t("matches.ringHt") };
    const plus = raw.match(/(\d+)\s*\+\s*(\d+)/);
    const plain = raw.match(/(\d+)/);
    let mins = null;
    if (plus) mins = Number(plus[1]) + Number(plus[2]) * 0.5;
    else if (plain) mins = Number(plain[1]);
    const half = Number(s.period) === 1 ? t("matches.ring1h") : Number(s.period) >= 2 ? t("matches.ring2h") : "";
    return {
      label: mins !== null ? raw.replace(/\s+/g, "") || `${mins}'` : "LIVE",
      progress: mins !== null ? Math.min(0.99, Math.max(0.04, mins / 95)) : 0.1,
      half,
    };
  }

  function liveRingHtml(s, size = 46) {
    const info = liveMinuteInfo(s);
    const r = 19, C = 2 * Math.PI * r;
    const dash = (C * info.progress).toFixed(1);
    const fontSize = info.label.length > 4 ? 8 : 10;
    return `<span class="inline-flex flex-col items-center gap-0.5 shrink-0" title="${esc(info.half)} ${esc(info.label)}">
      <svg width="${size}" height="${size}" viewBox="0 0 46 46" role="img" aria-label="${esc(info.label)} ${esc(info.half)}" class="pp-live-ring">
        <circle cx="23" cy="23" r="${r}" fill="none" stroke="rgba(255,255,255,0.12)" stroke-width="3.5"/>
        <circle cx="23" cy="23" r="${r}" fill="none" stroke="#22C55E" stroke-width="3.5" stroke-linecap="round" stroke-dasharray="${dash} ${C.toFixed(1)}" transform="rotate(-90 23 23)"/>
        <text x="23" y="26.5" text-anchor="middle" font-size="${fontSize}" font-weight="700" fill="#22C55E" style="font-family:'Chakra Petch',sans-serif">${esc(info.label)}</text>
      </svg>
      ${info.half ? `<span class="text-[9px] font-display font-semibold text-slate-500 leading-none">${esc(info.half)}</span>` : ""}
    </span>`;
  }

  function matchInfoHtml() {
    const s = summary;
    const venue = [s.venue.name, s.venue.city, s.venue.country].filter(Boolean).join(", ");
    const tournament = [leagueNameFor(s.leagueSlug), s.seasonName && s.seasonName !== leagueNameFor(s.leagueSlug) ? s.seasonName : ""].filter(Boolean).join(" · ");
    const rows = [
      { label: t("detail.tournament"), value: tournament || t("detail.notAvailable") },
      { label: t("detail.round"), value: s.roundInfo || t("detail.notAvailable") },
      { label: t("detail.venue"), value: venue || t("detail.notAvailable") },
    ];
    if (s.officials?.length) rows.push({ label: t("detail.referee"), value: s.officials.join(", ") });
    rows.push({ label: t("detail.dateTime"), value: `${formatDateLabel(localYYYYMMDDOfISO(s.dateISO) || "")} · <span class="pp-ltr">${esc(formatLocalTime(s.dateISO))}</span> ${esc(t("common.local"))}` });
    return `<section class="glass rounded-2xl p-4 sm:p-5 pp-enter" aria-label="${esc(t("detail.matchInfo"))}">
      <h2 class="font-display font-bold text-white tracking-wide">${esc(t("detail.matchInfo"))}</h2>
      <dl class="mt-2">${rows.map((r) => `<div class="grid grid-cols-[118px_1fr] sm:grid-cols-[170px_1fr] gap-3 py-2 border-b border-white/[0.05] last:border-b-0 items-baseline">
        <dt class="text-[10px] font-display uppercase tracking-[0.14em] text-slate-500">${esc(r.label)}</dt>
        <dd class="text-sm text-slate-100 min-w-0 break-words">${r.label === t("detail.dateTime") ? r.value : esc(r.value)}</dd>
      </div>`).join("")}</dl>
    </section>`;
  }

  function miniStandingsHtml() {
    const s = summary;
    const fallback = (team) => ({ rank: null, team, stats: { P: null, GD: null, Pts: null } });
    const entries = [
      miniEntries?.home || fallback(s.home),
      miniEntries?.away || fallback(s.away),
    ].sort((a, b) => (a.rank ?? 99) - (b.rank ?? 99));
    const num = (v) => `<td class="py-2 px-1.5 text-right font-display ${v === null || v === undefined ? "text-slate-600" : "text-slate-200"}">${esc(v ?? "—")}</td>`;
    const rows = entries.map((e) => `<tr class="border-b border-white/[0.05] last:border-b-0">
      <td class="py-2 pl-2 pr-1 font-display font-bold text-[#E5B84B] w-9">${e.rank !== null && e.rank !== undefined ? esc(e.rank) : "—"}</td>
      <td class="py-2 px-1.5"><span class="flex items-center gap-2 min-w-0">${e.team.logo ? `<img src="${esc(e.team.logo)}" alt="" loading="lazy" decoding="async" class="w-6 h-6 object-contain shrink-0">` : ""}<span class="truncate text-sm text-slate-100">${esc(e.team.shortName || e.team.name)}</span></span></td>
      ${num(e.stats?.P)}
      <td class="py-2 px-1.5 text-right font-display ${e.stats?.GD === null || e.stats?.GD === undefined ? "text-slate-600" : e.stats.GD > 0 ? "text-[#22C55E]" : e.stats.GD < 0 ? "text-[#EF4444]" : "text-slate-200"}">${esc(fmtGD(e.stats?.GD))}</td>
      <td class="py-2 px-1.5 text-right font-display font-bold text-white">${esc(e.stats?.Pts ?? "—")}</td>
    </tr>`).join("");
    return `<section class="glass rounded-2xl p-4 sm:p-5 pp-enter" aria-label="${esc(t("detail.miniStandings"))}">
      <h2 class="font-display font-bold text-white tracking-wide mb-1">${esc(t("detail.miniStandings"))}</h2>
      <div class="overflow-x-auto pp-scroll"><table class="w-full min-w-0 text-sm">
        <thead><tr class="border-b border-white/[0.08] text-[11px] uppercase tracking-wider text-slate-500 font-display">
          <th class="text-left py-2 pl-2 pr-1 font-medium">#</th><th class="text-left py-2 px-1.5 font-medium">${esc(t("standings.thTeam"))}</th>
          <th class="text-right py-2 px-1.5 font-medium">${esc(t("standings.thPL"))}</th><th class="text-right py-2 px-1.5 font-medium">${esc(t("standings.thGD"))}</th><th class="text-right py-2 px-1.5 font-medium">${esc(t("standings.thPTS"))}</th>
        </tr></thead>
        <tbody>${rows}</tbody>
      </table></div>
    </section>`;
  }

  function paintMiniStandings() {
    if (!mounted || !summary) return;
    root.querySelectorAll("[data-mini-standings-slot]").forEach((el) => { el.innerHTML = miniStandingsHtml(); });
  }

  async function loadMiniStandings() {
    const mySeq = ++miniSeq;
    if (!summary) return;
    try {
      const data = await getStandings(leagueSlug, null, {});
      if (!mounted || mySeq !== miniSeq || !summary) return;
      const flat = (data.groups || []).flatMap((g) => g.entries || []);
      const find = (teamId) => flat.find((e) => String(e.team?.id) === String(teamId)) || null;
      miniEntries = { home: find(summary.home.id), away: find(summary.away.id) };
    } catch {
      if (!mounted || mySeq !== miniSeq) return;
      miniEntries = { home: null, away: null };
    }
    paintMiniStandings();
  }

  function coachSlotHtml(side) {
    const team = side === "home" ? summary.home : summary.away;
    const coach = coaches?.[side];
    if (coach?.name) return coachCardHtml(coach, team.name, { label: t("detail.coach") });
    return `<div class="glass rounded-2xl p-4 flex items-center gap-4 pp-enter" aria-label="${esc(t("detail.coach"))} — ${esc(team.name)}">
      ${team.logo ? `<img src="${esc(team.logo)}" alt="" loading="lazy" decoding="async" class="w-12 h-12 object-contain shrink-0">` : `<span class="w-12 h-12 grid place-items-center font-display font-bold text-slate-500 shrink-0">${esc(team.abbr || "?")}</span>`}
      <div class="min-w-0">
        <span class="inline-block text-[10px] font-display font-bold tracking-[0.16em] text-[#1A1200] bg-amber-300 rounded px-1.5 py-0.5">${esc(t("detail.coach"))}</span>
        <p class="text-sm text-slate-400 mt-1.5 truncate">${esc(t("detail.coachNA"))}</p>
        <p class="text-[11px] text-slate-500 truncate">${esc(team.name)}</p>
      </div>
    </div>`;
  }

  function paintCoaches() {
    if (!mounted || !summary) return;
    root.querySelectorAll("[data-coach-slot]").forEach((el) => {
      el.innerHTML = coachSlotHtml(el.dataset.coachSlot);
    });
    initPlayerAvatars(root);
  }

  async function loadCoaches() {
    const mySeq = ++coachSeq;
    if (!summary) return;
    const resolveSide = async (side) => {
      const team = side === "home" ? summary.home : summary.away;
      const lineup = side === "home" ? summary.homeLineup : summary.awayLineup;
      let coach = null;
      try { coach = await getCurrentCoach(team.name); } catch { coach = null; }
      if (!coach?.name && lineup?.coachName) coach = { name: lineup.coachName };
      return coach?.name ? coach : null;
    };
    const [home, away] = await Promise.all([resolveSide("home"), resolveSide("away")]);
    if (!mounted || mySeq !== coachSeq) return;
    coaches = { home, away };
    paintCoaches();
  }

  function possessionRingHtml(team, pct, accent) {
    const p = pct === null || pct === undefined || Number.isNaN(Number(pct)) ? 0 : Math.min(100, Math.max(0, Number(pct)));
    const r = 24, C = 2 * Math.PI * r;
    return `<span class="flex flex-col items-center gap-1 min-w-0">
      <span class="relative inline-block w-14 h-14 shrink-0" role="img" aria-label="${esc(team.shortName || team.name)} ${esc(Math.round(p))}%">
        <svg width="56" height="56" viewBox="0 0 56 56" class="block -rotate-90" aria-hidden="true">
          <circle cx="28" cy="28" r="${r}" fill="none" stroke="rgba(255,255,255,0.10)" stroke-width="4"/>
          <circle cx="28" cy="28" r="${r}" fill="none" stroke="${accent}" stroke-width="4" stroke-linecap="round" stroke-dasharray="${(C * p / 100).toFixed(1)} ${C.toFixed(1)}"/>
        </svg>
        <span class="absolute inset-0 grid place-items-center">${team.logo ? `<img src="${esc(team.logo)}" alt="" loading="lazy" decoding="async" class="w-9 h-9 object-contain">` : `<span class="font-display font-bold text-slate-400 text-sm">${esc(team.abbr || "?")}</span>`}</span>
      </span>
      <span class="text-[11px] font-display font-semibold truncate max-w-[90px]" style="color:${accent}">${esc(team.shortName || team.name)}</span>
      <span class="pp-ltr text-[11px] font-display text-slate-400 leading-none">${esc(Math.round(p))}%</span>
    </span>`;
  }

  function subInfoFor(p) {
    if (!summary) return null;
    const key = (s) => String(s || "").trim().toLowerCase();
    const names = new Set([key(p.name), key(p.shortName)].filter(Boolean));
    for (const e of summary.events || []) {
      if (e.kind !== "sub") continue;
      const inn = e.participants?.[0] || "", out = e.participants?.[1] || "";
      if (names.has(key(inn))) return { type: "in", minute: e.minute || "", other: out || p.replacedName || "" };
      if (names.has(key(out))) return { type: "out", minute: e.minute || "", other: inn || p.replacementName || "" };
    }
    return null;
  }

  function teamLinkHtml(team, side) {
    const inner = `
      ${team.logo ? `<img src="${esc(team.logo)}" alt="" class="w-16 h-16 sm:w-20 sm:h-20 object-contain mx-auto" loading="lazy" decoding="async">` : `<span class="w-16 h-16 sm:w-20 sm:h-20 mx-auto grid place-items-center font-display font-bold text-2xl text-slate-500">${esc(team.abbr || "?")}</span>`}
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
    if (s.status === "live") statusChip = `<span class="flex items-center gap-1.5 text-xs font-display font-bold text-[#EF4444] border border-[#EF4444]/45 rounded-full px-2.5 py-1"><span class="live-dot w-1.5 h-1.5 rounded-full"></span>${esc(s.displayClock || s.statusDetail || "LIVE")}</span>`;
    else if (s.status === "finished") statusChip = `<span class="text-xs font-display font-bold text-[#22C55E] border border-[#22C55E]/40 rounded-full px-2.5 py-1">${esc(s.statusDetail || "FT")}</span>`;
    else statusChip = `<span class="text-xs font-display font-semibold text-slate-200 border border-white/15 rounded-full px-2.5 py-1"><span class="pp-ltr">${esc(formatLocalTime(s.dateISO))}</span> ${esc(t("detail.kickoff"))}</span>`;
    const center = s.status === "upcoming"
      ? `<span class="font-display font-bold text-2xl sm:text-3xl text-slate-500">${esc(t("common.vs"))}</span><span class="block text-[11px] text-slate-500 mt-1">${esc(formatDateLabel(localYYYYMMDDOfISO(s.dateISO) || ""))}</span>`
      : `<span class="pp-ltr inline-block font-display font-bold text-4xl sm:text-6xl ${s.status === "live" ? "text-[#EF4444]" : "text-white"}">${esc(s.home.score ?? 0)}<span class="text-slate-600 mx-1.5 sm:mx-2.5">–</span>${esc(s.away.score ?? 0)}</span>`;
    const meta = [
      s.venue.name ? `${esc(s.venue.name)}${s.venue.city ? `, ${esc(s.venue.city)}` : ""}${s.venue.country ? `, ${esc(s.venue.country)}` : ""}` : "",
      s.attendance ? esc(t("detail.attendance", { n: Number(s.attendance).toLocaleString() })) : "",
      esc(t("detail.kickoffLine", { date: formatDateLabel(localYYYYMMDDOfISO(s.dateISO) || ""), time: formatLocalTime(s.dateISO) })),
      s.officials.length ? `${esc(t("detail.referee"))}: ${s.officials.map(esc).join(", ")}` : esc(t("detail.refereeNA")),
    ].filter(Boolean).join('<span class="text-slate-600 mx-2">·</span>');
    return `<section class="glass rounded-2xl px-4 sm:px-6 pt-4 pb-5 pp-enter" aria-label="Scoreboard">
      <div class="flex flex-wrap items-center gap-2">
        <a href="#matches" class="flex items-center gap-1.5 text-sm font-semibold text-slate-300 hover:text-white border border-white/12 rounded-xl px-3 py-2 hover:border-[#E5B84B]/40 transition"><span aria-hidden="true">←</span> ${esc(t("detail.backHub"))}</a>
        <span class="text-[11px] font-display font-bold px-2 py-1 rounded-full border shrink-0" style="color:${s.accent};border-color:${s.accent}55">${esc(leagueNameFor(s.leagueSlug))}</span>
        ${statusChip}
        ${s.status === "live" ? liveRingHtml(s) : ""}
        <span class="ml-auto flex items-center gap-2">
          <button type="button" data-star-detail aria-pressed="${starred}" aria-label="${starred ? "Unstar match" : "Star match"}" title="${starred ? "Starred — tap to remove" : "Star this match"}" class="w-9 h-9 grid place-items-center rounded-xl border border-white/12 text-lg leading-none transition hover:bg-white/[0.06] ${starred ? "pp-star-on" : "text-slate-500"}">★</button>
          <button type="button" data-refresh-detail class="flex items-center gap-2 rounded-xl px-3 py-2 text-sm font-semibold text-[#14161C] bg-gradient-to-r from-[#E5B84B] to-[#F0C965] hover:brightness-110 transition" title="${esc(t("header.refresh"))}">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M20 12a8 8 0 11-2.3-5.6M20 3v5h-5"/></svg>
            <span class="hidden sm:inline">${esc(t("header.refresh"))}</span>
          </button>
        </span>
      </div>
      <div class="grid grid-cols-[1fr_auto_1fr] items-center gap-2 sm:gap-6 mt-5">
        <div class="text-center min-w-0">${teamLinkHtml(s.home, "home")}</div>
        <div class="text-center min-w-[92px] sm:min-w-[180px]">${center}${s.status === "live" ? `<span class="block text-[11px] font-display text-[#EF4444] mt-1.5 tracking-wide">${esc(t("detail.liveNow"))}</span>` : ""}</div>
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
        <span class="text-right font-display font-bold text-[#E5B84B]">${esc(fmtStat(hv, def))}</span>
        <span class="flex justify-end h-2 rounded-full bg-white/[0.06] overflow-hidden"><span class="pp-bar pp-bar-home block" style="width:${hpct.toFixed(1)}%"></span></span>
        <span class="text-center text-[11px] sm:text-xs font-display uppercase tracking-wider text-slate-400">${esc(t(def.labelKey))}</span>
        <span class="flex h-2 rounded-full bg-white/[0.06] overflow-hidden"><span class="pp-bar pp-bar-away block" style="width:${apct.toFixed(1)}%"></span></span>
        <span class="font-display font-bold text-[#93A5BB]">${esc(fmtStat(av, def))}</span>
      </div>`;
    }).join("");
    const possRow = rows.find((r) => r.def.key === "possessionPct");
    const possHome = possRow ? (possRow.hv <= 1 ? possRow.hv * 100 : possRow.hv) : null;
    const possAway = possRow ? (possRow.av <= 1 ? possRow.av * 100 : possRow.av) : null;
    return `<section class="glass rounded-2xl p-4 sm:p-5 pp-enter" aria-label="Team statistics">
      <div class="flex items-center justify-between gap-3">
        <h2 class="font-display font-bold text-white tracking-wide">${esc(t("detail.stats"))}</h2>
        <span class="text-xs font-display"><span class="text-[#E5B84B] font-semibold">${esc(summary.home.shortName || summary.home.abbr)}</span><span class="text-slate-600 mx-1.5">${esc(t("common.vs"))}</span><span class="text-[#93A5BB] font-semibold">${esc(summary.away.shortName || summary.away.abbr)}</span></span>
      </div>
      <div class="flex items-start justify-around gap-2 py-4 border-b border-white/[0.06]" aria-label="${esc(t("detail.possession"))}">
        ${possessionRingHtml(summary.home, possHome, "#E5B84B")}
        <span class="text-center pt-5 min-w-0">
          <span class="block text-[10px] font-display uppercase tracking-[0.16em] text-slate-500">${esc(t("detail.possession"))}</span>
          <span class="pp-ltr block font-display font-bold text-lg text-white mt-1">${possHome !== null && possAway !== null ? `${esc(Math.round(possHome))}% · ${esc(Math.round(possAway))}%` : "—"}</span>
        </span>
        ${possessionRingHtml(summary.away, possAway, "#93A5BB")}
      </div>
      <div class="mt-3">${body}</div>
    </section>`;
  }

  function lineupColumn(team, lineup, side, opts = {}) {
    const includeStarters = opts.includeStarters !== false;
    const accent = side === "home" ? "#E5B84B" : "#93A5BB";
    const playerRow = (p, isBench) => {
      const sub = subInfoFor(p);
      const subBadge = sub
        ? (sub.type === "in"
          ? `<span class="ml-auto shrink-0 flex items-center gap-1.5 min-w-0"><span class="text-[#22C55E] font-display font-bold text-sm leading-none" aria-label="Substitute on">↑${sub.minute ? `<span class="pp-ltr text-[10px]">${esc(sub.minute)}</span>` : ""}</span>${sub.other ? `<span class="text-[11px] text-slate-400 truncate max-w-[150px]">${esc(t("detail.subOutFor", { name: sub.other }))}</span>` : ""}</span>`
          : `<span class="ml-auto shrink-0 flex items-center gap-1.5 min-w-0"><span class="text-[#EF4444] font-display font-bold text-sm leading-none" aria-label="Substitute off">↓${sub.minute ? `<span class="pp-ltr text-[10px]">${esc(sub.minute)}</span>` : ""}</span>${sub.other ? `<span class="text-[11px] text-slate-400 truncate max-w-[150px]">${esc(t("detail.subInFor", { name: sub.other }))}</span>` : ""}</span>`)
        : (p.subbedOut
          ? `<span class="ml-auto text-[9px] font-display font-bold text-[#EF4444] border border-[#EF4444]/40 rounded px-1 py-px shrink-0">${esc(t("detail.off"))}</span>`
          : p.subbedIn && isBench
            ? `<span class="ml-auto text-[9px] font-display font-bold text-[#22C55E] border border-[#22C55E]/40 rounded px-1 py-px shrink-0">${esc(t("detail.on"))}</span>`
            : "");
      return `
      <li>
        <a href="#player/${esc(leagueSlug)}/${esc(team.id)}/${esc(p.id)}" class="flex items-center gap-2.5 py-1.5 px-1.5 -mx-1.5 rounded-lg border-b border-white/[0.04] last:border-b-0 cursor-pointer hover:bg-white/[0.05] transition ${isBench ? "opacity-90" : ""}" aria-label="${esc(p.name)} profile">
          ${playerAvatarHtml(p, { sizeClass: "w-9 h-9", textClass: "text-[11px]", teamName: team.name || "" })}
          ${p.jersey !== "" && p.jersey != null ? `<span class="text-[11px] font-display text-slate-500 shrink-0">#${esc(p.jersey)}</span>` : ""}
          <span class="text-sm ${isBench ? "text-slate-200" : "text-white"} truncate min-w-0">${esc(p.name)}${p.captain ? " (c)" : ""}</span>
          ${subBadge}
          ${!subBadge && (p.posAbbr || p.position) ? `<span class="ml-auto text-[10px] font-display text-slate-500 shrink-0">${esc(p.posAbbr || p.position)}</span>` : ""}
        </a>
      </li>`;
    };
    const starters = lineup?.starters || [];
    const bench = lineup?.bench || [];
    return `<div class="min-w-0">
      <div class="flex items-center gap-2.5 pb-2 border-b border-white/[0.08]">
        ${team.logo ? `<img src="${esc(team.logo)}" alt="" class="w-8 h-8 object-contain" loading="lazy" decoding="async">` : ""}
        <h3 class="font-display font-bold text-white truncate">${esc(team.name)}</h3>
        ${lineup?.formation ? `<span class="ml-auto text-[11px] font-display font-bold rounded px-1.5 py-0.5 shrink-0" style="color:${accent};border:1px solid ${accent}55">${esc(lineup.formation)}</span>` : ""}
      </div>
      ${includeStarters ? (starters.length ? `<p class="text-[10px] font-display uppercase tracking-[0.14em] text-slate-500 mt-3 mb-1">${esc(t("detail.startingXI"))}</p><ol class="list-none">${starters.map((p) => playerRow(p, false)).join("")}</ol>` : `<p class="text-sm text-slate-500 py-3">${esc(t("detail.startingNotPublished"))}</p>`) : ""}
      ${bench.length ? `<p class="text-[10px] font-display uppercase tracking-[0.14em] text-slate-500 mt-3 mb-1">${esc(t("detail.substitutes"))}</p><ol class="list-none">${bench.map((p) => playerRow(p, true)).join("")}</ol>` : (includeStarters ? "" : `<p class="text-sm text-slate-500 py-3">${esc(t("detail.substitutes"))}: ${esc(t("detail.notAvailable"))}</p>`)}
    </div>`;
  }

  function lineupSwitcherHtml(forceVisible = false) {
    const btn = (side) => {
      const team = side === "home" ? summary.home : summary.away;
      const active = lineupTeamSide === side;
      return `<button type="button" data-lineup-team="${side}" aria-pressed="${active}" class="flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-medium border transition min-w-0 ${active ? "bg-[#E5B84B] border-[#E5B84B] text-[#14161C] font-semibold" : "border-white/10 text-slate-300 hover:border-white/35 hover:text-white"}">
        ${team.logo ? `<img src="${esc(team.logo)}" alt="" loading="lazy" decoding="async" class="w-5 h-5 object-contain shrink-0">` : ""}
        <span class="truncate">${esc(team.shortName || team.abbr || team.name)}</span>
      </button>`;
    };
    return `<div class="${forceVisible ? "" : "md:hidden"} flex justify-center mb-4" role="group" aria-label="${esc(t("detail.lineups"))}">
      <div class="inline-flex items-center gap-1.5 rounded-full border border-white/12 bg-white/[0.03] p-1 max-w-full">${btn("home")}${btn("away")}</div>
    </div>`;
  }

  function lineupsHtml() {
    const hasAny = summary.homeLineup.starters.length || summary.awayLineup.starters.length;
    if (!hasAny) {
      return `<section class="glass rounded-2xl p-5 pp-enter"><h2 class="font-display font-bold text-white tracking-wide">${esc(t("detail.lineups"))}</h2><p class="text-sm text-slate-400 mt-2">${esc(t("detail.lineupsEmpty"))}</p><div class="${isCompactPreview ? "grid gap-4 mt-4" : "grid md:grid-cols-2 gap-4 mt-4"}"><div data-coach-slot="home">${coachSlotHtml("home")}</div><div data-coach-slot="away">${coachSlotHtml("away")}</div></div></section>`;
    }
    const teamPanel = (side, { includeStarters = false, mobileOnly = true } = {}) => {
      const team = side === "home" ? summary.home : summary.away;
      const lineup = side === "home" ? summary.homeLineup : summary.awayLineup;
      return `<div class="${mobileOnly ? "md:hidden" : ""} ${lineupTeamSide === side ? "" : "hidden"}" data-lineup-panel="${side}">
        <div data-coach-slot="${side}">${coachSlotHtml(side)}</div>
        <div class="mt-4">${lineupColumn(team, lineup, side, { includeStarters })}</div>
      </div>`;
    };
    // Narrow split-pane preview: vertical pitch (above, both teams) followed
    // by the crest switcher showing ONLY the selected team's coach + XI +
    // bench — no stacked duplicate columns. Full-page desktop keeps both
    // teams side-by-side below; mobile keeps its bench-only switcher panel.
    if (isCompactPreview) {
      return `<section class="glass rounded-2xl p-4 sm:p-5 pp-enter" aria-label="Official lineups">
        <h2 class="font-display font-bold text-white tracking-wide mb-4">${esc(t("detail.lineups"))}</h2>
        ${lineupSwitcherHtml(true)}
        ${teamPanel("home", { includeStarters: true, mobileOnly: false })}
        ${teamPanel("away", { includeStarters: true, mobileOnly: false })}
      </section>`;
    }
    return `<section class="glass rounded-2xl p-4 sm:p-5 pp-enter" aria-label="Official lineups">
      <h2 class="font-display font-bold text-white tracking-wide mb-4">${esc(t("detail.lineups"))}</h2>
      ${lineupSwitcherHtml()}
      <div class="hidden md:grid md:grid-cols-2 gap-4 mb-5">
        <div data-coach-slot="home">${coachSlotHtml("home")}</div>
        <div data-coach-slot="away">${coachSlotHtml("away")}</div>
      </div>
      ${teamPanel("home")}
      ${teamPanel("away")}
      <div class="hidden md:grid md:grid-cols-2 gap-6 md:gap-8">${lineupColumn(summary.home, summary.homeLineup, "home")}${lineupColumn(summary.away, summary.awayLineup, "away")}</div>
    </section>`;
  }

  function timelineHtml() {
    // Centered split timeline (FotMob/Yalla Shoot style): home content on the
    // start side, away on the end side, uniform circular minute badges in the
    // center column over a subtle vertical divider. ESPN summary events
    // arrive chronological (minute asc); live matches display newest-first
    // (the whole scored sequence, dividers included, is reversed).
    if (!summary.events.length) {
      return `<section class="glass rounded-2xl p-5 pp-enter"><h2 class="font-display font-bold text-white tracking-wide">${esc(t("detail.events"))}</h2><p class="text-sm text-slate-400 mt-2">${esc(summary.status === "upcoming" ? t("detail.eventsEmptyUpcoming") : t("detail.eventsEmpty"))}</p></section>`;
    }
    const isSecondHalf = (e) => (e.period !== null && e.period !== undefined ? e.period >= 2 : (e.minuteValue || 0) > 2700);
    // Build the chronological sequence with running score (own goals credit
    // the opposing team) and HT/FT divider markers.
    const items = [];
    let hs = 0, as = 0, htInserted = false;
    for (const e of summary.events) {
      if (isSecondHalf(e) && !htInserted) { items.push({ type: "ht", label: "HT", home: hs, away: as }); htInserted = true; }
      if (e.kind === "goal") {
        const creditHome = e.ownGoal ? e.teamSide !== "home" : e.teamSide === "home";
        if (creditHome) hs += 1; else as += 1;
      }
      items.push({ type: "event", e });
    }
    if (summary.status === "finished") items.push({ type: "ft", label: "FT", home: hs, away: as });
    const display = summary.status === "live" ? [...items].reverse() : items;

    const eventContent = (e) => {
      if (e.kind === "goal") {
        const scorer = e.participants[0] || e.shortText || "Goal";
        const assist = e.participants[1];
        return `${GOAL_ICON_WRAP}<span class="min-w-0">
          <span class="block text-sm font-bold text-white leading-tight">${esc(scorer)}${e.penalty ? ` <span class="text-[9px] font-display font-bold text-slate-400 border border-white/15 rounded px-1 py-px align-middle">${esc(t("detail.penalty"))}</span>` : ""}${e.ownGoal ? ` <span class="text-[9px] font-display font-bold text-amber-300 border border-amber-300/30 rounded px-1 py-px align-middle">${esc(t("detail.ownGoal"))}</span>` : ""}</span>
          ${assist ? `<span class="block text-xs text-slate-400 leading-tight mt-0.5 truncate">${esc(t("detail.goalAssist", { name: assist }))}</span>` : ""}
        </span>`;
      }
      if (e.kind === "sub") {
        if (e.participants.length >= 2) {
          return `${SUB_ICON}<span class="min-w-0">
            <span class="block text-sm font-bold text-[#22C55E] leading-tight truncate">${esc(e.participants[0])}</span>
            <span class="block text-sm font-semibold text-[#EF4444] leading-tight truncate">${esc(e.participants[1])}</span>
          </span>`;
        }
        return `${SUB_ICON}<span class="min-w-0"><span class="block text-sm font-semibold text-white leading-tight">${esc(e.shortText || "Substitution")}</span></span>`;
      }
      if (e.kind === "yellow" || e.kind === "red") {
        const reason = cardReason(e);
        return `<span class="shrink-0 grid place-items-center">${cardIcon(e.kind)}</span><span class="min-w-0">
          <span class="block text-sm font-bold text-white leading-tight">${esc(e.participants[0] || e.shortText)}</span>
          ${reason ? `<span class="block text-xs text-slate-400 leading-tight mt-0.5">${esc(reason)}</span>` : ""}
        </span>`;
      }
      return `${VAR_BADGE}<span class="min-w-0"><span class="block text-sm font-medium text-white leading-tight">${esc(e.shortText || t("detail.varDecision"))}</span></span>`;
    };

    const dividerRow = (it) => `<li class="relative flex items-center gap-3 py-2" aria-label="${esc(it.label)} ${it.home} – ${it.away}">
      <span class="flex-1 h-px bg-white/[0.10]" aria-hidden="true"></span>
      <span class="relative z-10 rounded-full border px-3 py-1 font-display font-bold text-[11px] shrink-0 ${it.type === "ft" ? "border-[#22C55E]/60 text-[#22C55E]" : "border-white/15 text-slate-300"}" style="background:var(--pp-card)"><span class="pp-ltr">${esc(it.label)} ${esc(it.home)} – ${esc(it.away)}</span></span>
      <span class="flex-1 h-px bg-white/[0.10]" aria-hidden="true"></span>
    </li>`;

    const rows = display.map((it) => {
      if (it.type !== "event") return dividerRow(it);
      const e = it.e;
      const isHome = e.teamSide === "home";
      const isGoal = e.kind === "goal";
      return `<li class="relative grid grid-cols-[1fr_auto_1fr] items-center gap-2 sm:gap-3 py-2">
        <span class="absolute left-1/2 top-0 bottom-0 w-px -translate-x-1/2 bg-white/[0.08]" aria-hidden="true"></span>
        <div class="flex items-center gap-2 justify-end text-end min-w-0">${isHome ? eventContent(e) : ""}</div>
        <span class="pp-event-minute relative z-10 w-9 h-9 rounded-full grid place-items-center border shrink-0 ${isGoal ? "border-[#22C55E] text-[#22C55E]" : "border-white/15 text-[#E5B84B]"}" style="background:var(--pp-card);${isGoal ? "box-shadow:0 0 0 3px rgba(34,197,94,0.15);" : ""}"><span class="pp-ltr font-display font-bold text-[11px] leading-none">${esc(e.minute || "—")}</span></span>
        <div class="flex items-center gap-2 justify-start text-start min-w-0">${isHome ? "" : eventContent(e)}</div>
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
    const chip = (r) => `<span class="w-6 h-6 grid place-items-center rounded-full font-display text-[11px] font-bold ${r === "W" ? "bg-[#22C55E] text-[#14161C]" : r === "L" ? "bg-[#EF4444] text-white" : "bg-white/15 text-slate-200"}">${esc(r || "?")}</span>`;
    const blocks = entries.map((f) => {
      const team = String(f.teamId) === String(summary.home.id) ? summary.home : String(f.teamId) === String(summary.away.id) ? summary.away : null;
      const rows = f.results.map((r) => `
        <li class="flex items-center gap-2.5 py-1.5 border-b border-white/[0.04] last:border-b-0">
          ${chip(r.result)}
          ${r.eventId ? `<a href="#match/${esc(leagueSlug)}/${esc(r.eventId)}" class="text-sm text-slate-200 hover:text-[#E5B84B] transition truncate">${esc(r.atVs === "@" ? t("common.at") : t("common.vs"))} ${esc(r.opponent)}</a>` : `<span class="text-sm text-slate-200 truncate">${esc(r.atVs === "@" ? t("common.at") : t("common.vs"))} ${esc(r.opponent)}</span>`}
          <span class="ml-auto font-display text-sm text-white shrink-0">${esc(r.score)}</span>
          <span class="text-[10px] text-slate-500 shrink-0 hidden sm:inline">${esc(formatDateLabel(localYYYYMMDDOfISO(r.dateISO) || ""))}</span>
        </li>`).join("");
      return `<div>
        <div class="flex items-center gap-2 pb-2 border-b border-white/[0.08]">
          ${team?.logo ? `<img src="${esc(team.logo)}" alt="" class="w-7 h-7 object-contain" loading="lazy" decoding="async">` : ""}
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
        ${h.seriesScore ? `<span class="ml-auto font-display font-bold text-[#E5B84B]">${esc(h.seriesScore)}</span>` : ""}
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
        <a href="#matches" class="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-300 hover:text-white border border-white/12 rounded-xl px-3 py-2 hover:border-[#E5B84B]/40 transition"><span aria-hidden="true">←</span> Matches Hub</a>
        <div class="glass rounded-2xl px-5 py-10 text-center pp-enter">
          <p class="font-display font-bold text-white text-lg">Match details unavailable</p>
          <p class="text-sm text-slate-400 mt-1.5 max-w-md mx-auto">This match's details couldn't be loaded. Check your connection, then try again.</p>
          <button type="button" data-retry-summary class="mt-4 rounded-xl px-4 py-2 text-sm font-semibold text-[#14161C] bg-gradient-to-r from-[#E5B84B] to-[#F0C965] hover:brightness-110 transition">Retry</button>
        </div></div>`;
      return;
    }
    if (!activeTab) activeTab = defaultTabFor(summary);
    root.innerHTML = `<div class="space-y-3.5">
      ${headerHtml()}
      ${matchInfoHtml()}
      <div data-mini-standings-slot>${miniStandingsHtml()}</div>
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
        orientation: opts.orientation || (isCompactPreview ? "vertical" : undefined),
        compact: isCompactPreview,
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
      loadCoaches();
      loadMiniStandings();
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
    const lineupBtn = e.target.closest("[data-lineup-team]");
    if (lineupBtn) {
      const side = lineupBtn.dataset.lineupTeam;
      if (side === "home" || side === "away") {
        lineupTeamSide = side;
        root.querySelectorAll("[data-lineup-team]").forEach((b) => {
          const on = b.dataset.lineupTeam === side;
          b.setAttribute("aria-pressed", String(on));
          b.classList.toggle("bg-[#E5B84B]", on);
          b.classList.toggle("border-[#E5B84B]", on);
          b.classList.toggle("text-[#14161C]", on);
          b.classList.toggle("font-semibold", on);
          b.classList.toggle("border-white/10", !on);
          b.classList.toggle("text-slate-300", !on);
        });
        root.querySelectorAll("[data-lineup-panel]").forEach((p) => {
          p.classList.toggle("hidden", p.dataset.lineupPanel !== side);
        });
      }
      return;
    }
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
    if (e.target.closest("[data-refresh-detail]")) { if (tryManualRefresh()) load(true, true); return; }
    if (e.target.closest("[data-retry-summary]")) { load(true); return; }
    if (e.target.closest("[data-star-detail]")) { toggleStar(matchKey); }
  }, { signal: abort.signal });

  render();
  load(false);

  return function unmount() {
    mounted = false;
    abort.abort();
    seq += 1;
    coachSeq += 1;
    miniSeq += 1;
    if (pulseTimer) { clearInterval(pulseTimer); pulseTimer = null; }
    if (pitchCtl) { pitchCtl.destroy(); pitchCtl = null; }
    window.removeEventListener("pp:refresh", onRefresh);
    window.removeEventListener("pp:starred-changed", onStarredChanged);
    window.dispatchEvent(new CustomEvent("pp:live-count", { detail: { count: 0 } }));
  };
}
