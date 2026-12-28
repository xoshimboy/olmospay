import { getCorsHeaders, getStorefrontSettings, jsonResponse } from './_lib.js';

/**
 * Public read-only endpoint for the hosted PHP bot (bot/index.php).
 * It exposes the admin panel's mandatory-subscription settings so the bot
 * gates users on the same channel the Mini App uses.
 */
export async function handler(event) {
  const origin = event.headers?.origin || event.headers?.Origin || '';
  if (event.httpMethod === 'OPTIONS') return { statusCode: 204, headers: getCorsHeaders(origin), body: '' };
  if (event.httpMethod !== 'GET') {
    return jsonResponse(405, { ok: false, error: 'Faqat GET so‘rovi qabul qilinadi' }, origin);
  }

  try {
    const settings = await getStorefrontSettings();
    const channel = String(settings.subscriptionChannelId || '').trim();
    const link = String(settings.subscriptionLink || '').trim() ||
      (/^@[A-Za-z0-9_]{5,32}$/.test(channel) ? `https://t.me/${channel.slice(1)}` : '');
    return jsonResponse(200, {
      ok: true,
      subscription: {
        required: Boolean(settings.mandatorySubscription && channel),
        channel,
        link,
      },
    }, origin);
  } catch (error) {
    console.error('[Bot config error]', error);
    return jsonResponse(500, { ok: false, error: 'Sozlamalarni o‘qib bo‘lmadi' }, origin);
  }
}
