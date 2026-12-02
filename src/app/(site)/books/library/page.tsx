import Link from "next/link";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { getActiveSessionUser } from "@/lib/session";
import { adultConfirmed, publicBookUrl, viewerBookScope, releasedChapters } from "@/lib/fiction/access";
import { chapterAlerts } from "@/lib/fiction/alerts";
import { markAlertsRead } from "@/lib/fiction/actions";
import { requestFictionRefund } from "@/lib/fiction/commerce-actions";

const views = { reading: "Continue reading", following: "Following", saved: "Read later", updates: "Chapter alerts", purchases: "Fiction purchases" } as const;
const date = (value: Date) => value.toLocaleDateString("en-AU", { timeZone: "Australia/Perth", day: "numeric", month: "short", year: "numeric" });

export default async function Library({ searchParams }: { searchParams: Promise<{ view?: string; page?: string }> }) {
  const user = await getActiveSessionUser();
  if (!user) redirect("/login?redirectTo=%2Fbooks%2Flibrary");
  const { view, page: raw } = await searchParams;
  const mode = view === "saved" || view === "following" || view === "updates" || view === "purchases" ? view : "reading";
  const page = Math.max(1, Math.min(1000, Math.floor(Number(raw) || 1)));
  const mature = await adultConfirmed();
  const released = releasedChapters();
  const purchases = mode === "purchases" ? await prisma.order.findMany({
    where: { userId: user.id, items: { some: { productTypeSnapshot: { in: ["FICTION_BOOK", "FICTION_CREDITS"] } } } },
    include: { items: { select: { productTitle: true } } }, orderBy: { createdAt: "desc" }, skip: (page - 1) * 40, take: 41,
  }) : [];
  const refunds = purchases.length ? await prisma.fictionRefundRequest.findMany({
    where: { userId: user.id, orderId: { in: purchases.map(({ id }) => id) } }, select: { orderId: true, decision: true },
  }) : [];
  const alerts = mode === "updates" ? await chapterAlerts(user.id, mature, page, 40) : [];
  const entries = mode === "purchases" || mode === "updates" ? [] : await prisma.fictionShelf.findMany({
    where: {
      userId: user.id,
      book: { ...(await viewerBookScope()), ...(mature ? {} : { mature: false }) },
      ...(mode === "saved" ? { saved: true } : mode === "following" ? { following: true } : { lastPosition: { not: null } }),
    },
    orderBy: [{ seenAt: "desc" }, { bookId: "asc" }],
    skip: (page - 1) * 40, take: 41,
    include: { book: { include: { chapters: { where: released, select: { title: true, position: true, releaseAt: true }, orderBy: { releaseAt: "desc" }, take: 1 } } } },
  });
  const unread = alerts.filter((alert) => alert.unread).length;
  const empty = { reading: "Start a story and your place will be saved here.", following: "Follow a story to get chapter alerts.", saved: "Use Read later on any title to keep it here.", updates: "No new chapters from the stories you follow.", purchases: "You have no fiction purchases." }[mode];
  return <main className="fiction-shell fiction-page" id="fiction-content">
    <div className="fiction-page-title"><h1>My Library</h1><p>Pick up where you left off and see what your authors have released.</p></div>
    <nav className="fiction-tags" aria-label="Library views">{Object.entries(views).map(([key, label]) => <Link key={key} aria-current={key === mode ? "page" : undefined} href={`?view=${key}`}>{label}</Link>)}</nav>
    <section className="fiction-panel" aria-label={views[mode]}>
      {mode === "updates" && alerts.length > 0 && <div className="fiction-section-head"><p className="fiction-muted" role="status">{unread ? `${unread} new ${unread === 1 ? "chapter" : "chapters"} since you last checked` : "You are up to date."}</p>
        {unread > 0 && <form action={markAlertsRead}><button className="fiction-button outline">Mark all as read</button></form>}</div>}
      {alerts.slice(0, 40).map((alert) => <Link className="fiction-update" key={alert.id} href={publicBookUrl(alert.slug, alert.position)}>
        <span><strong>{alert.bookTitle}</strong><small>Chapter {alert.position} · {alert.title} · {date(alert.releaseAt)}</small></span>{alert.unread && <strong className="fiction-badge">New</strong>}
      </Link>)}
      {purchases.slice(0, 40).map((order) => {
        const request = refunds.find(({ orderId }) => orderId === order.id);
        return <article key={order.id} className="fiction-community-entry">
          <strong>{order.items.map(({ productTitle }) => productTitle).join(", ")}</strong> · {order.orderReference}
          <p>A${order.totalAud.toFixed(2)} · {order.status.replaceAll("_", " ").toLowerCase()}</p>
          {request ? <p>Refund request · {request.decision?.toLowerCase() ?? "under review"}</p> : order.status === "PAID" &&
            <details><summary>Request a refund</summary><form action={requestFictionRefund.bind(null, order.id)} className="fiction-form">
              <label>Reason<textarea name="reason" rows={2} maxLength={1200} required /></label><button className="fiction-button outline">Submit request</button>
            </form></details>}
        </article>;
      })}
      {entries.slice(0, 40).map(({ book, lastPosition }) => {
        const chapter = book.chapters[0];
        const href = mode === "reading" && lastPosition ? `${publicBookUrl(book.slug, lastPosition)}?resume=1` : publicBookUrl(book.slug);
        return <Link className="fiction-update" key={book.id} href={href}><span><strong>{book.title}</strong><small>{mode === "reading" && lastPosition ? `Saved at chapter ${lastPosition}` : chapter ? `Latest: Chapter ${chapter.position} · ${chapter.title}` : book.genre}</small></span><span aria-hidden="true">→</span></Link>;
      })}
      {!entries.length && !purchases.length && !alerts.length && <p>{empty} <Link href="/books/browse">Browse fiction</Link>.</p>}
    </section>
    <nav className="fiction-pagination" aria-label="Library pages">{page > 1 && <Link href={`?view=${mode}&page=${page - 1}`}>Previous</Link>}{(entries.length > 40 || purchases.length > 40 || alerts.length > 40) && <Link href={`?view=${mode}&page=${page + 1}`}>Next</Link>}</nav>
  </main>;
}
