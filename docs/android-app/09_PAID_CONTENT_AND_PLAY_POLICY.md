# 09. Locked chapters, the website link, offline downloads and Google Play

## 1. The rules (decided)
1. **No money in the app.** It never sells, prices, unlocks or takes payment, and it never shows credits, wallets, coupons, refunds or payouts. All of that stays on the website.
2. **Locked chapters show a lock.** Where the server allows it, the lock dialog also has a button that opens the book's page on the EIE website so the reader can get access there. The button text, the address and whether it appears at all come from the server (`access.webAccess`). The app never builds the link, never shows a price, and never says how much anything costs.
3. **Everything the reader may read works in the app.** Chapters bought or unlocked on the website, owned books and invited books simply appear as readable on the app's next refresh.
4. **Downloads stay until the reader deletes them.** Downloaded chapters live on the phone, encrypted, and open with no internet at all, including after the reader signs out. The reader deletes them in *Downloads* or by clearing the app's data.

## 2. What the server tells the app
Per chapter: `locked: true|false`. Per book: `access.entitled`, `access.hasLockedChapters`, `access.firstLockedPosition`, and `access.webAccess`:
```json
"webAccess": { "url": "https://<site>/books/the-first-crossing", "label": "Get access on the EIE website" }
```
`webAccess` is `null` unless **all** of these are true: the server flag `MOBILE_LOCKED_LINK` is on; the reader's region is in the allowed list (`MOBILE_LOCKED_LINK_REGIONS`, decided from the app's `X-Region` hint, which is only a hint); and the book actually has locked chapters for this reader. No price, currency, credit count, product id or checkout address is ever sent.

## 3. How the app behaves
| Situation | Behaviour |
|---|---|
| Chapter list row is locked | Greyed row with a lock icon and *Locked*. Not opened by tapping the row itself |
| Tap a locked row | Dialog: **This chapter is locked. It is not available in the app.** If `access.webAccess` is present the dialog says **This chapter is locked. Get access on the EIE website.** with a button using the server's label, which opens the URL in a Custom Tab. Always an *OK* / *Close* button |
| End of chapter and the next chapter is locked | The end panel shows the same dialog text instead of *Next chapter* |
| *Continue* points at a locked chapter | Opens the last readable chapter, then shows the locked panel at its end |
| Download a book with locked chapters | Locked chapters are skipped; message: *Locked chapters were not downloaded.* |
| Chapter later becomes readable (the reader got access on the website) | After the next refresh the lock disappears; the app does not need to be told |
| Deep link to a locked chapter | Opens the book page and shows the locked dialog |

Words the app must **never** show: a price, `$`, buy, purchase, pay, checkout, credits, coin, subscribe, premium, discount, coupon. The only commerce wording that may appear is the label the server supplies for `webAccess`, and the server must keep that label free of prices (for example "Get access on the EIE website").

Make the link a pluggable component (`ExternalLinkLauncher` interface). The default implementation opens a Custom Tab. If Google's program requires its own API or disclosure screen (see section 4), that implementation is swapped in without touching the rest of the app.

## 4. Google Play and payments: what was found, and what to do
Google Play's Payments policy governs digital content that is sold to users, and the use of links that take users to outside payment. Google has been changing it in 2026, region by region. **Check the live pages before every release; this section is a dated summary, not advice.**

What a search of Google's help pages and recent coverage showed (checked in this build of the pack, December 2026):
- Google opened Play to alternative and external billing for users in the **United States, United Kingdom and European Economic Area** from 30 June 2026, through programs such as the **external content links program (US)**, **external offers (EEA)** and the **billing choice program**. See [Enrolling in the external content links program for users in the US](https://support.google.com/googleplay/android-developer/answer/16470497?hl=en), [Enroll your app in the external offers program](https://support.google.com/googleplay/android-developer/answer/14372887?hl=en) and [Enrolling in the external payments program](https://support.google.com/googleplay/android-developer/answer/16787536?hl=en).
- The programs have **reporting and service-fee terms** on purchases that follow an external link. Reports said US external-link transactions must be reported and fees paid from 1 October 2026, and that fees differ by program and by amount. Sources disagreed on some figures, so read Google's pages for the real numbers.
- **No Australian external-links program was found.** Google's help pages mention users in Australia having a choice of billing systems, which is about user choice, not an Australian developer program. So for readers in Australia the safe assumption is: **do not show the website link**.
- The main Payments policy page is [support.google.com/googleplay/android-developer/answer/10281818](https://support.google.com/googleplay/android-developer/answer/10281818). Google's page on [alternative billing systems](https://support.google.com/googleplay/answer/11174377) explains the user-choice side.

### What this means for the app
1. **Ship with `lockedChapterLink` off.** The app then shows the plain locked message everywhere. This is the lowest-risk first release.
2. **Turn it on only per region,** and only after: (a) the website's owner has decided the fees and reporting are acceptable; (b) the app is enrolled in the right program in Play Console; (c) the app uses whatever Google's program requires (its API calls for external links, the information screen it requires, reporting of the resulting sales); (d) a dated note records the policy pages read and the decision.
3. **Do not add Play Billing** to this app. You decided the app handles no money. If Google later requires it for a region, treat it as a separate project.
4. The app must work completely with the link off. Locked chapters are a normal state of the library, not an error.
5. Re-read Google's policy whenever you update the app's target API level, and at least every six months.

## 5. Offline downloads (decided: keep until the reader deletes them)
**What may be downloaded:** every chapter the reader may read **at the moment of the download**. The server enforces this on `GET /books/{slug}/chapters/bulk` and on single chapter fetches: locked, hidden, unreleased and withdrawn chapters are never returned. E-book files (PDF, EPUB) are not downloadable in the app.

**What happens to downloads:**
- They are stored in the app's private database, encrypted at rest with a key held in the Android Keystore. The key belongs to the **device**, so downloads open offline and after sign-out.
- They stay until the reader deletes them (*More > Downloads*: delete per book or all) or clears the app's storage.
- They are **not** removed on sign-out, after any number of days offline, or when the app updates.
- **One safety exception:** when the app is online and the server says a book or chapter has been withdrawn (hidden by moderation, suspended, or removed), the app deletes that cached copy and tells the reader (*This chapter is no longer available.*). Without this exception a withdrawn story could never be taken down from phones. If the owner wants no exception at all, remove it knowing that withdrawn content would stay on phones that downloaded it.
- If a **different account** signs in on the same phone, ask once: *Keep the books downloaded by the previous account on this phone?* with *Keep* and *Delete* (default *Delete*). This stops one reader's downloads from being opened by another account.

**Accepted trade-off (owner's decision):** a reader who is later refunded, or who loses access to a paid chapter, can still read what they had already downloaded. Authors should be told this, and the website's terms for readers should say that downloaded copies are for the reader's personal use and must not be shared. The encryption and the lack of a copy or export function stop casual sharing, but this is not DRM.

**Offline behaviour of the rest of the app:** with no internet the reader opens downloaded chapters, the library shows the last synced shelves, follow/save/progress changes are queued and sent later (`11_...`), and chapters that are not downloaded show *Not downloaded. Connect to read this chapter.*

## 6. Authors and revenue
Only genuine on-screen reading (8 seconds) records a read; prefetch and downloads send `X-Prefetch: 1` and are not counted. Authors' earnings are calculated on the website and are never shown in the app.
