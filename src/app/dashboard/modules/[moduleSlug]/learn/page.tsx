import { notFound } from "next/navigation";
import { SlideViewer } from "@/components/slide-viewer";
import { canAccessModule } from "@/lib/access";
import { loadRenderedSlides } from "@/lib/pptx";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/session";

export default async function DashboardLearnPage({
  params,
}: {
  params: Promise<{ moduleSlug: string }>;
}) {
  const user = await requireUser();
  const { moduleSlug } = await params;
  const moduleRecord = await prisma.module.findUnique({
    where: { slug: moduleSlug },
    include: {
      course: true,
      lessonAssets: {
        orderBy: { createdAt: "desc" },
        take: 1,
      },
    },
  });

  if (!moduleRecord) {
    notFound();
  }

  if (moduleRecord.status !== "PUBLISHED" || moduleRecord.course.status !== "PUBLISHED") {
    notFound();
  }

  const access = await canAccessModule(user.id, moduleRecord.id);

  if (!access) {
    notFound();
  }

  const progress = await prisma.moduleProgress.findUnique({
    where: {
      userId_moduleId: {
        userId: user.id,
        moduleId: moduleRecord.id,
      },
    },
  });
  const asset = moduleRecord.lessonAssets[0];

  if (!asset?.renderedAssetPath) {
    return (
      <div className="surface-card p-8 text-sm text-slate-600">
        No rendered lesson asset is available yet for this module. Upload a PowerPoint
        from the admin dashboard to activate the secure lesson viewer.
      </div>
    );
  }

  let rendered: Awaited<ReturnType<typeof loadRenderedSlides>>;

  try {
    rendered = await loadRenderedSlides(asset.renderedAssetPath);
  } catch {
    return (
      <div className="surface-card p-8 text-sm text-slate-600">
        The stored lesson asset could not be read. Re-upload the module PowerPoint
        from the admin dashboard to regenerate the secure slide viewer content.
      </div>
    );
  }

  return (
    <SlideViewer
      moduleId={moduleRecord.id}
      moduleHref={`/dashboard/modules/${moduleRecord.slug}`}
      moduleTitle={moduleRecord.title}
      slides={rendered.slides.map((slide) => ({
        slideNumber: slide.slideNumber,
        title: slide.title,
        bulletPoints: slide.bulletPoints,
        notes: slide.notes,
        hasImage: Boolean(slide.imagePath),
      }))}
      initialSlide={progress?.lastSlideViewed || 1}
      imageWidth={rendered.imageWidth}
      imageHeight={rendered.imageHeight}
    />
  );
}
