import { NextResponse, type NextRequest } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { env } from "@/lib/env";
import { exchangeCode } from "@/lib/sources/instagram";
import { saveInstagramAccount } from "@/lib/socialAccounts";
import { IG_STATE_COOKIE, checkState, igRedirectUri } from "@/lib/igState";

export const dynamic = "force-dynamic";

/** Instagram sends the producer back here with a one-time code (or an error). */
export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.redirect(new URL("/login", env.APP_URL));
  const q = req.nextUrl.searchParams;
  const filmId = checkState(q.get("state"), req.cookies.get(IG_STATE_COOKIE)?.value, user.id);

  const done = (path: string, params: Record<string, string>) => {
    const u = new URL(path, env.APP_URL);
    for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
    const res = NextResponse.redirect(u);
    res.cookies.delete({ name: IG_STATE_COOKIE, path: "/api/instagram" });
    return res;
  };

  if (!filmId) return done("/dashboard", { ig_error: "state" });
  const back = `/films/${filmId}/social`;
  if (q.get("error")) return done(back, { ig_error: q.get("error_reason") === "user_denied" ? "denied" : "oauth" });
  const code = q.get("code");
  if (!code) return done(back, { ig_error: "oauth" });

  try {
    const { token, expiresAt } = await exchangeCode(code.replace(/#_$/, ""), igRedirectUri());
    await saveInstagramAccount(user.id, filmId, token, expiresAt);
    return done(back, { connected: "1" });
  } catch (e) {
    console.error("Instagram connect failed", e instanceof Error ? e.message : e);
    return done(back, { ig_error: "exchange" });
  }
}
