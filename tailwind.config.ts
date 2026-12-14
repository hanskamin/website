import type { Config } from "tailwindcss";

// Tailwind supplies only the base reset. All styles are in app/globals.css.
export default {
  content: ["./app/**/*.{js,ts,jsx,tsx,mdx}"],
  theme: { fontFamily: { sans: ["var(--sans)"], mono: ["inherit"] } },
  plugins: [],
} satisfies Config;
