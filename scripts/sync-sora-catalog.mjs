/**
 * Rebuilds _catalog-map.js and data/catalog.ts from the Sora Reseller catalog snapshot
 * in scripts/sora-snapshot/ (downloaded from GET /reseller/v1/services + /catalog).
 *
 * Every price is Sora wholesale ("your_price") + PRICE_MARKUP_PERCENT, rounded up,
 * so all services share the same margin rule.
 *
 * Usage: node scripts/sync-sora-catalog.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PRICE_MARKUP_PERCENT, markPrice } from '../pricing.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SNAP = path.join(ROOT, 'scripts', 'sora-snapshot');

const cat = (id) => JSON.parse(fs.readFileSync(path.join(SNAP, `cat-${id}.json`), 'utf8'));
const smm = (name) => JSON.parse(fs.readFileSync(path.join(SNAP, `smm-${name}.json`), 'utf8'));

const fmtNum = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
const clean = (s) => String(s || '').replace(/\s+/g, ' ').replace(/'/g, '’').trim();
const leadingNumber = (s) => {
  const m = String(s || '').match(/\d[\d\s.,]*/);
  if (!m) return 1;
  const n = Number(m[0].replace(/[\s,]/g, '').replace(/\.$/, ''));
  return Number.isFinite(n) && n > 0 ? Math.round(n) : 1;
};

const GAME_SPECS = [
  {
    id: 'pubg',
    file: 'cgs_pubgmobile',
    name: 'PUBG Mobile',
    badge: 'GLOBAL',
    subtitle: 'Global UC · UID orqali',
    inputLabel: { uz: 'PUBG Character ID', ru: 'Character ID PUBG', en: 'PUBG Character ID' },
    placeholder: '5123456789',
    unit: (it) => (/UC$/i.test(it.name) ? 'UC' : /WOW Coins/i.test(it.name) ? 'Coins' : /Prime/i.test(it.name) ? 'Prime' : /Pass/i.test(it.name) ? 'Pass' : 'Pack'),
    idMap: {
      '739681491': 'pubg_60',
      '1633350840': 'pubg_325',
      '1672229159': 'pubg_660',
      '2948638098': 'pubg_elite',
      '775143265': 'pubg_prime_1m',
      '3212062457': 'pubg_prime_6m',
      '975959617': 'pubg_prime_12m',
      '2523301584': 'pubg_prime_plus_1m',
      '1911918008': 'pubg_first_purchase',
      '3905756788': 'pubg_weekly_deal_1',
      '663997802': 'pubg_weekly_deal_2',
      '1101357335': 'pubg_firearm_materials',
      '556663592': 'pubg_mythic_emblem_value',
      '177274778': 'pubg_mythic_emblem',
    },
  },
  {
    id: 'freefire',
    file: 'cgs_freefire',
    name: 'Free Fire',
    badge: 'GLOBAL',
    subtitle: 'Olmoslar · ID orqali tez yetkazish',
    inputLabel: { uz: 'Free Fire Player ID', ru: 'Player ID Free Fire', en: 'Free Fire Player ID' },
    placeholder: '1234567890',
    unit: (it) => (it.group === 'Алмазы' ? 'Olmos' : it.group === 'Пропуски' ? 'Pass' : 'Pack'),
    idMap: {
      '1266673331': 'ff_100',
      '2306055543': 'ff_310',
      '1166299589': 'ff_520',
      '3207508304': 'ff_1060',
      '1910121594': 'ff_2180',
      '1143642604': 'ff_weekly',
    },
  },
  {
    id: 'mlbb',
    file: 'cgs_mobilelegendsru',
    name: 'Mobile Legends',
    badge: 'GLOBAL',
    subtitle: 'Olmoslar · User ID + Server ID',
    inputLabel: { uz: 'User ID (Masalan: 123456789)', ru: 'User ID (напр. 123456789)', en: 'User ID (e.g. 123456789)' },
    placeholder: '123456789',
    requiresServer: true,
    serverLabel: { uz: 'Server / Zone ID', ru: 'Server / Zone ID', en: 'Server / Zone ID' },
    serverPlaceholder: '1234',
    unit: (it) => (/pass/i.test(it.name) ? 'Pass' : 'Olmos'),
    label: (it) => `${it.group} · ${clean(it.name)}`,
    idMap: { '132484693': 'ml_twilight' },
  },
  {
    id: 'roblox',
    file: 'cgs_roblox',
    name: 'Roblox',
    badge: 'GLOBAL',
    subtitle: 'Robux · RU yoki Global paketlar',
    inputLabel: { uz: 'Roblox username yoki ID', ru: 'Roblox username или ID', en: 'Roblox username or ID' },
    placeholder: 'RobloxID',
    unit: () => 'Robux',
    label: (it) => `${clean(it.name)} · ${it.group}`,
  },
  {
    id: 'standoff2',
    file: 'cgs_standoff2',
    name: 'Standoff 2',
    badge: 'GLOBAL',
    subtitle: 'Gold va Gold Pass · UID orqali',
    inputLabel: { uz: 'Standoff 2 ID (UID)', ru: 'Standoff 2 ID (UID)', en: 'Standoff 2 ID (UID)' },
    placeholder: '12345678',
    unit: (it) => (/pass|daraja/i.test(it.name) ? 'Pass' : 'G'),
  },
  {
    id: 'clashofclans',
    file: 'cgs_clashofclans',
    name: 'Clash of Clans',
    badge: 'GLOBAL',
    subtitle: 'Gemlar, Gold Pass, qahramonlar · Supercell ID orqali',
    inputLabel: { uz: 'Supercell ID (email)', ru: 'Supercell ID (email)', en: 'Supercell ID (email)' },
    placeholder: 'email@example.com',
    unit: (it) => ({ 'Гемы': 'Gem', 'Пропуски': 'Pass', 'Персонажи': 'Hero', 'Оформления': 'Skin' }[it.group] || 'Pack'),
    label: (it) => {
      if (it.group === 'Оформления') return `${clean(it.name)} (bezak)`;
      if (it.group === 'Персонажи') return `${clean(it.name)} (qahramon)`;
      return clean(it.name);
    },
  },
];

