import { resolveCatalogPack } from './_catalog-map.js';
import { NFT_RENT_GAME_ID, resolveNftRentPack } from './nft-rent.js';
import { calculateSmmPrice } from './smm-pricing.js';
import {
  checkRateLimit,
  consumePromoCode,
  deleteOrder,
  deleteOrderReceipt,
  escapeHtml,
  getAdminBotToken,
  getPromoCode,
  getStorefrontSettings,
  ensureAdminBotWebhook,
  ensureTelegramWebhook,
  formatOrdLine,
  generateOrderRef,
  getClientIp,
  getCorsHeaders,
  jsonResponse,
  sanitizeServer,
  sanitizeTarget,
  releasePromoUse,
  saveOrder,
  saveOrderReceipt,
  signOrderToken,
  telegramApi,
  updateOrder,
  validateReceiptDataUrl,
  verifyTelegramMiniAppData,
} from './_lib.js';

export async function handler(event) {
  const origin = event.headers?.origin || event.headers?.Origin || '';

  if (event.httpMethod === 'OPTIONS') {
    return { statusCode: 204, headers: getCorsHeaders(origin), body: '' };
  }
  if (event.httpMethod !== 'POST') {
    return jsonResponse(405, { ok: false, error: 'Faqat POST so‘rovi qabul qilinadi' }, origin);
  }

  let body;
  try {
    body = JSON.parse(event.body || '{}');
  } catch {
    return jsonResponse(400, { ok: false, error: 'So‘rov ma’lumotlari noto‘g‘ri (JSON)' }, origin);
  }

  const adminBotToken = getAdminBotToken();
  const adminId = process.env.TG_ADMIN_ID || '';
  if (body.paymentMethod && body.paymentMethod !== 'manual') {
    return jsonResponse(400, { ok: false, error: 'To‘lov usuli noto‘g‘ri' }, origin);
  }

  // 1. Verify Telegram Mini App initData if provided
  let tgUser = null;
  let sourceType = 'web';
  const initData = typeof body.initData === 'string' ? body.initData : '';

  if (initData) {
    const auth = verifyTelegramMiniAppData(initData);
    if (!auth.valid) {
      return jsonResponse(401, { ok: false, error: 'Telegram sessiyasi tasdiqlanmadi. Ilovani qayta oching.' }, origin);
    }
    tgUser = auth.user;
    sourceType = 'miniapp';
  }

  // 2. Storefront settings and rate limiting.
  // Settings + rate limit are fetched together to drop one database round trip
  // from the critical path of pressing the send button.
  const ip = getClientIp(event.headers);
  const rlKey = tgUser ? `tg:${tgUser.id}` : `ip:${ip}`;
  const [storefrontSettings, rl] = await Promise.all([
    getStorefrontSettings(),
    checkRateLimit(rlKey, 4, 60_000),
  ]);
  if (!rl.allowed) {
    return jsonResponse(
      429,
      { ok: false, error: `Juda ko‘p so‘rov yuborildi. ${rl.retryAfterSec} soniyadan keyin urinib ko‘ring.` },
      origin
    );
  }

  // 3. Server-side authoritative catalog & price validation (never trust client price)
  const gameId = String(body.gameId || body.game || '').trim();
  const packId = String(body.packId || body.item || '').trim();
  const isNftRent = gameId === NFT_RENT_GAME_ID;
  let pack;
  if (isNftRent) {
    const resolved = await resolveNftRentPack({
      collection: body.collection,
      item: body.item,
      days: body.days,
    });
    if (!resolved.ok) {
      return jsonResponse(400, { ok: false, code: resolved.code || 'nft_rent_unavailable', error: resolved.error }, origin);
    }
    pack = resolved.pack;
  } else {
    pack = resolveCatalogPack(gameId, packId, storefrontSettings.priceOverrides, storefrontSettings.disabledPackIds);
    if (!pack) {
      return jsonResponse(400, { ok: false, code: 'product_unavailable', error: 'Bu paket hozircha vaqtincha mavjud emas.' }, origin);
    }
  }

  const isCustomSmm = pack.category === 'smm';
  let requestedQuantity;
  if (isCustomSmm) {
    requestedQuantity = Number(body.quantity);
    if (!Number.isSafeInteger(requestedQuantity) || requestedQuantity < pack.amount || requestedQuantity > 1_000_000) {
      return jsonResponse(400, {
        ok: false,
        error: `Miqdor ${pack.amount.toLocaleString('uz-UZ')} dan 1 000 000 gacha butun son bo‘lishi kerak.`,
      }, origin);
    }
  }
  const basePrice = isCustomSmm
    ? calculateSmmPrice(requestedQuantity, pack.amount, pack.priceUzs)
    : pack.priceUzs;
  const promoCodeInput = String(body.promoCode || '').trim();
  const promo = promoCodeInput ? await getPromoCode(promoCodeInput) : null;
  const promoValid = Boolean(promo?.enabled && promo.usedCount < promo.maxUses);

  if (body.action === 'validate-promo') {
    if (!promoValid) {
      return jsonResponse(400, { ok: false, error: 'Promokod noto‘g‘ri, o‘chirilgan yoki foydalanish limiti tugagan.' }, origin);
    }
    return jsonResponse(200, {
      ok: true,
      code: promo.code,
      discountPercent: promo.discountPercent,
      priceUzs: Math.round(basePrice * (100 - promo.discountPercent) / 100),
    }, origin);
  }
  if (promoCodeInput && !promoValid) {
    return jsonResponse(400, { ok: false, error: 'Promokod noto‘g‘ri, o‘chirilgan yoki foydalanish limiti tugagan.' }, origin);
  }

  const promoDiscountPercent = promoValid ? promo.discountPercent : 0;
  const expectedPrice = Math.round(basePrice * (100 - promoDiscountPercent) / 100);
  const orderPackLabel = isCustomSmm
    ? pack.packLabel.replace(/^[\d\s,._]+/, `${requestedQuantity.toLocaleString('uz-UZ')} `)
    : pack.packLabel;
  const orderCoinsReward = 0;

  const requestedRegion = String(body.region || 'global').trim().toLowerCase();
  const supportedFreeFireRegions = new Set(['global', 'cis', 'br', 'eu', 'me']);
  if (gameId === 'freefire' && !supportedFreeFireRegions.has(requestedRegion)) {
    return jsonResponse(400, { ok: false, error: 'Free Fire regioni noto‘g‘ri' }, origin);
  }
  const isAutomaticRegion = gameId !== 'freefire' || requestedRegion === 'global';

  const clientPrice = Number(body.price);
  if (!Number.isSafeInteger(clientPrice) || clientPrice <= 0 || clientPrice !== expectedPrice) {
    return jsonResponse(409, {
      ok: false,
      code: 'price_mismatch',
      serverPrice: expectedPrice,
      error: 'Paket narxi yangilangan. Sahifani yangilab qayta urining.',
    }, origin);
  }

  // 4. Sanitize and validate target (playerID / @username / url) & optional server
  const targetCheck = isNftRent
    ? { ok: true, value: pack.sora.item, display: pack.packLabel }
    : sanitizeTarget(body.playerID, pack.inputType);
  if (!targetCheck.ok) {
    const msg =
      pack.inputType === 'username'
        ? 'Username noto‘g‘ri (3–32 ta harf, raqam yoki _ bo‘lishi kerak)'
        : pack.inputType === 'url'
          ? 'Havola noto‘g‘ri (masalan: https://t.me/... yoki https://instagram.com/...)'
          : 'O‘yinchi ID noto‘g‘ri (3–32 ta harf, raqam yoki _ . : -)';
    return jsonResponse(400, { ok: false, error: msg }, origin);
  }

  const serverCheck = sanitizeServer(body.server, isNftRent ? false : pack.requiresServer);
  if (!serverCheck.ok) {
    return jsonResponse(400, { ok: false, error: 'Server / Zone ID noto‘g‘ri yoki kiritilmagan' }, origin);
  }

  // Manual card transfers require a server-validated receipt before the order enters review.
  const receipt = validateReceiptDataUrl(body.photo);
  if (!receipt.ok) {
    const errMap = {
      receipt_required: 'To‘lov chekini yuklang',
      receipt_too_large: 'Chek rasmi 3 MB dan oshmasligi kerak',
      invalid_receipt_format: 'Faqat JPEG, PNG yoki WebP rasm yuklang',
      invalid_receipt_magic: 'Rasm fayli buzilgan yoki noto‘g‘ri formatda',
    };
    return jsonResponse(400, { ok: false, error: errMap[receipt.error] || 'Chek rasmi noto‘g‘ri' }, origin);
  }

  // 6. Generate unique idempotent reference & persist initial order
  const ref = generateOrderRef();
  const orderToken = signOrderToken(ref);
  const tgUserId = tgUser?.id || '';
  const receiptUploadedAt = Date.now();

  const orderRecord = {
    ref,
    status: 'pending', // pending | processing | completed | canceled | manual_pending
    paymentMethod: 'manual',
    paymentStatus: 'manual_review',
    hasReceipt: true,
    receiptUploadedAt,
    gameId: pack.gameId,
    gameName: pack.gameName,
    packId: pack.packId,
    packLabel: orderPackLabel,
    priceUzs: expectedPrice,
    basePriceUzs: basePrice,
    promoCode: promoValid ? promo.code : '',
    promoDiscountPercent,
    coinsReward: orderCoinsReward,
    playerId: targetCheck.value,
    playerDisplay: targetCheck.display,
    server: serverCheck.value,
    region: gameId === 'freefire'
      ? (isAutomaticRegion ? pack.sora?.region || '' : requestedRegion.toUpperCase())
      : pack.sora?.region || '',
    soraService: pack.sora?.service || '',
    soraCollection: pack.sora?.collection || '',
    soraItem: isAutomaticRegion ? pack.sora?.item || '' : '',
    soraQuantity: isCustomSmm ? requestedQuantity : pack.sora?.quantity || null,
    nftRentDays: isNftRent ? pack.sora?.days || null : null,
    soraType: pack.sora?.type || 'game',
    expectedSoraPrice: pack.sora?.expectedSoraPrice || null,
    mapped: isAutomaticRegion && Boolean(pack.sora && pack.sora.service && (pack.sora.item || pack.sora.quantity)),
    tgUserId,
    tgUsername: tgUser?.username || '',
    tgFirstName: tgUser?.first_name || '',
    sourceType,
    charged: null,
    refunded: false,
    soraOrderId: null,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };

  if (promoValid) {
    const reservedPromo = await consumePromoCode(promo.code);
    if (!reservedPromo) {
      return jsonResponse(409, { ok: false, error: 'Promokoddan foydalanish limiti tugadi. Sahifani yangilang.' }, origin);
    }
  }

  // 7. Deliver the receipt photo straight to the admin's private Telegram chat
  // (TG_ADMIN_ID). The upload starts immediately and overlaps with the
  // database write, so pressing the send button delivers as fast as possible.
  const notifyAdmin = async () => {
    if (!adminBotToken || !adminId) return null;

    // The app owns both Telegram webhooks (shop bot: Mini App + Stars payments,
    // receipt bot: approve/reject buttons); refresh them in the background so
    // they never delay the receipt.
    for (const [label, ensure] of [['shop', ensureTelegramWebhook], ['receipt', ensureAdminBotWebhook]]) {
      void ensure()
        .then((webhook) => {
          if (!webhook.ok && !webhook.skipped) {
            console.error(`[Telegram webhook setup error: ${label}]`, webhook.error || 'unknown');
          }
        })
        .catch(() => {});
    }

    const userDisplay = tgUser
      ? `${escapeHtml(tgUser.first_name || 'Mijoz')} ${tgUser.username ? `(@${escapeHtml(tgUser.username)})` : ''} · ID: <code>${escapeHtml(tgUser.id)}</code>`
      : `Veb-brauzer mehmoni`;

    const ordLine = formatOrdLine({
      service: orderRecord.soraService || 'manual',
      item: orderRecord.soraItem || '',
      quantity: orderRecord.soraQuantity || undefined,
      playerId: orderRecord.playerId,
      server: orderRecord.server,
      region: orderRecord.region,
      ref,
      tgUserId: tgUserId || '-',
    });

    const autoModeNote = orderRecord.mapped
      ? '⚡ <b>Avto-yetkazish tayyor:</b> Tasdiqlash Sora API ga yuboradi'
      : '🛠 <b>Qo‘lda bajarish:</b> Sora item xaritasi ulanmagan';

    const caption = [
      `<b>YANGI BUYURTMA · ${escapeHtml(ref)}</b>`,
      '',
      `<b>O‘yin:</b> ${escapeHtml(pack.gameName)}`,
      `<b>Paket:</b> ${escapeHtml(orderPackLabel)}`,
      `<b>Summa:</b> ${expectedPrice.toLocaleString('uz-UZ')} so‘m`,
      `<b>${isNftRent ? 'NFT' : 'Kiritilgan ID'}:</b> <code>${escapeHtml(targetCheck.display)}</code>`,
      isNftRent ? `<b>Ijara muddati:</b> ${Number(pack.sora?.days || 0)} kun` : null,
      serverCheck.value ? `<b>Server ID:</b> <code>${escapeHtml(serverCheck.value)}</code>` : null,
      gameId === 'freefire' ? `<b>Region:</b> ${escapeHtml(requestedRegion.toUpperCase())}` : null,
      `<b>Mijoz:</b> ${userDisplay}`,
      '',
      autoModeNote,
      `<code>${escapeHtml(ordLine)}</code>`,
    ]
      .filter((line) => line !== null)
      .join('\n');

    const form = new FormData();
    form.append('chat_id', adminId);
    form.append('photo', new Blob([receipt.buffer], { type: receipt.mimeType }), `receipt-${ref}.${receipt.ext}`);
    form.append('caption', caption);
    form.append('parse_mode', 'HTML');
    form.append(
      'reply_markup',
      JSON.stringify({
        inline_keyboard: [
          [
            { text: '✅ Tasdiqlash', callback_data: `ok:${ref}` },
            { text: '❌ Rad etish', callback_data: `no:${ref}` },
          ],
        ],
      })
    );

    const tgRes = await telegramApi('sendPhoto', form, true, adminBotToken);
    if (!tgRes?.ok) {
      console.error('[Order TG sendPhoto error]', tgRes?.description || 'unknown');
      return null;
    }
    return {
      chatId: String(tgRes.result?.chat?.id || adminId),
      messageId: tgRes.result?.message_id || 0,
    };
  };

  const notifyPromise = adminBotToken && adminId
    ? notifyAdmin().catch((error) => {
        console.error('[Order TG notify error]', error?.message || error);
        return null;
      })
    : Promise.resolve(null);

  try {
    await saveOrder(orderRecord);
    await saveOrderReceipt(ref, body.photo, receiptUploadedAt);
  } catch (error) {
    if (promoValid) await releasePromoUse(promo.code);
    await deleteOrder(ref).catch(() => {});
    await deleteOrderReceipt(ref).catch(() => {});
    throw error;
  }

  const notifyResult = await notifyPromise;
  const adminNotified = Boolean(notifyResult);
  if (notifyResult?.messageId) {
    try {
      await updateOrder(ref, {
        adminChatId: notifyResult.chatId,
        adminMessageId: notifyResult.messageId,
      });
    } catch {
      // Non-fatal: Telegram callbacks already carry the chat and message ids.
    }
  }

  return jsonResponse(
    200,
    {
      ok: true,
      ref,
      orderToken,
      status: orderRecord.status,
      region: gameId === 'freefire' ? requestedRegion : '',
      priceUzs: expectedPrice,
      coinsReward: orderCoinsReward,
      quantity: requestedQuantity || pack.sora?.quantity || null,
      mapped: orderRecord.mapped,
      adminNotified,
    },
    origin
  );
}
