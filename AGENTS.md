# SCMath Tools (tools.scmath.org) — Workspace Rules

## Architecture & Hosting
- Hosted on GitHub Pages at https://tools.scmath.org (static HTML, CSS, vanilla JS only).
- No backend server, no database, and no required build step (files must run directly from the repo root).
- Never delete or modify the root `CNAME` file (required by GitHub Pages for tools.scmath.org).
- Never hardcode private secrets or AI API keys. Public browser-only OAuth Client IDs / restricted Picker API Keys belong strictly in `/shared/config.js`.
- Always use relative paths (`./`, `../shared/`) so links work both locally and on GitHub Pages.

## Directory Structure
- `/index.html` — Main SCMath Teacher Tools hub linking to every tool.
- `/shared/` — Shared styles (`styles.css`), config (`config.js`), favicon (`favicon.png`), top nav ("← Back to scmath.org"), and print CSS.
- `/tools/<tool-name>/` — Each instructional routine lives in its own self-contained subfolder.

## SCMath.org Brand & Visual System
All tools must inherit the official SCMath.org visual identity:
- **Logo & Favicon:** All tools must reuse `shared/favicon.png` for both the `<head>` favicon (`rel="icon"` and `rel="apple-touch-icon"`) and the top navbar icon (`<img class="brand-icon">`). Never recreate the SC Math logo with custom CSS badges or SVG fallbacks.
- **Primary Navy:** `#2C3E6B` (deep `#1E2B4D` for dark text, strong borders, and hover states).
- **Signature SCMath Gold:** `#F6D032` (soft tint `#FEF9E3` for subtle highlights). Always pair gold backgrounds with deep navy `#1E2B4D` text for WCAG-compliant high contrast.
- **Typography:** Load Google Font `Oswald` (or `Barlow Condensed`) for bold display headings and header titles, paired with `Inter` / system sans-serif for readable body copy and word problems. Never use condensed all-caps typography for the math problem text itself.
- **Surfaces & Print:** Keep reading, prep, and smartboard presentation canvases light and calm (`#F8FAFC` / `#FFFFFF`) to prevent classroom projector glare. Keep `@media print` clean, high-contrast, and ink-friendly (no heavy colored background fills).

## Design & Classroom Standards
- Clean, calm, high-contrast classroom UI built for smartboards and projectors (large legible typography, zero clutter).
- Privacy-first: keep teacher inputs and recent tasks in browser memory or `localStorage`; never transmit student or teacher data to external analytics or third-party servers.
- Every tool must include a crisp, 1-page `@media print` student recording sheet.