const games = GAME_SPECS.map((spec) => {
  const c = cat(spec.file);
  const packs = [];
  for (const it of c.items || []) {
    if (it.available === false) continue;
    const label = spec.label ? spec.label(it) : clean(it.name);
    packs.push({
      id: spec.idMap?.[String(it.item)] || `${spec.id}_${it.item}`,
      label,
      amount: leadingNumber(it.name),
      unit: spec.unit(it),
      priceUzs: markPrice(it.your_price),
      sora: {
        service: spec.file,
        item: String(it.item),
        type: 'game',
        expectedSoraPrice: it.your_price,
      },
    });
  }
  return {
    id: spec.id,
    name: spec.name,
    badge: spec.badge,
    category: 'games',
    subtitle: spec.subtitle,
    inputType: 'player_id',
    inputLabel: spec.inputLabel,
    inputPlaceholder: spec.placeholder,
    requiresServer: Boolean(spec.requiresServer),
    ...(spec.requiresServer ? { serverLabel: spec.serverLabel, serverPlaceholder: spec.serverPlaceholder } : {}),
    soraService: spec.file,
    packs,
  };
});

// ================= TELEGRAM =================
const starsCat = cat('gmvci7pul');
const starUnitCost = starsCat.custom.your_price_per_unit;
const starsPackQtys = [50, 75, 100, 150, 200, 250, 350, 500, 750, 1000];
const starsService = {
  id: 'tg-stars',
  name: 'Stars',
  badge: 'AVTO',
  category: 'telegram',
  subtitle: 'Telegram Stars · @username orqali',
  inputType: 'username',
  inputLabel: { uz: 'Telegram @username', ru: 'Telegram @username', en: 'Telegram @username' },
  inputPlaceholder: '@username',
  requiresServer: false,
  soraService: 'gmvci7pul',
  packs: starsPackQtys.map((qty) => ({
    id: `tg_stars_${qty}`,
    label: `${qty} Telegram Stars`,
    amount: qty,
    unit: 'Stars',
    priceUzs: markPrice(starUnitCost * qty),
    sora: { service: 'gmvci7pul', quantity: qty, type: 'telegram', expectedSoraPrice: starUnitCost * qty },
  })),
};

const premiumCat = cat('gmvci8gu6');
const premiumIds = { '0.0': 'tg_prem_3m', '0.1': 'tg_prem_6m', '0.2': 'tg_prem_12m' };
const premiumService = {
  id: 'tg-premium',
  name: 'Premium',
  badge: 'AVTO',
  category: 'telegram',
  subtitle: 'Telegram Premium · @username orqali',
  inputType: 'username',
  inputLabel: { uz: 'Telegram @username', ru: 'Telegram @username', en: 'Telegram @username' },
  inputPlaceholder: '@username',
  requiresServer: false,
  soraService: 'gmvci8gu6',
  packs: premiumCat.items.map((it) => ({
    id: premiumIds[String(it.item)] || `tg_prem_${String(it.item).replace('.', '_')}`,
    label: `Telegram Premium · ${clean(it.name)}`,
    amount: parseInt(it.name, 10) || 1,
    unit: 'Oy',
    priceUzs: markPrice(it.your_price),
    sora: { service: 'gmvci8gu6', item: String(it.item), type: 'telegram', expectedSoraPrice: it.your_price },
  })),
};

