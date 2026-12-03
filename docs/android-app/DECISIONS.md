# Decisions made (read this with the pack)

These four decisions replace the first version of the pack. Where any other file seems to disagree, this file wins; tell the owner so the file can be fixed.

| # | Decision | Where it is specified |
|---|---|---|
| 1 | **Locked chapters:** the app has no money and no price. A locked chapter shows a lock. Where the server supplies `access.webAccess`, the dialog also offers a button that opens the book's page on the EIE website so the reader can get access there. The link is controlled by the server (`MOBILE_LOCKED_LINK`, per region) and ships **off**; turn it on only after enrolling in Google's program for that region. | `09_...`, `07_...` (`access.webAccess`), `10_...` |
| 2 | **Offline:** downloaded chapters stay on the phone, encrypted with a device-held key, and open with no internet until the reader deletes them, including after signing out. Only exceptions: the server reports a book or chapter withdrawn (deleted on the next online check), and the keep-or-delete question when a different account signs in. | `09_...` section 5, `05_...`, `08_...`, `11_...` |
| 3 | **Accounts in the app:** create an account, verify email, forgot and reset password, sign in, all through new mobile endpoints that mirror the website's rules exactly (12-character password with upper, lower and number, username rules, terms accepted, the website's rate limits plus device and address limits, optional Google Play Integrity check). The verify and reset email links open the app through Android App Links. Deleting the account stays on the website. | `03_...` section 11, `07_...` section 2.2, `08_...` section 1, `10_...` section 3a |
| 4 | **18+ confirmation:** stored on the reader's account (`User.adultConfirmedAt`, set through `PUT /me/adult-confirmation`), so it applies on every device and on the website. Guests confirm on the device and send `X-Adult-Confirmed: 1`; on sign-in the app offers to save it to the account. | `03_...` section 14, `08_...` section 7, `07_...`, `10_...` |

## Facts the website team must know
- Today the website creates accounts as active with the email marked verified at once, and tells the visitor when an email or username is already taken. The mobile register endpoint mirrors that (HTTP 201 with a session) and returns HTTP 202 `verification_required` if verification is switched on later.
- The website's existing 18+ confirmation is a 30-day cookie. It must also write `adultConfirmedAt` for signed-in readers, and the website must treat `adultConfirmedAt` as confirmed.
- Google's external-link programs were found for the US, UK and EEA only, and carry reporting and fee terms; no Australian program was found (see `09_...` for sources and the date). Re-check before release.

## Risks the owner accepted
- A reader who is refunded or loses access to a paid chapter can still read what they already downloaded (decision 2).
- The website link for locked chapters may not be allowed in Australia on Google Play; the app is built to work completely with it off.
