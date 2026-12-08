import { requireUser } from "@/lib/auth";
import { getInstagram } from "@/lib/socialAccounts";
import { instagramOAuthConfigured, igCity } from "@/lib/sources/instagram";
import { canEncrypt } from "@/lib/crypto";
import ActionForm from "@/components/app/ActionForm";
import { HBars, MultiLine } from "@/components/viz";
import { connectInstagramToken, syncInstagramNow, disconnectInstagram } from "@/app/actions/social";
import { num } from "@/lib/format";
import { formatDay } from "@/lib/time";

export const dynamic = "force-dynamic";
export const metadata = { title: "Instagram — MoviePulse" };

const ERRORS: Record<string, string> = {
  not_configured: "Instagram sign-in isn't set up on this server yet. An admin needs to add INSTAGRAM_APP_ID, INSTAGRAM_APP_SECRET and TOKEN_ENCRYPTION_KEY. You can paste an access token below instead.",
  denied: "You cancelled the Instagram permission request. Nothing was connected.",
  oauth: "Instagram didn't complete the sign-in. Please try again.",
  exchange: "Instagram signed you in, but MoviePulse couldn't read the account. Make sure it's a Business or Creator account.",
  state: "That sign-in link expired. Start the connection again.",
};

const TYPE_LABEL: Record<string, string> = { REELS: "Reel", FEED: "Post", STORY: "Story", CAROUSEL_ALBUM: "Carousel", IMAGE: "Post", VIDEO: "Video" };

