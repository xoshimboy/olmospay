import { useEffect } from 'react';
import { RefreshCw, ShoppingBag, ArrowRight, CheckCircle2, Clock3, XCircle, Loader2 } from 'lucide-react';
import type { I18nDict } from '../data/i18n';
import type { Lang, OrderHistoryItem, OrderStatus } from '../types';
import { formatOrderDate, formatUzs } from '../utils/format';

interface HistoryPageProps {
  t: I18nDict;
  lang: Lang;
  orders: OrderHistoryItem[];
  refreshing: boolean;
  onRefresh: () => void;
  onBrowseGames: () => void;
}

function StatusLabel({ status, label }: { status: OrderStatus; label: string }) {
  const Icon =
    status === 'completed'
      ? CheckCircle2
      : status === 'canceled'
        ? XCircle
        : status === 'processing'
          ? Loader2
          : Clock3;

  const toneCls =
    status === 'completed'
      ? 'clay-alert-success text-[#1c7a3d]'
      : status === 'canceled'
        ? 'clay-alert-danger text-[#b3261e]'
        : 'clay-chip text-[var(--accent)]';

  return (
    <span className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-bold ${toneCls}`}>
      <Icon size={13} className={status === 'processing' ? 'animate-spin' : ''} />
      <span>{label}</span>
    </span>
  );
}

export function HistoryPage({ t, lang, orders, refreshing, onRefresh, onBrowseGames }: HistoryPageProps) {
  const hasActiveOrder = orders.some((o) => o.status === 'awaiting_payment' || o.status === 'pending' || o.status === 'processing' || o.status === 'manual_pending');

  useEffect(() => {
    if (!hasActiveOrder) return;
    const timer = window.setInterval(() => {
      if (!refreshing) {
        onRefresh();
      }
    }, 4_000);
    return () => window.clearInterval(timer);
  }, [hasActiveOrder, refreshing, onRefresh]);

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-4">
        <h1 className="font-display text-[26px] font-extrabold text-[var(--ink)]">{t.historyTitle}</h1>
        <button
          type="button"
          onClick={onRefresh}
          disabled={refreshing}
          className="clay-btn min-h-[44px] px-4 rounded-full text-xs font-bold text-[var(--accent)] inline-flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
        >
          <RefreshCw size={14} className={refreshing ? 'animate-spin' : ''} />
          <span>{t.historyRefresh}</span>
        </button>
      </div>

      {orders.length === 0 ? (
        <div className="clay-card rounded-[28px] p-8 sm:p-12 text-center max-w-lg mx-auto">
          <div className="clay-icon-soft mx-auto h-16 w-16 rounded-[22px] flex items-center justify-center">
            <ShoppingBag size={28} />
          </div>
          <h3 className="mt-4 font-display text-lg font-extrabold text-[var(--ink)]">{t.historyEmptyTitle}</h3>
          <p className="mt-1.5 text-sm leading-relaxed text-[var(--ink-muted)]">{t.historyEmptyDesc}</p>
          <button
            type="button"
            onClick={onBrowseGames}
            className="clay-btn-primary mt-5 min-h-[46px] px-6 rounded-full font-bold text-sm inline-flex items-center gap-2 cursor-pointer"
          >
            <span>{t.historyEmptyCta}</span>
            <ArrowRight size={16} />
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {orders.map((order) => (
            <article
              key={order.ref}
              className="clay-card rounded-[26px] p-5 space-y-3"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h3 className="font-display text-base font-extrabold text-[var(--ink)]">{order.gameName}</h3>
                  <p className="mt-0.5 text-[13px] text-[var(--ink-muted)]">{order.packLabel}</p>
                </div>
                <StatusLabel status={order.status} label={t.statusMap[order.status] || order.status} />
              </div>

              <div className="clay-divider" />

              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--ink-muted)]">
                <div className="flex items-center gap-2">
                  <span className="font-mono-num font-semibold text-[var(--ink)]">{order.ref}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono-num">
                    {order.playerDisplay}
                    {order.server ? ` (${order.server})` : ''}
                  </span>
                </div>
                <span className="font-mono-num text-sm font-bold text-[var(--gold-2)]">
                  {formatUzs(order.priceUzs, t.uzs)}
                </span>
              </div>

              <div className="flex items-center justify-between gap-2 text-xs text-[var(--ink-muted)]">
                <span>{formatOrderDate(order.createdAt, lang)}</span>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
