# EIE website — book title and author update package

## Target selection
All 569 catalogue books are included. Use `website_book_names.json` as the canonical target mapping; CSV is an equivalent view. The source workbook was reopened and checked against the original catalogue and the author consolidation plan. The editable title and author columns were blank in the available copy, so all targets are the prior recommendations (including those recommending retention). No individual manual overrides have been inferred or fabricated. The user's request is to package these names for website input, not to publish to Amazon or change ownership.

## Counts
- Title changes: 166
- Author changes: 435
- Both title and author changes: 149
- Unique books with any change: 452
- Unchanged / no-op: 117
- Proposed public bylines: 21
- Books with existing review notes or author priority flags: 210 (201 with changes)
- Current title differs between earlier catalogue and later review snapshot: 37
- Title changes relative to earlier catalogue: 179
- Manual title / author overrides: 0 / 0

## Files
- `website_book_names.json`: canonical manifest including all 569 target titles/bylines, current values, stable catalogue IDs/slugs and review flags.
- `website_book_names.csv`: flat mapping for all books.
- `changes_only.csv`: 452 books requiring a change relative to the later review snapshot. Not an independent approval list.
- `possible_live_changes.csv`: union of changes relative to either snapshot; use the live dry-run to decide actual updates.
- `review_required.csv`: flagged records, with the existing editorial notes, credit evidence where supplied, consolidation reasoning and brief descriptions.
- `author_register.csv`: consolidated 21 proposed public identities and their specialisations.
- `source_title_snapshot_differences.csv`: 37 records whose earlier catalogue title differs from the later review workbook. Reconcile the current live value; both source values are preserved.
- `original_names_rollback.csv`: target and both source title snapshots for changed records and snapshot differences. Use the actual live DB snapshot for rollback, not an assumed historical title.
- `source_master_review.xlsx`: exact input workbook; editable columns are blank.
- `PROMPT_FOR_CLAUDE.txt`: implementation and verification instructions.
- `VALIDATION.json`: package checks. Live database compatibility and publication rights have not been verified.

## Data contract
`id` is a source catalogue identifier (string, e.g. 001), not necessarily the website database PK. `slug` is an immutable existing locator. `expected_current_title` and `expected_current_pen_name` are the later review snapshot, not live values. `earlier_catalogue_title` is the original export value. For 37 records these title snapshots differ; validate either source value against the live record and reconcile the difference explicitly. `title` and `pen_name` are target public metadata. `action` is an intended update/no-op classification, not an executable command. `review_required` preserves prior concerns; unflagged does not establish permission to reattribute. Do not create a new book, rename slugs, alter ownership, or delete books or author accounts. Author public labels are distinct from ownership and login identities.

Use the actual website schema/import service. A dry-run is required: match both source identifiers through the authoritative mapping, verify current values and ownership, reconcile the 37 title snapshot differences, and show a diff. Skip already matching records as no-op; stop on conflicting or missing mappings. Only apply verified changes to authorised EIE-owned works after the publisher accepts the dry-run. Preserve real third-party authors, coauthors, translators, editors, and other contributor roles. Resolve author branding and role issues and any review-required rows before changing them. Keep title/author display consistent across covers, title pages and downloadable formats; create a follow-up asset update list, rather than blindly altering manuscript text or copyright. This package does not contain replacement covers or manuscripts.

If previously published on KDP, verify edition eligibility separately: major title or primary-author changes are generally locked after publication; significant changes to both are restricted. This website data package is not a KDP submission.

References (publishing considerations, not sources for the names):
- https://kdp.amazon.com/en_US/help/topic/G201097560
- https://kdp.amazon.com/en_US/help/topic/GW7J4WEKBVU25YEC
- https://kdp.amazon.com/en_US/help/topic/G200736410/
