// Recording mode for the product video. Everything that uses this returns 404 unless
// DEMO_MODE=true, which is only ever set on a separate demo deployment with a demo database.
export const demoEnabled = () => process.env.DEMO_MODE === "true";
export const DEMO_EMAIL = "demo@moviepulse.local";

/** The storyboard's shots: which film (by demo role), route, section and what to do. */
export type Shot = { id: string; scene: string; film: "hero" | "flop" | null; path: string; anchor: string | null; action: string; seconds: number };
export const SHOTS: Shot[] = [
  { id: "A", scene: "2", film: null, path: "/dashboard", anchor: null, action: "Slow scroll down the release slate", seconds: 8 },
  { id: "B", scene: "4–5", film: "hero", path: "", anchor: "buzz-h", action: "Buzz chart, then city search", seconds: 10 },
  { id: "C", scene: "6", film: "hero", path: "growth", anchor: "cos-h", action: "Hover to the low-buzz, high-score city", seconds: 8 },
  { id: "D", scene: "7", film: "hero", path: "growth", anchor: "gap-h", action: "Hold on the audience-gap card", seconds: 6 },
  { id: "E", scene: "8", film: "hero", path: "growth", anchor: "opt-h", action: "Top option, then the next ₹50,000", seconds: 10 },
  { id: "F", scene: "9", film: "hero", path: "growth", anchor: "t-h", action: "Hold on the test that worked", seconds: 6 },
  { id: "G", scene: "10", film: "flop", path: "autopsy", anchor: "v-h", action: "Verdict, shortfall, then confirm the top cause", seconds: 12 },
  { id: "H", scene: "spare", film: null, path: "/planner", anchor: "pick-h", action: "B-roll for longer cuts", seconds: 8 },
];
