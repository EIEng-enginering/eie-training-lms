"use server";

import { randomUUID } from "node:crypto";
import { FictionStatus, Role } from "@prisma/client";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { checkRateLimit } from "@/lib/rate-limit";
import { requireRole, requireUser } from "@/lib/session";
import { getPrivateUploadDir, resolvePrivatePath, writePrivateFile } from "@/lib/storage";
import { slugify } from "@/lib/utils";
import { accessibleBook, canReadChapter, matureCookie, publicBookUrl, releasedChapters } from "./access";
import { analyseManuscript, chapterLimit, countWords, type Draft } from "./manuscript";
import { CONTENT_WARNINGS, MAX_EXTRA_GENRES, MAX_TAGS } from "./taxonomy";
import { cleanBookTaxonomy } from "./terms";

function field(data: FormData, key: string, maximum: number, optional = false) {
  const value = data.get(key);
  const text = typeof value === "string" ? value.trim() : "";
  if (text.length > maximum || (!optional && !text)) throw new Error(`Check the ${key} field.`);
  return text;
}

function limit(user: string, action: string, maximum: number) {
  if (!checkRateLimit({ key: `fiction:${action}:${user}`, limit: maximum, windowMs: 60_000 }).allowed) {
    throw new Error("Too many submissions. Please wait a minute and try again.");
  }
}

function refresh() {
  revalidatePath("/books", "layout");
  revalidatePath("/dashboard/author");
  revalidatePath("/admin/books");
}

async function ownedBook(bookId: string) {
  const user = await requireUser();
  const book = await prisma.fictionBook.findFirst({
    where: { id: bookId, authorId: user.id, approval: { not: "SUSPENDED" }, author: { approval: "APPROVED" } },
  });
  if (!book) notFound();
  return { book, user };
}

export async function applyAsAuthor(data: FormData) {
  const user = await requireUser();
  limit(user.id, "apply", 4);
  const penName = field(data, "penName", 80);
  const bio = field(data, "bio", 1200);
  const existing = await prisma.fictionAuthor.findUnique({ where: { userId: user.id } });
  if (!existing) {
    await prisma.fictionAuthor.create({ data: { userId: user.id, penName, bio } });
  } else if (existing.approval === "REJECTED" || existing.approval === "PENDING") {
    await prisma.fictionAuthor.updateMany({
      where: { userId: user.id, approval: existing.approval },
      data: { penName, bio, approval: "PENDING" },
    });
  }
  refresh();
}

export async function updateAuthorProfile(data: FormData) {
  const user = await requireUser();
  limit(user.id, "profile", 6);
  const bio = field(data, "bio", 1200);
  // Pen names are reviewed at application time, so approved authors update the biography only.
  await prisma.fictionAuthor.updateMany({ where: { userId: user.id, approval: "APPROVED" }, data: { bio } });
  refresh();
}

async function bookFields(data: FormData) {
  const listOf = (key: string) => [...new Set(field(data, key, 600, true).split(",").map((item) => item.trim()).filter(Boolean))];
  const taxonomy = await cleanBookTaxonomy({
    genre: field(data, "genre", 60),
    extraGenres: data.getAll("genres").filter((value): value is string => typeof value === "string" && value.trim().length > 0 && value.length <= 60).slice(0, MAX_EXTRA_GENRES + 1),
    tags: listOf("tags").slice(0, MAX_TAGS + 5),
  });
  const warnings = data.getAll("warnings").filter((value): value is string => typeof value === "string" && CONTENT_WARNINGS.includes(value));
  const ebook = data.has("ebook");
  const serial = data.has("serial");
  if (!ebook && !serial) throw new Error("Choose e-book, web novel, or both.");
  const status = data.get("status");
  const seriesName = field(data, "seriesName", 80, true);
  const rawOrder = field(data, "seriesOrder", 4, true);
  const seriesOrder = rawOrder ? Number(rawOrder) : null;
  if (seriesOrder !== null && (!Number.isInteger(seriesOrder) || seriesOrder < 1 || seriesOrder > 999)) throw new Error("Check the series number.");
  return {
    title: field(data, "title", 120), ...taxonomy, blurb: field(data, "blurb", 3000),
    seriesName: seriesName || null, seriesOrder: seriesName ? seriesOrder : null,
    warnings: [...new Set(warnings)], mature: data.has("mature"), ebook, serial,
    status: status === "COMPLETE" ? FictionStatus.COMPLETE : status === "HIATUS" ? FictionStatus.HIATUS : FictionStatus.ONGOING,
  };
}

