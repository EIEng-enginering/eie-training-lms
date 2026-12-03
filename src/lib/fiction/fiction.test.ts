import JSZip from "jszip";
import { describe, expect, it } from "vitest";
import { authorShareCents, chapterPrice, creditPacks } from "./commerce";
import { importManuscript, manuscriptLimit } from "./manuscript";

async function zipFile(name: string, entries: Record<string, string>) {
  const zip = new JSZip();
  for (const [path, contents] of Object.entries(entries)) zip.file(path, contents);
  const blob = await zip.generateAsync({ type: "uint8array", streamFiles: true, compression: "DEFLATE" });
  return new File([Uint8Array.from(blob)], name);
}

describe("fiction manuscript import", () => {
  it("splits adjacent Markdown headings and treats script tags as literal text", async () => {
    const file = new File(["# Chapter One\nThe gate opened.\n# Chapter Two\n<script>literal text</script>"], "draft.md");
    await expect(importManuscript(file)).resolves.toEqual([
      { title: "Chapter One", body: "The gate opened." },
      { title: "Chapter Two", body: "<script>literal text</script>" },
    ]);
  });

  it("splits DOCX on headings and decodes escaped text", async () => {
    const file = await zipFile("draft.docx", { "word/document.xml": '<w:document><w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>The Gate</w:t></w:r></w:p><w:p><w:r><w:t>Wind &amp; rain.</w:t></w:r></w:p></w:document>' });
    await expect(importManuscript(file)).resolves.toEqual([{ title: "The Gate", body: "Wind & rain." }]);
  });

  it("uses the EPUB spine order and strips active markup", async () => {
    const file = await zipFile("draft.epub", {
      "META-INF/container.xml": '<container><rootfile full-path="OPS/book.opf"/></container>',
      "OPS/book.opf": '<package><manifest><item id="a" href="a.xhtml"/><item id="b" href="b.xhtml"/></manifest><spine><itemref idref="b"/><itemref idref="a"/></spine></package>',
      "OPS/a.xhtml": "<body><h1>Second</h1><p>Bind the door.</p></body>",
      "OPS/b.xhtml": "<body><h1>First</h1><p>Look out.</p><script>alert(0)</script></body>",
    });
    await expect(importManuscript(file)).resolves.toEqual([
      { title: "First", body: "Look out." }, { title: "Second", body: "Bind the door." },
    ]);
  });

  it("rejects oversized expanded archives and invalid archives", async () => {
    const large = await zipFile("draft.docx", { "word/document.xml": "a".repeat(manuscriptLimit + 1) });
    await expect(importManuscript(large)).rejects.toThrow("Unsupported archive entry");
    await expect(importManuscript(new File(["wrong"], "draft.epub"))).rejects.toThrow("Invalid manuscript archive");
  });
});

describe("fiction pricing", () => {
  it("keeps an opening free and prices the configured boundary", () => {
    const book = { firstPaidChapter: 5, chapterCredits: 8 };
    expect([chapterPrice(book, 4), chapterPrice(book, 5), chapterPrice(book, 6)]).toEqual([0, 8, 8]);
    expect(chapterPrice({ firstPaidChapter: null, chapterCredits: null }, 12)).toBe(0);
  });

  it("uses a uniform credit price and rounds the author share to cents", () => {
    expect(creditPacks.map(({ price, credits }) => price * 100 / credits)).toEqual([10, 10, 10]);
    expect(authorShareCents(999)).toBe(699);
  });
});
