// Daily Red Bull editions scraper.
// Visits each country's Red Bull "energydrink" section, records every product
// page it finds, flags pages it has never seen before as new, and (optionally)
// posts the new ones to a Telegram channel.
//
// Env:
//   BASE_URL              default https://www.redbull.com (override for testing)
//   TELEGRAM_BOT_TOKEN    optional; alerts are skipped without it
//   TELEGRAM_CHAT_ID      optional; e.g. @your_channel
//   ONLY_LOCALES          optional comma list, e.g. "us-en,jp-ja"
//   MAX_PAGES_PER_LOCALE  default 40

const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { classify, editionName } = require('./flavors');

const ROOT = path.join(__dirname, '..');
const BASE = (process.env.BASE_URL || 'https://www.redbull.com').replace(/\/$/, '');
const MAX_PAGES = Number(process.env.MAX_PAGES_PER_LOCALE || 40);
const DELAY_MS = 1500; // be polite: one request every 1.5 s
const UA = 'Mozilla/5.0 (compatible; redbull-editions-fan-tracker/0.1)';

const DATA_FILE = path.join(ROOT, 'data', 'editions.json');
const HIDDEN_FILE = path.join(ROOT, 'data', 'hidden.json');
const REPORT_FILE = path.join(ROOT, 'data', 'last-run.json');
const SITE_FILE = path.join(ROOT, 'docs', 'editions.json');

// Listing/category pages, not individual cans.
const isListingPage = (slug) => /-energy-drinks$/.test(slug || '');

// "Red Bull Amber Edition | Strawberry-Apricot | Energy Drink" -> "Red Bull Amber Edition – Strawberry-Apricot"
function cleanName(raw) {
  const junk = /^(energy ?drink.*|red bull|エナジードリンク|.*wiiings.*)$/i;
  const parts = String(raw || '').split(/\s*[|｜]\s*/).map((x) => x.trim()).filter((x) => x && !junk.test(x));
  return (parts.join(' – ') || String(raw || '').trim())
    .replace(/:\s*(energy drink.*|wiiings.*|red bull.*)$/i, '')
    .replace(/\s*energy drink\*?\s*(without sugar)?$/i, (m, ns) => (ns ? ' (sugarfree)' : ''))
    .trim();
}

// "red-bull-muscat-edition-sugarfree" -> "Muscat Edition Sugarfree"
const englishFromSlug = (slug) => String(slug || '').replace(/^red-bull-?/, '').split('-').filter(Boolean)
  .map((w) => w[0].toUpperCase() + w.slice(1)).join(' ') || 'Original';

// Choose the image that actually shows this edition. Red Bull's share image
// (og:image) is often one generic picture, so match on the file name instead:
// "red-bull-peach-edition" -> look for "peach-edition" in the image URL.
const isSugarfree = (s) => /(^|[_\/-])sf[-_]|sugarfree|sugar-free|zero/i.test(s);
function pickImage(slug, ogImage, candidates) {
  // Flavor words from the slug: "red-bull-sea-blue-edition" -> ["sea", "blue"].
  const wantSf = isSugarfree(slug);
  let words = String(slug || '').replace(/^red-bull-?/, '').split('-')
    .filter((w) => w && !['edition', 'sugarfree', 'the'].includes(w));
  if (!words.length) words = wantSf ? ['sugarfree'] : ['energy', 'drink'];
  const needed = Math.ceil(words.length / 2);
  let best = null, bestScore = 0;
  for (const raw of new Set([ogImage, ...candidates].filter(Boolean))) {
    const url = raw.replace(/%2F/gi, '/').replace(/%3A/gi, ':');
    const file = decodeURIComponent(url.split('/').pop() || '').toLowerCase();
    const hits = words.filter((w) => file.includes(w.toLowerCase())).length;
    if (hits < needed) continue;                                 // must name this edition
    let score = 10 + hits * 5;
    if (isSugarfree(file) !== wantSf) score -= 12;               // regular vs sugarfree can
    if (/closed_front|_250ml_/.test(file)) score += 3;           // a clean can shot
    if (/\/m\/|c_scale/.test(raw)) score += 1;                  // already resized
    if (score > bestScore) { best = raw; bestScore = score; }
  }
  if (!best) return '';
  // Direct Storyblok files can be huge: ask their image service for a 400px-tall version.
  if (/^https:\/\/a\.storyblok\.com\/.*\.(png|jpe?g|webp)$/i.test(best)) best += '/m/0x400';
  return best;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const today = new Date().toISOString().slice(0, 10);
const readJson = (f, fallback) => (fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : fallback);
const writeJson = (f, v) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(v, null, 2) + '\n'); };

