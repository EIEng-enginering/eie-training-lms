import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/session";
import {
  addChapter, applyAsAuthor, confirmImport, createFictionBook, deleteDraftChapter, discardImport, editChapter, importFiction,
  reorderDraft, scheduleChapters, submitBook, updateAuthorProfile, updateFictionBook, uploadFictionFile,
} from "@/lib/fiction/actions";
import type { FictionBook } from "@prisma/client";
import "../../(site)/books/books.css";
import { FictionProse } from "@/components/fiction/prose";
import { fictionSettings } from "@/lib/fiction/commerce";
import { authorUrl } from "@/lib/fiction/access";
import { countWords } from "@/lib/fiction/manuscript";
import { BookTaxonomyPicker } from "@/components/fiction/book-taxonomy-picker";
import { CONTENT_WARNINGS, MAX_EXTRA_GENRES, MAX_TAGS, MIN_TAGS } from "@/lib/fiction/taxonomy";
import { pickerLists } from "@/lib/fiction/terms";

type Lists = Awaited<ReturnType<typeof pickerLists>>;

function BookFields({ book, lists }: { book?: FictionBook; lists: Lists }) {
  return <>
    <div className="fiction-field-grid">
      <label>Title<input name="title" defaultValue={book?.title} maxLength={120} required /></label>
      <label>Series name (optional)<input name="seriesName" defaultValue={book?.seriesName ?? ""} maxLength={80} /></label>
      <label>Number in series (optional)<input name="seriesOrder" type="number" min={1} max={999} defaultValue={book?.seriesOrder ?? ""} /></label>
    </div>
    <BookTaxonomyPicker genreGroups={lists.genres} tagGroups={lists.tags} warnings={CONTENT_WARNINGS} minTags={MIN_TAGS} maxTags={MAX_TAGS} maxExtraGenres={MAX_EXTRA_GENRES}
      initial={{ genre: book?.genre ?? "", genres: book?.genres ?? [], tags: book?.tags ?? [], warnings: book?.warnings ?? [] }} />
    <label>Blurb<textarea name="blurb" defaultValue={book?.blurb} rows={4} maxLength={3000} required /></label>
    <div className="fiction-field-grid">
      <label>Status<select name="status" defaultValue={book?.status ?? "ONGOING"}><option value="ONGOING">Ongoing</option><option value="COMPLETE">Complete</option><option value="HIATUS">Hiatus</option></select></label>
      <fieldset className="fiction-checks"><legend className="fiction-sr-only">Format and age rating</legend>
        <label><input type="checkbox" name="serial" defaultChecked={book?.serial ?? true} /> Web novel</label>
        <label><input type="checkbox" name="ebook" defaultChecked={book?.ebook} /> E-book</label>
        <label><input type="checkbox" name="mature" defaultChecked={book?.mature} /> 18+</label>
      </fieldset>
    </div>
    <p className="fiction-muted">Each title is one volume. Give later volumes the same series name and their number so readers can move between them.</p>
  </>;
}

function statusLabel(value: string) {
  return value[0] + value.slice(1).toLowerCase();
}

function releaseLabel(date: Date) {
  const utc = date.toISOString().slice(0, 16).replace("T", " ");
  const perth = date.toLocaleString("en-AU", { timeZone: "Australia/Perth", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false });
  return `${utc} UTC (${perth} Perth)`;
}

const notices: Record<string, string> = {
  empty: "Add an online chapter before submitting. E-books also require an EPUB or PDF edition.",
  file: "Check the file type and size. Covers must be JPG or PNG up to 3 MB. E-book editions must be EPUB or PDF up to 15 MB.",
  schedule: "Select chapters, then choose Publish now or a future UTC start time.",
  import: "The manuscript could not be imported. Check that it is a DOCX, Markdown or EPUB file up to 8 MB with readable text. Previews expire after 24 hours.",
  imported: "The imported chapters were added as drafts. Review each one before release.",
};