export default async function SocialPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ig_error?: string; connected?: string }> }) {
  const user = await requireUser();
  const id = Number((await params).id);
  const sp = await searchParams;
  const ig = await getInstagram(user.id, id);
  const oauth = instagramOAuthConfigured() && canEncrypt();
  const error = sp.ig_error ? ERRORS[sp.ig_error] ?? ERRORS.oauth : null;

  if (!ig) {
    return (
      <section className="mp-campaign" aria-labelledby="ig-h">
        <div className="mp-section-head">
          <h2 id="ig-h">Connect the film&apos;s Instagram</h2>
          <p>See which cities your own audience engages from, and how your posts and reels perform. MoviePulse only reads insights from accounts you connect. It never posts, and never reads other people&apos;s accounts.</p>
        </div>
        {error && <p className="app-notice is-warn" role="alert">{error}</p>}
        <ul className="fr-checklist">
          <li>The account must be an Instagram <b>Business</b> or <b>Creator</b> account.</li>
          <li>City breakdowns appear once the account has at least 100 followers or 100 engagements this month. Instagram&apos;s rule, not ours.</li>
          <li>Numbers are private to you, like the rest of your workspace, and refresh daily.</li>
        </ul>
        {oauth ? (
          <a className="app-btn" href={`/api/instagram/connect?film=${id}`}>Connect with Instagram</a>
        ) : (
          <>
            <p className="app-muted">Instagram sign-in isn&apos;t set up on this server. Paste a long-lived Instagram user access token from your Meta app instead.</p>
            {canEncrypt() ? (
              <ActionForm action={connectInstagramToken} submit="Connect" pendingText="Checking token…" className="app-form">
                <input type="hidden" name="filmId" value={id} />
                <label>
                  <span>Access token</span>
                  <input name="token" type="password" autoComplete="off" spellCheck={false} required minLength={20} placeholder="IGAA…" />
                </label>
              </ActionForm>
            ) : (
              <p className="app-notice">An admin needs to set TOKEN_ENCRYPTION_KEY before accounts can be connected, so access tokens are stored encrypted.</p>
            )}
          </>
        )}
      </section>
    );
  }

  const { account, latest, history } = ig;
  const cities = latest?.cities ?? [];
  const totalCity = cities.reduce((a, c) => a + c.value, 0);
  const posts = latest?.posts ?? [];
  const daysLeft = account.tokenExpiresAt ? Math.ceil((account.tokenExpiresAt.getTime() - Date.now()) / 86_400_000) : null;

  return (
    <>
      {sp.connected && <p className="app-notice is-good" role="status">Connected @{account.username}.</p>}
      {account.lastError && <p className="app-notice is-warn" role="alert">{account.lastError}</p>}

      <section className="mp-kpis" aria-label="Instagram, last 7 days">
        <div className="mp-kpi"><span className="mp-kpi-label">Followers</span><span className="mp-kpi-value">{num(latest?.followers)}</span><span className="mp-kpi-note">@{account.username}</span></div>
        <div className="mp-kpi"><span className="mp-kpi-label">Reach</span><span className="mp-kpi-value">{num(latest?.reach7d)}</span><span className="mp-kpi-note">Accounts reached, 7 days</span></div>
        <div className="mp-kpi"><span className="mp-kpi-label">Views</span><span className="mp-kpi-value">{num(latest?.views7d)}</span><span className="mp-kpi-note">Posts, reels and stories, 7 days</span></div>
        <div className="mp-kpi"><span className="mp-kpi-label">Interactions</span><span className="mp-kpi-value">{num(latest?.interactions7d)}</span><span className="mp-kpi-note">{latest?.engaged7d != null ? `${num(latest.engaged7d)} accounts engaged` : "Likes, comments, saves, shares"}</span></div>
      </section>

      <section className="mp-spot" aria-labelledby="igc-h">
        <div className="mp-section-head">
          <h2 id="igc-h">Where your audience is</h2>
          <p>{latest?.cityBasis === "engaged" ? "Cities of the people who engaged with the account this month." : latest?.cityBasis === "followers" ? "Cities of the account's followers (not enough engagement this month for an engaged-audience breakdown)." : "Instagram hasn't returned a city breakdown yet."}</p>
        </div>
        <div className="mp-spot-grid app-grid-2-1">
          <div className="mp-panel">
            {cities.length ? (
              <HBars format={(v) => `${v}%`} rows={cities.slice(0, 10).map((c) => ({ label: igCity(c.city), value: Math.round((c.value / totalCity) * 1000) / 10 }))} />
            ) : <p className="app-empty">Instagram only shares city data for accounts with at least 100 followers or 100 engagements this month.</p>}
          </div>
          <div className="mp-panel">
            <h3>Reach over time</h3>
            {history.filter((h) => h.reach7d != null).length >= 2 ? (
              <MultiLine label="Instagram 7-day reach over time" series={[{ name: "7-day reach", strong: true, points: history.filter((h) => h.reach7d != null).map((h) => ({ day: h.day, v: h.reach7d! })) }]} />
            ) : <p className="app-empty">The trend appears after a second daily sync.</p>}
            <p className="mp-note">Compare with <a href={`/films/${id}/markets`}>Cities &amp; budget</a>: a city where your audience is strong but search buzz is low is a cheap place to convert.</p>
          </div>
        </div>
      </section>

      <section className="mp-campaign" aria-labelledby="igp-h">
        <div className="mp-section-head">
          <h2 id="igp-h">Recent posts</h2>
          <p>Likes and comments on the latest {posts.length} posts. Ordered by engagement, so the top row is the format to brief next.</p>
        </div>
        {posts.length ? (
          <div className="app-scroll">
            <table className="app-table app-table-compact">
              <thead><tr><th scope="col">Posted</th><th scope="col">Type</th><th scope="col">Caption</th><th scope="col" className="num">Likes</th><th scope="col" className="num">Comments</th></tr></thead>
              <tbody>
                {[...posts].sort((a, b) => (b.likes ?? 0) + (b.comments ?? 0) * 2 - ((a.likes ?? 0) + (a.comments ?? 0) * 2)).map((p) => (
                  <tr key={p.id}>
                    <td>{formatDay(p.at.slice(0, 10))}</td>
                    <td>{TYPE_LABEL[p.type] ?? p.type}</td>
                    <td className="app-notes">{p.permalink ? <a href={p.permalink} target="_blank" rel="noreferrer">{p.caption || "(no caption)"}</a> : p.caption || "(no caption)"}</td>
                    <td className="num">{num(p.likes)}</td>
                    <td className="num">{num(p.comments)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <p className="app-empty">No posts yet.</p>}
      </section>

      <section className="mp-campaign" aria-labelledby="igs-h">
        <div className="mp-section-head">
          <h2 id="igs-h">Connection</h2>
          <p>
            Last synced {account.lastSyncedAt ? account.lastSyncedAt.toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" }) : "never"}.
            {daysLeft != null ? ` Access renews automatically; current token valid for ${Math.max(0, daysLeft)} more days.` : ""}
          </p>
        </div>
        <div className="app-inline">
          <ActionForm action={syncInstagramNow} submit="Sync now" pendingText="Syncing…" className="app-inline" buttonClass="app-btn app-btn-ghost">
            <input type="hidden" name="accountId" value={account.id} />
          </ActionForm>
          <details className="fr-confirm">
            <summary>Disconnect</summary>
            <form action={disconnectInstagram}>
              <input type="hidden" name="accountId" value={account.id} />
              <p>This deletes the stored access token and all synced Instagram numbers for this film. You can reconnect any time.</p>
              <button className="app-btn app-btn-danger">Disconnect @{account.username}</button>
            </form>
          </details>
        </div>
      </section>
    </>
  );
}
