---
description: Turn the next old video from the Supabase library into today's reel
---
1. Run `node --env-file=.env content/library.mjs --date <today in India>`.
2. If it says the library is empty, tell me and offer /reel-today instead.
3. Show me `content/queue/<today>/reel.mp4`, the hook and `caption.txt`.
4. Ask before committing `content/library-posted.json` and the queue files.
