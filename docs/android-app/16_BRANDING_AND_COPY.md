# 16. Branding and copy

## 1. Look
Calm, book-like, professional: the same feeling as the Books & Web Novels section of the EIE website. Covers are the hero. Plenty of white space. No loud colours, no gradients behind text, no gamified badges.

## 2. Colours (from the website's Books stylesheet)
| Token | Hex | Use |
|---|---|---|
| Paper | `#F8F5EE` | Light background |
| Surface | `#FFFCF7` | Cards and sheets (light) |
| Ink | `#192722` | Text (light) |
| Muted | `#576760` | Secondary text |
| Line | `#DEDED2` | Dividers |
| EIE green | `#154E3D` | Primary colour, buttons, active states |
| Gold | `#E3BC70` | Highlights, the Book N badge accent |
| Dark paper | `#182321` | Background (dark) |
| Dark surface | `#21312D` | Cards (dark) |
| Dark ink | `#F1EFE4` | Text (dark) |
| Dark accent | `#ABD9C5` | Primary on dark |

Create a Material 3 colour scheme from these (primary = EIE green on light, `#ABD9C5` on dark; do not use Material You dynamic colour inside the reader, only optionally elsewhere). Check contrast: body text at least 4.5:1.

Reader theme colours are separate and exact: `data/reader_themes.json`.

## 3. Type
- App text: the system sans (Roboto) for UI.
- Book titles and chapter titles: the display serif (Literata, bundled).
- Reader fonts: `04_READER_SPEC.md` section 3.

## 4. Icon and name
- Name **EIE Books** (launcher label: *EIE Books*).
- Launcher icon: an adaptive icon, the EIE mark in EIE green on a paper-coloured background, with a monochrome version for themed icons (Android 13). Ask the owner for the company logo file; do not invent a logo.
- Notification small icon: a single-colour book glyph (white, transparent background).

## 5. Book covers
Cover images come from the server. When a book has none, draw a typographic cover like the website: a solid or softly textured paper colour chosen from the title, the title in the display serif, the pen name beneath. The *Book N* badge sits at the top left of the cover in gold on green.

## 6. Wording (use exactly)
| Where | Text |
|---|---|
| Locked chapter (no link) | This chapter is locked. It is not available in the app. |
| Locked chapter (with link, only when the server supplies it) | This chapter is locked. Get access on the EIE website. [button: the server's label, for example "Get access on the EIE website"] |
| Title not available (404) | This title is not available. |
| Chapter not available | This chapter is no longer available. |
| Offline banner | Offline. Your place is saved. |
| Sign-in prompt in Library | Sign in to keep your library and place on every device. |
| Unverified email | Please verify your email first. Check your inbox. |
| Wrong details | Check your email or username and password. |
| Email already registered | An account with this email already exists. Sign in or reset your password. |
| Username taken | That username is taken. Choose another. |
| Verification sent | Check your email. We sent you a link to verify your address. |
| Email verified | Email verified. You can sign in. |
| Link expired | This link has expired. Request a new one. |
| Reset requested | If that email has an account, we have sent a link. |
| Password changed | Your password has been changed. Sign in with your new password. |
| Password rules | At least 12 characters, with an uppercase letter, a lowercase letter and a number. |
| Downloads note | Downloads stay on this phone until you delete them, even if you sign out. |
| Different account | Keep the books downloaded by the previous account on this phone? |
| Inactive account | This account is not active. |
| Rate limited | Too many attempts. Try again in a few minutes. |
| Update required | A newer version of EIE Books is needed. |
| Maintenance | EIE Books is being updated. Please try again soon. |
| Age gate | Some titles are for adults. Confirm you are 18 or older to show them. |
| Age gate button | I am 18 or older |
| Empty Updates | Follow a story to hear about new chapters here. |
| Up to date | You are up to date. We will tell you when the next chapter is out. |
| Notification | New chapter: Chapter 13 – The Road North |
| Report thanks | Thank you. A moderator will review it. |
| Community suspended | Commenting is turned off for your account. |
| Permission rationale | Get a notification when a new chapter is out? |
| Cross-device prompt | Continue where you left off on another device? (Chapter 15) |

Style: Australian English, short sentences, no exclamation marks, no emoji in UI text, no price and no payment word anywhere (the only commerce wording allowed is the label the server supplies for the locked-chapter website link, see `09_...`).

## 7. Legal text the app must show
- Privacy policy and Terms (links in More and on the Play listing).
- Open-source licences (generated list) and the three font licences (OFL).
- A line in About: *Stories belong to their authors. © Enhance Integration Engineering Pty Ltd and the respective authors.*
