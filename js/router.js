import { esc } from "./api.js";
import { mountMatches } from "./views/matches.js";
import { mountMatchDetail } from "./views/matchDetail.js";
import { mountStandings } from "./views/standings.js";
import { mountClub } from "./views/club.js";

const PLACEHOLDERS = {
  players: { title: "Players Explorer", sprint: "Next sprint", text: "Browse real rosters by league and club, with search and position filters — landing in the next sprint." },
  news: { title: "News & Transfers", sprint: "Sprint 4", text: "Daily ESPN headlines across the top leagues with transfer and injury filters — landing in Sprint 4." },
};

function parseRoute() {
  const raw = (location.hash || "#matches").replace(/^#\/?/, "");
  const parts = raw.split("/").filter(Boolean);
  const [head] = parts;
  if (!head || head === "matches") return { route: "matches", parts };
  if (head === "match") return { route: "match", parts };
  if (head === "player") return { route: "player", parts };
  if (head === "club") return { route: "club", parts };
  if (head === "standings") return { route: "standings", parts };
  if (PLACEHOLDERS[head]) return { route: head, parts };
  return { route: "matches", parts };
}

function placeholderHtml(title, sprint, text) {
  return `<section class="glass rounded-2xl px-5 py-12 text-center pp-enter max-w-xl mx-auto mt-6">
    <p class="text-[11px] font-display uppercase tracking-[0.18em] text-[#00F0FF]">${esc(sprint)} · Coming next</p>
    <h2 class="font-display font-bold text-white text-2xl mt-2">${esc(title)}</h2>
    <p class="text-sm text-slate-400 mt-2 leading-relaxed">${esc(text)}</p>
    <a href="#matches" class="inline-block mt-5 rounded-xl px-4 py-2 text-sm font-semibold text-[#04121a] bg-gradient-to-r from-[#00F0FF] to-[#8B5CF6] hover:brightness-110 transition">Back to Matches Hub</a>
  </section>`;
}

export function startRouter(viewRoot) {
  if (!viewRoot) return;
  let cleanup = null;
  let current = "";

  function render() {
    if (cleanup) { try { cleanup(); } catch { /* noop */ } cleanup = null; }
    const { route, parts } = parseRoute();
    const stamp = route + ":" + parts.join("/");
    current = stamp;
    window.dispatchEvent(new CustomEvent("pp:route-changed", { detail: { route: route === "match" || route === "player" || route === "club" ? "matches" : route } }));
    document.body.classList.remove("pp-drawer-open");
    if (route === "matches") {
      cleanup = mountMatches(viewRoot) || null;
    } else if (route === "match") {
      const leagueSlug = parts[1] ? decodeURIComponent(parts[1]) : "";
      const eventId = parts[2] ? decodeURIComponent(parts[2]) : "";
      if (leagueSlug && eventId) {
        cleanup = mountMatchDetail(viewRoot, leagueSlug, eventId) || null;
      } else {
        viewRoot.innerHTML = placeholderHtml("Match not found", "Match Center", "This match link is incomplete. Head back to the Matches Hub and open a fixture from there.");
      }
    } else if (route === "player") {
      viewRoot.innerHTML = placeholderHtml("Player Profile", "Next sprint", "Player bio, pitch position graphic, club rank and the shareable Cyber Card arrive in a later sprint.");
    } else if (route === "standings") {
      cleanup = mountStandings(viewRoot) || null;
    } else if (route === "club") {
      const leagueSlug = parts[1] ? decodeURIComponent(parts[1]) : "";
      const clubTeamId = parts[2] ? decodeURIComponent(parts[2]) : "";
      if (leagueSlug && clubTeamId) {
        cleanup = mountClub(viewRoot, leagueSlug, clubTeamId) || null;
      } else {
        viewRoot.innerHTML = placeholderHtml("Club not found", "Club Hub", "This club link is incomplete. Head back to the Matches Hub and open a club from there.");
      }
    } else {
      const p = PLACEHOLDERS[route];
      viewRoot.innerHTML = placeholderHtml(p.title, p.sprint, p.text);
    }
    if (route !== "matches") window.scrollTo({ top: 0 });
  }

  window.addEventListener("hashchange", render);
  render();
  return { rerender: render, currentRoute: () => current };
}
