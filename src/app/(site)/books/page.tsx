import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { publicBook, publicBookUrl, releasedChapters } from "@/lib/fiction/access";
import { BookCard } from "@/components/fiction/book-card";

export default async function BooksHome() {
  const books = await prisma.fictionBook.findMany({
    where: { ...publicBook, mature: false },
    orderBy: [{ featured: "desc" }, { createdAt: "desc" }], take: 5,
    include: { author: { select: { penName: true } } },
  });
  const featured = books.find((book) => book.featured);
  const updates = await prisma.fictionChapter.findMany({
    where: { ...releasedChapters(), book: { ...publicBook, mature: false, serial: true } },
    select: { id: true, title: true, position: true, releaseAt: true, book: { select: { title: true, slug: true, genre: true } } },
    orderBy: { releaseAt: "desc" }, take: 5,
  });
  return (
    <>
      <section className="fiction-hero">
        <div className="fiction-shell fiction-hero-inner">
          <div className="fiction-hero-copy">
            <p className="fiction-kicker">{featured ? "Featured fiction" : "EIE BOOKS & WEB NOVELS"}</p>
            <h1>{featured ? featured.title : "Find your next world."}</h1>
            <p>{featured ? featured.blurb : "Discover new fiction, follow your favourite web novels, and settle in with a complete e-book."}</p>
            <div className="fiction-actions">
              <Link className="fiction-button primary" href={featured ? publicBookUrl(featured.slug) : "/books/browse"}>{featured ? "Explore the story" : "Explore the catalogue"} <span aria-hidden="true">→</span></Link>
              {featured && <Link className="fiction-button ghost" href="/books/browse">Browse catalogue</Link>}
            </div>
          </div>
        </div>
      </section>
      <main className="fiction-shell fiction-home-grid" id="fiction-content">
        <section>
          <div className="fiction-section-head"><div><h2>Discover fiction</h2><p>Web novels and complete e-books</p></div><Link href="/books/browse">All titles <span aria-hidden="true">→</span></Link></div>
          {books.length ? <div className="fiction-shelf-grid">{books.slice(0, 4).map((book) => <BookCard book={book} key={book.id} />)}</div> : <div className="fiction-panel">Published titles will appear here. <Link href="/dashboard/author">Open the Author Studio</Link></div>}
        </section>
        <aside className="fiction-panel fiction-updates">
          <div className="fiction-section-head"><div><h2>Latest updates</h2><p>Newly released chapters</p></div></div>
          {updates.length ? updates.map(({ id, title, position, releaseAt, book }) => (
            <Link className="fiction-update" key={id} href={publicBookUrl(book.slug, position)}>
              <span><strong>{book.title}</strong><small>Chapter {position} · {title}</small></span>
              {releaseAt && <time dateTime={releaseAt.toISOString()}>{releaseAt.toLocaleDateString("en-AU", { day: "numeric", month: "short", timeZone: "Australia/Perth" })}</time>}
            </Link>
          )) : <p className="fiction-muted">New chapters will appear here as they are released.</p>}
          <Link className="fiction-text-link" href="/books/browse?sort=latest">Browse recent releases <span aria-hidden="true">→</span></Link>
        </aside>
      </main>
    </>
  );
}