const giftsCat = cat('gmvgsbfg4');
const giftMeta = {
  '5170145012310081615': { id: 'tg_gift_15_heart', name: 'Yurak' },
  '5170250947678437525': { id: 'tg_gift_25', name: 'Sovg‘a qutisi' },
  '5168103777563050263': { id: 'tg_gift_25_rose', name: 'Atirgul' },
  '5868290979907241513': { id: 'tg_gift_teddy', name: 'Ayiqcha' },
  '5170314324215857265': { id: 'tg_gift_50_bouquet', name: 'Gul guldastasi' },
  '5170144170496491616': { id: 'tg_gift_50', name: 'Tort' },
  '5170564780938756245': { id: 'tg_gift_50_rocket', name: 'Raketa' },
  '6028601630662853006': { id: 'tg_gift_50_champagne', name: 'Shampan' },
  '5170690322832818290': { id: 'tg_gift_100_ring', name: 'Uzuk' },
  '5168043875654172773': { id: 'tg_gift_100', name: 'Kubok' },
  '5170521118301225164': { id: 'tg_gift_500', name: 'Olmos' },
};
const giftsService = {
  id: 'tg-gifts',
  name: 'Gifts',
  badge: 'GIFTS',
  category: 'telegram',
  subtitle: 'Telegram Gifts · @username ga sovg‘a',
  inputType: 'username',
  inputLabel: { uz: 'Qabul qiluvchi @username', ru: '@username получателя', en: 'Recipient @username' },
  inputPlaceholder: '@username',
  requiresServer: false,
  soraService: 'gmvgsbfg4',
  packs: giftsCat.items
    .filter((it) => it.available !== false)
    .map((it) => {
      const meta = giftMeta[String(it.item)] || { id: `tg_gift_${it.item}`, name: `Sovg‘a ${it.item}` };
      const stars = Math.round(it.price / 200);
      return {
        id: meta.id,
        label: `${stars} Stars · ${meta.name}`,
        amount: 1,
        unit: 'Gift',
        priceUzs: markPrice(it.your_price),
        sora: { service: 'gmvgsbfg4', item: String(it.item), type: 'gift', expectedSoraPrice: it.your_price },
      };
    }),
};

const nftGiftCollections = cat('gmw3wk8p9').collections || [];
const nftGiftItems = JSON.parse(fs.readFileSync(path.join(SNAP, 'nftgift-2.json'), 'utf8')).items || [];
const nftGiftService = {
  id: 'tg-nft',
  name: 'NFT Gifts',
  badge: 'NFT',
  category: 'telegram',
  subtitle: 'Telegram NFT Gifts · @username ga',
  inputType: 'username',
  inputLabel: { uz: 'Qabul qiluvchi @username', ru: '@username получателя', en: 'Recipient @username' },
  inputPlaceholder: '@username',
  requiresServer: false,
  soraService: 'gmw3wk8p9',
  packs: nftGiftItems.map((it) => ({
    id: `tg_nft_${String(it.item).toLowerCase().replace(/[^a-z0-9]+/g, '_')}`,
    label: `${clean(it.name)} NFT Gift (#${it.number})`,
    amount: 1,
    unit: 'NFT',
    priceUzs: markPrice(it.your_price),
    sora: {
      service: 'gmw3wk8p9',
      item: String(it.item),
      collection: String(nftGiftCollections.find((c) => c.name === it.name)?.collection || ''),
      type: 'nft',
      expectedSoraPrice: it.your_price,
    },
  })),
};

const nftRentService = {
  id: 'nft-rent',
  name: 'NFT Arenda',
  badge: 'TON',
  category: 'telegram',
  subtitle: 'Telegram NFT sovg‘a ijarasi · TON orqali',
  inputType: 'player_id',
  inputLabel: { uz: 'NFT manzili', ru: 'Адрес NFT', en: 'NFT address' },
  inputPlaceholder: 'EQ...',
  requiresServer: false,
  soraService: 'gmwtikchw',
  packs: [],
};

const numbersCat = cat('gmvdhk2hr');
const regionNames = new Intl.DisplayNames(['uz'], { type: 'region' });
const numberCodes = { UZ: 'O‘zbekiston' };
const numbersService = {
  id: 'tg-numbers',
  name: 'TG Numbers',
  badge: 'RAQAM',
  category: 'telegram',
  subtitle: 'Telegram virtual raqamlar · Davlat bo‘yicha',
  inputType: 'username',
  inputLabel: { uz: 'Aloqa uchun @username', ru: 'Ваш @username для связи', en: 'Your contact @username' },
  inputPlaceholder: '@username',
  requiresServer: false,
  soraService: 'gmvdhk2hr',
  packs: numbersCat.items
    .filter((it) => it.available !== false)
    .map((it) => {
      const code = String(it.item);
      const country = numberCodes[code] || regionNames.of(code) || clean(it.name);
      return {
        id: `tgnum_${code}`,
        label: `${country} — Telegram raqam`,
        amount: 1,
        unit: 'Raqam',
        priceUzs: markPrice(it.your_price),
        sora: null,
      };
    }),
};

