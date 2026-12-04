// Turns a local edition name ("Red Bull Winter Edition: Pistazie & Waldbeeren")
// into one English flavor ("Pistachio & Berries"), so the same flavor can be
// grouped across countries even when Red Bull calls it a different edition.
// Order matters: more specific patterns come first.

const FLAVORS = [
  ['Pistachio & Berries', /pistach|pistaz|pistac|pistác|pistag|pistasj|pisztác|fistic|φιστίκι/i],
  ['Coconut & Berry', /kokos|coco|cocco|coconut|kókusz|hindistan|καρύδα/i],
  ['Blueberry & Vanilla', /blueberry e baunilha/i],
  ['Cherry & Vanilla', /cereja & baunilha/i],
  ['Cherry & Forest Fruits', /cherry and forest|cereja & frutas silvestres/i],
  ['Cherry Sakura', /sakura|cherry & blossom|\bkers|kirsche|wiśnia/i],
  ['Cherry', /cherry|csereszny|cereza|cerise|čerešň|třešeň|チェリー/i],
  ['Pomegranate', /pomegranate|гранат|granaatõun|granatapfel|grenade|melograno/i],
  ['Iced Gummy Bear', /gummy/i],
  ['Iced Vanilla Berry', /vanil|ledová borůvka|mûre givrée/i],
  ['Glacier Ice / Frosty Raspberry', /gletschereis|frosty raspberry|mroźna malina|glacier/i],
  ['Strawberry & Peach', /morango & pêssego/i],
  ['Passion Fruit & Melon', /maracujá & melão/i],
  ['Exotic Passionfruit', /passion|maracuj/i],
  ['Strawberry Apricot', /aprik|abrik|apricot|albaricoque|marille|caise|βερίκοκο|ərik/i],
  ['Sudachi Lime', /sudachi|酢橘/i],
  ['White Peach', /white peach|pesca bianca|weisser pfirsich|witte perzik|hvid fersken|valkoinen persikka|biała brzoskwinia|biela broskyňa|bílá broskev|白桃/i],
  ['Peach', /durazno|pêssego|piersica|peach/i],
  ['Watermelon', /watermel|sand[ií]a|sndía|past[eè]que|anguria|melancia|καρπούζι|karpuz|pepene/i],
  ['Juneberry', /juneberry|fanyarka|świdośliw/i],
  ['Blueberry', /blueberr|heidelbeere|bosbes|blauwe bes|blåb[äæ]r|borůvka|mustikka|arándano|myrtille|yabanmersini|afine/i],
  ['Pistachio & Berries', /pistachio/i],
  ['Forest Berries', /skogsb|metsämarja|frutos del bosque|forest fruits|wild berries|fructe de pădure|bogyós/i],
  ['Muscat & Grapefruit', /myske og grapefrukt/i],
  ['Grapefruit & Blossom', /grapefruit & blossom/i],
  ['Woodruff & Pink Grapefruit', /waldmeister/i],
  ['Wildflower & Pink Grapefruit', /wildflower/i],
  ['Kyoho Grape', /kyoho|巨峰/i],
  ['Grape', /grape|포도/i],
  ['Muscat', /muscat/i],
  ['Açaí', /açai|acai/i],
  ['Cactus Fruit', /cactus|kaktus|cáctus/i],
  ['Dragon Fruit', /drachen|dragon|dragón/i],
  ['Curuba Elderflower', /curuba/i],
  ['Fuji Apple & Ginger', /fuji|gember|ginger/i],
  ['Spiced Pear', /pear/i],
  ['Tropical', /tropi/i],
  ['Citrus Zest', /citrus zest/i],
  ['Citrus Fruits', /cítricas/i],
  ['Nectarine', /nectarin/i],
  ['Pomelo', /pomelo/i],
  ['Apple', /maçã|apple/i],
  ['Melon', /melão|melao/i],
  ['Blackberry', /amora/i],
];

