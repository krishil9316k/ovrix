---
description: Scan the web for rising trends now and refresh the Studio radar
---
1. From the repo root run `node --env-file=.env content/radar.mjs`.
2. Run `node content/index-queue.mjs`.
3. Show me the top 5 of today from `studio/data/radar.json` (title, why, reel idea, heat, fit).
4. Ask before committing. If I say yes: `git add studio/data && git commit -m "Studio: radar (manual scan)" && git push`.
