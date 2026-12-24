import {
  addDays, esc, formatDateLabel, formatLocalTime, getExactScoreboard, getStandings, getTeamRoster, getTeamSchedule,
  leagueBySlug, localYYYYMMDDOfISO, toYYYYMMDD,
} from "../api.js";
import { getFavoriteClub, setFavoriteClub } from "../store.js";
import { posGroup } from "../components/svgPitch.js";

const GROUPS = [
  { key: 0, label: "Goalkeepers", short: "GK" },
  { key: 1, label: "Defenders", short: "DEF" },
  { key: 2, label: "Midfielders", short: "MID" },
  { key: 3, label: "Forwards", short: "FWD" },
];
function groupOf(p) {
  const g = posGroup(p);
  return g >= 0 && g <= 3 ? g : 2;
}
const wdlBadge = (r) => `<span class="w-6 h-6 grid place-items-center rounded-full font-display text-[11px] font-bold shrink-0 ${r === "W" ? "bg-[#10B981] text-[#04121A]" : r === "L" ? "bg-[#FF2E63] text-white" : "bg-white/15 text-slate-200"}">${r}</span>`;

export function mountClub(root, leagueSlug, teamId) {
  let rosterData = null;
  let schedule = null;
  let upcomingExtra = [];
  let standingEntry = null;
  let loading = true;
  let activeTab = "roster";
  let mounted = true;
  let seq = 0;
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
      ? `<span class="font-display font-bold text-white">#${esc(standingEntry.rank)}</span> in ${esc(league.name)} · <span class="font-display font-bold text-white">${esc(standingEntry.stats.Pts ?? "—")}</span> pts`
      : `<span class="text-slate-500">League rank unavailable right now</span>`;
    return `<section class="glass rounded-2xl px-4 sm:px-6 py-5 pp-enter" aria-label="Club header">
      <div class="flex flex-wrap items-center gap-3">
        <a href="#matches" class="flex items-center gap-1.5 text-sm font-semibold text-slate-300 hover:text-white border border-white/12 rounded-xl px-3 py-2 hover:border-[#00F0FF]/40 transition"><span aria-hidden="true">←</span> Matches Hub</a>
        <span class="text-[11px] font-display font-bold px-2 py-1 rounded-full border shrink-0" style="color:${league.accent};border-color:${league.accent}55">${esc(league.name)}</span>
        <button type="button" data-fav-toggle aria-pressed="${favOn}" class="ml-auto flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition ${favOn ? "bg-[#FFC53D] text-[#1A1200] hover:brightness-110" : "text-[#04121a] bg-gradient-to-r from-[#00F0FF] to-[#8B5CF6] hover:brightness-110"}">
          <span aria-hidden="true">★</span>${favOn ? "My Club — tap to remove" : "Set as Favorite Club"}
        </button>
      </div>
      <div class="flex flex-wrap items-center gap-4 sm:gap-5 mt-5">
        ${team.logo ? `<img src="${esc(team.logo)}" alt="" class="w-20 h-20 sm:w-24 sm:h-24 object-contain shrink-0" onerror="this.remove()">` : `<span class="w-20 h-20 sm:w-24 sm:h-24 grid place-items-center font-display font-bold text-3xl text-slate-500 shrink-0">${esc(team.abbr || "?")}</span>`}
        <div class="min-w-0">
          <h2 class="font-display font-bold text-white text-2xl sm:text-3xl leading-tight">${esc(team.name)}</h2>
          <p class="text-sm text-slate-400 mt-1.5">${rankLine}</p>
          ${rosterData?.coach ? `<p class="text-sm text-slate-400 mt-0.5">Head Coach: <span class="text-slate-200 font-medium">${esc(rosterData.coach.name)}</span></p>` : ""}
        </div>
      </div>
    </section>`;
  }

  function tabsHtml() {
    const tabBtn = (key, label) => `<button type="button" role="tab" data-club-tab="${key}" aria-pressed="${activeTab === key}" class="rounded-full px-4 py-2 text-sm font-medium border transition ${activeTab === key ? "bg-[#00F0FF] border-[#00F0FF] text-[#04121a] font-semibold" : "border-white/12 text-slate-300 hover:border-white/35 hover:text-white"}">${label}</button>`;
    return `<div class="flex flex-wrap gap-2" role="tablist" aria-label="Club sections">${tabBtn("roster", "Live Squad Roster")}${tabBtn("fixtures", "Fixtures & Form")}</div>`;
  }

  function rosterHtml() {
    if (!rosterData) return `<section class="glass rounded-2xl p-5 pp-enter"><p class="text-sm text-slate-400">Squad roster unavailable right now — ESPN didn’t return a roster for this club.</p></section>`;
    const players = rosterData.players;
    if (!players.length) return `<section class="glass rounded-2xl p-5 pp-enter"><p class="text-sm text-slate-400">No squad players were returned by ESPN for this club yet.</p></section>`;
    const sections = GROUPS.map((g) => {
      const list = players.filter((p) => groupOf(p) === g.key);
      if (!list.length) return "";
      const rows = list.map((p) => `<li class="flex items-center gap-3 py-2 border-b border-white/[0.05] last:border-b-0">
        <span class="w-8 h-8 shrink-0 grid place-items-center rounded-full bg-white/[0.06] font-display text-[11px] font-bold text-[#00F0FF]">${esc(p.jersey !== "" && p.jersey != null ? p.jersey : (p.posAbbr || "–"))}</span>
        ${p.flag ? `<img src="${esc(p.flag)}" alt="${esc(p.nationality || "")}" title="${esc(p.nationality || "")}" class="w-5 h-5 object-contain shrink-0" loading="lazy" onerror="this.remove()">` : ""}
        <a href="#player/${esc(leagueSlug)}/${esc(teamId)}/${esc(p.id)}" class="text-sm text-white font-medium hover:text-[#00F0FF] transition truncate">${esc(p.name)}</a>
        <span class="ml-auto flex items-center gap-2 shrink-0 text-[11px] text-slate-500">
          ${p.height ? `<span class="hidden sm:inline">${esc(p.height)}</span>` : ""}
          ${p.age !== null && p.age !== undefined ? `<span class="hidden md:inline">Age ${esc(p.age)}</span>` : ""}
          <span class="font-display font-bold text-slate-300 border border-white/12 rounded px-1.5 py-0.5">${esc(g.short)}</span>
        </span></li>`).join("");
      return `<div><h3 class="font-display font-bold text-white tracking-wide flex items-center gap-2">${esc(g.label)}<span class="text-[10px] font-display text-slate-500 border border-white/12 rounded-full px-1.5 py-px">${list.length}</span></h3><ol class="list-none mt-2">${rows}</ol></div>`;
    }).join("");
    return `<section class="glass rounded-2xl p-4 sm:p-5 pp-enter" aria-label="Squad roster">
      ${rosterData.coach ? `<p class="text-sm text-slate-400 pb-3 border-b border-white/[0.07] mb-4">Head Coach: <span class="text-white font-medium">${esc(rosterData.coach.name)}</span></p>` : ""}
      <div class="grid md:grid-cols-2 gap-x-8 gap-y-6">${sections}</div>
    </section>`;
  }

  function fixtureRow(m, badge) {
    const isHome = String(m.home.id) === String(teamId);
    const oppSide = isHome ? m.away : m.home;
    const score = m.status === "upcoming" ? "VS" : `${m.home.score ?? 0} – ${m.away.score ?? 0}`;
    const when = m.status === "upcoming"
      ? `${esc(formatDateLabel(localYYYYMMDDOfISO(m.dateISO) || ""))} · ${esc(formatLocalTime(m.dateISO))}`
      : `${esc(formatDateLabel(localYYYYMMDDOfISO(m.dateISO) || ""))} · ${esc(m.statusDetail)}`;
    return `<li><a href="#match/${esc(leagueSlug)}/${esc(m.id)}" class="pp-match-row flex items-center gap-3 px-3 py-3 rounded-xl border border-white/[0.06] hover:border-[#00F0FF]/35">
      ${badge || ""}
      <span class="min-w-0 flex items-center gap-2.5">
        ${oppSide.logo ? `<img src="${esc(oppSide.logo)}" alt="" class="w-8 h-8 object-contain shrink-0" loading="lazy" onerror="this.remove()">` : ""}
        <span class="min-w-0"><span class="block text-sm font-medium text-white truncate">${esc(isHome ? "vs" : "at")} ${esc(oppSide.name)}</span><span class="block text-[11px] text-slate-500 truncate">${esc(when)}${m.venue ? ` · ${esc(m.venue)}` : ""}</span></span>
      </span>
      <span class="ml-auto font-display font-bold ${m.status === "live" ? "text-[#FF2E63]" : "text-white"} shrink-0">${esc(score)}</span>
    </a></li>`;
  }

  function fixturesHtml() {
    if (!schedule) return `<section class="glass rounded-2xl p-5 pp-enter"><p class="text-sm text-slate-400">Fixtures unavailable right now — ESPN didn’t return a schedule for this club.</p></section>`;
    const finished = schedule.filter((m) => m.status === "finished");
    const live = schedule.filter((m) => m.status === "live");
    const upcoming = schedule.filter((m) => m.status === "upcoming");
    const last5 = [...finished].reverse().slice(0, 5);
    const seenKeys = new Set(upcoming.map((m) => m.key));
    const next5 = [...upcoming, ...upcomingExtra.filter((m) => !seenKeys.has(m.key))].sort((a, b) => new Date(a.dateISO) - new Date(b.dateISO)).slice(0, 5);
    const resultOf = (m) => {
      const isHome = String(m.home.id) === String(teamId);
      const gf = isHome ? m.home.score : m.away.score;
      const ga = isHome ? m.away.score : m.home.score;
      if (gf === null || ga === null) return "D";
      return gf > ga ? "W" : gf < ga ? "L" : "D";
    };
    if (!last5.length && !next5.length && !live.length) {
      return `<section class="glass rounded-2xl p-5 pp-enter"><p class="text-sm text-slate-400">No fixtures were returned by ESPN for this club this season yet.</p></section>`;
    }
    return `<div class="space-y-3.5">
      ${live.length ? `<section class="glass rounded-2xl p-4 sm:p-5 pp-enter border-[#FF2E63]/30" style="border-color:rgba(255,46,99,0.3)"><h3 class="font-display font-bold text-[#FF2E63] tracking-wide flex items-center gap-2"><span class="live-dot w-2 h-2 rounded-full"></span>Live now</h3><ol class="list-none mt-3 space-y-2">${live.map((m) => fixtureRow(m, wdlBadge("D"))).join("")}</ol></section>` : ""}
      <section class="glass rounded-2xl p-4 sm:p-5 pp-enter"><h3 class="font-display font-bold text-white tracking-wide">Last 5 Results</h3>
        ${last5.length ? `<ol class="list-none mt-3 space-y-2">${last5.map((m) => fixtureRow(m, wdlBadge(resultOf(m)))).join("")}</ol>` : `<p class="text-sm text-slate-500 mt-2">No finished matches yet this season.</p>`}
      </section>
      <section class="glass rounded-2xl p-4 sm:p-5 pp-enter"><h3 class="font-display font-bold text-white tracking-wide">Next 5 Fixtures</h3>
        ${next5.length ? `<ol class="list-none mt-3 space-y-2">${next5.map((m) => fixtureRow(m, "")).join("")}</ol>` : `<p class="text-sm text-slate-500 mt-2">No upcoming fixtures scheduled right now.</p>`}
      </section>
    </div>`;
  }

  function render() {
    if (!mounted) return;
    const y = window.scrollY;
    if (loading && !rosterData && !schedule) {
      root.innerHTML = `<div class="space-y-3" aria-label="Loading club hub">
        <div class="glass rounded-2xl p-5"><div class="pp-skeleton h-6 w-64 rounded"></div><div class="pp-skeleton h-20 rounded-xl mt-4"></div></div>
        <div class="glass rounded-2xl p-5"><div class="pp-skeleton h-4 w-40 rounded"></div><div class="pp-skeleton h-56 rounded-xl mt-3"></div></div>
        <p class="text-sm text-slate-400 text-center">Fetching squad and fixtures from ESPN…</p></div>`;
      return;
    }
    root.innerHTML = `<div class="space-y-3.5">${headerHtml()}${tabsHtml()}${activeTab === "roster" ? rosterHtml() : fixturesHtml()}</div>`;
    if (Math.abs(window.scrollY - y) > 4) window.scrollTo(0, y);
  }

  async function load(bypass = false) {
    const mySeq = ++seq;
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
    if (rStandings.status === "fulfilled") {
      for (const g of rStandings.value.groups || []) {
        const found = g.entries.find((e) => String(e.team.id) === String(teamId));
        if (found) { standingEntry = found; break; }
      }
    }
    // The schedule feed may contain only played matches; top up upcoming
    // fixtures from real exact-date scoreboards over the next 21 days (cached).
    upcomingExtra = [];
    if (schedule && schedule.filter((m) => m.status === "upcoming").length < 5) {
      const seen = new Set(schedule.map((m) => m.key));
      const days = Array.from({ length: 21 }, (_, i) => toYYYYMMDD(addDays(new Date(), i)));
      const scanned = await Promise.allSettled(days.map((d) => getExactScoreboard(leagueSlug, d, { bypassCache: bypass })));
      if (!mounted || mySeq !== seq) return;
      const found = [];
      for (const r of scanned) {
        if (r.status !== "fulfilled") continue;
        for (const m of r.value.matches) {
          if (m.status !== "upcoming" || seen.has(m.key)) continue;
          if (String(m.home.id) !== String(teamId) && String(m.away.id) !== String(teamId)) continue;
          seen.add(m.key);
          found.push(m);
        }
      }
      upcomingExtra = found.sort((a, b) => new Date(a.dateISO) - new Date(b.dateISO)).slice(0, 5);
    }
    loading = false;
    render();
  }

  function onFavorite() { if (mounted) render(); }
  function onRefresh() { load(true); }
  window.addEventListener("pp:favorite-changed", onFavorite);
  window.addEventListener("pp:refresh", onRefresh);

  root.addEventListener("click", (e) => {
    const tab = e.target.closest("[data-club-tab]");
    if (tab) { activeTab = tab.dataset.clubTab; render(); return; }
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
  });

  render();
  load(false);

  return function unmount() {
    mounted = false;
    seq += 1;
    window.removeEventListener("pp:favorite-changed", onFavorite);
    window.removeEventListener("pp:refresh", onRefresh);
  };
}