const giveawayCat = cat('gmwd4vx8j');
const giveawayPacks = [];
const premMonths = { 3: '3m', 6: '6m', 12: '12m' };
for (const p of giveawayCat.premium.prices) {
  const key = premMonths[p.months];
  for (const winners of [1, 2, 3]) {
    giveawayPacks.push({
      id: `tg_gw_prem_${key}_${winners}`,
      label: `${p.months} oy Premium · ${winners} g‘olib`,
      amount: winners,
      unit: 'G‘olib',
      priceUzs: markPrice(p.your_price_per_winner * winners),
      sora: null,
    });
  }
}
for (const pkg of giveawayCat.stars.packages) {
  for (const winners of [1, 2, 3, 4, 5]) {
    giveawayPacks.push({
      id: `tg_gw_stars_${pkg.stars}_${winners}`,
      label: `${fmtNum(pkg.stars)} Stars · ${winners} g‘olib`,
      amount: winners,
      unit: 'G‘olib',
      priceUzs: markPrice(pkg.your_price * winners),
      sora: null,
    });
  }
}
const giveawayService = {
  id: 'tg-giveaway',
  name: 'Giveaway',
  badge: 'YANGI',
  category: 'telegram',
  subtitle: 'Telegram kanal uchun Premium va Stars giveaway',
  inputType: 'username',
  inputLabel: { uz: 'Kanal @username manzili', ru: '@username канала', en: 'Channel @username' },
  inputPlaceholder: '@kanal_nomi',
  requiresServer: false,
  soraService: null,
  packs: giveawayPacks,
};

const accountService = {
  id: 'tg-account',
  name: 'TG Account',
  badge: 'GARANT',
  category: 'telegram',
  subtitle: 'Kafolatli Telegram hisoblar',
  inputType: 'username',
  inputLabel: { uz: 'Aloqa uchun @username', ru: 'Ваш @username для связи', en: 'Your contact @username' },
  inputPlaceholder: '@username',
  requiresServer: false,
  soraService: null,
  packs: [
    { id: 'tg_acc_uz', label: 'UZ Raqamli Account (Garant)', amount: 1, unit: 'Acc', priceUzs: 45000, sora: null },
    { id: 'tg_acc_us', label: 'USA / Global Account', amount: 1, unit: 'Acc', priceUzs: 35000, sora: null },
    { id: 'tg_acc_aged', label: 'Eski (Aged) Telegram Account', amount: 1, unit: 'Acc', priceUzs: 85000, sora: null },
  ],
};

