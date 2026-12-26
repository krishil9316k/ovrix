---
description: Post an approved reel to Instagram and YouTube
---
1. Ask me which date to post and wait for a clear yes. Never post without it.
2. Run `node --env-file=.env content/publish.mjs --date <date>`.
3. Show me what `content/queue/<date>/published.json` says (Instagram id, YouTube link, or the error).
4. Run `node content/index-queue.mjs`, then commit `studio/data` and `published.json` after I agree.