export default async function Studio({ searchParams }: { searchParams: Promise<{ book?: string; chapter?: string; notice?: string; import?: string }> }) {
  const user = await requireUser();
  const query = await searchParams;
  const profile = await prisma.fictionAuthor.findUnique({ where: { userId: user.id } });
  if (!profile || profile.approval !== "APPROVED") {
    return <section className="fiction fiction-studio">
      <div className="fiction-page-title"><h1>Author Studio</h1><p>Create a publishing profile to submit fiction to EIE.</p></div>
      {profile?.approval === "SUSPENDED" ? <section className="fiction-panel" role="status">Publishing is suspended for this profile.{profile.reviewNote && <p className="fiction-moderation-note">Moderator note: {profile.reviewNote}</p>}</section> :
        <section className="fiction-panel">
          {profile && <p className="fiction-kicker">Application {statusLabel(profile.approval)}</p>}
          {profile?.approval === "PENDING" && <p role="status" className="fiction-muted">An administrator reviews every application. You can update it while it waits.</p>}
          {profile?.approval === "REJECTED" && <p role="status" className="fiction-notice">Your application was not approved.{profile.reviewNote ? ` Moderator note: ${profile.reviewNote}` : ""} You can update it and apply again.</p>}
          <form action={applyAsAuthor} className="fiction-form">
            <label>Pen name<input name="penName" maxLength={80} defaultValue={profile?.penName} required /></label>
            <label>Author biography<textarea name="bio" rows={5} maxLength={1200} defaultValue={profile?.bio} required /></label>
            <button className="fiction-button primary">{profile ? "Update application" : "Apply to publish"}</button>
          </form>
          <Link className="fiction-text-link" href="/books/policy">Publishing and community policies</Link>
        </section>}
    </section>;
  }

  const lists = await pickerLists();
  const [titles, book] = await Promise.all([
    prisma.fictionBook.findMany({ where: { authorId: user.id }, orderBy: { updatedAt: "desc" }, take: 100, select: { id: true, title: true, approval: true } }),
    typeof query.book === "string" ? prisma.fictionBook.findFirst({
      where: { id: query.book, authorId: user.id, approval: { not: "SUSPENDED" } },
      include: {
        chapters: { orderBy: { position: "asc" }, take: 500, select: { id: true, position: true, title: true, part: true, releaseAt: true, hidden: true, wordCount: true } },
        editions: { select: { format: true } },
      },
    }) : null,
  ]);
  const suspended = typeof query.book === "string" && !book ? await prisma.fictionBook.findFirst({ where: { id: query.book, authorId: user.id, approval: "SUSPENDED" }, select: { title: true, reviewNote: true } }) : null;
  const chapters = book?.chapters ?? [];
  const now = new Date();
  const [chapter, stored] = await Promise.all([
    book && typeof query.chapter === "string" ? prisma.fictionChapter.findFirst({
      where: { id: query.chapter, bookId: book.id },
      include: { revisions: { orderBy: { createdAt: "desc" }, take: 10 } },
    }) : null,
    book && typeof query.import === "string" ? prisma.fictionImport.findFirst({
      where: { id: query.import, bookId: book.id, userId: user.id },
    }) : null,
  ]);
  // Previews expire after 24 hours; confirmImport enforces the same limit on the server.
  const preview = stored && now.getTime() - stored.createdAt.getTime() < 24 * 60 * 60 * 1000 ? stored : null;
  const previewDrafts = Array.isArray(preview?.drafts) ? preview.drafts as { title: string; body: string; part?: string }[] : [];
  const previewNotices = Array.isArray(preview?.notices) ? preview.notices as string[] : [];
  const metrics = book ? await Promise.all([
    prisma.fictionShelf.count({ where: { bookId: book.id, following: true } }),
    prisma.fictionShelf.count({ where: { bookId: book.id, lastPosition: { not: null } } }),
    prisma.fictionReview.aggregate({ where: { bookId: book.id, hidden: false }, _avg: { overall: true }, _count: true }),
  ]) : null;
  const settings = await fictionSettings(prisma);
  const statement = settings?.payoutsEnabled ? await Promise.all([
    prisma.fictionEarning.aggregate({ where: { authorId: user.id }, _sum: { cents: true } }),
    prisma.fictionPayout.aggregate({ where: { authorId: user.id }, _sum: { cents: true } }),
    prisma.fictionPayout.findMany({ where: { authorId: user.id }, orderBy: { createdAt: "desc" }, take: 12 }),
  ]) : null;
  const aud = (cents: number) => new Intl.NumberFormat("en-AU", { style: "currency", currency: "AUD" }).format(cents / 100);
  const notice = query.notice && notices[query.notice];
  return <section className="fiction fiction-studio">
    <div className="fiction-page-title"><h1>Author Studio</h1><p>{profile.penName} · Your manuscripts and releases · <Link href={authorUrl(user.id)}>Public author page</Link></p></div>
    {statement && <section className="fiction-panel"><h2>Earnings statement</h2>
      <p>{aud((statement[0]._sum.cents ?? 0) - (statement[1]._sum.cents ?? 0))} payable · {aud(statement[1]._sum.cents ?? 0)} paid</p>
      <p className="fiction-muted">70% of net revenue after GST and refunds. Payouts are recorded monthly once the payable balance reaches A$50.</p>
      {statement[2].map((payout) => <div key={payout.id} className="fiction-update"><span>{payout.month}</span><strong>{aud(payout.cents)}</strong></div>)}
    </section>}
    <div className="fiction-studio-grid">
      <aside className="fiction-panel">
        <div className="fiction-section-head"><h2>My titles</h2></div>
        {titles.map((title) => <Link className="fiction-update" key={title.id} aria-current={title.id === book?.id ? "page" : undefined} href={`?book=${title.id}`}><span><strong>{title.title}</strong><small>{title.approval === "SUSPENDED" ? "Taken down" : statusLabel(title.approval)}</small></span></Link>)}
        {!titles.length && <p className="fiction-muted">No titles yet.</p>}
        <Link className="fiction-button outline" href="/dashboard/author">New title</Link>
        <details><summary>Author profile</summary>
          <form action={updateAuthorProfile} className="fiction-form"><label>Author biography<textarea name="bio" rows={5} maxLength={1200} defaultValue={profile.bio} required /></label><button className="fiction-button outline">Save biography</button></form>
        </details>
      </aside>
      <div className="fiction-studio-main">
        {suspended && <section className="fiction-panel fiction-notice error" role="status"><h2>{suspended.title}</h2><p>This title was taken down by a moderator and cannot be edited.{suspended.reviewNote ? ` Moderator note: ${suspended.reviewNote}` : ""}</p></section>}
        {!book ? !suspended && <section className="fiction-panel"><h2>Create a title</h2><form action={createFictionBook} className="fiction-form"><BookFields lists={lists} /><button className="fiction-button primary">Create draft</button></form></section> : <>
          {notice && <p role="status" className={`fiction-panel fiction-notice${query.notice === "imported" ? "" : " error"}`}>{notice}</p>}
          <section className="fiction-panel">
            <div className="fiction-section-head"><div><p className="fiction-kicker">{statusLabel(book.approval)}</p><h2>{book.title}</h2></div>{book.approval === "APPROVED" && <Link href={`/books/${book.slug}`}>Public page →</Link>}</div>
            {book.approval === "PENDING" && <p role="status" className="fiction-muted">Waiting for an administrator to review this title.</p>}
            {book.reviewNote && <p role="status" className="fiction-notice fiction-moderation-note">Moderator note: {book.reviewNote}</p>}
            {metrics && <div className="fiction-stats"><span>{metrics[0]} followers</span><span>{metrics[1]} saved reading positions</span><span>{metrics[2]._count} reviews</span><span>{metrics[2]._avg.overall?.toFixed(1) ?? "—"} average</span></div>}
            <details><summary>Title information</summary><form action={updateFictionBook.bind(null, book.id)} className="fiction-form"><BookFields book={book} lists={lists} /><button className="fiction-button outline">Save title details</button></form></details>
            {(book.approval === "DRAFT" || book.approval === "REJECTED") && <form action={submitBook.bind(null, book.id)} className="fiction-actions"><button className="fiction-button primary">Submit for review</button></form>}
          </section>
          {preview && <section className="fiction-panel" id="import-preview" aria-labelledby="fiction-import-title">
            <div className="fiction-section-head"><h2 id="fiction-import-title">Import preview</h2><span className="fiction-muted">{preview.filename}</span></div>
            <p>{previewDrafts.length} draft {previewDrafts.length === 1 ? "chapter" : "chapters"} · {previewDrafts.reduce((total, draft) => total + countWords(draft.body), 0).toLocaleString("en-AU")} words. Nothing is added until you accept the split.</p>
            {previewNotices.length > 0 && <ul>{previewNotices.map((item) => <li key={item}>{item}</li>)}</ul>}
            <ol className="fiction-import-list">{previewDrafts.map((draft, index) => <li key={index}>
              <span>{draft.part && <small>{draft.part} · </small>}<strong>{chapters.length + index + 1}. {draft.title}</strong></span>
              <small>{countWords(draft.body).toLocaleString("en-AU")} words · {draft.body.slice(0, 90).replace(/\*/g, "")}…</small>
            </li>)}</ol>
            <div className="fiction-actions">
              <form action={confirmImport.bind(null, book.id, preview.id)}><button className="fiction-button primary">Add {previewDrafts.length} draft {previewDrafts.length === 1 ? "chapter" : "chapters"}</button></form>
              <form action={discardImport.bind(null, book.id, preview.id)}><button className="fiction-button outline">Discard import</button></form>
            </div>
          </section>}
          <section className="fiction-panel"><h2>Manuscript and files</h2>
            <details open={!chapters.length && !preview}><summary>Bulk import DOCX, Markdown or EPUB</summary>
              <form action={importFiction.bind(null, book.id)} className="fiction-form"><label>Manuscript<input type="file" name="file" accept=".docx,.md,.markdown,.epub" required /></label>
                <p className="fiction-muted">Up to 8 MB. Chapters split at chapter headings (Word heading styles, Markdown # headings or the EPUB contents). Part headings, italics, bold and scene breaks are kept. You will see the proposed split before anything is added.</p>
                <button className="fiction-button outline">Preview import</button></form>
            </details>
            <details><summary>Upload cover and e-book editions</summary>
              <p className="fiction-muted">Replacing an edition updates the file for every reader who already has access to it.</p>
              <div className="fiction-field-grid">{(["cover", "epub", "pdf"] as const).map((kind) => <form key={kind} action={uploadFictionFile.bind(null, book.id, kind)} className="fiction-form">
                <label>{kind === "cover" ? "Cover (JPG or PNG)" : `${kind.toUpperCase()} edition`}<input name="file" type="file" accept={kind === "cover" ? ".jpg,.jpeg,.png" : `.${kind}`} required /></label>
                <button className="fiction-button outline">{kind === "cover" ? book.coverKey ? "Replace cover" : "Upload cover" : book.editions.some(({ format }) => format === kind) ? "Replace edition" : "Upload edition"}</button>
              </form>)}</div>
              {book.editions.length > 0 && <p className="fiction-muted">Uploaded editions: {book.editions.map(({ format }) => format.toUpperCase()).join(", ")}</p>}
            </details>
            <details><summary>Write a chapter</summary>
              <form action={addChapter.bind(null, book.id)} className="fiction-form"><div className="fiction-field-grid"><label>Chapter title<input name="title" maxLength={160} required /></label><label>Part (optional)<input name="part" maxLength={160} placeholder="e.g. Part One" /></label></div><label>Chapter text<textarea name="body" rows={10} maxLength={120000} required /></label><p className="fiction-muted">Use blank lines for paragraphs, *italics*, **bold**, ***bold italics***, or *** on its own line for a scene break.</p><button className="fiction-button primary">Add draft</button></form>
            </details>
          </section>
          {chapter && <section className="fiction-panel" id="editor">
            <div className="fiction-section-head"><h2>Edit chapter {chapter.position}</h2><Link href={`?book=${book.id}`}>Close editor</Link></div>
            {chapter.releaseAt && chapter.releaseAt <= now && <p className="fiction-muted">This chapter is published. Saved changes appear to readers straight away, and the previous text is kept in the edit history.</p>}
            <form action={editChapter.bind(null, book.id, chapter.id)} className="fiction-form"><div className="fiction-field-grid"><label>Chapter title<input name="title" defaultValue={chapter.title} maxLength={160} required /></label><label>Part (optional)<input name="part" defaultValue={chapter.part ?? ""} maxLength={160} /></label></div><label>Chapter text<textarea name="body" defaultValue={chapter.body} rows={16} maxLength={120000} required /></label><button className="fiction-button primary">Save changes</button></form>
            <details><summary>Reading preview</summary><FictionProse body={chapter.body} /></details>
            {!!chapter.revisions.length && <details><summary>Recent edit history</summary>{chapter.revisions.map((revision) => <details key={revision.id}><summary>{releaseLabel(revision.createdAt)} · {revision.title}</summary><p className="whitespace-pre-wrap">{revision.body}</p></details>)}</details>}
          </section>}
          <section className="fiction-panel">
            <div className="fiction-section-head"><h2>Chapters</h2><span className="fiction-muted">{chapters.length} shown · {chapters.filter((item) => !item.releaseAt).length} drafts · {chapters.filter((item) => item.releaseAt && item.releaseAt > now).length} scheduled</span></div>
            {book.approval !== "APPROVED" && !!chapters.length && <p className="fiction-muted">Chapters can be released after an administrator approves this title.</p>}
            {!!chapters.length && book.approval === "APPROVED" && <form id="fiction-schedule" action={scheduleChapters.bind(null, book.id)} className="fiction-form">
              <p className="fiction-muted">Select one or more chapters below. Scheduled times use UTC. Perth is UTC+8.</p>
              <div className="fiction-field-grid">
                <label>Release<select name="release"><option value="now">Publish starting now</option><option value="later">Schedule</option><option value="draft">Return scheduled chapters to draft</option></select></label>
                <label>Start date and time (UTC)<input type="datetime-local" name="date" /></label>
                <label>Hours between chapters<input type="number" name="interval" min={0} max={720} defaultValue={0} /></label>
              </div><button className="fiction-button primary">Set release schedule</button>
            </form>}
            {chapters.map((item, index) => <div key={item.id}>
              {item.part && item.part !== chapters[index - 1]?.part && <h3 className="fiction-part-heading">{item.part}</h3>}
              <div className="fiction-update">
                <div className="fiction-chapter-row">
                  {book.approval === "APPROVED" && !item.hidden && (!item.releaseAt || item.releaseAt > now) && <input form="fiction-schedule" type="checkbox" name="chapter" value={item.id} aria-label={`Select chapter ${item.position}`} />}
                  <Link href={`?book=${book.id}&chapter=${item.id}#editor`}><strong>{item.position}. {item.title}</strong><small>{item.hidden ? "Hidden by moderator" : !item.releaseAt ? "Draft" : item.releaseAt <= now ? "Published" : `Scheduled · ${releaseLabel(item.releaseAt)}`} · {item.wordCount.toLocaleString("en-AU")} words</small></Link>
                </div>
                {!item.releaseAt && !item.hidden && <div className="fiction-actions">
                  {[-1, 1].map((direction) => <form key={direction} action={reorderDraft.bind(null, book.id, item.id, direction)}><button className="fiction-button outline icon" aria-label={`Move chapter ${item.position} ${direction < 0 ? "up" : "down"}`}>{direction < 0 ? "↑" : "↓"}</button></form>)}
                  <form action={deleteDraftChapter.bind(null, book.id, item.id)}><button className="fiction-button outline" aria-label={`Delete draft chapter ${item.position}`}>Delete draft</button></form>
                </div>}
              </div>
            </div>)}
            {!chapters.length && <p className="fiction-muted">Import a manuscript or write your first chapter.</p>}
          </section>
        </>}
      </div>
    </div>
  </section>;
}
