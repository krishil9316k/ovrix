---
description: Write, check and render today's reel on this PC, then show it to me
---
1. Today's date in India: run `node -e "console.log(new Date(Date.now()+5.5*3600e3).toISOString().slice(0,10))"`.
2. Read today's plan in `studio/data/calendar.json`. If it is a library day, run /library-reel instead and stop here.
3. Run `node --env-file=.env content/brain.mjs --date <today>` (add `--topic "<my idea>"` if I gave one).
4. Run `node content/render.mjs --date <today>` (needs ffmpeg on PATH and `npx playwright install chromium` once).
5. Open `content/queue/<today>/reel.mp4` and `caption.txt` for me. Check every claim against the brand rules; fix the script and re-render if anything is untrue or unclear.
6. If the script has a new comment keyword, add it with its DM text and public reply to `content/keywords.json`.
7. Ask me before committing or posting. Posting is /post-reel.
