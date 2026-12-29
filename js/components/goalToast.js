import { esc } from "../api.js";
import { getFavoriteClub, isStarred } from "../store.js";
import { t } from "../i18n.js";

const MUTE_KEY = "pp_sound_muted";
export function isSoundMuted() {
  try { const v = localStorage.getItem(MUTE_KEY); return v === null ? true : JSON.parse(v) === true; }
  catch { return true; }
}
export function setSoundMuted(muted) {
  try { localStorage.setItem(MUTE_KEY, JSON.stringify(!!muted)); } catch { /* noop */ }
  window.dispatchEvent(new CustomEvent("pp:sound-changed", { detail: { muted: !!muted } }));
}

let audioCtx = null;
function chime() {
  if (isSoundMuted()) return;
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    audioCtx = audioCtx || new AC();
    if (audioCtx.state === "suspended") audioCtx.resume().catch(() => {});
    const t = audioCtx.currentTime;
    [[1318.5, 0], [1760, 0.12]].forEach(([freq, delay]) => {
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = "sine";
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.0001, t + delay);
      gain.gain.exponentialRampToValueAtTime(0.12, t + delay + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + delay + 0.35);
      osc.connect(gain).connect(audioCtx.destination);
      osc.start(t + delay);
      osc.stop(t + delay + 0.4);
    });
  } catch { /* audio unavailable */ }
}

/**
 * Live goal toasts. Views dispatch "pp:matches-updated" with {matches, source}
 * after each load/poll; this seeds previous scores silently, then toasts when
 * a LIVE match's score increases. Starred matches and the favorite club always
 * toast; other live matches toast when they arrive from a currently-visible
 * view (hub/detail). Mount once from main.js.
 */
export function initGoalToasts() {
  if (document.querySelector("#pp-goal-toasts")) return;
  const container = document.createElement("div");
  container.id = "pp-goal-toasts";
  container.className = "fixed bottom-4 right-4 z-[80] space-y-2 w-[320px] max-w-[calc(100vw-2rem)] pointer-events-none";
  container.setAttribute("aria-live", "polite");
  document.body.appendChild(container);

  const prevScores = new Map(); // key -> {home, away}

  function dismiss(el) {
    el.style.opacity = "0";
    el.style.transform = "translateX(24px)";
    setTimeout(() => el.remove(), 350);
  }

  function showToast(match, scorerSide) {
    while (container.children.length >= 3) container.firstElementChild?.remove();
    const scorer = scorerSide === "home" ? match.home : match.away;
    const el = document.createElement("div");
    el.className = "pp-goal-toast pointer-events-auto glass-strong rounded-2xl p-3 flex items-center gap-3 cursor-pointer border-l-4 shadow-2xl";
    el.style.borderLeftColor = "#22C55E";
    el.style.transition = "opacity .35s ease, transform .35s ease";
    el.setAttribute("role", "button");
    el.setAttribute("tabindex", "0");
    el.setAttribute("aria-label", `Goal by ${scorer.name}. Open match.`);
    el.innerHTML = `
      ${scorer.logo ? `<img src="${esc(scorer.logo)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" class="w-10 h-10 object-contain shrink-0">` : ""}
      <span class="min-w-0 flex-1">
        <span class="block font-display font-bold text-[#22C55E] tracking-wide leading-none">${esc(t("toast.goal"))}</span>
        <span class="block text-sm font-semibold text-white truncate mt-1">${esc(scorer.name)}</span>
        <span class="block text-[11px] text-slate-400">${esc(match.home.shortName || match.home.name)} <span class="font-display font-bold text-white pp-ltr">${esc(match.home.score ?? 0)}–${esc(match.away.score ?? 0)}</span> ${esc(match.away.shortName || match.away.name)}${match.displayClock ? ` · <span class="pp-ltr">${esc(match.displayClock)}</span>` : ""}</span>
      </span>
      <button type="button" class="pp-no-print shrink-0 w-7 h-7 grid place-items-center rounded-lg text-slate-400 hover:text-white hover:bg-white/10 text-lg leading-none" data-toast-close aria-label="${esc(t("toast.dismiss"))}">×</button>`;
    const go = () => { location.hash = `#match/${match.leagueSlug}/${match.id}`; dismiss(el); };
    el.addEventListener("click", (e) => { if (!e.target.closest("[data-toast-close]")) go(); });
    el.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); go(); } });
    container.appendChild(el);
    requestAnimationFrame(() => requestAnimationFrame(() => { el.style.opacity = "1"; }));
    el.style.opacity = "0";
    el.style.transform = "translateX(24px)";
    setTimeout(() => dismiss(el), 6000);
    chime();
  }

  window.addEventListener("pp:matches-updated", (e) => {
    const { matches = [], source = "" } = e.detail || {};
    const fav = getFavoriteClub();
    for (const m of matches) {
      if (!m?.key) continue;
      const prev = prevScores.get(m.key);
      const cur = { home: m.home?.score ?? null, away: m.away?.score ?? null };
      if (!prev) {
        prevScores.set(m.key, cur);
        if (prevScores.size > 500) prevScores.delete(prevScores.keys().next().value); // bound memory
        continue;
      }
      const homeUp = cur.home !== null && prev.home !== null && cur.home > prev.home;
      const awayUp = cur.away !== null && prev.away !== null && cur.away > prev.away;
      prevScores.set(m.key, cur);
      if (!homeUp && !awayUp) continue;
      if (m.status !== "live") continue; // goals already final before we tracked live don't toast
      const involvesFav = fav && (String(m.home?.id) === String(fav.id) || String(m.away?.id) === String(fav.id));
      const priority = isStarred(m.key) || involvesFav;
      const visibleNow = source === "hub" || source === "detail";
      if (!priority && !visibleNow) continue;
      showToast(m, homeUp ? "home" : "away");
    }
  });
}
