import { NextResponse, type NextRequest } from "next/server";
import { eq } from "drizzle-orm";
import { getCurrentUser } from "@/lib/auth";
import { db, schema } from "@/lib/db";
import { env } from "@/lib/env";
import { canEncrypt } from "@/lib/crypto";
import { authorizeUrl, instagramOAuthConfigured } from "@/lib/sources/instagram";
import { IG_STATE_COOKIE, IG_STATE_MAX_AGE, igRedirectUri, makeState } from "@/lib/igState";

export const dynamic = "force-dynamic";

/** Start "Connect Instagram": send the producer to Instagram to approve read-only insights. */
export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.redirect(new URL("/login", env.APP_URL));
  const filmId = Number(req.nextUrl.searchParams.get("film"));
  if (!Number.isInteger(filmId) || filmId <= 0) return new NextResponse("Bad request", { status: 400 });
  const [film] = await db.select({ id: schema.films.id }).from(schema.films).where(eq(schema.films.id, filmId));
  if (!film) return new NextResponse("Not found", { status: 404 });

  const back = new URL(`/films/${filmId}/social`, env.APP_URL);
  if (!instagramOAuthConfigured() || !canEncrypt()) {
    back.searchParams.set("ig_error", "not_configured");
    return NextResponse.redirect(back);
  }

  const state = makeState(user.id, filmId);
  const res = NextResponse.redirect(authorizeUrl(igRedirectUri(), state));
  res.cookies.set(IG_STATE_COOKIE, state, {
    httpOnly: true, secure: env.NODE_ENV === "production", sameSite: "lax", path: "/api/instagram", maxAge: IG_STATE_MAX_AGE,
  });
  return res;
}
