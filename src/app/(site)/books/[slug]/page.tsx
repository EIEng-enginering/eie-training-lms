import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { getActiveSessionUser } from "@/lib/session";
import { accessibleBook, adultConfirmed, bylineHref, bylineOf, publicBookUrl, releasedChapters, viewerBookScope, volumeAccess } from "@/lib/fiction/access";
import { postReview, toggleShelf } from "@/lib/fiction/actions";
import { BookCover } from "@/components/fiction/book-card";
import { chapterPrice } from "@/lib/fiction/commerce";
import { PurchaseButtons } from "@/components/fiction/purchase";
import { readerName, ReportForm } from "@/components/fiction/community";
import { seriesUrl } from "@/lib/fiction/series";

type Props = { params: Promise<{ slug: string }>; searchParams: Promise<{ page?: string; notice?: string }> };
const scores = [["overall", "Overall"], ["story", "Story"], ["style", "Style"], ["grammar", "Grammar"], ["characters", "Characters"]] as const;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const book = await accessibleBook(slug);
  if (!book || book.mature || book.visibility !== "PUBLIC") return { title: "Fiction", robots: { index: false } };
  return { title: book.title, description: book.blurb.slice(0, 155), alternates: { canonical: publicBookUrl(slug) } };
}

export default async function SeriesPage({ params, searchParams }: Props) {
  const { slug } = await params;
  const { page: rawPage, notice } = await searchParams;
  const page = Math.min(100, Math.max(1, Math.floor(Number(rawPage) || 1)));
  const user = await getActiveSessionUser();
  const book = await accessibleBook(slug);
  if (!book) notFound();
  const access = await volumeAccess(book, user?.id);
  const firstPaid = access.locks && book.firstPaidChapter && book.chapterCredits ? book.firstPaidChapter : null;
  const chapterWhere = { ...releasedChapters(), bookId: book.id };
  const mature = await adultConfirmed();
  const [chapters, stats, first, reviews, rating, shelf, volumes] = await Promise.all([
    prisma.fictionChapter.findMany({ where: chapterWhere, select: { id: true, title: true, part: true, position: true, releaseAt: true }, orderBy: { position: "asc" }, skip: (page - 1) * 50, take: 50 }),
    prisma.fictionChapter.aggregate({ where: chapterWhere, _count: true, _sum: { wordCount: true } }),
    prisma.fictionChapter.findFirst({ where: chapterWhere, orderBy: { position: "asc" }, select: { position: true } }),
    prisma.fictionReview.findMany({ where: { bookId: book.id, hidden: false }, include: { user: { select: { username: true } } }, orderBy: { createdAt: "desc" }, take: 20 }),
    prisma.fictionReview.aggregate({ where: { bookId: book.id, hidden: false }, _avg: { overall: true }, _count: true }),
    user ? prisma.fictionShelf.findUnique({ where: { userId_bookId: { bookId: book.id, userId: user.id } } }) : null,
    book.seriesName ? prisma.fictionBook.findMany({
      where: { ...(await viewerBookScope()), authorId: book.authorId, seriesName: book.seriesName, ...(mature ? {} : { mature: false }) },
      orderBy: [{ seriesOrder: "asc" }, { createdAt: "asc" }], take: 30, select: { id: true, slug: true, title: true, seriesOrder: true },
    }) : [],
  ]);
  const saved = shelf?.lastPosition ? await prisma.fictionChapter.findFirst({
    where: { ...chapterWhere, position: shelf.lastPosition }, select: { position: true },
  }) : null;
  const login = `/login?redirectTo=${encodeURIComponent(publicBookUrl(slug))}`;
  const status = book.status === "COMPLETE" ? "Complete" : book.status === "HIATUS" ? "On hiatus" : "Ongoing";
  return <main className="fiction-shell fiction-page" id="fiction-content">
    <Link className="fiction-text-link" href="/books/browse">← Browse fiction</Link>
    <section className="fiction-series">
      <BookCover book={book} />
      <div>
        <p className="fiction-kicker">{[book.genre, ...book.genres].join(" · ")} · {book.serial ? status : "E-book"}{book.mature ? " · 18+" : ""}</p>
        <h1>{book.title}</h1>
        {book.visibility !== "PUBLIC" && <p className="fiction-private-line">Invitation only · hidden from the public</p>}
        <p className="fiction-byline">By<Link href={bylineHref(book)}>{bylineOf(book)}</Link></p>
        {book.seriesName && <p className="fiction-series-line">{book.seriesOrder ? `Book ${book.seriesOrder} of ` : "Part of "}<Link href={seriesUrl(book.authorId, book.seriesName)}>{book.seriesName}</Link></p>}
        <div className="fiction-stats"><span>{stats._count} chapters</span><span>{(stats._sum.wordCount ?? 0).toLocaleString("en-AU")} words</span><span>{rating._avg.overall ? `★ ${rating._avg.overall.toFixed(1)} (${rating._count})` : "Unrated"}</span></div>
        <p className="fiction-blurb">{book.blurb}</p>
        <div className="fiction-tags">{book.tags.map((tag) => <Link key={tag} href={`/books/browse?tag=${encodeURIComponent(tag)}`}>{tag}</Link>)}</div>
        {!!book.warnings.length && <p className="fiction-muted">Content warnings · {book.warnings.join(", ")}</p>}
        {notice === "payment" && <p role="status" className="fiction-notice error">Checkout could not start. Check your orders or try again.</p>}
        {access.offer && !access.entitled && book.ebook && book.editions.length > 0 && first && <div className="fiction-actions">
          <p><strong>A${access.offer.priceAud.toFixed(2)}</strong> including GST · Online reading and e-book files, including later corrections to this edition</p>
          {access.canPurchase ? (user ? <PurchaseButtons productId={access.offer.id} coupons /> : <Link href={login} className="fiction-button primary">Sign in to purchase</Link>) : <p className="fiction-muted">Purchases are not open at the moment.</p>}
        </div>}
        {access.entitled && <p className="fiction-muted">You own this volume. Every chapter and e-book file is included.</p>}
        <div className="fiction-actions">
          {first && <Link className="fiction-button primary" href={saved ? `${publicBookUrl(slug, saved.position)}?resume=1` : publicBookUrl(slug, first.position)}>{saved ? `Continue reading · Chapter ${saved.position}` : "Start reading"} <span aria-hidden="true">→</span></Link>}
          {user ? <>
            <form action={toggleShelf.bind(null, slug, "following")}><button className="fiction-button outline" aria-pressed={Boolean(shelf?.following)}>{shelf?.following ? "Unfollow" : "Follow"}</button></form>
            <form action={toggleShelf.bind(null, slug, "saved")}><button className="fiction-button outline" aria-pressed={Boolean(shelf?.saved)}>{shelf?.saved ? "Remove from reading list" : "Read later"}</button></form>
          </> : <Link className="fiction-button outline" href={login}>Sign in to follow</Link>}
          {book.ebook && !access.downloadsRestricted && book.editions.map(({ format }) => (
            <Link className="fiction-button outline" key={format} href={user ? `/api/fiction/${slug}/${format}` : login} prefetch={false}>{user ? `Download ${format.toUpperCase()}` : `Sign in to download ${format.toUpperCase()}`}</Link>
          ))}
          {book.ebook && access.downloadsRestricted && book.editions.length > 0 && <p className="fiction-muted">E-book files are included with the whole-volume purchase.</p>}
        </div>
        {shelf?.following && <p className="fiction-muted">You will see new chapters in <Link href="/books/library?view=updates">Chapter alerts</Link>.</p>}
      </div>
    </section>
    {volumes.length > 1 && <section className="fiction-panel" aria-labelledby="fiction-series-title">
      <div className="fiction-section-head"><h2 id="fiction-series-title">{book.seriesName}</h2><span className="fiction-muted">{volumes.length} volumes</span></div>
      <div className="fiction-volume-list">{volumes.map((volume) => volume.id === book.id
        ? <p key={volume.id} className="fiction-update" aria-current="page"><span><small>{volume.seriesOrder ? `Book ${volume.seriesOrder}` : "Volume"}</small><strong>{volume.title}</strong></span><span>Current</span></p>
        : <Link key={volume.id} className="fiction-update" href={publicBookUrl(volume.slug)}><span><small>{volume.seriesOrder ? `Book ${volume.seriesOrder}` : "Volume"}</small><strong>{volume.title}</strong></span><span aria-hidden="true">→</span></Link>)}</div>
    </section>}
    <section className="fiction-panel" aria-labelledby="fiction-chapters-title">
      <div className="fiction-section-head"><h2 id="fiction-chapters-title">Chapters</h2><span className="fiction-muted">{firstPaid ? `Free opening · Paid from chapter ${firstPaid}` : "Free to read"}</span></div>
      {chapters.map((chapter, index) => <div key={chapter.id}>
        {chapter.part && chapter.part !== chapters[index - 1]?.part && <h3 className="fiction-part-heading">{chapter.part}</h3>}
        <Link className="fiction-update" href={publicBookUrl(slug, chapter.position)}><span><small>Chapter {chapter.position}{chapter.releaseAt ? ` · ${chapter.releaseAt.toLocaleDateString("en-AU", { timeZone: "Australia/Perth", day: "numeric", month: "short", year: "numeric" })}` : ""}</small><strong>{chapter.title}</strong></span><span>{access.locks && chapterPrice(book, chapter.position) ? `${chapterPrice(book, chapter.position)} credits` : <span aria-hidden="true">→</span>}</span></Link>
      </div>)}
      {!chapters.length && <p className="fiction-muted">No chapters have been released yet. Follow the story to see the first chapter in your alerts.</p>}
      {stats._count > 50 && <nav className="fiction-pagination" aria-label="Chapter pages">{page > 1 && <Link href={`?page=${page - 1}`}>Previous</Link>}{page * 50 < stats._count && <Link href={`?page=${page + 1}`}>Next</Link>}</nav>}
    </section>
    <section className="fiction-panel" aria-labelledby="fiction-reviews-title">
      <div className="fiction-section-head"><h2 id="fiction-reviews-title">Reader reviews</h2></div>
      {user ? <details><summary>Write or update your review</summary>
        <form action={postReview.bind(null, slug)} className="fiction-form">
          <fieldset className="fiction-score-grid"><legend>Scores out of 5</legend>{scores.map(([key, label]) => <label key={key}>{label}<select name={key} defaultValue="5">{[5, 4, 3, 2, 1].map((value) => <option key={value} value={value}>{value}</option>)}</select></label>)}</fieldset>
          <label>Review<textarea name="review" rows={4} maxLength={3000} /></label><button className="fiction-button primary">Save review</button>
        </form></details> : <Link href={login}>Sign in to leave a review</Link>}
      {reviews.map((review) => <article key={review.userId} className="fiction-community-entry">
        <strong>{readerName(review.user)}</strong> · <span aria-label={`${review.overall} out of 5`}>★ {review.overall}</span> <small>Story {review.story} · Style {review.style} · Grammar {review.grammar} · Characters {review.characters}</small>
        {review.body && <p>{review.body}</p>}
        {user && <ReportForm slug={slug} target="review" id={review.userId} />}
      </article>)}
      {!reviews.length && <p className="fiction-muted">No reviews yet.</p>}
    </section>
    {user && <ReportForm slug={slug} target="book" id={book.id} />}
  </main>;
}
