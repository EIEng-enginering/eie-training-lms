import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { adultConfirmed, publicBook } from "@/lib/fiction/access";
import { BookCard } from "@/components/fiction/book-card";
import { seriesAnchor } from "@/lib/fiction/series";

type Props = { params: Promise<{ authorId: string }> };

// Only approved author profiles on active accounts are public.
async function publicAuthor(authorId: string) {
  if (!/^[a-z0-9]{8,40}$/i.test(authorId)) return null;
  return prisma.fictionAuthor.findFirst({
    where: { userId: authorId, approval: "APPROVED", user: { accountStatus: "ACTIVE" } },
    select: { userId: true, penName: true, bio: true },
  });
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const author = await publicAuthor((await params).authorId);
  if (!author) return { title: "Author", robots: { index: false } };
  return { title: `${author.penName} · Author`, description: author.bio.slice(0, 155) };
}

export default async function AuthorProfile({ params }: Props) {
  const author = await publicAuthor((await params).authorId);
  if (!author) notFound();
  const mature = await adultConfirmed();
  const books = await prisma.fictionBook.findMany({
    where: { ...publicBook, authorId: author.userId, ...(mature ? {} : { mature: false }) },
    orderBy: [{ seriesName: "asc" }, { seriesOrder: "asc" }, { createdAt: "desc" }], take: 100,
    include: { author: { select: { penName: true } } },
  });
  const series = new Map<string, typeof books>();
  const standalone: typeof books = [];
  for (const book of books) {
    if (book.seriesName) series.set(book.seriesName, [...(series.get(book.seriesName) ?? []), book]);
    else standalone.push(book);
  }
  return <main className="fiction-shell fiction-page" id="fiction-content">
    <Link className="fiction-text-link" href="/books/browse">← Browse fiction</Link>
    <div className="fiction-page-title"><p className="fiction-kicker">Author</p><h1>{author.penName}</h1><p className="whitespace-pre-line">{author.bio}</p></div>
    {[...series].map(([name, volumes]) => <section key={name} className="fiction-panel" id={seriesAnchor(name)} aria-labelledby={`${seriesAnchor(name)}-title`}>
      <div className="fiction-section-head"><h2 id={`${seriesAnchor(name)}-title`}>{name}</h2><span className="fiction-muted">Series · {volumes.length} {volumes.length === 1 ? "volume" : "volumes"}</span></div>
      <div className="fiction-shelf-grid">{volumes.map((book) => <BookCard key={book.id} book={book} />)}</div>
    </section>)}
    {!!standalone.length && <section className="fiction-panel" aria-labelledby="fiction-standalone-title">
      <div className="fiction-section-head"><h2 id="fiction-standalone-title">{series.size ? "Other titles" : "Titles"}</h2></div>
      <div className="fiction-shelf-grid">{standalone.map((book) => <BookCard key={book.id} book={book} />)}</div>
    </section>}
    {!books.length && <p className="fiction-panel">This author has no published titles yet.</p>}
  </main>;
}
