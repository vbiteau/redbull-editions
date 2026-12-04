# Red Bull Editions of the World

A fan-made tracker of every Red Bull edition and flavor, country by country.

- **Daily scraper** (`scraper/scrape.js`): a GitHub Action visits each country's Red Bull site once a day, politely (one page every 1.5 s, respects robots.txt), and records every edition it finds in `data/editions.json`.
- **New-edition alerts**: anything not seen before is flagged as new and, if configured, posted to a Telegram channel.
- **Website** (`docs/`): a searchable page of all editions, served by GitHub Pages.

> Fan project. Not affiliated with, endorsed by or sponsored by Red Bull GmbH.

## Files

| Path | What it is |
|---|---|
| `scraper/countries.json` | Countries and Red Bull site locales to check |
| `data/editions.json` | Every edition found, with first/last seen dates |
| `data/hidden.json` | URLs to hide from the site and alerts (non-can pages) |
| `data/last-run.json` | Report of the latest run: pages visited, errors |
| `docs/index.html` | The website |

## Setup

1. **Run it once:** Actions tab → *Daily Red Bull scrape* → *Run workflow*. Optionally enter `us-en,jp-ja` to test two countries first.
2. **Website:** Settings → Pages → Source *Deploy from a branch*, branch `main`, folder `/docs`.
3. **Telegram alerts (optional):** create a bot with @BotFather and a channel, add the bot as channel admin, then add repository secrets `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID` (e.g. `@your_channel`).

The first full run is a baseline: it records everything and sends no alerts. Later runs alert only on new editions.
