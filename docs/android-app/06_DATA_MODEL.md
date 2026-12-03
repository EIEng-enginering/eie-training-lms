# 06. Data model and rules

This is the website's real data model for the library (PostgreSQL, Prisma), reduced to what the reader app needs, and the rules the server applies. The app never reads these tables. It receives the shapes in `07_API_CONTRACT.md`. This file explains what each field means so the app can behave correctly.

## 1. Entities

### Book (`FictionBook`)
| Field | Type | Meaning and rules |
|---|---|---|
| `id` | string (cuid) | Internal id; the app uses `slug` in URLs and keeps `id` only for cache keys |
| `slug` | string, unique | Stable address: `/books/<slug>`; never changes even if the title changes |
| `title` | string | Display title (up to 120 characters) |
| `byline` | string or null | A pen name shown on the book; if null show the author's pen name |
| `author.penName` | string | The publishing pen name |
| `blurb` | string | Up to 3000 characters, plain text with line breaks |
| `genre` | string | **Main genre**, from the fixed list in `data/lists.json` |
| `genres` | string[] | Up to 2 **extra genres** from the same list |
| `tags` | string[] | 3 to 10 tags (standard spelling); tags the website has not yet approved still appear on the book |
| `warnings` | string[] | Content warnings from the fixed list: Graphic Violence, Profanity, Sexual Content, Sensitive Content, Traumatising Content, Religious Content, Substance Use, Self-harm, Death of a Main Character |
| `mature` | bool | 18+ title: hidden from readers who have not confirmed they are adults |
| `serial` / `ebook` | bool | Format: web novel (chapters released over time), e-book (a finished edition). A title can be both |
| `status` | `ONGOING`, `COMPLETE`, `HIATUS` | Shown as Ongoing, Complete, On hiatus |
| `seriesName`, `seriesOrder` | string, int or null | Series membership; `seriesOrder` is the book number (may start above 1 when earlier books are not on the site) |
| `coverKey` | string or null | Cover image reference; the app uses the cover URL from the API, never this key |
| `featured` | bool | Shown in Home highlights |
| `approval` | `DRAFT, PENDING, APPROVED, REJECTED, SUSPENDED` | **Only APPROVED books are ever visible to readers** |
| `visibility` | `PUBLIC`, `INVITE_ONLY` | Invitation-only books are visible only to administrators and to invited, signed-in readers whose verified email matches an invitation |
| `createdAt`, `updatedAt` | timestamps | `updatedAt` is used for cache validation |

Derived (computed by the API, not stored): `chapterCount`, `words` (sum of released chapters), `ratingAvg`, `ratingCount`, `lastChapterAt`, `readsWeek`.

A book is visible to a reader only when **all** are true: the book is APPROVED, the author's profile is APPROVED, the author's account is ACTIVE, the visibility rule above passes, and (for 18+) the reader confirmed adulthood. If not, the API answers *not found*.

### Chapter (`FictionChapter`)
| Field | Meaning and rules |
|---|---|
| `position` | Chapter number within the book, unique per book, starts at 1; **chapters can have gaps** (a source may jump from 27 to 29) so never assume `position == index + 1` |
| `title` | Up to 160 characters; often begins with a label such as `Chapter 7 –` |
| `part` | Optional part or section heading shown above the chapter |
| `body` | The text (markup in `04_READER_SPEC.md`) |
| `wordCount` | Integer |
| `releaseAt` | When the chapter becomes public. **Chapters with a future `releaseAt` are never sent**, and neither are `hidden` chapters |
| `hidden` | Moderation switch; hidden chapters are not sent |
| `updatedAt` | For cache validation (the author may correct a chapter) |

### Library entry (`FictionShelf`, one per reader and book)
| Field | Meaning |
|---|---|
| `following` + `followedAt` | The reader follows the book and wants alerts for chapters released after `followedAt` |
| `saved` | The reader saved the book to read later |
| `lastPosition` | Chapter number last read |
| `lastOffset` | Integer **0 to 1000**: place within the chapter (permille of scroll height) |
| `seenAt` | When progress was last saved; used for "most recently read" ordering and for conflict resolution |
| `alertsReadAt` | When the reader last cleared their alerts |

Rules: a row exists as soon as the reader follows, saves, or reads. Progress writes are accepted only for chapters the reader may read now.

### Review (`FictionReview`, one per reader and book)
Five integer scores 1 to 5: `overall`, `story`, `style`, `grammar`, `characters`; optional text up to 3000 characters; `hidden` (moderation); `createdAt`. Writing again replaces the review.

