# SCMath Tools (tools.scmath.org) — Workspace Rules

## Architecture & Hosting
- Hosted on GitHub Pages at https://tools.scmath.org (static HTML, CSS, vanilla JS only).
- No backend server, no database, and no required build step (files must run directly from the repo root).
- Never delete or modify the root `CNAME` file (required by GitHub Pages for tools.scmath.org).
- Never hardcode private secrets or AI API keys. Public browser-only OAuth Client IDs / restricted Picker API Keys belong strictly in `/shared/config.js`.
- Always use relative paths (`./`, `../shared/`) so links work both locally and on GitHub Pages.

## Directory Structure
- `/index.html` — Main SCMath Teacher Tools hub linking to every tool.
- `/shared/` — Shared styles (`styles.css`), config (`config.js`), top nav ("← Back to scmath.org"), and print CSS.
- `/tools/<tool-name>/` — Each instructional routine lives in its own self-contained subfolder.

## Design & Classroom Standards
- Clean, calm, high-contrast classroom UI built for smartboards and projectors (large legible typography, zero clutter).
- Privacy-first: keep teacher inputs and recent tasks in browser memory or `localStorage`; never transmit student or teacher data to external analytics or third-party servers.
- Every tool must include a crisp, 1-page `@media print` student recording sheet.
