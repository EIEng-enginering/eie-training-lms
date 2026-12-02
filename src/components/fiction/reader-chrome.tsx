"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  fontDetails, readerCookie, readerDefaults, readerFonts, readerSizes, readerSpacing, readerThemes, readerWidths, serializeReaderPreferences,
  themeChrome, themeDetails, widthDetails, type ReaderPreferences,
} from "@/lib/fiction/reader-preferences";

export type ContentsEntry = { position: number; title: string; part: string | null; url: string };
type Props = {
  bookTitle: string; bookUrl: string; position: number; chapterTitle: string; words: number;
  previous?: string; next?: string; contents: ContentsEntry[]; initial: ReaderPreferences;
};

const wordsPerMinute = 230;
const editable = "input,textarea,select,button,[contenteditable],dialog[open] *";

export function ReaderChrome({ bookTitle, bookUrl, position, chapterTitle, words, previous, next, contents, initial }: Props) {
  const [preferences, setPreferences] = useState<ReaderPreferences>(initial);
  const [progress, setProgress] = useState(0);
  const settings = useRef<HTMLDialogElement>(null);
  const toc = useRef<HTMLDialogElement>(null);
  const router = useRouter();

  const setChrome = useCallback((visible: boolean) => {
    const node = document.getElementById("fiction-reader");
    if (!node) return;
    if (!visible && (settings.current?.open || toc.current?.open || node.querySelector(".fiction-read-top:focus-within, .fiction-read-bottom:focus-within"))) return;
    node.dataset.chrome = visible ? "shown" : "hidden";
  }, []);

  // Marks the reader as interactive (used by tests and for styling hooks).
  useEffect(() => { document.getElementById("fiction-reader")?.setAttribute("data-ready", "true"); }, []);

  // Progress through the chapter text and auto-hiding bars on small screens.
  useEffect(() => {
    let lastY = window.scrollY;
    let frame = 0;
    const measure = () => {
      frame = 0;
      const text = document.getElementById("fiction-chapter-text");
      if (text) {
        const box = text.getBoundingClientRect();
        // 0 while the chapter opening is in view; 1 once the last line is comfortably on screen.
        const read = -box.top / Math.max(1, box.height - window.innerHeight * .7);
        setProgress(Math.max(0, Math.min(1, read)));
      }
      const y = window.scrollY;
      const nearEnd = y + window.innerHeight >= document.documentElement.scrollHeight - 80;
      if (y < 120 || nearEnd || y < lastY - 8) setChrome(true);
      else if (y > lastY + 8) setChrome(false);
      if (Math.abs(y - lastY) > 8) lastY = y;
    };
    const schedule = () => { if (!frame) frame = requestAnimationFrame(measure); };
    schedule();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    return () => { window.removeEventListener("scroll", schedule); window.removeEventListener("resize", schedule); cancelAnimationFrame(frame); };
  }, [setChrome]);

  // Keyboard: arrow keys (with or without Alt) change chapter. No single-character shortcuts.
  useEffect(() => {
    const navigate = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.shiftKey || (event.target as Element | null)?.closest?.(editable)) return;
      const url = event.key === "ArrowLeft" ? previous : event.key === "ArrowRight" ? next : undefined;
      if (url) { event.preventDefault(); router.push(url); }
    };
    window.addEventListener("keydown", navigate);
    return () => window.removeEventListener("keydown", navigate);
  }, [previous, next, router]);

  // Tap the middle of the page to show or hide the bars; optional edge taps and swipes.
  useEffect(() => {
    // The whole reading surface responds, including the side margins, but not the toolbars, forms or comments.
    const text = document.getElementById("fiction-reader");
    if (!text) return;
    const onPage = (target: EventTarget | null) => {
      const element = target as Element | null;
      return !!element && (element === text || element.classList.contains("fiction-read-shell") || !!element.closest(".fiction-chapter"));
    };
    let start: { x: number; y: number; t: number } | null = null;
    const onClick = (event: MouseEvent) => {
      if (!onPage(event.target) || (event.target as Element).closest("a,button,input,textarea,select") || window.getSelection()?.toString()) return;
      const share = event.clientX / window.innerWidth;
      if (preferences.gestures && share < .25) { window.scrollBy({ top: -window.innerHeight * .85, behavior: scrollBehaviour() }); return; }
      if (preferences.gestures && share > .75) { window.scrollBy({ top: window.innerHeight * .85, behavior: scrollBehaviour() }); return; }
      const node = document.getElementById("fiction-reader");
      setChrome(node?.dataset.chrome === "hidden");
    };
    const onStart = (event: TouchEvent) => { if (!onPage(event.target)) { start = null; return; } const touch = event.touches[0]; start = touch && event.touches.length === 1 ? { x: touch.clientX, y: touch.clientY, t: Date.now() } : null; };
    const onEnd = (event: TouchEvent) => {
      const touch = event.changedTouches[0];
      if (!preferences.gestures || !start || !touch) return;
      const dx = touch.clientX - start.x, dy = touch.clientY - start.y;
      if (Date.now() - start.t < 700 && Math.abs(dx) > 90 && Math.abs(dy) < Math.abs(dx) / 2.5) {
        const url = dx < 0 ? next : previous;
        if (url) router.push(url);
      }
      start = null;
    };
    text.addEventListener("click", onClick);
    text.addEventListener("touchstart", onStart, { passive: true });
    text.addEventListener("touchend", onEnd, { passive: true });
    return () => { text.removeEventListener("click", onClick); text.removeEventListener("touchstart", onStart); text.removeEventListener("touchend", onEnd); };
  }, [preferences.gestures, previous, next, router, setChrome]);

  function update(changes: Partial<ReaderPreferences>) {
    const chosen = { ...preferences, ...changes };
    setPreferences(chosen);
    const node = document.getElementById("fiction-reader");
    if (node) apply(node, chosen);
    remember(chosen);
  }
  const open = (dialog: HTMLDialogElement | null) => {
    setChrome(true);
    // Browsers with invoker commands open the sheet themselves through commandfor.
    if (dialog && !dialog.open && !("commandForElement" in HTMLButtonElement.prototype)) dialog.showModal();
  };
  const closeOnBackdrop = (event: React.MouseEvent<HTMLDialogElement>) => { if (event.target === event.currentTarget) event.currentTarget.close(); };
  const minutesLeft = Math.max(0, Math.ceil(words * (1 - progress) / wordsPerMinute));
  const percent = Math.round(progress * 100);
  const meter = progress >= .995 ? "Chapter finished" : `${percent}% · ${minutesLeft} min left`;
  const step = (value: number, delta: number, range: { min: number; max: number }, digits = 0) =>
    Number(Math.min(range.max, Math.max(range.min, value + delta)).toFixed(digits));

  return <>
    <div className="fiction-read-progress" aria-hidden="true"><span style={{ "--read-progress": progress } as React.CSSProperties} /></div>
    <header className="fiction-read-top" aria-label="Reader toolbar">
      <Link className="fiction-read-back" href={bookUrl}><span>← {bookTitle}</span><small>Chapter {position}: {chapterTitle}</small></Link>
      <span className="fiction-read-meter" data-testid="reader-meter">{meter}</span>
      <button type="button" className="fiction-read-tool wide-only" aria-haspopup="dialog" {...invoke("reader-contents")} onClick={() => open(toc.current)}>Contents</button>
      <button type="button" className="fiction-read-tool" aria-haspopup="dialog" {...invoke("reader-settings")} onClick={() => open(settings.current)}><span className="fiction-aa" aria-hidden="true">Aa</span><span className="wide-label">Reading settings</span></button>
    </header>
    <nav className="fiction-read-bottom" aria-label="Chapter controls">
      {previous ? <Link className="fiction-read-tool" href={previous}><b aria-hidden="true">‹</b>Previous</Link> : <span className="fiction-read-tool" aria-disabled="true"><b aria-hidden="true">‹</b>Previous</span>}
      <button type="button" className="fiction-read-tool" aria-haspopup="dialog" {...invoke("reader-contents")} onClick={() => open(toc.current)}><b aria-hidden="true">☰</b>Contents</button>
      <span className="fiction-read-tool" aria-hidden="true" title={meter}><b>{percent}%</b>{minutesLeft} min</span>
      {next ? <Link className="fiction-read-tool" href={next}><b aria-hidden="true">›</b>Next</Link> : <span className="fiction-read-tool" aria-disabled="true"><b aria-hidden="true">›</b>Next</span>}
    </nav>

    <dialog ref={settings} id="reader-settings" className="fiction-sheet" aria-labelledby="reader-settings-title" onClick={closeOnBackdrop}>
      <div className="fiction-sheet-head"><h2 id="reader-settings-title">Reading settings</h2>
        <button type="button" className="fiction-read-tool" onClick={() => settings.current?.close()}>Done</button></div>
      <div className="fiction-sheet-body">
        <fieldset><legend>Theme</legend><div className="fiction-swatches">
          {readerThemes.map((theme) => <div key={theme} className="fiction-swatch-item"><label className="fiction-swatch" title={themeDetails[theme].description}>
            <input type="radio" name="reader-theme" value={theme} checked={preferences.theme === theme} onChange={() => update({ theme })} aria-label={themeDetails[theme].label} aria-describedby={`theme-${theme}-note`} />
            <span style={{ background: themeDetails[theme].background, color: themeDetails[theme].color }} aria-hidden="true">{theme === "auto" ? "◐" : "Aa"}</span>
            {themeDetails[theme].label}</label><span id={`theme-${theme}-note`} className="fiction-sr-only">{themeDetails[theme].description}</span></div>)}
        </div></fieldset>
        <fieldset><legend>Text size</legend><div className="fiction-stepper">
          <button type="button" className="fiction-read-tool" disabled={preferences.size <= readerSizes.min} onClick={() => update({ size: step(preferences.size, -1, readerSizes) })}><span aria-hidden="true" style={{ fontSize: ".8rem" }}>A−</span><span className="fiction-sr-only">Smaller text</span></button>
          <label className="fiction-stack"><span className="fiction-sr-only">Text size</span>
            <input type="range" min={readerSizes.min} max={readerSizes.max} value={preferences.size} aria-valuetext={`${preferences.size} pixels`} onChange={(event) => update({ size: Number(event.target.value) })} />
            <output>{preferences.size}px</output></label>
          <button type="button" className="fiction-read-tool" disabled={preferences.size >= readerSizes.max} onClick={() => update({ size: step(preferences.size, 1, readerSizes) })}><span aria-hidden="true" style={{ fontSize: "1.15rem" }}>A+</span><span className="fiction-sr-only">Larger text</span></button>
        </div></fieldset>
        <fieldset><legend>Line spacing</legend><div className="fiction-stepper">
          <button type="button" className="fiction-read-tool" disabled={preferences.spacing <= readerSpacing.min} onClick={() => update({ spacing: step(preferences.spacing, -.1, readerSpacing, 2) })}><span aria-hidden="true">−</span><span className="fiction-sr-only">Tighter line spacing</span></button>
          <label className="fiction-stack"><span className="fiction-sr-only">Line spacing</span>
            <input type="range" min={readerSpacing.min} max={readerSpacing.max} step=".05" value={preferences.spacing} onChange={(event) => update({ spacing: Number(event.target.value) })} />
            <output>{preferences.spacing.toFixed(2)}</output></label>
          <button type="button" className="fiction-read-tool" disabled={preferences.spacing >= readerSpacing.max} onClick={() => update({ spacing: step(preferences.spacing, .1, readerSpacing, 2) })}><span aria-hidden="true">+</span><span className="fiction-sr-only">Looser line spacing</span></button>
        </div></fieldset>
        <fieldset><legend>Typeface</legend><div className="fiction-segments">
          {readerFonts.map((font) => <label key={font}><input type="radio" name="reader-font" value={font} checked={preferences.font === font} onChange={() => update({ font })} />
            <span style={{ fontFamily: fontDetails[font].stack }}>{fontDetails[font].label}</span></label>)}
        </div></fieldset>
        <fieldset><legend>Margins</legend><div className="fiction-segments">
          {readerWidths.map((width) => <label key={width}><input type="radio" name="reader-width" value={width} checked={preferences.width === width} onChange={() => update({ width })} /><span>{widthDetails[width]}</span></label>)}
        </div></fieldset>
        <fieldset><legend>Layout</legend><div className="fiction-toggles">
          <label><span>Justify text<small>Even right edge, with hyphenation</small></span><input type="checkbox" checked={preferences.justify} onChange={(event) => update({ justify: event.target.checked })} /></label>
          <label><span>Indent paragraphs<small>Print-style paragraphs without gaps</small></span><input type="checkbox" checked={preferences.indent} onChange={(event) => update({ indent: event.target.checked })} /></label>
          <label><span>Bolder text</span><input type="checkbox" checked={preferences.bold} onChange={(event) => update({ bold: event.target.checked })} /></label>
          <label><span>Tap and swipe controls<small>Tap the left or right edge to page up or down; swipe sideways to change chapter</small></span><input type="checkbox" checked={preferences.gestures} onChange={(event) => update({ gestures: event.target.checked })} /></label>
        </div></fieldset>
        <button type="button" className="fiction-button outline" onClick={() => update(readerDefaults)}>Reset reading settings</button>
        <p className="fiction-muted">Settings are saved on this device. Tap the middle of the page to show or hide the toolbars. Keyboard: Left and Right arrow keys change chapter; Escape closes this panel.</p>
      </div>
    </dialog>

    <dialog ref={toc} id="reader-contents" className="fiction-sheet" aria-labelledby="reader-contents-title" onClick={closeOnBackdrop}>
      <div className="fiction-sheet-head"><h2 id="reader-contents-title">Contents</h2>
        <button type="button" className="fiction-read-tool" onClick={() => toc.current?.close()}>Done</button></div>
      <div className="fiction-sheet-body">
        <p className="fiction-muted">{bookTitle} · {contents.length} released {contents.length === 1 ? "chapter" : "chapters"}</p>
        <ContentsList contents={contents} position={position} />
        <Link className="fiction-button outline" href={bookUrl}>Book details and all chapters</Link>
      </div>
    </dialog>
  </>;
}

