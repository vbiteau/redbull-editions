# Red Bull Editions of the World

A fan-made tracker of every Red Bull edition and flavor, country by country.

- **Daily scraper** (`scraper/scrape.js`): once a day a GitHub Action reads each country's Red Bull product sitemap (every country Red Bull lists) and opens only pages that are new or changed. It respects robots.txt and opens at most one page a second.
- **Safety checks**: if a country's sitemap fails, comes back empty, or suddenly lists under half its cans, yesterday's data is kept. A can is marked "no longer listed" only after it has been missing for more than two days.
- **New-edition alerts**: new cans are posted to a Telegram channel. Countries added for the first time are a baseline and send no alerts.
- **Problem reports**: site problems, cans with no flavor or image, and nameless pages (possibly upcoming cans) go to a private Telegram chat and appear on each run's summary page in the Actions tab.
- **Weekly launch dates** (`scraper/launches.js`): reads Red Bull's own launch articles for publish dates and "available from" dates, saved in `data/launches.json`.
- **Website** (`docs/`): a searchable page of all editions, served by GitHub Pages.
- **Add a can**: Issues → New issue → *Add a can* (works from a phone).

> Fan project. Not affiliated with, endorsed by or sponsored by Red Bull GmbH.

## Files

| Path | What it is |
|---|---|
| `scraper/countries.json` | Countries and Red Bull site locales to check |
| `data/editions.json` | Every edition found, with first/last seen dates |
| `data/hidden.json` | URLs to hide from the site and alerts (non-can pages) |
| `data/last-run.json` | Report of the latest run: problems, gaps, new cans |
| `data/launches.json` | Red Bull launch articles with dates, per country |
| `docs/archive.json` | Past, seasonal and promotional cans, with sources |
| `docs/index.html` | The website |

## Setup

1. **Run it once:** Actions tab → *Daily Red Bull scrape* → *Run workflow*. Optionally enter `us-en,jp-ja` to test two countries first.
2. **Website:** Settings → Pages → Source *Deploy from a branch*, branch `main`, folder `/docs`.
3. **Telegram alerts (optional):** create a bot with @BotFather and a channel, add the bot as channel admin, then add repository secrets `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID` (e.g. `@your_channel`).
4. **Private problem reports (optional):** in Telegram, message @userinfobot to get your numeric ID, add it as the secret `TELEGRAM_ADMIN_CHAT_ID`, then send your own bot any message once (bots can only message people who have messaged them first).

The first full run is a baseline: it records everything and sends no alerts. Later runs alert only on new editions.
