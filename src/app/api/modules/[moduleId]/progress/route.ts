import { NextResponse } from "next/server";
import { z } from "zod";
import { canAccessModule } from "@/lib/access";
import { prisma } from "@/lib/prisma";
import { getActiveSessionUser } from "@/lib/session";

const progressPayloadSchema = z.object({
  slideNumber: z.coerce.number().int().min(1),
  timeSpentSeconds: z.coerce.number().int().min(0).max(8 * 60 * 60).default(0),
});

export async function POST(
  request: Request,
  { params }: { params: Promise<{ moduleId: string }> },
) {
  const user = await getActiveSessionUser();

  if (!user) {
    return NextResponse.json({ error: "Unauthorised" }, { status: 401 });
  }

  const { moduleId } = await params;
  const canAccess = await canAccessModule(user.id, moduleId);

  if (!canAccess) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const parsedPayload = progressPayloadSchema.safeParse(await request.json());

  if (!parsedPayload.success) {
    return NextResponse.json({ error: "Invalid progress payload." }, { status: 400 });
  }

  const payload = parsedPayload.data;

  const latestAsset = await prisma.lessonAsset.findFirst({
    where: { moduleId, status: "READY" },
    orderBy: { createdAt: "desc" },
  });

  if (!latestAsset?.slideCount || payload.slideNumber > latestAsset.slideCount) {
    return NextResponse.json({ error: "Slide number is outside the current lesson deck." }, { status: 400 });
  }

  await prisma.slideProgress.create({
    data: {
      userId: user.id,
      moduleId,
      slideNumber: payload.slideNumber,
      timeSpentSeconds: payload.timeSpentSeconds,
    },
  });

  const existing = await prisma.moduleProgress.findUnique({
    where: {
      userId_moduleId: {
        userId: user.id,
        moduleId,
      },
    },
  });

  const currentViewed = Array.isArray(existing?.viewedSlidesJson)
    ? (existing?.viewedSlidesJson as number[])
    : [];
  const maxViewed = currentViewed.length ? Math.max(...currentViewed) : 0;

  if (payload.slideNumber > maxViewed + 1) {
    return NextResponse.json(
      { error: "Progress must be recorded in normal slide order." },
      { status: 409 },
    );
  }

  const viewedSlides = Array.from(new Set([...currentViewed, payload.slideNumber])).sort((a, b) => a - b);
  const totalTimeSpentSeconds = (existing?.timeSpentSeconds ?? 0) + payload.timeSpentSeconds;
  const sequentialSlidesViewed =
    viewedSlides.length >= latestAsset.slideCount &&
    viewedSlides.every((slideNumber, index) => slideNumber === index + 1);
  const completed = sequentialSlidesViewed && totalTimeSpentSeconds >= latestAsset.slideCount * 5;

  await prisma.moduleProgress.upsert({
    where: {
      userId_moduleId: {
        userId: user.id,
        moduleId,
      },
    },
    update: {
      lastSlideViewed: payload.slideNumber,
      viewedSlidesJson: viewedSlides,
      timeSpentSeconds: totalTimeSpentSeconds,
      status: completed ? "COMPLETED" : "IN_PROGRESS",
      completedAt: completed ? new Date() : null,
    },
    create: {
      userId: user.id,
      moduleId,
      lastSlideViewed: payload.slideNumber,
      viewedSlidesJson: viewedSlides,
      timeSpentSeconds: payload.timeSpentSeconds,
      status: completed ? "COMPLETED" : "IN_PROGRESS",
      completedAt: completed ? new Date() : null,
    },
  });

  return NextResponse.json({ ok: true });
}
