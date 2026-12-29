// Shared 90+ brand mark (mirrors icons/icon.svg): matte obsidian squircle,
// inset gold border, chamfered white "90" with a gold "+".
export function brandMarkSvg(id = "npBrand", size = 34) {
  const gid = `${id}Bg`;
  return `<svg width="${size}" height="${size}" viewBox="0 0 64 64" role="img" aria-label="NinetyPlus 90+" class="shrink-0"><defs><linearGradient id="${gid}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#16181F"/><stop offset="1" stop-color="#0D0E12"/></linearGradient></defs><rect x="6" y="6" width="52" height="52" rx="13" fill="url(#${gid})"/><rect x="11" y="11" width="42" height="42" rx="10" fill="none" stroke="#E5B84B" stroke-width="1.5" opacity="0.85"/><g fill="none" stroke="#F8F9FA" stroke-width="4.2" stroke-linejoin="miter" stroke-linecap="square"><path d="M17 22h6.2l2 2v6.6c0 3.2-2.1 5.3-4.8 5.5-2.4.2-4.4-1.9-4.4-5.1V22Z"/><path d="M25.2 24v13.2c0 3.9-2.3 6.5-5.3 5.8"/><path d="M32.8 22h4.4l2.5 2.5v16l-2.5 2.5h-4.4l-2.5-2.5v-16Z"/></g><path d="M45.25 28.4h3.3v2.45H51v3.3h-2.45v2.45h-3.3v-2.45H42.8v-3.3h2.45Z" fill="#E5B84B"/></svg>`;
}
