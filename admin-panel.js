import { CATALOG, getPublicCatalog } from './_catalog-map.js';
import {
  cancelCoinRewardOrder,
  creditOrderCoins,
  deleteOrder,
  ensureAdminBotWebhook,
  ensureTelegramWebhook,
  escapeHtml,
  getAdminBotToken,
  getCardSettings,
  getCorsHeaders,
  getOrder,
  getOrderReceipt,
  getStorefrontSettings,
  listPromoCodes,
  savePromoCode,
  setPromoCodeEnabled,
  deletePromoCode,
  saveStorefrontSettings,
  getAdminMessageLogs,
  jsonResponse,
  getOrderStatistics,
  getShopBotToken,
  listAllOrders,
  listTelegramCustomerIds,
  listTelegramSubscribers,
  getTelegramSubscriberSummary,
  countRecentlyActiveTelegramUsers,
  recordAdminMessageLog,
  resolveBotTokenForChat,
  saveCardSettings,
  soraRequest,
  telegramApi,
  updateOrder,
  verifyAdminAccess,
} from './_lib.js';
import { applySoraStatusOutcome, executeSoraApproval, publishOrderProof } from './tg-webhook.js';

export function isOrderAwaitingPaymentReview(order) {
  if (!order) return false;
  if (order.paymentMethod === 'payme' && order.paymentStatus !== 'paid') return false;
  return ['pending', 'manual_pending'].includes(order.status);
}

function formatSoraError(result) {
  const status = Number(result?.status || 0);
  const code = String(result?.error?.code || '').trim();
  if (status === 401 || status === 403) return `HTTP ${status} · Sora API kaliti yoki ruxsati rad etildi.`;
  if (status === 429) return `HTTP 429 · Sora API so‘rov limiti vaqtincha to‘ldi.`;
  return [status ? `HTTP ${status}` : '', code, result?.error?.message || 'Sora API bilan aloqa yo‘q.']
    .filter(Boolean)
    .join(' · ');
}

const LOW_SORA_BALANCE_UZS = 100_000;

export function buildBotProblems({ configured, connected, error, adminIdSet, webhook, sora } = {}) {
  const problems = [];
  const botError = String(error || '').trim();

  if (!configured) {
    problems.push({
      code: 'token_missing',
      level: 'error',
      title: 'TG_BOT_TOKEN sozlanmagan',
      hint: 'Vercel → Settings → Environment Variables bo‘limida bot tokenini kiriting va qayta deploy qiling.',
    });
  } else if (!connected) {
    problems.push({
      code: 'token_invalid',
      level: 'error',
      title: `Bot tokeni qabul qilinmadi${botError ? `: ${botError}` : ''}`,
      hint: 'BotFather’dan tokenni qayta nusxalab, TG_BOT_TOKEN qiymatiga bo‘sh joysiz saqlang (ko‘rinishi: 123456789:AA...).',
    });
  }

  if (connected) {
    if (!webhook?.ok) {
      problems.push({
        code: 'webhook_not_set',
        level: 'error',
        title: 'Telegram webhook ulanmagan',
        hint: webhook?.error || 'Ilova webhookni o‘zi ulaydi — admin panelni bir marta yangilab ko‘ring.',
      });
    } else {
      if (webhook.external) {
        problems.push({
          code: 'webhook_external',
          level: 'error',
          title: `Webhook boshqa manzilga ulangan: ${webhook.url}`,
          hint: 'Ilova webhookni o‘z manziliga qayta ulaydi. Agar takrorlansa, eski bot hostingini o‘chiring.',
        });
      }
      if (webhook.lastError) {
        const at = Number(webhook.lastErrorAt) > 0 ? new Date(Number(webhook.lastErrorAt)).toLocaleString('uz-UZ') : '';
        problems.push({
          code: 'webhook_last_error',
          level: 'warn',
          title: `Telegram webhook xatosi: ${webhook.lastError}`,
          hint: `${at ? `Xato vaqti: ${at}. ` : ''}Webhook manzili ochiq HTTPS ekanini tekshiring.`,
        });
      }
      if (Number(webhook.pendingCount) >= 20) {
        problems.push({
          code: 'webhook_backlog',
          level: 'warn',
          title: `Navbatda ${Number(webhook.pendingCount)} ta yangilanmagan xabar bor`,
          hint: 'Webhook manzili javob bermayapti. Server loglarini tekshiring.',
        });
      }
    }
  }

  if (!adminIdSet) {
    problems.push({
      code: 'admin_id_missing',
      level: 'error',
      title: 'TG_ADMIN_ID kiritilmagan',
      hint: 'To‘lov cheklari va tasdiqlash tugmalari admin chatiga yuborilmasligi mumkin.',
    });
  }

  if (sora && sora.ok === false) {
    problems.push({
      code: 'sora_unavailable',
      level: 'error',
      title: `Sora API ulanmadi${sora.error ? `: ${sora.error}` : ''}`,
      hint: 'SORA_API_KEY va Sora hisob holatini tekshiring.',
    });
  } else if (sora?.ok && Number(sora.balance) < LOW_SORA_BALANCE_UZS) {
    problems.push({
      code: 'sora_balance_low',
      level: 'warn',
      title: `Sora balansi kam: ${Number(sora.balance || 0).toLocaleString('uz-UZ')} so‘m`,
      hint: 'Buyurtmalarni avtomatik tasdiqlash uchun Sora hisobini to‘ldiring.',
    });
  }

  return problems;
}