export async function createFictionBook(data: FormData) {
  const user = await requireUser();
  limit(user.id, "book", 8);
  const author = await prisma.fictionAuthor.findFirst({ where: { userId: user.id, approval: "APPROVED" } });
  if (!author) notFound();
  const fields = await bookFields(data);
  const slug = `${slugify(fields.title).slice(0, 90) || "story"}-${randomUUID().slice(0, 8)}`;
  const book = await prisma.fictionBook.create({ data: { ...fields, authorId: user.id, slug } });
  redirect(`/dashboard/author?book=${book.id}`);
}

export async function updateFictionBook(bookId: string, data: FormData) {
  await ownedBook(bookId);
  const fields = await bookFields(data);
  await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "FictionBook" WHERE id = ${bookId} FOR UPDATE`;
    const book = await tx.fictionBook.findUniqueOrThrow({ where: { id: bookId }, select: { approval: true, mature: true } });
    if (book.approval === "SUSPENDED") return;
    const mature = fields.mature || (book.approval === "APPROVED" && book.mature);
    await tx.fictionBook.update({ where: { id: bookId }, data: { ...fields, mature, ...(mature ? { featured: false } : {}) } });
  });
  refresh();
}

export async function submitBook(bookId: string) {
  const { book } = await ownedBook(bookId);
  if (book.approval !== "DRAFT" && book.approval !== "REJECTED") return;
  const ready = await prisma.fictionBook.findFirst({
    where: { id: bookId, chapters: { some: {} }, ...(book.ebook ? { editions: { some: {} } } : {}) },
    select: { id: true },
  });
  if (!ready) redirect(`/dashboard/author?book=${bookId}&notice=empty`);
  await prisma.fictionBook.updateMany({
    where: { id: bookId, approval: book.approval }, data: { approval: "PENDING" },
  });
  refresh();
}

async function addDrafts(bookId: string, drafts: Draft[]) {
  await prisma.$transaction(async (tx) => {
    // Serialize append and reorder for the same manuscript.
    await tx.$queryRaw`SELECT id FROM "FictionBook" WHERE id = ${bookId} FOR UPDATE`;
    const last = await tx.fictionChapter.aggregate({ where: { bookId }, _max: { position: true } });
    await tx.fictionChapter.createMany({ data: drafts.map((draft, index) => ({
      title: draft.title.slice(0, 160), body: draft.body, part: draft.part?.slice(0, 160) || null,
      bookId, position: (last._max.position ?? 0) + index + 1, wordCount: countWords(draft.body),
    })) });
  });
}

export async function addChapter(bookId: string, data: FormData) {
  const { user } = await ownedBook(bookId);
  limit(user.id, "chapter", 15);
  await addDrafts(bookId, [{ title: field(data, "title", 160), body: field(data, "body", chapterLimit), part: field(data, "part", 160, true) || undefined }]);
  refresh();
}

const importLifetime = 24 * 60 * 60 * 1000;

function storedDrafts(value: unknown): Draft[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const { title, body, part } = item as Record<string, unknown>;
    if (typeof title !== "string" || typeof body !== "string" || !title || !body || title.length > 160 || body.length > chapterLimit) return [];
    return [{ title, body, ...(typeof part === "string" && part ? { part: part.slice(0, 160) } : {}) }];
  });
}

// Step 1: parse the manuscript and keep the proposed split privately for review.
export async function importFiction(bookId: string, data: FormData) {
  const { user } = await ownedBook(bookId);
  limit(user.id, "import", 4);
  const file = data.get("file");
  if (!(file instanceof File)) return;
  let analysis;
  try {
    analysis = await analyseManuscript(file);
  } catch {
    redirect(`/dashboard/author?book=${bookId}&notice=import`);
  }
  const preview = await prisma.$transaction(async (tx) => {
    await tx.fictionImport.deleteMany({ where: { OR: [{ bookId, userId: user.id }, { createdAt: { lt: new Date(Date.now() - importLifetime) } }] } });
    return tx.fictionImport.create({ data: {
      bookId, userId: user.id, filename: file.name.slice(0, 200), drafts: analysis.drafts, notices: analysis.notices,
    }, select: { id: true } });
  });
  redirect(`/dashboard/author?book=${bookId}&import=${preview.id}#import-preview`);
}