// ================= SMM =================
const SMM_SPECS = [
  {
    id: 'smm-telegram',
    name: 'Telegram',
    group: 'tg',
    subtitle: 'Obunachi, ko‘rish, reaksiya · havola orqali',
    inputLabel: { uz: 'Telegram kanal yoki post havolasi', ru: 'Ссылка на канал или пост Telegram', en: 'Telegram channel or post link' },
    placeholder: 'https://t.me/kanal_nomi',
    packs: [
      ['smm_tg_views_1k', 'tg-view', 'e9e9f505df97', 1000, 'Views'],
      ['smm_tg_react_1k', 'tg_react_mix', '542a4bbe8622', 1000, 'React'],
      ['smm_tg_sub_1k', 'tg_sub_std', 'c435a22620e0', 1000, 'Sub'],
      ['smm_tg_sub_uz_1k', 'tg_sub_uz', 'ebd94f41a6de', 1000, 'Sub'],
      ['smm_tg_sub_ru_1k', 'tg_sub_ru', 'c886ea2c2bbf', 1000, 'Sub'],
      ['smm_tg_sub_premium_1k', 'tg_sub_prem', '20aa11782660', 1000, 'Sub'],
      ['smm_tg_sub_online_1k', 'tg_sub_onl', '3580df4269fc', 1000, 'Sub'],
      ['smm_tg_sub_real_100', 'tg_sub_real', '19b75acbeee1', 100, 'Sub'],
      ['smm_tg_comments_1k', 'tg_com_emo', 'e9e6258c0ce4', 1000, 'Comments'],
      ['smm_tg_shares_1k', 'tg_share_std', 'bf6e7e964714', 1000, 'Shares'],
      ['smm_tg_start_1k', 'tg_start_std', '2f73d17c8600', 1000, 'Starts'],
      ['smm_tg_boost_100', 'tg_boost_pub', '3d9bbb4a7dda', 100, 'Boost'],
      ['smm_tg_history_1k', 'tg_story_v', '804f89f9c0ad', 1000, 'Views'],
      ['smm_tg_voice_1k', 'tg_vote_poll', '3f25ab4bb189', 1000, 'Voices'],
      ['smm_tg_auto_1k', 'tg_auto_view', '41f973bbe8bc', 1000, 'Auto'],
    ],
  },
  {
    id: 'smm-instagram',
    name: 'Instagram',
    group: 'ig',
    subtitle: 'Ko‘rish, layk, obunachi · havola orqali',
    inputLabel: { uz: 'Instagram profil yoki post havolasi', ru: 'Ссылка на профиль или пост Instagram', en: 'Instagram profile or post link' },
    placeholder: 'https://instagram.com/username',
    packs: [
      ['smm_ig_views_1k', 'ig_aee3384ea3', '87a9175b076b', 1000, 'Views'],
      ['smm_ig_reels_10k', 'ig_aee3384ea3', '87a9175b076b', 10000, 'Views'],
      ['smm_ig_stories_1k', 'ig_71e8268d8c', '7f0f677784e0', 1000, 'Views'],
      ['smm_ig_sub_1k', 'ig_67a0f0f892', '5c2cab7d7288', 1000, 'Followers'],
      ['smm_ig_sub_refill_1k', 'ig_67a0f0f892', 'f290e64070ff', 1000, 'Followers'],
      ['smm_ig_comments_100', 'ig_a0fcdd6513', 'b8ccc35e8b3d', 100, 'Comments'],
    ],
  },
  {
    id: 'smm-youtube',
    name: 'YouTube',
    group: 'yt',
    subtitle: 'Ko‘rish, layk, obunachi · havola orqali',
    inputLabel: { uz: 'YouTube video yoki kanal havolasi', ru: 'Ссылка на видео или канал YouTube', en: 'YouTube video or channel link' },
    placeholder: 'https://youtube.com/watch?v=...',
    packs: [
      ['smm_yt_views_1k', 'yt_cb54022b3c', '5a2aaa3c112b', 1000, 'Views'],
      ['smm_yt_like_1k', 'yt_d3f31c1b73', 'd875f9e05071', 1000, 'Likes'],
      ['smm_yt_sub_100', 'yt_734c79d5f6', '9a33345c0532', 100, 'Sub'],
      ['smm_yt_comments_100', 'yt_099e108667', 'cd130454fdae', 100, 'Comments'],
      ['smm_yt_shares_1k', 'yt_6d638e4658', '415fb0d7aea4', 1000, 'Shares'],
      ['smm_yt_watch_hours_100', 'yt_90d77a84b2', '6850b4814f6b', 100, 'Hours'],
    ],
  },
  {
    id: 'smm-tiktok',
    name: 'TikTok',
    group: 'tt',
    subtitle: 'Ko‘rish, layk, obunachi · havola orqali',
    inputLabel: { uz: 'TikTok video yoki profil havolasi', ru: 'Ссылка на видео или профиль TikTok', en: 'TikTok video or profile link' },
    placeholder: 'https://tiktok.com/@username',
    packs: [
      ['smm_tt_views_10k', 'tt_e5a66bd153', '11c28af13049', 10000, 'Views'],
      ['smm_tt_like_1k', 'tt_c60f874346', '713fd6e27f91', 1000, 'Likes'],
      ['smm_tt_sub_1k', 'tt_4d7ba81eb0', '9613d273ef55', 1000, 'Sub'],
    ],
  },
];

const smmCatalog = cat('gmwn1vlfv');
const smmServices = SMM_SPECS.map((spec) => {
  const groupCats = smmCatalog.categories.filter((c) => c.group === spec.group);
  const minFrom = Math.min(...groupCats.map((c) => c.your_from_price_per_1000));
  const packs = spec.packs.map(([id, file, itemId, amount, unit]) => {
    const j = smm(file);
    const item = (j.items || []).find((x) => String(x.item) === itemId);
    if (!item) throw new Error(`SMM item not found: ${file} ${itemId}`);
    if (amount > item.max) throw new Error(`SMM amount ${amount} > max ${item.max} for ${file} ${itemId}`);
    if (amount < item.min) throw new Error(`SMM amount ${amount} < min ${item.min} for ${file} ${itemId}`);
    const cost = (item.your_price_per_1000 * amount) / 1000;
    return {
      id,
      label: `${fmtNum(amount)} ${clean(item.name)}`,
      amount,
      unit,
      priceUzs: markPrice(cost),
      sora: { service: 'gmwn1vlfv', category: j.category, item: itemId, quantity: amount, type: 'smm', expectedSoraPrice: Math.round(cost) },
    };
  });
  return {
    id: spec.id,
    name: spec.name,
    badge: String(groupCats.length),
    category: 'smm',
    subtitle: `${fmtNum(markPrice(minFrom))} so‘m dan · ${spec.subtitle}`,
    inputType: 'url',
    inputLabel: spec.inputLabel,
    inputPlaceholder: spec.placeholder,
    requiresServer: false,
    soraService: 'gmwn1vlfv',
    packs,
  };
});