export async function handler(event) {
  const origin = event.headers?.origin || event.headers?.Origin || '';

  if (event.httpMethod === 'OPTIONS') {
    return { statusCode: 204, headers: getCorsHeaders(origin), body: '' };
  }

  let body = {};
  if (event.httpMethod === 'POST') {
    try {
      body = JSON.parse(event.body || '{}');
    } catch {
      return jsonResponse(400, { ok: false, error: 'Noto‘g‘ri JSON ma’lumot' }, origin);
    }
  }

  const auth = verifyAdminAccess({
    headers: event.headers,
    initData: typeof body.initData === 'string' ? body.initData : '',
    adminKey: typeof body.adminKey === 'string' ? body.adminKey : '',
    adminToken: typeof body.adminToken === 'string' ? body.adminToken : '',
  });

  const lowerHeaders = Object.fromEntries(
    Object.entries(event.headers || {}).map(([k, v]) => [k.toLowerCase(), String(v || '')])
  );
  const hasAnyCredential = Boolean(
    body.initData ||
      body.adminKey ||
      body.adminToken ||
      lowerHeaders['x-tg-init-data'] ||
      lowerHeaders['x-admin-key'] ||
      lowerHeaders['x-admin-token']
  );

  if (!auth.ok) {
    return jsonResponse(
      401,
      {
        ok: false,
        code: hasAnyCredential ? 'invalid_credentials' : 'auth_required',
        error: hasAnyCredential
          ? 'Admin kaliti yoki sessiya havolasi noto‘g‘ri. Qaytadan kiriting yoki botda /panel yozing.'
          : 'Kirish uchun Telegram botda /panel yozing yoki ADMIN_PANEL_KEY ni kiriting.',
      },
      origin
    );
  }

  if (event.httpMethod === 'GET') {
    const query = event.queryStringParameters || {};

    const receiptRef = String(query.receipt || '').trim();
    if (receiptRef) {
      const order = await getOrder(receiptRef);
      if (!order) {
        return jsonResponse(404, { ok: false, error: 'Buyurtma topilmadi' }, origin);
      }
      const receipt = await getOrderReceipt(receiptRef);
      if (!receipt) {
        return jsonResponse(404, { ok: false, error: 'Bu buyurtma uchun to‘lov cheki saqlanmagan.' }, origin);
      }
      return jsonResponse(200, { ok: true, ref: receiptRef, receipt }, origin);
    }

    if (String(query.subscribers || '') === '1') {
      const [subscribers, subscriberStats] = await Promise.all([
        listTelegramSubscribers(),
        getTelegramSubscriberSummary(),
      ]);
      return jsonResponse(200, { ok: true, subscribers, subscriberStats }, origin);
    }

    const shopBotToken = getShopBotToken();
    const adminBotToken = getAdminBotToken();
    const [orders, stats, card, soraMe, soraSvc, tgMe, receiptTgMe, customerIds, activeUsers, messageLogs, storefrontSettings, promoCodes, subscriberStats] = await Promise.all([
      listAllOrders(60),
      getOrderStatistics(),
      getCardSettings(),
      soraRequest('/me', { method: 'GET', useCache: true }),
      soraRequest('/services', { method: 'GET', useCache: true }),
      shopBotToken ? telegramApi('getMe', {}, false, shopBotToken) : Promise.resolve(null),
      adminBotToken ? telegramApi('getMe', {}, false, adminBotToken) : Promise.resolve(null),
      listTelegramCustomerIds(),
      countRecentlyActiveTelegramUsers(),
      getAdminMessageLogs(30),
      getStorefrontSettings(),
      listPromoCodes(),
      getTelegramSubscriberSummary(),
    ]);
    const [webhook, receiptWebhook] = await Promise.all([ensureTelegramWebhook(), ensureAdminBotWebhook()]);

    const sora = {
      ok: soraMe.ok,
      balance: soraMe.ok ? soraMe.data?.balance : null,
      currency: soraMe.ok ? soraMe.data?.currency || 'UZS' : 'UZS',
      discountPercent: soraMe.ok ? soraMe.data?.discount_percent ?? 0 : null,
      spentToday: soraMe.ok ? soraMe.data?.spent_today ?? 0 : null,
      dailyLimit: soraMe.ok ? soraMe.data?.daily_limit ?? 0 : null,
      servicesCount: soraSvc.ok && Array.isArray(soraSvc.data?.services) ? soraSvc.data.services.length : 0,
      services: soraSvc.ok && Array.isArray(soraSvc.data?.services) ? soraSvc.data.services : [],
      error: !soraMe.ok ? formatSoraError(soraMe) : null,
    };
    const botStatus = {
      configured: Boolean(shopBotToken),
      connected: Boolean(tgMe?.ok),
      error: !tgMe?.ok
        ? tgMe?.description || (shopBotToken ? 'Telegram bot bilan aloqa yo‘q' : 'TG_BOT_TOKEN sozlanmagan')
        : null,
      adminIdSet: Boolean(process.env.TG_ADMIN_ID),
      username: tgMe?.ok && tgMe.result?.username ? tgMe.result.username : null,
    };
    const receiptBotStatus = {
      separate: Boolean(adminBotToken) && adminBotToken !== shopBotToken,
      connected: Boolean(receiptTgMe?.ok),
      username: receiptTgMe?.ok && receiptTgMe.result?.username ? receiptTgMe.result.username : null,
      error: receiptTgMe?.ok ? null : receiptTgMe?.description || null,
      webhookOk: Boolean(receiptWebhook.ok),
      webhookError: receiptWebhook.ok ? null : receiptWebhook.error || null,
    };
    const webhookInfo = {
      ok: Boolean(webhook.ok),
      url: webhook.url || '',
      external: Boolean(webhook.external),
      error: webhook.ok ? null : webhook.error || null,
      lastError: webhook.lastError || '',
      lastErrorAt: Number(webhook.lastErrorAt) || 0,
      pendingCount: Number(webhook.pendingCount) || 0,
    };

    return jsonResponse(
      200,
      {
        ok: true,
        authMode: auth.mode,
        stats: {
          ...stats,
          uniqueCustomers: customerIds.length,
          activeUsers,
          storeServicesCount: CATALOG.length,
        },
        subscriberStats,
        orders,
        messageLogs,
        card,
        storefrontSettings,
        promoCodes,
        games: getPublicCatalog(storefrontSettings.priceOverrides, storefrontSettings.disabledPackIds),
        adminGames: getPublicCatalog(storefrontSettings.priceOverrides, storefrontSettings.disabledPackIds, true),
        sora,
        bot: {
          ...botStatus,
          webhookConfigured: webhookInfo.ok,
          webhookUrl: webhookInfo.url,
          webhookExternal: webhookInfo.external,
          webhookError: webhookInfo.error,
          webhookLastError: webhookInfo.lastError,
          webhookLastErrorAt: webhookInfo.lastErrorAt,
          webhookPendingCount: webhookInfo.pendingCount,
          problems: buildBotProblems({ ...botStatus, webhook: webhookInfo, sora }),
          receiptBot: receiptBotStatus,
        },
      },
      origin
    );
  }

  if (event.httpMethod === 'POST') {
    const action = String(body.action || '').trim();

    if (action === 'save-storefront-settings') {
      try {
        const storefrontSettings = await saveStorefrontSettings({
          priceOverrides: body.priceOverrides,
          disabledPackIds: body.disabledPackIds,
          proofChannelId: body.proofChannelId,
          adminContactLink: body.adminContactLink,
        });
        return jsonResponse(200, {
          ok: true,
          storefrontSettings,
          games: getPublicCatalog(storefrontSettings.priceOverrides, storefrontSettings.disabledPackIds),
          adminGames: getPublicCatalog(storefrontSettings.priceOverrides, storefrontSettings.disabledPackIds, true),
        }, origin);
      } catch (error) {
        const reason = error instanceof Error ? error.message : '';
        const message = reason === 'invalid_admin_contact'
          ? 'Admin kontakti uchun @username yoki https://t.me/username kiriting.'
          : 'Kanal ID yoki narxlar noto‘g‘ri.';
        return jsonResponse(400, { ok: false, error: message }, origin);
      }
    }

    if (action === 'save-promo-code') {
      try {
        const promoCode = await savePromoCode({ code: body.code, maxUses: body.maxUses });
        return jsonResponse(200, { ok: true, promoCode, promoCodes: await listPromoCodes() }, origin);
      } catch {
        return jsonResponse(400, { ok: false, error: 'Promokod 3–32 ta lotin harfi/raqam va foydalanish limitidan iborat bo‘lishi kerak.' }, origin);
      }
    }

    if (action === 'toggle-promo-code') {
      try {
        const promoCode = await setPromoCodeEnabled(body.code, body.enabled);
        if (!promoCode) return jsonResponse(404, { ok: false, error: 'Promokod topilmadi.' }, origin);
        return jsonResponse(200, { ok: true, promoCode, promoCodes: await listPromoCodes() }, origin);
      } catch {
        return jsonResponse(400, { ok: false, error: 'Promokod noto‘g‘ri.' }, origin);
      }
    }

    if (action === 'delete-promo-code') {
      try {
        const deleted = await deletePromoCode(body.code);
        return jsonResponse(deleted ? 200 : 404, { ok: deleted, promoCodes: await listPromoCodes(), error: deleted ? undefined : 'Promokod topilmadi.' }, origin);
      } catch {
        return jsonResponse(400, { ok: false, error: 'Promokod noto‘g‘ri.' }, origin);
      }
    }

    if (action === 'save-card') {
      try {
        const card = await saveCardSettings({
          number: body.number,
          holder: body.holder,
          bank: body.bank,
        });
        return jsonResponse(200, { ok: true, card }, origin);
      } catch {
        return jsonResponse(400, { ok: false, error: '16 xonali karta raqami, egasi va bank nomini kiriting' }, origin);
      }
    }

    if (action === 'send-message') {
      const target = String(body.target || '').trim();
      const targetType = String(body.targetType || target).trim();
      const text = String(body.text || '').trim();
      if (!text || text.length > 3500) {
        return jsonResponse(400, { ok: false, error: 'Xabar matni 1–3500 belgi bo‘lishi kerak' }, origin);
      }
      if (!getShopBotToken()) {
        return jsonResponse(503, { ok: false, error: 'TG_BOT_TOKEN sozlanmagan' }, origin);
      }

      const botCheck = await telegramApi('getMe', {}, false, getShopBotToken());
      if (!botCheck?.ok) {
        return jsonResponse(503, { ok: false, error: botCheck?.description || 'Telegram bot tokeni ishlamayapti' }, origin);
      }

      if (targetType === 'broadcast') {
        const ids = await listTelegramCustomerIds();
        if (ids.length === 0) {
          return jsonResponse(400, { ok: false, error: 'Hali botda /start bosgan foydalanuvchilar yo‘q' }, origin);
        }
        let sentCount = 0;
        let failedCount = 0;
        for (const uid of ids) {
          try {
            const result = await telegramApi('sendMessage', {
              chat_id: uid,
              text: escapeHtml(text),
              parse_mode: 'HTML',
            }, false, getShopBotToken());
            if (result?.ok) sentCount += 1;
            else failedCount += 1;
          } catch {
            failedCount += 1;
          }
        }
        const status = failedCount === 0 ? 'sent' : sentCount > 0 ? 'partial' : 'failed';
        const messageLogs = await recordAdminMessageLog({
          target: 'broadcast',
          preview: text,
          totalTargets: ids.length,
          sentCount,
          failedCount,
          status,
        });
        return jsonResponse(
          sentCount > 0 ? 200 : 502,
          {
            ok: sentCount > 0,
            sentCount,
            failedCount,
            totalTargets: ids.length,
            messageLogs,
            error: sentCount === 0 ? 'Xabar hech bir mijozga yetkazilmadi.' : undefined,
          },
          origin
        );
      }

      const chatId = targetType === 'admin' || !targetType ? String(process.env.TG_ADMIN_ID || '').trim() : target;
      if (!/^-?\d{5,20}$/.test(chatId)) {
        return jsonResponse(400, { ok: false, error: 'Telegram Chat ID noto‘g‘ri' }, origin);
      }
      let result;
      try {
        result = await telegramApi('sendMessage', {
          chat_id: chatId,
          text: escapeHtml(text),
          parse_mode: 'HTML',
        }, false, resolveBotTokenForChat(chatId));
      } catch {
        result = null;
      }
      const sentCount = result?.ok ? 1 : 0;
      const messageLogs = await recordAdminMessageLog({
        target: targetType === 'custom' ? 'custom' : 'admin',
        preview: text,
        totalTargets: 1,
        sentCount,
        failedCount: sentCount ? 0 : 1,
        status: sentCount ? 'sent' : 'failed',
      });
      if (!result?.ok) {
        return jsonResponse(502, {
          ok: false,
          error: result?.description || 'Telegram xabar yuborilmadi',
          messageLogs,
        }, origin);
      }
      return jsonResponse(200, { ok: true, sentCount, failedCount: 0, totalTargets: 1, messageLogs }, origin);
    }

    const ref = String(body.ref || '').trim();
    if (action === 'delete-order') {
      const result = await deleteOrder(ref);
      if (!result.ok) {
        const statusCode = result.reason === 'not_found' ? 404 : 409;
        const message = result.reason === 'protected_status'
          ? 'Bajarilgan yoki jarayondagi buyurtmalar moliyaviy tarixni saqlash uchun o‘chirilmaydi.'
          : 'Buyurtma topilmadi.';
        return jsonResponse(statusCode, { ok: false, error: message }, origin);
      }
      return jsonResponse(200, { ok: true, ref }, origin);
    }

    const order = await getOrder(ref);
    if (!order) {
      return jsonResponse(404, { ok: false, error: 'Buyurtma topilmadi' }, origin);
    }

    if (action === 'reject-order') {
      if (order.paymentMethod === 'payme' && order.paymentStatus === 'paid') {
        return jsonResponse(409, {
          ok: false,
          code: 'payme_refund_required',
          error: 'Payme orqali to‘langan buyurtmani bekor qilish uchun avval Payme Merchant kabinetida pulni qaytaring.',
        }, origin);
      }
      if (order.status === 'canceled') {
        return jsonResponse(200, { ok: true, order, alreadyProcessed: true }, origin);
      }
      if (!isOrderAwaitingPaymentReview(order)) {
        return jsonResponse(409, {
          ok: false,
          code: 'order_not_reviewable',
          error: 'Bu buyurtma allaqachon ko‘rib chiqilgan yoki bajarilmoqda.',
        }, origin);
      }
      const cancellation = order.sourceType === 'coin_reward'
        ? await cancelCoinRewardOrder(ref)
        : {
            order: await updateOrder(ref, {
              status: 'canceled',
              customerNotifiedAt: order.customerNotifiedAt || Date.now(),
            }),
            refundedCoins: 0,
          };
      const updated = cancellation.order;
      if (order.adminChatId && order.adminMessageId) {
        const caption = `RAD ETILDI · ${escapeHtml(ref)}\nAdmin panel orqali bekor qilindi.${cancellation.refundedCoins ? ` ${cancellation.refundedCoins} tanga qaytarildi.` : ''}`;
        await telegramApi(order.sourceType === 'coin_reward' ? 'editMessageText' : 'editMessageCaption', {
          chat_id: order.adminChatId,
          message_id: order.adminMessageId,
          parse_mode: 'HTML',
          ...(order.sourceType === 'coin_reward' ? { text: caption } : { caption }),
          reply_markup: { inline_keyboard: [] },
        }, false, getAdminBotToken());
      }
      if (order.tgUserId && !order.customerNotifiedAt) {
        await telegramApi('sendMessage', {
          chat_id: order.tgUserId,
          parse_mode: 'HTML',
          text: order.sourceType === 'coin_reward'
            ? `Mukofot so‘rovingiz bekor qilindi. Buyurtma: <code>${escapeHtml(ref)}</code>${cancellation.refundedCoins ? `\n${cancellation.refundedCoins} tanga balansingizga qaytarildi.` : ''}`
            : `Buyurtmangiz rad etildi. Raqam: <code>${escapeHtml(ref)}</code>\nSabab: to‘lov tasdiqlanmadi.`,
        }, false, getShopBotToken());
      }
      return jsonResponse(200, { ok: true, order: updated, refundedCoins: cancellation.refundedCoins }, origin);
    }

    if (action === 'manual-done') {
      if (order.status === 'completed') {
        return jsonResponse(200, { ok: true, order, coinsAwarded: 0, alreadyProcessed: true }, origin);
      }
      if (!isOrderAwaitingPaymentReview(order)) {
        return jsonResponse(409, {
          ok: false,
          code: 'order_not_reviewable',
          error: 'Bu buyurtma allaqachon ko‘rib chiqilgan yoki bajarilmoqda.',
        }, origin);
      }
      const updated = await updateOrder(ref, {
        status: 'completed',
        customerNotifiedAt: order.customerNotifiedAt || Date.now(),
      });
      const completedOrder = updated || { ...order, status: 'completed' };
      const coinRes = await creditOrderCoins(completedOrder);
      if (order.sourceType !== 'coin_reward') await publishOrderProof(completedOrder);
      if (order.adminChatId && order.adminMessageId) {
        const completionText = `QO‘LDA BAJARILDI · ${escapeHtml(ref)}\nAdmin panel orqali tasdiqlandi.${
          coinRes.coins > 0 ? `\n+${coinRes.coins} tanga` : ''
        }`;
        await telegramApi(order.sourceType === 'coin_reward' ? 'editMessageText' : 'editMessageCaption', {
          chat_id: order.adminChatId,
          message_id: order.adminMessageId,
          parse_mode: 'HTML',
          ...(order.sourceType === 'coin_reward' ? { text: completionText } : { caption: completionText }),
          reply_markup: { inline_keyboard: [] },
        }, false, getAdminBotToken());
      }
      if (order.tgUserId && !order.customerNotifiedAt) {
        await telegramApi('sendMessage', {
          chat_id: order.tgUserId,
          parse_mode: 'HTML',
          text: `Buyurtmangiz bajarildi!\nRaqam: <code>${escapeHtml(ref)}</code>\nPaket: ${escapeHtml(order.packLabel)}${
            coinRes.coins > 0 ? `\n\n+${coinRes.coins} tanga hisobingizga qo‘shildi!` : ''
          }`,
        }, false, getShopBotToken());
      }
      return jsonResponse(200, { ok: true, order: updated, coinsAwarded: coinRes.coins }, origin);
    }

    if (action === 'check-order') {
      if (!order.mapped) {
        return jsonResponse(200, { ok: true, order }, origin);
      }
      const soraRes = await soraRequest(`/status?ref=${encodeURIComponent(ref)}`, { method: 'GET' });
      if (!soraRes.ok || !soraRes.data?.order) {
        return jsonResponse(502, { ok: false, error: soraRes.error?.message || 'Sora holatini olib bo‘lmadi' }, origin);
      }
      const s = soraRes.data.order;
      const ordObj = {
        service: order.soraService || '',
        item: order.soraItem || '',
        quantity: order.soraQuantity || undefined,
        playerId: order.playerId || '',
        server: order.server || '',
        region: order.region || '',
        ref: order.ref,
        tgUserId: order.tgUserId || '',
      };
      const synced = await applySoraStatusOutcome({
        chatId: order.adminChatId,
        messageId: order.adminMessageId,
        isCaption: true,
        ord: ordObj,
        stored: order,
        soraOrder: s,
        adminId: String(process.env.TG_ADMIN_ID || '').trim(),
      });
      const updated = (await updateOrder(ref, { lastSoraPollAt: Date.now() })) || synced || order;
      return jsonResponse(200, { ok: true, order: updated }, origin);
    }


    if (action === 'approve-order') {
      if (order.status === 'processing' || order.status === 'completed' || order.status === 'canceled') {
        return jsonResponse(200, { ok: true, order, alreadyProcessed: true }, origin);
      }
      if (!isOrderAwaitingPaymentReview(order)) {
        return jsonResponse(409, {
          ok: false,
          code: 'order_not_reviewable',
          error: 'Bu buyurtma allaqachon ko‘rib chiqilgan yoki bajarilmoqda.',
        }, origin);
      }

      const res = await executeSoraApproval({
        ref,
        stored: order,
        chatId: order.adminChatId,
        messageId: order.adminMessageId,
        isCaption: true,
      });

      if (!res.ok) {
        return jsonResponse(502, {
          ok: false,
          code: res.code || 'sora_error',
          error: res.error || 'Sora API buyurtmani qabul qilmadi',
        }, origin);
      }

      return jsonResponse(
        200,
        {
          ok: true,
          order: res.order,
          ...(res.manual ? { note: 'Qo‘lda bajarish navbatiga o‘tkazildi' } : {}),
        },
        origin
      );
    }

    return jsonResponse(400, { ok: false, error: 'Noma’lum amal' }, origin);
  }

  return jsonResponse(405, { ok: false, error: 'Method not allowed' }, origin);
}
