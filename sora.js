import { getPublicCatalog } from './_catalog-map.js';
import { getCorsHeaders, getStorefrontSettings, jsonResponse, soraRequest } from './_lib.js';
import { NFT_RENT_SERVICE_ID, fetchNftRentCatalog } from './nft-rent.js';

export async function handler(event) {
  const origin = event.headers?.origin || event.headers?.Origin || '';

  if (event.httpMethod === 'OPTIONS') {
    return { statusCode: 204, headers: getCorsHeaders(origin), body: '' };
  }
  if (event.httpMethod !== 'GET') {
    return jsonResponse(405, { ok: false, error: { code: 'method_not_allowed', message: 'Faqat GET ruxsat etilgan' } }, origin);
  }

  const params = event.queryStringParameters || {};
  const path = String(params.path || 'public-catalog').trim();

  if (path === 'public-catalog') {
    const settings = await getStorefrontSettings();
    return {
      statusCode: 200,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'public, max-age=60, stale-while-revalidate=600',
        ...getCorsHeaders(origin),
      },
      body: JSON.stringify({
        ok: true,
        games: getPublicCatalog(settings.priceOverrides, settings.disabledPackIds),
        adminContactLink: settings.adminContactLink || '',
      }),
    };
  }

  // Strictly permit ONLY `services` and `catalog` from Sora API.
  // Never expose /me (balance) or /order (spends funds) on public endpoints.
  if (path === 'services') {
    const res = await soraRequest('/services', { method: 'GET', useCache: true });
    if (!res.ok) {
      return jsonResponse(res.status || 502, { ok: false, error: res.error }, origin);
    }
    return jsonResponse(200, res.data, origin);
  }

  if (path === 'catalog') {
    const service = String(params.service || '').trim();
    if (!/^[A-Za-z0-9_.-]{1,64}$/.test(service)) {
      return jsonResponse(400, { ok: false, error: { code: 'invalid_service', message: 'Service kodi noto‘g‘ri' } }, origin);
    }
    if (service === NFT_RENT_SERVICE_ID) {
      const res = await fetchNftRentCatalog({
        collection: String(params.collection || '').trim(),
        cursor: String(params.cursor || '').trim(),
      });
      if (!res.ok) {
        return jsonResponse(res.status || 502, { ok: false, error: res.error }, origin);
      }
      return jsonResponse(200, res.data, origin);
    }

    const query = new URLSearchParams({ service, lang: 'uz' });
    for (const opt of ['category', 'collection', 'region']) {
      const val = String(params[opt] || '').trim();
      if (val && /^[A-Za-z0-9_.:-]{1,64}$/.test(val)) {
        query.set(opt, val);
      }
    }
    const cursor = String(params.cursor || '').trim();
    if (cursor && /^[A-Za-z0-9_\-=+/.]{1,512}$/.test(cursor)) {
      query.set('cursor', cursor);
    }
    const res = await soraRequest(`/catalog?${query.toString()}`, { method: 'GET', useCache: true });
    if (!res.ok) {
      return jsonResponse(res.status || 502, { ok: false, error: res.error }, origin);
    }
    return jsonResponse(200, res.data, origin);
  }

  return jsonResponse(403, { ok: false, error: { code: 'forbidden_path', message: 'Ushbu endpointga ruxsat yo‘q' } }, origin);
}