### Comment (`FictionComment`, many per chapter)
Text up to 2000 characters, `hidden`, `createdAt`. Readers whose account is **community-suspended** (`fictionCommunitySuspended`) cannot post reviews or comments.

### Report (`FictionReport`)
`reason` up to 1200 characters, optional pointers to a comment, chapter or review; resolved later by a moderator.

### Reads (`FictionRead`)
One row per reader (or anonymous salted daily hash), chapter and day. Used only for popularity numbers. Bots and prefetches are not counted. The app's `POST .../read` call feeds this table.

### Genre and tag lists (`FictionTerm`)
The fixed genre list (37) and the tag list (about 200, in groups) used by the author form and by browse filters; plus aliases that map spellings to the standard name. The app downloads them from `GET /taxonomy` (shape in the API contract; a copy is in `data/lists.json`).

### Series
Not a table: books are grouped by author and `seriesName`. The series address is `/books/series/<authorId>/<seriesSlug>` where `seriesSlug` is the lower-case name with non-alphanumerics turned into hyphens.

### User (reader account)
`id`, `email`, `username` (optional), `firstName`, `lastName`, `role` (STUDENT for readers; ADMIN and SUPER_ADMIN for staff), `accountStatus` (`ACTIVE`, `PENDING_VERIFICATION`, others), `emailVerifiedAt`, `authVersion` (bumped on password change or suspension; invalidates sessions), `fictionCommunitySuspended`, and the **new** `adultConfirmedAt` (date the reader confirmed they are 18 or older; see `10_...`).

## 2. Things that exist on the website that the app must ignore
Products, orders, prices, `FictionWallet`, `FictionCreditEntry`, `FictionUnlock`, `FictionBookAccess`, `FictionEarning`, `FictionPayout`, `FictionRefundRequest`, `FictionCommerce` (settings). These are the money tables. The mobile API reduces them to two booleans per chapter and book (see below) and sends no amounts.

## 3. How access to paid content is reduced for the app
The server computes, per reader:
- `chapter.locked` (true when the chapter needs payment and the reader has not unlocked it and does not own the book).
- `book.access.entitled` (the reader owns the book).
- `book.access.hasLockedChapters`, `book.access.firstLockedPosition`.
Never any price, currency, credit count or purchase flow (see `09_PAID_CONTENT_AND_PLAY_POLICY.md`). The only commerce-related item the server may send is `access.webAccess`: `{ "url": "https://<site>/books/<slug>", "label": "Get access on the EIE website" }` or null. It is non-null only when the server has the website link switched on for that reader's region; the app displays it and never builds a link itself.

## 4. Client model (domain)
```kotlin
data class BookSummary(
  val slug: String, val title: String, val byline: String, val coverUrl: String?,
  val genre: String, val genres: List<String>, val tags: List<String>,
  val status: BookStatus, val isWebNovel: Boolean, val isEbook: Boolean,
  val seriesName: String?, val seriesOrder: Int?, val authorId: String,
  val words: Int, val chapterCount: Int, val ratingAvg: Double?, val ratingCount: Int,
  val lastChapterAt: Instant?, val mature: Boolean, val blurbSnippet: String)

data class BookDetail(/* BookSummary + */ val blurb: String, val warnings: List<String>,
  val access: BookAccess, val myShelf: ShelfState?, val myProgress: Progress?, val seriesBooks: List<SeriesEntry>)

data class ChapterMeta(val position: Int, val title: String, val part: String?, val wordCount: Int,
  val releaseAt: Instant, val locked: Boolean)

data class Chapter(val position: Int, val title: String, val part: String?, val body: String,
  val wordCount: Int, val updatedAt: Instant, val prev: ChapterRef?, val next: ChapterRef?)

data class Progress(val position: Int, val offset: Int /*0..1000*/, val updatedAt: Instant)
data class ShelfState(val following: Boolean, val saved: Boolean)
```

## 5. Validation limits the app should enforce before sending (the server enforces them too)
| Field | Limit |
|---|---|
| Comment | 1 to 2000 characters |
| Review text | 0 to 3000 characters; each of the five scores 1 to 5 |
| Report reason | 1 to 1200 characters |
| Search text | up to 100 characters |
| Offset | integer 0 to 1000 |
| Page size | 1 to 50 (default 20) |
| Filters | up to 12 genres, 12 required tags, 20 excluded tags per request |

## 6. Scale numbers (for sizing and testing)
About 570 books today (a few of them 18+ and a handful hidden), from 1 to several hundred chapters each, chapters from about 500 to 10,000 words, and some books over 100,000 words. Tests must include a 500-chapter book and a 10,000-word chapter.
