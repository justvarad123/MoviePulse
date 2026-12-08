import type { Metadata, Viewport } from "next";
import "@fontsource/instrument-sans/400.css";
import "@fontsource/instrument-sans/500.css";
import "@fontsource/instrument-sans/600.css";
import "@fontsource/instrument-sans/700.css";
import "@fontsource/big-shoulders-display/700";
import "@fontsource/big-shoulders-display/800";
import "@fontsource/ibm-plex-sans/400.css";
import "@fontsource/ibm-plex-sans/600.css";
import "@fontsource/jetbrains-mono/400.css";
import "@fontsource/jetbrains-mono/600.css";
import "@fontsource/rozha-one/400.css";
import "@fontsource-variable/archivo/wdth.css";
import "@fontsource/mukta/400.css";
import "@fontsource/mukta/700.css";
import "./globals.css";
import "./dashboard.css";
import "./themes.css";
import "./app.css";
import "./fresh.css";

export const viewport: Viewport = { themeColor: "#f6f6fa" };

export const metadata: Metadata = {
  title: "MoviePulse — profit & marketing intelligence for Indian films",
  description:
    "See if your film will make money, find the cities where hype is low, and spend your marketing budget where it sells tickets.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
