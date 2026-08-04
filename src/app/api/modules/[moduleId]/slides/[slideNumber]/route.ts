import fs from "node:fs/promises";
import { NextResponse } from "next/server";
import { canAccessModule } from "@/lib/access";
import { loadRenderedSlides, resolveRenderedSlideImagePath } from "@/lib/pptx";
import { prisma } from "@/lib/prisma";
import { getActiveSessionUser } from "@/lib/session";

export async function GET(
  _request: Request,
  {
    params,
  }: {
    params: Promise<{ moduleId: string; slideNumber: string }>;
  },
) {
  const user = await getActiveSessionUser();
  const { moduleId, slideNumber } = await params;
  const slideIndex = Number.parseInt(slideNumber, 10);

  if (!Number.isInteger(slideIndex) || slideIndex < 1) {
    return NextResponse.json({ error: "Invalid slide number." }, { status: 400 });
  }

  const moduleRecord = await prisma.module.findUnique({
    where: { id: moduleId },
    select: {
      id: true,
      isPreview: true,
    },
  });

  if (!moduleRecord) {
    return NextResponse.json({ error: "Module not found." }, { status: 404 });
  }

  if (moduleRecord.isPreview) {
    const hasFullAccess = user
      ? await canAccessModule(user.id, moduleId, { allowPreview: false })
      : false;

    if (!hasFullAccess && slideIndex > 1) {
      return NextResponse.json({ error: "Preview slide is not available." }, { status: 403 });
    }
  } else {
    if (!user) {
      return NextResponse.json({ error: "Unauthorised" }, { status: 401 });
    }

    const access = await canAccessModule(user.id, moduleId);

    if (!access) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
  }

  const asset = await prisma.lessonAsset.findFirst({
    where: {
      moduleId,
      status: "READY",
    },
    orderBy: { createdAt: "desc" },
  });

  if (!asset?.renderedAssetPath) {
    return NextResponse.json({ error: "Rendered slide asset not found." }, { status: 404 });
  }

  let deck: Awaited<ReturnType<typeof loadRenderedSlides>>;

  try {
    deck = await loadRenderedSlides(asset.renderedAssetPath);
  } catch {
    return NextResponse.json({ error: "Rendered slide asset not found." }, { status: 404 });
  }

  const slide = deck.slides.find((item) => item.slideNumber === slideIndex);

  if (!slide?.imagePath) {
    return NextResponse.json({ error: "Slide image not found." }, { status: 404 });
  }

  const resolvedImagePath = resolveRenderedSlideImagePath(
    asset.renderedAssetPath,
    slide.imagePath,
  );

  let image: Buffer;

  try {
    image = await fs.readFile(resolvedImagePath);
  } catch {
    return NextResponse.json({ error: "Slide image not found." }, { status: 404 });
  }

  return new NextResponse(new Uint8Array(image), {
    headers: {
      "Content-Type": "image/png",
      "Cache-Control": moduleRecord.isPreview
        ? "public, max-age=300"
        : "private, max-age=300",
    },
  });
}
