// Daily Red Bull editions scraper.
// Reads each country's product sitemap (one small file per country), opens only
// product pages that are new or changed, flags new editions, and posts them to
// Telegram. Safety checks stop a bad day on Red Bull's site from marking cans
// as discontinued.
//
// Env:
//   BASE_URL                default https://www.redbull.com (override for testing)
//   TELEGRAM_BOT_TOKEN      optional; alerts are skipped without it
//   TELEGRAM_CHAT_ID        optional; public channel, e.g. @your_channel
//   TELEGRAM_ADMIN_CHAT_ID  optional; private chat for the run's problems and gaps
//   ONLY_LOCALES            optional comma list, e.g. "us-en,jp-ja"
//   REPROCESS_ONLY          optional; skip the web, just re-clean existing data

const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');
const { classify, editionName } = require('./flavors');

const ROOT = path.join(__dirname, '..');
const BASE = (process.env.BASE_URL || 'https://www.redbull.com').replace(/\/$/, '');
const DELAY_MS = 1000;      // be polite: at most one page a second
const GRACE_DAYS = 2;       // a can must be missing this many days before it counts as gone
const MIN_SHARE = 0.5;      // a country suddenly listing under half its cans is treated as a site problem
const IMAGE_RETRY_DAYS = 7; // look again for missing images weekly
const UA = 'Mozilla/5.0 (compatible; redbull-editions-fan-tracker/0.1)';

const DATA_FILE = path.join(ROOT, 'data', 'editions.json');
const HIDDEN_FILE = path.join(ROOT, 'data', 'hidden.json');
const REPORT_FILE = path.join(ROOT, 'data', 'last-run.json');
const SITE_FILE = path.join(ROOT, 'docs', 'editions.json');

// Listing pages and per-can ingredient pages, not cans.
const isListingPage = (slug) => /-energy-drinks$|-ingredients(-list)?$|nutrition/.test(slug || '');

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
const daysAgo = (d) => Math.round((new Date(today) - new Date(d)) / 864e5);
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

async function getText(url) {
  for (let i = 1; i <= 3; i++) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': UA } });
      if (res.ok) return await res.text();
      if (res.status === 404) return null;
    } catch {}
    await sleep(2000 * i);
  }
  throw new Error(`could not fetch ${url}`);
}

// Every country site Red Bull lists, one locale per country.
async function discoverLocales(known) {
  const regionName = new Intl.DisplayNames(['en'], { type: 'region' });
  const byCode = {};
  for (const c of known) byCode[c.locale.split('-')[0]] = c;
  let listed = [];
  try {
    const xml = await getText(`${BASE}/pcs-sitemap.xml`);
    listed = [...(xml || '').matchAll(/<loc>[^<]*?\/([a-z]{2,3}-[a-z]{2})\/energydrink\/sitemap\.xml<\/loc>/g)].map((m) => m[1]);
  } catch {}
  for (const locale of listed) {
    const cc = locale.split('-')[0];
    if (['int', 'mea', 'eu', 'car'].includes(cc) || byCode[cc]) continue; // regional sites, or country already covered
    const sameCountry = listed.filter((l) => l.startsWith(cc + '-'));
    const pick = sameCountry.find((l) => l.endsWith('-en')) || sameCountry[0];
    let country = cc.toUpperCase();
    try { country = regionName.of(cc.toUpperCase()); } catch {}
    byCode[cc] = { locale: pick, country };
  }
  return Object.values(byCode);
}

// The product pages in one country's sitemap, with Red Bull's "last changed" date.
async function sitemapProducts(locale, disallows) {
  const xml = await getText(`${BASE}/${locale}/energydrink/sitemap.xml`);
  if (xml === null) return null;
  const out = new Map();
  for (const m of xml.matchAll(/<url>([\s\S]*?)<\/url>/g)) {
    const loc = (m[1].match(/<loc>([^<]+)<\/loc>/) || [])[1];
    if (!loc) continue;
    const u = new URL(loc.replace(/&amp;/g, '&'), BASE);
    const parts = u.pathname.replace(/\/$/, '').split('/');
    if (parts[1] !== locale || parts[2] !== 'energydrink' || parts[3] !== 'products' || parts.length !== 5) continue;
    if (isListingPage(parts[4]) || disallows.some((d) => u.pathname.startsWith(d))) continue;
    out.set(`${BASE}${u.pathname.replace(/\/$/, '')}`, (m[1].match(/<lastmod>([^<]+)<\/lastmod>/) || [])[1] || '');
  }
  return out;
}

