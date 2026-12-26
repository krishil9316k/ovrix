---
description: Set this PC up to run the Studio locally
---
1. Check `node -v` (22 or newer), `git --version`, `ffmpeg -version`. If ffmpeg is missing on Windows: `winget install Gyan.FFmpeg`, then reopen the terminal.
2. Run `npm install` and `npx playwright install chromium`.
3. Copy `content/.env.example` to `.env` in the repo root. Tell me to paste my own keys into it myself; never ask me to paste keys in chat and never print them.
4. Download the reel fonts once: `npm i --no-save @fontsource-variable/geist @fontsource/geist-mono @fontsource/instrument-serif`, then copy the four files the same way `.github/workflows/daily-reel.yml` does into `content/fonts/`.
5. Run `npm test` and show me the result.
