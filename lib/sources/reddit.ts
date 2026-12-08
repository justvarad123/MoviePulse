import { inputField, runFree, REDDIT_COMMENTS, REDDIT_SEARCH } from "./monid";

// Reddit chatter about a film, through Monid's free Reddit tools. Search gives up to 25 posts
// from the last month; we keep the ones actually about the film and read the comments on the
// most-discussed few. No usernames are kept: only titles, links, scores and comment text for
// sentiment, which is aggregated and then dropped.

export type RedditPost = { id: string; url: string; title: string; subreddit: string; likes: number; comments: number; postedAt: string | null };
export type RedditComment = { text: string; likes: number };

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : Number(v) || 0);
const str = (v: unknown) => (typeof v === "string" ? v : "");

/** Find the array of items in a provider response, wherever Monid nests it. */
export function items(output: unknown, keys = ["posts", "comments", "items", "results", "data"]): Record<string, unknown>[] {
  if (Array.isArray(output)) return output as Record<string, unknown>[];
  if (output && typeof output === "object") {
    const o = output as Record<string, unknown>;
    for (const k of keys) if (Array.isArray(o[k])) return o[k] as Record<string, unknown>[];
    for (const k of keys) if (o[k] && typeof o[k] === "object") { const inner = items(o[k], keys); if (inner.length) return inner; }
  }
  return [];
}

const norm = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/**
 * Is this post about the film? The title must contain the film's title as whole words, and
 * one-word titles (Jawan, Animal, Dhuaan...) also need a film word or a film subreddit nearby.
 */
export function aboutFilm(post: { title: string; subreddit: string; text?: string }, filmTitle: string): boolean {
  const t = norm(filmTitle);
  if (!t) return false;
  const hay = ` ${norm(post.title)} `;
  if (!hay.includes(` ${t} `)) return false;
  const risky = !t.includes(" ");
  if (!risky) return true;
  if (/(bollywood|tollywood|kollywood|mollywood|sandalwood|marathicinema|movie|film|cinema|ott|boxoffice)/.test(post.subreddit.toLowerCase())) return true;
  const context = `${hay} ${norm(post.text ?? "")}`;
  return /\b(movie|film|trailer|teaser|song|songs|poster|first look|box office|fdfs|ott|release|review|cinema|cast|director|bollywood|tollywood|kollywood|mollywood|sandalwood)\b/.test(context);
}

export async function searchPosts(query: string): Promise<(RedditPost & { text: string })[]> {
  const field = await inputField(REDDIT_SEARCH, ["query", "q", "keyword", "keywords", "search", "term"]);
  const out = await runFree(REDDIT_SEARCH, { [field]: query });
  return items(out, ["posts", "items", "results", "data"]).map((p) => {
    const url = str(p.url) || (str(p.permalink) ? `https://www.reddit.com${str(p.permalink)}` : "");
    return {
      id: str(p.id) || url,
      url: /^https:\/\/(www\.|old\.)?reddit\.com\//.test(url) ? url : "",
      title: str(p.title).slice(0, 300),
      subreddit: str(p.subreddit).replace(/^r\//, "").slice(0, 60),
      likes: num(p.likes ?? p.score),
      comments: num(p.comments ?? p.numComments ?? p.num_comments),
      postedAt: str(p.postedAt ?? p.createdAt) || null,
      text: str(p.text ?? p.selftext).slice(0, 2000),
    };
  }).filter((p) => p.id && p.title);
}

export async function postComments(post: { id: string; url: string }): Promise<RedditComment[]> {
  const field = await inputField(REDDIT_COMMENTS, ["url", "postUrl", "post_url", "link", "postId", "post_id", "id"]);
  const value = /id$/i.test(field) ? post.id : post.url || post.id;
  const out = await runFree(REDDIT_COMMENTS, { [field]: value });
  return items(out, ["comments", "items", "results", "data"])
    .map((c) => ({ text: str(c.text ?? c.body).slice(0, 1000), likes: Math.max(0, num(c.likes ?? c.score)) }))
    .filter((c) => c.text && !/^\[(deleted|removed)\]$/i.test(c.text.trim()));
}
