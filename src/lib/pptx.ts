import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import JSZip from "jszip";
import { AssetStatus, AssetType } from "@prisma/client";
import { z } from "zod";
import { prisma } from "./prisma";
import { getModuleAssetDir, getPrivateUploadDir, writePrivateFile } from "./storage";

const MAX_PPTX_BYTES = 50 * 1024 * 1024;
const DEFAULT_RENDER_WIDTH = 1600;
export const PPTX_MIME_TYPE =
  "application/vnd.openxmlformats-officedocument.presentationml.presentation";
const PRESENTATION_MAIN_CONTENT_TYPE =
  "application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml";
const NOTES_RELATIONSHIP_TYPE =
  "http://schemas.openxmlformats.org/officeDocument/2006/relationships/notesSlide";
const execFileAsync = promisify(execFile);
const extractedSlideSchema = z.object({
  slideNumber: z.number().int().positive(),
  title: z.string(),
  bulletPoints: z.array(z.string()).default([]),
  notes: z.array(z.string()).default([]),
  imagePath: z.string().nullable().optional(),
});
const extractedSlideDeckSchema = z.object({
  imageWidth: z.number().int().positive().optional(),
  imageHeight: z.number().int().positive().optional(),
  slides: z.array(extractedSlideSchema).min(1),
});

function decodeEntities(input: string) {
  return input
    .replaceAll("&amp;", "&")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&apos;", "'");
}

function extractTextBlocks(xml: string) {
  const matches = [...xml.matchAll(/<a:t\b[^>]*>([\s\S]*?)<\/a:t>/g)];
  return matches.map((match) => decodeEntities(match[1].trim())).filter(Boolean);
}

function extractParagraphs(xml: string) {
  const paragraphMatches = [...xml.matchAll(/<a:p\b[^>]*>([\s\S]*?)<\/a:p>/g)];
  const paragraphs = paragraphMatches
    .map((match) => extractTextBlocks(match[1]).join(" ").trim())
    .filter(Boolean);

  return paragraphs.length ? paragraphs : extractTextBlocks(xml);
}

function extractSlideTitleAndBulletPoints(paragraphs: string[]) {
  const [firstParagraph = "", secondParagraph = "", ...remainingParagraphs] = paragraphs;

  if (
    (/^(?:BLOCK|MODULE)\s+\d+\b/iu.test(firstParagraph) ||
      /^ENHANCE\s+INTEGRATION\s+ENGINEERING$/iu.test(firstParagraph)) &&
    secondParagraph
  ) {
    return {
      title: secondParagraph,
      bulletPoints: [firstParagraph, ...remainingParagraphs],
    };
  }

  return {
    title: firstParagraph,
    bulletPoints: [secondParagraph, ...remainingParagraphs].filter(Boolean),
  };
}

function extractShapeParagraphsByPlaceholderType(xml: string, placeholderType: string) {
  return [...xml.matchAll(/<p:sp\b[\s\S]*?<\/p:sp>/g)]
    .filter((match) =>
      new RegExp(`<p:ph[^>]*type="${placeholderType}"`, "i").test(match[0]),
    )
    .flatMap((match) => extractParagraphs(match[0]));
}

export type ExtractedSlideDeck = {
  imageWidth?: number;
  imageHeight?: number;
  slides: Array<{
    slideNumber: number;
    title: string;
    bulletPoints: string[];
    notes: string[];
    imagePath?: string | null;
  }>;
};

function parseXmlAttributes(tag: string) {
  const attributes: Record<string, string> = {};

  for (const match of tag.matchAll(/([A-Za-z0-9:._-]+)="([^"]*)"/g)) {
    attributes[match[1]] = decodeEntities(match[2]);
  }

  return attributes;
}

function looksLikePresentationMainPart(contentTypesXml: string) {
  return [...contentTypesXml.matchAll(/<Override\b[^>]*\/>/gi)].some((overrideTag) => {
    const attributes = parseXmlAttributes(overrideTag[0]);

    return (
      attributes.PartName === "/ppt/presentation.xml" &&
      attributes.ContentType === PRESENTATION_MAIN_CONTENT_TYPE
    );
  });
}

function resolveZipTarget(baseFilePath: string, target: string) {
  const withoutFragment = target.split("#")[0];
  const normalizedTarget = withoutFragment.replace(/^\/+/, "");

  return path.posix.normalize(
    path.posix.join(path.posix.dirname(baseFilePath), normalizedTarget),
  );
}

