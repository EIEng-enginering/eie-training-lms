import { inflateRawSync } from "node:zlib";
import path from "node:path";

export const manuscriptLimit = 64 * 1024 * 1024;
export const chapterLimit = 120_000;
export type Draft = { title: string; body: string; part?: string };
export type ManuscriptAnalysis = { drafts: Draft[]; notices: string[] };

export function countWords(body: string) {
  return body.trim().split(/\s+/u).filter(Boolean).length;
}

// XML core entities plus the HTML entities most often found in exported EPUB text.
const namedEntities: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", mdash: "\u2014", ndash: "\u2013", hellip: "\u2026",
  lsquo: "\u2018", rsquo: "\u2019", ldquo: "\u201c", rdquo: "\u201d", copy: "\u00a9", reg: "\u00ae", trade: "\u2122",
  eacute: "\u00e9", egrave: "\u00e8", aacute: "\u00e1", agrave: "\u00e0", iacute: "\u00ed", oacute: "\u00f3", uacute: "\u00fa",
  ccedil: "\u00e7", ntilde: "\u00f1", uuml: "\u00fc", ouml: "\u00f6", auml: "\u00e4", szlig: "\u00df", middot: "\u00b7",
  bull: "\u2022", deg: "\u00b0", times: "\u00d7", shy: "", zwnj: "", zwj: "", thinsp: "\u2009", ensp: "\u2002", emsp: "\u2003",
};

function decode(text: string) {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]{2,8});/gi, (entity, name: string) => {
    const named: Record<string, string> = namedEntities;
    if (!name.startsWith("#")) return Object.hasOwn(named, name.toLowerCase()) ? named[name.toLowerCase()] : entity;
    const value = name[1].toLowerCase() === "x" ? parseInt(name.slice(2), 16) : Number(name.slice(1));
    return value > 0 && value <= 0x10ffff && !(value >= 0xd800 && value <= 0xdfff)
      ? String.fromCodePoint(value)
      : entity;
  });
}

// Read the central directory first so streamed ZIP entries are supported.
// Cap actual decompressed output before allocating text or interpreting document markup.
function openArchive(bytes: Buffer) {
  const entries = new Map<string, Buffer>();
  const spans: { start: number; end: number }[] = [];
  let end = bytes.length - 22;
  while (end >= Math.max(0, bytes.length - 65_557)) {
    if (bytes.readUInt32LE(end) === 0x06054b50 && end + 22 + bytes.readUInt16LE(end + 20) === bytes.length) break;
    end--;
  }
  if (end < Math.max(0, bytes.length - 65_557) || bytes.readUInt32LE(end + 4) !== 0) {
    throw new Error("Invalid manuscript archive.");
  }
  const count = bytes.readUInt16LE(end + 10);
  let central = bytes.readUInt32LE(end + 16);
  const centralStart = central;
  if (!count || count > 1500 || count !== bytes.readUInt16LE(end + 8) ||
      central + bytes.readUInt32LE(end + 12) !== end) throw new Error("Invalid manuscript archive index.");
  let total = 0;
  for (let index = 0; index < count; index++) {
    if (central + 46 > end || bytes.readUInt32LE(central) !== 0x02014b50) throw new Error("Invalid archive entry.");
    const flags = bytes.readUInt16LE(central + 8);
    const method = bytes.readUInt16LE(central + 10);
    const size = bytes.readUInt32LE(central + 20);
    const expanded = bytes.readUInt32LE(central + 24);
    const nameLength = bytes.readUInt16LE(central + 28);
    const local = bytes.readUInt32LE(central + 42);
    const next = central + 46 + nameLength + bytes.readUInt16LE(central + 30) + bytes.readUInt16LE(central + 32);
    if (flags & 1 || next > end || local + 30 > centralStart ||
        bytes.readUInt32LE(local) !== 0x04034b50 || bytes.readUInt16LE(local + 6) !== flags ||
        bytes.readUInt16LE(local + 8) !== method || bytes.readUInt16LE(local + 26) !== nameLength ||
        expanded > manuscriptLimit - total) throw new Error("Unsupported archive entry.");
    const nameBytes = bytes.subarray(central + 46, central + 46 + nameLength);
    const name = nameBytes.toString("utf8");
    const start = local + 30 + nameLength + bytes.readUInt16LE(local + 28);
    if (start + size > centralStart || !nameBytes.equals(bytes.subarray(local + 30, local + 30 + nameLength)) ||
        !name || name.startsWith("/") || name.includes("\\") || name.split("/").includes("..") || entries.has(name)) {
      throw new Error("Invalid archive entry path.");
    }
    const packed = bytes.subarray(start, start + size);
    const content = method === 0 ? packed :
      method === 8 ? inflateRawSync(packed, { maxOutputLength: Math.max(1, expanded) }) : null;
    if (!content || content.length !== expanded) throw new Error("Invalid expanded manuscript entry.");
    entries.set(name, content);
    spans.push({ start: local, end: start + size });
    total += content.length;
    central = next;
  }
  spans.sort((first, second) => first.start - second.start);
  if (central !== end || spans.some((span, index) => index > 0 && span.start < spans[index - 1].end)) {
    throw new Error("Overlapping or invalid archive entries.");
  }
  return entries;
}

