import Link from "next/link";
import { Role } from "@prisma/client";
import { requireRole } from "@/lib/session";
import { monitorRows, monitorSorts, parseMonitorFilter } from "@/lib/fiction/monitor";
import { bulkBookAction } from "@/lib/fiction/monitor-actions";
import { SelectAll } from "@/components/fiction/select-all";
import "../../../(site)/books/books.css";

const sortLabels: Record<(typeof monitorSorts)[number], string> = {
  reads30: "Most reads (30 days)", reads7: "Most reads (7 days)", readers30: "Most readers (30 days)", library: "Most in libraries",
  followers: "Most followers", rating: "Best rated", title: "Title A-Z", series: "Series order",
};

export default async function BookMonitor({ searchParams }: { searchParams: Promise<{ q?: string; vis?: string; sort?: string; notice?: string }> }) {
  await requireRole(Role.SUPER_ADMIN);
  const query = await searchParams;
  const filter = parseMonitorFilter(query);
  const rows = await monitorRows(filter);
  const total = (pick: (row: (typeof rows)[number]) => number) => rows.reduce((sum, row) => sum + pick(row), 0);
  const params = new URLSearchParams({ ...(filter.q ? { q: filter.q } : {}), ...(filter.vis !== "all" ? { vis: filter.vis } : {}), sort: filter.sort });
  const back = `/admin/books/monitor?${params.toString()}`;
  return <section className="fiction fiction-studio fiction-monitor">
    <div className="fiction-page-title">
      <h1>Book monitoring</h1>
      <p>Activity for every title, and control of who can read it. <Link href="/admin/books">Back to moderation</Link></p>
    </div>
    {query.notice && <p role="status" id="monitor-notice" className="fiction-notice">{query.notice}</p>}

    <div className="fiction-monitor-totals">
      <div><strong>{rows.length}</strong><span>books shown</span></div>
      <div><strong>{rows.filter((row) => row.hidden).length}</strong><span>invitation only</span></div>
      <div><strong>{total((row) => row.reads7)}</strong><span>chapter reads, 7 days</span></div>
      <div><strong>{total((row) => row.reads30)}</strong><span>chapter reads, 30 days</span></div>
      <div><strong>{total((row) => row.library)}</strong><span>library adds</span></div>
      <div><strong>{total((row) => row.followers)}</strong><span>followers</span></div>
    </div>

    <form method="get" className="fiction-form fiction-monitor-filter">
      <label>Search<input name="q" defaultValue={filter.q} placeholder="Title, series, pen name or genre" maxLength={80} /></label>
      <label>Show<select name="vis" defaultValue={filter.vis}><option value="all">All books</option><option value="public">Public only</option><option value="hidden">Invitation only</option></select></label>
      <label>Sort by<select name="sort" defaultValue={filter.sort}>{monitorSorts.map((value) => <option key={value} value={value}>{sortLabels[value]}</option>)}</select></label>
      <div className="fiction-actions"><button className="fiction-button primary">Apply</button><Link className="fiction-button outline" href="/admin/books/monitor">Clear</Link>
        <a className="fiction-button outline" href={`/admin/books/monitor/export?${params.toString()}`}>Download spreadsheet (CSV)</a></div>
    </form>

    <form action={bulkBookAction} className="fiction-monitor-form">
      <input type="hidden" name="back" value={back} />
      <div className="fiction-panel fiction-monitor-bulk">
        <h2>Actions for the ticked books</h2>
        <p className="fiction-muted">A hidden book disappears for everyone except invited readers and administrators: it is removed from the library, search, series lists, author pages and the sitemap, and its address shows &ldquo;not found&rdquo;. Invited readers must sign in with a verified account that uses the invited email address.</p>
        <label>Email addresses to invite or remove (separate with commas, spaces or new lines)<textarea name="emails" rows={3} maxLength={6000} placeholder="reader@example.com, friend@example.com" /></label>
        <div className="fiction-actions">
          <button name="action" value="hide" className="fiction-button outline">Hide from the public</button>
          <button name="action" value="unhide" className="fiction-button outline">Make public again</button>
          <button name="action" value="invite" className="fiction-button primary">Invite these emails</button>
          <button name="action" value="revoke" className="fiction-button outline">Remove these emails</button>
          <button name="action" value="revoke-all" className="fiction-button outline">Remove all invitations</button>
        </div>
      </div>

      <div className="fiction-monitor-scroll">
        <table className="fiction-monitor-table">
          <thead><tr>
            <th scope="col"><SelectAll /></th><th scope="col">Book</th><th scope="col">Series</th><th scope="col">Visibility</th>
            <th scope="col" className="num">Reads 7d</th><th scope="col" className="num">Reads 30d</th><th scope="col" className="num">Readers 30d</th><th scope="col" className="num">Reads total</th>
            <th scope="col" className="num">Libraries</th><th scope="col" className="num">Followers</th><th scope="col" className="num">Rating</th>
          </tr></thead>
          <tbody>
            {rows.map((row) => <tr key={row.id} className={row.hidden ? "is-hidden" : undefined}>
              <td><input type="checkbox" name="ids" value={row.id} aria-label={`Select ${row.title}`} /></td>
              <td><Link href={`/books/${row.slug}`}><strong>{row.title}</strong></Link><br /><small className="fiction-muted">{row.byline} · {row.chapters} chapters{row.mature ? " · 18+" : ""}{row.approval !== "APPROVED" ? ` · ${row.approval.toLowerCase()}` : ""}</small></td>
              <td>{row.series ? `${row.series}${row.seriesOrder ? `, book ${row.seriesOrder}` : ""}` : <span className="fiction-muted">Standalone</span>}</td>
              <td>{row.hidden
                ? <details><summary className="fiction-pill-hidden">Invitation only · {row.invited.length} invited</summary>{row.invited.length ? <ul>{row.invited.map((email) => <li key={email}>{email}</li>)}</ul> : <p className="fiction-muted">Nobody invited yet.</p>}</details>
                : "Public"}</td>
              <td className="num">{row.reads7}</td><td className="num">{row.reads30}</td><td className="num">{row.readers30}</td><td className="num">{row.readsAll}</td>
              <td className="num">{row.library}</td><td className="num">{row.followers}</td>
              <td className="num">{row.rating === null ? "–" : `${row.rating.toFixed(1)} (${row.reviews})`}</td>
            </tr>)}
            {!rows.length && <tr><td colSpan={11}>No books match.</td></tr>}
          </tbody>
        </table>
      </div>
    </form>
    <p className="fiction-muted">A &ldquo;read&rdquo; is one reader opening one chapter on one day. Readers are counted by account, or for visitors who are not signed in by an anonymous daily code; IP addresses are not stored. Reading by administrators is included.</p>
  </section>;
}
