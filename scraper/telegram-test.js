// Sends one sample alert to the Telegram channel, in the same format as real alerts.
// Telegram's API sometimes times out from GitHub's servers: retry a few times.
async function tgFetch(url, opts) {
  for (let i = 1; ; i++) {
    try { return await fetch(url, opts); }
    catch (e) { if (i >= 4) throw e; console.error(`Telegram connect failed (try ${i}), retrying…`); await new Promise((r) => setTimeout(r, 3000 * i)); }
  }
}

(async () => {
  const token = process.env.TELEGRAM_BOT_TOKEN, chat = process.env.TELEGRAM_CHAT_ID;
  if (!token) throw new Error('Secret TELEGRAM_BOT_TOKEN is missing');
  if (!chat) throw new Error('Secret TELEGRAM_CHAT_ID is missing');
  const caption = '🧪 Test alert (not a real new edition)\n\n🆕 New Red Bull edition spotted\nレッドブルマスカットエディション – マスカット\n🇬🇧 Muscat Edition\n📍 Japan\nhttps://www.redbull.com/jp-ja/energydrink/products/red-bull-muscat-edition';
  const photo = 'https://res.cloudinary.com/redbull-pcs/image/fetch/c_scale,h_600/c_lpad,w_1200,h_630,b_rgb:ffffff/https%3A%2F%2Fa.storyblok.com%2Ff%2F287059%2F870x2200%2Ff7ac8ffee6%2Fjp_mg_250ml_ac_red-bull-muscat-edition_country_rgb_packrq-3893_cold_closed_front_com_25.png';
  const res = await tgFetch(`https://api.telegram.org/bot${token}/sendPhoto`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: chat, photo, caption }),
  });
  const body = await res.json();
  if (!body.ok) {
    console.error('Telegram said:', body.description);
    if (/chat not found/i.test(body.description)) console.error('→ Check TELEGRAM_CHAT_ID: it should be @yourchannel and the channel must be public.');
    if (/not enough rights|administrator/i.test(body.description)) console.error('→ Make the bot an admin of the channel with "Post Messages" on.');
    if (/unauthorized/i.test(body.description)) console.error('→ The bot token is wrong: copy it again from @BotFather.');
    process.exit(1);
  }
  console.log('Test alert sent ✔');
})();