// When the name gives no flavor, fall back on the edition in the URL.
const SLUG_FALLBACK = [
  [/^(energy-drink|energy-drink-resealable-bottle)$/, 'Original'],
  [/^sugarfree$/, 'Sugarfree'],
  [/^(zero|xero)$/, 'Zero'],
  [/^(apricot|amber)-edition/, 'Strawberry Apricot'],
  [/^peach-edition/, 'Peach'],
  [/^(sea-blue)-edition/, 'Juneberry'],
  [/^(iced|ice)-edition/, 'Iced Vanilla Berry'],
  [/^coconut-edition/, 'Coconut & Berry'],
  [/^pink-edition/, 'Forest Berries'],
  [/^tropical-edition/, 'Tropical'],
  [/^sudachi-edition/, 'Sudachi Lime'],
  [/^muscat-edition/, 'Muscat'],
  [/^grape-edition/, 'Grape'],
  [/^cherry-edition/, 'Cherry'],
  [/^apple-edition/, 'Apple'],
  [/^melancia/, 'Watermelon'], [/^melao/, 'Melon'], [/^pessego/, 'Peach'], [/^cereja/, 'Cherry'],
  [/^piersica/, 'Peach'], [/^pepene-rosu/, 'Watermelon'], [/^caise-si-capsuni/, 'Strawberry Apricot'],
  [/^afine-canadiene/, 'Blueberry'], [/^vanilie-si-fructe/, 'Iced Vanilla Berry'],
  [/^amora/, 'Blackberry'], [/^acai/, 'Açaí'], [/^pomelo/, 'Pomelo'], [/^nectarina/, 'Nectarine'],
  [/^iarna/, 'Pistachio & Berries'], [/^fructe-de-padure/, 'Forest Berries'],
];

// A broad flavor name can hide a specific one: Red Bull's description settles it.
const REFINE = [
  ['Peach', 'White Peach', /white peach|pêche blanche|melocotón blanco|piersică albă|λευκό ροδάκινο|vit persika|weiß|witte perzik|hvid fersken|白桃/i],
  ['Apple', 'Fuji Apple & Ginger', /fuji|ginger|ジンジャー|zencefil|gember|ingwer/i],
  ['Grape', 'Kyoho Grape', /kyoho|巨峰/i],
];

const SUGARFREE = /sugarfree|sugar-free|fara-zahar|sin az[uú]car|sem a[cç][uú]car|ohne zucker|zonder suiker|uden sukker|utan socker|uten sukker|bez cukru|cukor nélkül|ilman sokeria|fără zahăr|sans sucre/i;

// The part of a name after "Edition:" etc., without "– Energy drink" style endings.
function flavorText(name) {
  const m = String(name || '').match(/(?:edition|edição|edición|에디션)\s*(?:20\d\d)?\s*[:：»–-]+\s*(.+)$/i)
    || String(name || '').match(/[:：]\s*(.+)$/);
  return m ? m[1] : '';
}

function classify(e) {
  const slug = String(e.slug || '').replace(/^red-bull-?/, '');
  const sugarfree = SUGARFREE.test(slug) || SUGARFREE.test(e.name || '');
  const text = flavorText(e.name);
  let flavor = null;
  for (const [f, re] of FLAVORS) if (re.test(text)) { flavor = f; break; }
  if (!flavor) for (const [re, f] of SLUG_FALLBACK) if (re.test(slug)) { flavor = f; break; }
  for (const [from, to, re] of REFINE) if (flavor === from && re.test(e.description || '')) flavor = to;
  if (!flavor && e.description) {
    // Last resort: the page description often names the flavor.
    for (const [f, re] of FLAVORS) if (re.test(e.description)) { flavor = f; break; }
  }
  if (!flavor) {
    // Flavor not stated: group under the edition name, e.g. "Lilac Edition".
    const ed = slug.replace(/-?(sugarfree|fara-zahar)$/, '').split('-').filter(Boolean)
      .map((w) => w[0].toUpperCase() + w.slice(1)).join(' ');
    flavor = `${ed || 'Original'} (flavor not stated)`;
  }
  if (flavor === 'Sugarfree' || flavor === 'Zero') return { flavor, sugarfree: true };
  return { flavor: sugarfree ? `${flavor} Sugarfree` : flavor, sugarfree };
}

// The first flavor named anywhere in a text, e.g. an article headline.
function flavorIn(text) {
  for (const [f, re] of FLAVORS) if (re.test(String(text || ''))) return f;
  return '';
}

// "red-bull-yellow-edition-sugarfree" -> "Yellow Edition"
function editionName(slug) {
  const s = String(slug || '').replace(/^red-bull-?/, '').replace(/-?(sugarfree|fara-zahar)$/, '');
  if (/resealable-bottle/.test(s)) return 'Aluminium Bottle';
  if (!/edition/.test(s)) return '';
  return s.split('-').map((w) => w[0].toUpperCase() + w.slice(1)).join(' ');
}

module.exports = { classify, editionName, flavorIn };
