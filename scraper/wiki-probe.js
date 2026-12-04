const UA = 'redbull-editions-fan-tracker/0.1 (fan project)';
const api = 'https://red-bull.fandom.com/api.php';
const q = async (params) => (await fetch(`${api}?${new URLSearchParams({ format: 'json', ...params })}`, { headers: { 'User-Agent': UA } })).json();
(async () => {
  const pages = await q({ action: 'query', list: 'allpages', aplimit: '500' });
  const titles = pages.query.allpages.map((p) => p.title);
  console.log('WIKI PAGES:', titles.length); console.log(titles.join(' | '));
  for (const t of ['Seasonal Editions', ...titles.filter((x) => /edition/i.test(x)).slice(0, 3)]) {
    const r = await q({ action: 'parse', page: t, prop: 'wikitext' });
    const w = r.parse ? r.parse.wikitext['*'] : JSON.stringify(r).slice(0, 200);
    console.log(`\n===== ${t} (${w.length} chars)\n${w.slice(0, 3500)}`);
  }
})().catch((e) => console.log('ERR', e.message));