// Step 2: the author accepts the previewed split, which appends editable draft chapters.
export async function confirmImport(bookId: string, importId: string) {
  const { user } = await ownedBook(bookId);
  const pending = await prisma.fictionImport.findFirst({
    where: { id: importId, bookId, userId: user.id, createdAt: { gte: new Date(Date.now() - importLifetime) } },
  });
  if (!pending) redirect(`/dashboard/author?book=${bookId}&notice=import`);
  const drafts = storedDrafts(pending.drafts);
  if (!drafts.length) redirect(`/dashboard/author?book=${bookId}&notice=import`);
  await addDrafts(bookId, drafts);
  await prisma.fictionImport.deleteMany({ where: { id: importId, userId: user.id } });
  refresh();
  redirect(`/dashboard/author?book=${bookId}&notice=imported`);
}

export async function discardImport(bookId: string, importId: string) {
  const { user } = await ownedBook(bookId);
  await prisma.fictionImport.deleteMany({ where: { id: importId, bookId, userId: user.id } });
  redirect(`/dashboard/author?book=${bookId}`);
}

export async function deleteDraftChapter(bookId: string, chapterId: string) {
  await ownedBook(bookId);
  await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "FictionBook" WHERE id = ${bookId} FOR UPDATE`;
    // Only never-released drafts can be removed. Released chapters keep their reader URLs.
    await tx.fictionChapter.deleteMany({ where: { id: chapterId, bookId, releaseAt: null, hidden: false } });
  });
  refresh();
}

export async function editChapter(bookId: string, chapterId: string, data: FormData) {
  await ownedBook(bookId);
  const title = field(data, "title", 160);
  const body = field(data, "body", chapterLimit);
  const part = field(data, "part", 160, true) || null;
  await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "FictionChapter" WHERE id = ${chapterId} AND "bookId" = ${bookId} FOR UPDATE`;
    const chapter = await tx.fictionChapter.findFirst({ where: { id: chapterId, bookId } });
    if (!chapter) notFound();
    if (title === chapter.title && body === chapter.body && part === chapter.part) return;
    if (title !== chapter.title || body !== chapter.body) {
      await tx.fictionChapterRevision.create({ data: { chapterId, title: chapter.title, body: chapter.body } });
    }
    await tx.fictionChapter.update({ where: { id: chapterId }, data: { title, body, part, wordCount: countWords(body) } });
  });
  refresh();
}

