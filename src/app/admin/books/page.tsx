import Link from "next/link";
import { Role } from "@prisma/client";
import { requireRole } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { moderateFiction, setFictionCommunityRestriction } from "@/lib/fiction/actions";
import { AdminCommerce } from "@/components/fiction/admin-commerce";
import { createFictionCoupon, setTitlePricing } from "@/lib/fiction/commerce-actions";
import "../../(site)/books/books.css";
import { FictionProse } from "@/components/fiction/prose";

function Decisions({ kind, id, options, note }: { kind: "author" | "book" | "report"; id: string; options: [string, string][]; note?: string }) {
  return <form action={moderateFiction.bind(null, kind, id)} className="fiction-form">
    {kind !== "report" && <label>Note to the author (optional, shown in Author Studio)<textarea name="note" rows={2} maxLength={1000} defaultValue={note ?? ""} /></label>}
    <div className="fiction-actions">{options.map(([value, label]) => <button key={value} name="decision" value={value} className="fiction-button outline">{label}</button>)}</div>
  </form>;
}

const when = (value: Date) => value.toLocaleString("en-AU", { timeZone: "Australia/Perth", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false });

export default async function FictionAdmin({ searchParams }: { searchParams: Promise<{ inspect?: string; chapter?: string; author?: string; notice?: string }> }) {
  const viewer = await requireRole(Role.ADMIN, Role.SUPER_ADMIN);
  const query = await searchParams;
  const [authors, books, reports, book, activity, restricted] = await Promise.all([
    prisma.fictionAuthor.findMany({ where: { approval: query.author === "all" ? undefined : "PENDING" }, orderBy: { createdAt: "desc" }, take: 80 }),
    prisma.fictionBook.findMany({ where: { approval: { not: "DRAFT" } }, orderBy: [{ approval: "asc" }, { updatedAt: "desc" }], include: { author: { select: { penName: true } } }, take: 100 }),
    prisma.fictionReport.findMany({ where: { resolvedAt: null }, orderBy: { createdAt: "asc" }, include: { book: { select: { title: true, slug: true } } }, take: 60 }),
    typeof query.inspect === "string" ? prisma.fictionBook.findUnique({
      where: { id: query.inspect }, include: { author: { select: { penName: true } }, product: { select: { status: true, priceAud: true } }, chapters: { select: { id: true, title: true, position: true, part: true, releaseAt: true, hidden: true, wordCount: true }, orderBy: { position: "asc" }, take: 500 }, editions: { select: { format: true } } },
    }) : null,
    prisma.auditLog.findMany({ where: { action: { startsWith: "FICTION_" } }, orderBy: { createdAt: "desc" }, take: 25, include: { actor: { select: { username: true } } } }),
    prisma.user.findMany({ where: { fictionCommunitySuspended: true }, select: { id: true, username: true }, take: 100 }),
  ]);
  const chapter = book && typeof query.chapter === "string" ? await prisma.fictionChapter.findFirst({ where: { id: query.chapter, bookId: book.id }, select: { title: true, body: true } }) : null;
  const commentIds = reports.flatMap(({ commentId }) => commentId ? [commentId] : []);
  const reviewKeys = reports.flatMap(({ reviewUserId, bookId }) => reviewUserId ? [{ userId: reviewUserId, bookId }] : []);
  const [comments, reviews] = await Promise.all([
    prisma.fictionComment.findMany({ where: { id: { in: commentIds } }, select: { id: true, body: true, userId: true } }),
    prisma.fictionReview.findMany({ where: { OR: reviewKeys }, select: { userId: true, bookId: true, body: true } }),
  ]);
  const authorIds = activity.flatMap(({ entityType, entityId }) => entityType === "author" && entityId ? [entityId] : []);
  const bookIds = activity.flatMap(({ entityType, entityId }) => entityType === "book" && entityId ? [entityId] : []);
  const [historyAuthors, historyBooks] = await Promise.all([
    prisma.fictionAuthor.findMany({ where: { userId: { in: authorIds } }, select: { userId: true, penName: true } }),
    prisma.fictionBook.findMany({ where: { id: { in: bookIds } }, select: { id: true, title: true } }),
  ]);
  const entityLabel = (type: string, id: string | null) => type === "author" ? historyAuthors.find(({ userId }) => userId === id)?.penName :
    type === "book" ? historyBooks.find((item) => item.id === id)?.title : undefined;
  const now = new Date();
  return <section className="fiction fiction-studio">
    <div className="fiction-page-title"><h1>Fiction moderation</h1><p>Review publishing applications, titles and community reports.{viewer.role === "SUPER_ADMIN" && <> <Link href="/admin/books/monitor">Open book monitoring (activity, hide and invitations) →</Link> <Link href="/admin/books/taxonomy">Genres and tags →</Link></>}</p></div>
    <section className="fiction-panel">
      <div className="fiction-section-head"><h2>{query.author === "all" ? "Author accounts" : "Author applications"}</h2><Link href={query.author === "all" ? "/admin/books" : "?author=all"}>{query.author === "all" ? "Show applications" : "Show all accounts"}</Link></div>
      {authors.map((author) => <article className="fiction-community-entry" key={author.userId}><strong>{author.penName}</strong> · {author.approval.toLowerCase()}<p>{author.bio}</p><p className="fiction-muted">Applied {when(author.createdAt)}</p><Decisions kind="author" id={author.userId} note={author.reviewNote ?? undefined} options={[["APPROVED", "Approve"], ["REJECTED", "Reject"], ["SUSPENDED", "Suspend"]]} /></article>)}
      {!authors.length && <p className="fiction-muted">No applications here.</p>}
    </section>
    {book && <section className="fiction-panel" id="inspection">
      <div className="fiction-section-head"><h2>{book.title}</h2><Link href="/admin/books">Close preview</Link></div>
      <p className="fiction-muted">{book.byline ?? book.author.penName} · {book.approval.toLowerCase()}{book.seriesName ? ` · ${book.seriesName}${book.seriesOrder ? `, volume ${book.seriesOrder}` : ""}` : ""}{book.mature ? " · 18+" : ""}</p>
      <p>{book.blurb}</p><p className="fiction-muted">{book.editions.length ? `Editions: ${book.editions.map(({ format }) => format.toUpperCase()).join(", ")}` : "No e-book editions uploaded"}</p>
      <ol className="fiction-import-list">{book.chapters.map((item) => <li key={item.id}><Link href={`?inspect=${book.id}&chapter=${item.id}#inspection`}>{item.part && <small>{item.part} · </small>}{item.position}. {item.title}</Link>
        <small>{item.hidden ? "Hidden" : !item.releaseAt ? "Draft" : item.releaseAt <= now ? "Published" : `Scheduled ${when(item.releaseAt)} Perth`} · {item.wordCount.toLocaleString("en-AU")} words</small></li>)}</ol>
      {!book.chapters.length && <p className="fiction-muted">No chapters yet.</p>}
      {chapter && <article className="fiction-panel"><h3>{chapter.title}</h3><FictionProse body={chapter.body} /></article>}
      {query.notice === "price" && <p role="status">Check the chapter boundary, credit price and Australian dollar amount.</p>}
      <details open={query.notice === "price"}><summary>Title pricing</summary>
        <form className="fiction-form" action={setTitlePricing.bind(null, book.id)}>
          <div className="fiction-field-grid">
            <label>First paid chapter<input type="number" min={2} max={5000} name="firstPaid" defaultValue={book.firstPaidChapter ?? ""} /></label>
            <label>Credits per chapter<input type="number" min={1} max={500} name="chapterCredits" defaultValue={book.chapterCredits ?? ""} /></label>
            {book.ebook && <label>Whole-book price (AUD, including GST)<input type="number" name="bookPrice" min={1} max={9999} step=".01" defaultValue={book.product?.status === "ACTIVE" ? book.product.priceAud.toFixed(2) : ""} /></label>}
          </div>
          <p className="fiction-muted">Blank fields keep the applicable content free. Prices only apply when fiction sales are enabled.</p>
          <button className="fiction-button outline">Save pricing</button>
        </form>
      </details>
      {book.product?.status === "ACTIVE" && <details open={query.notice === "coupon" || query.notice === "couponSaved"}><summary>Whole-book coupon</summary>
        {query.notice === "coupon" && <p role="status">Choose a unique code and check the coupon values.</p>}
        {query.notice === "couponSaved" && <p role="status">Coupon saved.</p>}
        <form className="fiction-form" action={createFictionCoupon.bind(null, book.id)}>
          <div className="fiction-field-grid">
            <label>Code<input name="code" minLength={3} maxLength={50} required /></label>
            <label>Discount type<select name="type"><option value="PERCENTAGE">Percent</option><option value="FIXED_AUD">Fixed AUD</option></select></label>
            <label>Discount value<input type="number" name="value" min=".01" step=".01" required /></label>
            <label>Usage limit<input type="number" name="limit" min={1} /></label>
            <label>Expiry date (Perth time)<input type="date" name="expires" /></label>
          </div>
          <button className="fiction-button outline">Create coupon</button>
        </form>
      </details>}
      <Decisions kind="book" id={book.id} note={book.reviewNote ?? undefined} options={[["APPROVED", "Approve title"], ["REJECTED", "Reject"], ["SUSPENDED", "Take down"]]} />
    </section>}
    <section className="fiction-panel">
      <div className="fiction-section-head"><h2>Title review and curation</h2></div>
      {books.map((item) => <article className="fiction-community-entry" key={item.id}>
        <Link href={`?inspect=${item.id}#inspection`}><strong>{item.title}</strong></Link> · {item.byline ?? item.author.penName} · {item.approval.toLowerCase()}
        <p>{item.mature ? "18+" : "General catalogue"}{item.featured ? " · Featured" : ""}</p>
        <Decisions kind="book" id={item.id} note={item.reviewNote ?? undefined} options={[
          ["APPROVED", "Approve"], ["REJECTED", "Reject"], ["SUSPENDED", "Take down"],
          ...(item.approval === "APPROVED" && !item.mature ? [[item.featured ? "unfeature" : "feature", item.featured ? "Remove feature" : "Feature title"] as [string, string]] : []),
          [item.mature ? "general" : "mature", item.mature ? "Set general" : "Set 18+"],
        ]} />
      </article>)}
      {!books.length && <p className="fiction-muted">No titles have been submitted.</p>}
    </section>
    <section className="fiction-panel"><div className="fiction-section-head"><h2>Open reports</h2></div>
      {reports.map((report) => {
        const excerpt = report.commentId ? comments.find(({ id }) => id === report.commentId)?.body :
          reviews.find(({ userId, bookId }) => userId === report.reviewUserId && bookId === report.bookId)?.body;
        const writer = report.commentId ? comments.find(({ id }) => id === report.commentId)?.userId : report.reviewUserId;
        const target = report.commentId ? "comment" : report.chapterId ? "chapter" : report.reviewUserId ? "review" : "title";
        return <article key={report.id} className="fiction-community-entry">
          <Link href={`?inspect=${report.bookId}${report.chapterId ? `&chapter=${report.chapterId}` : ""}#inspection`}><strong>{report.book.title}</strong></Link> · {target}
          <p>{report.reason}</p><p className="fiction-muted">Reported {when(report.createdAt)} Perth</p>{excerpt && <blockquote>{excerpt}</blockquote>}
          <Decisions kind="report" id={report.id} options={[["dismiss", "Dismiss"], ["hide", `Hide reported ${target}`]]} />
          {writer && !restricted.some(({ id }) => id === writer) && <form action={setFictionCommunityRestriction.bind(null, writer)} className="fiction-actions">
            <button className="fiction-button outline" name="decision" value="suspend">Suspend community posting</button>
          </form>}
        </article>;
      })}
      {!reports.length && <p className="fiction-muted">No open reports.</p>}
    </section>
    {!!restricted.length && <section className="fiction-panel"><div className="fiction-section-head"><h2>Community restrictions</h2></div>
      {restricted.map((reader) => <form action={setFictionCommunityRestriction.bind(null, reader.id)} key={reader.id} className="fiction-update">
        <span>{reader.username ?? "EIE reader"}</span><button className="fiction-button outline" name="decision" value="restore">Restore posting</button>
      </form>)}
    </section>}
    <AdminCommerce notice={query.notice} />
    <section className="fiction-panel"><div className="fiction-section-head"><h2>Recent moderation history</h2></div>{activity.map((event) => {
      const note = event.metadata && typeof event.metadata === "object" && !Array.isArray(event.metadata) && typeof event.metadata.note === "string" ? event.metadata.note : null;
      return <div className="fiction-update" key={event.id}><span><strong>{event.action.replace("FICTION_", "").replaceAll("_", " ").toLowerCase()}</strong> · {event.entityType}{entityLabel(event.entityType, event.entityId) ? ` “${entityLabel(event.entityType, event.entityId)}”` : ""}<small>by {event.actor?.username ?? "system"}{note ? ` · Note: ${note}` : ""}</small></span><time dateTime={event.createdAt.toISOString()}>{when(event.createdAt)}</time></div>;
    })}{!activity.length && <p className="fiction-muted">No moderation activity yet.</p>}</section>
  </section>;
}
