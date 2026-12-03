"""Generate ORIGINAL test manuscripts (no third-party text) for EIE fiction import checks.
Outputs DOCX (python-docx + custom outline-level style), DOCX via LibreOffice round-trip,
Markdown, EPUB3 (ebooklib, nav in spine, multi-chapter file, class-based italics),
EPUB via pandoc, EPUB via LibreOffice, and a PDF edition."""
import random, subprocess, shutil, os, copy
from docx import Document
from docx.enum.style import WD_STYLE_TYPE
from docx.oxml.ns import qn
from docx.oxml import OxmlElement
from ebooklib import epub
import pypandoc

random.seed(20261201)
TITLE = "The Cartographer's Lantern"
AUTHOR = "EIE Test Author"
subjects = ["The lantern", "Elin", "The surveyor's map", "A crow on the arch", "The keeper", "Wind off the ridge", "The old road", "Her compass"]
verbs = ["leaned toward", "remembered", "refused", "circled", "measured", "whispered about", "outlasted", "carried"]
objects = ["the blank oval on the chart", "a door that was not there yesterday", "the second set of footprints", "every unmarked hill", "the warm light between the trees", "a name scratched into old paint", "the tidy flourish of the surveyor's pen"]
tails = ["before the bell in Hartwick rang.", "and the forest let it.", "as if it had always been waiting.", "though nobody had asked it to.", "until the shadows lost their nerve.", "while the river argued with the stones."]
def sentence(): return f"{random.choice(subjects)} {random.choice(verbs)} {random.choice(objects)} {random.choice(tails)}"
def paragraph(n=5): return " ".join(sentence() for _ in range(n))

# Each chapter: list of paragraphs; a paragraph is a list of (text, style) runs; "***" = scene break.
def chapter(num_paras, long=False):
    paras = []
    for i in range(num_paras):
        if i == 2:
            paras.append([("She read the warning twice: ", None), ("if you hear your name, walk on.", "i"), (" Then she ", None), ("did not", "b"), (" walk on.", None)])
        elif i == 3:
            paras.append([("The keeper said only one word, ", None), ("Return", "bi"), (", and the lamps agreed \u2014 \u2018quietly\u2019 & at once.", None)])
        elif i == num_paras // 2:
            paras.append("***")
        else:
            paras.append([(paragraph(9 if long else 5), None)])
    return paras

book = [
    ("part", "Part One: The Forest"),
    ("chapter", "Chapter 1: The Blank Oval", chapter(8)),
    ("chapter", "Chapter 2: A Road With No Shadows", chapter(7)),
    ("chapter", "Chapter 3: The Keeper", chapter(6), True),  # heading contains an italic run
    ("part", "Part Two: The Other Side"),
    ("chapter", "Chapter 4: The Long Night", chapter(330 if os.environ.get("SHORT") != "1" else 12, long=os.environ.get("SHORT") != "1")),  # > 120,000 characters unless SHORT=1
    ("chapter", "Chapter 5: Morning in Hartwick", chapter(6)),
]

def plain(runs): return "".join(t for t, _ in runs)
def md_runs(runs):
    out = []
    for t, s in runs:
        out.append(f"***{t}***" if s == "bi" else f"**{t}**" if s == "b" else f"_{t}_" if s == "i" else t)
    return "".join(out)
def html_runs(runs, klass=False):
    out = []
    for t, s in runs:
        t = t.replace("&", "&amp;")
        if s == "bi": out.append(f"<strong><em>{t}</em></strong>")
        elif s == "b": out.append(f"<b>{t}</b>")
        elif s == "i": out.append(f'<span class="italic">{t}</span>' if klass else f"<em>{t}</em>")
        else: out.append(t)
    return "".join(out)

# ---------- DOCX (python-docx, Word built-in Heading 1/Heading 2, Title) ----------
def build_docx(path, custom_style=False):
    d = Document()
    d.add_paragraph(TITLE, style="Title")
    d.add_paragraph(f"by {AUTHOR}")
    if custom_style:
        st = d.styles.add_style("Chapter Heading", WD_STYLE_TYPE.PARAGRAPH)
        st.base_style = d.styles["Normal"]
        ppr = st.element.get_or_add_pPr()
        lvl = OxmlElement("w:outlineLvl"); lvl.set(qn("w:val"), "1"); ppr.append(lvl)
        st.font.size = 280000
    for entry in book:
        if entry[0] == "part":
            d.add_paragraph(entry[1], style="Heading 1")
            continue
        title, paras = entry[1], entry[2]
        h = d.add_paragraph(style="Chapter Heading" if custom_style else "Heading 2")
        if len(entry) > 3:
            h.add_run("Chapter 3: The ")
            r = h.add_run("Keeper"); r.italic = True
        else:
            h.add_run(title)
        for p in paras:
            if p == "***":
                d.add_paragraph("* * *"); continue
            para = d.add_paragraph()
            for t, s in p:
                r = para.add_run(t)
                if s in ("b", "bi"): r.bold = True
                if s in ("i", "bi"): r.italic = True
        d.add_paragraph()  # empty paragraph between chapters
    d.save(path)

