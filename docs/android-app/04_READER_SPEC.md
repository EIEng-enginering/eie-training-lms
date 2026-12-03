# 04. The reader, in detail

The reader is the reason the app exists. It must be fast, comfortable for hours, and it must never lose the reader's place.

## 1. Chapter text format (what the API sends)
`body` is plain text with a tiny markup, exactly what the website's reader understands. Implement a small parser, not a general Markdown library.

| Markup | Meaning |
|---|---|
| Blank line (one or more empty lines) | Paragraph break |
| Single line break inside a paragraph | Hard line break within the paragraph |
| `*text*` | Italic |
| `**text**` | Bold |
| `***text***` | Bold italic |
| A paragraph that is only `* * *` (three or more asterisks, spaces allowed) or `---` (three or more hyphens) | Scene break: draw a centred ornament (three dots or a thin rule), not the text |

Rules:
- The markers never nest across paragraphs. A marker with no closing match is shown literally.
- Treat everything else as plain text. Never render HTML, links, images or scripts, even if the text contains them.
- Normalise `\r\n` to `\n`. Trim each paragraph. Skip empty paragraphs.
- The chapter heading is **not** inside `body`. It comes from `title` and optional `part`. Draw it as a heading: the part (small caps, if any), then the chapter title (display serif), then a thin rule.
- Titles may begin with a label such as "Chapter 12 –"; show them as given.

Parse once per chapter into a list of blocks (`Paragraph(spans)`, `SceneBreak`) and cache the parsed form in memory while the chapter is open. The sample in `data/chapter_sample.txt` exercises every case; write unit tests from it.

## 2. Reading modes
### Scroll mode (default, like a web novel)
- One chapter is a `LazyColumn` of paragraph blocks. Smooth, continuous scrolling.
- When the reader is near the end (last 15 percent), prefetch the next chapter. When they scroll past the end, the **end-of-chapter panel** appears, and *Next chapter* swaps the content and scrolls to the top with no flash.
- Optional *continuous mode* (SHOULD): append the next chapter below with a divider so the reader never has to tap, updating the saved chapter as each one passes the top of the screen. Off by default.

### Paged mode (SHOULD)
- Paginate the chapter into screen-sized pages using the current width, font, size and spacing. Recompute when any of them change or the screen rotates, and keep the reader at the same text position (store the character offset of the first visible character, not the page number).
- Page turns: tap right or left zone, swipe horizontally, volume keys (option). Animation is a quick slide, disabled when the system animation scale is 0.
- The progress bar shows chapter progress by character offset.

## 3. Typography and layout controls
Defaults and limits (these are the website's real values, kept identical so a reader's preferences feel the same):

| Setting | Values | Default |
|---|---|---|
| Theme | `auto, light, sepia, sage, slate, dark, night, black, contrast` | `auto` |
| Font | `serif, classic, sans, legible` | `serif` |
| Size | 14 to 32 (integer, in sp) | 20 |
| Line spacing | 1.3 to 2.4 (multiplier, step 0.05) | 1.75 |
| Width | `narrow, standard, wide` | `standard` |
| Justify | on/off | off |
| First-line indent | on/off | off |
| Bold text | on/off | off |
| Tap zones (gestures) | on/off | off on the website; **on in the app** |

The exact theme colours are in `data/reader_themes.json` (background and text hex values for all nine). `auto` follows the device: *Paper* in light mode, *Forest dark* in dark mode.

### Font mapping
The website uses font stacks that fall back to system fonts. On Android bundle four open-licence font families so the look is consistent, and keep them small (use variable fonts or only regular, italic, bold, bold italic):
| Setting | Website stack begins with | Use in the app (open licence) |
|---|---|---|
| `serif` Book serif | Iowan Old Style / Palatino | **Literata** (OFL) |
| `classic` Classic | Charter / Cambria | **Source Serif 4** (OFL) |
| `sans` Sans serif | system-ui | The device's system sans (Roboto) |
| `legible` Easy read | Atkinson Hyperlegible | **Atkinson Hyperlegible** (OFL) |
Check each font's licence file is included in the app's *Licences* screen.

### Layout rules
- Paragraph spacing: 0.6 em between paragraphs when indent is off; no extra gap and a 1.5 em first-line indent when indent is on.
- Horizontal padding by width: narrow 32 dp, standard 20 dp, wide 12 dp on phones; on tablets cap the text column at 36, 46 and 60 em respectively and centre it.
- Justify uses `TextAlign.Justify` with automatic hyphenation on API 33+ and is left-aligned otherwise if it causes rivers (leave this as a documented limitation).
- Bold text adds one weight step (regular to semi-bold or bold).
- The chapter title uses the display serif at 1.35 times the body size.
- Always respect the user's system font scale **on top of** the in-app size (cap the product at 1.8 times to protect the layout).

