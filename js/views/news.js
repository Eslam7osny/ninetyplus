import {
  TOP5_LEAGUES, esc, formatDateLabel, formatLocalTime, getLeagueNews, leagueBySlug, localYYYYMMDDOfISO, safeHttpsUrl,
} from "../api.js";
import { leagueShortFor, t } from "../i18n.js";

const CATEGORY_LABEL_KEYS = { "All News": "news.allNews", Transfers: "news.transfers", Injuries: "news.injuries" };

const CATEGORIES = {
  "All News": null,
  Transfers: ["transfer", "sign", "loan", "deal", "bid", "contract", "move", "target"],
  Injuries: ["injury", "injured", "out", "hamstring", "knee", "ankle", "fitness", "doubt", "miss", "surgery"],
};
function matchesCategory(article, category) {
  const words = CATEGORIES[category];
  if (!words) return true;
  const hay = `${article.headline} ${article.description}`.toLowerCase();
  return words.some((w) => hay.includes(w));
}

export function mountNews(root) {
  let leagueFilter = "All"; // "All" or a league slug
  let category = "All News";
  let articles = [];
  let loading = true;
  let error = false;
  let mounted = true;
  let seq = 0;

  function render() {
    if (!mounted) return;
    const y = window.scrollY;
    const toolbar = `<div class="glass rounded-2xl p-3 sm:p-4 pp-enter">
      <div class="flex flex-wrap items-center gap-2" role="group" aria-label="League filter">
        ${[`All`, ...TOP5_LEAGUES].map((l) => {
          const slug = l === "All" ? "All" : l.slug;
          const label = l === "All" ? t("news.allLeagues") : leagueShortFor(l.slug);
          const active = leagueFilter === slug;
          return `<button type="button" data-news-league="${esc(slug)}" aria-pressed="${active}" class="flex items-center gap-2 rounded-full px-3.5 py-1.5 text-sm font-medium border transition ${active ? "bg-[#00F0FF] border-[#00F0FF] text-[#04121a] font-semibold" : "border-white/10 text-slate-300 hover:border-white/30 hover:text-white"}">${l !== "All" ? `<span class="w-2 h-2 rounded-full shrink-0" style="background:${l.accent}"></span>` : ""}${esc(label)}</button>`;
        }).join("")}
        <button type="button" data-news-refresh class="ml-auto flex items-center gap-2 rounded-xl px-3 py-2 text-sm font-semibold border border-white/12 text-slate-200 hover:border-[#00F0FF]/50 hover:text-white transition ${loading ? "opacity-60 pointer-events-none" : ""}">
          <svg class="${loading ? "pp-spinning" : ""}" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M20 12a8 8 0 11-2.3-5.6M20 3v5h-5"/></svg>${esc(t("common.refresh"))}
        </button>
      </div>
      <div class="flex flex-wrap gap-1.5 mt-3" role="group" aria-label="Category filter">
        ${Object.keys(CATEGORIES).map((c) => `<button type="button" data-news-category="${esc(c)}" aria-pressed="${category === c}" class="rounded-full px-3 py-1.5 text-xs font-display font-semibold border transition ${category === c ? "bg-[#EC4899] border-[#EC4899] text-white" : "border-white/12 text-slate-300 hover:border-white/35 hover:text-white"}">${esc(t(CATEGORY_LABEL_KEYS[c]))}</button>`).join("")}
      </div>
    </div>`;

    let body;
    if (loading && !articles.length) {
      body = `<div class="grid sm:grid-cols-2 lg:grid-cols-3 gap-3.5" aria-label="Loading news">${[1, 2, 3, 4, 5, 6].map(() => `<div class="glass rounded-2xl overflow-hidden"><div class="pp-skeleton h-36"></div><div class="p-4"><div class="pp-skeleton h-4 w-3/4 rounded"></div><div class="pp-skeleton h-3 w-full rounded mt-2"></div><div class="pp-skeleton h-3 w-2/3 rounded mt-1.5"></div></div></div>`).join("")}</div>`;
    } else if (error && !articles.length) {
      body = `<div class="glass rounded-2xl px-5 py-10 text-center pp-enter"><p class="font-display font-bold text-white text-lg">${esc(t("news.unavailable"))}</p><p class="text-sm text-slate-400 mt-1.5 max-w-md mx-auto">${esc(t("news.unavailableHint"))}</p><button type="button" data-news-retry class="mt-4 rounded-xl px-4 py-2 text-sm font-semibold text-[#04121a] bg-gradient-to-r from-[#00F0FF] to-[#10B981] hover:brightness-110 transition">${esc(t("common.retry"))}</button></div>`;
    } else {
      const visible = articles.filter((a) => matchesCategory(a, category));
      if (!visible.length) {
        body = `<div class="glass rounded-2xl px-5 py-10 text-center pp-enter"><p class="font-display font-bold text-white text-lg">${esc(t("news.noStories", { category: t(`news.category.${category === "All News" ? "all" : category.toLowerCase()}`) }))}</p><p class="text-sm text-slate-400 mt-1.5 max-w-md mx-auto">${esc(t("news.noStoriesHint"))}</p></div>`;
      } else {
        const cards = visible.map((a) => {
          const league = leagueBySlug(a.leagueSlug);
          const imgSrc = safeHttpsUrl(a.image);
          const linkHref = safeHttpsUrl(a.link);
          const card = `<article class="glass rounded-2xl overflow-hidden pp-enter flex flex-col group hover:border-[#00F0FF]/35 transition">
            ${imgSrc ? `<img src="${esc(imgSrc)}" alt="" loading="lazy" decoding="async" class="w-full h-36 object-cover">` : `<span class="w-full h-36 grid place-items-center font-display font-bold text-2xl" style="background:linear-gradient(135deg, ${league.accent}26, transparent); color:${league.accent}">${esc(league.short)}</span>`}
            <div class="p-4 flex flex-col flex-1">
              <span class="self-start text-[10px] font-display font-bold px-2 py-0.5 rounded-full border" style="color:${league.accent};border-color:${league.accent}55">${esc(leagueShortFor(a.leagueSlug))}</span>
              <h3 class="font-display font-bold text-white leading-snug mt-2.5">${esc(a.headline)}</h3>
              ${a.description ? `<p class="text-sm text-slate-400 leading-relaxed mt-1.5 line-clamp-3">${esc(a.description)}</p>` : ""}
              <p class="text-[11px] text-slate-500 mt-auto pt-3">${esc(formatDateLabel(localYYYYMMDDOfISO(a.published) || ""))} · <span class="pp-ltr">${esc(formatLocalTime(a.published))}</span> ${esc(t("common.local"))}</p>
              ${linkHref ? `<a href="${esc(linkHref)}" target="_blank" rel="noopener noreferrer" class="mt-2 text-sm font-semibold text-[#00F0FF] hover:brightness-125 transition">${esc(t("news.readStory"))}</a>` : ""}
            </div></article>`;
          return card;
        }).join("");
        body = `<div class="grid sm:grid-cols-2 lg:grid-cols-3 gap-3.5">${cards}</div>`;
      }
    }
    root.innerHTML = `<div class="space-y-3.5">${toolbar}${body}</div>`;
    if (Math.abs(window.scrollY - y) > 4) window.scrollTo(0, y);
  }

  async function load(bypass = false) {
    const mySeq = ++seq;
    loading = true;
    error = false;
    render();
    const slugs = leagueFilter === "All" ? TOP5_LEAGUES.map((l) => l.slug) : [leagueFilter];
    let okCount = 0;
    // Parallel per-league fetches, rendered progressively as each league lands.
    const tasks = slugs.map((s) => getLeagueNews(s, { bypassCache: bypass }).then((list) => {
      if (!mounted || mySeq !== seq) return;
      okCount += 1;
      const seen = new Set();
      const merged = articles.filter((a) => a.leagueSlug !== s);
      for (const a of [...merged, ...list]) {
        const key = a.id || `${a.headline}|${a.published}`;
        if (seen.has(key)) continue;
        seen.add(key);
        if (!merged.includes(a)) merged.push(a);
      }
      articles = merged.sort((x, y) => new Date(y.published) - new Date(x.published));
      render();
    }).catch(() => {}));
    await Promise.allSettled(tasks);
    if (!mounted || mySeq !== seq) return;
    error = okCount === 0;
    loading = false;
    render();
  }

  const abort = new AbortController();
  function onRefresh() { load(true); }
  window.addEventListener("pp:refresh", onRefresh);

  root.addEventListener("click", (e) => {
    const leagueBtn = e.target.closest("[data-news-league]");
    if (leagueBtn) {
      const slug = leagueBtn.dataset.newsLeague;
      if (slug === leagueFilter) return;
      leagueFilter = slug;
      articles = [];
      load(false);
      return;
    }
    const catBtn = e.target.closest("[data-news-category]");
    if (catBtn) { category = catBtn.dataset.newsCategory; render(); return; }
    if (e.target.closest("[data-news-refresh]") || e.target.closest("[data-news-retry]")) load(true);
  }, { signal: abort.signal });

  render();
  load(false);

  return function unmount() {
    mounted = false;
    abort.abort();
    seq += 1;
    window.removeEventListener("pp:refresh", onRefresh);
  };
}