build_docx("cartographers-lantern-word.docx")
build_docx("cartographers-lantern-custom-style.docx", custom_style=True)

# ---------- Markdown ----------
with open("cartographers-lantern.md", "w", encoding="utf-8") as f:
    f.write(f"---\ntitle: {TITLE}\nauthor: {AUTHOR}\n---\n\n")
    for entry in book:
        if entry[0] == "part":
            f.write(f"# {entry[1]}\n\n"); continue
        f.write(f"## {entry[1] if len(entry) < 4 else 'Chapter 3: The _Keeper_'}\n\n")
        for p in entry[2]:
            f.write(("* * *" if p == "***" else md_runs(p)) + "\n\n")

# ---------- EPUB3 via ebooklib ----------
e = epub.EpubBook()
e.set_identifier("eie-test-cartographers-lantern"); e.set_title(TITLE); e.set_language("en"); e.add_author(AUTHOR)
items = []
def xhtml(title, fname, body):
    c = epub.EpubHtml(title=title, file_name=fname, lang="en"); c.content = f"<html><head><title>{title}</title></head><body>{body}</body></html>"; e.add_item(c); items.append(c); return c
xhtml("Title page", "title.xhtml", f'<section epub:type="titlepage"><h1 class="title">{TITLE}</h1><p class="author">by {AUTHOR}</p></section>')
pending = []
for entry in book:
    if entry[0] == "part":
        xhtml(entry[1], f"part{len(items)}.xhtml", f'<section epub:type="part"><h1>{entry[1]}</h1></section>'); continue
    title, paras = entry[1], entry[2]
    heading = "Chapter 3: The <em>Keeper</em>" if len(entry) > 3 else title
    body = f"<h2>{heading}</h2>" + "".join("<hr/>" if p == "***" else f"<p>{html_runs(p, klass=(title.startswith('Chapter 2')))}</p>" for p in paras)
    if title.startswith("Chapter 1") or title.startswith("Chapter 2"):
        pending.append(body)
        if len(pending) == 2:  # two chapters in one XHTML document
            xhtml("Chapters 1-2", "ch01-02.xhtml", "".join(f"<section>{b}</section>" for b in pending))
        continue
    xhtml(title, f"ch{len(items)}.xhtml", body)
e.add_item(epub.EpubNcx()); nav = epub.EpubNav(); e.add_item(nav)
e.add_item(epub.EpubItem(uid="css", file_name="style.css", media_type="text/css", content=b".italic{font-style:italic}"))
e.toc = items; e.spine = [nav] + items
epub.write_epub("cartographers-lantern-ebooklib.epub", e)

# ---------- EPUB via pandoc (from Markdown) ----------
pypandoc.convert_file("cartographers-lantern.md", "epub3", outputfile="cartographers-lantern-pandoc.epub", extra_args=["--split-level=2"])

# ---------- LibreOffice: DOCX round trip, EPUB and PDF edition ----------
os.makedirs("lo", exist_ok=True)
subprocess.run(["soffice", "--headless", "--convert-to", "docx:MS Word 2007 XML", "--outdir", "lo", "cartographers-lantern-word.docx"], check=True, capture_output=True)
shutil.move("lo/cartographers-lantern-word.docx", "cartographers-lantern-libreoffice.docx")
subprocess.run(["soffice", "--headless", "--convert-to", "epub", "--outdir", "lo", "cartographers-lantern-word.docx"], check=True, capture_output=True)
shutil.move("lo/cartographers-lantern-word.epub", "cartographers-lantern-libreoffice.epub")
subprocess.run(["soffice", "--headless", "--convert-to", "pdf", "--outdir", "lo", "cartographers-lantern-word.docx"], check=True, capture_output=True)
shutil.move("lo/cartographers-lantern-word.pdf", "cartographers-lantern-edition.pdf")
shutil.rmtree("lo")
print("generated")
