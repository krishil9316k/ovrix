---
description: Rebuild the 7-day content calendar from the radar
---
1. If `studio/data/radar.json` is older than 12 hours, run /scan-trends first.
2. Run `node --env-file=.env content/planner.mjs`.
3. Show me the 7 days as a table: date, kind, topic, hook.
4. If I want to change a day, edit it in `studio/data/calendar.json` and set `"locked": true` on it so the planner keeps it.
5. Ask before committing, then `git add studio/data && git commit -m "Studio: calendar" && git push`.
