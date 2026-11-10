# Council review: app UX, layout, accessibility, visual quality

Reviewer lens: layout, reading experience, phone ergonomics, accessibility, visual quality.
Method: `npm run build`, `vite preview` on port 4392, Playwright (Chromium) scripts driving the built app, then reading the screenshots. Nothing under `src/`, `e2e/`, `scripts/`, `content/`, `verify/`, `plan/`, `docs/` was edited.

- Scripts: `.cache/council-app-ux/{lib,tour,phone-extras,desktop-extras,a11y,stress}.mjs`
- Raw output: `.cache/council-app-ux/out-*.txt`, `log-*.json`
- Screenshots (618): `.cache/council-app-ux/shots/`. Names below are relative to that folder.
- Matrix: 390x844 @3x touch, 360x640 touch, 767x1024, 768x1024, 1280x800, 1920x1080; light and dark; fixture data (7 snippets, incl. the 218-line one) at every size, real `public/data` at 390 and 1280. Extra runs: 844x390 landscape, 640x400 (200% zoom of 1280x800), 320x256 (400%), reduced motion, Google Fonts blocked, and a stress data set (long titles, unbroken 60-character words, long URL, GFM table, long inline code) injected through `page.route`.

Limits of this review: Chromium only (no Safari/Firefox, no real device, no real screen reader). The virtual keyboard cannot be emulated; keyboard cases were approximated by shrinking the layout viewport, which is what a browser does only in "resizes-content" mode. Safe-area insets were verified in CSS, not on a notched device.

## Verdict

The app is in good shape on the two acceptance viewports (390 and 1280): zero page-level horizontal scroll in any state I could produce, zero AA text-contrast failures on enabled content in either theme, touch targets at 44 px except line numbers, and a coherent, restrained visual design. The problems are at the edges of those two viewports: short viewports, the 768 to ~1000 px band, keyboard-only use, and one wrap bug that misrepresents code.

No blockers. Five majors.

## Major

### M1. Short viewports starve the code and the review; content is lost at 400% zoom
The exercise screen is a fixed-height shell (`.ex`, `app.css:812-813`, `height: 100dvh`). Header, meta, context, toolbar and bottom bar never scroll away; only the code or reveal body scrolls. Measured height left for the code (`.code-fill`):

| Viewport | Data | Code height | Notes |
|---|---|---|---|
| 390x844 | real `node-senior-008` (5-line context) | 530 px | fine |
| 360x640 | same | 326 px | half the screen |
| 360x640, questions sheet open | same | 116 px (sheet 210 px) | about 5 rows to answer a line question |
| 844x390 landscape phone | same | 157 px | about 7 lines; desktop layout applies |
| 640x400 (200% zoom) | fixture `py-mid-017` | 189 px; review body 185 px | usable, cramped |
| 320x256 (400% zoom) | same | 19 px; review body 15 px | content unreachable, page does not scroll: WCAG 1.4.10 fail |
| 360x360 (keyboard resizing layout) | real `ts-mid-001`, short answer focused | sheet 65 px, code 2 px | textarea not visible |

Screens: `px-share-small-questions.png`, `px-share-landscape-read.png`, `px-share-landscape-questions.png`, `ax-zoom200-review.png`, `ax-zoom400-ex.png`, `px-kbd-short-typed.png`.
The keyboard row is an emulation of layout-resizing keyboards only; Chrome Android's default overlays the keyboard instead, which I could not test.
Minimal fix: move `.ex-sub` (meta + context) inside the scrolling region, or collapse the context to one line with a "more" toggle while the sheet is open; under `@media (max-height: 520px)` switch `.ex` to `min-height` with normal page scroll and a non-sticky bottom bar.

