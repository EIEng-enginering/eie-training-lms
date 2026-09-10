"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import type { EnhancedSlideContent } from "@/lib/enhanced-course-content";
import {
  clampSlideNumber,
  getHashSlideNumber,
  getLessonProgressPercent,
  getTeacherNotesNarration,
} from "./slide-viewer.utils";

type Slide = {
  slideNumber: number;
  title: string;
  bulletPoints: string[];
  notes: string[];
  hasImage: boolean;
  enhancedContent?: EnhancedSlideContent;
};

type SlideViewerProps = {
  moduleId: string;
  moduleHref: string;
  moduleTitle: string;
  slides: Slide[];
  initialSlide: number;
  imageWidth?: number;
  imageHeight?: number;
};

type ReadAloudState = "idle" | "speaking" | "paused";
type SidePanelMode = "book" | "guide" | "notes" | "sources";

function isEditingTarget(target: EventTarget | null) {
  if (!(target instanceof HTMLElement)) {
    return false;
  }

  if (target.isContentEditable) {
    return true;
  }

  return ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName);
}

function getInitialSlideIndex(slides: Slide[], initialSlide: number, hash: string) {
  if (!slides.length) {
    return 0;
  }

  const requestedSlide = getHashSlideNumber(hash, slides.length) ?? clampSlideNumber(initialSlide, slides.length);
  const requestedIndex = slides.findIndex((slide) => slide.slideNumber === requestedSlide);

  return requestedIndex >= 0 ? requestedIndex : 0;
}

