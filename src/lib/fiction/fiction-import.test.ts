import { readFile } from "node:fs/promises";
import path from "node:path";
import JSZip from "jszip";
import { describe, expect, it } from "vitest";
import { analyseManuscript, chapterLimit, sceneBreak } from "./manuscript";
import { fictionCapabilities, fictionProductPurchasable } from "./commerce";
import { parseReaderPreferences, readerAttributes, readerDefaults, readerThemes, serializeReaderPreferences, themeDetails, type ReaderPreferences } from "./reader-preferences";

// Short versions of one original test novel exported by Word (python-docx), a custom
// "Chapter Heading" style, LibreOffice, Markdown, ebooklib, pandoc and LibreOffice EPUB.
// test-fixtures/fiction/generate.py rebuilds them.
const fixtures = path.join(process.cwd(), "test-fixtures", "fiction");
const formats = [
  "cartographers-lantern-word.docx", "cartographers-lantern-custom-style.docx", "cartographers-lantern-libreoffice.docx",
  "cartographers-lantern.md", "cartographers-lantern-ebooklib.epub", "cartographers-lantern-pandoc.epub", "cartographers-lantern-libreoffice.epub",
];
const titles = ["Chapter 1: The Blank Oval", "Chapter 2: A Road With No Shadows", "Chapter 3: The Keeper", "Chapter 4: The Long Night", "Chapter 5: Morning in Hartwick"];
const parts = ["Part One: The Forest", "Part One: The Forest", "Part One: The Forest", "Part Two: The Other Side", "Part Two: The Other Side"];

async function fixture(name: string) {
  return new File([new Uint8Array(await readFile(path.join(fixtures, name)))], name);
}

async function zipFile(name: string, entries: Record<string, string>) {
  const zip = new JSZip();
  for (const [entry, contents] of Object.entries(entries)) zip.file(entry, contents);
  return new File([Uint8Array.from(await zip.generateAsync({ type: "uint8array" }))], name);
}

const normalise = (text: string) => text.replace(/[‘’]/g, "'").replace(/[“”]/g, "\"");

describe("real manuscript formats", () => {
  it.each(formats)("imports %s into five chapters with parts and emphasis", async (name) => {
    const { drafts } = await analyseManuscript(await fixture(name));
    expect(drafts.map(({ title }) => title)).toEqual(titles);
    expect(drafts.map(({ part }) => part)).toEqual(parts);
    const first = drafts[0].body;
    expect(first).toContain("_if you hear your name, walk on._".replace(/_/g, "*"));
    expect(first).toContain("**did not**");
    expect(first).toContain("***Return***");
    expect(first.split("\n\n")).toContain(sceneBreak);
    expect(first).not.toMatch(/<|&amp;|by EIE Test Author|Contents/);
    for (const draft of drafts) expect(draft.body).not.toContain(draft.title);
  });

  it("produces the same chapter text from every format", async () => {
    const bodies = await Promise.all(formats.map(async (name) => (await analyseManuscript(await fixture(name))).drafts.map(({ body }) => normalise(body))));
    for (const body of bodies.slice(1)) expect(body).toEqual(bodies[0]);
  });
});

