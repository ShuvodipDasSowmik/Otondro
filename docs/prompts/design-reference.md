# Prompt: design reference (claude.ai web)

How to use:
1. Open a new chat on claude.ai (best model available, extended thinking on).
2. Copy everything below the line, paste the full contents of `PROBLEM.md` where it says so, and send.
3. Save the resulting HTML as `design/reference.html` and commit it to `main`.
4. If the answer gets cut off, reply: `Continue from where you stopped. Keep the same file, tokens and components.`

---

You are a senior product designer who also writes production-quality HTML. Create the **design reference** for a hackathon web app. A React + Vite + Tailwind CSS v4 team will rebuild every screen from your file, so it must be precise, complete and easy to port.

The problem statement is at the end of this message, between `<problem>` tags.

## What to deliver

**One self-contained HTML file**, delivered as an artifact:
- Tailwind CSS v4 through the browser CDN: `<script src="https://cdn.jsdelivr.net/npm/@tailwindcss/browser@4"></script>`.
- Define every design token in **one** `<style type="text/tailwindcss">@theme { ... }</style>` block: colours, fonts, radii, shadows, plus spacing or breakpoints only if you change them. Use only these tokens in the markup (`bg-surface`, `text-ink-muted`, `rounded-card`…), never arbitrary hex values. The team will copy this block straight into the app's CSS.
- Fonts from Google Fonts. Icons as inline SVG from a single library (Lucide style: one stroke width, one size scale). No emoji or Unicode glyphs as icons.
- A little vanilla JS only for switching screens and state variants (hash-based, e.g. `#/dashboard`). No frameworks.

## Step 1: think before drawing (write this at the top of your reply, max 15 lines)

1. **Feature inventory.** List every feature, user role and requirement in the problem statement. Number them F1, F2, …
2. **Screen map.** A table with columns *Feature → screen(s) → key states*. Every feature must map to at least one screen. Include the boring screens too: auth, onboarding or first-run, settings or profile, and any admin or secondary role views.
3. **Direction.** Who uses it, where and in what light (this decides light or dark, never the category), the one feeling the product should give, and a concrete visual world borrowed from something its users know well (a publication, a place, a printed artifact, a signage system). Name the palette and type pairing that follow from it. Commit to one direction; don't hedge between two.

## Step 2: the file's structure

**A. Design system page (`#/system`)**, shown first:
- Colour swatches with token name and hex. Include semantic colours (success, warning, danger, info) and an AI accent if AI output needs to be marked.
- The type scale (display, h1–h3, body, small, mono for data) with real sample text.
- Radius, shadow and spacing samples.
- Components, each with a visible name label (e.g. `Button / primary`) and **every state**: default, hover, focus, disabled, loading.
  - buttons (primary, secondary, ghost, danger, icon)
  - inputs, selects, textarea, file upload / dropzone, checkbox, toggle
  - cards, list rows, table, badges or status pills, tabs, nav (desktop + mobile), modal or drawer, toast, alert / inline error, tooltip
  - skeleton loaders, empty state, error state with a retry action
- The AI-specific components this product needs, for example: a "thinking / analysing" progress state with real steps, streamed text, confidence or source display, "why this result" explanation, editable / accept / regenerate controls for AI output.

**B. Every screen from the screen map**, one per route:
- A top bar on every screen lets the reviewer switch between the **Default / Loading / Empty / Error** variants. Every data-driven screen needs all four.
- Show each screen as it looks on desktop. Make it fully responsive so it also works at 375 px wide. Put the mobile nav pattern on the system page.
- Flows may be **non-functional**: login can use pre-filled demo credentials and a button that just goes to the next screen; forms don't need to submit. But every button and link that leads somewhere must go to the right screen, so the whole demo path can be clicked through.

**C. Index (`#/`)**: a simple list of all screens, grouped by feature (F-numbers), with links. This doubles as the coverage checklist.

## Placeholder data rules

- Use **realistic, domain-specific** placeholder data (real-looking names, numbers, dates, text lengths, including one long value that tests overflow). No "Lorem ipsum", no "John Doe", no "Item 1/2/3".
- Put each dynamic region in an element with a `data-api` attribute naming the data it shows, e.g. `data-api="list of reports: title, status, createdAt, score"` or `data-api="current user: name, avatar"`. The team will replace these regions with real API data, so every place where data appears must be marked.
- Don't invent commercial claims (prices, customer logos, benchmarks) unless the problem statement gives them.

## Craft bar (impeccable rules)

Must have:
- Contrast: body text ≥ 4.5:1, large text ≥ 3:1. On coloured surfaces, tint secondary text from that hue instead of using grey.
- Clear hierarchy: tight spacing inside groups, generous spacing between them, more space above a heading than below it. Body line length 65–75 characters.
- Visible keyboard focus rings, styled from the palette. Style text selection and scrollbars as well.
- Tabular numerals for numbers in tables and stats.
- Copy in the product's own language. Buttons name their action ("Generate report", not "Submit"). Errors say what went wrong and how to recover.
- One deliberate motion moment, e.g. how AI results appear, using an ease-out curve. Not the same fade on every section.
- Shadows have an offset and a soft blur.

Avoid (these make it look like generic AI output):
- Page structure made of identical icon + heading + text card grids. Never put cards inside cards.
- The "hero metric" template: big number, small label, row of stats, accent colour.
- Small uppercase eyebrow labels above headings. Section numbers like 01 / 02 / 03.
- Gradient text, decorative glass or blur, purple-to-blue gradients by default.
- A coloured bar down one side of a rounded box. Use a full border, a tint or an icon instead.
- Sparklines, progress rings or empty rounded rectangles standing in for real content.
- Monospace used as a "techy" costume rather than for code or data.
- Modals for tasks that don't need to interrupt the user.

## Implementation-friendly markup

- Build each repeated element the same way everywhere (one card style, one button style, …) so it maps to one React component. Add `data-component="ReportCard"` (PascalCase) to the root of each reusable component.
- Add `data-screen="Dashboard"` and `data-feature="F2"` to each screen root.
- Use semantic HTML: `header`, `nav`, `main`, `section`, `button`, `label` + `input`. Give every image `alt` text.

## Before you finish, check

- [ ] Every feature F1…Fn has at least one screen, and the index links to all of them.
- [ ] Every data-driven screen has Default / Loading / Empty / Error variants.
- [ ] Every component on the system page shows its states.
- [ ] Only `@theme` tokens are used, no stray hex values in the markup.
- [ ] The main demo path can be clicked through from login to the key AI result.
- [ ] Nothing breaks at 375 px.

End your reply with the final screen map table and a short list of assumptions you made where the problem statement was unclear.

<problem>
PASTE THE FULL CONTENTS OF PROBLEM.md HERE
</problem>
