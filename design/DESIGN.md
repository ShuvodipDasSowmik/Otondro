# Golden Hour design system

`design/reference.html` is the base: a bank case docket (paper, ink, banknote green, rubber-stamp decisions, ballpoint-blue AI notes). The app's tokens live in `client/src/index.css`. This file records where the app deliberately differs from the reference, and why.

## Who and where
Bank fraud officers and one operator, reading case after case for a whole shift. Mode: operate. Calm surfaces, strong hierarchy, colour only for state.

## Long shifts
| Token | Reference | App | Why |
|---|---|---|---|
| `paper` | `#F4F1EA` | `#EFEBE1` | less glare on the large page area |
| `surface` | `#FFFFFF` | `#FBF9F4` | no pure white blocks |
| `sunk` | `#ECE8DE` | `#E7E2D6` | keeps its step below paper |
| `ink-faint` | `#646B74` | `#5C636C` | stays above 4.5:1 on `sunk` |

**Night desk:** the same token names redefined under `:root[data-theme="night"]` (warm charcoal, not black). The sidebar's "Desk light" offers Day, Night and Auto; Auto follows `prefers-color-scheme`. Style with tokens only and both themes work. On a filled button use `text-on-primary`, never `text-white`.

## Evidence board (money map)
- Tokens: `board`, `board-grain`, `thread`, and one `bank-*` tag per bank. A tag always sits beside the bank's name, so colour never carries the meaning alone.
- One pinned card per account, columns by distance from the victim, threads sag slightly. Layout is pure (`features/cases/moneyLayout.js`).
- Solid blue border and "Frozen" stamp: money held. Dashed grey: unconnected bank, "Limited view". Red tint: cashed out.
- The board never scrolls. It shrinks to fit down to 80%; if columns still do not fit, the trail runs top to bottom (one row per step from the victim), and failing that it becomes a list. Below `md` it is always the list. A transfers table is always available.
- Threads draw in once when the map opens; reduced motion shows them finished.
- A transfer label hangs just above its thread and the column gap is wider than the label, so the thread is seen running from card to card.

## Patterns
- **Urgency first:** case list groups "Needs attention" (urgent, unsure, or a temporary freeze), "Being handled", "Closed". Rows never reorder by last update. Freezes group "Temporary", "Held", "In progress", "Ended".
- **Following a case:** a "Where this case stands" block (what happened, latest AI decision, money and freezes, doubts, what next) sits above the tabs and jumps into the timeline. Visited tabs stay mounted; tab, filters and sort live in the URL.
- **Live updates:** new steps are marked and announced in a bar with "Show"; the page never scrolls on its own.
- **Keys:** `j`/`k` and `/` on the case list, `[`/`]` between cases.
- **Navigation:** grouped by job (casework, what decisions rest on, account; live, manage).
- **No inner scroll:** nothing scrolls inside the page; long text wraps or opens with "Show more". The only exceptions are the drawer body and the sidebar on very short screens.
- **Tables:** `DataTable` fits its container and stacks into labelled rows when the container is narrower than 36rem. A column with a control in its header sets `sortable` and `label`.
- **Paging:** lists that can grow show 20 at a time with `Pager` (`usePaged` for lists in memory; the failure log shows 10). The case list grows with "Show more" so `j`/`k` stay simple.
- **Failing now:** one line per kind of failure with a count, opening to the five latest; never one card per failure.
- **Timeline:** actor and city time head each step; "Decisions and warnings" filters to turning points; routine steps are one quiet line and three or more watch hits in a row fold into one. Officer review controls go in the `reviewSlot(step)` prop of `Timeline`.
