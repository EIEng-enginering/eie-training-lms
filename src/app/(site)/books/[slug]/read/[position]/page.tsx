import Link from "next/link";
import type { Metadata, Viewport } from "next";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { getActiveSessionUser } from "@/lib/session";
import { accessibleBook, bylineHref, bylineOf, publicBookUrl, releasedChapters, volumeAccess } from "@/lib/fiction/access";
import { postComment } from "@/lib/fiction/actions";
import { recordRead } from "@/lib/fiction/monitor";
import { readerName, ReportForm } from "@/components/fiction/community";
import { FictionProse } from "@/components/fiction/prose";
import { ReaderChrome } from "@/components/fiction/reader-chrome";
import { chapterPrice } from "@/lib/fiction/commerce";
import { unlockChapter } from "@/lib/fiction/commerce-actions";
import { TrackReading } from "@/components/fiction/track-reading";
import { parseReaderPreferences, readerAttributes, readerCookie, themeChrome, type ReaderPreferences } from "@/lib/fiction/reader-preferences";

type Props = { params: Promise<{ slug: string; position: string }>; searchParams: Promise<{ comments?: string; notice?: string; resume?: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug, position } = await params;
  const book = await accessibleBook(slug);
  if (!book || book.mature || book.visibility !== "PUBLIC" || !/^\d{1,7}$/.test(position)) return { title: "Chapter", robots: { index: false } };
  const chapter = await prisma.fictionChapter.findFirst({ where: { ...releasedChapters(), bookId: book.id, position: Number(position) }, select: { title: true } });
  // Metadata carries only the public chapter and book titles, never chapter text.
  return chapter ? { title: `${chapter.title} · ${book.title}`, description: `A chapter of ${book.title} by ${bylineOf(book)}.`, alternates: { canonical: publicBookUrl(slug, Number(position)) } } : { title: "Chapter", robots: { index: false } };
}

// The browser toolbar follows the reader theme. Both variants are always rendered so the client can retint them.
export async function generateViewport(): Promise<Viewport> {
  const { theme } = parseReaderPreferences((await cookies()).get(readerCookie)?.value);
  const light = theme === "auto" ? "#f8f5ee" : themeChrome[theme];
  const dark = theme === "auto" ? "#182321" : themeChrome[theme];
  return { themeColor: [{ media: "(prefers-color-scheme: light)", color: light }, { media: "(prefers-color-scheme: dark)", color: dark }], viewportFit: "cover" };
}

function readerStyle(preferences: ReaderPreferences) {
  return { "--reader-size": `${preferences.size}px`, "--reader-spacing": String(preferences.spacing) } as React.CSSProperties;
}