// ================= AI SHOP =================
const aiCat = cat('gmwote9gp');
const aiService = {
  id: 'ai-shop',
  name: 'AI Shop',
  badge: 'AI',
  category: 'ai',
  subtitle: 'ChatGPT, Claude, CapCut, Gemini, VEO va boshqa AI xizmatlar',
  inputType: 'username',
  inputLabel: { uz: 'Buyurtma uchun @username', ru: 'Ваш @username для связи', en: 'Your contact @username' },
  inputPlaceholder: '@username',
  requiresServer: false,
  soraService: 'gmwote9gp',
  packs: aiCat.items
    .filter((it) => it.available !== false)
    .map((it) => ({
      id: `ai_${it.item}`,
      label: clean(it.name),
      amount: 1,
      unit: 'AI',
      priceUzs: markPrice(it.your_price),
      sora: { service: 'gmwote9gp', item: String(it.item), type: 'shop', expectedSoraPrice: it.your_price },
    })),
};

const steamService = {
  id: 'steam',
  name: 'Steam',
  badge: 'GLOBAL',
  category: 'cards',
  subtitle: 'Steam hamyon to‘ldirish · Login orqali',
  inputType: 'player_id',
  inputLabel: { uz: 'Steam Login (nikneyim emas)', ru: 'Логин Steam (не никнейм)', en: 'Steam Login (not display name)' },
  inputPlaceholder: 'steam_login',
  requiresServer: false,
  soraService: null,
  packs: [
    { id: 'steam_5', label: '5 USD Hamyon', amount: 5, unit: 'USD', priceUzs: 68000, sora: null },
    { id: 'steam_10', label: '10 USD Hamyon', amount: 10, unit: 'USD', priceUzs: 134000, sora: null },
    { id: 'steam_20', label: '20 USD Hamyon', amount: 20, unit: 'USD', priceUzs: 266000, sora: null },
    { id: 'steam_50', label: '50 USD Hamyon', amount: 50, unit: 'USD', priceUzs: 659000, sora: null },
  ],
};

const CATALOG = [
  ...games,
  starsService,
  premiumService,
  giftsService,
  nftGiftService,
  nftRentService,
  numbersService,
  giveawayService,
  accountService,
  ...smmServices,
  aiService,
  steamService,
];

// ================= EMIT _catalog-map.js =================
const q = (v) => JSON.stringify(v);

function emitPack(p, ind) {
  const base = `{ id: ${q(p.id)}, label: ${q(p.label)}, amount: ${p.amount}, unit: ${q(p.unit)}, priceUzs: ${p.priceUzs}${p.sora ? ',' : ' },'}`;
  if (!p.sora) return `${ind}${base}`;
  const s = p.sora;
  const sp = [`service: ${q(s.service)}`];
  if (s.category) sp.push(`category: ${q(s.category)}`);
  if (s.collection) sp.push(`collection: ${q(s.collection)}`);
  if (s.item) sp.push(`item: ${q(String(s.item))}`);
  if (s.quantity) sp.push(`quantity: ${s.quantity}`);
  sp.push(`type: ${q(s.type)}`);
  if (s.expectedSoraPrice) sp.push(`expectedSoraPrice: ${Math.round(s.expectedSoraPrice)}`);
  const inline = `${base} sora: { ${sp.join(', ')} } },`;
  if (inline.length <= 200) return `${ind}${inline}`;
  return `${ind}{ id: ${q(p.id)}, label: ${q(p.label)}, amount: ${p.amount}, unit: ${q(p.unit)}, priceUzs: ${p.priceUzs},\n${ind}  sora: { ${sp.join(', ')} } },`;
}

function emitService(s, ind = '  ') {
  const lines = [];
  lines.push(`${ind}{`);
  lines.push(`${ind}  id: ${q(s.id)},`);
  lines.push(`${ind}  name: ${q(s.name)},`);
  lines.push(`${ind}  badge: ${q(s.badge || '')},`);
  lines.push(`${ind}  category: ${q(s.category)},`);
  lines.push(`${ind}  subtitle: ${q(s.subtitle)},`);
  lines.push(`${ind}  inputType: ${q(s.inputType)},`);
  lines.push(`${ind}  inputLabel: { uz: ${q(s.inputLabel.uz)}, ru: ${q(s.inputLabel.ru)}, en: ${q(s.inputLabel.en)} },`);
  lines.push(`${ind}  inputPlaceholder: ${q(s.inputPlaceholder)},`);
  lines.push(`${ind}  requiresServer: ${s.requiresServer ? 'true' : 'false'},`);
  if (s.serverLabel) lines.push(`${ind}  serverLabel: { uz: ${q(s.serverLabel.uz)}, ru: ${q(s.serverLabel.ru)}, en: ${q(s.serverLabel.en)} },`);
  if (s.serverPlaceholder) lines.push(`${ind}  serverPlaceholder: ${q(s.serverPlaceholder)},`);
  lines.push(`${ind}  soraService: ${s.soraService ? q(s.soraService) : 'null'},`);
  lines.push(`${ind}  packs: [`);
  for (const p of s.packs) lines.push(emitPack(p, `${ind}    `));
  lines.push(`${ind}  ],`);
  lines.push(`${ind}},`);
  return lines.join('\n');
}

