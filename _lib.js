import crypto from 'node:crypto';
import { AsyncLocalStorage } from 'node:async_hooks';
import { getStore } from '@netlify/blobs';
import { and, desc, eq, gt, like, lt, sql } from 'drizzle-orm';
import { getDatabase, olmosAppState, olmosOrders, olmosPromoCodes, olmosRateLimits } from './db.js';
import { CATALOG, PAYMENT_CARD, resolveCatalogPack } from './_catalog-map.js';
import { getCoinReward } from './data/coin-rewards.js';

const SORA_BASE_URL = (process.env.SORA_API_BASE || 'https://sorapay.uz/reseller/v1').replace(/\/+$/, '');
const MAX_RECEIPT_BYTES = 3 * 1024 * 1024; // Keep base64 JSON payload below Vercel's 4.5 MB function limit
const AUTH_MAX_AGE_SECONDS = 86400; // 24 hours
const CATALOG_CACHE_TTL_MS = 120_000; // 2 minutes (respecting 30 req/min Sora limit)
const ADMIN_TOKEN_TTL_SEC = 12 * 3600; // 12 hours

// In-memory fallback stores for local dev / unit tests when Netlify Blobs context is unavailable
const memoryOrders = new Map();
const memoryAllOrderRefs = [];
const memoryUserOrders = new Map();
const memoryOrderReceipts = new Map();
const memoryUserCoins = new Map();
const memoryTelegramCustomers = new Map();
const memoryRateLimits = new Map();
const memoryServiceMedia = new Map();
const memoryAdminMessageLogs = [];
let memoryCardSettings = null;
let memoryShopSettings = null;
const memoryPromoCodes = new Map();
const soraCache = new Map();
let telegramWebhookCheckedAt = 0;
let lastTelegramWebhookState = null;
let adminWebhookCheckedAt = 0;
let lastAdminWebhookState = null;
// Short in-memory TTL caches: storefront settings, card details and service
// covers barely change, while every app open and every order reads them from
// the database. Writes clear the matching cache immediately.
const STOREFRONT_CACHE_TTL_MS = 5_000;
const MEDIA_CACHE_TTL_MS = 10_000;
let storefrontSettingsCache = null;
let serviceMediaCache = null;
let cardSettingsCache = null;

async function getAppStateValue(key) {
  const database = getDatabase();
  if (!database) return null;
  const [row] = await database
    .select({ value: olmosAppState.value })
    .from(olmosAppState)
    .where(eq(olmosAppState.key, key))
    .limit(1);
  return row?.value ?? null;
}

async function setAppStateValue(key, value) {
  const database = getDatabase();
  if (!database) return null;
  await database
    .insert(olmosAppState)
    .values({ key, value, updatedAt: new Date() })
    .onConflictDoUpdate({
      target: olmosAppState.key,
      set: { value, updatedAt: new Date() },
    });
  if (key === 'storefront-settings') storefrontSettingsCache = null;
  else if (key === 'card-settings') cardSettingsCache = null;
  else if (String(key).startsWith('service-media:')) serviceMediaCache = null;
  return value;
}

export function getTelegramWebhookSecret() {
  const configured = String(process.env.TG_WEBHOOK_SECRET || '').trim();
  if (configured) return configured;
  const botToken = getShopBotToken() || String(process.env.TG_BOT_TOKEN || '');
  return botToken ? crypto.createHmac('sha256', botToken).update('olmos-pay-telegram-webhook').digest('hex') : '';
}

// Two bots share this backend: the shop bot talks to customers (Mini App,
// orders, notifications) while the receipt bot only delivers payment receipts
// to the admin. TG_BOT_TOKEN holds the receipt bot; TG_OLMOSPAY_BOT_TOKEN is
// the shop bot (@Olmospay_bot). TG_SHOP_BOT_TOKEN is kept as a fallback so a
// half-filled env setup still resolves both bots.
const botTokenScope = new AsyncLocalStorage();

function isTelegramBotToken(value) {
  return /^\d{4,}:[\w-]{8,}$/.test(String(value || '').trim());
}

export function getShopBotToken() {
  for (const raw of [process.env.TG_OLMOSPAY_BOT_TOKEN, process.env.TG_SHOP_BOT_TOKEN, process.env.TG_BOT_TOKEN]) {
    const token = String(raw || '').trim();
    if (isTelegramBotToken(token)) return token;
  }
  return '';
}

export function getAdminBotToken() {
  const shopToken = getShopBotToken();
  for (const raw of [process.env.TG_BOT_TOKEN, process.env.TG_SHOP_BOT_TOKEN]) {
    const token = String(raw || '').trim();
    if (isTelegramBotToken(token) && token !== shopToken) return token;
  }
  return shopToken;
}

export function hasSeparateShopBot() {
  const shopToken = getShopBotToken();
  return Boolean(shopToken) && shopToken !== getAdminBotToken();
}

export function runWithBotToken(token, callback) {
  const scoped = String(token || '').trim();
  return botTokenScope.run(scoped || undefined, callback);
}

export function resolveBotTokenForChat(chatId) {
  const adminId = String(process.env.TG_ADMIN_ID || '').trim();
  if (adminId && String(chatId || '') === adminId) return getAdminBotToken();
  return getShopBotToken();
}

export function getCorsHeaders(requestOrigin = '') {
  const allowedRaw = process.env.ALLOWED_ORIGIN || 'https://olmospay.vercel.app';
  const allowedList = allowedRaw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  for (const extra of [
    process.env.APP_URL,
    process.env.URL,
    process.env.VERCEL_PROJECT_PRODUCTION_URL,
    process.env.VERCEL_URL,
    'https://olmospay.vercel.app',
  ]) {
    const raw = String(extra || '').trim();
    if (!raw || raw.includes('MY_APP_URL')) continue;
    let clean;
    try {
      clean = raw.startsWith('http') ? new URL(raw).origin : `https://${raw}`;
    } catch {
      continue;
    }
    if (!allowedList.includes(clean)) allowedList.push(clean);
  }

  if (process.env.NODE_ENV !== 'production' || process.env.NETLIFY_DEV === 'true') {
    allowedList.push('http://localhost:3000', 'http://127.0.0.1:3000');
  }

  const origin = allowedList.includes(requestOrigin) ? requestOrigin : allowedList[0];
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, X-Tg-Init-Data, X-Order-Token, X-Admin-Key, X-Admin-Token',
    Vary: 'Origin',
  };
}

export function jsonResponse(statusCode, payload, requestOrigin = '') {
  return {
    statusCode,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...getCorsHeaders(requestOrigin),
    },
    body: JSON.stringify(payload),
  };
}

