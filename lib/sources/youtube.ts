import { env } from "@/lib/env";
import { getJson, SourceError } from "./http";

function url(path: string, params: Record<string, string>) {
  if (!env.YOUTUBE_API_KEY) throw new SourceError("YouTube", 0, "YOUTUBE_API_KEY is not set");
  const u = new URL(env.YOUTUBE_BASE_URL + path);
  u.searchParams.set("key", env.YOUTUBE_API_KEY);
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
  return u.toString();
}

export type VideoStats = { id: string; views: number; likes: number | null; comments: number | null; durationSec: number; publishedAt: Date };

type VideosResponse = {
  items: {
    id: string;
    snippet: { publishedAt: string };
    statistics: { viewCount?: string; likeCount?: string; commentCount?: string };
    contentDetails: { duration: string };
  }[];
};

/** Stats for up to 50 videos per request (1 quota unit each call). */
export async function getVideoStats(ids: string[]): Promise<Map<string, VideoStats>> {
  const out = new Map<string, VideoStats>();
  for (let i = 0; i < ids.length; i += 50) {
    const r = await getJson<VideosResponse>(url("/videos", { part: "snippet,statistics,contentDetails", id: ids.slice(i, i + 50).join(",") }), { source: "YouTube" });
    for (const v of r.items) {
      out.set(v.id, {
        id: v.id,
        views: Number(v.statistics.viewCount ?? 0),
        likes: v.statistics.likeCount != null ? Number(v.statistics.likeCount) : null, // hidden by some channels
        comments: v.statistics.commentCount != null ? Number(v.statistics.commentCount) : null,
        durationSec: parseDuration(v.contentDetails.duration),
        publishedAt: new Date(v.snippet.publishedAt),
      });
    }
  }
  return out;
}

export function parseDuration(iso: string): number {
  const m = /^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(iso);
  if (!m) return 0;
  const [, d, h, mi, s] = m.map((x) => Number(x ?? 0));
  return d * 86400 + h * 3600 + mi * 60 + s;
}

type ThreadsResponse = {
  nextPageToken?: string;
  items: { snippet: { topLevelComment: { snippet: { textOriginal: string; likeCount: number } } } }[];
};

/** Top-level comments by relevance. Returns [] when comments are disabled on the video. */
export async function getComments(videoId: string, max: number): Promise<{ text: string; likes: number }[]> {
  const out: { text: string; likes: number }[] = [];
  let pageToken: string | undefined;
  try {
    while (out.length < max) {
      const params: Record<string, string> = { part: "snippet", videoId, maxResults: "100", order: "relevance", textFormat: "plainText" };
      if (pageToken) params.pageToken = pageToken;
      const r = await getJson<ThreadsResponse>(url("/commentThreads", params), { source: "YouTube" });
      for (const it of r.items) {
        const s = it.snippet.topLevelComment.snippet;
        out.push({ text: s.textOriginal, likes: s.likeCount });
      }
      if (!r.nextPageToken) break;
      pageToken = r.nextPageToken;
    }
  } catch (e) {
    if (e instanceof SourceError && e.status === 403 && JSON.stringify(e.body ?? "").includes("commentsDisabled")) return [];
    if (out.length === 0) throw e;
  }
  return out.slice(0, max);
}
