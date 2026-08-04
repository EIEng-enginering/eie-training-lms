import { NextResponse } from "next/server";
import { canAccessModule } from "@/lib/access";
import { prisma } from "@/lib/prisma";
import { getActiveSessionUser } from "@/lib/session";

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

  const payload = (await request.json()) as {
    slideNumber: number;
    timeSpentSeconds?: number;
  };

  const latestAsset = await prisma.lessonAsset.findFirst({
    where: { moduleId },
    orderBy: { createdAt: "desc" },
  });

  await prisma.slideProgress.create({
    data: {
      userId: user.id,
      moduleId,
      slideNumber: payload.slideNumber,
      timeSpentSeconds: payload.timeSpentSeconds ?? 0,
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
  const viewedSlides = Array.from(new Set([...currentViewed, payload.slideNumber])).sort((a, b) => a - b);
  const completed = latestAsset?.slideCount ? viewedSlides.length >= latestAsset.slideCount : false;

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
      timeSpentSeconds: (existing?.timeSpentSeconds ?? 0) + (payload.timeSpentSeconds ?? 0),
      status: completed ? "COMPLETED" : "IN_PROGRESS",
      completedAt: completed ? new Date() : null,
    },
    create: {
      userId: user.id,
      moduleId,
      lastSlideViewed: payload.slideNumber,
      viewedSlidesJson: viewedSlides,
      timeSpentSeconds: payload.timeSpentSeconds ?? 0,
      status: completed ? "COMPLETED" : "IN_PROGRESS",
      completedAt: completed ? new Date() : null,
    },
  });

  return NextResponse.json({ ok: true });
}
