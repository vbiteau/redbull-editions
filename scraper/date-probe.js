const UA = 'Mozilla/5.0 (compatible; redbull-editions-fan-tracker/0.1)';
const get = async (u) => (await fetch(u, { headers: { 'User-Agent': UA } })).text();
(async () => {
  const all = [];
  for (let i = 0; i <= 22; i++) {
    const x = await get(`https://www.redbull.com/v3/sitemap/rbcom/sitemap-${i}.xml`);
    for (const m of x.matchAll(/<url>([\s\S]*?)<\/url>/g)) {
      const loc = (m[1].match(/<loc>([^<]+)/) || [])[1] || ''; const lm = (m[1].match(/<lastmod>([^<]+)/) || [])[1] || '';
      all.push([loc, lm]);
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  console.log('TOTAL URLS:', all.length);
  const ed = all.filter(([u]) => /(winter|summer|spring|autumn|fall|red-bull)-?.*edition|editions?-/i.test(u) && !/\/(athlete|event|episodes?)\//.test(u));
  console.log('EDITION-LIKE URLS:', ed.length);
  const byLoc = {}; ed.forEach(([u]) => { const l = u.split('/')[3]; byLoc[l] = (byLoc[l] || 0) + 1; });
  console.log('BY LOCALE:', JSON.stringify(byLoc));
  ed.filter(([u]) => /\/(us-en|gb-en|de-de|jp-ja|au-en)\//.test(u)).slice(0, 80).forEach(([u, l]) => console.log(' ', l.slice(0, 10), u));
})();
