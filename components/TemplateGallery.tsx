import Link from "next/link";
import { themes } from "@/lib/themes";

// Swatches shown on each gallery card, matching the theme variables in app/themes.css.
const swatches: Record<string, string[]> = {
  "studio-archive": ["#c2bdb4", "#f2f0eb", "#1b1b1b", "#e1251b"],
  marquee: ["#0e0b09", "#ffb43a", "#f6eee3", "#e0563f"],
  "control-room": ["#0a0f14", "#3ddc97", "#f5c451", "#ff5d6c"],
  akhbaar: ["#f3ead8", "#1c1712", "#b3261e", "#b6a68c"],
  studio: ["#f5f6fa", "#3354ff", "#12151f", "#22a06b"],
};

export default function TemplateGallery() {
  return (
    <main className="gallery">
      <header>
        <p className="gallery-eyebrow">MoviePulse · design templates</p>
        <h1>Pick a look for the producer demo</h1>
        <p>Each template is the full working dashboard: release slate, film spotlight, trailer reaction and campaign ideas. Click a slate film to switch the spotlight.</p>
      </header>
      <ul className="gallery-grid">
        {themes.map((t, i) => (
          <li key={t.id} className="gallery-card">
            <Link href={`/templates/${t.id}`}>
              <span className="gallery-num">0{i + 1}</span>
              <span className="gallery-swatches" aria-hidden>
                {swatches[t.id].map((c) => <i key={c} style={{ background: c }} />)}
              </span>
              <span className="gallery-name">{t.name}</span>
              <span className="gallery-tag">{t.tagline}</span>
              <span className="gallery-mood">{t.mood}</span>
              <span className="gallery-fonts">{t.fonts}</span>
              <span className="gallery-cta">Open template →</span>
            </Link>
          </li>
        ))}
      </ul>
    </main>
  );
}
