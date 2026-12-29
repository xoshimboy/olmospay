import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeSoraApiKey, summarizeOrderStatistics } from './_lib.js';
import { buildBotProblems, isOrderAwaitingPaymentReview } from './admin-panel.js';

test('allows payment review only for orders awaiting admin review', () => {
  assert.equal(isOrderAwaitingPaymentReview({ status: 'pending' }), true);
  assert.equal(isOrderAwaitingPaymentReview({ status: 'manual_pending' }), true);
  assert.equal(isOrderAwaitingPaymentReview({ status: 'processing' }), false);
  assert.equal(isOrderAwaitingPaymentReview({ status: 'completed' }), false);
  assert.equal(isOrderAwaitingPaymentReview({ status: 'canceled' }), false);
  assert.equal(isOrderAwaitingPaymentReview({ status: 'awaiting_payment', paymentMethod: 'payme', paymentStatus: 'pending' }), false);
  assert.equal(isOrderAwaitingPaymentReview({ status: 'pending', paymentMethod: 'payme', paymentStatus: 'paid' }), true);
  assert.equal(isOrderAwaitingPaymentReview(null), false);
});

test('normalizes Sora API keys copied with whitespace or common header prefixes', () => {
  assert.equal(normalizeSoraApiKey('  api-key-value  '), 'api-key-value');
  assert.equal(normalizeSoraApiKey('Bearer api-key-value'), 'api-key-value');
  assert.equal(normalizeSoraApiKey('X-API-Key: api-key-value'), 'api-key-value');
  assert.equal(normalizeSoraApiKey('"api-key-value"'), 'api-key-value');
  assert.equal(normalizeSoraApiKey('  '), '');
});

test('reports invalid bot token and skips webhook checks until the bot connects', () => {
  const problems = buildBotProblems({
    configured: true,
    connected: false,
    error: 'Unauthorized',
    adminIdSet: true,
    webhook: { ok: false, error: 'Unauthorized' },
    sora: { ok: true, balance: 500_000 },
  });
  assert.deepEqual(
    problems.map((problem) => problem.code),
    ['token_invalid']
  );
  assert.match(problems[0].title, /Unauthorized/);
});

test('returns no problems when bot, webhook, admin id and Sora balance are healthy', () => {
  const problems = buildBotProblems({
    configured: true,
    connected: true,
    error: null,
    adminIdSet: true,
    webhook: { ok: true, url: 'https://olmospay.vercel.app/.netlify/functions/tg-webhook', external: false, lastError: '', pendingCount: 0 },
    sora: { ok: true, balance: 500_000 },
  });
  assert.deepEqual(problems, []);
});

test('flags low Sora balance, foreign webhook and webhook delivery errors', () => {
  const problems = buildBotProblems({
    configured: true,
    connected: true,
    error: null,
    adminIdSet: false,
    webhook: {
      ok: true,
      url: 'https://old-host.example/bot.php',
      external: true,
      lastError: 'Wrong response from the webhook: 502 Bad Gateway',
      lastErrorAt: Date.now(),
      pendingCount: 35,
    },
    sora: { ok: true, balance: 34 },
  });
  assert.deepEqual(
    problems.map((problem) => problem.code),
    ['webhook_external', 'webhook_last_error', 'webhook_backlog', 'admin_id_missing', 'sora_balance_low']
  );
  assert.equal(problems.find((problem) => problem.code === 'sora_balance_low').level, 'warn');
});

test('summarizes all order states and counts only completed revenue', () => {
  assert.deepEqual(
    summarizeOrderStatistics([
      { status: 'completed', priceUzs: 12_000 },
      { status: 'completed', priceUzs: '18500' },
      { status: 'processing', priceUzs: 99_000 },
      { status: 'canceled', priceUzs: 500 },
      { status: 'manual_pending', priceUzs: 3_000 },
      null,
    ]),
    {
      totalOrders: 5,
      completedOrders: 2,
      pendingOrders: 1,
      processingOrders: 1,
      canceledOrders: 1,
      totalRevenueUzs: 30_500,
    }
  );
});
