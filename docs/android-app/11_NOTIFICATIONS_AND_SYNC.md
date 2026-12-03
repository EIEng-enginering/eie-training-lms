# 11. Notifications, sync and offline queue

## 1. What is synchronised
| Data | Direction | Conflict rule |
|---|---|---|
| Follow / save state | both | Last write wins by time; each change is a `PUT /library/{slug}` with the full desired value |
| Reading position (`position`, `offset`) | both | **Newest `clientTime` wins**; the server ignores an older write and returns the stored one |
| Reviews, comments, reports | app -> server | Server is the source of truth; drafts kept locally until sent |
| Alerts (Updates list) | server -> app | Server computes; the app caches and marks read with `POST /updates/read` |
| Library list, book data, chapter lists | server -> app | Refreshed with conditional GET; the server wins |
| Reader preferences | local to the device (v1) | A later version can sync them (the website keeps them in a cookie today) |
| Downloads | local only | Never synced |

## 2. Online and offline writes
1. The user does something (follow, scroll, post).
2. The app updates Room at once and the UI reflects it.
3. A `sync_op` row is created; `WorkManager` enqueues `SyncWorker` (unique work, `KEEP`) with `NetworkType.CONNECTED`.
4. The worker sends operations oldest first, coalesced: only the latest progress and the latest follow/save state per book.
5. Success: delete the `sync_op`, store the server's returned values (the server may have a newer progress; if so adopt it and tell the user only if more than one chapter apart, see `04_READER_SPEC.md` section 5).
6. Failure: `Offline` or `5xx` or `429` -> back-off and retry; `401` -> authenticator refreshes; `4xx` other than those -> drop the operation and log the code.
7. The queue survives process death and reboots (WorkManager). Show a small *Syncing* or *Waiting for network* hint in the Library, never a blocking spinner.

Progress write frequency: at most one network call per book every 5 seconds; flush on pause and on reader close.

## 3. Sign-in merge
When a guest signs in:
1. Upload local history and positions with `POST /progress/batch` (newest wins per book).
2. Pull `GET /library?tab=...` for all three tabs and merge: server follow/save states are authoritative; progress is newest wins.
3. Register the device for push.
When a reader signs out: stop sync, delete tokens, drafts and the account's queued writes, unregister the push token, and **keep downloaded chapters and public caches** (downloads belong to the device until the reader deletes them). If a different account signs in on the same phone, ask once whether to keep or delete the previous account's downloads (default delete).

## 4. Push notifications (new chapters)
### Flow
```
chapter releaseAt passes -> website job finds followers -> FCM data message -> app builds the notification -> tap opens the chapter
```
### Message (FCM data message, high priority only for the first send)
```json
{ "type": "new_chapter", "bookSlug": "the-first-crossing", "bookTitle": "The First Crossing",
  "position": "13", "chapterTitle": "Chapter 13 – The Road North", "chapterCount": "1" }
```
Use **data messages** so the app decides what to show (it can skip a notification for a book whose 18+ gate is off, or when the reader has turned alerts off) rather than FCM notification messages.
Batching: if several chapters of one book are released together, send one message with `chapterCount` and the first new position.

### Notification design
- Channel `new_chapters` named *New chapters*, default importance, vibration off, lights off; the user can mute it in Android settings.
- Title: the book title. Text: *New chapter: Chapter 13 – The Road North* (or *3 new chapters*).
- Large icon: the book cover (cached) unless the title is 18+ and the gate is off.
- Tap: opens the reader at that chapter (deep link `https://<site>/books/<slug>/read/<n>`).
- Actions: *Mark as read* (clears the alert), no purchase actions.
- Grouping: one summary notification per day when more than 3 books update.
- Quiet hours: a setting (default 22:00 to 07:00 device time); notifications received then are delivered silently or held until morning by the app.
- Android 13+: ask for `POST_NOTIFICATIONS` when the reader follows their first book, with a short explanation first (*Get a notification when a new chapter is out?*). If refused, the Updates tab still works.

### Token handling
`PUT /devices/current` on sign-in, on `onNewToken`, on app version change and weekly. `DELETE /devices/current` on sign-out. Remove invalid tokens on the server when FCM replies `UNREGISTERED`.

### What the server must not push
Chapters the reader cannot read (locked), books hidden from them, and 18+ books for accounts that have not confirmed they are adults (the server knows from `adultConfirmedAt`; push needs an account, so the device flag is not used).

## 5. Updates tab
`GET /updates` is the source for the list and the badge. The badge number is `unreadCount`. Opening a chapter from the list does not clear the others; *Mark all as read* calls `POST /updates/read`. A new push also refreshes the list.

## 6. Background refresh
A periodic worker (every 6 hours, network connected, battery not low) refreshes `GET /updates`, `GET /library?tab=following` and the user's `Continue reading` book. It never downloads chapters unless auto-download is on. Respect Doze and App Standby; no foreground service for this.

## 7. Auto-download
Setting *Download next N chapters* (0, 3, 5, 10; default 3 for the book being read): when the reader opens chapter k, enqueue downloads for k+1 to k+N through `GET /books/{slug}/chapters/bulk` with `X-Prefetch: 1`, Wi-Fi only by default, skipping locked chapters. A download queue screen under *More > Downloads* shows progress, pause/resume/cancel, and storage used per book. Delete after finishing is optional.

## 8. Failure and edge cases
- The server returns `404` for a book in the library (hidden or withdrawn): remove it from lists, keep the local row marked *unavailable* for 7 days, then delete.
- A chapter's `updatedAt` changes: refresh the cached text; keep the position by permille.
- Clock skew: use the server's `Date` header to estimate offset; stamp `clientTime` with the corrected time.
- The same account on two phones reading the same book: newest wins; the other phone shows the *Continue where you left off on another device?* prompt on next open.
- Account suspended while the app is open: next call returns `account_inactive`; sign out with a message.