async function getRelationshipTargetByType(
  zip: JSZip,
  sourceFilePath: string,
  relationshipType: string,
) {
  const relsPath = path.posix.join(
    path.posix.dirname(sourceFilePath),
    "_rels",
    `${path.posix.basename(sourceFilePath)}.rels`,
  );
  const relsXml = await zip.file(relsPath)?.async("text");

  if (!relsXml) {
    return null;
  }

  for (const relationshipTag of relsXml.matchAll(/<Relationship\b[^>]*\/>/g)) {
    const attributes = parseXmlAttributes(relationshipTag[0]);

    if (attributes.Type === relationshipType && attributes.Target) {
      return resolveZipTarget(sourceFilePath, attributes.Target);
    }
  }

  return null;
}

async function getOrderedSlideEntries(zip: JSZip) {
  const contentTypesXml = await zip.file("[Content_Types].xml")?.async("text");

  if (!contentTypesXml || !looksLikePresentationMainPart(contentTypesXml)) {
    throw new Error("Only .pptx uploads are supported.");
  }

  const presentationPath = "ppt/presentation.xml";
  const presentationXml = await zip.file(presentationPath)?.async("text");
  const relsXml = await zip.file("ppt/_rels/presentation.xml.rels")?.async("text");

  if (!presentationXml || !relsXml) {
    throw new Error("Only .pptx uploads are supported.");
  }

  const relationshipTargets = new Map<string, string>();

  for (const relationshipTag of relsXml.matchAll(/<Relationship\b[^>]*\/>/g)) {
    const attributes = parseXmlAttributes(relationshipTag[0]);
    const id = attributes.Id;
    const target = attributes.Target;

    if (id && target) {
      relationshipTargets.set(id, resolveZipTarget(presentationPath, target));
    }
  }

  const orderedSlideEntries = [...presentationXml.matchAll(/<(?:\w+:)?sldId\b[^>]*\/>/g)]
    .map((slideIdTag) => parseXmlAttributes(slideIdTag[0])["r:id"])
    .filter((relationshipId): relationshipId is string => Boolean(relationshipId))
    .map((relationshipId) => relationshipTargets.get(relationshipId))
    .filter((targetPath): targetPath is string => Boolean(targetPath && zip.file(targetPath)));

  if (orderedSlideEntries.length) {
    return orderedSlideEntries;
  }

  return Object.keys(zip.files)
    .filter((fileName) => /^ppt\/slides\/slide\d+\.xml$/i.test(fileName))
    .sort((left, right) => left.localeCompare(right, undefined, { numeric: true }));
}

async function extractSpeakerNotes(zip: JSZip, slideEntry: string) {
  const notesSlidePath = await getRelationshipTargetByType(
    zip,
    slideEntry,
    NOTES_RELATIONSHIP_TYPE,
  );

  if (!notesSlidePath) {
    return [];
  }

  const notesXml = await zip.file(notesSlidePath)?.async("text");

  if (!notesXml) {
    return [];
  }

  const bodyNotes = extractShapeParagraphsByPlaceholderType(notesXml, "body");
  const candidateNotes = bodyNotes.length ? bodyNotes : extractParagraphs(notesXml);

  return candidateNotes.filter((note) => !/^\d+$/u.test(note));
}

