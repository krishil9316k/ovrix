---
trigger: always_on
description: How the @krishilbuilds Studio content team works and the rules every reel must follow
---
# @krishilbuilds Studio

The Studio turns trends into reels and posts them after Krishil approves:
radar (`content/radar.mjs`) -> planner (`content/planner.mjs`) -> writer + editor (`content/brain.mjs`) -> producer (`content/render.mjs`) or library agent (`content/library.mjs`) -> Krishil approves -> publisher (`content/publish.mjs`).

Voice and brand (also in `BRAND` inside `content/brain.mjs`):
- First person, simple English a 15-year-old understands, confident, no hype words, no fake numbers, no money promises.
- Only claim real builds: Kaapo, Kathaa, Ovrix agents, God View, KRISHIL edu hub shop autopilot, Saathi, 6-DOF robotic arm, AI waste segregator, Ruby.
- Every slide of a reel shares one colour tone. Every reel ends with one comment keyword.
- Never post without approval. Never put keys, tokens or passwords in code, commits or chat.

Local runs use `node --env-file=.env <script>` from the repo root. Outputs land in `content/queue/<date>/` and `studio/data/`.
