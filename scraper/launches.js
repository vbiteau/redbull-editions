// Weekly: find Red Bull's own launch articles for drink editions in every
// country, and record when each was published and any "available from" date.
// Incremental: articles already read are skipped unless Red Bull changed them,
// and each run reads at most MAX_ARTICLES new ones (the backlog fills over a few weeks).
// Output: data/launches.json and docs/launches.json

const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { classify, flavorIn } = require('./flavors');

const ROOT = path.join(__dirname, '..');
const UA = 'Mozilla/5.0 (compatible; redbull-editions-fan-tracker/0.1)';
const OUT = [path.join(ROOT, 'data', 'launches.json'), path.join(ROOT, 'docs', 'launches.json')];
const MAX_ARTICLES = Number(process.env.MAX_ARTICLES || 300);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const regionName = new Intl.DisplayNames(['en'], { type: 'region' });
const countryOf = (locale) => {
  const cc = locale.split('-')[0].toUpperCase();
  try { return ({ INT: 'International', EU: 'Europe', MEA: 'Middle East & Africa', CAR: 'Caribbean' })[cc] || regionName.of(cc); } catch { return cc; }
};

// Article URLs about the drink, not video games, events or expeditions.
const DRINK = /(red-?bull[a-z0-9-]*-(edition|edicion|edicao|editie|edycja|edice|edizione|kiadas)|(winter|summer|spring|autumn|fall|festive|limited)-edition[a-z0-9-]*(red-?bull|flavou?r|can|dose|lata)|limited-edition-red-bull-can|red-bull-editions?-)/i;
const NOT_DRINK = /\/events?\/|game|definitive|champion|complete-edition|arcade|review|tips|guide|expedition|rampage|gopro|konsol|console|remake|xbox|playstation|founders|aston-martin|racing|mocktail|mokteil|cocktail|coctel|recipe|receta|rezept|athlete|video|festival|holy-ride|crash|batalla|symphonic|x-alps|dance-your-style|bc-one|flugtag|soapbox|campeon|torneo|tournament/i;

async function candidateUrls() {
  const urls = new Map();
  for (let i = 0; i < 40; i++) {
    const res = await fetch(`https://www.redbull.com/v3/sitemap/rbcom/sitemap-${i}.xml`, { headers: { 'User-Agent': UA } });
    if (!res.ok) break;
    const xml = await res.text();
    for (const m of xml.matchAll(/<url>([\s\S]*?)<\/url>/g)) {
      const loc = (m[1].match(/<loc>([^<]+)/) || [])[1] || '';
      const slug = loc.split('/').pop() || '';
      if (DRINK.test(slug) && !NOT_DRINK.test(loc)) urls.set(loc, (m[1].match(/<lastmod>([^<]+)/) || [])[1] || '');
    }
    await sleep(500);
  }
  return urls;
}

// English "available … February 23(, 2026)" style dates, with the sentence they came from.
const MONTHS = 'january|february|march|april|may|june|july|august|september|october|november|december';
const AVAIL = new RegExp(`[^.!?]*\\b(available|on shelves|in stores|hits? shelves|in retailers|nationwide)\\b[^.!?]*\\b(${MONTHS})\\s+\\d{1,2}(?:st|nd|rd|th)?(?:,?\\s*(20\\d\\d))?[^.!?]*[.!?]`, 'i');
const MONTH_DAY = new RegExp(`\\b(${MONTHS})\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s*(20\\d\\d))?`, 'i');

function availability(text, published) {
  const m = text.match(AVAIL);
  if (!m) return {};
  const sentence = m[0].trim().slice(0, 300);
  const d = sentence.match(MONTH_DAY);
  if (!d) return { available_text: sentence };
  const month = MONTHS.split('|').indexOf(d[1].toLowerCase()) + 1;
  // No year in the sentence: assume the year it was published, or the next one if the month already passed.
  let year = d[3] ? Number(d[3]) : Number((published || '').slice(0, 4)) || null;
  if (!d[3] && year && published && month < Number(published.slice(5, 7)) - 1) year += 1;
  const date = year ? `${year}-${String(month).padStart(2, '0')}-${String(d[2]).padStart(2, '0')}` : '';
  return { available_text: sentence, available_from: date };
}

