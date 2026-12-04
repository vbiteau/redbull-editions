// One-off probe: do Red Bull's pages expose launch dates we can collect?
const { chromium } = require('playwright');
const UA = 'Mozilla/5.0 (compatible; redbull-editions-fan-tracker/0.1)';
(async () => {
  const robots = await (await fetch('https://www.redbull.com/robots.txt', { headers: { 'User-Agent': UA } })).text();
  const maps = robots.split('\n').filter((l) => /^sitemap:/i.test(l)).map((l) => l.split(/:\s*/).slice(1).join(':').trim());
  console.log('SITEMAPS IN ROBOTS:', maps.length); maps.slice(0, 15).forEach((m) => console.log('  ', m));
  for (const m of maps.slice(0, 6)) {
    try {
      const x = await (await fetch(m, { headers: { 'User-Agent': UA } })).text();
      const locs = [...x.matchAll(/<loc>([^<]+)<\/loc>(?:\s*<lastmod>([^<]+)<\/lastmod>)?/g)];
      const hits = locs.filter(([, u]) => /energydrink|edition|questions/i.test(u));
      console.log(`\n${m}: ${locs.length} urls, ${hits.length} energydrink/edition/questions`);
      hits.slice(0, 25).forEach(([, u, d]) => console.log('  ', d || '-', u));
    } catch (e) { console.log(m, 'ERR', e.message); }
  }
  const b = await chromium.launch(); const p = await (await b.newContext({ userAgent: UA })).newPage();
  const pages = [
    'https://www.redbull.com/us-en/energydrink/questions/will-red-bull-spring-edition-cherry-sakura-be-available-in-the-united-states',
    'https://www.redbull.com/us-en/red-bull-spring-edition-grapefruit-blossom',
    'https://www.redbull.com/us-en/energydrink/products/red-bull-winter-edition',
    'https://www.redbull.com/gb-en/energydrink/products/red-bull-cherry-edition',
    'https://www.redbull.com/de-de/energydrink/products/red-bull-winter-edition',
  ];
  const DATE = /\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.? \d{1,2}(?:st|nd|rd|th)?,? ?(?:20\d\d)?|\b\d{1,2}\.? ?(?:januar|februar|märz|april|mai|juni|juli|august|september|oktober|november|dezember)[a-z]* ?(?:20\d\d)?|\b20\d\d-\d\d-\d\d\b|\b(?:spring|summer|winter|fall|autumn) 20\d\d\b/gi;
  for (const u of pages) {
    try {
      const r = await p.goto(u, { waitUntil: 'domcontentloaded', timeout: 45000 }); await p.waitForTimeout(2500);
      const text = (await p.innerText('body')).replace(/\s+/g, ' ');
      const ld = await p.$$eval('script[type="application/ld+json"]', (s) => s.map((x) => x.textContent).join(' ').slice(0, 600));
      const meta = await p.$$eval('meta', (m) => m.map((x) => `${x.getAttribute('property') || x.getAttribute('name')}=${x.content}`).filter((s) => /date|time|publish|modif/i.test(s)));
      console.log(`\n== ${r.status()} ${u}`);
      console.log('  date meta:', meta.slice(0, 6));
      console.log('  ld+json:', ld.slice(0, 300));
      const found = [...new Set(text.match(DATE) || [])].slice(0, 10);
      console.log('  dates in text:', found);
      for (const d of found.slice(0, 4)) { const i = text.indexOf(d); console.log('   …', text.slice(Math.max(0, i - 120), i + 80)); }
      const qs = await p.$$eval('a[href*="/questions/"]', (a) => [...new Set(a.map((x) => x.href))].slice(0, 10));
      console.log('  question links:', qs);
    } catch (e) { console.log(u, 'ERR', e.message.split('\n')[0]); }
    await p.waitForTimeout(1500);
  }
  await b.close();
})();
