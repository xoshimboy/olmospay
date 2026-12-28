import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { markPrice } from './pricing.js';
import { soraRequest } from './_lib.js';

export const NFT_RENT_SERVICE_ID = 'gmwtikchw';
export const NFT_RENT_GAME_ID = 'nft-rent';

const SNAPSHOT_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'scripts', 'sora-snapshot');
const SNAPSHOT_ITEMS_DIR = path.join(SNAPSHOT_DIR, 'nft-rent');
const ADDRESS_RE = /^[A-Za-z0-9_-]{16,96}$/;
const CURSOR_RE = /^[A-Za-z0-9_\-=+/.]{1,512}$/;

function cleanAddress(value) {
  const raw = String(value || '').trim();
  return ADDRESS_RE.test(raw) ? raw : '';
}

function readSnapshot(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

function loadCollectionsFallback() {
  const snapshot = readSnapshot(path.join(SNAPSHOT_DIR, `cat-${NFT_RENT_SERVICE_ID}.json`));
  const all = Array.isArray(snapshot?.collections) ? snapshot.collections : [];
  let available = null;
  try {
    available = new Set(
      fs.readdirSync(SNAPSHOT_ITEMS_DIR)
        .filter((name) => name.endsWith('.json'))
        .map((name) => name.slice(0, -'.json'.length))
    );
  } catch {
    available = null;
  }
  return all.filter((entry) => !available || available.has(String(entry.collection)));
}

function loadItemsFallback(collection) {
  return readSnapshot(path.join(SNAPSHOT_ITEMS_DIR, `${collection}.json`));
}

const FALLBACK_META = { service: NFT_RENT_SERVICE_ID, name: 'NFT ARENDA', type: 'nft_rent' };

export async function fetchNftRentCatalog({ collection = '', cursor = '' } = {}) {
  const rawCollection = String(collection || '').trim();
  const collectionAddress = rawCollection ? cleanAddress(rawCollection) : '';
  if (rawCollection && !collectionAddress) {
    return { ok: false, status: 400, error: { code: 'invalid_collection', message: 'Kolleksiya manzili noto‘g‘ri' } };
  }
  const rawCursor = String(cursor || '').trim();
  const cursorToken = CURSOR_RE.test(rawCursor) ? rawCursor : '';

  const query = new URLSearchParams({ service: NFT_RENT_SERVICE_ID, lang: 'uz' });
  if (collectionAddress) query.set('collection', collectionAddress);
  if (cursorToken) query.set('cursor', cursorToken);

  const live = await soraRequest(`/catalog?${query.toString()}`, { method: 'GET', useCache: true });
  if (live.ok) return live;

  // Local dev and previews without Sora credentials read from the committed catalog snapshots.
  if (live.error?.code === 'sora_not_configured') {
    if (!collectionAddress) {
      return {
        ok: true,
        status: 200,
        data: { ok: true, ...FALLBACK_META, collections: loadCollectionsFallback() },
      };
    }
    const snapshot = cursorToken ? null : loadItemsFallback(collectionAddress);
    return {
      ok: true,
      status: 200,
      data: {
        ok: true,
        ...FALLBACK_META,
        collection: collectionAddress,
        next_cursor: null,
        items: Array.isArray(snapshot?.items) ? snapshot.items : [],
      },
    };
  }

  return live;
}

export async function resolveNftRentPack({ collection, item, days }) {
  const collectionAddress = cleanAddress(collection);
  const itemAddress = cleanAddress(item);
  const dayCount = Number(days);

  if (!collectionAddress) {
    return { ok: false, code: 'invalid_collection', error: 'Kolleksiya tanlanmagan yoki noto‘g‘ri' };
  }
  if (!itemAddress) {
    return { ok: false, code: 'invalid_item', error: 'NFT manzili noto‘g‘ri' };
  }
  if (!Number.isInteger(dayCount) || dayCount < 1 || dayCount > 365) {
    return { ok: false, code: 'invalid_days', error: 'Ijara muddati noto‘g‘ri' };
  }

  let found = null;
  let cursor = '';
  for (let page = 0; page < 6 && !found; page += 1) {
    const res = await fetchNftRentCatalog({ collection: collectionAddress, cursor });
    if (!res.ok) {
      return {
        ok: false,
        code: res.error?.code || 'catalog_unavailable',
        error: res.error?.message || 'NFT ARENDA katalogini yuklab bo‘lmadi',
      };
    }
    const items = Array.isArray(res.data?.items) ? res.data.items : [];
    found = items.find((entry) => String(entry.item) === itemAddress) || null;
    cursor = res.data?.next_cursor ? String(res.data.next_cursor) : '';
    if (!cursor) break;
  }

  if (!found) {
    return { ok: false, code: 'item_not_found', error: 'Tanlangan NFT topilmadi yoki ijaraga mavjud emas' };
  }
  if (found.available === false) {
    return { ok: false, code: 'item_unavailable', error: 'Tanlangan NFT hozirda ijaraga mavjud emas' };
  }

  const minDays = Math.max(1, Math.round(Number(found.min_days) || 1));
  const maxDays = Math.max(minDays, Math.round(Number(found.max_days) || minDays));
  if (dayCount < minDays || dayCount > maxDays) {
    return { ok: false, code: 'invalid_days', error: `Ijara muddati ${minDays}–${maxDays} kun oralig‘ida bo‘lishi kerak` };
  }

  const yourPricePerDay = Number(found.your_price_per_day);
  if (!Number.isFinite(yourPricePerDay) || yourPricePerDay <= 0) {
    return { ok: false, code: 'invalid_price', error: 'NFT narxi aniqlanmadi' };
  }

  const expectedSoraPrice = Math.round(yourPricePerDay * dayCount);
  const priceUzs = markPrice(expectedSoraPrice);
  const name = String(found.name || `NFT #${found.number || ''}`).trim();

  return {
    ok: true,
    item: {
      item: itemAddress,
      name,
      image: String(found.image || ''),
      minDays,
      maxDays,
      yourPricePerDay,
    },
    pack: {
      gameId: NFT_RENT_GAME_ID,
      gameName: 'NFT Arenda',
      category: 'telegram',
      inputType: 'player_id',
      requiresServer: false,
      packId: `nft_rent_${itemAddress}_${dayCount}`,
      packLabel: `${name} · ${dayCount} kun`,
      amount: dayCount,
      unit: 'kun',
      priceUzs,
      coinsReward: 0,
      sora: {
        service: NFT_RENT_SERVICE_ID,
        collection: collectionAddress,
        item: itemAddress,
        type: 'nft_rent',
        expectedSoraPrice,
        days: dayCount,
      },
    },
  };
}