function ContentsList({ contents, position }: { contents: ContentsEntry[]; position: number }) {
  return <ol className="fiction-contents">{contents.map((entry, index) => <li key={entry.position}>
    {entry.part && entry.part !== contents[index - 1]?.part && <h3>{entry.part}</h3>}
    <a href={entry.url} aria-current={entry.position === position ? "page" : undefined}><small>{entry.position}</small><span>{entry.title}</span></a>
  </li>)}</ol>;
}

// Browsers with invoker commands can open the sheets before the page finishes hydrating.
function invoke(target: string) {
  return { commandfor: target, command: "show-modal" } as Record<string, string>;
}

function scrollBehaviour(): ScrollBehavior {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
}

// A first-party preference cookie lets the server render the same settings on the next chapter (no flash).
function remember(settings: ReaderPreferences) {
  document.cookie = `${readerCookie}=${encodeURIComponent(serializeReaderPreferences(settings))}; Path=/books; Max-Age=31536000; SameSite=Lax`;
}

function apply(node: HTMLElement, settings: ReaderPreferences) {
  node.dataset.theme = settings.theme;
  node.dataset.font = settings.font;
  node.dataset.width = settings.width;
  node.dataset.justify = settings.justify ? "on" : "off";
  node.dataset.indent = settings.indent ? "on" : "off";
  node.dataset.bold = settings.bold ? "on" : "off";
  node.style.setProperty("--reader-size", `${settings.size}px`);
  node.style.setProperty("--reader-spacing", String(settings.spacing));
  // Match the browser toolbar to the page. The server always renders a light and a dark variant.
  document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]').forEach((meta) => {
    meta.content = settings.theme === "auto" ? (meta.media.includes("dark") ? "#182321" : "#f8f5ee") : themeChrome[settings.theme];
  });
}
