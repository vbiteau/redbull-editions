// Weekly: find Red Bull's own launch articles for drink editions in every
// country, and record when each was published and any "available from" date.
// Output: data/launches.json and docs/launches.json

const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { classify } = require('./flavors');

const ROOT = path.join(__dirname, '..');
const UA = 'Mozilla/5.0 (compatible; redbull-editions-fan-tracker/0.1)';
const OUT = [path.join(ROOT, 'data', 'launches.json'), path.join(ROOT, 'docs', 'launches.json')];
const MAX_ARTICLES = Number(process.env.MAX_ARTICLES || 600);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const regionName = new Intl.DisplayNames(['en'], { type: 'region' });
const countryOf = (locale) => {
  const cc = locale.split('-')[0].toUpperCase();
  try { return ({ INT: 'International', EU: 'Europe', MEA: 'Middle East & Africa', CAR: 'Caribbean' })[cc] || regionName.of(cc); } catch { return cc; }
};

// Article URLs about the drink, not video games, events or expeditions.
const DRINK = /(red-?bull[a-z0-9-]*-(edition|edicion|edicao|editie|edycja|edice|edizione|kiadas)|(winter|summer|spring|autumn|fall|festive|limited)-edition[a-z0-9-]*(red-?bull|flavou?r|can|dose|lata)|limited-edition-red-bull-can|red-bull-editions?-)/i;
const NOT_DRINK = /game|definitive|champion|complete-edition|arcade|review|tips|guide|expedition|rampage|gopro|konsol|console|remake|xbox|playstation|founders|aston-martin|racing|mocktail|cocktail|recipe|rezept|athlete|video|festival|holy-ride|crash/i;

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
  return [...urls.keys()];
}

// English "available … February 23(, 2026)" style dates, with the sentence they came from.
const MONTHS = 'january|february|march|april|may|june|july|august|september|october|november|december';
const AVAIL = new RegExp(`[^.!?]*\\b(available|on shelves|in stores|launch(?:es|ing)?|hits? shelves|from|starting|beginning)\\b[^.!?]*\\b(${MONTHS})\\s+\\d{1,2}(?:st|nd|rd|th)?(?:,?\\s*(20\\d\\d))?[^.!?]*[.!?]`, 'i');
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
  const urls = (await candidateUrls()).slice(0, MAX_ARTICLES);
  console.log(`Edition articles to read: ${urls.length}`);
  const browser = await chromium.launch();
  const page = await (await browser.newContext({ userAgent: UA })).newPage();
  const out = [];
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
      const { flavor, sugarfree } = classify({ name: info.headline, slug: url.split('/').pop(), description: info.text.slice(0, 600) });
      out.push({
        url, locale, country: countryOf(locale), headline: info.headline, published, image: info.image,
        flavor: /not stated/.test(flavor) ? '' : flavor.replace(/ Sugarfree$/, ''),
        ...availability(info.text, published),
      });
    } catch (e) { console.error('skip', url, e.message.split('\n')[0]); }
    await sleep(1500);
  }
  await browser.close();
  out.sort((a, b) => (b.published || '').localeCompare(a.published || ''));
  for (const f of OUT) { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(out, null, 2) + '\n'); }
  console.log(`Saved ${out.length} launch articles; ${out.filter((x) => x.available_from).length} with an "available from" date; ${out.filter((x) => x.flavor).length} matched to a flavor.`);
})().catch((e) => { console.error(e); process.exit(1); });
