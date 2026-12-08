import { requireUser } from "@/lib/auth";
import Shell from "@/components/app/Shell";
import { listPartners } from "@/lib/workspace";
import { engagementFlags } from "@/lib/analytics/partners";
import { LANGUAGE_NAMES } from "@/lib/sources/tmdb";
import ActionForm from "@/components/app/ActionForm";
import { addPartner, verifyPartner, deletePartner } from "@/app/actions/partners";
import { num } from "@/lib/format";

export const dynamic = "force-dynamic";
export const metadata = { title: "Partners — MoviePulse" };

const KINDS = { creator: "Creators", agency: "Agencies", brand: "Brands" } as const;

export default async function PartnersPage({ searchParams }: { searchParams: Promise<{ kind?: string }> }) {
  const user = await requireUser();
  const { kind: k } = await searchParams;
  const kind = k === "agency" || k === "brand" ? k : "creator";
  const rows = await listPartners(kind);
  const isAdmin = user.role === "admin";

  return (
    <Shell active="partners">
      <section className="app-pagehead">
        <p className="mp-eyebrow">Influencers, agencies and brands</p>
        <h1>Partners</h1>
      </section>
      <section className="mp-slate">
        <div className="mp-section-head">
          <h2>{rows.length} {KINDS[kind].toLowerCase()}</h2>
          <nav className="app-filters" aria-label="Type">
            {Object.entries(KINDS).map(([key, label]) => <a key={key} href={`/partners?kind=${key}`} className="app-chip" aria-current={kind === key ? "true" : undefined}>{label}</a>)}
          </nav>
        </div>
        <p className="mp-note" style={{ marginBottom: 12 }}>A shared directory for your team. Each film&apos;s Partners tab ranks these for that film. Admins mark entries verified after checking them.</p>
        {rows.length === 0 ? <p className="app-empty">Nothing here yet. Add the first one below.</p> : (
          <div className="app-scroll">
            <table className="app-table app-table-compact">
              <thead><tr><th scope="col">Name</th><th scope="col">Cities · languages</th><th scope="col">{kind === "brand" ? "Audience" : "Categories"}</th>{kind !== "brand" && <th scope="col" className="num">Followers · views</th>}<th scope="col" className="num">Cost</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
              <tbody>
                {rows.map((p) => {
                  const e = kind !== "brand" ? engagementFlags(p) : null;
                  return (
                    <tr key={p.id}>
                      <td>{p.url ? <a href={p.url} target="_blank" rel="noreferrer">{p.name}</a> : p.name} {p.verified && <span className="app-badge is-ink">Verified</span>}
                        {p.contact && <small>{p.contact}</small>}{e?.flags.map((f) => <small key={f} className="app-neg">⚠ {f}</small>)}</td>
                      <td>{p.cities.join(", ") || "National"}<small>{p.languages.map((l) => LANGUAGE_NAMES[l] ?? l).join(", ")}</small></td>
                      <td>{(kind === "brand" ? [...p.categories, ...p.audienceTags] : p.categories).join(", ")}</td>
                      {kind !== "brand" && <td className="num">{num(p.followers)}<small>{num(p.avgViews)} avg views{e?.engagementRate != null ? ` · ${(e.engagementRate * 100).toFixed(1)}% ER` : ""}</small></td>}
                      <td className="num">{p.costLakhMin != null ? `₹${p.costLakhMin}${p.costLakhMax ? `–${p.costLakhMax}` : ""}L` : "—"}</td>
                      <td>
                        <div className="app-filters">
                          {isAdmin && <form action={verifyPartner}><input type="hidden" name="id" value={p.id} /><input type="hidden" name="on" value={p.verified ? "0" : "1"} /><button className="mp-bracket app-linkbtn">{p.verified ? "Unverify" : "Verify"}</button></form>}
                          {(isAdmin || p.createdBy === user.id) && <form action={deletePartner}><input type="hidden" name="id" value={p.id} /><button className="mp-bracket app-linkbtn">Delete</button></form>}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="mp-campaign" aria-labelledby="add-h">
        <div className="mp-section-head"><h2 id="add-h">Add {kind === "creator" ? "a creator" : kind === "agency" ? "an agency" : "a brand"}</h2><p>Lists are comma-separated. Languages as codes or names: hi, mr, te, ta, kn, ml, bn, pa, gu, en.</p></div>
        <details className="fr-add">
          <summary>+ Add to directory</summary>
          <ActionForm action={addPartner} submit="Add" reset>
            <input type="hidden" name="kind" value={kind} />
            <label className="app-grow"><span>Name</span><input name="name" required maxLength={120} /></label>
            <label className="app-wide"><span>Profile or website</span><input name="url" type="url" placeholder="https://" /></label>
            <label className="app-wide"><span>Cities</span><input name="cities" placeholder={kind === "brand" ? "leave empty for national" : "Pune, Mumbai"} /></label>
            <label><span>Languages</span><input name="languages" placeholder="mr, hi" /></label>
            <label className="app-wide"><span>Categories</span><input name="categories" placeholder={kind === "brand" ? "food delivery, fashion" : "comedy, movies"} /></label>
            {kind === "brand" && <label className="app-wide"><span>Audience tags</span><input name="audienceTags" placeholder="youth, urban, family, couples, regional" /></label>}
            {kind !== "brand" && (
              <>
                <label className="app-narrow"><span>Followers</span><input name="followers" type="number" min="0" /></label>
                <label className="app-narrow"><span>Avg views</span><input name="avgViews" type="number" min="0" /></label>
                <label className="app-narrow"><span>Avg likes</span><input name="avgLikes" type="number" min="0" /></label>
                <label className="app-narrow"><span>Avg comments</span><input name="avgComments" type="number" min="0" /></label>
              </>
            )}
            <label className="app-narrow"><span>Cost from ₹L</span><input name="costLakhMin" type="number" min="0" step="0.1" /></label>
            <label className="app-narrow"><span>to ₹L</span><input name="costLakhMax" type="number" min="0" step="0.1" /></label>
            <label className="app-wide"><span>Contact</span><input name="contact" maxLength={200} placeholder="Manager name, email or phone" /></label>
            <label className="app-wide"><span>Notes</span><input name="notes" maxLength={500} /></label>
          </ActionForm>
        </details>
      </section>
    </Shell>
  );
}
