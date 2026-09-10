export function clampSlideNumber(requestedSlide: number, totalSlides: number) {
  if (totalSlides <= 0) {
    return 1;
  }

  if (!Number.isFinite(requestedSlide)) {
    return 1;
  }

  return Math.min(totalSlides, Math.max(1, Math.trunc(requestedSlide)));
}

export function getLessonProgressPercent(currentSlide: number, totalSlides: number) {
  if (totalSlides <= 0) {
    return 0;
  }

  return Math.round((clampSlideNumber(currentSlide, totalSlides) / totalSlides) * 100);
}

export function getHashSlideNumber(hash: string, totalSlides: number) {
  const match = /^#slide-(\d+)$/.exec(hash.trim());

  if (!match) {
    return null;
  }

  return clampSlideNumber(Number(match[1]), totalSlides);
}

export function getTeacherNotesNarration(
  moduleTitle: string,
  slideNumber: number,
  notes: string[],
  preferredNarration = "",
) {
  const cleanedNotes = preferredNarration.trim()
    ? [preferredNarration.trim()]
    : notes.map((note) => note.trim()).filter(Boolean);

  if (!cleanedNotes.length) {
    return "";
  }

  return [`Teacher notes for slide ${slideNumber} in ${moduleTitle}.`, ...cleanedNotes].join(" ");
}