// Minimal robots.txt check for "User-agent: *".
async function loadDisallows() {
  try {
    const res = await fetch(`${BASE}/robots.txt`, { headers: { 'User-Agent': UA } });
    if (!res.ok) return [];
    const rules = [];
    let applies = false;
    for (const raw of (await res.text()).split('\n')) {
      const line = raw.split('#')[0].trim();
      const [k, ...rest] = line.split(':');
      const v = rest.join(':').trim();
      if (/^user-agent$/i.test(k)) applies = v === '*';
      else if (applies && /^disallow$/i.test(k) && v) rules.push(v);
    }
    return rules;
  } catch { return []; }
}

function cleanUrl(href) {
  const u = new URL(href, BASE);
  u.hash = ''; u.search = '';
  return u.toString().replace(/\/$/, '');
}

async function scrapePage(page, url) {
  const res = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 });
  await page.waitForTimeout(2000); // let client-side content render
  const status = res ? res.status() : 0;
  const info = await page.evaluate(() => {
    const meta = (p) => document.querySelector(`meta[property="${p}"], meta[name="${p}"]`)?.content || '';
    const h1 = document.querySelector('h1')?.textContent?.trim() || '';
    const links = [...document.querySelectorAll('a[href]')].map((a) => {
      const img = a.querySelector('img');
      return {
        href: a.href,
        text: (a.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 120),
        img: img ? (img.currentSrc || img.src || '') : '',
        alt: img ? (img.alt || '') : '',
      };
    });
    // Every image URL anywhere in the page (img tags, srcsets, embedded JSON).
    const html = document.documentElement.outerHTML;
    const images = [...new Set(html.match(/https?:(?:\/\/|%2F%2F)[^"'\s)\\<>]+?\.(?:png|jpe?g|webp)/gi) || [])];
    return { title: meta('og:title') || document.title, h1, image: meta('og:image'), description: meta('og:description'), links, images };
  });
  return { status, finalUrl: page.url(), ...info };
}

async function crawlLocale(browser, { locale, country }, disallows) {
  const prefix = `/${locale}/energydrink`;
  const start = `${BASE}${prefix}`;
  const context = await browser.newContext({ userAgent: UA, locale: locale.replace(/-.*/, '') });
  const page = await context.newPage();
  const queue = [start];
  const seen = new Set();
  const found = new Map(); // url -> entry
  const cardHints = new Map(); // url -> {name, image} from listing cards
  let visited = 0; const errors = [];

  while (queue.length && visited < MAX_PAGES) {
    const url = queue.shift();
    if (seen.has(url)) continue;
    seen.add(url);
    const p = new URL(url).pathname;
    if (disallows.some((d) => p.startsWith(d))) { errors.push(`robots disallow: ${p}`); continue; }
    try {
      const info = await scrapePage(page, url);
      visited++;
      if (info.status >= 400) { errors.push(`${info.status} ${url}`); await sleep(DELAY_MS); continue; }
      const finalPath = new URL(info.finalUrl).pathname;
      // Redirected out of this locale (e.g. country has no site): stop here.
      if (!finalPath.startsWith(`/${locale}/`)) { errors.push(`redirected to ${finalPath}`); break; }

      for (const l of info.links) {
        let lu; try { lu = cleanUrl(l.href); } catch { continue; }
        const lp = new URL(lu).pathname;
        if (!lu.startsWith(BASE) || !lp.startsWith(prefix)) continue;
        if (!seen.has(lu)) queue.push(lu);
        if ((l.img || l.alt) && !cardHints.has(lu)) cardHints.set(lu, { name: l.alt || l.text, image: l.img });
      }
      const slug = finalPath.split('/').filter(Boolean).pop();
      if (finalPath.replace(/\/$/, '') !== prefix && !isListingPage(slug)) {
        const key = cleanUrl(info.finalUrl);
        found.set(key, {
          url: key, locale, country,
          slug,
          name: cleanName(info.h1 || info.title),
          name_en: englishFromSlug(slug),
          image: pickImage(slug, info.image, [...info.images, cardHints.get(cleanUrl(info.finalUrl))?.image || '']),
          description: info.description,
        });
      }
    } catch (e) {
      errors.push(`${url}: ${e.message.split('\n')[0]}`);
    }
    await sleep(DELAY_MS);
  }
  // Prefer the image/name shown on listing cards when the page itself lacks them.
  for (const [u, e] of found) {
    const h = cardHints.get(u);
    if (h && !e.name && h.name) e.name = h.name;
  }
  await context.close();
  return { entries: [...found.values()], visited, errors };
}

// Telegram's API sometimes times out from GitHub's servers: retry a few times.
async function tgFetch(url, opts) {
  for (let i = 1; ; i++) {
    try { return await fetch(url, opts); }
    catch (e) { if (i >= 4) throw e; console.error(`Telegram connect failed (try ${i}), retrying…`); await new Promise((r) => setTimeout(r, 3000 * i)); }
  }
}

async function sendTelegram(items) {
  const token = process.env.TELEGRAM_BOT_TOKEN, chat = process.env.TELEGRAM_CHAT_ID;
  if (!token || !chat || !items.length) return;
  const api = `https://api.telegram.org/bot${token}`;
  for (const e of items.slice(0, 20)) {
    const english = e.name_en && !/^[\x00-\x7F]*$/.test(e.name) ? `\n🇬🇧 ${e.name_en}` : '';
    const caption = `🆕 New Red Bull edition spotted\n${e.name}${english}\n📍 ${e.country}\n${e.url}`;
    const body = e.image
      ? { method: 'sendPhoto', payload: { chat_id: chat, photo: e.image, caption } }
      : { method: 'sendMessage', payload: { chat_id: chat, text: caption } };
    const res = await tgFetch(`${api}/${body.method}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body.payload),
    });
    if (!res.ok) console.error('Telegram error', res.status, (await res.text()).slice(0, 200));
    await sleep(1100);
  }
  if (items.length > 20) {
    await tgFetch(`${api}/sendMessage`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chat, text: `…and ${items.length - 20} more new editions today.` }),
    });
  }
}

(async () => {
  let countries = readJson(path.join(__dirname, 'countries.json'), []);
  if (process.env.ONLY_LOCALES) {
    const only = process.env.ONLY_LOCALES.split(',').map((s) => s.trim());
    countries = countries.filter((c) => only.includes(c.locale));
  }
  const db = readJson(DATA_FILE, {});
  const hidden = new Set(readJson(HIDDEN_FILE, []));
  const isBaseline = Object.keys(db).length === 0;
  const disallows = await loadDisallows();
  const browser = process.env.REPROCESS_ONLY ? null : await chromium.launch();
  const report = { date: today, base: BASE, baseline: isBaseline, locales: {} };
  const newItems = [];

  for (const c of process.env.REPROCESS_ONLY ? [] : countries) {
    console.log(`→ ${c.locale} (${c.country})`);
    const r = await crawlLocale(browser, c, disallows);
    report.locales[c.locale] = { visited: r.visited, found: r.entries.length, errors: r.errors.slice(0, 10) };
    for (const e of r.entries) {
      const prev = db[e.url];
      if (!prev) {
        db[e.url] = { ...e, first_seen: today, last_seen: today };
        if (!hidden.has(e.url)) newItems.push(db[e.url]);
      } else {
        db[e.url] = { ...prev, ...e, first_seen: prev.first_seen, last_seen: today };
      }
    }
    console.log(`  visited ${r.visited}, found ${r.entries.length}, errors ${r.errors.length}`);
  }
  if (browser) await browser.close();

  // Clean up older entries too: drop listing pages, re-clean names.
  for (const [u, e] of Object.entries(db)) {
    if (isListingPage(e.slug)) { delete db[u]; continue; }
    e.name = cleanName(e.name); e.name_en = englishFromSlug(e.slug);
    Object.assign(e, classify(e), { edition: editionName(e.slug) });
  }

  report.new = newItems.map((e) => e.url);
  writeJson(DATA_FILE, db);
  if (!process.env.REPROCESS_ONLY) writeJson(REPORT_FILE, report);
  writeJson(SITE_FILE, Object.values(db).filter((e) => !hidden.has(e.url)));

  console.log(`New editions: ${newItems.length}${isBaseline ? ' (baseline run, no alerts sent)' : ''}`);
  if (!isBaseline) await sendTelegram(newItems);
})().catch((e) => { console.error(e); process.exit(1); });