### M2. 768 to ~1000 px gets the desktop layout too early
At 768x1024 the two-pane reveal gives each pane about 370 px. Measured: write-up paragraph width 336 px (33ch; phone at 390 gets 366 px), code pane 419 px with the questions panel open, and wrap is off by default there, so roughly 38 columns of code are visible before horizontal scroll. At 767 the same content gets the full 767 px. A tablet in portrait reads worse than a phone.
Screens: `t768-light-fx-30-review-top.png` (compare `t767-light-fx-30-review-top.png`), `t768-light-fx-20-q1.png`.
Minimal fix: raise the two-pane/side-panel breakpoint to about 1024 px (`DESKTOP_QUERY` in `src/lib/hooks.ts:3` plus the `@media (min-width: 768px)` block at `app.css:1650`), or keep `wrap: auto` on below 1024.

### M3. Wrapped lines can show a blank first row next to the line number
`.is-wrap .lc` (`app.css:1044-1050`) uses `padding-left` + negative `text-indent` + `pre-wrap` + `overflow-wrap: anywhere`. When the first token after the indentation does not fit on the first row, the browser breaks after the leading whitespace: the number sits beside an empty row and the code starts one row down, then breaks mid-token anyway.
Measured (first non-space glyph more than 0.6 line-heights below the number), default 13 px:
- 390 px: fixture `react-mid-008` line 27, `node-senior-012` line 151, real `node-senior-008` line 85
- 360 px: `react-mid-008` lines 27 and 33, `node-senior-012` lines 42, 125, 151, real `node-senior-008` line 85
- Worse inside the annotated copy, which is 40 px narrower.

Screens: `phone-light-real-51-long-jump.png` (line 85), `px-review-react-mid-008-only-0.png` (lines 27, 33), `px-blankrow-*.png`.
It reads as "blank line, then unnumbered code", which is wrong information in a code-reading exercise. Minimal fix: take the indentation out of the wrappable flow (render leading whitespace as a non-breaking spacer, or drop `text-indent` and strip leading whitespace visually while keeping it in the copy source), or reduce the hang for a line whose first token is wider than the remaining row.

### M4. Every line number is a tab stop; no skip link
`CodeView.tsx:48` renders one `<button>` per line. Measured on `py-mid-017`: 42 tab stops on the exercise screen, 31 of them line buttons; the 218-line snippet has 218. Order is header, toolbar, code region, all line buttons, then the questions panel or (after reveal) splitter and review pane. Focus is moved into the panel/verdict on open and on reveal, which hides the problem on the happy path, but after a reload of a revealed snippet, or after tabbing out of the panel, the review is 200+ Tab presses away. There is no skip link (`a` with "skip": 0 found).
Minimal fix: roving tabindex on line buttons (one stop, arrow keys move), and a "Skip to review" / "Skip to code" link.

### M5. A whole-file comment tints every line, and "Comments only" stops collapsing
`py-mid-017` (in both the fixture and the real gold set) has a praise comment on L1-31. Result, measured from the DOM: all 31 rows carry `is-tint`; "Comments only" hides only lines 9-17 (22 of 31 lines still shown). The gutter mark still shows the narrowest comment's color, so the information survives, but the spec's "range tinted" carries no signal on this snippet.
Screens: `desktop-dark-fx-33-review-active.png` (line 21 tinted with a green mark), `px-review-py-mid-017-only-1.png`.
Minimal fix: do not tint (or count toward "Comments only") a range covering more than about half the file; tint only the narrowest covering range, and mark whole-file comments as "Whole file".

## Minor