module.exports = { DRINK, NOT_DRINK, availability };
if (require.main === module) (async () => {
  const known = new Map(JSON.parse(fs.existsSync(OUT[0]) ? fs.readFileSync(OUT[0], 'utf8') : '[]').map((x) => [x.url, x]));
  // Re-check stored entries against today's rules, without reading them again.
  for (const [u, x] of known) {
    if (NOT_DRINK.test(u)) { known.delete(u); continue; }
    const ref = (x.updated || '') > (x.published || '') ? x.updated : x.published;
    const { available_text, available_from } = x.available_text ? availability(x.available_text, ref) : {};
    delete x.available_text; delete x.available_from;
    if (available_from) Object.assign(x, { available_text, available_from });
    else if (available_text) x.available_text = available_text;
  }
  const found = await candidateUrls();
  const todo = [...found].filter(([u, lm]) => !known.has(u) || (lm && known.get(u).lastmod && lm !== known.get(u).lastmod));
  // Newest articles first, so this season's launches are picked up straight away.
  todo.sort((a, b) => (b[1] || '').localeCompare(a[1] || ''));
  const urls = todo.slice(0, MAX_ARTICLES).map(([u]) => u);
  console.log(`Edition articles: ${found.size} found, ${known.size} already read, ${urls.length} to read now (${todo.length - urls.length} left for later runs)`);
  const browser = await chromium.launch();
  const page = await (await browser.newContext({ userAgent: UA })).newPage();
  const out = new Map(known);
  for (const url of urls) {
    try {
      const res = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 });
      await page.waitForTimeout(1500);
      if (!res || res.status() >= 400) continue;
      const info = await page.evaluate(() => {
        let ld = {};
        for (const s of document.querySelectorAll('script[type="application/ld+json"]')) {
          try { const j = JSON.parse(s.textContent); const a = [].concat(j['@graph'] || j).find((x) => /Article/i.test(x['@type'])); if (a) { ld = a; break; } } catch {}
        }
        const meta = (p) => document.querySelector(`meta[property="${p}"], meta[name="${p}"]`)?.content || '';
        return {
          headline: ld.headline || meta('og:title') || document.title,
          published: ld.datePublished || meta('article:published_time') || '',
          image: (typeof ld.image === 'object' ? ld.image.url : ld.image) || meta('og:image'),
          text: (document.querySelector('article') || document.body).innerText.replace(/\s+/g, ' ').slice(0, 6000),
        };
      });
      const locale = new URL(url).pathname.split('/')[1];
      const published = (info.published || '').slice(0, 10);
      // Red Bull sometimes rewrites an old article for a new launch and keeps its first publish date,
      // so read undated "February 23" against whichever is later: published or last updated.
      const updated = (found.get(url) || '').slice(0, 10);
      const reference = updated > published ? updated : published;
      const { flavor, sugarfree } = classify({ name: info.headline, slug: url.split('/').pop(), description: info.text.slice(0, 600) });
      out.set(url, {
        url, lastmod: found.get(url) || '', locale, country: countryOf(locale), headline: info.headline, published, image: info.image,
        flavor: flavorIn(info.headline) || (/not stated/.test(flavor) ? '' : flavor.replace(/ Sugarfree$/, '')),
        updated, ...availability(info.text, reference),
      });
      console.log(`ROW ${published} | ${locale} | ${out.get(url).flavor} | ${out.get(url).available_from || ''} | ${info.headline}`);
    } catch (e) { console.error('skip', url, e.message.split('\n')[0]); }
    await sleep(1500);
  }
  await browser.close();
  const list = [...out.values()];
  list.sort((a, b) => (b.published || '').localeCompare(a.published || ''));
  for (const f of OUT) { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(list, null, 2) + '\n'); }
  console.log(`Saved ${list.length} launch articles; ${list.filter((x) => x.available_from).length} with an "available from" date; ${list.filter((x) => x.flavor).length} matched to a flavor.`);
})().catch((e) => { console.error(e); process.exit(1); });
