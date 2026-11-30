export type ThemeId = "studio-archive" | "marquee" | "control-room" | "akhbaar" | "studio";

export type Theme = {
  id: ThemeId;
  name: string;
  tagline: string;
  mood: string;
  fonts: string;
  brandLine: string; // small line beside the logo
  slateStyle: "posters" | "table" | "columns" | "cards";
  /** Full design: premiere strip and poster/list slate switch. */
  full?: boolean;
};

export const themes: Theme[] = [
  {
    id: "studio-archive",
    name: "Studio Archive",
    tagline: "The main design",
    mood: "The full Studio dashboard in a Swiss editorial style: paper sheet, giant grotesk type, hairline rules, monochrome posters and a single red signal.",
    fonts: "Archivo (variable width) + JetBrains Mono",
    brandLine: "Cinema intelligence · Indian releases",
    slateStyle: "posters",
    full: true,
  },
  {
    id: "marquee",
    name: "Marquee",
    tagline: "Single-screen glamour",
    mood: "Dark auditorium, bulb-lit amber, tall condensed titles. Feels like a premiere night.",
    fonts: "Big Shoulders Display + Instrument Sans",
    brandLine: "Now showing · Release week intelligence",
    slateStyle: "posters",
  },
  {
    id: "control-room",
    name: "Control Room",
    tagline: "Box-office trading desk",
    mood: "Dense, monospaced numbers, live-signal greens. Built for distributors who live in spreadsheets.",
    fonts: "IBM Plex Sans + JetBrains Mono",
    brandLine: "MP/TERMINAL · slate monitor",
    slateStyle: "table",
  },
  {
    id: "akhbaar",
    name: "Akhbaar",
    tagline: "Trade-paper editorial",
    mood: "Newsprint cream, red ink, Devanagari headlines. Reads like the Friday box-office page.",
    fonts: "Rozha One + Mukta",
    brandLine: "मूवीपल्स · The Friday Report",
    slateStyle: "columns",
  },
  {
    id: "studio",
    name: "Studio",
    tagline: "Clean product dashboard",
    mood: "Light, calm, cobalt accent, generous spacing. The safest pick for a SaaS pitch.",
    fonts: "Instrument Sans",
    brandLine: "Cinema intelligence workspace",
    slateStyle: "cards",
  },
];

export const getTheme = (id: string) => themes.find((t) => t.id === id);
