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
  const [preparing, setPreparing] = useState(false);
  const [submittedRef, setSubmittedRef] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const sendingRef = useRef(false);
  const formattedCardNumber = cardInfo.number.replace(/\s+/g, '').replace(/(\d{4})(?=\d)/g, '$1 ');

  useEffect(() => {
    setSecondsLeft(CHECKOUT_SECONDS);
    setReceiptDataUrl('');
    setFileName('');
    setSubmittedRef('');
    setPreparing(false);
  }, [game.id, pack.id]);

  useEffect(() => {
    if (submittedRef) return;
    const id = window.setInterval(() => {
      setSecondsLeft((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(id);
  }, [submittedRef]);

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
    const input = event.currentTarget;
    const file = input.files?.[0];
    if (!file) return;
    // Allow choosing the same file again after a failed attempt.
    input.value = '';
    setPreparing(true);
    let compressed = '';
    try {
      compressed = await compressReceiptImage(file);
      setReceiptDataUrl(compressed);
      setFileName(file.name);
      triggerHaptic('light');
    } catch (error) {
      const code = error instanceof Error ? error.message : '';
      setErrorMsg(code === 'FILE_TOO_LARGE' ? t.errFileTooLarge : t.errFileType);
      setReceiptDataUrl('');
      setFileName('');
      setPreparing(false);
      triggerHaptic('error');
      return;
    }
    setPreparing(false);
    // Picking the receipt sends it straight to the admin's Telegram chat.
    await sendOrder(compressed);
  }

  async function sendOrder(photoDataUrl: string) {
    if (sendingRef.current || submittedRef) return;
    if (!photoDataUrl) {
      setErrorMsg(t.errReceiptRequired);
      triggerHaptic('error');
      return;
    }

    sendingRef.current = true;
    setErrorMsg('');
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
          photo: photoDataUrl,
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
      sendingRef.current = false;
      setSubmitting(false);
    }
  }

  if (submittedRef) {
    return (
      <section className="clay-card mx-auto max-w-xl rounded-[30px] p-6 text-center sm:p-8" aria-labelledby="receipt-submitted-title">
        <div className="clay-icon-accent mx-auto flex size-16 items-center justify-center rounded-[22px]">
          <CheckCircle2 size={30} aria-hidden="true" />
        </div>
        <h1 id="receipt-submitted-title" className="mt-4 font-display text-2xl font-extrabold text-[var(--ink)]">{t.orderSuccessTitle}</h1>
        <p className="mt-2 text-sm leading-relaxed text-[var(--ink-muted)]">{t.orderSuccessDesc}</p>
        <div className="clay-inset mt-5 rounded-[20px] px-4 py-3 text-left text-sm">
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
          className="clay-btn-primary mt-6 min-h-12 w-full cursor-pointer rounded-[18px] text-sm font-bold"
        >
          {t.goToHistory}
        </button>
      </section>
    );
  }

  return (
    <div className="mx-auto max-w-2xl space-y-5 pb-32 md:pb-8">
      <div className="clay-card flex items-center justify-between gap-4 rounded-[26px] px-5 py-4">
        <div>
          <p className="text-xs font-semibold text-[var(--ink-muted)]">{t.timerLabel}</p>
          <h1 className="font-display text-lg font-extrabold text-[var(--ink)]">{t.checkoutTitle}</h1>
        </div>
        <div className="clay-inset rounded-[18px] px-4 py-2 text-right">
          <span className={`font-mono-num text-xl font-bold ${timerExpired ? 'text-[var(--danger)]' : secondsLeft < 60 ? 'text-[var(--gold-2)]' : 'text-[var(--accent)]'}`}>
            {formatTimer(secondsLeft)}
          </span>
          {timerExpired && (
            <button
              type="button"
              onClick={() => {
                setSecondsLeft(CHECKOUT_SECONDS);
                setErrorMsg('');
              }}
              className="mt-1 flex cursor-pointer items-center gap-1 text-xs font-bold text-[var(--accent)] hover:underline"
            >
              <RefreshCw size={12} aria-hidden="true" />
              <span>{t.restartTimer}</span>
            </button>
          )}
        </div>
      </div>

      <section className="clay-card space-y-3 rounded-[26px] p-5" aria-label={t.selectedPack}>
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
        <div className="clay-divider" />
        <div className="flex items-center justify-between gap-4">
          <span className="text-sm font-semibold text-[var(--ink-muted)]">{t.totalLabel}</span>
          <span className="font-mono-num text-xl font-bold text-[var(--gold-2)]">{formatUzs(pack.priceUzs, t.uzs)}</span>
        </div>
      </section>

      <section className="clay-card space-y-4 rounded-[26px] p-5 sm:p-6" aria-labelledby="card-payment-title">
        <div className="flex items-start gap-4">
          <span className="clay-icon-soft flex size-12 shrink-0 items-center justify-center rounded-[16px]">
            <ShieldCheck size={22} aria-hidden="true" />
          </span>
          <div>
            <h2 id="card-payment-title" className="font-display text-base font-extrabold text-[var(--ink)]">{t.cardPayTitle}</h2>
            <p className="mt-1 text-sm leading-relaxed text-[var(--ink-muted)]">{t.cardHint}</p>
          </div>
        </div>
        <div className="clay-payment-card p-4">
          <div className="relative z-10">
            <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-white/75">{cardInfo.bank}</p>
            <p className="mt-0.5 text-sm font-bold text-white">{cardInfo.holder}</p>
            <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
              <span className="font-mono-num text-base font-bold tracking-wider text-white sm:text-lg">{formattedCardNumber}</span>
              <button
                type="button"
                onClick={copyCardNum}
                className="inline-flex min-h-11 shrink-0 cursor-pointer items-center gap-2 rounded-[14px] bg-white/20 px-3.5 text-xs font-bold text-white shadow-[inset_0_2px_3px_rgba(255,255,255,0.4),inset_0_-2px_4px_rgba(10,36,100,0.35)] transition-transform active:scale-95"
                aria-label={`${copied ? t.cardCopied : t.cardCopy}: ${formattedCardNumber}`}
              >
                {copied ? <Check size={15} aria-hidden="true" /> : <Copy size={15} aria-hidden="true" />}
                <span>{copied ? t.cardCopied : t.cardCopy}</span>
              </button>
            </div>
            <p className="mt-3 border-t border-white/20 pt-3 font-mono-num text-base font-bold text-white">{formatUzs(pack.priceUzs, t.uzs)}</p>
          </div>
        </div>
      </section>

      <section className="clay-card space-y-3 rounded-[26px] p-5" aria-labelledby="receipt-upload-title">
        <div>
          <h2 id="receipt-upload-title" className="font-display text-base font-extrabold text-[var(--ink)]">{t.uploadTitle}</h2>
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
        {preparing ? (
          <div className="clay-inset flex min-h-28 w-full flex-col items-center justify-center gap-2 rounded-[22px] p-4 text-center">
            <Loader2 size={22} className="animate-spin text-[var(--accent)]" aria-hidden="true" />
            <span className="text-sm font-bold text-[var(--ink)]">{t.sendingOrderBtn}</span>
          </div>
        ) : receiptDataUrl ? (
          <div className="space-y-3">
            <div className="clay-inset overflow-hidden rounded-[20px] p-1.5">
              <img src={receiptDataUrl} alt={t.uploadSelected} className="mx-auto max-h-60 w-full rounded-[16px] object-contain" />
            </div>
            <div className="flex items-center justify-between gap-3 text-xs">
              <span className="truncate font-semibold text-[var(--accent)]">{t.uploadSelected}: {fileName}</span>
              <button type="button" onClick={() => fileInputRef.current?.click()} disabled={submitting} className="clay-btn min-h-11 shrink-0 cursor-pointer rounded-[14px] px-3.5 text-xs font-bold disabled:opacity-50">
                {t.uploadChange}
              </button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="clay-inset flex min-h-28 w-full cursor-pointer flex-col items-center justify-center gap-2 rounded-[22px] p-4 text-center transition-transform active:scale-[0.99]"
          >
            <span className="clay-icon-soft flex h-11 w-11 items-center justify-center rounded-[15px]">
              <ImagePlus size={21} aria-hidden="true" />
            </span>
            <span className="text-sm font-bold text-[var(--ink)]">{t.uploadTitle}</span>
          </button>
        )}
      </section>

      {errorMsg && (
        <div role="alert" className="clay-alert-danger flex items-start gap-2.5 rounded-2xl px-4 py-3 text-sm font-medium">
          <AlertCircle size={18} className="mt-0.5 shrink-0" aria-hidden="true" />
          <span>{errorMsg}</span>
        </div>
      )}

      <div className="fixed bottom-0 left-1/2 z-30 w-full max-w-[480px] -translate-x-1/2 px-4 pb-safe md:static md:left-auto md:max-w-none md:translate-x-0 md:px-0 md:pb-0">
        <div className="clay-dock rounded-[28px] p-3">
          <button
            type="button"
            disabled={submitting || preparing}
            onClick={() => {
              if (receiptDataUrl) void sendOrder(receiptDataUrl);
              else fileInputRef.current?.click();
            }}
            className="clay-btn-primary flex min-h-[50px] w-full cursor-pointer items-center justify-center gap-2 rounded-[20px] text-sm font-bold disabled:cursor-not-allowed disabled:opacity-50"
          >
            {(submitting || preparing) && <Loader2 size={18} className="animate-spin" aria-hidden="true" />}
            <span>{submitting || preparing ? t.sendingOrderBtn : t.sendOrderBtn}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