export async function reorderDraft(bookId: string, chapterId: string, direction: number) {
  await ownedBook(bookId);
  if (direction !== -1 && direction !== 1) return;
  await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "FictionBook" WHERE id = ${bookId} FOR UPDATE`;
    const chapter = await tx.fictionChapter.findFirst({ where: { id: chapterId, bookId, releaseAt: null } });
    if (!chapter) return;
    // The nearest chapter in that direction must also be an unreleased draft.
    const adjacent = await tx.fictionChapter.findFirst({
      where: { bookId, position: direction < 0 ? { lt: chapter.position } : { gt: chapter.position } },
      orderBy: { position: direction < 0 ? "desc" : "asc" },
    });
    if (!adjacent || adjacent.releaseAt !== null) return;
    await tx.fictionChapter.update({ where: { id: chapter.id }, data: { position: 0 } });
    await tx.fictionChapter.update({ where: { id: adjacent.id }, data: { position: chapter.position } });
    await tx.fictionChapter.update({ where: { id: chapter.id }, data: { position: adjacent.position } });
  });
  refresh();
}

export async function scheduleChapters(bookId: string, data: FormData) {
  const { book } = await ownedBook(bookId);
  if (book.approval !== "APPROVED") notFound();
  const ids = [...new Set(data.getAll("chapter").filter((id): id is string => typeof id === "string"))].slice(0, 500);
  const mode = data.get("release");
  if (mode === "draft") {
    // Return selected future releases to draft. Published chapters stay published.
    await prisma.fictionChapter.updateMany({ where: { id: { in: ids }, bookId, releaseAt: { gt: new Date() } }, data: { releaseAt: null } });
    refresh();
    return;
  }
  const raw = field(data, "date", 40, true);
  const start = mode === "now" ? new Date() : new Date(`${raw}Z`);
  const interval = Number(data.get("interval") || 0);
  if (!ids.length || !Number.isFinite(start.getTime()) || !Number.isInteger(interval) || interval < 0 || interval > 720 ||
      (mode !== "now" && start <= new Date())) redirect(`/dashboard/author?book=${bookId}&notice=schedule`);
  await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "FictionBook" WHERE id = ${bookId} FOR UPDATE`;
    const chapters = await tx.fictionChapter.findMany({
      where: { id: { in: ids }, bookId, hidden: false, OR: [{ releaseAt: null }, { releaseAt: { gt: new Date() } }] },
      orderBy: { position: "asc" }, select: { id: true },
    });
    for (const [index, chapter] of chapters.entries()) {
      await tx.fictionChapter.update({ where: { id: chapter.id }, data: { releaseAt: new Date(start.getTime() + index * interval * 3_600_000) } });
    }
  }, { timeout: 30_000 });
  refresh();
}

export async function uploadFictionFile(bookId: string, kind: "cover" | "pdf" | "epub", data: FormData) {
  const { user } = await ownedBook(bookId);
  limit(user.id, "upload", 6);
  const file = data.get("file");
  if (!(file instanceof File) || !file.size || file.size > (kind === "cover" ? 3 : 15) * 1024 * 1024) {
    redirect(`/dashboard/author?book=${bookId}&notice=file`);
  }
  const bytes = Buffer.from(await file.arrayBuffer());
  const invalidFile = `/dashboard/author?book=${bookId}&notice=file`;
  const signature = bytes.subarray(0, 8).toString("hex");
  let extension: string = kind;
  if (kind === "cover") {
    if (signature === "89504e470d0a1a0a") extension = "png";
    else if (signature.startsWith("ffd8ff")) extension = "jpg";
    else redirect(invalidFile);
  } else if (kind === "pdf") {
    if (!signature.startsWith("255044462d")) redirect(invalidFile);
  } else if (kind === "epub") {
    if (!signature.startsWith("504b0304") || bytes.subarray(30, 58).toString() !== "mimetypeapplication/epub+zip") redirect(invalidFile);
  } else return;
  const key = `${randomUUID()}.${extension}`;
  await writePrivateFile(resolvePrivatePath(getPrivateUploadDir(), "fiction", key), bytes);
  if (kind === "cover") {
    await prisma.fictionBook.update({ where: { id: bookId }, data: { coverKey: key } });
  } else {
    await prisma.fictionEdition.upsert({
      where: { bookId_format: { bookId, format: kind } }, update: { storageKey: key },
      create: { bookId, format: kind, storageKey: key },
    });
  }
  refresh();
}

