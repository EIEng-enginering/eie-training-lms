import Link from "next/link";
import { Role } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/session";
import { ensureTerms } from "@/lib/fiction/terms";
import { taxonomyAction } from "@/lib/fiction/taxonomy-actions";
import "../../../(site)/books/books.css";

type Search = { kind?: string; q?: string; show?: string; notice?: string };

export default async function Taxonomy({ searchParams }: { searchParams: Promise<Search> }) {
  await requireRole(Role.SUPER_ADMIN);
  await ensureTerms();
  const query = await searchParams;
  const kind = query.kind === "GENRE" ? "GENRE" : "TAG";
  const needle = (query.q ?? "").trim().toLowerCase().slice(0, 40);
  const show = ["pending", "hidden", "aliases", "unused"].includes(query.show ?? "") ? query.show : "";
  const [terms, uses] = await Promise.all([
    prisma.fictionTerm.findMany({ where: { kind }, orderBy: [{ group: "asc" }, { name: "asc" }] }),
    kind === "TAG"
      ? prisma.$queryRaw<{ name: string; count: bigint }[]>`SELECT t AS name, COUNT(*) AS count FROM (SELECT unnest(tags) AS t FROM "FictionBook") x GROUP BY t`
      : prisma.$queryRaw<{ name: string; count: bigint }[]>`SELECT g AS name, COUNT(*) AS count FROM (SELECT genre AS g FROM "FictionBook" UNION ALL SELECT unnest(genres) FROM "FictionBook") x GROUP BY g`,
  ]);
  const count = new Map(uses.map((row) => [row.name, Number(row.count)]));
  const known = new Set(terms.map((term) => term.name));
  const standard = terms.filter((term) => !term.aliasOf);
  const rows = terms.filter((term) => {
    if (needle && !term.name.toLowerCase().includes(needle)) return false;
    if (show === "aliases") return !!term.aliasOf;
    if (term.aliasOf) return false;
    if (show === "pending") return term.status === "PENDING";
    if (show === "hidden") return term.status === "HIDDEN";
    if (show === "unused") return !count.get(term.name);
    return true;
  });
  // names in use on books that are not in the list at all (older data) so nothing is invisible to the administrator
  const unlisted = uses.filter((row) => !known.has(row.name) && (!needle || row.name.toLowerCase().includes(needle)));
  const pending = standard.filter((term) => term.status === "PENDING").length;
  const tab = (value: string, label: string) => <Link className={`fiction-button ${kind === value ? "primary" : "outline"}`} href={`/admin/books/taxonomy?kind=${value}`}>{label}</Link>;

  return <section className="fiction fiction-studio fiction-taxonomy-admin">
    <div className="fiction-page-title"><h1>Genres and tags</h1><p>The lists authors choose from. Merging or renaming changes every book at once. <Link href="/admin/books">Back to moderation</Link></p></div>
    {query.notice && <p role="status" className="fiction-notice">{query.notice}</p>}
    <div className="fiction-actions">{tab("GENRE", "Genres")}{tab("TAG", `Tags${pending ? ` (${pending} to review)` : ""}`)}</div>

    <form method="get" className="fiction-form fiction-monitor-filter">
      <input type="hidden" name="kind" value={kind} />
      <label>Search<input name="q" defaultValue={query.q ?? ""} maxLength={40} /></label>
      <label>Show<select name="show" defaultValue={show}><option value="">All</option><option value="pending">Waiting for approval</option><option value="hidden">Hidden</option><option value="aliases">Spellings that map to another name</option><option value="unused">Not used by any book</option></select></label>
      <div className="fiction-actions"><button className="fiction-button primary">Apply</button></div>
    </form>

    <form action={taxonomyAction} className="fiction-panel fiction-form">
      <input type="hidden" name="action" value="add" /><input type="hidden" name="kind" value={kind} />
      <h2>Add a {kind === "GENRE" ? "genre" : "tag"}</h2>
      <div className="fiction-field-grid">
        <label>Name<input name="name" maxLength={30} required /></label>
        <label>Group<input name="group" maxLength={30} placeholder={kind === "GENRE" ? "e.g. Fantasy" : "e.g. Themes"} /></label>
      </div>
      <button className="fiction-button primary">Add</button>
    </form>

    <div className="fiction-panel fiction-table-wrap">
      <table className="fiction-table">
        <thead><tr><th>Name</th><th>Group</th><th>Books</th><th>Status</th><th>Change</th></tr></thead>
        <tbody>
          {rows.map((term) => (
            <tr key={term.id}>
              <td><strong>{term.name}</strong>{term.aliasOf && <><br /><small className="fiction-muted">spelling of {term.aliasOf}</small></>}</td>
              <td>{term.group ?? "—"}</td>
              <td>{count.get(term.name) ?? 0}</td>
              <td>{term.aliasOf ? "Alias" : term.status === "ACTIVE" ? "Active" : term.status === "PENDING" ? "Waiting" : "Hidden"}</td>
              <td>
                <form action={taxonomyAction} className="fiction-actions">
                  <input type="hidden" name="id" value={term.id} /><input type="hidden" name="kind" value={kind} />
                  <input name="target" placeholder="New name to rename or merge into" maxLength={30} aria-label={`New name for ${term.name}`} list={`names-${kind}`} />
                  <button name="action" value="rename" className="fiction-button outline">Rename</button>
                  <button name="action" value="merge" className="fiction-button outline">Merge</button>
                  {term.status === "PENDING" && <button name="action" value="approve" className="fiction-button primary">Approve</button>}
                  {term.status === "HIDDEN" ? <button name="action" value="show" className="fiction-button outline">Show</button> : !term.aliasOf && <button name="action" value="hide" className="fiction-button outline">Hide</button>}
                  {!(count.get(term.name) ?? 0) && <button name="action" value="delete" className="fiction-button outline">Remove</button>}
                </form>
              </td>
            </tr>
          ))}
          {!rows.length && <tr><td colSpan={5}>Nothing matches.</td></tr>}
        </tbody>
      </table>
      <datalist id={`names-${kind}`}>{standard.map((term) => <option key={term.id} value={term.name} />)}</datalist>
    </div>

    {unlisted.length > 0 && <div className="fiction-panel">
      <h2>In use on books but not in the list ({unlisted.length})</h2>
      <p className="fiction-muted">Older entries. Add a name to the list above, or merge it into a standard name by adding it first and using Merge.</p>
      <p>{unlisted.slice(0, 80).map((row) => `${row.name} (${Number(row.count)})`).join(" · ")}</p>
    </div>}
  </section>;
}
