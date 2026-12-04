const UA = 'Mozilla/5.0 (compatible; redbull-editions-fan-tracker/0.1)';
const get = async (u) => (await fetch(u, { headers: { 'User-Agent': UA } })).text();
const locs = (x) => [...x.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
(async () => {
  const pcs = locs(await get('https://www.redbull.com/pcs-sitemap.xml'));
  console.log('LOCALES:', pcs.map((u) => u.split('/')[3]).join(' '));
  const us = await get('https://www.redbull.com/us-en/energydrink/sitemap.xml');
  console.log('\nUS ENERGYDRINK SITEMAP sample:\n', us.slice(0, 1500));
  console.log('US urls:', locs(us).length);
  const news = await get('https://www.redbull.com/v3/sitemap/rbcom-news/sitemap-news.xml');
  console.log('\nNEWS SITEMAP INDEX:\n', news.slice(0, 1500));
  const main = await get('https://www.redbull.com/v3/sitemap/rbcom/sitemap.xml');
  console.log('\nMAIN SITEMAP INDEX:\n', locs(main).join('\n'));
  // look inside the us-en main sitemap(s) for edition articles
  for (const sm of locs(main).filter((u) => /us-en|en-us|\/us/i.test(u)).slice(0, 4)) {
    const x = await get(sm); const all = locs(x); const ed = all.filter((u) => /edition/i.test(u));
    console.log(`\n${sm}: ${all.length} urls, ${ed.length} with "edition"`); ed.slice(0, 40).forEach((u) => console.log('  ', u));
    const lm = x.match(/<url>[\s\S]*?<\/url>/); console.log('  sample entry:', lm && lm[0].slice(0, 300));
  }
})();
