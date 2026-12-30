import { esc, safeHttpsUrl } from "../api.js";
import { getCachedPhotoSync, resolvePlayerPhoto } from "../playerPhotos.js";

export function playerInitials(name) {
  return String(name || "?").trim().split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase();
}

let observer = null;
let observedSpans = new WeakSet();

/** Disconnect the shared observer (call from view unmounts to avoid leaks). */
export function teardownPlayerAvatars() {
  if (observer) { observer.disconnect(); observer = null; }
  observedSpans = new WeakSet();
}

function applyPhoto(span, rawUrl) {
  const url = safeHttpsUrl(rawUrl);
  if (!url) return;
  const layer = span.querySelector("[data-avatar-layer]");
  if (!layer || layer.querySelector("img")) return;
  const img = document.createElement("img");
  img.src = url;
  img.alt = "";
  img.loading = "lazy";
  img.decoding = "async";
  img.referrerPolicy = "no-referrer";
  img.className = "absolute inset-0 w-full h-full object-cover object-top opacity-0 transition-opacity duration-500";
  img.onerror = () => img.remove();
  img.onload = () => requestAnimationFrame(() => requestAnimationFrame(() => { img.style.opacity = "1"; }));
  layer.appendChild(img);
  if (img.complete && img.naturalWidth > 0) requestAnimationFrame(() => { img.style.opacity = "1"; });
}

function hydrateSpan(span, { skipCdn = false } = {}) {
  if (!span || span.dataset.avatarDone) return;
  span.dataset.avatarDone = "1";
  const isCoach = span.dataset.coach === "1";
  const who = { id: span.dataset.playerId, name: span.dataset.playerName };
  const cached = getCachedPhotoSync(who, { isCoach });
  if (cached.state === "hit") { applyPhoto(span, cached.url); return; }
  if (cached.state === "none") return;
  const attempt = () => resolvePlayerPhoto(
    who,
    span.dataset.teamName || "",
    { skipCdn, isCoach }
  );
  const tryOnce = (retryCount) => {
    attempt().then((url) => {
      if (url) { applyPhoto(span, url); return; }
      // Transient failure (rate-limit/CORS): not negative-cached — retry with
      // growing backoff so the photo can still land once the window clears.
      const after = getCachedPhotoSync(who, { isCoach });
      if (after.state === "miss" && retryCount < 3) {
        setTimeout(() => { if (span.isConnected) tryOnce(retryCount + 1); }, [4000, 12000, 30000][retryCount]);
      }
    }).catch(() => {});
  };
  tryOnce(0);
}

function ensureObserver() {
  if (observer || typeof IntersectionObserver === "undefined") return observer;
  observer = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (entry.isIntersecting) {
        observer.unobserve(entry.target);
        hydrateSpan(entry.target);
      }
    }
  }, { rootMargin: "240px", threshold: 0 });
  return observer;
}

/**
 * Wire up avatars inside a container. By default avatars resolve lazily via
 * IntersectionObserver as they near the viewport; with {immediate:true}
 * (Player Profile header, Cyber Card) resolution starts right away.
 */
export function initPlayerAvatars(container, { immediate = false } = {}) {
  if (!container) return;
  const spans = container.querySelectorAll("[data-player-avatar]");
  spans.forEach((span) => {
    if (observedSpans.has(span)) return;
    observedSpans.add(span);
    if (immediate) {
      hydrateSpan(span);
    } else if (ensureObserver()) {
      if (span.getBoundingClientRect().top < window.innerHeight * 1.5) hydrateSpan(span);
      else observer.observe(span);
    } else {
      hydrateSpan(span);
    }
  });
}

/**
 * Reusable player avatar: styled initials badge as the underlying fallback
 * layer. A cached/resolved photo is layered over it (fade-in); unresolved
 * photos load lazily on visibility via initPlayerAvatars(), and unloadable
 * photos remove themselves so initials show with no broken-image icon.
 * Pass teamName so the fallback resolver can disambiguate same-name players.
 */
export function playerAvatarHtml(player, { sizeClass = "w-12 h-12", textClass = "text-base", style = "", badge = null, teamName = "", isCoach = false } = {}) {
  const cached = getCachedPhotoSync(player, { isCoach });
  const cachedUrl = safeHttpsUrl(cached.state === "hit" ? cached.url : (player?.photo || ""));
  return `<span class="relative inline-grid place-items-center rounded-full shrink-0 ${sizeClass}" style="${esc(style)}" role="img" aria-label="${esc(player?.name || "Player")}" data-player-avatar${isCoach ? ' data-coach="1"' : ""} data-player-id="${esc(player?.id || "")}" data-player-name="${esc(player?.name || "")}" data-team-name="${esc(teamName || "")}">
    <span class="absolute inset-0 rounded-full overflow-hidden" data-avatar-layer>
      <span class="absolute inset-0 grid place-items-center font-display font-bold ${textClass}" style="background:linear-gradient(160deg, rgba(229,184,75,0.22), rgba(124,141,166,0.20));color:#F3F4F6" aria-hidden="true">${esc(playerInitials(player?.name))}</span>
      ${cachedUrl ? `<img src="${esc(cachedUrl)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" data-fade-in="1" class="absolute inset-0 w-full h-full object-cover object-top opacity-0 transition-opacity duration-500">` : ""}
    </span>
    ${badge !== null && badge !== "" && badge !== undefined ? `<span class="absolute bottom-0 right-0 translate-x-[18%] translate-y-[18%] text-[8px] font-display font-bold bg-[#16181F] border border-white/25 text-white rounded-full px-1 leading-tight z-10">#${esc(badge)}</span>` : ""}
  </span>`;
}

/** Head Coach card used at the top of both squad roster views. */
export function coachCardHtml(coach, teamName = "", { label = "HEAD COACH" } = {}) {
  if (!coach?.name) return "";
  return `<section class="glass rounded-2xl p-4 flex items-center gap-4 pp-enter border-amber-300/25" style="border-color:rgba(252,211,77,0.28)" aria-label="${esc(label)}">
    ${playerAvatarHtml(coach, { sizeClass: "w-16 h-16", textClass: "text-xl", style: "border:1px solid rgba(252,211,77,0.55)", teamName, isCoach: true })}
    <div class="min-w-0">
      <span class="inline-block text-[10px] font-display font-bold tracking-[0.16em] text-[#1A1200] bg-amber-300 rounded px-1.5 py-0.5">${esc(label)}</span>
      <h3 class="font-display font-bold text-white text-lg leading-tight mt-1.5 truncate">${esc(coach.name)}</h3>
      <p class="text-xs text-slate-400 mt-0.5">${esc([teamName, coach.nationality].filter(Boolean).join(" · "))}</p>
    </div>
  </section>`;
}
