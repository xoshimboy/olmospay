import { useEffect, useRef, useState } from 'react';
import { AlertCircle, Check, CheckCircle2, Copy, ImagePlus, Loader2, RefreshCw, ShieldCheck } from 'lucide-react';
import type { I18nDict } from '../data/i18n';
import type { CardInfo, GameItem, GameRegion, Lang, OrderHistoryItem, PackItem } from '../types';
import { CHECKOUT_SECONDS, compressReceiptImage, formatTimer, formatUzs } from '../utils/format';
import { triggerHaptic } from '../utils/telegram';

const REGION_LABELS: Record<GameRegion, string> = {
  global: 'GLOBAL',
  cis: 'RU / CIS',
  br: 'BR',
  eu: 'EU',
  me: 'AE / ME',
};

interface CheckoutPageProps {
  t: I18nDict;
  lang: Lang;
  game: GameItem;
  pack: PackItem;
  playerID: string;
  serverID: string;
  region: GameRegion;
  initData: string;
  promoCode?: string;
  cardInfo: CardInfo;
  nftRent?: {
    collection: string;
    collectionName: string;
    item: string;
    days: number;
  } | null;
  onOrderCreated: (order: OrderHistoryItem) => void;
  onGoHistory: () => void;
}

export function CheckoutPage({
  t,
  game,
  pack,
  playerID,
  serverID,
  region,
  initData,
  promoCode = '',
  cardInfo,
  nftRent = null,
  onOrderCreated,
  onGoHistory,
}: CheckoutPageProps) {
  const [secondsLeft, setSecondsLeft] = useState(CHECKOUT_SECONDS);
  const [copied, setCopied] = useState(false);
  const [receiptDataUrl, setReceiptDataUrl] = useState('');
  const [fileName, setFileName] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submittedRef, setSubmittedRef] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const formattedCardNumber = cardInfo.number.replace(/\s+/g, '').replace(/(\d{4})(?=\d)/g, '$1 ');

  useEffect(() => {
    setSecondsLeft(CHECKOUT_SECONDS);
    setReceiptDataUrl('');
    setFileName('');
    setSubmittedRef('');
  }, [game.id, pack.id]);

  useEffect(() => {
    if (secondsLeft <= 0 || submittedRef) return;
    const id = window.setInterval(() => {
      setSecondsLeft((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(id);
  }, [secondsLeft, submittedRef]);

  const timerExpired = secondsLeft <= 0;

  async function copyCardNum() {
    try {
      await navigator.clipboard.writeText(cardInfo.number.replace(/\s+/g, ''));
      setCopied(true);
      triggerHaptic('light');
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setErrorMsg(t.errNetwork);
    }
  }

  async function onFileSelected(event: React.ChangeEvent<HTMLInputElement>) {
    setErrorMsg('');
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      const compressed = await compressReceiptImage(file);
      setReceiptDataUrl(compressed);
      setFileName(file.name);
      triggerHaptic('light');
    } catch (error) {
      const code = error instanceof Error ? error.message : '';
      setErrorMsg(code === 'FILE_TOO_LARGE' ? t.errFileTooLarge : t.errFileType);
      setReceiptDataUrl('');
      setFileName('');
    }
  }

  async function sendOrder() {
    if (submitting || submittedRef) return;
    setErrorMsg('');
    if (!receiptDataUrl) {
      setErrorMsg(t.errReceiptRequired);
      triggerHaptic('error');
      return;
    }

    setSubmitting(true);
    try {
      const response = await fetch('/.netlify/functions/order', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          gameId: game.id,
          packId: pack.id,
          price: pack.priceUzs,
          promoCode,
          ...(game.category === 'smm' ? { quantity: pack.amount } : {}),
          ...(nftRent
            ? { collection: nftRent.collection, item: nftRent.item, days: nftRent.days }
            : {}),
          playerID,
          server: serverID,
          region,
          paymentMethod: 'manual',
          photo: receiptDataUrl,
          initData,
        }),
      });

      const data = await response.json().catch(() => null);
      if (!response.ok || !data?.ok) {
        setErrorMsg(data?.error || t.errNetwork);
        triggerHaptic('error');
        return;
      }

      const newOrder: OrderHistoryItem = {
        ref: data.ref,
        orderToken: data.orderToken,
        gameId: game.id,
        gameName: game.name,
        packId: pack.id,
        packLabel: pack.label,
        priceUzs: data.priceUzs ?? pack.priceUzs,
        playerDisplay: nftRent ? pack.label : playerID,
        server: serverID,
        region,
        status: data.status || 'pending',
        createdAt: Date.now(),
      };
      onOrderCreated(newOrder);
      setSubmittedRef(data.ref);
      triggerHaptic('success');
    } catch {
      setErrorMsg(t.errNetwork);
      triggerHaptic('error');
    } finally {
      setSubmitting(false);
    }
  }

  if (submittedRef) {
    return (
      <section className="mx-auto max-w-xl rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-6 text-center shadow-sm sm:p-8" aria-labelledby="receipt-submitted-title">
        <div className="mx-auto flex size-14 items-center justify-center rounded-2xl bg-[var(--accent)]/12 text-[var(--accent)]">
          <CheckCircle2 size={28} aria-hidden="true" />
        </div>
        <h1 id="receipt-submitted-title" className="mt-4 font-display text-2xl font-bold text-[var(--ink)]">{t.orderSuccessTitle}</h1>
        <p className="mt-2 text-sm leading-relaxed text-[var(--ink-muted)]">{t.orderSuccessDesc}</p>
        <div className="mt-5 rounded-xl border border-[var(--line)] bg-[var(--surface-muted)] px-4 py-3 text-left text-sm">
          <div className="flex justify-between gap-4">
            <span className="text-[var(--ink-muted)]">{t.orderNumberLabel}</span>
            <span className="font-mono-num font-semibold text-[var(--ink)]">{submittedRef}</span>
          </div>
          <div className="mt-2 flex justify-between gap-4">
            <span className="text-[var(--ink-muted)]">{game.name}</span>
            <span className="font-medium text-[var(--ink)]">{pack.label}</span>
          </div>
          {game.id === 'nft-rent' ? (
            <>
              {nftRent?.collectionName && (
                <div className="mt-2 flex justify-between gap-4">
                  <span className="text-[var(--ink-muted)]">{t.nftRentCollection}</span>
                  <span className="font-medium text-[var(--ink)]">{nftRent.collectionName}</span>
                </div>
              )}
              <div className="mt-2 flex justify-between gap-4">
                <span className="text-[var(--ink-muted)]">NFT</span>
                <span className="font-medium text-[var(--ink)]">{pack.label}</span>
              </div>
              <div className="mt-2 flex justify-between gap-4">
                <span className="text-[var(--ink-muted)]">{t.nftRentDays}</span>
                <span className="font-mono-num text-[var(--ink)]">{nftRent?.days ?? pack.amount} {t.nftRentDayUnit}</span>
              </div>
            </>
          ) : (
            <div className="mt-2 flex justify-between gap-4">
              <span className="text-[var(--ink-muted)]">ID</span>
              <span className="font-mono-num text-[var(--ink)]">{playerID}{serverID ? ` (${serverID})` : ''}</span>
            </div>
          )}
          {game.id === 'freefire' && (
            <div className="mt-2 flex justify-between gap-4">
              <span className="text-[var(--ink-muted)]">Region</span>
              <span className="font-medium text-[var(--ink)]">{REGION_LABELS[region]}</span>
            </div>
          )}
          <div className="mt-3 border-t border-[var(--line)] pt-3 text-xs text-[var(--ink-muted)]">{t.statusMap.pending}</div>
        </div>
        <button
          type="button"
          onClick={onGoHistory}
          className="mt-6 min-h-12 w-full cursor-pointer rounded-xl bg-[var(--accent)] text-sm font-semibold text-white transition-transform hover:bg-[var(--accent-hover)] active:scale-[0.98] dark:text-[#09090B]"
        >
          {t.goToHistory}
        </button>
      </section>
    );
  }

  return (
    <div className="mx-auto max-w-2xl space-y-5 pb-28 md:pb-8">
      <div className="flex items-center justify-between gap-4 rounded-2xl border border-[var(--line)] bg-[var(--surface)] px-5 py-4">
        <div>
          <p className="text-xs text-[var(--ink-muted)]">{t.timerLabel}</p>
          <h1 className="font-display text-lg font-bold text-[var(--ink)]">{t.checkoutTitle}</h1>
        </div>
        <div className="text-right">
          <span className={`font-mono-num text-xl font-bold ${timerExpired ? 'text-red-500' : secondsLeft < 60 ? 'text-amber-500' : 'text-[var(--gold-2)] dark:text-[var(--accent)]'}`}>
            {formatTimer(secondsLeft)}
          </span>
          {timerExpired && (
            <button
              type="button"
              onClick={() => {
                setSecondsLeft(CHECKOUT_SECONDS);
                setErrorMsg('');
              }}
              className="mt-1 flex cursor-pointer items-center gap-1 text-xs font-medium text-[var(--gold-2)] hover:underline dark:text-[var(--accent)]"
            >
              <RefreshCw size={12} aria-hidden="true" />
              <span>{t.restartTimer}</span>
            </button>
          )}
        </div>
      </div>

      <section className="space-y-3 rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5" aria-label={t.selectedPack}>
        <div className="flex items-center justify-between gap-4 text-sm">
          <span className="text-[var(--ink-muted)]">{t.selectedPack}</span>
          <span className="font-semibold text-[var(--ink)]">{game.name} · {pack.label}</span>
        </div>
        {game.id === 'nft-rent' ? (
          <>
            {nftRent?.collectionName && (
              <div className="flex items-center justify-between gap-4 text-sm">
                <span className="text-[var(--ink-muted)]">{t.nftRentCollection}</span>
                <span className="font-medium text-[var(--ink)]">{nftRent.collectionName}</span>
              </div>
            )}
            <div className="flex items-center justify-between gap-4 text-sm">
              <span className="text-[var(--ink-muted)]">NFT</span>
              <span className="text-right font-medium text-[var(--ink)]">{pack.label}</span>
            </div>
            <div className="flex items-center justify-between gap-4 text-sm">
              <span className="text-[var(--ink-muted)]">{t.nftRentDays}</span>
              <span className="font-mono-num font-medium text-[var(--ink)]">{nftRent?.days ?? pack.amount} {t.nftRentDayUnit}</span>
            </div>
          </>
        ) : (
          <div className="flex items-center justify-between gap-4 text-sm">
            <span className="text-[var(--ink-muted)]">ID</span>
            <span className="font-mono-num font-medium text-[var(--ink)]">{playerID}{serverID ? ` (${serverID})` : ''}</span>
          </div>
        )}
        {game.id === 'freefire' && (
          <div className="flex items-center justify-between gap-4 text-sm">
            <span className="text-[var(--ink-muted)]">Region</span>
            <span className="font-medium text-[var(--ink)]">{REGION_LABELS[region]}</span>
          </div>
        )}
        <div className="flex items-center justify-between gap-4 border-t border-[var(--line)] pt-3">
          <span className="text-sm font-medium text-[var(--ink-muted)]">{t.totalLabel}</span>
          <span className="font-mono-num text-xl font-bold text-[var(--gold-2)] dark:text-[var(--accent)]">{formatUzs(pack.priceUzs, t.uzs)}</span>
        </div>
      </section>

      <section className="space-y-4 rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5 sm:p-6" aria-labelledby="card-payment-title">
        <div className="flex items-start gap-4">
          <div className="flex size-12 shrink-0 items-center justify-center rounded-xl bg-[var(--surface-muted)] text-[var(--accent)]">
            <ShieldCheck size={22} aria-hidden="true" />
          </div>
          <div>
            <h2 id="card-payment-title" className="font-display text-base font-semibold text-[var(--ink)]">{t.cardPayTitle}</h2>
            <p className="mt-1 text-sm leading-relaxed text-[var(--ink-muted)]">{t.cardHint}</p>
          </div>
        </div>
        <div className="rounded-xl border border-[var(--line)] bg-[var(--surface-muted)] p-4">
          <p className="text-xs text-[var(--ink-muted)]">{cardInfo.bank}</p>
          <p className="mt-1 text-sm font-semibold text-[var(--ink)]">{cardInfo.holder}</p>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
            <span className="font-mono-num text-base font-bold tracking-wider text-[var(--ink)] sm:text-lg">{formattedCardNumber}</span>
            <button
              type="button"
              onClick={copyCardNum}
              className="inline-flex min-h-11 shrink-0 cursor-pointer items-center gap-2 rounded-lg border border-[var(--line)] bg-[var(--surface)] px-3 text-xs font-semibold text-[var(--ink)]"
              aria-label={`${copied ? t.cardCopied : t.cardCopy}: ${formattedCardNumber}`}
            >
              {copied ? <Check size={15} aria-hidden="true" /> : <Copy size={15} aria-hidden="true" />}
              <span>{copied ? t.cardCopied : t.cardCopy}</span>
            </button>
          </div>
          <p className="mt-3 border-t border-[var(--line)] pt-3 text-sm font-semibold text-[var(--ink)]">{formatUzs(pack.priceUzs, t.uzs)}</p>
        </div>
      </section>

      <section className="space-y-3 rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5" aria-labelledby="receipt-upload-title">
        <div>
          <h2 id="receipt-upload-title" className="font-display text-base font-semibold text-[var(--ink)]">{t.uploadTitle}</h2>
          <p className="mt-1 text-xs text-[var(--ink-muted)]">{t.uploadHint}</p>
        </div>
        <input
          ref={fileInputRef}
          id="receipt-upload"
          type="file"
          accept="image/jpeg,image/png,image/webp"
          onChange={onFileSelected}
          className="sr-only"
          aria-label={t.uploadTitle}
        />
        {receiptDataUrl ? (
          <div className="space-y-3">
            <div className="overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--surface-muted)]">
              <img src={receiptDataUrl} alt={t.uploadSelected} className="mx-auto max-h-60 w-full object-contain" />
            </div>
            <div className="flex items-center justify-between gap-3 text-xs">
              <span className="truncate font-medium text-[var(--accent)]">{t.uploadSelected}: {fileName}</span>
              <button type="button" onClick={() => fileInputRef.current?.click()} className="min-h-11 shrink-0 cursor-pointer rounded-lg border border-[var(--line)] px-3 font-medium text-[var(--ink)]">
                {t.uploadChange}
              </button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="flex min-h-28 w-full cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-[var(--accent)]/40 bg-[var(--surface-muted)] p-4 text-center transition-colors hover:border-[var(--accent)]"
          >
            <ImagePlus size={24} className="text-[var(--accent)]" aria-hidden="true" />
            <span className="text-sm font-medium text-[var(--ink)]">{t.uploadTitle}</span>
          </button>
        )}
      </section>

      {errorMsg && (
        <div role="alert" className="flex items-start gap-2.5 rounded-xl border border-red-500/35 bg-red-500/10 px-4 py-3 text-sm text-red-700 dark:text-red-300">
          <AlertCircle size={18} className="mt-0.5 shrink-0" aria-hidden="true" />
          <span>{errorMsg}</span>
        </div>
      )}

      <div className="fixed bottom-0 left-0 right-0 z-30 bg-gradient-to-t from-[var(--bg)] via-[var(--bg)] to-transparent p-4 pb-safe md:static md:bg-none md:p-0">
        <button
          type="button"
          disabled={submitting}
          onClick={sendOrder}
          className="flex min-h-12 w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-[var(--accent)] text-sm font-semibold text-white shadow-lg shadow-black/10 transition-transform hover:bg-[var(--accent-hover)] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 dark:text-[#09090B]"
        >
          {submitting && <Loader2 size={18} className="animate-spin" aria-hidden="true" />}
          <span>{submitting ? t.sendingOrderBtn : t.sendOrderBtn}</span>
        </button>
      </div>
    </div>
  );
}
