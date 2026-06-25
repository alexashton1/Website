# Steamer — daily UK racing price board

A small, mostly-automated site: every morning it shows today's UK racing,
the best price on each horse across the major bookmakers, and a scrolling
ticker of the day's biggest steamers (shortening) and drifters (lengthening).

It makes no predictions and gives no tips — it just shows what the market
is already saying, side by side. That's deliberate: it's more honest than
a tipster page, it's the proven business model behind sites like
Oddschecker, and it keeps you on solid ground (you're not selling betting
advice, you're publishing a price comparison).

**Revenue comes from bookmaker affiliate links** — when someone opens an
account through your link, you earn a commission (typically CPA or a
rev-share of net losses, 20–50% depending on the deal).

## Features

- **Find a bet** — filters today's full card by course, grade, price range,
  movement (steamer/drifter/steady), watched trainers, or your own tracked
  horses. Helps people narrow down to what they're actually looking for —
  still no predictions, just filtering.
- **My trainer watchlist** — anyone can add any trainer name they want to
  keep an eye on. Stored only in their own browser (localStorage) — the
  site itself never publishes a list of names or makes any claim about
  anyone. Matching runners get a star and a highlighted row.
- **My horse tracker** — account-based (see below). Track any horse, from
  anywhere, and get emailed when it's declared to run in a racecard the
  site has loaded.
- **Interesting today** — runners with little or no form shown, paired
  with a genuine class or distance change (`notable_change` in the data).
  Pattern-based, not name-based.
- **Trainer trends worth knowing** — a short, sourced list of specific
  course/meeting scenarios with real sample sizes and citations, each with
  a one-click "add to watchlist." Deliberately not a blanket trainer
  rating — see the note further down.

## Architecture

Everything still runs on the same free stack, just with one addition:

- **Frontend**: a single static `index.html` — no build step. Hosted on
  GitHub Pages, same as your other projects.
- **Daily data**: a GitHub Action (`update-board.yml`) refreshes
  `data/data.json` every morning and commits it.
- **Accounts + horse tracker**: [Supabase](https://supabase.com) (Postgres
  + Auth). The frontend talks to Supabase directly from the browser using
  its public anon key — that's normal and safe, because Row Level Security
  (`supabase-schema.sql`) means each visitor can only ever see or edit
  their *own* tracked horses.
- **Notifications**: the same GitHub Action also runs
  `check-tracked-horses.js`, which compares everyone's tracked horses
  against today's racecard and emails matches via
  [Resend](https://resend.com). This script uses Supabase's *service role*
  key, which bypasses Row Level Security — it only ever runs inside GitHub
  Actions, never in the browser.

No server to manage, no monthly hosting bill. Both Supabase and Resend
have permanent free tiers that are more than enough to start (see the
go-live section).

A note on "every horse from across the globe": the tracker accepts any
horse name from anywhere — there's no fixed list to maintain. What
actually gets matched depends on which racecard feeds are wired into
`fetch-data.js`. Right now that's UK & Ireland. Add a US, Australian, or
other regional feed later the same way, and matching widens automatically
— the tracker code itself doesn't change.

---

## Part 1: this week's checklist (the racing data side)

1. **Deploy it** — push this folder to a repo, enable GitHub Pages
   (Settings → Pages → Deploy from branch → main → /root). Live in demo
   mode immediately.

2. **Get a real data feed** — sign up for [The Racing API](https://www.theracingapi.com/)
   (free tier exists, paid tiers add multi-bookmaker odds) or a Betfair
   Exchange API dev key. Add `RACING_API_USER` / `RACING_API_PASS` as repo
   secrets.

3. **Wire up the real response shape** — map the real API response into
   `transformToSchema()` in `scripts/fetch-data.js`. `trainer`, `runs`,
   `form` should come straight from racecard data. `notable_change` needs
   a small rule of your own (e.g. "0 runs, or last run 60+ days ago, and
   class/trip has changed").

4. **Apply to bookmaker affiliate programs** — bet365, Sky Bet, William
   Hill, Paddy Power, Betfair are the obvious first set. Once approved,
   swap the `#REPLACE_WITH_AFFILIATE_LINK_*` placeholders in `index.html`.

5. **Leave the responsible-gambling footer alone** (or strengthen it) — UK
   ad/affiliate rules (ASA, Gambling Commission) expect 18+/safer-gambling
   messaging on anything promoting betting operators.

## Part 2: accounts + horse tracker setup

6. **Create a Supabase project** — [supabase.com](https://supabase.com) →
   New project (free tier). Note down, from Settings → API:
   - Project URL
   - `anon` public key
   - `service_role` key (keep this one secret — never put it in
     `index.html` or any frontend code)

7. **Run the schema** — open the SQL Editor in your Supabase project,
   paste in `supabase-schema.sql`, run it. This creates the
   `tracked_horses` and `notifications_sent` tables with Row Level
   Security already configured.

8. **Configure email auth** — Supabase → Authentication → Providers →
   Email should already be on by default with magic-link sign-in, which
   is what `index.html` uses (no passwords to manage). Under
   Authentication → URL Configuration, add your live site URL (e.g.
   `https://yourname.github.io/steamer/`) to the redirect allow-list, or
   magic links won't return users to the right place.

9. **Drop your Supabase URL/key into the frontend** — in `index.html`,
   find:
   ```js
   const SUPABASE_URL = "REPLACE_WITH_SUPABASE_URL";
   const SUPABASE_ANON_KEY = "REPLACE_WITH_SUPABASE_ANON_KEY";
   ```
   and fill in your Project URL and anon key (the anon key is safe to
   expose publicly — that's what it's designed for).

10. **Set up Resend for notification emails** — [resend.com](https://resend.com) →
    sign up free → Domains → add and verify the domain you'll send from
    (you'll add a few DNS records — SPF/DKIM — at your domain registrar;
    verification usually takes minutes to a couple of hours). Create an
    API key.

11. **Add the remaining GitHub secrets** (Settings → Secrets and variables
    → Actions):
    - `SUPABASE_URL`
    - `SUPABASE_SERVICE_ROLE_KEY`
    - `RESEND_API_KEY`
    - `NOTIFY_FROM_EMAIL` — e.g. `Steamer <alerts@yourdomain.com>`, must be
      on the domain you just verified in Resend

12. **Test it end-to-end** — sign in on the live site with your own email,
    track a horse you know is running soon (or temporarily add a demo
    runner's name from `data/data.json` to test matching), then either
    wait for the next scheduled run or trigger it manually from the
    Actions tab (`update-board.yml` → Run workflow). Confirm you get the
    email.

### Why the free tiers hold up here

- **Supabase free**: 500MB database, 50,000 monthly active users, free
  Auth. The one catch is projects pause after 7 days with no API activity
  — but your daily GitHub Action already calls Supabase every morning, so
  this never triggers in practice.
- **Resend free**: 3,000 emails/month, 100/day, one verified domain. For a
  horse-tracking feature at early-stage traffic, this is comfortable
  headroom; you'll know well before you need to upgrade.

(Both providers' pricing pages are the source of truth if either changes
— worth a quick check before you launch, since free-tier terms do shift.)

---

## Going live: full checklist

**Domain & hosting**
- GitHub Pages works fine as-is at `yourname.github.io/steamer`, or add a
  custom domain: Settings → Pages → add your domain, then create the DNS
  records GitHub's docs currently specify at your registrar. HTTPS is
  automatic once DNS propagates.
- If you use a custom domain, make sure it's also added to Supabase's
  redirect allow-list (step 8 above) — the frontend already reads
  `window.location.href` dynamically, so no code change is needed, just
  the Supabase config.

**Legal & compliance (UK-specific, since this promotes betting operators)**
- **Privacy policy** — you're now collecting email addresses and tracked
  horse names tied to an account. A simple, honest privacy page covering
  what you collect (email, tracked horses), why (sending the notification
  you asked for), and how to delete your account/data is a baseline
  requirement, not a nice-to-have, once real people are signing up.
- **Terms of use** — basic terms covering "this is a price comparison
  tool, not financial or betting advice."
- **18+ / responsible gambling messaging** — already in the footer; keep
  it visible.
- **ASA / CAP code compliance** — if you ever promote bookmaker offers
  more actively (social posts, paid ads), the ASA's gambling advertising
  rules apply; the comparison-table format here is the lower-risk end of
  that spectrum, but it's worth a skim of the current CAP code before any
  paid promotion.
- **Unsubscribe / account deletion** — give users a way to delete their
  account and tracked horses (a manual "email me to delete" is fine at
  this scale; Supabase makes this trivial to do via the dashboard in the
  meantime).
- **Cookies** — `localStorage` for the trainer watchlist and Supabase's
  auth session technically count as similar technologies under UK PECR;
  a short cookie/storage notice is good practice.

**Final pre-launch test pass**
- Sign up with a fresh email, confirm the magic link works end to end
- Add and remove a tracked horse; confirm it persists across a refresh
- Add and remove a trainer on the watchlist; confirm it's per-browser
- Run "Find a bet" with a few filter combinations
- Manually trigger the GitHub Action once and check the commit + (once
  configured) a real notification email arrives
- Check the site on mobile — the layout is responsive, but always worth
  eyeballing on a real phone before sharing the link

**After that** — it runs itself. The Action fires every morning, the data
refreshes, GitHub Pages serves the update, and email notifications go out
for any tracked-horse matches. You don't need to touch it again unless
you're extending it.

---

## Honest expectations

This is a slow-build asset, not a fast one. The mechanics are solid, but
income depends on people finding the page — there's no traffic plan
bundled in here. Sharing it where racing punters already hang out is the
cheapest way to find out if it gets pickup before investing more time.

## One thing worth keeping in mind

Keep this clearly separate from RAS's own data, feeds, or anything
resembling their commercial product — it's built entirely on independent,
publicly available racing-odds data sources, which is what keeps it a
clean personal side project rather than a conflict with your day job.

## Ideas for later (don't build these yet)

- A "best price vs SP" running tally, proving historically how much extra
  return shopping the board would have made.
- Auto-post the steamers/drifters ticker to X or a Telegram channel each
  morning.
- Extend racecard coverage to Irish, then other regions — the tracker
  will pick up matches automatically once a region's feed is wired in.
- Push notifications / SMS as an alternative to email for tracked horses.
