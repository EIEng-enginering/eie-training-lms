import type { MetadataRoute } from "next";
import { prisma } from "@/lib/prisma";
import { publicBook, publicBookUrl } from "@/lib/fiction/access";
import { siteConfig } from "@/lib/site";

export const dynamic = "force-dynamic";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const pages = new Set([...siteConfig.nav.map(({ href }) => href), "/books/browse"]);
  const books = await prisma.fictionBook.findMany({
    where: { ...publicBook, mature: false }, select: { slug: true, updatedAt: true },
    orderBy: [{ updatedAt: "desc" }, { id: "asc" }], take: 10_000,
  });
  return [
    ...Array.from(pages, (href) => ({ url: new URL(href, siteConfig.url).toString() })),
    ...books.map(({ slug, updatedAt }) => ({ url: new URL(publicBookUrl(slug), siteConfig.url).toString(), lastModified: updatedAt })),
  ];
}
