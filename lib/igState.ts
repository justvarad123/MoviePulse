import "server-only";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { env } from "@/lib/env";

// OAuth `state` for the Instagram connection: a random nonce bound to the user and the film,
// signed so it can't be forged and kept in a short-lived HttpOnly cookie to stop CSRF.

export const IG_STATE_COOKIE = "mp_ig_state";
export const IG_STATE_MAX_AGE = 600;

const sign = (payload: string) => createHmac("sha256", env.TOKEN_ENCRYPTION_KEY ?? "").update(payload).digest("base64url");

export function makeState(userId: string, filmId: number) {
  const payload = `${randomBytes(16).toString("base64url")}.${userId}.${filmId}.${Date.now()}`;
  return `${payload}.${sign(payload)}`;
}

/** The film id the state was made for, or null if it's forged, stale or for someone else. */
export function checkState(state: string | null, cookie: string | undefined, userId: string): number | null {
  if (!env.TOKEN_ENCRYPTION_KEY || !state || !cookie || state.length !== cookie.length) return null;
  if (!timingSafeEqual(Buffer.from(state), Buffer.from(cookie))) return null;
  const parts = state.split(".");
  if (parts.length !== 5) return null;
  const [nonce, uid, film, at, mac] = parts;
  const expected = sign(`${nonce}.${uid}.${film}.${at}`);
  if (mac.length !== expected.length || !timingSafeEqual(Buffer.from(mac), Buffer.from(expected))) return null;
  if (uid !== userId || Date.now() - Number(at) > IG_STATE_MAX_AGE * 1000) return null;
  const id = Number(film);
  return Number.isInteger(id) && id > 0 ? id : null;
}

export const igRedirectUri = () => `${env.APP_URL.replace(/\/$/, "")}/api/instagram/callback`;
