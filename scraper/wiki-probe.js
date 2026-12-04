const UA = 'redbull-editions-fan-tracker/0.1 (fan project)';
const api = 'https://red-bull.fandom.com/api.php';
const q = async (params) => (await fetch(`${api}?${new URLSearchParams({ format: 'json', ...params })}`, { headers: { 'User-Agent': UA } })).json();
(async () => {
  const titles = (await q({ action: 'query', list: 'allpages', aplimit: '500' })).query.allpages.map((p) => p.title);
  for (const t of titles) {
    const r = await q({ action: 'parse', page: t, prop: 'wikitext' });
    const w = r.parse ? r.parse.wikitext['*'] : '';
    if (/^#REDIRECT/i.test(w) || /Main Page|PAGE NAME|A Main Character|Red Bull Wiki/.test(t)) continue;
    console.log(`@@@@@ ${t}`); console.log(w.replace(/<gallery>[\s\S]*?<\/gallery>/g, '').replace(/\n{2,}/g, '\n'));
    await new Promise((r) => setTimeout(r, 300));
  }
})().catch((e) => console.log('ERR', e.message));