type Run = { text: string; bold: boolean; italic: boolean; size?: number };
type Block =
  | { kind: "heading"; level: number; text: string }
  | { kind: "paragraph"; text: string; candidate?: "chapter" | "part"; size?: number; plain: string }
  | { kind: "break" }
  | { kind: "title"; text: string }
  | { kind: "document"; title: string };

export const sceneBreak = "***";
const chapterCue = /^(?:chapter\s+(?:[ivxlcdm]+|\d+|[a-z]+(?:-[a-z]+)?)\b|prologue\b|epilogue\b|interlude\b)/i;
const partCue = /^(?:part|book|volume|act)\s+(?:[ivxlcdm]+|\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\b/i;
const breakCue = /^(?:[*#~•·◆❧⁂_\-–—]\s*){1,7}$/u;

function attribute(markup: string, name: string) {
  return markup.match(new RegExp(`(?:^|[\\s<])${name.replace(":", "\\:")}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, "i"))?.slice(1).find((value) => value !== undefined);
}

function plainText(text: string) {
  return text.replace(/(\*{1,3})(\S(?:[^*\n]*?\S)?)\1/g, "$2").replace(/\s+/g, " ").trim();
}

// Merge adjacent runs with the same emphasis, then mark bold, italic and bold-italic text.
function renderRuns(runs: Run[]) {
  const merged: Run[] = [];
  for (const run of runs) {
    if (!run.text) continue;
    const last = merged.at(-1);
    if (last && last.bold === run.bold && last.italic === run.italic) last.text += run.text;
    else merged.push({ ...run });
  }
  return merged.map(({ text, bold, italic }) => {
    if (!bold && !italic) return text;
    const marker = bold && italic ? "***" : bold ? "**" : "*";
    return text.split("\n").map((line) => line.replace(/^(\s*)(\S[\s\S]*?\S|\S)?(\s*)$/, (all, leading: string, content: string | undefined, trailing: string) =>
      content ? `${leading}${marker}${content}${marker}${trailing}` : all)).join("\n");
  }).join("").replace(/[ \t]*\n[ \t]*/g, "\n").replace(/[ \t]{2,}/g, " ").trim();
}

function paragraph(text: string, size?: number): Block {
  const plain = plainText(text);
  if (plain && plain.length <= 15 && breakCue.test(plain)) return { kind: "break" };
  const cue = plain.length <= 80 && !/[.,;]$/.test(plain) ? partCue.test(plain) ? "part" : chapterCue.test(plain) ? "chapter" : undefined : undefined;
  return { kind: "paragraph", text, plain, ...(cue ? { candidate: cue } : {}), ...(size ? { size } : {}) };
}

type Section = { title: string; part?: string; paragraphs: string[] };

// Turn a stream of headings and paragraphs into draft chapters.
// The most common heading level that introduces text is the chapter level. Shallower
// headings, or empty "Part/Book/Volume" headings, become part labels. Deeper headings stay
// in the chapter as bold sub-headings.
function assemble(source: Block[], fallback: string, notices: string[]): Draft[] {
  let blocks = source.filter((block) => block.kind !== "paragraph" || block.plain);
  const titles = blocks.filter((block) => block.kind === "title");
  if (titles.length) notices.push(`Book title “${titles[0].text.slice(0, 120)}” was recognised and kept out of the chapter text.`);
  blocks = blocks.filter((block) => block.kind !== "title");
  if (!blocks.some((block) => block.kind === "heading")) {
    const sized = [...new Set(blocks.flatMap((block) => block.kind === "paragraph" && block.size ? [block.size] : []))].sort((a, b) => b - a);
    if (sized.length) {
      blocks = blocks.map((block) => block.kind === "paragraph" && block.size ? { kind: "heading", level: sized.indexOf(block.size) + 1, text: block.plain } : block);
      notices.push("Chapter headings were recognised from their heading formatting.");
    } else if (blocks.some((block) => block.kind === "paragraph" && block.candidate)) {
      blocks = blocks.map((block) => block.kind === "paragraph" && block.candidate ? { kind: "heading", level: block.candidate === "part" ? 1 : 2, text: block.plain } : block);
      notices.push("Chapter headings were recognised from lines such as “Chapter 1” because the file has no heading styles.");
    } else if (blocks.filter((block) => block.kind === "document").length > 1) {
      blocks = blocks.map((block) => block.kind === "document" ? { kind: "heading", level: 1, text: block.title } : block);
      notices.push("The file has no chapter headings, so each section of the e-book became a draft chapter.");
    }
  }
  blocks = blocks.filter((block) => block.kind !== "document");
  const next = (index: number) => blocks.slice(index + 1).find(() => true);
  const levels = blocks.flatMap((block, index) => block.kind === "heading" && next(index)?.kind === "paragraph" ? [block.level] : []);
  const counts = new Map<number, number>();
  for (const level of levels) counts.set(level, (counts.get(level) ?? 0) + 1);
  const chapterLevel = [...counts].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]?.[0] ?? Infinity;
  const drafts: Draft[] = [];
  const preamble: string[] = [];
  let part: string | undefined;
  let current: Section | null = null;
  const hasHeadings = blocks.some((block) => block.kind === "heading");
  const flush = () => {
    if (!current) return;
    const paragraphs = current.paragraphs;
    while (paragraphs[0] === sceneBreak) paragraphs.shift();
    while (paragraphs.at(-1) === sceneBreak) paragraphs.pop();
    if (paragraphs.length) drafts.push({ title: current.title, body: paragraphs.join("\n\n"), ...(current.part ? { part: current.part } : {}) });
    current = null;
  };
  for (const [index, block] of blocks.entries()) {
    if (block.kind === "heading") {
      const text = block.text.replace(/\s+/g, " ").trim().slice(0, 160);
      const following = next(index);
      const isPart = block.level < chapterLevel ||
        (following?.kind === "heading" && following.level === block.level && partCue.test(text) && !partCue.test(following.text));
      if (block.level > chapterLevel && current) {
        current.paragraphs.push(`**${text}**`);
        continue;
      }
      flush();
      if (isPart) part = text;
      else current = { title: text || `Chapter ${drafts.length + 1}`, part, paragraphs: [] };
      continue;
    }
    if (block.kind !== "paragraph" && block.kind !== "break") continue;
    const text = block.kind === "break" ? sceneBreak : block.text;
    if (!current) {
      if (hasHeadings) {
        if (text !== sceneBreak) preamble.push(text);
        continue;
      }
      current = { title: fallback, paragraphs: [] };
    }
    if (text === sceneBreak && current.paragraphs.at(-1) === sceneBreak) continue;
    current.paragraphs.push(text);
  }
  flush();
  if (preamble.length) {
    const words = countWords(preamble.join(" "));
    if (words > 400) {
      drafts.unshift({ title: "Opening", body: preamble.join("\n\n") });
      notices.push(`Text before the first chapter heading (${words.toLocaleString("en-AU")} words) became a draft titled “Opening”.`);
    } else {
      notices.push(`Front matter before the first chapter heading was left out: “${plainText(preamble.join(" ")).slice(0, 100)}”.`);
    }
  }
  return drafts;
}

function hardWrap(text: string, size: number) {
  const pieces: string[] = [];
  let rest = text;
  while (rest.length > size) {
    const cut = Math.max(rest.lastIndexOf(" ", size), Math.floor(size / 2));
    pieces.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  if (rest) pieces.push(rest);
  return pieces;
}

// Long chapters are split at paragraph breaks into evenly sized drafts instead of failing the import.
function splitLong(drafts: Draft[], notices: string[]) {
  return drafts.flatMap((draft) => {
    if (draft.body.length <= chapterLimit) return [draft];
    const paragraphs = draft.body.split("\n\n").flatMap((text) => text.length > chapterLimit * 0.9 ? hardWrap(text, Math.floor(chapterLimit * 0.9)) : [text]);
    const target = Math.ceil(draft.body.length / Math.ceil(draft.body.length / (chapterLimit * 0.9)));
    const pieces: string[][] = [];
    let piece: string[] = [];
    let size = 0;
    for (const text of paragraphs) {
      if (piece.length && (size + text.length + 2 > chapterLimit || size >= target)) {
        pieces.push(piece);
        piece = [];
        size = 0;
      }
      if (!piece.length && text === sceneBreak) continue;
      piece.push(text);
      size += text.length + 2;
    }
    if (piece.length) pieces.push(piece);
    notices.push(`“${draft.title}” is longer than ${chapterLimit.toLocaleString("en-AU")} characters, so it was split into ${pieces.length} drafts at paragraph breaks.`);
    return pieces.map((lines, index) => {
      while (lines.at(-1) === sceneBreak) lines.pop();
      return { ...draft, title: `${draft.title.slice(0, 148)} (${index + 1} of ${pieces.length})`, body: lines.join("\n\n") };
    });
  });
}

// ---------- Markdown ----------
function markdownInline(text: string) {
  return text
    .replace(/(^|[^\w*_\\])__(?=\S)([^_\n]*?\S)__(?![\w*_])/g, "$1**$2**")
    .replace(/(^|[^\w*_\\])_(?=\S)([^_\n]*?\S)_(?![\w*_])/g, "$1*$2*");
}

function markdownBlocks(source: string) {
  const blocks: Block[] = [];
  let text = source.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const front = text.match(/^---\n([\s\S]*?)\n(?:---|\.\.\.)\n/);
  if (front) {
    const title = front[1].match(/^title:\s*["']?(.+?)["']?\s*$/m)?.[1];
    if (title) blocks.push({ kind: "title", text: title });
    text = text.slice(front[0].length);
  }
  let buffer: string[] = [];
  const flush = () => {
    if (buffer.length) blocks.push(paragraph(markdownInline(buffer.join("\n").trim())));
    buffer = [];
  };
  for (const line of text.split("\n")) {
    const atx = line.match(/^ {0,3}(#{1,6})\s+(.*?)(?:\s+#+)?\s*$/);
    if (!line.trim()) flush();
    else if (atx) {
      flush();
      blocks.push({ kind: "heading", level: atx[1].length, text: plainText(markdownInline(atx[2])) });
    } else if (buffer.length === 1 && /^ {0,3}(=+|-+)\s*$/.test(line)) {
      blocks.push({ kind: "heading", level: line.trim().startsWith("=") ? 1 : 2, text: plainText(markdownInline(buffer[0])) });
      buffer = [];
    } else if (!buffer.length && /^ {0,3}(?:(?:\*\s*){3,}|(?:-\s*){3,}|(?:_\s*){3,})$/.test(line)) {
      blocks.push({ kind: "break" });
    } else buffer.push(line.trim());
  }
  flush();
  return blocks;
}

// ---------- Word ----------
type WordStyle = { level?: number; title?: boolean; bold?: boolean; italic?: boolean };

function flag(properties: string, tag: string) {
  const element = properties.match(new RegExp(`<w:${tag}(?=[\\s/>])[^>]*>`))?.[0];
  return element ? !/w:val\s*=\s*["'](?:0|false|off|none)["']/i.test(element) : undefined;
}

function wordStyles(xml: string) {
  type Raw = { name: string; basedOn?: string; outline?: number; bold?: boolean; italic?: boolean };
  const raw = new Map<string, Raw>();
  for (const [style] of xml.matchAll(/<w:style\b[^>]*>[\s\S]*?<\/w:style>/g)) {
    const id = attribute(style.match(/<w:style\b[^>]*>/)?.[0] ?? "", "w:styleId");
    if (!id) continue;
    const outline = style.match(/<w:outlineLvl\b[^>]*w:val\s*=\s*["'](\d)["']/)?.[1];
    const properties = style.match(/<w:rPr>[\s\S]*?<\/w:rPr>/)?.[0] ?? "";
    raw.set(id, {
      name: attribute(style.match(/<w:name\b[^>]*>/)?.[0] ?? "", "w:val") ?? id,
      basedOn: attribute(style.match(/<w:basedOn\b[^>]*>/)?.[0] ?? "", "w:val"),
      outline: outline === undefined ? undefined : Number(outline),
      bold: flag(properties, "b"), italic: flag(properties, "i"),
    });
  }
  const resolved = new Map<string, WordStyle>();
  const resolve = (id: string, depth = 0): WordStyle => {
    const cached = resolved.get(id);
    if (cached) return cached;
    const style = raw.get(id);
    if (!style || depth > 12) return {};
    const parent = style.basedOn ? resolve(style.basedOn, depth + 1) : {};
    const named = style.name.match(/^heading\s*([1-6])$/i)?.[1] ?? id.match(/^Heading([1-6])$/)?.[1];
    const result: WordStyle = {
      level: style.outline !== undefined && style.outline < 6 ? style.outline + 1 : named ? Number(named) : parent.level,
      title: /^(?:title|subtitle)$/i.test(style.name) || /^(?:Title|Subtitle)$/.test(id),
      bold: style.bold ?? parent.bold, italic: style.italic ?? parent.italic,
    };
    resolved.set(id, result);
    return result;
  };
  for (const id of raw.keys()) resolve(id);
  return resolved;
}

function wordRun(run: string, styles: Map<string, WordStyle>): Run {
  const properties = run.match(/<w:rPr>[\s\S]*?<\/w:rPr>/)?.[0] ?? "";
  const characterStyle = styles.get(attribute(properties.match(/<w:rStyle\b[^>]*>/)?.[0] ?? "", "w:val") ?? "");
  const text = [...run.matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>|<w:(tab|br|cr|noBreakHyphen)\b([^>]*)\/?>/g)]
    .map((match) => match[2] === "tab" ? " " : match[2] === "noBreakHyphen" ? "-" :
      match[2] ? /w:type\s*=\s*["'](?:page|column)["']/.test(match[3] ?? "") ? "" : "\n" : decode(match[1]))
    .join("");
  return { text, bold: flag(properties, "b") ?? characterStyle?.bold ?? false, italic: flag(properties, "i") ?? characterStyle?.italic ?? false };
}

function wordBlocks(document: string, stylesXml: string) {
  const styles = wordStyles(stylesXml);
  const xml = document.replace(/<mc:Fallback>[\s\S]*?<\/mc:Fallback>/g, "").replace(/<w:del\b[^>]*>[\s\S]*?<\/w:del>/g, "");
  const blocks: Block[] = [];
  for (const [block] of xml.matchAll(/<w:p(?:\s[^>]*)?\/>|<w:p(?:\s[^>]*)?>[\s\S]*?<\/w:p>/g)) {
    if (!block.includes("</w:p>")) continue;
    const properties = block.match(/<w:pPr>[\s\S]*?<\/w:pPr>/)?.[0] ?? "";
    const styleId = attribute(properties.match(/<w:pStyle\b[^>]*>/)?.[0] ?? "", "w:val") ?? "";
    // Fall back to Word's built-in style ids when styles.xml is missing or does not define them.
    const builtIn = styleId.match(/^heading\s*([1-6])$/i)?.[1];
    const style = styles.get(styleId) ?? (builtIn ? { level: Number(builtIn) } : /^(?:Title|Subtitle)$/i.test(styleId) ? { title: true } : undefined);
    const outline = properties.match(/<w:outlineLvl\b[^>]*w:val\s*=\s*["'](\d)["']/)?.[1];
    const level = outline !== undefined && Number(outline) < 6 ? Number(outline) + 1 : style?.level;
    const runs = [...block.replace(/<w:pPr>[\s\S]*?<\/w:pPr>/, "").matchAll(/<w:r(?:\s[^>]*)?>[\s\S]*?<\/w:r>/g)].map(([run]) => wordRun(run, styles));
    const text = renderRuns(runs);
    const plain = plainText(text);
    if (!plain) continue;
    if (style?.title) blocks.push({ kind: "title", text: plain });
    else if (level) blocks.push({ kind: "heading", level, text: plain });
    else blocks.push(paragraph(text));
  }
  return blocks;
}

// ---------- EPUB ----------
type Emphasis = { bold?: boolean; italic?: boolean; size?: number };
const skippedSections = /\b(?:toc|landmarks|page-list|loi|lot|cover|titlepage|halftitlepage|copyright-page|footnotes?|endnotes?|rearnotes?)\b/i;
const blockTags = new Set(["p", "div", "li", "blockquote", "section", "article", "aside", "header", "footer", "figure", "figcaption",
  "h1", "h2", "h3", "h4", "h5", "h6", "td", "th", "tr", "table", "ul", "ol", "dd", "dt", "dl", "pre", "body", "main"]);
const rawTags = new Set(["script", "style", "head", "svg", "math", "nav", "title"]);

function declarations(css: string): Emphasis {
  const size = css.match(/font-size\s*:\s*([\d.]+)\s*(pt|px|em|rem|%)/i);
  const factor = size ? { pt: 1, px: 0.75, em: 12, rem: 12, "%": 0.12 }[size[2].toLowerCase() as "pt"] : 0;
  return {
    italic: /font-style\s*:\s*(?:italic|oblique)/i.test(css) ? true : /font-style\s*:\s*normal/i.test(css) ? false : undefined,
    bold: /font-weight\s*:\s*(?:bold|bolder|[6-9]00)/i.test(css) ? true : /font-weight\s*:\s*(?:normal|[1-4]00)/i.test(css) ? false : undefined,
    size: size ? Number(size[1]) * factor : undefined,
  };
}

function stylesheet(css: string, classes: Map<string, Emphasis>) {
  for (const [, selectors, body] of css.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}@]+)\{([^}]*)\}/g)) {
    const rule = declarations(body);
    for (const selector of selectors.split(",")) {
      const name = selector.trim().match(/^[a-z0-9]*\.([\w-]+)$/i)?.[1];
      if (name) classes.set(name, { ...classes.get(name), ...Object.fromEntries(Object.entries(rule).filter(([, value]) => value !== undefined)) });
    }
  }
}

function xhtmlBlocks(markup: string, classes: Map<string, Emphasis>, notices: Set<string>) {
  const blocks: Block[] = [];
  const stack: { tag: string; emphasis: Emphasis }[] = [];
  let runs: Run[] = [];
  let heading = 0;
  let skip: { tag: string; depth: number } | null = null;
  const current = () => stack.reduce<Emphasis>((state, { emphasis }) => ({
    bold: emphasis.bold ?? state.bold, italic: emphasis.italic ?? state.italic, size: emphasis.size ?? state.size,
  }), {});
  const flush = () => {
    const text = renderRuns(runs);
    const plain = plainText(text);
    if (plain) {
      if (heading) blocks.push({ kind: "heading", level: heading, text: plain });
      else {
        const visible = runs.filter((run) => run.text.trim());
        const size = visible.length && plain.length <= 120 && visible.every((run) => run.bold && (run.size ?? 0) >= 13) ? Math.min(...visible.map((run) => run.size ?? 0)) : undefined;
        blocks.push(paragraph(text, size));
      }
    }
    runs = [];
    heading = 0;
  };
  for (const match of markup.matchAll(/<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>|<(\/?)([a-zA-Z][\w:.-]*)((?:[^>"']|"[^"]*"|'[^']*')*?)(\/?)>|([^<]+)/g)) {
    const [, cdata, closing, rawName, attributes = "", selfClosing, text] = match;
    const tag = rawName?.toLowerCase().replace(/^.*:/, "");
    if (skip) {
      if (tag === skip.tag && !selfClosing) skip.depth += closing ? -1 : 1;
      if (skip.depth === 0) skip = null;
      continue;
    }
    if (text !== undefined || cdata !== undefined) {
      const value = decode(text ?? cdata ?? "").replace(/\s+/g, " ");
      if (value) runs.push({ text: value, bold: Boolean(current().bold), italic: Boolean(current().italic), size: current().size });
      continue;
    }
    if (!tag) continue;
    if (!closing) {
      const type = attribute(attributes, "epub:type") ?? attribute(attributes, "role") ?? "";
      if (rawTags.has(tag) || (skippedSections.test(type) && tag !== "body")) {
        if (skippedSections.test(type)) notices.add(/titlepage/i.test(type) ? "The e-book title page was left out of the chapters." : "E-book navigation, notes and cover pages were left out of the chapters.");
        if (!selfClosing) skip = { tag, depth: 1 };
        continue;
      }
      if (tag === "br") { runs.push({ text: "\n", bold: false, italic: false }); continue; }
      if (tag === "hr") { flush(); blocks.push({ kind: "break" }); continue; }
      if (tag === "img") {
        const label = `${attribute(attributes, "alt") ?? ""} ${attribute(attributes, "class") ?? ""}`;
        if (/^[\s*#~•·◆❧⁂]+$/.test(attribute(attributes, "alt") ?? "x") || /\b(?:scene|break|ornament|separator|divider)\b/i.test(label)) {
          flush();
          blocks.push({ kind: "break" });
        }
        continue;
      }
    }
    const isBlock = blockTags.has(tag);
    if (closing) {
      if (isBlock) flush();
      const index = stack.map(({ tag: name }) => name).lastIndexOf(tag);
      if (index >= 0) stack.length = index;
      continue;
    }
    if (isBlock) flush();
    if (/^h[1-6]$/.test(tag)) heading = Number(tag[1]);
    if (selfClosing) continue;
    const emphasis: Emphasis = /^(?:em|i|cite|dfn|var)$/.test(tag) ? { italic: true } : /^(?:strong|b)$/.test(tag) ? { bold: true } : {};
    for (const name of (attribute(attributes, "class") ?? "").split(/\s+/).filter(Boolean)) {
      const rule = classes.get(name);
      if (rule) Object.assign(emphasis, Object.fromEntries(Object.entries(rule).filter(([, value]) => value !== undefined)));
      else if (/^(?:italic|italics|emphasis|em|i)$/i.test(name)) emphasis.italic = true;
      else if (/^(?:bold|strong|b)$/i.test(name)) emphasis.bold = true;
    }
    Object.assign(emphasis, Object.fromEntries(Object.entries(declarations(attribute(attributes, "style") ?? "")).filter(([, value]) => value !== undefined)));
    stack.push({ tag, emphasis });
  }
  flush();
  return blocks;
}

function epubBlocks(read: (name: string) => string, has: (name: string) => boolean, notices: string[]) {
  const rootfile = attribute(read("META-INF/container.xml").match(/<rootfile\b[^>]*>/i)?.[0] ?? "", "full-path");
  if (!rootfile) throw new Error("The EPUB has no package document.");
  const opf = read(rootfile);
  const base = path.posix.dirname(rootfile);
  const resolve = (href: string, from = base) => path.posix.normalize(path.posix.join(from, decodeURIComponent(href.split("#")[0])));
  const manifest = new Map([...opf.matchAll(/<item\b[^>]*>/gi)].map(([item]) => [attribute(item, "id") ?? "", {
    href: attribute(item, "href") ?? "", type: attribute(item, "media-type") ?? "", properties: attribute(item, "properties") ?? "",
  }]));
  const classes = new Map<string, Emphasis>();
  for (const item of manifest.values()) {
    if (item.type === "text/css" && has(resolve(item.href))) stylesheet(read(resolve(item.href)), classes);
  }
  const labels = new Map<string, string>();
  const nav = [...manifest.values()].find((item) => /\bnav\b/.test(item.properties));
  if (nav && has(resolve(nav.href))) {
    const navPath = resolve(nav.href);
    for (const [, href, label] of read(navPath).matchAll(/<a\b[^>]*href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
      const target = resolve(href, path.posix.dirname(navPath));
      if (!labels.has(target)) labels.set(target, decode(label.replace(/<[^>]*>/g, "")).replace(/\s+/g, " ").trim());
    }
  }
  const skipped = new Set<string>();
  const blocks: Block[] = [];
  for (const [itemref] of opf.matchAll(/<itemref\b[^>]*>/gi)) {
    if (attribute(itemref, "linear") === "no") continue;
    const item = manifest.get(attribute(itemref, "idref") ?? "");
    if (!item || /\bnav\b/.test(item.properties) || !/(?:x?html)/i.test(item.type || "xhtml")) {
      if (item && /\bnav\b/.test(item.properties)) skipped.add("The e-book table of contents was left out of the chapters.");
      continue;
    }
    const file = resolve(item.href);
    const document = read(file);
    const local = new Map(classes);
    for (const [, css] of document.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)) stylesheet(css, local);
    const bodyTag = document.match(/<body\b[^>]*>/i)?.[0] ?? "";
    if (skippedSections.test(attribute(bodyTag, "epub:type") ?? "")) {
      skipped.add("E-book cover, title and navigation pages were left out of the chapters.");
      continue;
    }
    const title = labels.get(file) ?? decode(document.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? "").trim();
    blocks.push({ kind: "document", title: (title && !/\.x?html?$/i.test(title) ? title : `Chapter ${blocks.filter((block) => block.kind === "document").length + 1}`).slice(0, 160) });
    blocks.push(...xhtmlBlocks(document.match(/<body\b[^>]*>([\s\S]*?)<\/body>/i)?.[1] ?? "", local, skipped));
  }
  notices.push(...skipped);
  return blocks;
}

export async function analyseManuscript(file: File): Promise<ManuscriptAnalysis> {
  if (!file.size || file.size > manuscriptLimit) throw new Error("Choose a manuscript up to 8 MB.");
  const filename = file.name;
  const extension = path.extname(filename).toLowerCase();
  const fallback = (path.basename(filename, extension).replace(/[_-]+/g, " ").trim() || "Untitled").slice(0, 160);
  const bytes = Buffer.from(await file.arrayBuffer());
  const notices: string[] = [];
  let blocks: Block[];
  if (extension === ".md" || extension === ".markdown") {
    blocks = markdownBlocks(bytes.toString("utf8"));
  } else if (extension === ".docx" || extension === ".epub") {
    const archive = openArchive(bytes);
    const has = (name: string) => archive.has(name);
    const read = (name: string) => {
      const entry = archive.get(name);
      if (!entry) throw new Error("A required document section is missing.");
      return entry.toString("utf8");
    };
    blocks = extension === ".docx"
      ? wordBlocks(read("word/document.xml"), has("word/styles.xml") ? read("word/styles.xml") : "")
      : epubBlocks(read, has, notices);
  } else {
    throw new Error("Choose a DOCX, Markdown or EPUB manuscript.");
  }
  const drafts = splitLong(assemble(blocks, fallback, notices), notices);
  if (!drafts.length) throw new Error("No chapter text was found in this manuscript.");
  if (drafts.length > 500) throw new Error("Import between 1 and 500 chapters, up to 120,000 characters each.");
  return { drafts, notices };
}

export async function importManuscript(file: File): Promise<Draft[]> {
  return (await analyseManuscript(file)).drafts;
}