// Page details. Plain download first; a real browser only when the page needs one.
let browser = null;
async function ensureBrowser() {
  if (browser) return browser;
  const load = () => require('playwright').chromium.launch();
  try { browser = await load(); }
  catch {
    console.log('Installing the browser (only needed for pages that require it)…');
    execSync('npx playwright install --with-deps chromium', { stdio: 'inherit' });
    browser = await load();
  }
  return browser;
}
const IMG_RE = /https?:(?:\/\/|%2F%2F)[^"'\s)\\<>]+?\.(?:png|jpe?g|webp)/gi;
function parseHtml(html) {
  const meta = (p) => (html.match(new RegExp(`<meta[^>]+(?:property|name)=["']${p}["'][^>]*content=["']([^"']*)`, 'i'))
    || html.match(new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]*(?:property|name)=["']${p}["']`, 'i')) || [])[1] || '';
  const decode = (t) => t.replace(/&amp;/g, '&').replace(/&#x27;|&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
  const h1 = decode(((html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i) || [])[1] || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim());
  const title = decode(meta('og:title') || ((html.match(/<title>([^<]*)/i) || [])[1] || ''));
  return { title, h1, image: decode(meta('og:image')), description: decode(meta('og:description')), images: [...new Set(html.match(IMG_RE) || [])] };
}
async function pageDetails(url) {
  try {
    const html = await getText(url);
    if (html) {
      const info = parseHtml(html);
      if ((info.h1 || info.title) && info.images.length) return { ...info, via: 'download' };
    }
  } catch {}
  const b = await ensureBrowser();
  const ctx = await b.newContext({ userAgent: UA });
  try {
    const page = await ctx.newPage();
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 });
    await page.waitForTimeout(2000);
    return { ...parseHtml(await page.content()), via: 'browser' };
  } finally { await ctx.close(); }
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


// One private message when something needs a human: site problems or new gaps.
async function sendAdminSummary(report, prev) {
  const token = process.env.TELEGRAM_BOT_TOKEN, chat = process.env.TELEGRAM_ADMIN_CHAT_ID;
  const was = (k) => new Set(((prev.gaps || {})[k]) || []);
  const fresh = (k) => (report.gaps[k] || []).filter((x) => !was(k).has(x));
  const lines = [];
  if (report.problems.length) lines.push('⚠️ Site problems (kept yesterday\'s data):', ...report.problems.map((p) => `• ${p}`));
  const nf = fresh('flavor_not_stated'); if (nf.length) lines.push('', '🔤 Flavor needs a name:', ...nf.slice(0, 10).map((x) => `• ${x}`));
  const ni = fresh('no_image'); if (ni.length) lines.push('', '🖼 No image found:', ...ni.slice(0, 10).map((x) => `• ${x}`));
  const up = fresh('possible_upcoming'); if (up.length) lines.push('', '👀 Pages with no name yet (possible upcoming cans):', ...up.map((x) => `• ${x}`));
  if (report.gaps.new_flavors.length) lines.push('', '🆕 New flavors on the site:', ...report.gaps.new_flavors.map((x) => `• ${x}`));
  if (!lines.length) return;
  while (lines[0] === '') lines.shift();
  const text = `Red Bull tracker, ${report.date}\n\n${lines.join('\n')}`.slice(0, 3900);
  console.log(text);
  if (!token || !chat) return;
  await tgFetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ chat_id: chat, text }),
  });
}

