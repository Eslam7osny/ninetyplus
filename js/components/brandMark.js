// Shared 90+ brand mark (mirrors icons/icon.svg): full-bleed matte obsidian
// rounded square (zero outer margin), subtle inset gold border, natural
// unstretched white "90" (each digit ~16w x 28h) + chunky gold "+".
export function brandMarkSvg(id = "npBrand", size = 34) {
  const gid = `${id}Bg`;
  return `<svg width="${size}" height="${size}" viewBox="0 0 64 64" role="img" aria-label="NinetyPlus 90+" class="shrink-0"><rect x="0" y="0" width="64" height="64" rx="14" fill="#0D0E12"/><rect x="3" y="3" width="58" height="58" rx="11" fill="none" stroke="#E5B84B" stroke-width="1.8" opacity="0.9"/><g fill="none" stroke="#FFFFFF" stroke-width="4.6" stroke-linejoin="miter" stroke-linecap="square"><path d="M9.2 20.2h8.4l3.2 3.2v5.2c0 3.8-2.3 6.2-5.6 6.4-3.1.2-5.6-2.3-5.6-5.8V20.2Z"/><path d="M20.8 23.4v13.4c0 4.6-2.7 7.4-6.3 6.6"/><path d="M30.4 20.2h5.2l3.2 3.2v17.2l-3.2 3.2h-5.2l-3.2-3.2V23.4Z"/></g><path d="M48.25 25.5h4.5v4.25h4.25v4.5h-4.25v4.25h-4.5v-4.25h-4.25v-4.5h4.25Z" fill="#E5B84B"/></svg>`;
}
