import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateSmmPrice } from './smm-pricing.js';
import { PRICE_MARKUP_PERCENT, getPublicCatalog, resolveCatalogPack } from './_catalog-map.js';
import { resolveNftRentPack } from './nft-rent.js';

const markPrice = (cost) => {
  const raw = Math.round(((cost * (100 + PRICE_MARKUP_PERCENT)) / 100) * 100) / 100;
  if (raw < 1000) return Math.ceil(raw / 10) * 10;
  return Math.ceil(raw / 100) * 100;
};

test('scales SMM prices proportionally from the catalog base quantity', () => {
  assert.equal(calculateSmmPrice(1_000, 1_000, 1_000), 1_000);
  assert.equal(calculateSmmPrice(10_000, 1_000, 1_000), 10_000);
  assert.equal(calculateSmmPrice(10_000, 10_000, 3_000), 3_000);
  assert.equal(calculateSmmPrice(1_000, 500, 15_000), 30_000);
});

test('rejects invalid SMM price inputs', () => {
  assert.equal(calculateSmmPrice(0, 1_000, 1_000), 0);
  assert.equal(calculateSmmPrice(1_000, 0, 1_000), 0);
  assert.equal(calculateSmmPrice(1_000.5, 1_000, 1_000), 0);
});

test('quotes customer-selected quantities from the SMM base pack', () => {
  const pack = resolveCatalogPack('smm-instagram', 'smm_ig_comments_100');
  assert.equal(pack.amount, 100);
  assert.equal(pack.priceUzs, markPrice((76_000 * 100) / 1000));
  assert.equal(calculateSmmPrice(250, pack.amount, pack.priceUzs), Math.ceil((pack.priceUzs * 250) / 100));
});

test('every Sora-mapped pack uses the same wholesale + markup price rule', () => {
  const catalog = getPublicCatalog({}, []);
  let checked = 0;
  for (const game of catalog) {
    for (const pack of game.packs) {
      const resolved = resolveCatalogPack(game.id, pack.id);
      if (!resolved.sora || !resolved.sora.expectedSoraPrice) continue;
      assert.equal(resolved.priceUzs, markPrice(resolved.sora.expectedSoraPrice), `${game.id}:${pack.id}`);
      checked += 1;
    }
  }
  assert.ok(checked > 150, `expected the whole Sora catalog to be mapped, checked ${checked}`);
});

test('includes every Sora game and service with available items', () => {
  const catalog = getPublicCatalog({}, []);
  const ids = catalog.map((game) => game.id);
  for (const id of ['pubg', 'freefire', 'mlbb', 'roblox', 'standoff2', 'clashofclans', 'steam', 'tg-stars', 'tg-premium', 'tg-gifts', 'tg-nft', 'tg-numbers', 'tg-giveaway', 'smm-telegram', 'smm-instagram', 'smm-youtube', 'smm-tiktok', 'ai-shop']) {
    assert.ok(ids.includes(id), `missing service ${id}`);
    assert.ok(catalog.find((game) => game.id === id).packs.length > 0, `service ${id} has no packs`);
  }
  const pubg = catalog.find((game) => game.id === 'pubg');
  assert.equal(pubg.packs.find((pack) => pack.id === 'pubg_60').priceUzs, markPrice(12_730));
});

test('lists NFT ARENDA as a dynamic rental service', () => {
  const catalog = getPublicCatalog({}, []);
  const nftRent = catalog.find((game) => game.id === 'nft-rent');
  assert.ok(nftRent, 'missing NFT ARENDA service');
  assert.equal(nftRent.category, 'telegram');
  assert.equal(nftRent.packs.length, 0);
});

test('resolves NFT ARENDA rental price with the shared markup rule', async () => {
  const collection = 'EQA9OncWIb9gRgD7LDl_Jc5E34Rx4DeGUyQD-LR4TNKESjG1';
  const item = 'EQA6kalG9zoIPNQndUbECaX7ISlBI3BEsVBxGstNuZv_Ixd7';
  const res = await resolveNftRentPack({ collection, item, days: 7 });
  assert.equal(res.ok, true);
  assert.equal(res.pack.priceUzs, markPrice(209 * 7));
  assert.equal(res.pack.sora.type, 'nft_rent');
  assert.equal(res.pack.sora.days, 7);
  assert.ok(res.pack.packLabel.includes('7 kun'));
  const tooLong = await resolveNftRentPack({ collection, item, days: 100 });
  assert.equal(tooLong.ok, false);
});

test('marks only Sora-mapped products for automatic delivery', () => {
  const catalog = getPublicCatalog({}, []);
  const findPack = (gameId, packId) => catalog.find((game) => game.id === gameId).packs.find((pack) => pack.id === packId);
  assert.equal(findPack('pubg', 'pubg_60').autoDelivery, true);
  assert.equal(findPack('mlbb', 'ml_twilight').autoDelivery, true);
  assert.equal(findPack('tg-gifts', 'tg_gift_100_ring').autoDelivery, true);
  assert.equal(findPack('smm-telegram', 'smm_tg_sub_ru_1k').autoDelivery, true);
  assert.equal(findPack('tg-numbers', 'tgnum_UZ').autoDelivery, false);
  assert.equal(findPack('tg-giveaway', 'tg_gw_stars_500_5').autoDelivery, false);
});

test('disabled packs are hidden publicly and rejected for checkout', () => {
  const disabledPackIds = ['pubg:pubg_60'];
  const publicPubg = getPublicCatalog({}, disabledPackIds).find((game) => game.id === 'pubg');
  const adminPubg = getPublicCatalog({}, disabledPackIds, true).find((game) => game.id === 'pubg');
  assert.equal(publicPubg.packs.some((pack) => pack.id === 'pubg_60'), false);
  assert.equal(adminPubg.packs.some((pack) => pack.id === 'pubg_60'), true);
  assert.equal(resolveCatalogPack('pubg', 'pubg_60', {}, disabledPackIds), null);
});

test('applies validated per-package price overrides to the public and checkout catalogs', () => {
  const overrides = { 'tg-stars': { tg_stars_50: 12_345 } };
  assert.equal(resolveCatalogPack('tg-stars', 'tg_stars_50', overrides).priceUzs, 12_345);
  const stars = getPublicCatalog(overrides).find((game) => game.id === 'tg-stars');
  assert.equal(stars.packs.find((pack) => pack.id === 'tg_stars_50').priceUzs, 12_345);
  assert.equal(resolveCatalogPack('tg-stars', 'tg_stars_50', { 'tg-stars': { tg_stars_50: -1 } }).priceUzs, markPrice(190 * 50));
});
