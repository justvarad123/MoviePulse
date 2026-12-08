import { NextResponse, type NextRequest } from "next/server";
import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { istDay } from "@/lib/time";
import { env, destinationAllowed } from "@/lib/env";

// Tracked booking links. Each campaign gets /go/<code>; a click is counted with the day,
// the visitor's city (from the hosting provider's geo header, when present) and the referring
// site, then redirected to the campaign's destination. No IP address or user agent is stored.

export const dynamic = "force-dynamic";

const BOT = /bot|crawler|spider|preview|facebookexternalhit|whatsapp|slackbot|twitterbot|linkedinbot|telegrambot/i;

export async function GET(req: NextRequest, { params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  if (!/^[A-Za-z0-9]{6,12}$/.test(code)) return new NextResponse("Not found", { status: 404 });
  const [c] = await db.select({ id: schema.campaigns.id, url: schema.campaigns.destinationUrl }).from(schema.campaigns).where(eq(schema.campaigns.trackingCode, code));
  if (!c) return new NextResponse("Not found", { status: 404 });

  const ua = req.headers.get("user-agent") ?? "";
  if (!BOT.test(ua)) {
    const rawCity = req.headers.get("x-vercel-ip-city") ?? req.headers.get("cf-ipcity");
    const city = rawCity ? decodeURIComponent(rawCity).slice(0, 60) : null;
    let referrer: string | null = null;
    try { referrer = req.headers.get("referer") ? new URL(req.headers.get("referer")!).hostname.slice(0, 100) : null; } catch { /* ignore */ }
    await db.insert(schema.linkClicks).values({ campaignId: c.id, day: istDay(), city, referrer }).catch((e) => console.error("click log failed", e));
  }
  const dest = c.url && /^https?:\/\//.test(c.url) && destinationAllowed(c.url) ? c.url : env.APP_URL;
  return NextResponse.redirect(dest, 302);
}
