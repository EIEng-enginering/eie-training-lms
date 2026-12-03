import Link from "next/link";
import type { Metadata } from "next";
import { prisma } from "@/lib/prisma";
import { getActiveSessionUser } from "@/lib/session";
import { fictionCapabilities, fictionSettings } from "@/lib/fiction/commerce";
import { unreadAlertCount } from "@/lib/fiction/alerts";
import { adultConfirmed } from "@/lib/fiction/access";
import "./books.css";

export const metadata: Metadata = {
  title: "Books & Web Novels",
  description: "Discover fiction, follow web novels and explore finished e-books from EIE and independent authors.",
};

export default async function BooksLayout({ children }: { children: React.ReactNode }) {
  const [settings, user] = await Promise.all([fictionSettings(prisma), getActiveSessionUser()]);
  const capabilities = fictionCapabilities(settings);
  const sales = capabilities.credits || capabilities.unlock;
  const unread = user ? await unreadAlertCount(user.id, await adultConfirmed()) : 0;
  return (
    <div className="fiction">
      <a className="fiction-skip" href="#fiction-main">Skip to fiction content</a>
      <nav className="fiction-nav" aria-label="Books and web novels">
        <div className="fiction-shell fiction-nav-inner">
          <Link href="/books" className="fiction-brand"><span aria-hidden="true">EIE</span> Books &amp; Web Novels</Link>
          <div className="fiction-nav-links">
            <Link href="/books/browse">Browse</Link>
            <Link href={unread ? "/books/library?view=updates" : "/books/library"}>My Library{unread > 0 && <> <span className="fiction-badge" aria-hidden="true">{unread > 99 ? "99+" : unread}</span><span className="fiction-sr-only">, {unread} new chapter {unread === 1 ? "alert" : "alerts"}</span></>}</Link>
            {sales && <Link href="/books/credits">Credits</Link>}
            <Link href="/dashboard/author" className="fiction-button outline">Author Studio</Link>
          </div>
        </div>
      </nav>
      <div id="fiction-main" tabIndex={-1}>{children}</div>
      <div className="fiction-shell fiction-foot"><Link href="/books/policy">Publishing and community policies</Link></div>
    </div>
  );
}