export function SlideViewer({
  moduleId,
  moduleHref,
  moduleTitle,
  slides,
  initialSlide,
  imageWidth = 1600,
  imageHeight = 900,
}: SlideViewerProps) {
  const [currentIndex, setCurrentIndex] = useState(() =>
    getInitialSlideIndex(
      slides,
      initialSlide,
      typeof window === "undefined" ? "" : window.location.hash,
    ),
  );
  const [isBrowserFullscreen, setIsBrowserFullscreen] = useState(false);
  const [readAloudState, setReadAloudState] = useState<ReadAloudState>("idle");
  const [sidePanelMode, setSidePanelMode] = useState<SidePanelMode>("book");
  const rootRef = useRef<HTMLDivElement | null>(null);
  const speechSynthesisRef = useRef<SpeechSynthesis | null>(null);
  const utteranceRef = useRef<SpeechSynthesisUtterance | null>(null);
  const spokenSlideRef = useRef<number | null>(null);

  const activeIndex = Math.min(currentIndex, Math.max(0, slides.length - 1));
  const slide = slides[activeIndex] ?? slides[0];
  const progressPercent = useMemo(
    () => getLessonProgressPercent((slide?.slideNumber ?? 1) || activeIndex + 1, slides.length),
    [activeIndex, slide?.slideNumber, slides.length],
  );
  const slideImageSrc = slide
    ? `/api/modules/${moduleId}/slides/${slide.slideNumber}`
    : `/api/modules/${moduleId}/slides/1`;
  const teacherNotesNarration = useMemo(
    () =>
      getTeacherNotesNarration(
        moduleTitle,
        slide.slideNumber,
        slide.notes,
        slide.enhancedContent?.narrationText ?? "",
      ),
    [moduleTitle, slide.enhancedContent?.narrationText, slide.notes, slide.slideNumber],
  );
  const sourceNotes = useMemo(
    () => slide.enhancedContent?.sourceNotes ?? [],
    [slide.enhancedContent?.sourceNotes],
  );
  const courseBook = slide.enhancedContent?.courseBook ?? null;
  const visibleTabNarration = useMemo(() => {
    if (sidePanelMode === "book") {
      if (!courseBook) {
        return "";
      }

      return [
        `Course book section for slide ${slide.slideNumber}.`,
        `Slide title. ${slide.title}`,
        courseBook.title !== slide.title ? `Book chapter. ${courseBook.title}` : "",
        ...courseBook.paragraphs,
      ]
        .map((item) => item.trim())
        .filter(Boolean)
        .join(" ");
    }

    if (sidePanelMode === "guide") {
      return [
        `Learning guide for slide ${slide.slideNumber}.`,
        slide.enhancedContent?.keyIdea ? `Key idea. ${slide.enhancedContent.keyIdea}` : "",
        slide.enhancedContent?.narrationText
          ? `Explanation. ${slide.enhancedContent.narrationText}`
          : "",
        slide.enhancedContent?.activityPrompt
          ? `Learner activity. ${slide.enhancedContent.activityPrompt}`
          : "",
        slide.enhancedContent?.misconceptionPrompt
          ? `Boundary check. ${slide.enhancedContent.misconceptionPrompt}`
          : "",
        slide.enhancedContent?.transitionText
          ? `Transition. ${slide.enhancedContent.transitionText}`
          : "",
      ]
        .map((item) => item.trim())
        .filter(Boolean)
        .join(" ");
    }

    if (sidePanelMode === "sources") {
      return sourceNotes.length
        ? [`Source notes for slide ${slide.slideNumber}.`, ...sourceNotes].join(" ")
        : "";
    }

    return teacherNotesNarration;
  }, [
    courseBook,
    sidePanelMode,
    slide.enhancedContent?.activityPrompt,
    slide.enhancedContent?.keyIdea,
    slide.enhancedContent?.misconceptionPrompt,
    slide.enhancedContent?.narrationText,
    slide.enhancedContent?.transitionText,
    slide.slideNumber,
    slide.title,
    sourceNotes,
    teacherNotesNarration,
  ]);

  const goToIndex = (nextIndex: number) => {
    const maxIndex = Math.max(0, slides.length - 1);
    setCurrentIndex(Math.min(maxIndex, Math.max(0, nextIndex)));
  };

  const goToSlideNumber = (slideNumber: number) => {
    const nextIndex = slides.findIndex((item) => item.slideNumber === slideNumber);

    if (nextIndex >= 0) {
      setCurrentIndex(nextIndex);
    }
  };

  const goToPrevious = () => {
    setCurrentIndex((value) => Math.max(0, value - 1));
  };

  const goToNext = () => {
    const maxIndex = Math.max(0, slides.length - 1);
    setCurrentIndex((value) => Math.min(maxIndex, value + 1));
  };

  const persistProgress = useEffectEvent((slideNumber: number, startedAt: number) => {
    const payload = JSON.stringify({
      slideNumber,
      timeSpentSeconds: Math.max(5, Math.round((Date.now() - startedAt) / 1000)),
    });
    const url = `/api/modules/${moduleId}/progress`;

    if (typeof navigator !== "undefined" && typeof navigator.sendBeacon === "function") {
      const blob = new Blob([payload], { type: "application/json" });
      navigator.sendBeacon(url, blob);
      return;
    }

    void fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: payload,
      keepalive: true,
    }).catch(() => {
      // The viewer remains functional if progress persistence fails.
    });
  });

  const syncSlideFromHash = useEffectEvent(() => {
    const hashSlide = getHashSlideNumber(window.location.hash, slides.length);

    if (hashSlide) {
      goToSlideNumber(hashSlide);
    }
  });

  const handleKeyboardNavigation = useEffectEvent((event: KeyboardEvent) => {
    if (event.defaultPrevented || isEditingTarget(event.target)) {
      return;
    }

    if (event.key === "ArrowLeft" || event.key === "PageUp") {
      event.preventDefault();
      goToPrevious();
      return;
    }

    if (event.key === "ArrowRight" || event.key === "PageDown" || event.key === " ") {
      event.preventDefault();
      goToNext();
      return;
    }

    if (event.key === "Home") {
      event.preventDefault();
      goToIndex(0);
      return;
    }

    if (event.key === "End") {
      event.preventDefault();
      goToIndex(slides.length - 1);
    }
  });

  useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }

    if (window.speechSynthesis && typeof window.SpeechSynthesisUtterance !== "undefined") {
      speechSynthesisRef.current = window.speechSynthesis;
    }
  }, []);

  useEffect(() => {
    if (typeof document === "undefined") {
      return;
    }

    const previousBodyOverflow = document.body.style.overflow;
    const previousHtmlOverflow = document.documentElement.style.overflow;

    document.body.style.overflow = "hidden";
    document.documentElement.style.overflow = "hidden";

    return () => {
      document.body.style.overflow = previousBodyOverflow;
      document.documentElement.style.overflow = previousHtmlOverflow;
    };
  }, []);

  useEffect(() => {
    if (!slide || typeof window === "undefined") {
      return;
    }

    const url = new URL(window.location.href);
    url.hash = `slide-${slide.slideNumber}`;
    window.history.replaceState(null, "", url);
  }, [slide]);

  useEffect(() => {
    if (!slide || typeof window === "undefined") {
      return;
    }

    const startedAt = Date.now();
    let persisted = false;
    const progressTimer = window.setTimeout(() => {
      persisted = true;
      persistProgress(slide.slideNumber, startedAt);
    }, 5000);

    return () => {
      window.clearTimeout(progressTimer);

      if (!persisted) {
        persistProgress(slide.slideNumber, startedAt);
      }
    };
  }, [slide]);

  useEffect(() => {
    if (spokenSlideRef.current !== null && spokenSlideRef.current !== slide.slideNumber) {
      speechSynthesisRef.current?.cancel();
      utteranceRef.current = null;
      spokenSlideRef.current = null;
      setReadAloudState("idle");
    }
  }, [slide.slideNumber]);

  useEffect(() => {
    if (spokenSlideRef.current !== null) {
      speechSynthesisRef.current?.cancel();
      utteranceRef.current = null;
      spokenSlideRef.current = null;
      setReadAloudState("idle");
    }
  }, [sidePanelMode]);

  useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }

    window.addEventListener("keydown", handleKeyboardNavigation);
    window.addEventListener("hashchange", syncSlideFromHash);

    return () => {
      window.removeEventListener("keydown", handleKeyboardNavigation);
      window.removeEventListener("hashchange", syncSlideFromHash);
    };
  }, []);

  useEffect(() => {
    if (typeof document === "undefined") {
      return;
    }

    const syncFullscreenState = () => {
      setIsBrowserFullscreen(Boolean(document.fullscreenElement));
    };

    document.addEventListener("fullscreenchange", syncFullscreenState);

    return () => {
      document.removeEventListener("fullscreenchange", syncFullscreenState);
    };
  }, []);

  useEffect(() => {
    return () => {
      speechSynthesisRef.current?.cancel();
      utteranceRef.current = null;
      spokenSlideRef.current = null;
    };
  }, []);

  if (!slide) {
    return (
      <div className="fixed inset-0 z-50 grid place-items-center bg-slate-950 px-6 text-center text-white">
        <div className="max-w-xl space-y-4">
          <h1 className="font-[family-name:var(--font-display)] text-3xl font-bold">
            Lesson content is not ready yet
          </h1>
          <p className="text-sm leading-7 text-slate-300">
            No rendered slide data is available for this module yet. Return to the module page and
            re-upload the PowerPoint from the admin area to activate the full lesson player.
          </p>
          <Link
            href={moduleHref}
            className="inline-flex rounded-full bg-white px-5 py-3 text-sm font-semibold text-slate-950"
          >
            Return to module
          </Link>
        </div>
      </div>
    );
  }

  const canGoPrevious = activeIndex > 0;
  const canGoNext = activeIndex < slides.length - 1;

  const toggleBrowserFullscreen = async () => {
    if (!rootRef.current) {
      return;
    }

    if (document.fullscreenElement) {
      await document.exitFullscreen();
      return;
    }

    await rootRef.current.requestFullscreen();
  };

  const startReadingTeacherNotes = () => {
    const synthesis = speechSynthesisRef.current;

    if (!synthesis || !visibleTabNarration) {
      return;
    }

    synthesis.cancel();

    const utterance = new SpeechSynthesisUtterance(visibleTabNarration);
    utterance.rate = 1;
    utterance.onstart = () => {
      setReadAloudState("speaking");
    };
    utterance.onpause = () => {
      setReadAloudState("paused");
    };
    utterance.onresume = () => {
      setReadAloudState("speaking");
    };
    utterance.onend = () => {
      utteranceRef.current = null;
      spokenSlideRef.current = null;
      setReadAloudState("idle");
    };
    utterance.onerror = () => {
      utteranceRef.current = null;
      spokenSlideRef.current = null;
      setReadAloudState("idle");
    };

    utteranceRef.current = utterance;
    spokenSlideRef.current = slide.slideNumber;
    setReadAloudState("speaking");
    synthesis.speak(utterance);
  };

  const toggleTeacherNotesAudio = () => {
    const synthesis = speechSynthesisRef.current;

    if (!synthesis || !visibleTabNarration) {
      return;
    }

    if (
      readAloudState === "speaking" &&
      spokenSlideRef.current === slide.slideNumber &&
      synthesis.speaking &&
      !synthesis.paused
    ) {
      synthesis.pause();
      setReadAloudState("paused");
      return;
    }

    if (
      readAloudState === "paused" &&
      spokenSlideRef.current === slide.slideNumber &&
      synthesis.paused
    ) {
      synthesis.resume();
      setReadAloudState("speaking");
      return;
    }

    startReadingTeacherNotes();
  };

  const readAloudButtonLabel =
    readAloudState === "speaking"
      ? "Pause"
      : readAloudState === "paused"
        ? "Resume"
        : "Read aloud";
  const isReadAloudDisabled = !visibleTabNarration;
  const readAloudTitle = isReadAloudDisabled
    ? "No readable text is available in the current tab"
    : readAloudState === "speaking"
      ? "Pause reading the current tab"
      : readAloudState === "paused"
        ? "Resume reading the current tab"
        : "Read the current tab aloud";

  return (
    <div ref={rootRef} className="fixed inset-0 z-50 overflow-hidden bg-slate-950 text-white">
      <a
        href="#lesson-main-content"
        className="sr-only left-4 top-4 z-[60] rounded-full bg-white px-4 py-3 text-sm font-semibold text-slate-950 focus:not-sr-only focus:absolute"
      >
        Jump to lesson content
      </a>

      <div className="absolute inset-0 bg-[radial-gradient(circle_at_top,rgba(10,93,168,0.35),transparent_32%),linear-gradient(180deg,rgba(8,19,34,1)_0%,rgba(8,19,34,0.96)_100%)]" />

      <div className="relative flex h-full flex-col">
        <div className="mx-auto grid min-h-0 w-full max-w-[112rem] flex-1 gap-4 px-4 py-4 sm:px-6 xl:grid-cols-[minmax(0,1fr)_22rem] xl:px-8">
          <main id="lesson-main-content" className="flex min-h-0 flex-col gap-4">
            <section className="flex min-h-0 flex-1 flex-col rounded-[2rem] border border-white/10 bg-white/5 p-4 shadow-[0_32px_64px_rgba(0,0,0,0.22)] backdrop-blur">
              <div className="flex min-h-0 flex-1 items-center justify-center overflow-hidden rounded-[1.75rem] bg-slate-900/55 p-2 sm:p-4">
                <div
                  className="relative h-full min-h-[320px] w-full overflow-hidden rounded-[1.4rem] border border-white/8 bg-white shadow-2xl shadow-slate-950/35"
                  style={{ aspectRatio: `${imageWidth} / ${imageHeight}` }}
                >
                  {slide.hasImage ? (
                    <Image
                      src={slideImageSrc}
                      alt={`${moduleTitle} slide ${slide.slideNumber}`}
                      fill
                      sizes="(min-width: 1280px) calc(100vw - 32rem), 100vw"
                      unoptimized
                      className="bg-white object-contain"
                    />
                  ) : (
                    <div className="flex min-h-[420px] flex-col justify-center overflow-y-auto bg-white px-8 py-10 text-slate-900 sm:px-12">
                      <div className="text-xs font-semibold uppercase tracking-[0.18em] text-[color:var(--primary)]">
                        Slide {slide.slideNumber}
                      </div>
                      <h2 className="mt-4 max-w-4xl text-3xl font-bold leading-tight text-slate-950 sm:text-5xl">
                        {slide.title}
                      </h2>
                      {slide.bulletPoints.length ? (
                        <ul className="mt-8 max-w-4xl space-y-4 text-lg leading-8 text-slate-700 sm:text-xl">
                          {slide.bulletPoints.map((point, index) => (
                            <li key={`${slide.slideNumber}-fallback-point-${index}`} className="flex gap-3">
                              <span className="mt-3 size-2 shrink-0 rounded-full bg-[color:var(--primary)]" />
                              <span>{point}</span>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p className="mt-8 max-w-3xl text-lg leading-8 text-slate-600">
                          This text-only lesson asset does not include slide bullet content yet.
                          Re-upload the PowerPoint from the admin dashboard to generate the full
                          visual lesson view.
                        </p>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </section>
          </main>

          <aside className="min-h-0">
            <section className="flex h-full min-h-0 flex-col rounded-[2rem] border border-white/10 bg-white/96 p-5 text-slate-900 shadow-[0_24px_48px_rgba(0,0,0,0.18)]">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[color:var(--primary)]">
                    Structured lesson
                  </p>
                  <h3 className="text-xl font-bold text-slate-900">Slide {slide.slideNumber}</h3>
                </div>
                <button
                  type="button"
                  onClick={toggleTeacherNotesAudio}
                  disabled={isReadAloudDisabled}
                  aria-pressed={readAloudState === "speaking" || readAloudState === "paused"}
                  title={readAloudTitle}
                  className="rounded-full border border-slate-200 bg-white px-3 py-2 text-xs font-semibold uppercase tracking-[0.18em] text-slate-700 transition hover:border-[color:var(--primary)] hover:text-[color:var(--primary)] disabled:cursor-not-allowed disabled:opacity-45"
                >
                  {readAloudButtonLabel}
                </button>
              </div>

              <div className="mt-4 grid grid-cols-4 gap-2 rounded-full bg-slate-100 p-1 text-xs font-semibold">
                {[
                  ["book", "Book"],
                  ["guide", "Guide"],
                  ["notes", "Notes"],
                  ["sources", "Sources"],
                ].map(([mode, label]) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setSidePanelMode(mode as SidePanelMode)}
                    className={`rounded-full px-3 py-2 transition ${
                      sidePanelMode === mode
                        ? "bg-white text-[color:var(--primary)] shadow-sm"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <div className="mt-5 min-h-0 space-y-4 overflow-y-auto pr-1">
                {sidePanelMode === "book" ? (
                  courseBook ? (
                    <>
                      <div className="rounded-[1.5rem] border border-sky-200 bg-sky-50 px-4 py-4">
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div>
                            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-sky-700">
                              Course book section
                            </p>
                            <h4 className="mt-2 text-base font-bold leading-6 text-slate-950">
                              {slide.title}
                            </h4>
                            {courseBook.title !== slide.title ? (
                              <p className="mt-2 text-xs leading-5 text-sky-800">
                                Book chapter: {courseBook.title}
                              </p>
                            ) : null}
                          </div>
                          <span className="rounded-full border border-sky-200 bg-white px-3 py-1 text-[0.68rem] font-semibold uppercase tracking-[0.12em] text-sky-800">
                            {courseBook.matchStatus === "matched" ? "Matched" : "Suggested"}
                          </span>
                        </div>
                        <p className="mt-3 text-xs leading-6 text-sky-950">
                          {slide.enhancedContent?.bookPlaceholder}
                        </p>
                        <p className="mt-2 text-xs leading-6 text-sky-800">
                          {courseBook.paragraphs.length} book paragraphs are shown for this slide.
                        </p>
                      </div>
                      {courseBook.paragraphs.length ? (
                        courseBook.paragraphs.map((paragraph, index) => (
                          <p
                            key={`${slide.slideNumber}-book-${courseBook.sortOrder}-${index}`}
                            className="rounded-[1.25rem] border border-slate-200 bg-white px-4 py-4 text-sm leading-7 text-slate-700"
                          >
                            {paragraph}
                          </p>
                        ))
                      ) : (
                        <div className="rounded-[1.5rem] border border-dashed border-slate-300 bg-slate-50 px-4 py-4 text-sm leading-7 text-slate-500">
                          This matched course-book heading does not contain paragraph text yet.
                          Use the Guide tab for the slide explanation and activity.
                        </div>
                      )}
                      <div className="rounded-[1.5rem] border border-slate-200 bg-slate-50 px-4 py-4 text-xs leading-6 text-slate-600">
                        The course book PDF is available from the protected course module page for
                        enrolled learners and authorised administrators.
                      </div>
                    </>
                  ) : (
                    <div className="rounded-[1.5rem] border border-dashed border-slate-300 bg-slate-50 px-4 py-4 text-sm leading-7 text-slate-500">
                      No course-book section is available for this slide yet.
                    </div>
                  )
                ) : null}

                {sidePanelMode === "guide" ? (
                  <>
                    <div className="rounded-[1.5rem] border border-slate-200 bg-slate-50 px-4 py-4">
                      <p className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">
                        Key idea
                      </p>
                      <p className="mt-2 text-sm leading-7 text-slate-800">
                        {slide.enhancedContent?.keyIdea || slide.title}
                      </p>
                    </div>
                    <div className="rounded-[1.5rem] border border-slate-200 bg-white px-4 py-4">
                      <p className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">
                        Explanation
                      </p>
                      {slide.enhancedContent?.narrationText ? (
                        <p className="mt-2 text-sm leading-7 text-slate-700">
                          {slide.enhancedContent.narrationText}
                        </p>
                      ) : (
                        <p className="mt-2 text-sm leading-7 text-slate-500">
                          Use the Notes tab for the extracted PowerPoint speaker notes.
                        </p>
                      )}
                    </div>
                    <div className="rounded-[1.5rem] border border-orange-200 bg-orange-50 px-4 py-4">
                      <p className="text-xs font-semibold uppercase tracking-[0.16em] text-orange-700">
                        Learner activity
                      </p>
                      <p className="mt-2 text-sm leading-7 text-orange-950">
                        {slide.enhancedContent?.activityPrompt}
                      </p>
                    </div>
                    <div className="rounded-[1.5rem] border border-amber-200 bg-amber-50 px-4 py-4">
                      <p className="text-xs font-semibold uppercase tracking-[0.16em] text-amber-700">
                        Boundary check
                      </p>
                      <p className="mt-2 text-sm leading-7 text-amber-950">
                        {slide.enhancedContent?.misconceptionPrompt}
                      </p>
                    </div>
                    {slide.enhancedContent?.transitionText ? (
                      <div className="rounded-[1.5rem] border border-slate-200 bg-slate-50 px-4 py-4">
                        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">
                          Transition
                        </p>
                        <p className="mt-2 text-sm leading-7 text-slate-700">
                          {slide.enhancedContent.transitionText}
                        </p>
                      </div>
                    ) : null}
                  </>
                ) : null}

                {sidePanelMode === "notes" ? (
                  slide.notes.length ? (
                    slide.notes.map((note, index) => (
                      <div
                        key={`${slide.slideNumber}-note-${index}`}
                        className="rounded-[1.5rem] border border-slate-200 bg-slate-50 px-4 py-4 text-sm leading-7 text-slate-700"
                      >
                        {note}
                      </div>
                    ))
                  ) : (
                    <div className="rounded-[1.5rem] border border-dashed border-slate-300 bg-slate-50 px-4 py-4 text-sm leading-7 text-slate-500">
                      No teacher notes were found for this slide in the uploaded PowerPoint file.
                    </div>
                  )
                ) : null}

                {sidePanelMode === "sources" ? (
                  sourceNotes.length ? (
                    sourceNotes.map((note, index) => (
                      <div
                        key={`${slide.slideNumber}-source-${index}`}
                        className="rounded-[1.5rem] border border-slate-200 bg-slate-50 px-4 py-4 text-sm leading-7 text-slate-700"
                      >
                        {note}
                      </div>
                    ))
                  ) : (
                    <div className="rounded-[1.5rem] border border-dashed border-slate-300 bg-slate-50 px-4 py-4 text-sm leading-7 text-slate-500">
                      No source notes have been extracted for this slide.
                    </div>
                  )
                ) : null}
              </div>
            </section>
          </aside>
        </div>

        <footer className="border-t border-white/10 bg-slate-950/88 backdrop-blur">
          <div className="mx-auto w-full max-w-[112rem] px-4 py-4 sm:px-6 xl:px-8">
            <div className="grid gap-4 xl:grid-cols-[auto_minmax(0,1fr)_auto]">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={goToPrevious}
                  disabled={!canGoPrevious}
                  className="rounded-full border border-white/12 bg-white/6 px-5 py-3 text-sm font-semibold text-white transition hover:border-white/30 hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-45"
                >
                  Previous slide
                </button>
                <button
                  type="button"
                  onClick={goToNext}
                  disabled={!canGoNext}
                  className="rounded-full bg-[color:var(--primary)] px-5 py-3 text-sm font-semibold text-white transition hover:bg-[color:var(--primary-strong)] disabled:cursor-not-allowed disabled:opacity-45"
                >
                  Next slide
                </button>
              </div>

              <div className="flex flex-wrap items-center justify-center gap-3 text-center xl:justify-start xl:text-left">
                <div className="rounded-full border border-white/10 bg-white/6 px-4 py-2 text-xs font-semibold uppercase tracking-[0.22em] text-slate-200">
                  {progressPercent}% through module
                </div>
                <p className="text-sm leading-7 text-slate-300">
                  Lesson controls stay on screen throughout the lesson, and the original PowerPoint
                  file is still kept private.
                </p>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => {
                    void toggleBrowserFullscreen();
                  }}
                  className="rounded-full border border-white/12 bg-white/6 px-5 py-3 text-sm font-semibold text-white transition hover:border-white/30 hover:bg-white/10"
                >
                  {isBrowserFullscreen ? "Exit browser full screen" : "Browser full screen"}
                </button>
                <Link
                  href={moduleHref}
                  className="rounded-full border border-white/12 bg-transparent px-5 py-3 text-sm font-semibold text-white transition hover:border-white/30 hover:bg-white/10"
                >
                  Return to module
                </Link>
              </div>
            </div>
          </div>
        </footer>
      </div>
    </div>
  );
}
