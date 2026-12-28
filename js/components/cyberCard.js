import { esc, formatDateLabel, localYYYYMMDDOfISO } from "../api.js";
import { initPlayerAvatars, playerAvatarHtml } from "./playerAvatar.js";
import { t } from "../i18n.js";
function statCell(label, value) {
  return `<div class="text-center px-1"><p class="text-[9px] font-display uppercase tracking-[0.16em] text-slate-400">${esc(label)}</p><p class="font-display font-bold text-white text-sm mt-0.5 leading-tight">${esc(value || "—")}</p></div>`;
}

/**
 * Opens the Cyberpunk collector-card modal for a player.
 * player: normalized roster player (name, jersey, position, posAbbr, age, height, weight, dob, nationality)
 * team: normalized team ({name, logo, abbr}) — leagueName passed separately.
 * Returns a close() function. Print uses body.pp-printing-card (see theme.css).
 */
let activeCloseCard = null;
export function openCyberCard({ player, team, leagueName = "", leagueShort = "", accent = "#00F0FF" } = {}) {
  // Singleton guard: never stack two collector cards (full cleanup of the old one).
  if (activeCloseCard) { try { activeCloseCard(); } catch { /* noop */ } }
  document.querySelectorAll(".cyber-card-backdrop").forEach((el) => el.remove());
  const backdrop = document.createElement("div");
  backdrop.className = "cyber-card-backdrop fixed inset-0 z-[70] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto";
  backdrop.setAttribute("role", "dialog");
  backdrop.setAttribute("aria-modal", "true");
  backdrop.setAttribute("aria-label", `Cyber card for ${player?.name || "player"}`);
  const dobLabel = player?.dob ? formatDateLabel(localYYYYMMDDOfISO(player.dob) || "") : "";
  const jerseyGhost = player?.jersey !== "" && player?.jersey != null ? String(player.jersey) : "★";
  backdrop.innerHTML = `
    <div class="w-full max-w-[420px] pp-enter my-auto">
      <div id="cyber-card-print-area" class="pp-cyber-card relative overflow-hidden rounded-3xl border p-6 pt-5" style="border-color:${esc(accent)}66">
        <span class="pointer-events-none absolute -right-3 -top-8 font-display font-bold text-[170px] leading-none text-white/[0.07] select-none" aria-hidden="true">${esc(jerseyGhost)}</span>
        <div class="relative flex items-center justify-between">
          <span class="flex items-center gap-2"><svg width="30" height="30" viewBox="0 0 64 64" role="img" aria-label="NinetyPlus" class="shrink-0"><defs><linearGradient id="npCardGrad" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#00F0FF"/><stop offset=".55" stop-color="#8B5CF6"/><stop offset="1" stop-color="#EC4899"/></linearGradient></defs><rect x="2.5" y="2.5" width="59" height="59" rx="14" fill="#07090F" stroke="url(#npCardGrad)" stroke-width="3"/><g fill="none" stroke-linecap="square"><circle cx="15.5" cy="27.5" r="5" stroke="#FFFFFF" stroke-width="4.25"/><path d="M20.5 27.5V37q0 5-5 5" stroke="#FFFFFF" stroke-width="4.25"/><ellipse cx="30.5" cy="32" rx="5" ry="10" stroke="#00F0FF" stroke-width="4.25"/><path d="M48 26v12M42 32h12" stroke="#EC4899" stroke-width="4.25"/></g></svg><span class="font-display font-bold tracking-[0.18em] text-sm brand-gradient">NINETYPLUS</span></span>
          <span class="text-[10px] font-display font-bold px-2 py-0.5 rounded-full border" style="color:${esc(accent)};border-color:${esc(accent)}66">${esc(leagueShort || leagueName)}</span>
        </div>
        <div class="relative flex flex-col items-center text-center mt-5">
          ${playerAvatarHtml(player, { sizeClass: "w-28 h-28", textClass: "text-3xl", style: `border:2px solid ${accent};box-shadow:0 0 26px ${accent}44`, teamName: team?.name || "" })}
          <h3 class="font-display font-bold text-white text-2xl leading-tight mt-3 px-2">${esc(player?.name || "Unknown Player")}</h3>
          <p class="text-sm text-slate-400 mt-1 flex items-center justify-center gap-1.5">${team?.logo ? `<img src="${esc(team.logo)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" class="w-6 h-6 object-contain" onerror="this.remove()">` : ""}<span>${esc(team?.name || "")}${leagueName ? ` · ${esc(leagueName)}` : ""}</span></p>
          <div class="flex items-center gap-2 mt-3">
            <span class="font-display font-bold text-[#04121A] bg-[#00F0FF] rounded-lg px-2.5 py-1 text-sm">#${esc(player?.jersey !== "" && player?.jersey != null ? player.jersey : "—")}</span>
            <span class="font-display font-bold text-white border border-white/25 rounded-lg px-2.5 py-1 text-sm">${esc(player?.position || player?.posAbbr || "—")}</span>
          </div>
        </div>
        <div class="relative grid grid-cols-5 gap-1 mt-6 pt-4 border-t border-white/12">
          ${statCell(t("cyber.age"), player?.age != null ? String(player.age) : "")}
          ${statCell(t("cyber.height"), player?.height || "")}
          ${statCell(t("cyber.weight"), player?.weight || "")}
          ${statCell(t("cyber.nationality"), player?.nationality || "")}
          ${statCell(t("cyber.born"), dobLabel)}
        </div>
        <div class="relative flex items-end justify-between mt-5 pt-3 border-t border-white/[0.08]">
          <span class="text-[9px] font-display tracking-[0.22em] text-slate-500">${esc(t("cyber.official"))}</span>
          <span class="flex gap-[3px]" aria-hidden="true">${[3, 1, 2, 1, 3, 1, 1, 2, 3, 1].map((w) => `<span class="inline-block h-5 bg-slate-300/70" style="width:${w}px"></span>`).join("")}</span>
        </div>
      </div>
      <div class="pp-no-print flex gap-2 mt-4">
        <button type="button" data-cyber-print class="flex-1 flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold text-[#04121A] bg-gradient-to-r from-[#00F0FF] to-[#10B981] hover:brightness-110 transition">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1"><path d="M6 9V3h12v6M6 18H4a2 2 0 01-2-2v-5a2 2 0 012-2h16a2 2 0 012 2v5a2 2 0 01-2 2h-2m-12-3h12v6H6v-6z"/></svg>
          ${esc(t("cyber.print"))}
        </button>
        <button type="button" data-cyber-close class="rounded-xl px-4 py-2.5 text-sm font-semibold border border-white/20 text-slate-200 hover:border-white/50 hover:text-white transition">${esc(t("cyber.close"))}</button>
      </div>
    </div>`;
  document.body.appendChild(backdrop);
  initPlayerAvatars(backdrop, { immediate: true });

  function onAfterPrint() { document.body.classList.remove("pp-printing-card"); }
  window.addEventListener("afterprint", onAfterPrint);
  // The modal lives on <body> (outside the routed view) — close it on navigation
  // so it can never leak/dupe across routes.
  const onRoute = () => close();
  window.addEventListener("pp:route-changed", onRoute);

  function close() {
    if (activeCloseCard === close) activeCloseCard = null;
    window.removeEventListener("afterprint", onAfterPrint);
    window.removeEventListener("pp:route-changed", onRoute);
    document.removeEventListener("keydown", onKey, true);
    document.body.classList.remove("pp-printing-card");
    backdrop.remove();
  }
  function onKey(e) { if (e.key === "Escape") { e.stopPropagation(); close(); } }
  document.addEventListener("keydown", onKey, true);

  backdrop.addEventListener("click", (e) => {
    if (e.target === backdrop || e.target.closest("[data-cyber-close]")) close();
    else if (e.target.closest("[data-cyber-print]")) {
      document.body.classList.add("pp-printing-card");
      window.print();
      setTimeout(() => document.body.classList.remove("pp-printing-card"), 600);
    }
  });
  backdrop.querySelector("[data-cyber-print]")?.focus();
  activeCloseCard = close;
  return close;
}