const soraServicesLiteral = `{
  'tg-stars': { service: 'gmvci7pul', name: 'STARS', type: 'telegram', fields: ['quantity', 'target'] },
  'tg-premium': { service: 'gmvci8gu6', name: 'PREMIUM', type: 'telegram', fields: ['item', 'target'] },
  'tg-gifts': { service: 'gmvgsbfg4', name: 'GIFTS', type: 'gift', fields: ['item', 'target'] },
  'tg-nft': { service: 'gmw3wk8p9', name: 'NFT GIFTS', type: 'nft', fields: ['collection', 'item', 'target'] },
  'tg-numbers': { service: 'gmvdhk2hr', name: 'TG NUMBERS', type: 'number' },
  'tg-giveaway': { service: 'gmwd4vx8j', name: 'GIVEAWAY', type: 'giveaway' },
  smm: { service: 'gmwn1vlfv', name: 'SMM XIZMATLAR', type: 'smm', fields: ['item', 'quantity', 'link'] },
  'ai-shop': { service: 'gmwote9gp', name: 'AI SHOP', type: 'shop', fields: ['item'] },
  'nft-rent': { service: 'gmwtikchw', name: 'NFT ARENDA', type: 'nft_rent' },
  pubg: { service: 'cgs_pubgmobile', name: 'PUBG MOBILE', type: 'game', fields: ['item', 'player_id'] },
  freefire: { service: 'cgs_freefire', name: 'FREE FIRE', type: 'game', fields: ['item', 'player_id'] },
  mlbb: { service: 'cgs_mobilelegendsru', name: 'MOBILE LEGENDS', type: 'game', fields: ['item', 'player_id', 'server'] },
  roblox: { service: 'cgs_roblox', name: 'ROBLOX', type: 'game', fields: ['item', 'player_id'] },
  standoff2: { service: 'cgs_standoff2', name: 'STANDOFF 2', type: 'game', fields: ['item', 'player_id'] },
  clashofclans: { service: 'cgs_clashofclans', name: 'CLASH OF CLANS', type: 'game', fields: ['item', 'player_id'] },
  steam: { service: 'cgs_steam', name: 'STEAM', type: 'game', fields: ['amount', 'player_id'] },
};`;

const mapFile = `/**
 * Server-side authoritative catalog and Sora Reseller API mapping.
 *
 * Every priceUzs is generated from the live Sora Reseller catalog:
 *   priceUzs = Sora "your_price" (wholesale) + PRICE_MARKUP_PERCENT, rounded up (100 so'm).
 * The same markup is applied to every service, so prices stay uniform.
 * Only items that are currently available in Sora are listed.
 * Regenerate with \`node scripts/sync-sora-catalog.mjs\`.
 */

import { PRICE_MARKUP_PERCENT, markPrice } from './pricing.js';

export { PRICE_MARKUP_PERCENT, markPrice };

export const SORA_SERVICES = ${soraServicesLiteral}

export const PAYMENT_CARD = {
  number: '4916 9903 5856 6955',
  holder: 'OLMOS PAY',
  bank: 'Karta',
};

export const CATALOG = [
${CATALOG.map((s) => emitService(s)).join('\n')}
];

export function calculatePackCoins() {
  return 0;
}

export function resolveCatalogPack(gameId, packId, priceOverrides = {}, disabledPackIds = []) {
  const game = CATALOG.find((g) => g.id === gameId);
  if (!game) return null;
  const pack = game.packs.find((p) => p.id === packId);
  if (!pack || disabledPackIds.includes(\`\${game.id}:\${pack.id}\`)) return null;
  const override = Number(priceOverrides?.[game.id]?.[pack.id]);
  const priceUzs = Number.isSafeInteger(override) && override > 0
    ? override
    : Math.round(Number(pack.priceUzs));
  const coinsReward = calculatePackCoins({
    amount: pack.amount,
    unit: pack.unit,
    category: game.category,
    priceUzs,
  });
  return {
    gameId: game.id,
    gameName: game.name,
    category: game.category,
    inputType: game.inputType,
    requiresServer: Boolean(game.requiresServer),
    packId: pack.id,
    packLabel: pack.label,
    amount: Number(pack.amount),
    unit: pack.unit,
    priceUzs,
    coinsReward,
    sora: pack.sora
      ? {
          service: String(pack.sora.service),
          collection: pack.sora.collection ? String(pack.sora.collection) : '',
          item: pack.sora.item ? String(pack.sora.item) : '',
          quantity: pack.sora.quantity ? Math.round(Number(pack.sora.quantity)) : undefined,
          type: String(pack.sora.type || 'game'),
          region: pack.sora.region ? String(pack.sora.region) : '',
          expectedSoraPrice: pack.sora.expectedSoraPrice
            ? Math.round(Number(pack.sora.expectedSoraPrice))
            : undefined,
        }
      : null,
  };
}

export function getPublicCatalog(priceOverrides = {}, disabledPackIds = [], includeDisabled = false) {
  return CATALOG.map((game) => ({
    id: game.id,
    name: game.name,
    badge: game.badge || '',
    category: game.category,
    subtitle: game.subtitle,
    inputType: game.inputType,
    inputLabel: game.inputLabel,
    inputPlaceholder: game.inputPlaceholder,
    requiresServer: Boolean(game.requiresServer),
    serverLabel: game.serverLabel || null,
    serverPlaceholder: game.serverPlaceholder || null,
    soraService: game.soraService,
    packs: game.packs
      .filter((pack) => includeDisabled || !disabledPackIds.includes(\`\${game.id}:\${pack.id}\`))
      .map((p) => {
        const override = Number(priceOverrides?.[game.id]?.[p.id]);
        const priceUzs = Number.isSafeInteger(override) && override > 0 ? override : p.priceUzs;
        return {
          id: p.id,
          label: p.label,
          amount: p.amount,
          unit: p.unit,
          priceUzs,
          coinsReward: calculatePackCoins({
            amount: p.amount,
            unit: p.unit,
            category: game.category,
            priceUzs,
          }),
          autoDelivery: Boolean(p.sora && p.sora.service && (p.sora.item || p.sora.quantity)),
        };
      }),
  }));
}
`;

