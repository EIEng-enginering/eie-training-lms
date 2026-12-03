import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { adultConfirmed, publicBook } from "@/lib/fiction/access";
import { confirmMature } from "@/lib/fiction/actions";
import { BookRow } from "@/components/fiction/book-card";
import { TagFilter } from "@/components/fiction/tag-filter";
import { MIN_RATINGS_TO_RANK, SORTS, rankCatalogue } from "@/lib/fiction/catalogue";
import { browseFacets } from "@/lib/fiction/terms";

type Query = Record<string, string | string[] | undefined>;

export default async function Browse({ searchParams }: { searchParams: Promise<Query> }) {
  const query = await searchParams;
  const one = (key: string) => { const value = query[key]; const text = Array.isArray(value) ? value[0] : value; return typeof text === "string" ? text.trim().slice(0, 100) : ""; };
  const many = (key: string) => { const value = query[key]; const list = Array.isArray(value) ? value : value ? [value] : []; return [...new Set(list.map((item) => item.trim().slice(0, 60)).filter(Boolean))].slice(0, 20); };
  const q = one("q");
  const genres = many("genre");
  const tags = many("tag");
  const excludeTags = many("xtag");
  const sort = SORTS.some((item) => item.value === one("sort")) ? one("sort") : "";
  const status = one("status");
  const format = one("format");
  const series = ["first", "standalone", "series"].includes(one("series")) ? one("series") : "";
  const warnings = one("warning");
  const perPage = one("per") === "40" ? 40 : 20;
  const page = Math.min(1000, Math.max(1, Math.floor(Number(one("page")) || 1)));
  const minWords = Math.min(10_000_000, Math.max(0, Math.floor(Number(one("words")) || 0)));
  const minRating = Math.min(5, Math.max(0, Number(one("rating")) || 0));
  const mature = await adultConfirmed();
  const visible = { ...publicBook, ...(mature ? {} : { mature: false }) };
  const [facets, ranking] = await Promise.all([
    browseFacets(mature),
    rankCatalogue({ keywords: q, genre: "", tag: "", genres, tags, excludeTags, series, sort, status, format, excludedWarning: warnings, minWords, minRating, mature }, page, perPage),
  ]);
  const ids = ranking.ids;
  const [results, chapterStats, reviewStats] = await Promise.all([
    prisma.fictionBook.findMany({ where: { ...visible, id: { in: ids } }, include: { author: { select: { penName: true } } } }),
    prisma.fictionChapter.groupBy({ by: ["bookId"], where: { bookId: { in: ids }, hidden: false, releaseAt: { lte: new Date() } }, _sum: { wordCount: true }, _count: { _all: true }, _max: { releaseAt: true } }),
    prisma.fictionReview.groupBy({ by: ["bookId"], where: { bookId: { in: ids }, hidden: false }, _avg: { overall: true }, _count: { _all: true } }),
  ]);
  const ordered = results.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
  const chapters = new Map(chapterStats.map((row) => [row.bookId, row]));
  const reviews = new Map(reviewStats.map((row) => [row.bookId, row]));
  const pages = Math.max(1, Math.ceil(ranking.total / perPage));

  const current = { q, sort, status, format, series, warning: warnings, per: perPage === 40 ? "40" : "", words: minWords ? String(minWords) : "", rating: minRating ? String(minRating) : "" };
  const href = (changes: { genre?: string[]; tag?: string[]; xtag?: string[]; page?: number; drop?: string[] } = {}) => {
    const params = new URLSearchParams();
    const merged: Record<string, string> = { ...current };
    for (const key of changes.drop ?? []) merged[key] = "";
    for (const [key, value] of Object.entries(merged)) if (value) params.set(key, value);
    for (const genre of changes.genre ?? genres) params.append("genre", genre);
    for (const tag of changes.tag ?? tags) params.append("tag", tag);
    for (const tag of changes.xtag ?? excludeTags) params.append("xtag", tag);
    if (changes.page && changes.page > 1) params.set("page", String(changes.page));
    const text = params.toString();
    return `/books/browse${text ? `?${text}` : ""}`;
  };
  const chips: { label: string; to: string }[] = [
    ...genres.map((genre) => ({ label: genre, to: href({ genre: genres.filter((item) => item !== genre) }) })),
    ...tags.map((tag) => ({ label: `+ ${tag}`, to: href({ tag: tags.filter((item) => item !== tag) }) })),
    ...excludeTags.map((tag) => ({ label: `− ${tag}`, to: href({ xtag: excludeTags.filter((item) => item !== tag) }) })),
    ...(q ? [{ label: `“${q}”`, to: href({ drop: ["q"] }) }] : []),
    ...(status ? [{ label: status[0] + status.slice(1).toLowerCase(), to: href({ drop: ["status"] }) }] : []),
    ...(format ? [{ label: format === "ebook" ? "E-books" : "Web novels", to: href({ drop: ["format"] }) }] : []),
    ...(series ? [{ label: series === "first" ? "Book 1s and standalone" : series === "series" ? "Series books" : "Standalone", to: href({ drop: ["series"] }) }] : []),
    ...(minWords ? [{ label: `${minWords.toLocaleString("en-AU")}+ words`, to: href({ drop: ["words"] }) }] : []),
    ...(minRating ? [{ label: `${minRating}★ or higher`, to: href({ drop: ["rating"] }) }] : []),
  ];

  return (
    <main className="fiction-shell fiction-page">
      <div className="fiction-page-title"><h1>Browse fiction</h1><p>Find a web novel, a series or a finished book.</p></div>
      <div className="fiction-browse-layout">
        <form className="fiction-panel fiction-sidebar" method="get">
          <label>Search<input type="search" name="q" defaultValue={q} placeholder="Title, author or keyword" /></label>
          <label>Sort by<select name="sort" defaultValue={sort}>{SORTS.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}</select></label>
          <details open><summary>Genre</summary>
            <div className="fiction-checklist">{facets.genres.map((genre) => (
              <label key={genre.name}><input type="checkbox" name="genre" value={genre.name} defaultChecked={genres.includes(genre.name)} /> {genre.name} <small>{genre.count}</small></label>
            ))}</div>
          </details>
          <details open><summary>Tags</summary><TagFilter tags={facets.tags} include={tags} exclude={excludeTags} /></details>
          <details open><summary>More filters</summary>
            <label>Status<select name="status" defaultValue={status}><option value="">Any status</option><option value="ONGOING">Ongoing</option><option value="COMPLETE">Complete</option><option value="HIATUS">Hiatus</option></select></label>
            <label>Format<select name="format" defaultValue={format}><option value="">All formats</option><option value="serial">Web novels</option><option value="ebook">E-books</option></select></label>
            <label>Series<select name="series" defaultValue={series}><option value="">All books</option><option value="first">Book 1 of each series + standalone</option><option value="series">Only books in a series</option><option value="standalone">Only standalone books</option></select></label>
            <label>Minimum words<input type="number" min={0} max={10000000} step={1000} name="words" defaultValue={minWords || undefined} placeholder="e.g. 50000" /></label>
            <label>Minimum rating<select name="rating" defaultValue={String(minRating)}><option value="0">Any rating</option>{[1, 2, 3, 4, 5].map((score) => <option key={score} value={score}>{score} or higher</option>)}</select></label>
            <label>Per page<select name="per" defaultValue={perPage === 40 ? "40" : ""}><option value="">20</option><option value="40">40</option></select></label>
            {warnings && <input type="hidden" name="warning" value={warnings} />}
          </details>
          <button className="fiction-button primary">Apply filters</button>
          <Link className="fiction-text-link" href="/books/browse">Clear all</Link>
        </form>
        <section aria-label="Results">
          {!mature && <details className="fiction-mature"><summary>Include 18+ fiction</summary><form action={confirmMature} className="fiction-actions"><label><input type="checkbox" name="confirm" required /> I confirm I am 18 or older.</label><button className="fiction-button outline">Show mature titles</button></form></details>}
          <div className="fiction-section-head"><h2>{ranking.total.toLocaleString("en-AU")} {ranking.total === 1 ? "title" : "titles"}</h2>{sort === "top" && <small className="fiction-muted">Books need {MIN_RATINGS_TO_RANK} ratings to be ranked.</small>}</div>
          {chips.length > 0 && <p className="fiction-active">{chips.map((chip) => <Link key={chip.label} className="fiction-chip active" href={chip.to} aria-label={`Remove filter ${chip.label}`}>{chip.label} ×</Link>)}</p>}
          {ordered.length ? <div className="fiction-results">{ordered.map((book) => {
            const c = chapters.get(book.id);
            const r = reviews.get(book.id);
            return <BookRow key={book.id} book={book} stats={{ words: c?._sum.wordCount ?? 0, chapters: c?._count._all ?? 0, updated: c?._max.releaseAt ?? null, rating: r?._avg.overall ? Number(r._avg.overall) : null, reviews: r?._count._all ?? 0 }} />;
          })}</div> : <div className="fiction-panel">No titles match these filters. <Link className="fiction-text-link" href="/books/browse">Clear all filters</Link></div>}
          <nav className="fiction-pagination" aria-label="Catalogue pages">
            {page > 1 && <Link className="fiction-button outline" href={href({ page: page - 1 })}>Previous</Link>}
            <span>Page {page} of {pages}</span>
            {page < pages && <Link className="fiction-button outline" href={href({ page: page + 1 })}>Next</Link>}
          </nav>
        </section>
      </div>
    </main>
  );
}