export async function renderSlideImagesWithPowerPoint(input: {
  pptxPath: string;
  outputDir: string;
  targetWidth?: number;
}) {
  if (process.platform !== "win32") {
    throw new Error("Local slide rendering currently requires Windows PowerPoint.");
  }

  const scriptPath = path.join(
    os.tmpdir(),
    `eie-training-pptx-render-${Date.now()}-${Math.random().toString(36).slice(2)}.ps1`,
  );
  const targetWidth = input.targetWidth ?? DEFAULT_RENDER_WIDTH;
  const script = String.raw`
param(
  [string]$InputPath,
  [string]$OutputDir,
  [int]$TargetWidth
)

$ErrorActionPreference = 'Stop'
$powerPoint = $null
$presentation = $null

try {
  $powerPoint = New-Object -ComObject PowerPoint.Application
  $presentation = $powerPoint.Presentations.Open($InputPath, $false, $true, $false)

  $slideWidth = [double]$presentation.PageSetup.SlideWidth
  $slideHeight = [double]$presentation.PageSetup.SlideHeight
  if ($slideWidth -le 0 -or $slideHeight -le 0) {
    throw 'PowerPoint returned an invalid slide size.'
  }

  $targetHeight = [int][math]::Round($TargetWidth * $slideHeight / $slideWidth)

  foreach ($slide in $presentation.Slides) {
    $exportPath = Join-Path $OutputDir ('slide-' + $slide.SlideIndex.ToString('000') + '.png')
    $slide.Export($exportPath, 'PNG', $TargetWidth, $targetHeight)
  }

  Write-Output ($TargetWidth.ToString() + ',' + $targetHeight.ToString())
}
finally {
  if ($presentation) {
    $presentation.Close()
    [void][System.Runtime.InteropServices.Marshal]::ReleaseComObject($presentation)
  }

  if ($powerPoint) {
    $powerPoint.Quit()
    [void][System.Runtime.InteropServices.Marshal]::ReleaseComObject($powerPoint)
  }

  [GC]::Collect()
  [GC]::WaitForPendingFinalizers()
}
`;

  await fs.mkdir(input.outputDir, { recursive: true });
  await fs.writeFile(scriptPath, script, "utf8");

  try {
    const { stdout, stderr } = await execFileAsync(
      "powershell.exe",
      [
        "-NoProfile",
        "-NonInteractive",
        "-ExecutionPolicy",
        "Bypass",
        "-File",
        scriptPath,
        "-InputPath",
        input.pptxPath,
        "-OutputDir",
        input.outputDir,
        "-TargetWidth",
        `${targetWidth}`,
      ],
      {
        windowsHide: true,
        timeout: 5 * 60 * 1000,
        maxBuffer: 1024 * 1024,
      },
    );

    const summaryLine = stdout
      .split(/\r?\n/u)
      .map((line) => line.trim())
      .filter(Boolean)
      .at(-1);

    if (!summaryLine) {
      throw new Error(stderr || "PowerPoint did not report rendered slide dimensions.");
    }

    const [widthText, heightText] = summaryLine.split(",");
    const imageWidth = Number(widthText);
    const imageHeight = Number(heightText);

    if (!Number.isFinite(imageWidth) || !Number.isFinite(imageHeight)) {
      throw new Error("PowerPoint did not return valid slide image dimensions.");
    }

    return {
      imageWidth,
      imageHeight,
    };
  } catch (error) {
    throw new Error(
      error instanceof Error
        ? `PowerPoint slide rendering failed: ${error.message}`
        : "PowerPoint slide rendering failed.",
    );
  } finally {
    await fs.rm(scriptPath, { force: true }).catch(() => undefined);
  }
}