## 4. Controls and gestures
- Tap middle third: show or hide the top and bottom bars (and system bars).
- Tap zones on (default): in scroll mode left third scrolls up one screen and right third scrolls down one screen (80 percent of the height, animated); in paged mode left and right turn the page.
- Long press a paragraph: *Copy text* is **not** offered (it protects authors); *Report this chapter* is offered instead.
- Pinch to zoom is not offered; use the size slider. Two-finger gestures do nothing.
- Volume keys scroll or turn pages when the *Volume keys* option is on (COULD).
- Back: hides the bars if shown, otherwise leaves the reader and saves the position.
- Immersive mode: hide the status and navigation bars while reading; show them with the bars. Draw into display cutouts correctly.
- Keep the screen awake while the reader is open (option, on by default); turn it off after 15 minutes without interaction.
- Brightness: an app-level slider overrides window brightness only inside the reader and restores the system value on exit.
- Auto-scroll (COULD): speed slider 1 to 10, tap to pause.

## 5. Reading position (progress)
The website stores, per reader and book: `lastPosition` (the chapter number) and `lastOffset` (an integer **0 to 1000**, the reader's place within that chapter as a *permille* of its scroll height). The app uses exactly the same two numbers so the web and the phone agree.

- On every scroll settle (debounce 1.5 s), when the chapter changes, when the app goes to the background, and when the reader closes: write the position to the local database **first** (it is saved even offline), then queue a sync.
- Sync with `PUT /progress/{slug}` (see API). The server keeps the most recent write per book. Never send more often than once per 5 seconds per book (the server allows 45 per minute).
- On opening a book, compare the local position with the server's (`GET /books/{slug}` returns `myProgress` with `updatedAt`). Use the newer one. If the server's is newer than the local by more than one chapter, ask: *Continue where you left off on another device? (Chapter 15)* with *Continue* and *Stay here*.
- Convert offset to scroll position after the chapter has laid out: `scrollY = offset / 1000 * (contentHeight - viewportHeight)`. In paged mode map the permille to a character offset using the chapter's total length, then find the page.
- Mark chapters at or before `lastPosition` as read in lists. Finishing a chapter (offset above 950 or tapping Next) moves `lastPosition` to the next chapter with offset 0 when the next chapter exists and is readable.
- Guests: positions are stored locally only and uploaded after they sign in (merge: keep the newer per book).

## 6. Loading, prefetch and offline
1. Open: show the cached chapter instantly if present, otherwise a skeleton of text lines, then the chapter.
2. When a chapter is displayed for at least 8 seconds, call `POST /books/{slug}/chapters/{n}/read` once (this is how the website counts reads: once per reader, chapter and day). Prefetching and downloading never count as reads. Do not send it for chapters opened by mistake in under 8 seconds.
3. Prefetch the next chapter when the reader passes 70 percent, if on Wi-Fi or if mobile data is allowed.
4. *Download* (book page, library, reader): store the chapter text in the local database. Downloaded chapters stay until the reader deletes them (see `05_ARCHITECTURE_AND_TECH.md` and `09_PAID_CONTENT_AND_PLAY_POLICY.md`) and open with no connection at all.
5. If the network fails while reading, keep showing the chapter; show a small banner *Offline. Your place is saved.*
6. If a chapter changed on the server since it was cached (`updatedAt` differs), refresh it when online and keep the reader at the same permille.

## 7. Listen aloud (SHOULD)
- Use Android's `TextToSpeech` through a Media3 `MediaSessionService` so playback continues with the screen off and has lock-screen and notification controls (play, pause, previous paragraph, next paragraph, stop).
- Speak paragraph by paragraph; highlight the current paragraph (and sentence if the engine supports range callbacks) and keep it on screen.
- Speed 0.75x to 2.0x, voice picker limited to installed voices, sleep timer (15, 30, 45, 60 minutes, end of chapter). Duck for other audio, pause on headphones unplugged, respect audio focus.
- At the end of a chapter continue to the next one automatically and save progress as it goes (paragraph index converted to permille).
- Scene breaks are spoken as a short pause. Formatting marks are never spoken.

## 8. End-of-chapter panel
Order: **Next chapter** (primary button) -> Comments (N) -> Rate this book -> Report chapter -> Back to book. If the next chapter is locked, show the standard locked message instead of the button (see `09_...`). If the book is complete and this is the last chapter: *The end.* with *Rate this book* and *More from this author*. If ongoing and no next chapter: *You are up to date. We will tell you when the next chapter is out.* and *Follow* if they do not follow.

## 9. Edge cases the reader must handle
- Very long chapters (30,000+ words): lazy layout, no full-text `Text` composable. Never put the whole chapter in one composable.
- Empty or near-empty chapters, chapters that are only a scene break, and bodies with stray markers.
- Chapters with long unbroken strings: wrap, never overflow.
- Right-to-left or non-Latin text: render correctly (the library may include titles and text in non-Latin scripts); font fallback must work.
- Rotation and split-screen mid-read: same text position kept.
- Process death: restore the reader at the saved position.
- A chapter released later than now is never returned by the API; if the reader reaches the end and a new chapter appears while reading, refresh the next-chapter link when the end panel shows.
- A chapter becomes hidden or the book is withdrawn while cached: on next online check the API returns 404; delete the cached copy and show *This chapter is no longer available.*

## 10. Reader acceptance tests (summary; full list in `12_...`)
- Change every setting and observe the result immediately; kill the app; the same settings are back.
- Scroll to 62 percent, close, reopen: same line within 1 percent.
- Read 3 chapters offline; reconnect; the website shows the right position.
- 100,000-word book, chapter 400: opens in under 400 ms from cache and scrolls at 60 fps.
- TalkBack reads paragraph by paragraph and announces chapter changes.
