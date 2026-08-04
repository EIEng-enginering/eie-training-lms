import fs from "node:fs/promises";
import Image from "next/image";
import { SectionHeading } from "@/components/section-heading";
import {
  parseExtractedSlideDeck,
  resolveRenderedSlideImagePath,
} from "@/lib/pptx";
import { getPreviewModules } from "@/lib/queries";

export default async function PreviewPage() {
  const modules = await getPreviewModules();
  const previewModules = (
    await Promise.all(
      modules.map(async (module) => {
        const asset = module.lessonAssets[0];
        const deck = parseExtractedSlideDeck(asset?.extractedTextJson);

        if (!asset?.renderedAssetPath || !deck) {
          return null;
        }

        const slides = [];

        for (const slide of deck.slides) {
          if (!slide.imagePath) {
            continue;
          }

          const resolvedImagePath = resolveRenderedSlideImagePath(
            asset.renderedAssetPath,
            slide.imagePath,
          );

          try {
            await fs.access(resolvedImagePath);
            slides.push(slide);
          } catch {
            continue;
          }

          if (slides.length >= 2) {
            break;
          }
        }

        if (!slides.length) {
          return null;
        }

        return {
          module,
          slides,
          imageWidth: deck.imageWidth ?? 1600,
          imageHeight: deck.imageHeight ?? 900,
        };
      }),
    )
  ).filter((module): module is NonNullable<typeof module> => Boolean(module));

  return (
    <div className="container-shell space-y-10 py-16">
      <SectionHeading
        eyebrow="Guest Preview"
        title="Preview sample modules, lesson content, and example exam questions."
        description="Guests can review selected sample material before creating an account or purchasing access."
      />
      <div className="grid gap-8">
        {previewModules.length ? (
          previewModules.map(({ module, slides, imageWidth, imageHeight }) => {
            const sampleQuestions = module.exams.flatMap((exam) => exam.questions);

            return (
              <article
                key={module.id}
                className="surface-card grid gap-8 p-8 lg:grid-cols-[1fr_0.9fr]"
              >
                <div className="space-y-4">
                  <p className="eyebrow">Preview Module</p>
                  <h2 className="font-[family-name:var(--font-display)] text-3xl font-bold text-slate-900">
                    {module.title}
                  </h2>
                  <p className="text-sm leading-7 text-slate-600">{module.description}</p>
                  <div className="grid gap-4">
                    {slides.map((slide) => (
                      <div
                        key={slide.slideNumber}
                        className="rounded-3xl border border-[color:var(--border)] bg-slate-50 p-6"
                      >
                        <p className="text-xs font-semibold uppercase tracking-[0.24em] text-slate-500">
                          Slide {slide.slideNumber}
                        </p>
                        <h3 className="mt-2 text-xl font-semibold text-slate-900">
                          {slide.title}
                        </h3>
                        <div className="mt-4 overflow-hidden rounded-2xl border border-slate-200 bg-white">
                          <Image
                            src={`/api/modules/${module.id}/slides/${slide.slideNumber}`}
                            alt={`${module.title} preview slide ${slide.slideNumber}`}
                            width={imageWidth}
                            height={imageHeight}
                            unoptimized
                            className="block h-auto w-full object-contain"
                          />
                        </div>
                        <ul className="mt-4 space-y-2 text-sm text-slate-600">
                          {slide.bulletPoints.map((point) => (
                            <li key={point}>• {point}</li>
                          ))}
                        </ul>
                        {slide.notes.length ? (
                          <div className="mt-4 rounded-2xl border border-slate-200 bg-white p-4 text-sm leading-7 text-slate-700">
                            <p className="text-xs font-semibold uppercase tracking-[0.24em] text-slate-500">
                              Speaker notes
                            </p>
                            <div className="mt-3 space-y-3">
                              {slide.notes.slice(0, 2).map((note, index) => (
                                <p key={`${slide.slideNumber}-preview-note-${index}`}>{note}</p>
                              ))}
                            </div>
                          </div>
                        ) : null}
                      </div>
                    ))}
                  </div>
                </div>
                <div className="space-y-4">
                  <p className="eyebrow">Sample Assessment</p>
                  {sampleQuestions.length ? (
                    sampleQuestions.map((question) => (
                      <div
                        key={question.id}
                        className="rounded-3xl border border-[color:var(--border)] bg-white p-6"
                      >
                        <p className="text-sm font-semibold text-slate-900">
                          {question.text}
                        </p>
                        <p className="mt-2 text-sm text-slate-500">
                          {question.explanation}
                        </p>
                      </div>
                    ))
                  ) : (
                    <div className="rounded-3xl border border-dashed border-[color:var(--border)] bg-slate-50 p-6 text-sm text-slate-500">
                      Sample questions will appear here once published for preview.
                    </div>
                  )}
                </div>
              </article>
            );
          })
        ) : (
          <div className="surface-card p-8 text-sm leading-7 text-slate-600">
            Preview lesson assets are being refreshed. Contact EIE if you would like
            a guided demonstration while the sample library is updated.
          </div>
        )}
      </div>
    </div>
  );
}