export function normalisePptxFileName(originalFileName: string, mimeType?: string) {
  const baseName = path
    .basename(originalFileName || "module-upload")
    .trim()
    .replace(/[<>:"/\\|?*\u0000-\u001F]/g, "-");
  const safeName = baseName || "module-upload";
  const lowerName = safeName.toLowerCase();
  const hasExtension = /\.[a-z0-9]+$/i.test(safeName);
  const mimeLooksLikePptx = mimeType ? mimeType.toLowerCase() === PPTX_MIME_TYPE : false;

  if (lowerName.endsWith(".pptx")) {
    return safeName;
  }

  if (!hasExtension || lowerName === "blob" || mimeLooksLikePptx) {
    return `${safeName.replace(/\.[^.]+$/u, "")}.pptx`;
  }

  return safeName;
}

export async function extractSlidesFromPptx(buffer: Buffer): Promise<ExtractedSlideDeck> {
  let zip: JSZip;

  try {
    zip = await JSZip.loadAsync(buffer);
  } catch {
    throw new Error("Only .pptx uploads are supported.");
  }

  const slideEntries = await getOrderedSlideEntries(zip);

  if (!slideEntries.length) {
    throw new Error("The PowerPoint file does not contain any readable slides.");
  }

  const slides: ExtractedSlideDeck["slides"] = [];

  for (const [index, slideEntry] of slideEntries.entries()) {
    const xml = await zip.files[slideEntry].async("text");
    const paragraphs = extractParagraphs(xml);
    const extractedText = extractSlideTitleAndBulletPoints(paragraphs);
    const notes = await extractSpeakerNotes(zip, slideEntry);
    slides.push({
      slideNumber: index + 1,
      title: extractedText.title || `Slide ${index + 1}`,
      bulletPoints: extractedText.bulletPoints,
      notes,
    });
  }

  return {
    slides,
  };
}

export function parseExtractedSlideDeck(input: unknown) {
  const parsed = extractedSlideDeckSchema.safeParse(input);
  return parsed.success ? parsed.data : null;
}

function resolvePrivateStoragePath(absolutePath: string) {
  const normalisedAbsolutePath = path.normalize(absolutePath);

  if (!path.isAbsolute(normalisedAbsolutePath)) {
    return path.join(getPrivateUploadDir(), normalisedAbsolutePath);
  }

  if (existsSync(normalisedAbsolutePath)) {
    return normalisedAbsolutePath;
  }

  const privateUploadDir = getPrivateUploadDir();
  const lowerAbsolutePath = normalisedAbsolutePath.toLowerCase();
  const privateRootMarkers = [
    path.join("storage", "private"),
    path.join("eie-training", "private"),
    `${path.sep}private`,
  ];
  const matchedRoot = privateRootMarkers
    .map((marker) => ({
      marker,
      index: lowerAbsolutePath.lastIndexOf(marker.toLowerCase()),
    }))
    .filter((match) => match.index >= 0)
    .sort((left, right) => right.index - left.index)[0];

  if (!matchedRoot) {
    return normalisedAbsolutePath;
  }

  const legacyRelativePath = normalisedAbsolutePath.slice(
    matchedRoot.index + matchedRoot.marker.length,
  );
  const candidatePaths = [
    path.join(privateUploadDir, legacyRelativePath),
    path.join(
      /* turbopackIgnore: true */ process.cwd(),
      "storage",
      "private",
      legacyRelativePath,
    ),
    path.join("C:\\home\\site\\wwwroot\\storage\\private", legacyRelativePath),
    path.join("D:\\home\\site\\wwwroot\\storage\\private", legacyRelativePath),
  ];

  for (const candidatePath of new Set(candidatePaths)) {
    const normalisedCandidatePath = path.normalize(candidatePath);

    if (existsSync(normalisedCandidatePath)) {
      return normalisedCandidatePath;
    }
  }

  return path.normalize(candidatePaths[0] || normalisedAbsolutePath);
}

export function resolveRenderedSlideImagePath(
  renderedAssetPath: string,
  slideImagePath: string,
) {
  if (!path.isAbsolute(slideImagePath)) {
    return path.join(path.dirname(resolvePrivateStoragePath(renderedAssetPath)), slideImagePath);
  }

  return resolvePrivateStoragePath(slideImagePath);
}

export async function storeModulePptx(input: {
  moduleId: string;
  originalFileName: string;
  mimeType?: string;
  fileBuffer: Buffer;
}) {
  const normalizedFileName = normalisePptxFileName(input.originalFileName, input.mimeType);

  if (!normalizedFileName.toLowerCase().endsWith(".pptx")) {
    throw new Error("Only .pptx uploads are supported.");
  }

  if (input.fileBuffer.byteLength > MAX_PPTX_BYTES) {
    throw new Error("Uploaded PowerPoint exceeds the 50 MB limit.");
  }

  const moduleDirectory = getModuleAssetDir(input.moduleId);
  const timestamp = `${Date.now()}`;
  const pptxPath = path.join(moduleDirectory, `${timestamp}-${normalizedFileName}`);
  const renderedPath = path.join(moduleDirectory, `${timestamp}-slides.json`);
  const renderedSlidesDirectory = path.join(moduleDirectory, `${timestamp}-slide-images`);

  await writePrivateFile(pptxPath, input.fileBuffer);
  const extractedDeck = await extractSlidesFromPptx(input.fileBuffer);
  const renderResult = await renderSlideImagesWithPowerPoint({
    pptxPath,
    outputDir: renderedSlidesDirectory,
  });
  const renderedDeck: ExtractedSlideDeck = {
    imageWidth: renderResult.imageWidth,
    imageHeight: renderResult.imageHeight,
    slides: await Promise.all(
      extractedDeck.slides.map(async (slide) => {
        const imageFileName = `slide-${slide.slideNumber.toString().padStart(3, "0")}.png`;
        const imageRelativePath = path.join(
          `${timestamp}-slide-images`,
          imageFileName,
        );
        const imagePath = path.join(
          renderedSlidesDirectory,
          imageFileName,
        );
        await fs.access(imagePath);

        return {
          ...slide,
          imagePath: imageRelativePath,
        };
      }),
    ),
  };
  await writePrivateFile(renderedPath, JSON.stringify(renderedDeck, null, 2));

  return prisma.lessonAsset.create({
    data: {
      moduleId: input.moduleId,
      originalFileName: normalizedFileName,
      originalPrivatePath: pptxPath,
      renderedAssetPath: renderedPath,
      extractedTextJson: renderedDeck,
      assetType: AssetType.SLIDE_IMAGES,
      slideCount: renderedDeck.slides.length,
      status: AssetStatus.READY,
    },
  });
}

export async function loadRenderedSlides(assetPath: string) {
  const raw = await fs.readFile(resolvePrivateStoragePath(assetPath), "utf8");
  const parsed = parseExtractedSlideDeck(JSON.parse(raw.replace(/^\uFEFF/u, "")));

  if (!parsed) {
    throw new Error("Rendered slide content is invalid.");
  }

  return parsed;
}