(async () => {
  const known = readJson(path.join(__dirname, 'countries.json'), []);
  const db = readJson(DATA_FILE, {});
  const hidden = new Set(readJson(HIDDEN_FILE, []));
  const prevReport = readJson(REPORT_FILE, {});
  const isBaseline = Object.keys(db).length === 0;
  const flavorsBefore = new Set(Object.values(db).map((e) => e.flavor).filter(Boolean));
  const report = { date: today, base: BASE, baseline: isBaseline, locales: {}, problems: [] };
  const newItems = [];

  let countries = [];
  if (!process.env.REPROCESS_ONLY) {
    countries = await discoverLocales(known);
    if (process.env.ONLY_LOCALES) {
      const only = process.env.ONLY_LOCALES.split(',').map((x) => x.trim());
      countries = countries.filter((c) => only.includes(c.locale));
    }
  }
  const disallows = countries.length ? await loadDisallows() : [];
  let fetchedTotal = 0;

  for (const c of countries) {
    const mine = Object.values(db).filter((e) => e.locale === c.locale);
    const activeBefore = mine.filter((e) => e.listed !== false).length;
    const newCountry = mine.length === 0;
    let products;
    try { products = await sitemapProducts(c.locale, disallows); }
    catch (e) { products = undefined; }

    // Safety: no sitemap, or far fewer cans than yesterday, is a site problem, not mass discontinuation.
    const tooFew = products && activeBefore > 0 && (products.size === 0 || (activeBefore >= 4 && products.size < Math.floor(activeBefore * MIN_SHARE)));
    if (!products || tooFew) {
      const why = products === undefined ? 'sitemap could not be downloaded'
        : products === null ? 'no product sitemap'
        : `only ${products.size} cans listed, was ${activeBefore}`;
      if (activeBefore > 0 || products === undefined) report.problems.push(`${c.country} (${c.locale}): ${why}; kept yesterday's data`);
      for (const e of mine) if (e.listed !== false) e.last_seen = today; // carry forward
      report.locales[c.locale] = { skipped: why };
      console.log(`× ${c.locale} (${c.country}): ${why}`);
      continue;
    }

    let fetched = 0, viaBrowser = 0; const errors = [];
    for (const [url, lastmod] of products) {
      const prev = db[url];
      const needs = !prev || !prev.name
        || (lastmod && prev.lastmod && lastmod !== prev.lastmod)
        || (!prev.image && daysAgo(prev.checked || '2000-01-01') >= IMAGE_RETRY_DAYS);
      let e = prev ? { ...prev } : { url, locale: c.locale, country: c.country, slug: url.split('/').pop(), first_seen: today };
      if (needs) {
        try {
          const info = await pageDetails(url);
          Object.assign(e, {
            name: cleanName(info.h1 || info.title) || e.name,
            image: pickImage(e.slug, info.image, info.images) || e.image || '',
            description: info.description || e.description,
            checked: today,
          });
          fetched++; if (info.via === 'browser') viaBrowser++;
        } catch (err) { errors.push(`${e.slug}: ${err.message.split('\n')[0]}`); if (!prev) continue; }
        await sleep(DELAY_MS);
      }
      Object.assign(e, { lastmod: lastmod || e.lastmod || '', last_seen: today, listed: true, country: c.country });
      // A page counts as new the first day it has a name (Red Bull sometimes publishes empty pages ahead of a launch).
      if (e.name && !(prev && prev.name)) {
        if (isBaseline || newCountry || (prev && prev.baseline)) e.baseline = true;
        else if (!hidden.has(url)) newItems.push(e);
      } else if (!e.name && !prev && (isBaseline || newCountry)) e.baseline = true;
      db[url] = e;
    }
    // Cans missing from today's sitemap: gone only after the grace period.
    for (const e of mine) if (!products.has(e.url)) e.listed = daysAgo(e.last_seen) <= GRACE_DAYS;
    fetchedTotal += fetched;
    report.locales[c.locale] = { country: c.country, products: products.size, opened: fetched, via_browser: viaBrowser, errors: errors.slice(0, 5) };
    console.log(`✓ ${c.locale} (${c.country}): ${products.size} cans, opened ${fetched}${errors.length ? `, ${errors.length} errors` : ''}`);
  }
  if (browser) await browser.close();

  // Clean every entry: drop listing pages, re-clean names, attach flavor.
  for (const [u, e] of Object.entries(db)) {
    if (isListingPage(e.slug)) { delete db[u]; continue; }
    e.name = cleanName(e.name); e.name_en = englishFromSlug(e.slug);
    Object.assign(e, classify(e), { edition: editionName(e.slug) });
    if (e.listed === undefined) e.listed = true;
  }

  // Gaps worth a human look.
  const all = Object.values(db).filter((e) => !hidden.has(e.url) && e.name);
  report.gaps = {
    possible_upcoming: Object.values(db).filter((e) => !e.name && e.listed).map((e) => `${e.country}: ${e.url}`),
    flavor_not_stated: all.filter((e) => /not stated/.test(e.flavor)).map((e) => `${e.country}: ${e.name}`),
    no_image: all.filter((e) => e.listed && !e.image).map((e) => `${e.country}: ${e.name}`),
    new_flavors: [...new Set(all.map((e) => e.flavor))].filter((f) => flavorsBefore.size && !flavorsBefore.has(f)),
  };
  report.opened_pages = fetchedTotal;
  report.new = newItems.map((e) => e.url);

  writeJson(DATA_FILE, db);
  if (!process.env.REPROCESS_ONLY) writeJson(REPORT_FILE, report);
  writeJson(SITE_FILE, all);

  console.log(`Opened ${fetchedTotal} pages. New editions: ${newItems.length}. Problems: ${report.problems.length}.`);
  if (process.env.REPROCESS_ONLY) return;
  await sendTelegram(newItems);
  await sendAdminSummary(report, prevReport);
})().catch((e) => { console.error(e); process.exit(1); });