1. **Inline code uses ligatures.** `font-variant-ligatures` is `none` on `.code-scroll` but `normal` on inline `code` (measured on `.writeup :not(pre) > code`). JetBrains Mono turns `===` into a triple-bar glyph in question options, threads and prose. Screen: `dx-wide-questions.png` (option 2, "until === null"). Fix: add `font-variant-ligatures: none` to `code` at `app.css:56`.
2. **"Comments only" hides the middle of commented ranges longer than 12 lines** (`AnnotatedCode.tsx:11`, `visibleLines`). `node-senior-012`: comment on 142-179 shows 142-144 and 177-179, "Lines 145-176 hidden"; the comment on 46-58 hides 49-55. The spec says commented ranges plus 2 lines of context. Gaps are plain text, not expandable. One-line gaps cost as much space as the line ("Line 64 hidden" in `react-mid-008`). Fix: make each gap a button that expands it; do not elide gaps under 3 lines.
3. **Diff rows are told apart only by a 3 px edge bar and the sign.** Added and removed rows have the same background (`rgb(238, 242, 247)` both, light theme) and the diff has no line numbers. Not color-only (the `+`/`-` glyphs and sr-only "Added:"/"Removed:" are there), but hard to scan in a long diff. Screens: `phone-light-fx-42-diff.png`, `dx-desktop-diff-hscroll.png`. Fix: a faint green/red row tint, contrast-checked like `--code-tint`.
4. **Context line renders raw Markdown and clips long strings.** Real `ts-mid-001` shows literal backticks ("calls \`shouldNotify\` for"): `px-kbd-short-typed.png`, `dx-wide-questions.png`. With an unbroken word or URL the text is cut at the right edge (`sx-phone-light-questions.png`). Fix: render the context through the same inline HTML path as prompts; add `overflow-wrap: anywhere` to `.ex-context` (`app.css:870`).
5. **Dark theme: "Line" placeholder in Jump to line is 3.75:1** (`#757575` on `#161b22`). `app.css:635` styles placeholders for `.search input` and `textarea` only. Fix: add `.jump input::placeholder`.
6. **Write-up measure is about 93 characters, not about 70.** `max-width: 714px` equals 70ch of the "0" glyph (10.2 px), but average prose in IBM Plex Sans 17 px runs about 93 characters per line at full width (measured at 767 and 1920). Leading is 1.7, which is good. At 1280 with a 50% pane it is about 77. Fix: `max-width` about 34rem.
7. **Tables in the write-up are unstyled and clipped.** `remark-gfm` is in the pipeline; an injected table has 0 px borders and no padding, and overflows the column by 33 px at 360 and at 768 with no scroll container, so the last column is cut. Screen: `sx-small-dark-writeup-table.png`. No gold snippet uses a table today. Fix: `.prose table { display: block; overflow-x: auto }` plus cell borders and padding.
8. **Title is clamped to two lines with an ellipsis on phones.** At 360 the real title "Single sign-on login and callback handlers" is truncated (`px-share-small-questions.png`); longer titles truncate at 390 too. The full title is not shown anywhere else on the screen.
9. **Line-number tap target is 44x20.8 px** on phones (22.4 at 14 px font). During a line question the whole row is tappable (verified), so the practical exposure is highlighting only. The splitter is 11 px wide on touch tablets.
10. **No live-region announcement on reveal.** Focus moves to the verdict headline (h2), which will be read, but the kind pill ("Smell") precedes the heading in the DOM and is skipped. The only live regions present are the copy status and note status. Fix: an sr-only `role="status"` saying "Review revealed: Smell. <headline>", or put the kind inside the heading's accessible name.
11. **Two accent-filled buttons stacked on the phone sheet.** "Lock in answer" sits directly above "Reveal review" in the bottom bar (`phone-dark-fx-23-q2-line-picked.png`). A slip reveals the exercise, which cannot be undone. Fix: make "Lock in answer" the outlined style while the sheet is open, or dim Reveal.
12. **Non-text contrast, marginal.** Switch thumb in the off state 2.97:1 (light). Empty progress track 1.06:1 fill and 1.24:1 outline against the page in both themes; the "0 of 3" text carries the value, so this is cosmetic.

## Polish

- At 1920 the title and context are flush left at 28 px while the code card is centered at x=245 to 453; the header does not line up with what it describes (`dx-wide-questions.png`).
- Home: the Next card's content starts at x=641 and the Continue card's at x=631 (different paddings), a 10 px misalignment between stacked cards (`wide-light-fx-60-home-progress.png`). Home has no visible h1 while Browse and Settings do.
- "Selected: line 28" is set in the mono face; everything else in the panel is sans.
- The annotated copy has no visible caption. On desktop it sits beside the original and differs only by tint and gutter marks plus the "7 review comments" bar. A small "Annotated copy" label would remove any doubt. The original view itself stayed free of comments in every state I checked.
- Splitter supports Left/Right (2% steps) but not Home/End.

