# Ovrix repo: map for coding agents (Antigravity, Claude Code, Codex)

Owner: Krishil (@krishilbuilds), founder of Ovrix, Junagadh. Everything here is his own code. Do not add other people's repos or copy their code.

## What lives here
- `index.html`, `assets/` — ovrix.in, the studio site (static, deployed by Vercel on every push to main).
- `kaapo/` — Kaapo, chat-to-edit reel editor. `kathaa/` — Kathaa, script or voiceover to full YouTube video (`kathaa/app/` is the editor).
- `api/` — Vercel serverless functions. Gemini key stays on the server. `_guard.js` rate-limits every route.
- `ops/` — the Ovrix agents (client brief to plan, approvals in Discord).
- `content/` — the @krishilbuilds Studio team: `radar.mjs` (trends every 6 h), `planner.mjs` (7-day calendar), `brain.mjs` (writer + editor), `render.mjs` (producer), `library.mjs` (old videos), `publish.mjs` (Instagram + YouTube), `index-queue.mjs` (dashboard data).
- `studio/` — dashboard at ovrix.in/studio, reads `studio/data/*.json`.
- `.github/workflows/` — `daily-reel.yml` (8:30 IST, approval step `social`), `studio-radar.yml` (radar 4x a day, planner each morning).

## Rules
- Run `npm test` before every commit. Keep it passing.
- Never commit secrets. Local keys go in `.env` (gitignored); see `content/.env.example`.
- Nothing is posted publicly without Krishil's approval.
- Claims in reels and pages must be true: only real builds, no fake numbers, no hype.
- Commit messages: plain English, what changed and why.