export default async function ChapterReader({ params, searchParams }: Props) {
  const { slug, position } = await params;
  if (!/^\d{1,7}$/.test(position)) notFound();
  const book = await accessibleBook(slug);
  if (!book) notFound();
  const number = Number(position);
  const where = { ...releasedChapters(), bookId: book.id };
  const query = await searchParams;
  const user = await getActiveSessionUser();
  const access = await volumeAccess(book, user?.id);
  const price = access.locks ? chapterPrice(book, number) : 0;
  const release = await prisma.fictionChapter.findFirst({ where: { ...where, position: number }, select: { id: true, title: true, part: true } });
  if (!release) notFound();
  const preferences = parseReaderPreferences((await cookies()).get(readerCookie)?.value);
  if (price && !access.entitled) {
    const unlocked = user && await prisma.fictionUnlock.findUnique({
      where: { userId_chapterId: { userId: user.id, chapterId: release.id } }, select: { userId: true },
    });
    if (!unlocked) return <main className="fiction-reader fiction-reader-locked" id="fiction-content" {...readerAttributes(preferences)} style={readerStyle(preferences)}><div className="fiction-shell fiction-page">
      <Link className="fiction-text-link" href={publicBookUrl(slug)}>← Chapter list</Link>
      <section className="fiction-panel">
        <p className="fiction-kicker">{book.title} · Chapter {number}</p>
        <div className="fiction-page-title"><h1>{release.title}</h1><p>Unlock this chapter for {price} credits.</p></div>
        {query.notice === "credits" && <p role="status" className="fiction-notice">Your wallet needs more credits to unlock this chapter.</p>}
        {!access.canUnlock && <p role="status" className="fiction-muted">Chapter unlocking is not available at the moment.</p>}
        <div className="fiction-actions">
          {user ? <>
            {access.canUnlock && <form action={unlockChapter.bind(null, slug, number)}><button className="fiction-button primary">Unlock · {price} credits</button></form>}
            {access.credits && <Link className="fiction-button outline" href="/books/credits">Get credits</Link>}
          </> : <Link className="fiction-button primary" href={`/login?redirectTo=${encodeURIComponent(publicBookUrl(slug, number))}`}>Sign in to unlock</Link>}
          {access.offer && <Link className="fiction-button outline" href={publicBookUrl(slug)}>View whole book</Link>}
        </div>
      </section>
    </div></main>;
  }
  const more = Number(query.comments);
  const commentPage = Number.isInteger(more) ? Math.max(1, Math.min(more, 100)) : 1;
  const [chapter, previous, next, released, shelf] = await Promise.all([
    prisma.fictionChapter.findFirst({ where: { ...where, position: number }, include: { comments: { where: { hidden: false }, include: { user: { select: { username: true } } }, orderBy: { createdAt: "desc" }, skip: (commentPage - 1) * 30, take: 31 } } }),
    prisma.fictionChapter.findFirst({ where: { ...where, position: { lt: number } }, orderBy: { position: "desc" }, select: { position: true, title: true } }),
    prisma.fictionChapter.findFirst({ where: { ...where, position: { gt: number } }, orderBy: { position: "asc" }, select: { position: true, title: true } }),
    // Contents lists only released chapter titles, which are already public on the book page.
    prisma.fictionChapter.findMany({ where, orderBy: { position: "asc" }, select: { position: true, title: true, part: true }, take: 2000 }),
    user && query.resume ? prisma.fictionShelf.findUnique({ where: { userId_bookId: { userId: user.id, bookId: book.id } }, select: { lastPosition: true, lastOffset: true } }) : null,
  ]);
  if (!chapter) notFound();
  await recordRead(book.id, number, user?.id);
  const prevUrl = previous ? publicBookUrl(slug, previous.position) : undefined;
  const nextUrl = next ? publicBookUrl(slug, next.position) : undefined;
  const resume = shelf?.lastPosition === number ? shelf.lastOffset ?? 0 : 0;
  const contents = released.map((entry) => ({ ...entry, url: publicBookUrl(slug, entry.position) }));
  const index = released.findIndex((entry) => entry.position === number);
  return <main id="fiction-reader" className="fiction-reader" {...readerAttributes(preferences)} data-chrome="shown" style={readerStyle(preferences)}>
    <ReaderChrome bookTitle={book.title} bookUrl={publicBookUrl(slug)} position={number} chapterTitle={chapter.title} words={chapter.wordCount}
      previous={prevUrl} next={nextUrl} contents={contents} initial={preferences} />
    <div className="fiction-read-shell">
      <article className="fiction-chapter" aria-labelledby="fiction-chapter-title">
        <header>
          <p className="fiction-kicker">{book.title}{chapter.part ? ` · ${chapter.part}` : ""} · Chapter {number}</p>
          <h1 id="fiction-chapter-title">{chapter.title}</h1>
          <p className="fiction-muted">By <Link href={bylineHref(book)}>{bylineOf(book)}</Link> · {Math.max(1, Math.ceil(chapter.wordCount / 230))} min read</p>
        </header>
        <div id="fiction-chapter-text"><FictionProse body={chapter.body} /></div>
      </article>
      <nav className="fiction-chapter-end" aria-label="Chapter navigation">
        <p>End of chapter {number}{index >= 0 ? ` · ${index + 1} of ${released.length} released` : ""}</p>
        {nextUrl ? <Link className="fiction-button primary" href={nextUrl} rel="next">Next chapter: {next?.title} <span aria-hidden="true">→</span></Link>
          : <p className="fiction-muted">You are up to date with this story.</p>}
        <div className="fiction-actions">
          {prevUrl && <Link className="fiction-button outline" href={prevUrl} rel="prev"><span aria-hidden="true">← </span>Previous<span className="fiction-sr-only">: {previous?.title}</span></Link>}
          <Link className="fiction-button outline" href={publicBookUrl(slug)}>Chapter list</Link>
        </div>
      </nav>
      {user && <TrackReading slug={slug} position={number} resume={resume} />}
      {!user && <p className="fiction-muted"><Link href={`/login?redirectTo=${encodeURIComponent(publicBookUrl(slug, number))}`}>Sign in</Link> to sync your reading position across devices.</p>}
      <section className="fiction-panel" id="comments" aria-labelledby="fiction-comments-title">
        <div className="fiction-section-head"><h2 id="fiction-comments-title">Chapter discussion</h2></div>
        {user ? <form action={postComment.bind(null, slug, number)} className="fiction-form"><label>Comment<textarea name="comment" rows={3} maxLength={2000} required /></label><button className="fiction-button primary">Post comment</button></form> :
          <Link href={`/login?redirectTo=${encodeURIComponent(publicBookUrl(slug, number))}`}>Sign in to join the discussion</Link>}
        {chapter.comments.slice(0, 30).map((comment) => <article key={comment.id} className="fiction-community-entry"><strong>{readerName(comment.user)}</strong> <time className="fiction-muted" dateTime={comment.createdAt.toISOString()}>{comment.createdAt.toLocaleDateString("en-AU", { timeZone: "Australia/Perth", day: "numeric", month: "short", year: "numeric" })}</time><p>{comment.body}</p>{user && <ReportForm slug={slug} target="comment" id={comment.id} />}</article>)}
        {!chapter.comments.length && <p className="fiction-muted">No comments yet.</p>}
        <nav className="fiction-pagination" aria-label="Comment pages">
          {commentPage > 1 && <Link href={`?comments=${commentPage - 1}#comments`}>Newer comments</Link>}
          {chapter.comments.length > 30 && <Link href={`?comments=${commentPage + 1}#comments`}>Older comments</Link>}
        </nav>
      </section>
      {user && <ReportForm slug={slug} target="chapter" id={chapter.id} />}
    </div>
  </main>;
}
