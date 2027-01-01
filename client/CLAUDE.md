# client/: React + Vite + Tailwind CSS

## Commands
- `npm install`, `npm run dev` (port 5173), `npm run build`, `npm run preview`, `npm run lint`

## Stack & Setup
- React (function components + hooks only), Vite, Tailwind CSS v4 via the `@tailwindcss/vite` plugin (`@import "tailwindcss";` in the main CSS file).
- JavaScript/JSX unless the project has already been switched to TypeScript. Don't mix the two.
- Routing: `react-router-dom`. Data fetching: plain `fetch` wrapped in `src/lib/api.js`.

## Structure
```
src/
  pages/        one file per route (feature owner owns their page)
  components/   shared, reusable UI (keep generic; feature-specific UI lives next to its page)
  features/<name>/  components + hooks for one feature
  lib/api.js    the ONLY place that makes HTTP calls
  hooks/        shared hooks
```

## Rules
- All API calls go through `src/lib/api.js` and use **relative** paths (`/api/...`). In production Express serves the client from the same origin. In dev, `vite.config.js` proxies `/api` → `http://localhost:4000`. Don't hard-code hosts and never call mlserver directly.
- Match request and response shapes to `docs/api-contract.md`.
- Every async UI handles **loading, error and empty** states. Demos fail on unhandled states.
- Style with Tailwind utility classes. Avoid custom CSS files except for global tokens. Before introducing new colours or fonts, check `design/DESIGN.md` if it exists.
- Use the `impeccable` skill for design, polish and UI critique.
- Responsive and keyboard-accessible: use semantic elements, `alt` text and labelled inputs.
- `npm run build` must succeed, because the Docker image builds `dist/` and Express serves it. Use client-side routing that works with Express's SPA fallback (`BrowserRouter`).
- Never put secrets in `VITE_*` variables. They end up in the public bundle.
- Set `envDir: '..'` in `vite.config.js` so the client reads the single root `.env`.

## Design reference (`design/reference.html`)
When this file exists, it is the visual source of truth. It was made from `docs/prompts/design-reference.md`.
- **Tokens:** copy its `@theme { ... }` block into the main CSS file (after `@import "tailwindcss";`) unchanged. Use those token classes; don't introduce new colours, fonts, radii or shadows.
- **Components:** every `data-component="X"` becomes a React component with the same look and all its states (hover, focus, disabled, loading). Shared ones go in `components/`, feature-specific ones in `features/<name>/`.
- **Screens:** every `data-screen` becomes a page or view. **Don't skip any screen or any state variant** (default, loading, empty, error). If a screen has no API endpoint yet, flag it in the plan and add the endpoint to the contract instead of dropping the design.
- **No placeholder data in the app.** Every `data-api` region is filled from `src/lib/api.js` with real responses. Delete all hard-coded sample arrays, demo names and fake numbers. The reference's loading, empty and error variants become the real states of those requests.
- **Non-functional flows become real.** For example, the reference's pre-filled demo login becomes the real auth flow from the contract (or a seeded demo account in the DB if the spec has no auth). It must not stay a button that just navigates.
- Match layout, spacing, type and responsive behaviour closely. Small improvements are fine; redesigns are not. Before a module counts as done, compare its pages side by side with the reference at desktop and 375 px.
