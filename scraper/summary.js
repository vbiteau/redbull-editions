// Prints the last run's report as Markdown, for the GitHub Actions run page.
const r = require('../data/last-run.json');
const L = Object.entries(r.locales || {});
const ok = L.filter(([, v]) => !v.skipped);
const out = [
  `## Red Bull tracker run, ${r.date}`,
  `${ok.length} countries checked, ${ok.reduce((n, [, v]) => n + v.products, 0)} cans listed, ${r.opened_pages || 0} pages opened (${ok.reduce((n, [, v]) => n + (v.via_browser || 0), 0)} needed the browser), ${(r.new || []).length} new.`,
];
const sec = (title, list) => { if (list && list.length) out.push('', `### ${title}`, ...list.map((x) => `- ${x}`)); };
sec('Site problems (yesterday\'s data kept)', r.problems);
sec('New on Red Bull\'s site', r.new);
sec('Flavor needs a name', r.gaps && r.gaps.flavor_not_stated);
sec('No image found', r.gaps && r.gaps.no_image);
sec('Pages with no name yet (possible upcoming cans)', r.gaps && r.gaps.possible_upcoming);
sec('New flavors', r.gaps && r.gaps.new_flavors);
console.log(out.join('\n'));