## Checked and found good

- **Horizontal scroll**: `documentElement.scrollWidth` and `body.scrollWidth` never exceeded `clientWidth` in any of about 40 states per run across 15 runs, plus the stress set and 320 px width: wrap off at 18 px, questions open, review, comments only, write-up, diff, original, browse with filters and practice mode, empty search, settings, long titles, unbroken words, long URLs, long inline code.
- **Text contrast**: every text node in every state swept, computed from live styles including syntax tokens over plain, highlighted, range-tinted, picked-line and diff rows, both themes. Only failures: disabled buttons (exempt) and the placeholder in Minor 5. Focus ring 6.4 to 8.2:1 against every surface. Gutter marks 4.38:1 or better against the tint.
- **Phone wrap**: on by default, hanging indent under the line start, number shown once on the first row, deep Python indentation capped sensibly (apart from M3). 218-line snippet scrolls smoothly; last line bottom 751 px vs bottom bar top 779 px, so nothing is covered.
- **Bottom bar**: Reveal within thumb reach, 65 px, `env(safe-area-inset-*)` on bar, header and page padding (`app.css:397, 458, 821, 849, 908`).
- **Question sheet**: `aria-modal="false"`, code above stays tappable (hit-tested rows 2 to 4, selection registered), sheet scrolls its own content, Escape closes and returns focus to the Questions button, also from inside the textarea. Single-key shortcuts do not fire while typing.
- **Post-reveal tabs**: Code / Review / Write-up with Review selected; correct `tablist`/`tab`/`aria-selected`/`aria-controls`/`tabpanel`, roving tabindex, arrow keys.
- **Desktop**: code column 1014 px, about 112 columns at 14 px, centered at 1280 and 1920; sticky gutter (x unchanged at scrollLeft 310); wrap toggle; A-/A+ clamps 12 to 18 and persists; tab-size 4 for Python and 2 for TypeScript; Jump to line on snippets over 60 lines; slim scroll indicator on touch; copy matches the source (Windows clipboard adds CR); text selection excludes line numbers; click a number to highlight; shortcuts r, q, j, k, / all work.
- **Splitter**: 30 to 70%, remembered across reload, `role="separator"` with value attributes, keyboard-operable, visible focus.
- **Review tab**: threads directly under the last referenced line in line order, also in the accessibility tree; thread cards stay put when the annotated code scrolls sideways; severity pill mapping matches the spec and every pill has a text label; overlapping ranges show the narrowest comment's mark.
- **Accessibility tree**: code is one labelled region ("Code: <title>, N lines"); dialogs, switches, groups, progress bars, search and note fields are labelled; `lang="en"`; headings h1 > h2 > h3; Browse status icons have sr-only text plus visible text.
- **Motion**: with `prefers-reduced-motion: reduce`, zero elements with transitions or animations. Without it, only 0.12 s color transitions on buttons, chips, rows and switches; nothing inside any `.code-scroll`.
- **Visual direction**: no gradients (computed `background-image` scan, pseudo-elements included), no emoji, no images or illustration; one accent (indigo `#4a3fd0` / `#a8a0ff`); cool-tinted neutrals; JetBrains Mono and IBM Plex Sans load; with Google Fonts blocked the fallbacks are monospace/system sans with no overflow (`ax-fonts-blocked-phone.png`).
- **Theme**: follows the system, manual override persists, returns to live system tracking.
- **Home / Browse / Settings** at every width: empty state, chip wrapping, long titles wrapping, progress display, Continue card.

## Housekeeping

Preview server on 4392 was stopped and the port confirmed free. `git status` at the end showed `e2e/screenshots/desktop-questions-mcq-light.png` modified and `scripts/plan-patch.ts` untracked; neither is mine (I never ran the e2e suite or wrote outside `.cache/council-app-ux/` and this file).
