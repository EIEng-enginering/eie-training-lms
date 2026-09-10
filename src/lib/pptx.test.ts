import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import JSZip from "jszip";
import { describe, expect, it } from "vitest";
import {
  extractSlidesFromPptx,
  normalisePptxFileName,
  parseExtractedSlideDeck,
  PPTX_MIME_TYPE,
  loadRenderedSlides,
  resolveRenderedSlideImagePath,
} from "./pptx";

async function createPptxBuffer(options?: { invalidMainContentType?: boolean; omitSlides?: boolean }) {
  const zip = new JSZip();

  zip.file(
    "[Content_Types].xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
    <Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
      <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
      <Default Extension="xml" ContentType="application/xml"/>
      <Override PartName="/ppt/presentation.xml" ContentType="${
        options?.invalidMainContentType
          ? "application/xml"
          : "application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"
      }"/>
      <Override PartName="/ppt/slides/slide2.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>
      <Override PartName="/ppt/slides/slide1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>
    </Types>`,
  );

  zip.file(
    "ppt/presentation.xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
    <p:presentation xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"
      xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"
      xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
      <p:sldIdLst>
        <p:sldId id="256" r:id="rId2"/>
        <p:sldId id="257" r:id="rId1"/>
      </p:sldIdLst>
    </p:presentation>`,
  );

  zip.file(
    "ppt/_rels/presentation.xml.rels",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
    <Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
      <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide1.xml"/>
      <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide2.xml"/>
    </Relationships>`,
  );

  if (!options?.omitSlides) {
    zip.file(
      "ppt/slides/slide1.xml",
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
      <p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"
        xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
        <p:cSld><p:spTree>
          <p:sp><p:txBody><a:p><a:r><a:t>Second Slide</a:t></a:r></a:p><a:p><a:r><a:t>Follow-up hazard review</a:t></a:r></a:p></p:txBody></p:sp>
        </p:spTree></p:cSld>
      </p:sld>`,
    );
    zip.file(
      "ppt/slides/_rels/slide1.xml.rels",
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
      <Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
        <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/notesSlide" Target="../notesSlides/notesSlide1.xml"/>
      </Relationships>`,
    );
    zip.file(
      "ppt/slides/slide2.xml",
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
      <p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"
        xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
        <p:cSld><p:spTree>
          <p:sp><p:txBody><a:p><a:r><a:t>First Slide</a:t></a:r></a:p><a:p><a:r><a:t>Process safety overview</a:t></a:r></a:p></p:txBody></p:sp>
        </p:spTree></p:cSld>
      </p:sld>`,
    );
    zip.file(
      "ppt/slides/_rels/slide2.xml.rels",
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
      <Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
        <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/notesSlide" Target="../notesSlides/notesSlide2.xml"/>
      </Relationships>`,
    );
    zip.file(
      "ppt/notesSlides/notesSlide1.xml",
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
      <p:notes xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"
        xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
        <p:cSld><p:spTree>
          <p:sp><p:txBody><a:p><a:r><a:t>Second slide facilitator note</a:t></a:r></a:p></p:txBody></p:sp>
        </p:spTree></p:cSld>
      </p:notes>`,
    );
    zip.file(
      "ppt/notesSlides/notesSlide2.xml",
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
      <p:notes xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"
        xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
        <p:cSld><p:spTree>
          <p:sp><p:txBody><a:p><a:r><a:t>First slide teaching note
Highlight incident prevention.</a:t></a:r></a:p><a:p><a:r><a:t>Barrier checks matter.</a:t></a:r></a:p></p:txBody></p:sp>
        </p:spTree></p:cSld>
      </p:notes>`,
    );
  }

  return Buffer.from(await zip.generateAsync({ type: "nodebuffer" }));
}

describe("pptx upload helpers", () => {
  it("preserves a standard pptx filename", () => {
    expect(normalisePptxFileName("Process Safety Deck.pptx")).toBe("Process Safety Deck.pptx");
  });

  it("adds a pptx extension to generic browser upload filenames", () => {
    expect(normalisePptxFileName("blob")).toBe("blob.pptx");
    expect(normalisePptxFileName("module-upload")).toBe("module-upload.pptx");
  });

  it("uses the mime type hint when the browser omits the extension", () => {
    expect(
      normalisePptxFileName(
        "Quarterly Safety Review",
        PPTX_MIME_TYPE,
      ),
    ).toBe("Quarterly Safety Review.pptx");
  });

  it("keeps unsupported extensions unchanged so validation can reject them", () => {
    expect(normalisePptxFileName("legacy-deck.ppt")).toBe("legacy-deck.ppt");
  });

  it("reads slide order from PresentationML relationships", async () => {
    const slides = await extractSlidesFromPptx(await createPptxBuffer());

    expect(slides.slides.map((slide) => slide.title)).toEqual(["First Slide", "Second Slide"]);
    expect(slides.slides[0]?.bulletPoints).toEqual(["Process safety overview"]);
    expect(slides.slides[0]?.notes).toEqual([
      "First slide teaching note\nHighlight incident prevention.",
      "Barrier checks matter.",
    ]);
    expect(slides.slides[1]?.notes).toEqual(["Second slide facilitator note"]);
  });

  it("uses the content title when a slide starts with a block or brand label", async () => {
    const buffer = await createPptxBuffer();
    const zip = await JSZip.loadAsync(buffer);
    const slideXml = await zip.file("ppt/slides/slide2.xml")?.async("text");

    if (!slideXml) {
      throw new Error("Test slide XML was not created.");
    }

    zip.file(
      "ppt/slides/slide2.xml",
      slideXml.replace(
        "<a:t>First Slide</a:t>",
        "<a:t>BLOCK 1 · FOUNDATION</a:t></a:r></a:p><a:p><a:r><a:t>First Slide</a:t>",
      ),
    );

    const slides = await extractSlidesFromPptx(Buffer.from(await zip.generateAsync({ type: "nodebuffer" })));

    expect(slides.slides[0]?.title).toBe("First Slide");
    expect(slides.slides[0]?.bulletPoints[0]).toBe("BLOCK 1 · FOUNDATION");
  });

  it("does not treat tab-list formatting markup as slide text", async () => {
    const buffer = await createPptxBuffer();
    const zip = await JSZip.loadAsync(buffer);
    const slideXml = await zip.file("ppt/slides/slide2.xml")?.async("text");

    if (!slideXml) {
      throw new Error("Test slide XML was not created.");
    }

    zip.file(
      "ppt/slides/slide2.xml",
      slideXml.replace(
        "<a:p><a:r><a:t>First Slide</a:t>",
        '<a:p><a:pPr><a:tabLst><a:tab pos="0" algn="l"/></a:tabLst></a:pPr><a:r><a:t>First Slide</a:t>',
      ),
    );

    const slides = await extractSlidesFromPptx(Buffer.from(await zip.generateAsync({ type: "nodebuffer" })));

    expect(slides.slides[0]?.title).toBe("First Slide");
    expect(slides.slides[0]?.bulletPoints).toEqual(["Process safety overview"]);
  });

  it("rejects packages that are not pptx PresentationML documents", async () => {
    await expect(extractSlidesFromPptx(await createPptxBuffer({ invalidMainContentType: true }))).rejects.toThrow(
      "Only .pptx uploads are supported.",
    );
  });

  it("rejects presentations with no readable slides", async () => {
    await expect(extractSlidesFromPptx(await createPptxBuffer({ omitSlides: true }))).rejects.toThrow(
      "The PowerPoint file does not contain any readable slides.",
    );
  });

  it("parses stored extracted slide decks safely", () => {
    expect(
      parseExtractedSlideDeck({
        slides: [{ slideNumber: 1, title: "Intro", bulletPoints: ["Point A"] }],
      }),
    ).toEqual({
      slides: [{ slideNumber: 1, title: "Intro", bulletPoints: ["Point A"], notes: [] }],
    });
    expect(parseExtractedSlideDeck({ slides: [] })).toBeNull();
  });

  it("maps legacy absolute private-storage slide paths into the active storage root", () => {
    const originalPrivateUploadDir = process.env.PRIVATE_UPLOAD_DIR;
    process.env.PRIVATE_UPLOAD_DIR = "D:\\home\\data\\eie-training\\private";

    try {
      expect(
        resolveRenderedSlideImagePath(
          "D:\\home\\data\\eie-training\\private\\modules\\module-123\\deck.json",
          "C:\\Archived\\eie-training\\storage\\private\\imports\\legacy-process-safety-basics\\1777597569240\\rendered-slide-images\\slide-001.png",
        ),
      ).toBe(
        "D:\\home\\data\\eie-training\\private\\imports\\legacy-process-safety-basics\\1777597569240\\rendered-slide-images\\slide-001.png",
      );
    } finally {
      if (originalPrivateUploadDir === undefined) {
        delete process.env.PRIVATE_UPLOAD_DIR;
      } else {
        process.env.PRIVATE_UPLOAD_DIR = originalPrivateUploadDir;
      }
    }
  });

  it("prefers an existing absolute slide path when the file is already present", async () => {
    const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), "pptx-slide-path-"));
    const absoluteImagePath = path.join(tempRoot, "slide-001.png");
    const originalPrivateUploadDir = process.env.PRIVATE_UPLOAD_DIR;
    process.env.PRIVATE_UPLOAD_DIR = "D:\\home\\data\\eie-training\\private";

    try {
      await fs.writeFile(absoluteImagePath, "slide");

      expect(
        resolveRenderedSlideImagePath(
          path.join(tempRoot, "deck.json"),
          absoluteImagePath,
        ),
      ).toBe(absoluteImagePath);
    } finally {
      await fs.rm(tempRoot, { recursive: true, force: true });

      if (originalPrivateUploadDir === undefined) {
        delete process.env.PRIVATE_UPLOAD_DIR;
      } else {
        process.env.PRIVATE_UPLOAD_DIR = originalPrivateUploadDir;
      }
    }
  });

  it("falls back to the app storage directory for Azure-hosted absolute paths", async () => {
    const relativeSegments = [
      "imports",
      "azure-path-fallback",
      `${Date.now()}`,
      "rendered-slide-images",
      "slide-001.png",
    ];
    const localImagePath = path.join(process.cwd(), "storage", "private", ...relativeSegments);
    const originalPrivateUploadDir = process.env.PRIVATE_UPLOAD_DIR;
    process.env.PRIVATE_UPLOAD_DIR = "D:\\home\\data\\eie-training\\private";

    try {
      await fs.mkdir(path.dirname(localImagePath), { recursive: true });
      await fs.writeFile(localImagePath, "slide");

      expect(
        resolveRenderedSlideImagePath(
          "D:\\home\\site\\wwwroot\\storage\\private\\modules\\module-123\\deck.json",
          `D:\\home\\site\\wwwroot\\storage\\private\\${relativeSegments.join("\\")}`,
        ),
      ).toBe(localImagePath);
    } finally {
      await fs.rm(path.join(process.cwd(), "storage", "private", "imports", "azure-path-fallback"), {
        recursive: true,
        force: true,
      });

      if (originalPrivateUploadDir === undefined) {
        delete process.env.PRIVATE_UPLOAD_DIR;
      } else {
        process.env.PRIVATE_UPLOAD_DIR = originalPrivateUploadDir;
      }
    }
  });

  it("resolves relative slide images against the active storage root when the deck path is legacy", async () => {
    const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), "pptx-relative-slide-path-"));
    const originalPrivateUploadDir = process.env.PRIVATE_UPLOAD_DIR;
    process.env.PRIVATE_UPLOAD_DIR = tempRoot;
    const relativeDeckPath = path.join("modules", "module-123", "deck.json");
    const relativeSlidePath = path.join("1700000000000-slide-images", "slide-001.png");
    const localImagePath = path.join(
      tempRoot,
      "modules",
      "module-123",
      "1700000000000-slide-images",
      "slide-001.png",
    );

    try {
      await fs.mkdir(path.dirname(localImagePath), { recursive: true });
      await fs.writeFile(localImagePath, "slide");

      expect(
        resolveRenderedSlideImagePath(
          `D:\\home\\data\\eie-training\\private\\${relativeDeckPath}`,
          relativeSlidePath,
        ),
      ).toBe(localImagePath);
    } finally {
      await fs.rm(tempRoot, { recursive: true, force: true });

      if (originalPrivateUploadDir === undefined) {
        delete process.env.PRIVATE_UPLOAD_DIR;
      } else {
        process.env.PRIVATE_UPLOAD_DIR = originalPrivateUploadDir;
      }
    }
  });

  it("loads rendered slide decks that include a UTF-8 BOM", async () => {
    const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), "pptx-rendered-deck-"));
    const deckPath = path.join(tempRoot, "deck.json");

    try {
      await fs.writeFile(
        deckPath,
        `\uFEFF${JSON.stringify({
          slides: [{ slideNumber: 1, title: "Intro", bulletPoints: ["Point A"] }],
        })}`,
        "utf8",
      );

      await expect(loadRenderedSlides(deckPath)).resolves.toEqual({
        slides: [{ slideNumber: 1, title: "Intro", bulletPoints: ["Point A"], notes: [] }],
      });
    } finally {
      await fs.rm(tempRoot, { recursive: true, force: true });
    }
  });

  it("loads relative rendered slide decks from private storage", async () => {
    const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), "pptx-private-storage-"));
    const originalPrivateUploadDir = process.env.PRIVATE_UPLOAD_DIR;
    process.env.PRIVATE_UPLOAD_DIR = tempRoot;
    const deckPath = path.join(tempRoot, "seed", "process-safety-introduction-demo.json");

    try {
      await fs.mkdir(path.dirname(deckPath), { recursive: true });
      await fs.writeFile(
        deckPath,
        JSON.stringify({
          slides: [{ slideNumber: 1, title: "Intro", bulletPoints: ["Point A"] }],
        }),
        "utf8",
      );

      await expect(loadRenderedSlides("seed/process-safety-introduction-demo.json")).resolves.toEqual({
        slides: [{ slideNumber: 1, title: "Intro", bulletPoints: ["Point A"], notes: [] }],
      });
    } finally {
      await fs.rm(tempRoot, { recursive: true, force: true });

      if (originalPrivateUploadDir === undefined) {
        delete process.env.PRIVATE_UPLOAD_DIR;
      } else {
        process.env.PRIVATE_UPLOAD_DIR = originalPrivateUploadDir;
      }
    }
  });
});