fs.writeFileSync(path.join(ROOT, '_catalog-map.js'), mapFile);

// ================= EMIT data/catalog.ts =================
const tsGames = CATALOG.map((s) => ({
  id: s.id,
  name: s.name,
  badge: s.badge || '',
  category: s.category,
  subtitle: s.subtitle,
  inputType: s.inputType,
  inputLabel: s.inputLabel,
  inputPlaceholder: s.inputPlaceholder,
  requiresServer: Boolean(s.requiresServer),
  ...(s.serverLabel ? { serverLabel: s.serverLabel, serverPlaceholder: s.serverPlaceholder } : {}),
  packs: s.packs.map((p) => ({
    id: p.id,
    label: p.label,
    amount: p.amount,
    unit: p.unit,
    priceUzs: p.priceUzs,
    autoDelivery: Boolean(p.sora && p.sora.service && (p.sora.item || p.sora.quantity)),
  })),
}));

function emitTsGame(g) {
  const lines = [];
  lines.push('  {');
  lines.push(`    id: ${q(g.id)},`);
  lines.push(`    name: ${q(g.name)},`);
  lines.push(`    badge: ${q(g.badge)},`);
  lines.push(`    category: ${q(g.category)},`);
  lines.push(`    subtitle: ${q(g.subtitle)},`);
  lines.push(`    inputType: ${q(g.inputType)},`);
  lines.push(`    inputLabel: { uz: ${q(g.inputLabel.uz)}, ru: ${q(g.inputLabel.ru)}, en: ${q(g.inputLabel.en)} },`);
  lines.push(`    inputPlaceholder: ${q(g.inputPlaceholder)},`);
  lines.push(`    requiresServer: ${g.requiresServer ? 'true' : 'false'},`);
  if (g.serverLabel) lines.push(`    serverLabel: { uz: ${q(g.serverLabel.uz)}, ru: ${q(g.serverLabel.ru)}, en: ${q(g.serverLabel.en)} },`);
  if (g.serverPlaceholder) lines.push(`    serverPlaceholder: ${q(g.serverPlaceholder)},`);
  lines.push('    packs: [');
  for (const p of g.packs) {
    lines.push(`      { id: ${q(p.id)}, label: ${q(p.label)}, amount: ${p.amount}, unit: ${q(p.unit)}, priceUzs: ${p.priceUzs}${p.autoDelivery ? ', autoDelivery: true' : ''} },`);
  }
  lines.push('    ],');
  lines.push('  },');
  return lines.join('\n');
}

const tsFile = `import type { GameItem } from '../types';

export const CARD_INFO = {
  number: '4916 9903 5856 6955',
  holder: 'OLMOS PAY',
  bank: 'Karta',
};

export const BANNER_IMAGES = [
  '/src/assets/images/banner_battle_gold_1794925891592.jpg',
  '/src/assets/images/banner_stars_gold_1794925892991.jpg',
  '/src/assets/images/banner_vault_cards_1794925894635.jpg',
];

export const DEFAULT_GAMES: GameItem[] = [
${tsGames.map(emitTsGame).join('\n')}
];
`;

fs.writeFileSync(path.join(ROOT, 'data', 'catalog.ts'), tsFile);

console.log('Services:', CATALOG.length);
for (const s of CATALOG) {
  const hasPacks = s.packs.length > 0;
  const min = hasPacks ? Math.min(...s.packs.map((p) => p.priceUzs)) : 0;
  console.log(`  ${s.id.padEnd(16)} ${String(s.category).padEnd(9)} packs=${String(s.packs.length).padEnd(3)} from=${hasPacks ? fmtNum(min) : 'live'}`);
}
console.log('total packs:', CATALOG.reduce((a, s) => a + s.packs.length, 0));
