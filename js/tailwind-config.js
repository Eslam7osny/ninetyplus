tailwind.config = {
  theme: {
    extend: {
      fontFamily: { display: ["Chakra Petch", "sans-serif"], sans: ["Space Grotesk", "sans-serif"] },
      colors: {
        // Obsidian & Championship Gold — matte brand tokens (dark values;
        // light-mode counterparts live in css/theme.css variables/overrides).
        gold: { DEFAULT: "#E5B84B", hover: "#F0C965", dark: "#B45309", darkhover: "#92400E" },
        ink: { base: "#0D0E12", surface: "#16181F", elevated: "#1E212B", border: "#22252F" },
        live: "#EF4444",
        win: "#22C55E",
        draw: "#6B7280",
      },
    },
  },
};
