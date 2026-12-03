"use client";

import { useEffect, useRef, useState } from "react";
import { saveProgress } from "@/lib/fiction/actions";

// Reading position within the chapter text, in thousandths (0 = start, 1000 = end).
function chapterOffset() {
  const text = document.getElementById("fiction-chapter-text");
  if (!text) return 0;
  const box = text.getBoundingClientRect();
  const travelled = window.innerHeight * 0.35 - box.top;
  return Math.max(0, Math.min(1000, Math.round((travelled / Math.max(1, box.height)) * 1000)));
}

export function TrackReading({ slug, position, resume }: { slug: string; position: number; resume?: number }) {
  const last = useRef(-1);
  const [status, setStatus] = useState("");
  useEffect(() => {
    const text = document.getElementById("fiction-chapter-text");
    if (resume && resume > 20 && text) {
      const top = text.getBoundingClientRect().top + window.scrollY + (text.offsetHeight * resume) / 1000 - window.innerHeight * 0.35;
      window.scrollTo({ top: Math.max(0, top) });
      window.requestAnimationFrame(() => setStatus("Returned to your saved place in this chapter."));
    }
    let timer: number | undefined;
    const save = () => {
      const value = chapterOffset();
      if (last.current >= 0 && Math.abs(value - last.current) < 20) return;
      last.current = value;
      void saveProgress(slug, position, value).catch(() => {});
    };
    const first = window.setTimeout(() => { if (document.visibilityState === "visible") save(); }, 1600);
    const onScroll = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(save, 2500);
    };
    const onHide = () => { if (document.visibilityState === "hidden") save(); };
    window.addEventListener("scroll", onScroll, { passive: true });
    document.addEventListener("visibilitychange", onHide);
    return () => {
      window.clearTimeout(first);
      window.clearTimeout(timer);
      window.removeEventListener("scroll", onScroll);
      document.removeEventListener("visibilitychange", onHide);
    };
  }, [slug, position, resume]);
  return <div className="fiction-progress-save">
    <button type="button" className="fiction-button outline" onClick={async () => {
      const value = chapterOffset();
      last.current = value;
      try {
        await saveProgress(slug, position, value);
        setStatus("Reading position saved.");
      } catch {
        setStatus("Your reading position could not be saved. Check your connection and try again.");
      }
    }}>Save reading position</button>
    <p role="status" aria-live="polite" className="fiction-muted">{status}</p>
  </div>;
}
