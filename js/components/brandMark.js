// Shared 90+ brand mark: the exact athletic chamfered icon from
// icons/icon.svg (used identically in sidebar, header, Cyber Card, favicon
// and manifest) — no hand-drawn inline glyph or font-based "90+" anywhere.
export function brandMarkSvg(id = "npBrand", size = 34) {
  return `<img src="./icons/icon.svg" width="${size}" height="${size}" alt="NinetyPlus 90+" class="shrink-0" loading="lazy" decoding="async">`;
}
