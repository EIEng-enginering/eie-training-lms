import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { canAccessModule } from "@/lib/access";
import { prisma } from "@/lib/prisma";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ moduleId: string }> },
) {
  const session = await auth();

  if (!session?.user) {
    return NextResponse.json({ error: "Unauthorised" }, { status: 401 });
  }

  const { moduleId } = await params;
  const canAccess = await canAccessModule(session.user.id, moduleId);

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
      userId: session.user.id,
      moduleId,
      slideNumber: payload.slideNumber,
      timeSpentSeconds: payload.timeSpentSeconds ?? 0,
    },
  });

  const existing = await prisma.moduleProgress.findUnique({
    where: {
      userId_moduleId: {
        userId: session.user.id,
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
        userId: session.user.id,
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
      userId: session.user.id,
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
