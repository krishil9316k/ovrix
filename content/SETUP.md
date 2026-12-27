# @krishilbuilds Studio: setup (about 20 minutes, once)

Dashboard: **ovrix.in/studio** (radar, 7-day calendar, reels, what is posted).
- **Radar** (every 6 hours, `studio-radar.yml`): searches the web for what is rising in your lanes and scores heat and fit; keeps 45 days so you see today, this week and this month.
- **Planner** (every morning): fills the next 7 days from the radar. Lock a day by setting `"locked": true` on it in `studio/data/calendar.json`.


Every morning at 8:30 IST:
1. **Trend analyst** searches the web for today's AI and creator trends in India.
2. **Writer** turns the best one into a 5-6 slide reel, caption and hashtags in your voice.
3. **Editor** checks every claim against your real builds and fixes hype, length and clarity.
4. **Producer** renders the 1080x1920 reel and cover.
5. You get a **Review deployments** notification in the GitHub app. Open the run, download the preview, tap **Approve**.
6. **Publisher** posts it as an Instagram Reel and a YouTube Short.

On **Tue, Thu and Sat** the **Library agent** posts one of your old videos instead: it takes the oldest video you haven't posted from your Supabase `library` folder, watches it, writes the hook and caption in your voice (it refuses anything blurry, private or not yours), and makes a clean 1080x1920 reel with the hook on screen. When the library is empty it makes a new reel instead.

Nothing posts without your tap. To go fully automatic later, set the repo variable `AUTO_PUBLISH` to `true`.
Want your own topic one day? GitHub > Actions > Daily reel > Run workflow > type the topic.

## 1. Approval step
GitHub repo > Settings > Environments > New environment `social` > Required reviewers: add yourself > Save.
(Also create an empty environment `social-auto` with no reviewers, for when you switch AUTO_PUBLISH on.)
Install the GitHub app on your phone and turn on notifications for Actions.

## 2. Secrets (Settings > Secrets and variables > Actions)
| Secret | Where it comes from |
|---|---|
| `GEMINI_API_KEY` | Same key as Kaapo (Google AI Studio) |
| `SUPABASE_URL`, `SUPABASE_SERVICE_KEY` | Supabase project "ovrix" > Settings > API (the secret key). Used only to host the video so Instagram can fetch it |
| `IG_USER_ID`, `IG_ACCESS_TOKEN` | Instagram must be a Professional (Creator) account. Meta for Developers > create app > Instagram API with Instagram Login > add @krishilbuilds > generate a long-lived token with `instagram_business_content_publish` |
| `YT_CLIENT_ID`, `YT_CLIENT_SECRET`, `YT_REFRESH_TOKEN` | Google Cloud > enable YouTube Data API v3 > OAuth client (Desktop) > get a refresh token for scope `youtube.upload` on the @krishilbuilds channel |

Variable (not secret): `IG_GRAPH_HOST` = `graph.instagram.com` (Instagram Login) or `graph.facebook.com` (if you connect through a Facebook Page).

Each platform is skipped until its keys are set, so you can start with Instagram only.

## 3. Add your old videos (Library)
Supabase project "ovrix" > Storage > New bucket `library` (private) > drag your old videos in (MP4/MOV, under 500 MB each). Oldest upload goes first.
Good first picks from your Downloads: BYE BYE GTA V, CBG PLANT, VECTRA, the Ruby talking reel, ovrix-motion, the shop walk-through clips.
To post a library video on any day: Actions > Daily reel > Run workflow > mode `library`.

## 4. Things to know
- Instagram tokens last 60 days. Refresh before they expire (Claude can add a monthly refresh job).
- Reels are posted silent. Instagram does not let apps add its music library; add a trending audio by hand on days you want it.
- Drafts and posted reels are saved in `content/queue/<date>/` in the repo, so you always have a record.

## Comment-to-DM (everyone who comments the keyword gets the link)
Code: `api/ops/instagram.js` + `ops/lib/igdm.js`. Keywords and messages: `content/keywords.json` (add each new reel's keyword there).
1. Supabase > SQL editor: run `ops/ig-leads.sql` once (table `ig_leads`, one DM per person per keyword).
2. Meta developer app (same one as posting): add the Instagram product, permissions `instagram_business_basic`, `instagram_business_manage_comments`, `instagram_business_manage_messages`.
3. Vercel > ovrix > Settings > Environment Variables (you paste them): `IG_APP_SECRET`, `IG_VERIFY_TOKEN` (any long random word you choose), `IG_USER_ID`, `IG_ACCESS_TOKEN`. Redeploy.
4. Meta app > Webhooks > Instagram: callback `https://www.ovrix.in/api/ops/instagram` (use www: the bare domain redirects, and Meta does not follow redirects), verify token = your `IG_VERIFY_TOKEN`, subscribe to `comments`.
5. Test: comment KATHAA on your own reel from a second account. You should get the DM, a "Sent you the link" reply, and a row in `ig_leads`.
Instagram allows one private reply per comment, within 7 days of the comment.

## Music
`content/render.mjs` now adds an original beat made in code (`content/music.mjs`): chords follow the reel's tone, tempo and pattern change by date. No samples, no copyright. Put `"music": false` in a script.json for a silent reel (if you want to add an Instagram sound instead).