export async function toggleShelf(slug: string, kind: "following" | "saved") {
  const user = await requireUser();
  limit(user.id, "shelf", 30);
  const book = await accessibleBook(slug);
  if (!book || (kind !== "following" && kind !== "saved")) notFound();
  const key = { userId: user.id, bookId: book.id };
  await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${user.id} FOR UPDATE`;
    const current = await tx.fictionShelf.findUnique({ where: { userId_bookId: key } });
    const values = kind === "following"
      ? { following: !current?.following, followedAt: current?.following ? null : new Date() }
      : { saved: !current?.saved };
    await tx.fictionShelf.upsert({ where: { userId_bookId: key }, create: { ...key, ...values }, update: values });
  });
  refresh();
}

export async function saveProgress(slug: string, position: number, offset?: unknown) {
  const user = await requireUser();
  limit(user.id, "progress", 45);
  const book = await accessibleBook(slug);
  if (!book) notFound();
  const chapter = await prisma.fictionChapter.findFirst({
    where: { ...releasedChapters(), bookId: book.id, position }, select: { id: true, position: true },
  });
  if (!chapter || !await canReadChapter(user.id, book, chapter)) notFound();
  const key = { userId: user.id, bookId: book.id };
  const lastOffset = typeof offset === "number" && Number.isFinite(offset) ? Math.max(0, Math.min(1000, Math.round(offset))) : 0;
  const progress = { lastPosition: position, lastOffset, seenAt: new Date() };
  // Library pages render per request, so progress saves do not revalidate and re-render the reader.
  await prisma.fictionShelf.upsert({ where: { userId_bookId: key }, create: { ...key, ...progress }, update: progress });
}

export async function markAlertsRead() {
  const user = await requireUser();
  limit(user.id, "alerts", 20);
  await prisma.fictionShelf.updateMany({ where: { userId: user.id, following: true }, data: { alertsReadAt: new Date() } });
  revalidatePath("/books", "layout");
}

async function communityUser() {
  const user = await requireUser();
  const permissions = await prisma.user.findUnique({
    where: { id: user.id }, select: { fictionCommunitySuspended: true },
  });
  if (!permissions || permissions.fictionCommunitySuspended) notFound();
  return user;
}

export async function postComment(slug: string, position: number, data: FormData) {
  const user = await communityUser();
  limit(user.id, "comment", 8);
  const book = await accessibleBook(slug);
  if (!book) notFound();
  const chapter = await prisma.fictionChapter.findFirst({ where: { ...releasedChapters(), bookId: book.id, position } });
  if (!chapter || !await canReadChapter(user.id, book, chapter)) notFound();
  await prisma.fictionComment.create({ data: { chapterId: chapter.id, userId: user.id, body: field(data, "comment", 2000) } });
  revalidatePath(publicBookUrl(slug, position));
}

export async function postReview(slug: string, data: FormData) {
  const user = await communityUser();
  limit(user.id, "review", 4);
  const book = await accessibleBook(slug);
  if (!book) notFound();
  const score = (key: string) => {
    const value = Number(data.get(key));
    if (!Number.isInteger(value) || value < 1 || value > 5) throw new Error("Select a rating from 1 to 5.");
    return value;
  };
  const review = {
    overall: score("overall"), story: score("story"), style: score("style"), grammar: score("grammar"),
    characters: score("characters"), body: field(data, "review", 3000, true),
  };
  const key = { userId: user.id, bookId: book.id };
  await prisma.fictionReview.upsert({ where: { userId_bookId: key }, create: { ...key, ...review }, update: review });
  refresh();
}

export async function reportFiction(slug: string, target: "book" | "chapter" | "comment" | "review", id: string, data: FormData) {
  const user = await requireUser();
  limit(user.id, "report", 5);
  const book = await accessibleBook(slug);
  if (!book) notFound();
  const visibleChapter = { ...releasedChapters(), bookId: book.id };
  const reason = field(data, "reason", 1200);
  if (target === "chapter" && !await prisma.fictionChapter.findFirst({ where: { ...visibleChapter, id } })) notFound();
  if (target === "comment" && !await prisma.fictionComment.findFirst({ where: { id, hidden: false, chapter: visibleChapter } })) notFound();
  if (target === "review" && !await prisma.fictionReview.findFirst({ where: { userId: id, bookId: book.id, hidden: false } })) notFound();
  await prisma.fictionReport.create({ data: {
    userId: user.id, bookId: book.id, reason, commentId: target === "comment" ? id : null,
    chapterId: target === "chapter" ? id : null, reviewUserId: target === "review" ? id : null,
  } });
  refresh();
}

export async function confirmMature(data: FormData) {
  if (!data.has("confirm")) return;
  (await cookies()).set(matureCookie, "confirmed", { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 60 * 60 * 24 * 30 });
  redirect("/books/browse");
}

export async function moderateFiction(kind: "author" | "book" | "report", id: string, data: FormData) {
  const admin = await requireRole(Role.ADMIN, Role.SUPER_ADMIN);
  const decision = data.get("decision");
  if (typeof decision !== "string") return;
  const rawNote = data.get("note");
  const note = typeof rawNote === "string" ? rawNote.trim().slice(0, 1000) : "";
  await prisma.$transaction(async (tx) => {
    if (kind === "author" && (decision === "APPROVED" || decision === "REJECTED" || decision === "SUSPENDED")) {
      await tx.fictionAuthor.update({ where: { userId: id }, data: { approval: decision, reviewNote: note || null } });
    } else if (kind === "book") {
      if (decision === "APPROVED" || decision === "REJECTED" || decision === "SUSPENDED") {
        await tx.fictionBook.update({ where: { id }, data: { approval: decision, reviewNote: note || null, ...(decision === "APPROVED" ? {} : { featured: false }) } });
      } else if (decision === "feature" || decision === "unfeature" || decision === "mature" || decision === "general") {
        const book = await tx.fictionBook.findUniqueOrThrow({ where: { id } });
        if (decision === "feature" && (book.mature || book.approval !== "APPROVED")) return;
        const change = decision === "feature" ? { featured: true } : decision === "unfeature" ? { featured: false }
          : { mature: decision === "mature", ...(decision === "mature" ? { featured: false } : {}) };
        await tx.fictionBook.update({ where: { id }, data: change });
      } else return;
    } else if (kind === "report" && (decision === "dismiss" || decision === "hide")) {
      const report = await tx.fictionReport.findUniqueOrThrow({ where: { id } });
      if (report.resolvedAt) return;
      if (decision === "hide") {
        if (report.commentId) await tx.fictionComment.updateMany({ where: { id: report.commentId, chapter: { bookId: report.bookId } }, data: { hidden: true } });
        else if (report.chapterId) await tx.fictionChapter.updateMany({ where: { id: report.chapterId, bookId: report.bookId }, data: { hidden: true } });
        else if (report.reviewUserId) await tx.fictionReview.updateMany({ where: { userId: report.reviewUserId, bookId: report.bookId }, data: { hidden: true } });
        else await tx.fictionBook.update({ where: { id: report.bookId }, data: { approval: "SUSPENDED" } });
      }
      await tx.fictionReport.update({ where: { id }, data: { resolvedAt: new Date() } });
    } else return;
    await tx.auditLog.create({ data: { actorUserId: admin.id, action: `FICTION_${decision.toUpperCase()}`, entityType: kind, entityId: id, ...(note ? { metadata: { note } } : {}) } });
  });
  refresh();
}

export async function setFictionCommunityRestriction(userId: string, data: FormData) {
  const admin = await requireRole(Role.ADMIN, Role.SUPER_ADMIN);
  const decision = data.get("decision");
  if (decision !== "suspend" && decision !== "restore") return;
  await prisma.$transaction(async (tx) => {
    await tx.user.update({ where: { id: userId }, data: { fictionCommunitySuspended: decision === "suspend" } });
    await tx.auditLog.create({ data: { actorUserId: admin.id, action: `FICTION_COMMUNITY_${decision.toUpperCase()}`, entityType: "user", entityId: userId } });
  });
  refresh();
}
