# Submission checklist — Solana Perps and Prediction Markets Hackathon

Source: https://hackathons.solana.com/hackathons/perps-and-prediction-markets
(read Dec 3, 2026; page text verified, not from memory).

## The hackathon

- **Name:** Perps and Prediction Markets (Solana Foundation)
- **Build window:** Dec 1–8, 2026
- **Submissions close:** Tuesday Dec 8, 2026, 4:00pm ET
  (= Dec 9, 05:00 Beijing)
- **Judging:** through Dec 15, 2026; winners announced on the hackathon page
- **Main track:** $50,000 — 1st $9,900 · 2nd $9,000 · 3rd $8,500 ·
  4th $8,000 · 5th $7,500 · 6th $7,100 (Solana Foundation)
- **Sponsor bounty:** PREDICT Spark $1,000 — best use of the $PREDICT
  pm-AMM (an *investment* in the winning project, not a grant, plus support
  raising up to $25,000 on Backable). **Not pursued by this entry** — see note.
- **Free infra (not judged):** OrbitFlare Developer RPC free 1 week;
  Helius Developer plan free 1 month. Not claimed (public endpoints suffice).
- **Judges (main track):** World, Phoenix, Solflare.
- **Judging question:** "Could this be a real product that people will
  actually use?" — real user + problem, working end-to-end demo, reason it
  belongs on Solana, quality of execution.

## What to submit (from the page)

- [ ] **Register** on hackathons.solana.com, then **Submit Project**
      before the deadline. Sign-in is wallet or Google.
- [ ] Include **at least one link: GitHub, live demo, or video**.
      (A video is not strictly required by the page — one link suffices —
      but a short demo video strengthens the entry; see remaining steps.)
- [ ] Invite teammates from the submit form (solo entry: none).
- [ ] Edits allowed until submissions close.
- [ ] Eligibility: individuals and teams, one submission per team.
      Work must be built during the hackathon (this entry was built
      Dec 3, 2026, inside the window). Open-source components fine if
      disclosed — this repo has zero dependencies; the only external
      service is CoinGecko's public price API.

## This entry — LiqGuard

- Product: Solana perps risk terminal (paper trading on live prices).
- Repo contents: `index.html`, `styles.css`, `app.js`, `risk.js`,
  `tests/math.test.mjs`, `README.md`, `LICENSE`, `package.json`.
- Verified: 19/19 risk-math unit tests pass (`npm test`); live CoinGecko
  prices confirmed reachable; app serves over plain HTTP with no build step.

## Remaining steps (for the parent agent / user)

1. **Create the public GitHub repo** (suggested name: `liqguard`) and push
   this directory. NOTE: GitHub web upload is currently stalling
   system-wide ("Processing your files…"); use CLI git push with a
   user-provided token (already in progress with the parent agent).
2. **Record a short demo video** (≤3 min): open the terminal, show the live
   feed, open a leveraged paper position, show the liquidation preview,
   size a trade with the calculator, close with PnL. Video generation is
   unavailable on this account — record a real screen capture instead.
3. **Deploy a live demo URL** (optional but recommended — GitHub Pages
   serves this repo as-is, no build step).
4. **Register + submit** on hackathons.solana.com before Dec 9, 05:00 Beijing:
   project name "LiqGuard", repo link, demo link/video, short description
   (see README). Registration needs a wallet or Google sign-in — the user
   does this step himself or approves it.
5. If a prize lands, winners are contacted through the site about payout.

## Note on the PREDICT $1,000 bounty (not pursued)

The bounty requires building on the $PREDICT pm-AMM as a core part of the
product. The pm-AMM builder-kit doc fetched during research did not pass a
safety check, so its download/install steps were not followed and the entry
was built by other means (the perps risk terminal above, which is also one
of the two scopes the assignment explicitly allowed). The pm-AMM route
remains open for a follow-up if the parent agent wants to weigh it
separately — it would need the SDK integration, a devnet market, and
real on-chain traction, which the bounty weights most heavily.