export function escapeHtml(str) {
  return String(str ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function sanitizeTarget(rawValue, inputType = 'player_id') {
  const trimmed = String(rawValue ?? '').trim();
  if (inputType === 'username') {
    const clean = trimmed.startsWith('@') ? trimmed.slice(1) : trimmed;
    if (!/^[A-Za-z0-9_]{3,32}$/.test(clean)) {
      return { ok: false, error: 'invalid_username' };
    }
    return { ok: true, value: clean, display: `@${clean}` };
  }

  if (inputType === 'url') {
    if (trimmed.length < 4 || trimmed.length > 200 || /[\s<>"'`]/.test(trimmed)) {
      return { ok: false, error: 'invalid_url' };
    }
    const normalized = /^https?:\/\//i.test(trimmed)
      ? trimmed
      : trimmed.startsWith('@')
        ? `https://t.me/${trimmed.slice(1)}`
        : `https://${trimmed}`;
    try {
      const parsed = new URL(normalized);
      if ((parsed.protocol !== 'https:' && parsed.protocol !== 'http:') || !parsed.hostname.includes('.')) {
        return { ok: false, error: 'invalid_url' };
      }
      return { ok: true, value: parsed.toString(), display: parsed.toString() };
    } catch {
      return { ok: false, error: 'invalid_url' };
    }
  }

  if (!/^[A-Za-z0-9_.:@+-]{3,64}$/.test(trimmed)) {
    return { ok: false, error: 'invalid_player_id' };
  }
  return { ok: true, value: trimmed, display: trimmed };
}

export function sanitizeServer(rawValue, required = false) {
  const trimmed = String(rawValue ?? '').trim();
  if (!trimmed) {
    return required ? { ok: false, error: 'server_required' } : { ok: true, value: '' };
  }
  if (!/^[A-Za-z0-9_-]{1,16}$/.test(trimmed)) {
    return { ok: false, error: 'invalid_server' };
  }
  return { ok: true, value: trimmed };
}

export function validateReceiptDataUrl(dataUrl) {
  if (typeof dataUrl !== 'string') {
    return { ok: false, error: 'receipt_required' };
  }
  const match = dataUrl.match(/^data:image\/(jpeg|jpg|png|webp);base64,([A-Za-z0-9+/=]+)$/i);
  if (!match) {
    return { ok: false, error: 'invalid_receipt_format' };
  }

  const ext = match[1].toLowerCase() === 'jpg' ? 'jpeg' : match[1].toLowerCase();
  const buffer = Buffer.from(match[2], 'base64');

  if (buffer.length < 64 || buffer.length > MAX_RECEIPT_BYTES) {
    return { ok: false, error: buffer.length > MAX_RECEIPT_BYTES ? 'receipt_too_large' : 'invalid_receipt_format' };
  }

  const isJpeg = buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  const isPng = buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47;
  const isWebp =
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP';

  if ((ext === 'jpeg' && !isJpeg) || (ext === 'png' && !isPng) || (ext === 'webp' && !isWebp)) {
    return { ok: false, error: 'invalid_receipt_magic' };
  }

  return {
    ok: true,
    mimeType: `image/${ext}`,
    ext: ext === 'jpeg' ? 'jpg' : ext,
    buffer,
    bytes: buffer.length,
  };
}

/**
 * Verifies Telegram Mini App `initData` via HMAC-SHA256 using TG_BOT_TOKEN.
 * Rejects signatures older than 24 hours.
 */
export function verifyTelegramInitData(initData, botToken, nowSec = Math.floor(Date.now() / 1000)) {
  if (!initData || typeof initData !== 'string') {
    return { valid: false, reason: 'missing_init_data', user: null };
  }
  if (!botToken) {
    return { valid: false, reason: 'bot_token_missing', user: null };
  }

  const params = new URLSearchParams(initData);
  const hash = params.get('hash');
  const authDate = Number(params.get('auth_date'));

  if (!hash || !/^[a-f0-9]{64}$/i.test(hash)) {
    return { valid: false, reason: 'invalid_hash_format', user: null };
  }
  if (!Number.isFinite(authDate) || nowSec - authDate > AUTH_MAX_AGE_SECONDS || authDate - nowSec > 300) {
    return { valid: false, reason: 'expired_init_data', user: null };
  }

  const pairs = [];
  for (const [k, v] of params.entries()) {
    if (k !== 'hash') pairs.push([k, v]);
  }
  pairs.sort((a, b) => a[0].localeCompare(b[0]));
  const dataCheckString = pairs.map(([k, v]) => `${k}=${v}`).join('\n');

  const secretKey = crypto.createHmac('sha256', 'WebAppData').update(botToken).digest();
  const computedHex = crypto.createHmac('sha256', secretKey).update(dataCheckString).digest('hex');

  const a = Buffer.from(computedHex, 'hex');
  const b = Buffer.from(hash, 'hex');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return { valid: false, reason: 'signature_mismatch', user: null };
  }

  let user = null;
  const userRaw = params.get('user');
  if (userRaw) {
    try {
      const parsed = JSON.parse(userRaw);
      if (parsed && parsed.id) {
        user = {
          id: String(parsed.id),
          username: parsed.username ? String(parsed.username).slice(0, 64) : '',
          first_name: parsed.first_name ? String(parsed.first_name).slice(0, 64) : '',
        };
      }
    } catch {
      return { valid: false, reason: 'invalid_user_json', user: null };
    }
  }

  return { valid: true, reason: null, user, authDate };
}

/**
 * Mini App links can be opened from either bot (shop or receipt/admin),
 * so accept initData signed by any configured bot token.
 */
export function verifyTelegramMiniAppData(initData, nowSec = Math.floor(Date.now() / 1000)) {
  const shopToken = getShopBotToken();
  const adminToken = getAdminBotToken();
  const primary = verifyTelegramInitData(initData, shopToken, nowSec);
  if (primary.valid || !adminToken || adminToken === shopToken) return primary;
  const fallback = verifyTelegramInitData(initData, adminToken, nowSec);
  return fallback.valid ? fallback : primary;
}

export function generateOrderRef() {
  const ts = Date.now().toString(36).toUpperCase();
  const rand = crypto.randomBytes(2).toString('hex').toUpperCase();
  return `GP-${ts}-${rand}`;
}

function getTokenSecret() {
  return (
    process.env.ORDER_TOKEN_SECRET ||
    process.env.TG_WEBHOOK_SECRET ||
    process.env.TG_BOT_TOKEN ||
    'local-dev-order-secret'
  );
}

export function signOrderToken(ref) {
  return crypto.createHmac('sha256', getTokenSecret()).update(String(ref)).digest('hex').slice(0, 32);
}

export function verifyOrderToken(ref, token) {
  if (!ref || !token || typeof token !== 'string') return false;
  const expected = signOrderToken(ref);
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(token, 'utf8');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function getAdminSessionSecret() {
  return (
    process.env.ADMIN_PANEL_KEY ||
    process.env.TG_WEBHOOK_SECRET ||
    process.env.TG_BOT_TOKEN ||
    process.env.ORDER_TOKEN_SECRET ||
    ''
  );
}

export function signAdminSessionToken(adminId, nowSec = Math.floor(Date.now() / 1000)) {
  const secret = getAdminSessionSecret();
  if (!secret || !adminId) return '';
  const exp = nowSec + ADMIN_TOKEN_TTL_SEC;
  const payload = `${String(adminId).trim()}.${exp}`;
  const sig = crypto.createHmac('sha256', secret).update(`panel:${payload}`).digest('hex').slice(0, 32);
  return `${payload}.${sig}`;
}

export function verifyAdminSessionToken(token, nowSec = Math.floor(Date.now() / 1000)) {
  const secret = getAdminSessionSecret();
  const expectedAdminId = String(process.env.TG_ADMIN_ID || '').trim();
  if (!secret || !expectedAdminId || !token || typeof token !== 'string') return false;
  const parts = token.trim().split('.');
  if (parts.length !== 3) return false;
  const [uid, expStr, sig] = parts;
  if (uid !== expectedAdminId) return false;
  const exp = Number(expStr);
  if (!Number.isFinite(exp) || exp < nowSec) return false;
  const expectedSig = crypto
    .createHmac('sha256', secret)
    .update(`panel:${uid}.${expStr}`)
    .digest('hex')
    .slice(0, 32);
  const a = Buffer.from(expectedSig, 'utf8');
  const b = Buffer.from(sig, 'utf8');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function cleanPipe(val) {
  return String(val ?? '').replaceAll('|', '').replace(/\s+/g, '').slice(0, 128);
}

export function inferSoraTypeByService(service) {
  const s = String(service || '').trim();
  if (s === 'gmvci7pul' || s === 'gmvci8gu6') return 'telegram';
  if (s === 'gmvgsbfg4') return 'gift';
  if (s === 'gmw3wk8p9') return 'nft';
  if (s === 'gmvdhk2hr') return 'number';
  if (s === 'gmwd4vx8j') return 'giveaway';
  if (s === 'gmwn1vlfv' || s === 'gmvqmt8mo') return 'smm';
  if (s === 'gmwote9gp') return 'shop';
  if (s === 'gmwtikchw') return 'nft_rent';
  return 'game';
}

export function formatOrdLine({ service, item, quantity, playerId, server, region, ref, tgUserId }) {
  const cleanItem = cleanPipe(item || '');
  const cleanQty = quantity && Number(quantity) > 0 ? String(Math.round(Number(quantity))) : '';
  const itemSlot = cleanQty ? `${cleanItem}~${cleanQty}` : cleanItem || 'manual';
  return `#ORD ${cleanPipe(service || 'manual')}|${itemSlot}|${cleanPipe(playerId)}|${cleanPipe(server || '-')}|${cleanPipe(region || '-')}|${cleanPipe(ref)}|${cleanPipe(tgUserId || '-')}`;
}

export function parseOrdLine(text) {
  if (!text) return null;
  const match = String(text).match(
    /#ORD\s+([^\s|]*)\|([^\s|]*)\|([^\s|]*)\|([^\s|]*)\|([^\s|]*)\|([A-Za-z0-9_.:-]{1,64})\|([^\s|]*)/
  );
  if (!match) return null;
  const rawItem = match[2] === 'manual' ? '' : match[2];
  const [itemPart, qtyPart] = rawItem.split('~');
  const parsedQty = qtyPart && /^\d+$/.test(qtyPart) ? Number(qtyPart) : undefined;
  return {
    service: match[1] === 'manual' ? '' : match[1],
    item: itemPart || '',
    quantity: parsedQty,
    playerId: match[3],
    server: match[4] === '-' ? '' : match[4],
    region: match[5] === '-' ? '' : match[5],
    ref: match[6],
    tgUserId: match[7] === '-' ? '' : match[7],
  };
}

function getOrdersBlobStore() {
  try {
    if (process.env.NETLIFY === 'true' || process.env.NETLIFY_BLOBS_CONTEXT) {
      return getStore('gamepin-orders');
    }
  } catch {
    // Fallback to in-memory store outside Netlify runtime
  }
  return null;
}

export async function saveOrder(order) {
  const database = getDatabase();
  if (database) {
    await database
      .insert(olmosOrders)
      .values({
        ref: order.ref,
        tgUserId: order.tgUserId ? String(order.tgUserId) : null,
        orderData: order,
        createdAt: Number(order.createdAt || Date.now()),
        updatedAt: Number(order.updatedAt || Date.now()),
      })
      .onConflictDoUpdate({
        target: olmosOrders.ref,
        set: {
          tgUserId: order.tgUserId ? String(order.tgUserId) : null,
          orderData: order,
          updatedAt: Number(order.updatedAt || Date.now()),
        },
      });
    return order;
  }

  const store = getOrdersBlobStore();
  if (store) {
    await store.setJSON(`order:${order.ref}`, order);
    const allRefs = (await store.get('all-order-refs', { type: 'json' }).catch(() => null)) || [];
    const nextAll = [order.ref, ...allRefs.filter((r) => r !== order.ref)].slice(0, 100);
    await store.setJSON('all-order-refs', nextAll);

    if (order.tgUserId) {
      const key = `user:${order.tgUserId}`;
      const existing = (await store.get(key, { type: 'json' }).catch(() => null)) || [];
      const next = [order.ref, ...existing.filter((r) => r !== order.ref)].slice(0, 40);
      await store.setJSON(key, next);
    }
    return order;
  }

  memoryOrders.set(order.ref, order);
  const idx = memoryAllOrderRefs.indexOf(order.ref);
  if (idx !== -1) memoryAllOrderRefs.splice(idx, 1);
  memoryAllOrderRefs.unshift(order.ref);
  if (memoryAllOrderRefs.length > 100) memoryAllOrderRefs.length = 100;

  if (order.tgUserId) {
    const existing = memoryUserOrders.get(order.tgUserId) || [];
    memoryUserOrders.set(
      order.tgUserId,
      [order.ref, ...existing.filter((r) => r !== order.ref)].slice(0, 40)
    );
  }
  return order;
}

export async function getOrder(ref) {
  if (!ref || !/^[A-Za-z0-9_.:-]{1,64}$/.test(ref)) return null;
  const database = getDatabase();
  if (database) {
    const [row] = await database.select({ orderData: olmosOrders.orderData }).from(olmosOrders).where(eq(olmosOrders.ref, ref)).limit(1);
    return row?.orderData || null;
  }

  const store = getOrdersBlobStore();
  if (store) {
    return (await store.get(`order:${ref}`, { type: 'json' }).catch(() => null)) || null;
  }
  return memoryOrders.get(ref) || null;
}

export async function updateOrder(ref, patch) {
  const current = await getOrder(ref);
  if (!current) return null;
  const updated = { ...current, ...patch, updatedAt: Date.now() };
  await saveOrder(updated);
  return updated;
}

export async function deleteOrder(ref) {
  const order = await getOrder(ref);
  if (!order) return { ok: false, reason: 'not_found' };
  if (order.sourceType === 'coin_reward' || !['pending', 'manual_pending', 'canceled'].includes(order.status)) {
    return { ok: false, reason: 'protected_status' };
  }

  const database = getDatabase();
  if (database) {
    await database.delete(olmosOrders).where(eq(olmosOrders.ref, ref));
    await deleteOrderReceipt(ref).catch(() => {});
    return { ok: true };
  }

  const store = getOrdersBlobStore();
  if (store) {
    await store.delete(`order:${ref}`);
    const refs = (await store.get('all-order-refs', { type: 'json' }).catch(() => null)) || [];
    await store.setJSON('all-order-refs', refs.filter((item) => item !== ref));
    if (order.tgUserId) {
      const key = `user:${order.tgUserId}`;
      const userRefs = (await store.get(key, { type: 'json' }).catch(() => null)) || [];
      await store.setJSON(key, userRefs.filter((item) => item !== ref));
    }
    await deleteOrderReceipt(ref).catch(() => {});
    return { ok: true };
  }

  memoryOrders.delete(ref);
  const allIndex = memoryAllOrderRefs.indexOf(ref);
  if (allIndex !== -1) memoryAllOrderRefs.splice(allIndex, 1);
  if (order.tgUserId) {
    const userRefs = memoryUserOrders.get(String(order.tgUserId)) || [];
    memoryUserOrders.set(String(order.tgUserId), userRefs.filter((item) => item !== ref));
  }
  await deleteOrderReceipt(ref).catch(() => {});
  return { ok: true };
}

const ORDER_RECEIPT_KEY_PREFIX = 'order-receipt:';
const ORDER_REF_PATTERN = /^[A-Za-z0-9_.:-]{1,64}$/;

// Manual card payment receipts are kept with the order so the admin can review
// the transfer from the panel even when the Telegram bot is unreachable.
export async function saveOrderReceipt(ref, dataUrl, uploadedAt = Date.now()) {
  const cleanRef = String(ref || '').trim();
  if (!ORDER_REF_PATTERN.test(cleanRef)) throw new Error('invalid_order_ref');
  if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/')) {
    throw new Error('invalid_order_receipt');
  }
  const value = { dataUrl, uploadedAt };
  const database = getDatabase();
  if (database) {
    await setAppStateValue(`${ORDER_RECEIPT_KEY_PREFIX}${cleanRef}`, value);
    return value;
  }
  const store = getOrdersBlobStore();
  if (store) {
    await store.setJSON(`receipt:${cleanRef}`, value);
    return value;
  }
  memoryOrderReceipts.set(cleanRef, value);
  return value;
}

export async function getOrderReceipt(ref) {
  const cleanRef = String(ref || '').trim();
  if (!ORDER_REF_PATTERN.test(cleanRef)) return null;
  const database = getDatabase();
  if (database) {
    const value = await getAppStateValue(`${ORDER_RECEIPT_KEY_PREFIX}${cleanRef}`);
    return value && typeof value === 'object' && typeof value.dataUrl === 'string' ? value : null;
  }
  const store = getOrdersBlobStore();
  if (store) {
    const value = await store.get(`receipt:${cleanRef}`, { type: 'json' }).catch(() => null);
    return value && typeof value.dataUrl === 'string' ? value : null;
  }
  return memoryOrderReceipts.get(cleanRef) || null;
}

export async function deleteOrderReceipt(ref) {
  const cleanRef = String(ref || '').trim();
  if (!ORDER_REF_PATTERN.test(cleanRef)) return false;
  const database = getDatabase();
  if (database) {
    await database.delete(olmosAppState).where(eq(olmosAppState.key, `${ORDER_RECEIPT_KEY_PREFIX}${cleanRef}`));
    return true;
  }
  const store = getOrdersBlobStore();
  if (store) {
    await store.delete(`receipt:${cleanRef}`).catch(() => {});
    return true;
  }
  return memoryOrderReceipts.delete(cleanRef);
}

export async function getUserOrders(tgUserId) {
  if (!tgUserId) return [];
  const database = getDatabase();
  if (database) {
    const rows = await database
      .select({ orderData: olmosOrders.orderData })
      .from(olmosOrders)
      .where(eq(olmosOrders.tgUserId, String(tgUserId)))
      .orderBy(desc(olmosOrders.createdAt))
      .limit(20);
    return rows.map((row) => row.orderData).filter(Boolean);
  }

  const store = getOrdersBlobStore();
  let refs = [];
  if (store) {
    refs = (await store.get(`user:${tgUserId}`, { type: 'json' }).catch(() => null)) || [];
  } else {
    refs = memoryUserOrders.get(String(tgUserId)) || [];
  }
  const orders = await Promise.all(refs.slice(0, 20).map((ref) => getOrder(ref)));
  return orders.filter(Boolean);
}

export async function listAllOrders(limit = 60) {
  const database = getDatabase();
  if (database) {
    const safeLimit = Math.max(1, Math.min(100, Number(limit) || 60));
    const rows = await database
      .select({ orderData: olmosOrders.orderData })
      .from(olmosOrders)
      .orderBy(desc(olmosOrders.createdAt))
      .limit(safeLimit);
    return rows.map((row) => row.orderData).filter(Boolean);
  }

  const store = getOrdersBlobStore();
  let refs = [];
  if (store) {
    refs = (await store.get('all-order-refs', { type: 'json' }).catch(() => null)) || [];
  } else {
    refs = [...memoryAllOrderRefs];
  }
  const orders = await Promise.all(refs.slice(0, limit).map((ref) => getOrder(ref)));
  return orders.filter(Boolean);
}

export function summarizeOrderStatistics(orders) {
  const stats = {
    totalOrders: 0,
    completedOrders: 0,
    pendingOrders: 0,
    processingOrders: 0,
    canceledOrders: 0,
    totalRevenueUzs: 0,
  };

  for (const order of orders || []) {
    if (!order || typeof order !== 'object') continue;
    stats.totalOrders += 1;
    if (order.status === 'completed') {
      stats.completedOrders += 1;
      const amount = Number(order.priceUzs);
      if (Number.isFinite(amount) && amount > 0) stats.totalRevenueUzs += amount;
    } else if (order.status === 'canceled') {
      stats.canceledOrders += 1;
    } else if (order.status === 'processing') {
      stats.processingOrders += 1;
    } else {
      stats.pendingOrders += 1;
    }
  }

  return stats;
}

export async function getOrderStatistics() {
  const database = getDatabase();
  if (!database) return summarizeOrderStatistics(await listAllOrders(10_000));

  const result = await database.execute(sql`
    SELECT
      count(*)::int AS "totalOrders",
      count(*) FILTER (WHERE ${olmosOrders.orderData} ->> 'status' = 'completed')::int AS "completedOrders",
      count(*) FILTER (WHERE ${olmosOrders.orderData} ->> 'status' = 'processing')::int AS "processingOrders",
      count(*) FILTER (WHERE ${olmosOrders.orderData} ->> 'status' = 'canceled')::int AS "canceledOrders",
      count(*) FILTER (WHERE coalesce(${olmosOrders.orderData} ->> 'status', '') NOT IN ('completed', 'processing', 'canceled'))::int AS "pendingOrders",
      coalesce(sum(
        CASE
          WHEN ${olmosOrders.orderData} ->> 'status' = 'completed'
            AND ${olmosOrders.orderData} ->> 'priceUzs' ~ '^[0-9]+([.][0-9]+)?$'
          THEN (${olmosOrders.orderData} ->> 'priceUzs')::numeric
          ELSE 0
        END
      ), 0)::double precision AS "totalRevenueUzs"
    FROM ${olmosOrders}
  `);
  const row = result.rows?.[0] || {};
  return {
    totalOrders: Number(row.totalOrders || 0),
    completedOrders: Number(row.completedOrders || 0),
    pendingOrders: Number(row.pendingOrders || 0),
    processingOrders: Number(row.processingOrders || 0),
    canceledOrders: Number(row.canceledOrders || 0),
    totalRevenueUzs: Number(row.totalRevenueUzs || 0),
  };
}

export async function rememberTelegramCustomer(user) {
  const id = String(user?.id || '').trim();
  if (!/^\d{1,20}$/.test(id)) return null;

  const now = Date.now();
  const customer = {
    id,
    username: String(user?.username || '').trim().slice(0, 64),
    firstName: String(user?.first_name || '').trim().slice(0, 64),
    lastName: String(user?.last_name || '').trim().slice(0, 64),
    lastActiveAt: now,
    firstSeenAt: now,
  };
  const database = getDatabase();
  if (database) {
    const key = `telegram-customer:${id}`;
    await database
      .insert(olmosAppState)
      .values({ key, value: customer, updatedAt: new Date() })
      .onConflictDoUpdate({
        target: olmosAppState.key,
        // Refresh the profile and activity time while keeping the very first visit time.
        set: {
          value: sql`${olmosAppState.value} || ${JSON.stringify(customer)}::jsonb || jsonb_build_object('firstSeenAt', COALESCE((${olmosAppState.value} ->> 'firstSeenAt')::bigint, ${now}))`,
          updatedAt: new Date(),
        },
      });
  } else {
    const existing = memoryTelegramCustomers.get(id);
    if (existing?.firstSeenAt) customer.firstSeenAt = Number(existing.firstSeenAt) || now;
    memoryTelegramCustomers.set(id, customer);
  }
  return customer;
}

export async function countRecentlyActiveTelegramUsers(windowMs = 5 * 60 * 1000) {
  const safeWindowMs = Math.min(Math.max(Number(windowMs) || 5 * 60 * 1000, 30_000), 60 * 60 * 1000);
  const activeAfter = Date.now() - safeWindowMs;
  const database = getDatabase();
  const customers = database
    ? await database
        .select({ value: olmosAppState.value })
        .from(olmosAppState)
        .where(like(olmosAppState.key, 'telegram-customer:%'))
    : [...memoryTelegramCustomers.values()].map((value) => ({ value }));

  return customers.filter(({ value }) => Number(value?.lastActiveAt) >= activeAfter).length;
}

export async function listTelegramCustomerIds() {
  const database = getDatabase();
  if (database) {
    const [orderRows, customerRows] = await Promise.all([
      database
        .selectDistinct({ tgUserId: olmosOrders.tgUserId })
        .from(olmosOrders)
        .where(sql`${olmosOrders.tgUserId} is not null and ${olmosOrders.tgUserId} <> ''`),
      database.select({ key: olmosAppState.key }).from(olmosAppState).where(like(olmosAppState.key, 'telegram-customer:%')),
    ]);
    const orderIds = orderRows.map((row) => String(row.tgUserId || '').trim());
    const registeredIds = customerRows.map(({ key }) => key.slice('telegram-customer:'.length));
    return [...new Set([...orderIds, ...registeredIds].filter(Boolean))];
  }

  const orders = await listAllOrders(10000);
  const orderIds = orders.map((order) => String(order.tgUserId || '').trim());
  return [...new Set([...memoryTelegramCustomers.keys(), ...orderIds].filter(Boolean))];
}

function normalizeTelegramSubscriber(raw, fallbackId = '') {
  const value = raw && typeof raw === 'object' ? raw : {};
  return {
    id: String(value.id || fallbackId || '').trim(),
    username: String(value.username || '').trim(),
    firstName: String(value.firstName || '').trim(),
    lastName: String(value.lastName || '').trim(),
    lastActiveAt: Number(value.lastActiveAt) || 0,
    firstSeenAt: Number(value.firstSeenAt) || 0,
    ordersCount: Number(value.ordersCount) || 0,
    completedCount: Number(value.completedCount) || 0,
    spentUzs: Number(value.spentUzs) || 0,
    lastOrderAt: Number(value.lastOrderAt) || 0,
  };
}

export async function listTelegramSubscribers() {
  const database = getDatabase();
  const subscribers = new Map();

  if (database) {
    const [customerRows, orderResult] = await Promise.all([
      database
        .select({ key: olmosAppState.key, value: olmosAppState.value })
        .from(olmosAppState)
        .where(like(olmosAppState.key, 'telegram-customer:%')),
      database.execute(sql`
        SELECT
          tg_user_id AS "tgUserId",
          count(*)::int AS "ordersCount",
          count(*) FILTER (WHERE order_data ->> 'status' = 'completed')::int AS "completedCount",
          coalesce(sum(
            CASE
              WHEN order_data ->> 'status' = 'completed' AND order_data ->> 'priceUzs' ~ '^[0-9]+([.][0-9]+)?$'
              THEN (order_data ->> 'priceUzs')::numeric
              ELSE 0
            END
          ), 0)::double precision AS "spentUzs",
          coalesce(max(created_at), 0)::bigint AS "lastOrderAt"
        FROM olmos_orders
        WHERE tg_user_id IS NOT NULL AND tg_user_id <> ''
        GROUP BY tg_user_id
      `),
    ]);

    for (const row of customerRows) {
      const id = row.key.slice('telegram-customer:'.length);
      const subscriber = normalizeTelegramSubscriber({ ...(row.value || {}), id });
      if (subscriber.id) subscribers.set(subscriber.id, subscriber);
    }

    for (const row of orderResult.rows || []) {
      const id = String(row.tgUserId || '').trim();
      if (!id) continue;
      const orderStats = {
        ordersCount: Number(row.ordersCount) || 0,
        completedCount: Number(row.completedCount) || 0,
        spentUzs: Number(row.spentUzs) || 0,
        lastOrderAt: Number(row.lastOrderAt) || 0,
      };
      const existing = subscribers.get(id);
      if (existing) Object.assign(existing, orderStats);
      else subscribers.set(id, normalizeTelegramSubscriber({ id, lastActiveAt: orderStats.lastOrderAt, ...orderStats }));
    }
  } else {
    for (const value of memoryTelegramCustomers.values()) {
      const subscriber = normalizeTelegramSubscriber(value);
      if (subscriber.id) subscribers.set(subscriber.id, subscriber);
    }
  }

  return [...subscribers.values()].sort(
    (a, b) => (b.lastActiveAt || b.lastOrderAt) - (a.lastActiveAt || a.lastOrderAt)
  );
}

export async function getTelegramSubscriberSummary() {
  const database = getDatabase();
  const now = Date.now();
  const day = 86_400_000;

  if (!database) {
    const list = [...memoryTelegramCustomers.values()];
    return {
      total: list.length,
      active24h: list.filter((item) => Number(item?.lastActiveAt) >= now - day).length,
      active7d: list.filter((item) => Number(item?.lastActiveAt) >= now - 7 * day).length,
      withUsername: list.filter((item) => String(item?.username || '').trim()).length,
    };
  }

  const result = await database.execute(sql`
    SELECT
      count(*)::int AS "total",
      count(*) FILTER (WHERE (value ->> 'lastActiveAt') ~ '^[0-9]+$' AND (value ->> 'lastActiveAt')::bigint >= ${now - day})::int AS "active24h",
      count(*) FILTER (WHERE (value ->> 'lastActiveAt') ~ '^[0-9]+$' AND (value ->> 'lastActiveAt')::bigint >= ${now - 7 * day})::int AS "active7d",
      count(*) FILTER (WHERE coalesce(value ->> 'username', '') <> '')::int AS "withUsername"
    FROM olmos_app_state
    WHERE key LIKE 'telegram-customer:%'
  `);
  const row = result.rows?.[0] || {};
  return {
    total: Number(row.total) || 0,
    active24h: Number(row.active24h) || 0,
    active7d: Number(row.active7d) || 0,
    withUsername: Number(row.withUsername) || 0,
  };
}

export async function getAdminMessageLogs(limit = 20) {
  const database = getDatabase();
  const stored = database ? await getAppStateValue('admin-message-logs') : memoryAdminMessageLogs;
  const safeLimit = Math.max(1, Math.min(50, Number(limit) || 20));
  return Array.isArray(stored) ? stored.slice(0, safeLimit) : [];
}

export async function recordAdminMessageLog(entry) {
  const log = {
    id: crypto.randomUUID(),
    createdAt: Date.now(),
    target: ['broadcast', 'admin', 'custom'].includes(String(entry.target)) ? String(entry.target) : 'admin',
    preview: String(entry.preview || '').slice(0, 220),
    totalTargets: Math.max(0, Number(entry.totalTargets) || 0),
    sentCount: Math.max(0, Number(entry.sentCount) || 0),
    failedCount: Math.max(0, Number(entry.failedCount) || 0),
    status: ['sent', 'partial', 'failed'].includes(String(entry.status)) ? String(entry.status) : 'failed',
  };
  const database = getDatabase();
  const previous = database ? await getAdminMessageLogs(50) : memoryAdminMessageLogs;
  const logs = [log, ...previous].slice(0, 50);

  if (database) {
    await setAppStateValue('admin-message-logs', logs);
  } else {
    memoryAdminMessageLogs.splice(0, memoryAdminMessageLogs.length, ...logs);
  }

  return logs;
}

export async function getUserCoins(tgUserId) {
  const uid = String(tgUserId || '').trim();
  if (!uid) {
    return { balance: 0, totalEarned: 0, history: [] };
  }
  const database = getDatabase();
  const store = getOrdersBlobStore();
  let data = null;
  if (database) {
    data = await getAppStateValue(`coins:${uid}`);
  } else if (store) {
    data = await store.get(`coins:${uid}`, { type: 'json' }).catch(() => null);
  } else {
    data = memoryUserCoins.get(uid) || null;
  }
  if (!data || typeof data !== 'object') {
    return { balance: 0, totalEarned: 0, history: [] };
  }
  return {
    balance: Number(data.balance || 0),
    totalEarned: Number(data.totalEarned || 0),
    history: Array.isArray(data.history) ? data.history : [],
  };
}

export async function redeemCoinReward({ tgUserId, rewardId, requestId, target = '', username = '', firstName = '' }) {
  const reward = getCoinReward(rewardId);
  if (!reward) return { ok: false, code: 'invalid_reward' };

  const uid = String(tgUserId || '').trim();
  const requestToken = String(requestId || '').trim();
  if (!/^\d{1,20}$/.test(uid) || !/^[A-Za-z0-9-]{16,64}$/.test(requestToken)) {
    return { ok: false, code: 'invalid_request' };
  }

  const database = getDatabase();
  if (!database) return { ok: false, code: 'storage_unavailable' };

  const now = Date.now();
  const coinKey = `coins:${uid}`;
  const requestKey = `coin-redemption:${uid}:${requestToken}`;
  return database.transaction(async (tx) => {
    await tx
      .insert(olmosAppState)
      .values({ key: requestKey, value: {}, updatedAt: new Date(now) })
      .onConflictDoNothing({ target: olmosAppState.key });

    const [requestRow] = await tx
      .select({ value: olmosAppState.value })
      .from(olmosAppState)
      .where(eq(olmosAppState.key, requestKey))
      .for('update');
    const previousResult = requestRow?.value?.result;
    if (previousResult) return { ...previousResult, replayed: true };

    await tx.delete(olmosAppState).where(and(
      like(olmosAppState.key, `coin-redemption:${uid}:%`),
      lt(olmosAppState.updatedAt, new Date(now - 30 * 24 * 60 * 60 * 1000))
    ));

    await tx
      .insert(olmosAppState)
      .values({
        key: coinKey,
        value: { balance: 0, totalEarned: 0, history: [] },
        updatedAt: new Date(now),
      })
      .onConflictDoNothing({ target: olmosAppState.key });

    const [coinRow] = await tx
      .select({ value: olmosAppState.value })
      .from(olmosAppState)
      .where(eq(olmosAppState.key, coinKey))
      .for('update');
    const currentData = coinRow?.value;
    const current = currentData && typeof currentData === 'object'
      ? {
          balance: Number(currentData.balance || 0),
          totalEarned: Number(currentData.totalEarned || 0),
          history: Array.isArray(currentData.history) ? currentData.history : [],
        }
      : { balance: 0, totalEarned: 0, history: [] };

    if (current.balance < reward.coinCost) {
      const result = { ok: false, code: 'insufficient_coins', balance: current.balance };
      await tx
        .update(olmosAppState)
        .set({ value: { result }, updatedAt: new Date() })
        .where(eq(olmosAppState.key, requestKey));
      return result;
    }

    let promoCode = '';
    let order = null;
    if (reward.kind === 'discount') {
      for (let attempt = 0; attempt < 5 && !promoCode; attempt += 1) {
        const candidate = `OLMOS5-${crypto.randomBytes(5).toString('hex').toUpperCase()}`;
        const [inserted] = await tx
          .insert(olmosPromoCodes)
          .values({
            code: candidate,
            discountPercent: 5,
            maxUses: 1,
            usedCount: 0,
            enabled: true,
            createdAt: now,
          })
          .onConflictDoNothing({ target: olmosPromoCodes.code })
          .returning({ code: olmosPromoCodes.code });
        if (inserted) promoCode = inserted.code;
      }
      if (!promoCode) throw new Error('Unable to create a unique reward promo code');
    } else {
      const ref = generateOrderRef();
      const orderToken = signOrderToken(ref);
      order = {
        ref,
        orderToken,
        status: 'manual_pending',
        gameId: 'coin-rewards',
        gameName: 'Olmos Pay mukofotlari',
        packId: reward.id,
        packLabel: reward.orderLabel,
        priceUzs: 0,
        coinsReward: 0,
        playerId: target,
        playerDisplay: target,
        tgUserId: uid,
        tgUsername: String(username || '').trim().slice(0, 64),
        tgFirstName: String(firstName || '').trim().slice(0, 64),
        sourceType: 'coin_reward',
        coinRewardId: reward.id,
        coinRewardCost: reward.coinCost,
        coinRefunded: false,
        createdAt: now,
        updatedAt: now,
      };
      await tx.insert(olmosOrders).values({
        ref,
        tgUserId: uid,
        orderData: order,
        createdAt: now,
        updatedAt: now,
      });
    }

    const next = { ...current, balance: current.balance - reward.coinCost };
    await tx
      .update(olmosAppState)
      .set({ value: next, updatedAt: new Date() })
      .where(eq(olmosAppState.key, coinKey));

    const result = {
      ok: true,
      rewardId: reward.id,
      balance: next.balance,
      promoCode: promoCode || undefined,
      order: order || undefined,
    };
    await tx
      .update(olmosAppState)
      .set({ value: { result }, updatedAt: new Date() })
      .where(eq(olmosAppState.key, requestKey));
    return result;
  });
}

export async function cancelCoinRewardOrder(ref) {
  const database = getDatabase();
  if (!database) return { order: null, refundedCoins: 0 };

  return database.transaction(async (tx) => {
    const [orderRow] = await tx
      .select({ orderData: olmosOrders.orderData })
      .from(olmosOrders)
      .where(eq(olmosOrders.ref, ref))
      .for('update');
    const order = orderRow?.orderData;
    if (!order || order.sourceType !== 'coin_reward') return { order: order || null, refundedCoins: 0 };
    if (order.status === 'completed') return { order, refundedCoins: 0 };

    const now = Date.now();
    let refundedCoins = 0;
    const cost = Math.max(0, Number(order.coinRewardCost || 0));
    const uid = String(order.tgUserId || '').trim();
    if (!order.coinRefunded && cost > 0 && /^\d{1,20}$/.test(uid)) {
      const coinKey = `coins:${uid}`;
      await tx
        .insert(olmosAppState)
        .values({
          key: coinKey,
          value: { balance: 0, totalEarned: 0, history: [] },
          updatedAt: new Date(now),
        })
        .onConflictDoNothing({ target: olmosAppState.key });
      const [coinRow] = await tx
        .select({ value: olmosAppState.value })
        .from(olmosAppState)
        .where(eq(olmosAppState.key, coinKey))
        .for('update');
      const current = coinRow?.value && typeof coinRow.value === 'object'
        ? {
            balance: Number(coinRow.value.balance || 0),
            totalEarned: Number(coinRow.value.totalEarned || 0),
            history: Array.isArray(coinRow.value.history) ? coinRow.value.history : [],
          }
        : { balance: 0, totalEarned: 0, history: [] };
      await tx
        .update(olmosAppState)
        .set({ value: { ...current, balance: current.balance + cost }, updatedAt: new Date(now) })
        .where(eq(olmosAppState.key, coinKey));
      refundedCoins = cost;
    }

    const updated = {
      ...order,
      status: 'canceled',
      customerNotifiedAt: order.customerNotifiedAt || now,
      coinRefunded: order.coinRefunded || refundedCoins > 0,
      coinRefundedAt: refundedCoins ? now : order.coinRefundedAt,
      updatedAt: now,
    };
    await tx
      .update(olmosOrders)
      .set({ orderData: updated, updatedAt: now })
      .where(eq(olmosOrders.ref, ref));
    return { order: updated, refundedCoins };
  });
}

export async function creditOrderCoins(order) {
  return { credited: false, coins: 0, newBalance: null };
}

function getMediaBlobStore() {
  try {
    if (process.env.NETLIFY === 'true' || process.env.NETLIFY_BLOBS_CONTEXT) {
      return getStore('gamepin-media');
    }
  } catch {
    // Fallback to in-memory store outside Netlify runtime
  }
  return null;
}

export async function getAllServiceMedia() {
  const database = getDatabase();
  if (database) {
    if (serviceMediaCache && Date.now() - serviceMediaCache.ts < MEDIA_CACHE_TTL_MS) {
      return serviceMediaCache.value;
    }
    const rows = await database
      .select({ key: olmosAppState.key, value: olmosAppState.value })
      .from(olmosAppState)
      .where(like(olmosAppState.key, 'service-media:%'));
    const media = Object.fromEntries(rows.map(({ key, value }) => [key.slice('service-media:'.length), value]));
    serviceMediaCache = { value: media, ts: Date.now() };
    return media;
  }

  const store = getMediaBlobStore();
  if (store) {
    const data = (await store.get('service-covers', { type: 'json' }).catch(() => null)) || {};
    return typeof data === 'object' && data ? data : {};
  }
  return Object.fromEntries(memoryServiceMedia.entries());
}

export async function saveServiceMedia(gameId, dataUrl) {
  const cleanId = String(gameId || '').trim();
  if (!/^(?:[a-z0-9-]{2,32}|pack:[a-z0-9_-]{2,48}|reward:[a-z0-9-]{2,48})$/.test(cleanId)) {
    throw new Error('invalid_game_id');
  }
  const database = getDatabase();
  if (database) {
    await setAppStateValue(`service-media:${cleanId}`, dataUrl);
    serviceMediaCache = null;
    return getAllServiceMedia();
  }

  const store = getMediaBlobStore();
  if (store) {
    const current = await getAllServiceMedia();
    current[cleanId] = dataUrl;
    await store.setJSON('service-covers', current);
    return current;
  }
  memoryServiceMedia.set(cleanId, dataUrl);
  return Object.fromEntries(memoryServiceMedia.entries());
}

export async function deleteServiceMedia(gameId) {
  const cleanId = String(gameId || '').trim();
  if (!/^(?:[a-z0-9-]{2,32}|pack:[a-z0-9_-]{2,48}|reward:[a-z0-9-]{2,48})$/.test(cleanId)) {
    throw new Error('invalid_game_id');
  }
  const database = getDatabase();
  if (database) {
    await database.delete(olmosAppState).where(eq(olmosAppState.key, `service-media:${cleanId}`));
    serviceMediaCache = null;
    return getAllServiceMedia();
  }

  const store = getMediaBlobStore();
  if (store) {
    const current = await getAllServiceMedia();
    delete current[cleanId];
    await store.setJSON('service-covers', current);
    return current;
  }
  memoryServiceMedia.delete(cleanId);
  return Object.fromEntries(memoryServiceMedia.entries());
}

export async function getCardSettings() {
  const database = getDatabase();
  if (database) {
    if (cardSettingsCache && Date.now() - cardSettingsCache.ts < MEDIA_CACHE_TTL_MS) {
      return cardSettingsCache.value;
    }
    const saved = await getAppStateValue('card-settings');
    const card = saved && saved.number && saved.holder ? saved : { ...PAYMENT_CARD };
    cardSettingsCache = { value: card, ts: Date.now() };
    return card;
  }

  const store = getMediaBlobStore();
  if (store) {
    const saved = await store.get('store-card', { type: 'json' }).catch(() => null);
    if (saved && saved.number && saved.holder) return saved;
  } else if (memoryCardSettings) {
    return memoryCardSettings;
  }
  return { ...PAYMENT_CARD };
}

export async function saveCardSettings({ number, holder, bank }) {
  const cleanNumber = String(number || '')
    .replace(/[^0-9 ]/g, '')
    .trim()
    .slice(0, 24);
  const cleanHolder = String(holder || '').trim().slice(0, 48);
  const cleanBank = String(bank || '').trim().slice(0, 48);
  if (cleanNumber.replace(/\s+/g, '').length < 16 || !cleanHolder || !cleanBank) {
    throw new Error('invalid_card_settings');
  }
  const next = {
    number: cleanNumber.replace(/\s+/g, '').replace(/(\d{4})(?=\d)/g, '$1 '),
    holder: cleanHolder,
    bank: cleanBank,
  };
  const database = getDatabase();
  if (database) {
    await setAppStateValue('card-settings', next);
    cardSettingsCache = { value: next, ts: Date.now() };
    return next;
  }

  const store = getMediaBlobStore();
  if (store) {
    await store.setJSON('store-card', next);
  } else {
    memoryCardSettings = next;
  }
  return next;
}

const DEFAULT_STOREFRONT_SETTINGS = {
  priceOverrides: {},
  disabledPackIds: [],
  proofChannelId: '',
  adminContactLink: '',
};

function cleanPriceOverrides(input) {
  const clean = {};
  if (!input || typeof input !== 'object' || Array.isArray(input)) return clean;
  for (const game of CATALOG) {
    const requested = input[game.id];
    if (!requested || typeof requested !== 'object' || Array.isArray(requested)) continue;
    const packs = {};
    for (const pack of game.packs) {
      const price = Number(requested[pack.id]);
      if (Number.isSafeInteger(price) && price >= 1 && price <= 100_000_000) packs[pack.id] = price;
    }
    if (Object.keys(packs).length) clean[game.id] = packs;
  }
  return clean;
}

function cleanDisabledPackIds(input) {
  if (!Array.isArray(input)) return [];
  const validIds = new Set(CATALOG.flatMap((game) => game.packs.map((pack) => `${game.id}:${pack.id}`)));
  return [...new Set(input.filter((id) => typeof id === 'string' && validIds.has(id)))];
}

function cleanTelegramChannelId(value) {
  let channelId = String(value || '').trim();
  if (!channelId) return '';

  if (/^https:\/\/(?:www\.)?(?:t\.me|telegram\.me)\//i.test(channelId)) {
    try {
      const url = new URL(channelId);
      const [username, extraPath] = url.pathname.split('/').filter(Boolean);
      if (
        ['t.me', 'www.t.me', 'telegram.me', 'www.telegram.me'].includes(url.hostname.toLowerCase()) &&
        username &&
        !extraPath &&
        /^[A-Za-z0-9_]{5,32}$/.test(username)
      ) {
        channelId = `@${username}`;
      }
    } catch {
      throw new Error('invalid_telegram_channel');
    }
  }

  if (/^@[A-Za-z0-9_]{5,32}$/.test(channelId) || /^-100\d{5,16}$/.test(channelId)) return channelId;
  throw new Error('invalid_telegram_channel');
}

function cleanAdminContactLink(value) {
  const contact = String(value || '').trim();
  if (!contact) return '';
  const username = contact.startsWith('@') ? contact.slice(1) : contact;
  if (/^[A-Za-z0-9_]{5,32}$/.test(username)) return `https://t.me/${username}`;
  try {
    const url = new URL(contact);
    const [pathUsername, ...extraPath] = url.pathname.split('/').filter(Boolean);
    if (
      url.protocol === 'https:' &&
      ['t.me', 'telegram.me'].includes(url.hostname.toLowerCase()) &&
      pathUsername &&
      /^[A-Za-z0-9_]{5,32}$/.test(pathUsername) &&
      extraPath.length === 0 &&
      !url.search &&
      !url.hash
    ) return `https://t.me/${pathUsername}`;
  } catch {
    // Reject non-Telegram contacts below.
  }
  throw new Error('invalid_admin_contact');
}

export async function getStorefrontSettings() {
  const database = getDatabase();
  if (database && storefrontSettingsCache && Date.now() - storefrontSettingsCache.ts < STOREFRONT_CACHE_TTL_MS) {
    return storefrontSettingsCache.value;
  }
  const stored = database ? await getAppStateValue('storefront-settings') : memoryShopSettings;
  const storedValue = stored && typeof stored === 'object' ? stored : {};
  const settings = {
    ...DEFAULT_STOREFRONT_SETTINGS,
    priceOverrides: cleanPriceOverrides(storedValue.priceOverrides),
    disabledPackIds: cleanDisabledPackIds(storedValue.disabledPackIds),
    proofChannelId: storedValue.proofChannelId || '',
    adminContactLink: storedValue.adminContactLink || '',
  };
  if (database) storefrontSettingsCache = { value: settings, ts: Date.now() };
  return settings;
}

export async function saveStorefrontSettings(input = {}) {
  const current = await getStorefrontSettings();
  const next = {
    priceOverrides: input.priceOverrides === undefined ? current.priceOverrides : cleanPriceOverrides(input.priceOverrides),
    disabledPackIds: input.disabledPackIds === undefined ? current.disabledPackIds : cleanDisabledPackIds(input.disabledPackIds),
    proofChannelId: input.proofChannelId === undefined
      ? current.proofChannelId
      : cleanTelegramChannelId(input.proofChannelId),
    adminContactLink: input.adminContactLink === undefined
      ? current.adminContactLink
      : cleanAdminContactLink(input.adminContactLink),
  };
  const database = getDatabase();
  if (database) {
    await setAppStateValue('storefront-settings', next);
    storefrontSettingsCache = { value: next, ts: Date.now() };
  } else {
    memoryShopSettings = next;
  }
  return next;
}

function normalizePromoCode(value) {
  const code = String(value || '').trim().toUpperCase();
  if (!/^[A-Z0-9_-]{3,32}$/.test(code)) throw new Error('invalid_promo_code');
  return code;
}

export async function listPromoCodes() {
  const database = getDatabase();
  if (database) {
    return database.select().from(olmosPromoCodes).orderBy(desc(olmosPromoCodes.createdAt)).limit(100);
  }
  return [...memoryPromoCodes.values()].sort((a, b) => b.createdAt - a.createdAt).slice(0, 100);
}

export async function getPromoCode(value) {
  let code;
  try {
    code = normalizePromoCode(value);
  } catch {
    return null;
  }
  const database = getDatabase();
  if (database) {
    const [row] = await database.select().from(olmosPromoCodes).where(eq(olmosPromoCodes.code, code)).limit(1);
    return row || null;
  }
  return memoryPromoCodes.get(code) || null;
}

export async function savePromoCode({ code: rawCode, maxUses }) {
  const code = normalizePromoCode(rawCode);
  const uses = Number(maxUses);
  if (!Number.isSafeInteger(uses) || uses < 1 || uses > 1_000_000) throw new Error('invalid_promo_limit');
  const database = getDatabase();
  if (database) {
    const [saved] = await database
      .insert(olmosPromoCodes)
      .values({ code, discountPercent: 2, maxUses: uses, usedCount: 0, enabled: true, createdAt: Date.now() })
      .onConflictDoUpdate({
        target: olmosPromoCodes.code,
        set: { discountPercent: 2, maxUses: uses, enabled: true },
      })
      .returning();
    return saved;
  }
  const existing = memoryPromoCodes.get(code);
  const saved = { code, discountPercent: 2, maxUses: uses, usedCount: existing?.usedCount || 0, enabled: true, createdAt: existing?.createdAt || Date.now() };
  memoryPromoCodes.set(code, saved);
  return saved;
}

export async function setPromoCodeEnabled(value, enabled) {
  const code = normalizePromoCode(value);
  const database = getDatabase();
  if (database) {
    await database.update(olmosPromoCodes).set({ enabled: enabled === true }).where(eq(olmosPromoCodes.code, code));
    return getPromoCode(code);
  }
  const existing = memoryPromoCodes.get(code);
  if (!existing) return null;
  const updated = { ...existing, enabled: enabled === true };
  memoryPromoCodes.set(code, updated);
  return updated;
}

export async function deletePromoCode(value) {
  const code = normalizePromoCode(value);
  const database = getDatabase();
  if (database) {
    const [deleted] = await database.delete(olmosPromoCodes).where(eq(olmosPromoCodes.code, code)).returning({ code: olmosPromoCodes.code });
    return Boolean(deleted);
  }
  return memoryPromoCodes.delete(code);
}

export async function consumePromoCode(value) {
  const code = normalizePromoCode(value);
  const database = getDatabase();
  if (database) {
    const [used] = await database
      .update(olmosPromoCodes)
      .set({ usedCount: sql`${olmosPromoCodes.usedCount} + 1` })
      .where(and(eq(olmosPromoCodes.code, code), eq(olmosPromoCodes.enabled, true), lt(olmosPromoCodes.usedCount, olmosPromoCodes.maxUses)))
      .returning();
    return used || null;
  }
  const existing = memoryPromoCodes.get(code);
  if (!existing?.enabled || existing.usedCount >= existing.maxUses) return null;
  const updated = { ...existing, usedCount: existing.usedCount + 1 };
  memoryPromoCodes.set(code, updated);
  return updated;
}

export async function releasePromoUse(value) {
  const code = normalizePromoCode(value);
  const database = getDatabase();
  if (database) {
    await database
      .update(olmosPromoCodes)
      .set({ usedCount: sql`${olmosPromoCodes.usedCount} - 1` })
      .where(and(eq(olmosPromoCodes.code, code), gt(olmosPromoCodes.usedCount, 0)));
    return;
  }
  const existing = memoryPromoCodes.get(code);
  if (existing && existing.usedCount > 0) memoryPromoCodes.set(code, { ...existing, usedCount: existing.usedCount - 1 });
}

export function verifyAdminAccess({ headers = {}, initData = '', adminKey = '', adminToken = '' } = {}) {
  const tgAdminId = String(process.env.TG_ADMIN_ID || '').trim();
  const panelSecret = String(process.env.ADMIN_PANEL_KEY || '').trim();

  const normalizedHeaders = Object.fromEntries(
    Object.entries(headers).map(([k, v]) => [k.toLowerCase(), String(v || '')])
  );

  const effectiveInitData = String(initData || normalizedHeaders['x-tg-init-data'] || '');
  // 1. Telegram Mini App admin verification
  if (effectiveInitData && tgAdminId) {
    const auth = verifyTelegramMiniAppData(effectiveInitData);
    if (auth.valid && auth.user && String(auth.user.id) === tgAdminId) {
      return { ok: true, mode: 'telegram' };
    }
  }

  // 2. Signed /panel one-tap token sent by Telegram bot
  const effectiveToken = String(adminToken || normalizedHeaders['x-admin-token'] || '').trim();
  if (effectiveToken && verifyAdminSessionToken(effectiveToken)) {
    return { ok: true, mode: 'bot-token' };
  }

  // 3. Admin Panel secret key (timing-safe)
  const providedKey = String(adminKey || normalizedHeaders['x-admin-key'] || '').trim();
  if (panelSecret && providedKey) {
    const a = Buffer.from(panelSecret, 'utf8');
    const b = Buffer.from(providedKey, 'utf8');
    if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
      return { ok: true, mode: 'key' };
    }
  }

  // 4. Allow unconfigured local/AI Studio preview when not on Netlify and no admin secrets exist
  const isUnconfiguredPreview =
    process.env.NETLIFY !== 'true' &&
    !process.env.NETLIFY_BLOBS_CONTEXT &&
    !panelSecret &&
    (!tgAdminId || !botToken);
  if (isUnconfiguredPreview) {
    return { ok: true, mode: 'preview' };
  }

  return { ok: false, reason: 'unauthorized', hasPanelSecret: Boolean(panelSecret) };
}

export async function checkRateLimit(key, maxRequests = 10, windowMs = 60_000) {
  const now = Date.now();
  const database = getDatabase();
  if (database) {
    const rateKey = crypto.createHash('sha256').update(key).digest('hex').slice(0, 24);
    const [record] = await database
      .insert(olmosRateLimits)
      .values({ rateKey, windowStartedAt: now, hits: 1 })
      .onConflictDoUpdate({
        target: olmosRateLimits.rateKey,
        set: {
          windowStartedAt: sql`CASE WHEN ${now} - ${olmosRateLimits.windowStartedAt} >= ${windowMs} THEN ${now} ELSE ${olmosRateLimits.windowStartedAt} END`,
          hits: sql`CASE WHEN ${now} - ${olmosRateLimits.windowStartedAt} >= ${windowMs} THEN 1 ELSE ${olmosRateLimits.hits} + 1 END`,
        },
      })
      .returning({ windowStartedAt: olmosRateLimits.windowStartedAt, hits: olmosRateLimits.hits });

    if (record.hits > maxRequests) {
      return {
        allowed: false,
        retryAfterSec: Math.max(1, Math.ceil((windowMs - (now - record.windowStartedAt)) / 1000)),
      };
    }
    return { allowed: true, remaining: maxRequests - record.hits };
  }

  const store = getOrdersBlobStore();

  if (store) {
    const rlKey = `rl:${crypto.createHash('sha256').update(key).digest('hex').slice(0, 24)}`;
    const record = (await store.get(rlKey, { type: 'json' }).catch(() => null)) || { timestamps: [] };
    const recent = record.timestamps.filter((t) => now - t < windowMs);
    if (recent.length >= maxRequests) {
      return { allowed: false, retryAfterSec: Math.ceil((windowMs - (now - recent[0])) / 1000) };
    }
    recent.push(now);
    await store.setJSON(rlKey, { timestamps: recent });
    return { allowed: true, remaining: maxRequests - recent.length };
  }

  const recent = (memoryRateLimits.get(key) || []).filter((t) => now - t < windowMs);
  if (recent.length >= maxRequests) {
    return { allowed: false, retryAfterSec: Math.ceil((windowMs - (now - recent[0])) / 1000) };
  }
  recent.push(now);
  memoryRateLimits.set(key, recent);
  return { allowed: true, remaining: maxRequests - recent.length };
}

export function getClientIp(headers = {}) {
  const normalized = Object.fromEntries(
    Object.entries(headers).map(([k, v]) => [k.toLowerCase(), String(v || '')])
  );
  const raw =
    normalized['x-nf-client-connection-ip'] ||
    normalized['x-forwarded-for']?.split(',')[0]?.trim() ||
    normalized['client-ip'] ||
    'unknown';
  return raw.slice(0, 64);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function normalizeSoraApiKey(value) {
  return String(value || '')
    .replace(/^\uFEFF/, '')
    .trim()
    .replace(/^[\"']|[\"']$/g, '')
    .replace(/^(?:Bearer\s+|X-API-Key\s*:\s*)/i, '')
    .replace(/[^\x21-\x7E]/g, '')
    .trim();
}

export async function soraRequest(pathAndQuery, { method = 'GET', body = null, useCache = false, retryCount = 0 } = {}) {
  const apiKey = normalizeSoraApiKey(process.env.SORA_API_KEY);
  if (!apiKey) {
    return {
      ok: false,
      status: 503,
      error: { code: 'sora_not_configured', message: 'SORA_API_KEY sozlanmagan' },
    };
  }

  const cacheKey = `${method}:${pathAndQuery}`;
  if (useCache && method === 'GET') {
    const cached = soraCache.get(cacheKey);
    if (cached && Date.now() - cached.ts < CATALOG_CACHE_TTL_MS) {
      return cached.data;
    }
  }

  const url = `${SORA_BASE_URL}${pathAndQuery}`;
  let response;
  try {
    response = await fetch(url, {
      method,
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'X-API-Key': apiKey,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(10_000),
    });
  } catch (err) {
    const detail = String(err?.cause?.code || err?.cause?.name || err?.code || err?.name || '').trim();
    return {
      ok: false,
      status: 503,
      error: {
        code: 'network_error',
        message: detail ? `Sora API bilan aloqa o‘rnatilmadi (${detail}).` : 'Sora API bilan aloqa o‘rnatilmadi.',
      },
    };
  }

  const contentType = String(response.headers.get('content-type') || '').toLowerCase();
  let data = null;
  if (contentType.includes('json')) {
    try {
      data = await response.json();
    } catch {
      data = null;
    }
  }
  if (!data || typeof data !== 'object') {
    const isHtml = contentType.includes('html');
    return {
      ok: false,
      status: response.ok ? 502 : response.status,
      error: {
        code: isHtml ? 'html_response' : 'invalid_json',
        message: isHtml
          ? 'Sora API JSON emas, HTML sahifa qaytardi (manzil yoki IP ruxsatini tekshiring).'
          : 'Sora API JSON javob qaytarmadi',
      },
    };
  }

  const retryAfterHeader = Number(response.headers.get('Retry-After')) || 0;

  if (response.status === 429 && retryCount < 1) {
    const retryAfterSec = Math.min(retryAfterHeader || 2, 4);
    await sleep(retryAfterSec * 1000);
    return soraRequest(pathAndQuery, { method, body, useCache, retryCount: retryCount + 1 });
  }

  if (response.status === 409 && method === 'POST' && retryCount < 1) {
    const waitMs = retryAfterHeader ? Math.min(retryAfterHeader, 4) * 1000 : 1500;
    await sleep(waitMs);
    return soraRequest(pathAndQuery, { method, body, useCache, retryCount: retryCount + 1 });
  }

  if (!response.ok || data?.ok === false) {
    return {
      ok: false,
      status: response.status,
      error: data?.error || { code: `http_${response.status}`, message: 'Sora API xatosi' },
    };
  }

  const result = { ok: true, status: response.status, data };
  if (useCache && method === 'GET') {
    soraCache.set(cacheKey, { ts: Date.now(), data: result });
  }
  return result;
}

export async function telegramApi(method, payload, isMultipart = false, tokenOverride = '') {
  const token = String(tokenOverride || botTokenScope.getStore() || getShopBotToken() || '').trim();
  if (!token) {
    return { ok: false, description: 'TG_BOT_TOKEN not configured' };
  }

  const url = `https://api.telegram.org/bot${token}/${method}`;
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: isMultipart ? undefined : { 'Content-Type': 'application/json' },
      body: isMultipart ? payload : JSON.stringify(payload),
      signal: AbortSignal.timeout(10_000),
    });
    return res.json().catch(() => ({ ok: false, description: 'Telegram javobi o‘qilmadi' }));
  } catch {
    return { ok: false, description: 'Telegram API bilan aloqa o‘rnatilmadi.' };
  }
}

function getPublicAppBaseUrl() {
  const configured = String(process.env.OLMOSPAY_APP_URL || process.env.APP_URL || '').trim();
  if (/^https:\/\//i.test(configured)) return configured.replace(/\/+$/, '');
  const productionHost = String(process.env.VERCEL_PROJECT_PRODUCTION_URL || '').trim();
  if (productionHost) {
    return `https://${productionHost.replace(/^https?:\/\//i, '').replace(/\/+$/, '')}`;
  }
  return 'https://olmospay.vercel.app';
}

/**
 * The app itself receives Telegram updates (admin approve/reject buttons and
 * Telegram Stars payments) — there is no separate hosted bot anymore.
 * Registers `/.netlify/functions/tg-webhook` when the current webhook points
 * somewhere else, and caches the state for a minute.
 */
const SHOP_WEBHOOK_ALLOWED_UPDATES = ['message', 'callback_query', 'pre_checkout_query'];
// Receipt (admin) bot only sends notifications and receives its own inline-button
// callbacks. Messages are not delivered to it, so /start and other chat replies
// stay silent on that bot.
const RECEIPT_WEBHOOK_ALLOWED_UPDATES = ['callback_query'];

function normalizeUpdateTypes(list) {
  return Array.isArray(list) ? [...new Set(list.map(String))].sort() : [];
}

function sameUpdateTypes(a, b) {
  const left = normalizeUpdateTypes(a);
  const right = normalizeUpdateTypes(b);
  return left.length === right.length && left.every((value, index) => value === right[index]);
}

async function syncTelegramWebhook(token, targetUrl, allowedUpdates = SHOP_WEBHOOK_ALLOWED_UPDATES) {
  const info = await telegramApi('getWebhookInfo', {}, false, token);
  if (!info?.ok) {
    return { ok: false, skipped: true, error: info?.description || 'Telegram webhook holati olinmadi' };
  }

  const details = info.result || {};
  const url = String(details.url || '');
  const lastError = String(details.last_error_message || '');
  const lastErrorAt = Number(details.last_error_date || 0) * 1000;
  const pendingCount = Number(details.pending_update_count || 0);
  const baseDetails = { lastError, lastErrorAt, pendingCount };
  const updatesMatch = sameUpdateTypes(details.allowed_updates, allowedUpdates);

  if (url === targetUrl && !lastError && updatesMatch) {
    return { ok: true, url, external: false, ...baseDetails };
  }

  // Local/preview runs must never steal the production bot webhook.
  const canRegister =
    process.env.VERCEL_ENV === 'production' ||
    process.env.NODE_ENV === 'production' ||
    process.env.ALLOW_TELEGRAM_WEBHOOK_SETUP === 'true';
  if (!canRegister) {
    return url
      ? { ok: !lastError, url, external: !url.includes('/.netlify/functions/tg-webhook'), ...baseDetails, error: lastError }
      : { ok: false, url: '', external: false, ...baseDetails, error: 'Telegram webhook o‘rnatilmagan' };
  }

  const secret = getTelegramWebhookSecret();
  const set = await telegramApi('setWebhook', {
    url: targetUrl,
    ...(secret ? { secret_token: secret } : {}),
    allowed_updates: allowedUpdates,
    drop_pending_updates: false,
  }, false, token);
  return set?.ok
    ? { ok: true, url: targetUrl, external: false, lastError: '', lastErrorAt: 0, pendingCount: 0 }
    : { ok: false, url, external: false, ...baseDetails, error: set?.description || lastError || 'Telegram webhook o‘rnatilmadi' };
}

export async function ensureTelegramWebhook() {
  const shopToken = getShopBotToken();
  if (!shopToken) {
    return { ok: false, skipped: true };
  }
  if (lastTelegramWebhookState && Date.now() - telegramWebhookCheckedAt < 60_000) {
    return lastTelegramWebhookState;
  }

  const targetUrl = `${getPublicAppBaseUrl()}/.netlify/functions/tg-webhook`;
  const state = await syncTelegramWebhook(shopToken, targetUrl);
  lastTelegramWebhookState = state;
  telegramWebhookCheckedAt = Date.now();
  return state;
}

/**
 * Receipt (admin) bot webhook — the same endpoint with `?bot=admin`, so its
 * updates are answered with the admin bot token. In single-bot mode the shop
 * webhook already covers it.
 */
export async function ensureAdminBotWebhook() {
  const adminToken = getAdminBotToken();
  if (!adminToken) {
    return { ok: false, skipped: true };
  }
  if (!hasSeparateShopBot()) {
    return ensureTelegramWebhook();
  }
  if (lastAdminWebhookState && Date.now() - adminWebhookCheckedAt < 60_000) {
    return lastAdminWebhookState;
  }

  const targetUrl = `${getPublicAppBaseUrl()}/.netlify/functions/tg-webhook?bot=admin`;
  const state = await syncTelegramWebhook(adminToken, targetUrl, RECEIPT_WEBHOOK_ALLOWED_UPDATES);
  lastAdminWebhookState = state;
  adminWebhookCheckedAt = Date.now();
  return state;
}

export async function removeTelegramWebhook() {
  const tokens = [getShopBotToken(), getAdminBotToken()].filter((token, index, arr) => token && arr.indexOf(token) === index);
  for (const token of tokens) {
    const result = await telegramApi('deleteWebhook', { drop_pending_updates: false }, false, token);
    if (!result?.ok) {
      return { ok: false, error: result?.description || 'Telegram webhook olib tashlanmadi' };
    }
  }
  lastTelegramWebhookState = null;
  telegramWebhookCheckedAt = 0;
  lastAdminWebhookState = null;
  adminWebhookCheckedAt = 0;
  return { ok: true };
}
