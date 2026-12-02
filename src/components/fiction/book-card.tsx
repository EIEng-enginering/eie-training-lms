/* eslint-disable @next/next/no-img-element */
import Link from "next/link";
import { bylineOf, publicBookUrl } from "@/lib/fiction/access";
import { seriesUrl } from "@/lib/fiction/series";

export type CoverBook = { slug: string; title: string; coverKey: string | null; art: string | null; byline?: string | null; seriesName?: string | null; seriesOrder?: number | null; author: { penName: string } };
export type CatalogueBook = CoverBook & { genre: string; ebook: boolean; serial: boolean; status: string };

export function BookCover({ book }: { book: CoverBook }) {
  const tone = ["gateway", "city", "mountains", "stars"].includes(book.art ?? "") ? book.art : null;
  return (
    <div className={`fiction-cover ${tone ?? ""}`}>
      {/* Nothing is drawn over a cover picture: the title, pen name and book number are always shown in text beside or below the thumbnail.
          A book with no cover image yet shows its clear background picture. Text is drawn only when there is no picture at all. */}
      {book.coverKey ? <img src={`/api/fiction/${book.slug}/cover`} alt={`Cover of ${book.title}`} loading="lazy" width={360} height={525} /> :
        tone ? <span className="fiction-cover-art" role="img" aria-label={`Cover of ${book.title}`} /> :
          <span className="fiction-cover-type"><strong>{book.title}</strong><small>{bylineOf(book)}</small></span>}
    </div>
  );
}

export function BookCard({ book }: { book: CatalogueBook }) {
  const status = book.status === "COMPLETE" ? "Complete" : book.status === "HIATUS" ? "Hiatus" : "Ongoing";
  return (
    <article className="fiction-card">
      <Link href={publicBookUrl(book.slug)} className="fiction-card-link">
        <BookCover book={book} />
        <span className="fiction-card-title">{book.title}</span>
      </Link>
      <span className="fiction-muted">{bylineOf(book)}</span>
      {book.seriesName ? <span className="fiction-card-series">{book.seriesOrder ? `Book ${book.seriesOrder} · ` : ""}{book.seriesName}</span> : null}
      <div className="fiction-card-meta"><span>{book.genre}</span><span>{book.serial ? status : "E-book"}</span></div>
    </article>
  );
}

export type BrowseBook = CatalogueBook & {
  genres: string[]; tags: string[]; blurb: string; id: string; authorId?: string;
};
export type BrowseStats = { words: number; chapters: number; updated: Date | null; rating: number | null; reviews: number };

const compact = (value: number) => value >= 1_000_000 ? `${(value / 1_000_000).toFixed(1)}M` : value >= 1000 ? `${Math.round(value / 100) / 10}k` : String(value);
const snippet = (text: string, length = 240) => {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > length ? `${flat.slice(0, flat.lastIndexOf(" ", length))}…` : flat;
};

/** A browse result: cover, title, genres and tags, a short blurb and the numbers readers look at first. */
export function BookRow({ book, stats }: { book: BrowseBook; stats?: BrowseStats }) {
  const status = book.status === "COMPLETE" ? "Complete" : book.status === "HIATUS" ? "Hiatus" : "Ongoing";
  return (
    <article className="fiction-row">
      <Link href={publicBookUrl(book.slug)} className="fiction-row-cover" tabIndex={-1} aria-hidden="true"><BookCover book={book} /></Link>
      <div className="fiction-row-body">
        <h3><Link href={publicBookUrl(book.slug)}>{book.title}</Link></h3>
        <p className="fiction-row-by">by {bylineOf(book)}{book.seriesName ? <> · {book.authorId ? <Link className="fiction-card-series" href={seriesUrl(book.authorId, book.seriesName)}>{book.seriesOrder ? `Book ${book.seriesOrder} of ` : ""}{book.seriesName}</Link> : <span className="fiction-card-series">{book.seriesName}</span>}</> : null}</p>
        <div className="fiction-tag-chips">
          {[book.genre, ...book.genres].map((genre) => <Link key={genre} className="fiction-chip genre" href={`/books/browse?genre=${encodeURIComponent(genre)}`}>{genre}</Link>)}
          {book.tags.slice(0, 6).map((tag) => <Link key={tag} className="fiction-chip" href={`/books/browse?tag=${encodeURIComponent(tag)}`}>{tag}</Link>)}
        </div>
        <p className="fiction-row-blurb">{snippet(book.blurb)}</p>
        <p className="fiction-row-stats">
          <span>{book.serial ? status : "E-book"}</span>
          {stats ? <><span>{compact(stats.words)} words</span><span>{stats.chapters} {stats.chapters === 1 ? "chapter" : "chapters"}</span></> : null}
          {stats?.rating ? <span>★ {stats.rating.toFixed(1)} ({stats.reviews})</span> : null}
          {stats?.updated ? <span>Updated {stats.updated.toLocaleDateString("en-AU", { day: "numeric", month: "short", year: "numeric" })}</span> : null}
        </p>
      </div>
    </article>
  );
}