describe("manuscript structure", () => {
  it("splits a chapter longer than the chapter limit at paragraph breaks", async () => {
    const paragraph = "The lantern burned low while the river argued with the stones. ".repeat(40).trim();
    const body = Array.from({ length: 120 }, () => paragraph).join("\n\n");
    const { drafts, notices } = await analyseManuscript(new File([`# One\n\n${body}\n\n# Two\n\nShort.`], "long.md"));
    expect(drafts.length).toBeGreaterThan(2);
    expect(drafts.every((draft) => draft.body.length <= chapterLimit)).toBe(true);
    expect(drafts[0].title).toMatch(/^One \(1 of \d\)$/);
    expect(drafts.at(-1)).toEqual({ title: "Two", body: "Short." });
    expect(drafts.slice(0, -1).map(({ body: text }) => text).join("\n\n")).toBe(body);
    expect(notices.some((notice) => notice.includes("split"))).toBe(true);
  });

  it("keeps short front matter out and long front matter as an opening chapter", async () => {
    const short = await analyseManuscript(new File(["Dedicated to the river.\n\n# One\n\nText."], "front.md"));
    expect(short.drafts).toEqual([{ title: "One", body: "Text." }]);
    const prologue = Array.from({ length: 50 }, () => "Before the first chapter the forest kept its own counsel.").join(" ");
    const long = await analyseManuscript(new File([`${prologue}\n\n# One\n\nText.`], "front.md"));
    expect(long.drafts.map(({ title }) => title)).toEqual(["Opening", "One"]);
  });

  it("handles Word self-closing paragraphs, styles from styles.xml and tracked deletions", async () => {
    const file = await zipFile("styled.docx", {
      "word/styles.xml": '<w:styles><w:style w:styleId="Chap"><w:name w:val="Chapter Heading"/><w:pPr><w:outlineLvl w:val="0"/></w:pPr></w:style><w:style w:type="character" w:styleId="Em"><w:name w:val="Emphasis"/><w:rPr><w:i/></w:rPr></w:style></w:styles>',
      "word/document.xml": '<w:document><w:body><w:p/><w:p><w:pPr><w:pStyle w:val="Chap"/></w:pPr><w:r><w:t>Arrival</w:t></w:r></w:p><w:p><w:r><w:t xml:space="preserve">She was </w:t></w:r><w:r><w:rPr><w:rStyle w:val="Em"/></w:rPr><w:t>late</w:t></w:r><w:del><w:r><w:delText>deleted</w:delText></w:r></w:del><w:r><w:t>.</w:t></w:r></w:p><w:p/></w:body></w:document>',
    });
    expect((await analyseManuscript(file)).drafts).toEqual([{ title: "Arrival", body: "She was *late*." }]);
  });

  it("skips EPUB navigation and splits several chapters in one XHTML file", async () => {
    const file = await zipFile("multi.epub", {
      "META-INF/container.xml": '<container><rootfiles><rootfile full-path="OEBPS/content.opf"/></rootfiles></container>',
      "OEBPS/content.opf": '<package><manifest><item id="nav" href="nav.xhtml" properties="nav"/><item id="c" href="c.xhtml"/><item id="css" href="s.css" media-type="text/css"/></manifest><spine><itemref idref="nav"/><itemref idref="c"/></spine></package>',
      "OEBPS/s.css": ".it { font-style: italic }",
      "OEBPS/nav.xhtml": '<html><body><nav epub:type="toc"><ol><li>One</li><li>Two</li></ol></nav></body></html>',
      "OEBPS/c.xhtml": '<html><head><link href="s.css" rel="stylesheet"/></head><body><h2>One</h2><p>A <span class="it">quiet</span> start.</p><hr/><p>After.</p><h2>Two</h2><p>End.</p></body></html>',
    });
    expect((await analyseManuscript(file)).drafts).toEqual([
      { title: "One", body: `A *quiet* start.\n\n${sceneBreak}\n\nAfter.` },
      { title: "Two", body: "End." },
    ]);
  });
});

describe("fiction capability switches", () => {
  const all = { salesEnabled: true, chapterLocksEnabled: true, creditSalesEnabled: true, bookSalesEnabled: true, payoutsEnabled: false };

  it("keeps every paid capability off by default", () => {
    expect(fictionCapabilities(null)).toEqual({ locks: false, unlock: false, credits: false, bookOffers: false, books: false, payouts: false });
  });

  it("separates chapter locks, credit sales and e-book sales and requires the deployment flag for payments", () => {
    const previous = process.env.ENABLE_FICTION_COMMERCE;
    try {
      process.env.ENABLE_FICTION_COMMERCE = "false";
      expect(fictionCapabilities(all)).toMatchObject({ locks: true, unlock: false, credits: false, books: false });
      expect(fictionProductPurchasable(all, "FICTION_CREDITS")).toBe(false);
      process.env.ENABLE_FICTION_COMMERCE = "true";
      expect(fictionCapabilities({ ...all, creditSalesEnabled: false })).toMatchObject({ locks: true, unlock: true, credits: false, books: true });
      expect(fictionProductPurchasable({ ...all, bookSalesEnabled: false }, "FICTION_BOOK")).toBe(false);
      expect(fictionProductPurchasable(all, "FICTION_BOOK")).toBe(true);
      expect(fictionCapabilities({ ...all, salesEnabled: false })).toMatchObject({ locks: false, unlock: false, credits: false, books: false });
    } finally {
      if (previous === undefined) delete process.env.ENABLE_FICTION_COMMERCE;
      else process.env.ENABLE_FICTION_COMMERCE = previous;
    }
  });
});

describe("reader preferences", () => {
  it("round-trips valid preferences and rejects out-of-range values", () => {
    const chosen: ReaderPreferences = { theme: "night", size: 24, spacing: 2, font: "legible", width: "narrow", justify: true, indent: true, bold: false, gestures: true };
    expect(parseReaderPreferences(serializeReaderPreferences(chosen))).toEqual(chosen);
    expect(parseReaderPreferences("neon|90|9|comic|huge|x|y|z|w")).toEqual(readerDefaults);
    expect(parseReaderPreferences(undefined)).toEqual(readerDefaults);
    expect(readerDefaults.theme).toBe("auto");
  });
  it("reads Rev B four-field cookies and keeps every theme distinct", () => {
    expect(parseReaderPreferences("sepia|24|2|sans")).toEqual({ ...readerDefaults, theme: "sepia", size: 24, spacing: 2, font: "sans" });
    expect(parseReaderPreferences("dark|20|1.75|serif").theme).toBe("dark");
    expect(new Set(readerThemes.map((theme) => themeDetails[theme].background)).size).toBe(readerThemes.length);
    for (const theme of readerThemes) expect(themeDetails[theme].label.length).toBeGreaterThan(2);
  });
  it("exposes server-rendered data attributes", () => {
    expect(readerAttributes({ ...readerDefaults, justify: true, bold: true })).toMatchObject({ "data-theme": "auto", "data-justify": "on", "data-bold": "on", "data-indent": "off" });
  });
});
