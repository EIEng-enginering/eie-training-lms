import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { adultConfirmed, bylineOf, publicBookUrl, releasedChapters, viewerBookScope } from "@/lib/fiction/access";
import { BookRow } from "@/components/fiction/book-card";
import { seriesAnchor } from "@/lib/fiction/series";

/** All the books of one series by one author, in reading order, with the totals and a "start here" button. */
export default async function SeriesPage({ params }: { params: Promise<{ authorId: string; slug: string }> }) {
  const { authorId, slug } = await params;
  const scope = await viewerBookScope();
  const books = await prisma.fictionBook.findMany({
    where: { ...scope, authorId, seriesName: { not: null }, ...(await adultConfirmed() ? {} : { mature: false }) },
    include: { author: { select: { penName: true, userId: true } } },
    orderBy: [{ seriesOrder: "asc" }, { createdAt: "asc" }],
  });
  const volumes = books.filter((book) => book.seriesName && seriesAnchor(book.seriesName) === `series-${slug}`);
  if (!volumes.length) notFound();
  const ids = volumes.map((book) => book.id);
  const [chapterStats, reviewStats] = await Promise.all([
    prisma.fictionChapter.groupBy({ by: ["bookId"], where: { bookId: { in: ids }, ...releasedChapters() }, _sum: { wordCount: true }, _count: { _all: true }, _max: { releaseAt: true } }),
    prisma.fictionReview.groupBy({ by: ["bookId"], where: { bookId: { in: ids }, hidden: false }, _avg: { overall: true }, _count: { _all: true } }),
  ]);
  const chapters = new Map(chapterStats.map((row) => [row.bookId, row]));
  const reviews = new Map(reviewStats.map((row) => [row.bookId, row]));
  const words = chapterStats.reduce((sum, row) => sum + (row._sum.wordCount ?? 0), 0);
  const totalChapters = chapterStats.reduce((sum, row) => sum + row._count._all, 0);
  const first = volumes[0];
  const numbers = volumes.map((book) => book.seriesOrder).filter((value): value is number => value !== null);
  const gaps: number[] = [];
  for (let at = 1; at <= Math.max(0, ...numbers); at += 1) if (!numbers.includes(at)) gaps.push(at);
  const genres = [...new Set(volumes.flatMap((book) => [book.genre, ...book.genres]))].slice(0, 6);

  return (
    <main className="fiction-shell fiction-page">
      <Link className="fiction-text-link" href="/books/browse">← Browse fiction</Link>
      <div className="fiction-page-title">
        <p className="fiction-kicker">Series</p>
        <h1>{first.seriesName}</h1>
        <p>by {bylineOf(first)} · {volumes.length} {volumes.length === 1 ? "book" : "books"} · {words.toLocaleString("en-AU")} words · {totalChapters.toLocaleString("en-AU")} chapters</p>
        <div className="fiction-tag-chips">{genres.map((genre) => <Link key={genre} className="fiction-chip genre" href={`/books/browse?genre=${encodeURIComponent(genre)}`}>{genre}</Link>)}</div>
      </div>
      <div className="fiction-actions">
        <Link className="fiction-button primary" href={publicBookUrl(first.slug)}>Start with {first.seriesOrder ? `Book ${first.seriesOrder}` : first.title}</Link>
      </div>
      {gaps.length > 0 && <p className="fiction-muted">Not yet on EIE: {gaps.map((n) => `Book ${n}`).join(", ")}.</p>}
      <div className="fiction-results">
        {volumes.map((book) => {
          const c = chapters.get(book.id);
          const r = reviews.get(book.id);
          return <BookRow key={book.id} book={book} stats={{ words: c?._sum.wordCount ?? 0, chapters: c?._count._all ?? 0, updated: c?._max.releaseAt ?? null, rating: r?._avg.overall ? Number(r._avg.overall) : null, reviews: r?._count._all ?? 0 }} />;
        })}
      </div>
    </main>
  );
}
