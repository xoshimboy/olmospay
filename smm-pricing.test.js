import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateSmmPrice } from './smm-pricing.js';
import { getPublicCatalog, resolveCatalogPack } from './_catalog-map.js';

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

test('quotes customer-selected quantities for manually fulfilled SMM catalog items', () => {
  const pack = resolveCatalogPack('smm-instagram', 'smm_ig_shares_1k');
  assert.equal(pack.sora, null);
  assert.equal(pack.amount, 1_000);
  assert.equal(calculateSmmPrice(2_500, pack.amount, pack.priceUzs), 525);
});

test('uses the supplied +5% price list across Telegram and SMM products', () => {
  assert.equal(resolveCatalogPack('tg-stars', 'tg_stars_50').priceUzs, 13_650);
  assert.equal(resolveCatalogPack('tg-stars', 'tg_stars_75').priceUzs, 20_475);
  assert.equal(resolveCatalogPack('tg-premium', 'tg_prem_3m').priceUzs, 196_350);
  assert.equal(resolveCatalogPack('tg-premium', 'tg_prem_6m').priceUzs, 262_500);
  assert.equal(resolveCatalogPack('tg-premium', 'tg_prem_12m').priceUzs, 475_650);
  assert.equal(resolveCatalogPack('tg-gifts', 'tg_gift_15').priceUzs, 4_095);
  assert.equal(resolveCatalogPack('tg-gifts', 'tg_gift_50_rocket').priceUzs, 13_650);
  assert.equal(resolveCatalogPack('tg-giveaway', 'tg_gw_stars_500_5').priceUzs, 682_500);
  assert.equal(resolveCatalogPack('smm-telegram', 'smm_tg_views_1k').priceUzs, 105);
  assert.equal(resolveCatalogPack('smm-telegram', 'smm_tg_sub_1k').priceUzs, 3_570);
  assert.equal(resolveCatalogPack('smm-telegram', 'smm_tg_sub_premium_geo_1k').priceUzs, 96_180);
  assert.equal(resolveCatalogPack('smm-telegram', 'smm_tg_comments_1k').priceUzs, 17_535);
  assert.equal(resolveCatalogPack('smm-instagram', 'smm_ig_views_1k').priceUzs, 105);
  assert.equal(resolveCatalogPack('smm-instagram', 'smm_ig_sub_1k').priceUzs, 12_285);
  assert.equal(resolveCatalogPack('smm-instagram', 'smm_ig_comments_1k').priceUzs, 87_360);
  assert.equal(resolveCatalogPack('smm-instagram', 'smm_ig_stories_1k').priceUzs, 1_995);
  assert.equal(resolveCatalogPack('smm-youtube', 'smm_yt_views_1k').priceUzs, 8_820);
  assert.equal(resolveCatalogPack('smm-youtube', 'smm_yt_sub_1k').priceUzs, 34_965);
  assert.equal(resolveCatalogPack('smm-youtube', 'smm_yt_watch_hours_1k').priceUzs, 349_440);
});

test('marks only verified Sora product mappings for automatic delivery', () => {
  const catalog = getPublicCatalog({}, []);
  const findPack = (gameId, packId) => catalog.find((game) => game.id === gameId).packs.find((pack) => pack.id === packId);
  assert.equal(findPack('tg-gifts', 'tg_gift_100_ring').autoDelivery, true);
  assert.equal(findPack('smm-telegram', 'smm_tg_sub_ru_1k').autoDelivery, true);
  assert.equal(findPack('smm-telegram', 'smm_tg_sub_geo_1k').autoDelivery, false);
  assert.equal(findPack('smm-instagram', 'smm_ig_shares_1k').autoDelivery, false);
  assert.equal(findPack('smm-youtube', 'smm_yt_sub_1k').autoDelivery, false);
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
  assert.equal(resolveCatalogPack('tg-stars', 'tg_stars_50', { 'tg-stars': { tg_stars_50: -1 } }).priceUzs, 13_650);
});
