// Demo data for MoviePulse. Every film, figure and quote here is fictional,
// written to make the templates feel real in a producer demo.

export type Sentiment = { positive: number; neutral: number; negative: number };

export type Film = {
  slug: string;
  title: string;
  language: string;
  genre: string;
  release: string; // ISO date
  daysToRelease: number;
  pulse: number; // 0–100 composite buzz score
  pulseDelta: number; // change vs last week
  openingForecastCr: [number, number]; // low/high, ₹ crore, opening weekend
  trailerViewsM: number;
  sentiment: Sentiment;
  topCities: { city: string; share: number }[];
  pulseHistory: number[]; // last 14 days
  colour: string; // poster-ish tone used for placeholders
};

export const films: Film[] = [
  {
    slug: "dhuaan",
    title: "Dhuaan",
    language: "Hindi",
    genre: "Crime thriller",
    release: "2026-12-12",
    daysToRelease: 12,
    pulse: 82,
    pulseDelta: 9,
    openingForecastCr: [38, 46],
    trailerViewsM: 41.2,
    sentiment: { positive: 64, neutral: 24, negative: 12 },
    topCities: [
      { city: "Mumbai", share: 22 },
      { city: "Delhi NCR", share: 19 },
      { city: "Pune", share: 9 },
      { city: "Lucknow", share: 7 },
      { city: "Indore", share: 5 },
    ],
    pulseHistory: [58, 60, 61, 63, 62, 66, 70, 71, 73, 72, 75, 78, 80, 82],
    colour: "#7A2E2A",
  },
  {
    slug: "kaalapani-express",
    title: "Kaalapani Express",
    language: "Tamil",
    genre: "Period action",
    release: "2026-12-19",
    daysToRelease: 19,
    pulse: 76,
    pulseDelta: 4,
    openingForecastCr: [29, 35],
    trailerViewsM: 27.8,
    sentiment: { positive: 58, neutral: 30, negative: 12 },
    topCities: [
      { city: "Chennai", share: 31 },
      { city: "Coimbatore", share: 12 },
      { city: "Madurai", share: 9 },
      { city: "Bengaluru", share: 8 },
      { city: "Kochi", share: 4 },
    ],
    pulseHistory: [66, 67, 67, 69, 70, 70, 71, 72, 71, 73, 74, 74, 75, 76],
    colour: "#1F4E5A",
  },
  {
    slug: "pune-411",
    title: "Pune 411",
    language: "Marathi",
    genre: "Coming-of-age comedy",
    release: "2026-12-26",
    daysToRelease: 26,
    pulse: 61,
    pulseDelta: 14,
    openingForecastCr: [6, 9],
    trailerViewsM: 8.4,
    sentiment: { positive: 71, neutral: 22, negative: 7 },
    topCities: [
      { city: "Pune", share: 34 },
      { city: "Mumbai", share: 27 },
      { city: "Nashik", share: 8 },
      { city: "Kolhapur", share: 6 },
      { city: "Nagpur", share: 5 },
    ],
    pulseHistory: [38, 40, 41, 41, 44, 45, 47, 50, 52, 53, 55, 57, 59, 61],
    colour: "#C9862B",
  },
  {
    slug: "mann-mayura",
    title: "Mann Mayura",
    language: "Kannada",
    genre: "Musical romance",
    release: "2027-01-09",
    daysToRelease: 40,
    pulse: 54,
    pulseDelta: -3,
    openingForecastCr: [9, 13],
    trailerViewsM: 11.9,
    sentiment: { positive: 49, neutral: 34, negative: 17 },
    topCities: [
      { city: "Bengaluru", share: 38 },
      { city: "Mysuru", share: 14 },
      { city: "Hubballi", share: 8 },
      { city: "Mangaluru", share: 6 },
      { city: "Chennai", share: 3 },
    ],
    pulseHistory: [60, 59, 59, 58, 58, 57, 57, 56, 56, 55, 55, 54, 54, 54],
    colour: "#3E5B2E",
  },
  {
    slug: "ranbhoomi-2",
    title: "Ranbhoomi 2",
    language: "Telugu",
    genre: "Mythological action",
    release: "2027-01-14",
    daysToRelease: 45,
    pulse: 88,
    pulseDelta: 2,
    openingForecastCr: [72, 90],
    trailerViewsM: 63.5,
    sentiment: { positive: 69, neutral: 19, negative: 12 },
    topCities: [
      { city: "Hyderabad", share: 33 },
      { city: "Vijayawada", share: 11 },
      { city: "Visakhapatnam", share: 9 },
      { city: "Bengaluru", share: 7 },
      { city: "Chennai", share: 5 },
    ],
    pulseHistory: [83, 84, 84, 85, 85, 86, 86, 86, 87, 87, 87, 88, 88, 88],
    colour: "#5B3A7A",
  },
];

export const getFilm = (slug: string) => films.find((f) => f.slug === slug);

// Audience reaction across the Dhuaan trailer (2:24), sampled every 4s.
export const trailerReaction: number[] = [
  22, 25, 31, 30, 34, 41, 38, 36, 44, 52, 61, 58, 49, 47, 45, 53, 64, 72, 70, 66,
  59, 55, 57, 68, 79, 91, 88, 74, 63, 60, 71, 83, 95, 97, 90, 78,
];

export const trailerMoments = [
  { at: "0:42", label: "First look at the villain", lift: "+18%" },
  { at: "1:40", label: "Interval song hook", lift: "+31%" },
  { at: "2:12", label: "Title card and release date", lift: "+24%" },
];

export const campaignIdeas = [
  {
    film: "dhuaan",
    channel: "Instagram Reels",
    idea: "Cut the 1:40 interval-song hook into a 12-second loop and seed it with 40 dance creators in Mumbai and Delhi NCR.",
    reach: "6–9M",
    cost: "₹18–24L",
    confidence: "High",
  },
  {
    film: "dhuaan",
    channel: "YouTube pre-roll",
    idea: "Run the villain reveal as a 15-second bumper against crime-drama viewers in Tier 2 Hindi belt cities.",
    reach: "11–14M",
    cost: "₹30–36L",
    confidence: "Medium",
  },
  {
    film: "dhuaan",
    channel: "Theatre lobby",
    idea: "Place smoke-effect standees in 120 single screens across UP and MP, where pre-release intent is rising fastest.",
    reach: "2–3M footfall",
    cost: "₹9–12L",
    confidence: "Medium",
  },
  {
    film: "dhuaan",
    channel: "WhatsApp + regional press",
    idea: "Release a dialogue-promo pack in Hindi, Marathi and Bhojpuri for fan clubs and local editions in the final week.",
    reach: "4–5M",
    cost: "₹6–8L",
    confidence: "Low",
  },
];

export const formatCr = ([lo, hi]: [number, number]) => `₹${lo}–${hi} Cr`;

export const formatDate = (iso: string) =>
  new Date(iso + "T00:00:00").toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
