import { useEffect, useMemo, useState } from 'react';
import useSWR from 'swr';
import { AlertCircle, Check, Gem, Loader2, Minus, Plus, RefreshCw, Search } from 'lucide-react';
import type { I18nDict } from '../data/i18n';
import { markPrice } from '../pricing.js';
import { formatUzs } from '../utils/format';

export interface NftRentSelection {
  collection: string;
  collectionName: string;
  item: string;
  name: string;
  number?: number;
  model: string;
  backdrop: string;
  symbol: string;
  image: string;
  minDays: number;
  maxDays: number;
  yourPricePerDay: number;
}

interface ApiCollection {
  collection: string;
  name: string;
}

interface ApiItem {
  item: string;
  name?: string;
  number?: number;
  model?: string;
  backdrop?: string;
  symbol?: string;
  image?: string;
  min_days?: number;
  max_days?: number;
  price_per_day?: number;
  your_price_per_day?: number;
  available?: boolean;
}

interface CollectionsResponse {
  ok: boolean;
  collections?: ApiCollection[];
  error?: unknown;
}

interface ItemsResponse {
  ok: boolean;
  items?: ApiItem[];
  error?: unknown;
}

const CATALOG_ENDPOINT = '/.netlify/functions/sora?path=catalog&service=gmwtikchw';

async function fetchCatalog<T>(url: string): Promise<T> {
  const res = await fetch(url);
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.ok) {
    const err = data?.error;
    const message = typeof err === 'string' ? err : err?.message;
    throw new Error(message || 'catalog_error');
  }
  return data as T;
}

function ItemThumb({ src, alt, size = 'md' }: { src?: string; alt: string; size?: 'md' | 'lg' }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setFailed(false);
  }, [src]);

  const boxClass = size === 'lg' ? 'h-14 w-14' : 'h-12 w-12';
  if (!src || failed) {
    return (
      <span
        className={`${boxClass} clay-icon-soft flex shrink-0 items-center justify-center rounded-[15px]`}
        aria-hidden="true"
      >
        <Gem size={size === 'lg' ? 22 : 18} />
      </span>
    );
  }
  return (
    <img
      src={src}
      alt={alt}
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`${boxClass} clay-icon shrink-0 rounded-[15px] object-cover`}
    />
  );
}

interface NftRentSectionProps {
  t: I18nDict;
  selectedItem: NftRentSelection | null;
  days: string;
  onSelectItem: (item: NftRentSelection | null) => void;
  onDaysChange: (value: string) => void;
}

export function NftRentSection({ t, selectedItem, days, onSelectItem, onDaysChange }: NftRentSectionProps) {
  const [collectionAddress, setCollectionAddress] = useState('');
  const [collectionQuery, setCollectionQuery] = useState('');

  const {
    data: collectionsData,
    error: collectionsError,
    isLoading: collectionsLoading,
    mutate: reloadCollections,
  } = useSWR<CollectionsResponse>(CATALOG_ENDPOINT, fetchCatalog, { revalidateOnFocus: false });
  const collections = useMemo(() => collectionsData?.collections || [], [collectionsData]);

  useEffect(() => {
    if (!collections.length) return;
    if (!collectionAddress || !collections.some((entry) => entry.collection === collectionAddress)) {
      setCollectionAddress(collections[0].collection);
    }
  }, [collections, collectionAddress]);

  const itemsUrl = collectionAddress
    ? `${CATALOG_ENDPOINT}&collection=${encodeURIComponent(collectionAddress)}`
    : null;
  const {
    data: itemsData,
    error: itemsError,
    isLoading: itemsLoading,
    mutate: reloadItems,
  } = useSWR<ItemsResponse>(itemsUrl, fetchCatalog, { revalidateOnFocus: false });
  const items = useMemo(
    () => (itemsData?.items || []).filter((entry) => entry.available !== false),
    [itemsData]
  );
  const activeCollection = collections.find((entry) => entry.collection === collectionAddress) || null;

  const filteredCollections = useMemo(() => {
    const query = collectionQuery.trim().toLocaleLowerCase('uz');
    if (!query) return collections;
    return collections.filter((entry) => entry.name.toLocaleLowerCase('uz').includes(query));
  }, [collectionQuery, collections]);

  function selectCollection(address: string) {
    if (address === collectionAddress) return;
    setCollectionAddress(address);
    if (selectedItem) onSelectItem(null);
  }

  function selectItem(entry: ApiItem) {
    if (!activeCollection) return;
    if (selectedItem?.item === String(entry.item)) {
      onSelectItem(null);
      return;
    }
    const minDays = Math.max(1, Math.round(Number(entry.min_days) || 1));
    const maxDays = Math.max(minDays, Math.round(Number(entry.max_days) || minDays));
    onSelectItem({
      collection: activeCollection.collection,
      collectionName: activeCollection.name,
      item: String(entry.item),
      name: String(entry.name || 'NFT'),
      number: entry.number,
      model: entry.model || '',
      backdrop: entry.backdrop || '',
      symbol: entry.symbol || '',
      image: entry.image || '',
      minDays,
      maxDays,
      yourPricePerDay: Number(entry.your_price_per_day) || 0,
    });
  }

  const daysNumber = Number(days);
  const daysValid = Boolean(selectedItem)
    && Number.isInteger(daysNumber)
    && daysNumber >= (selectedItem?.minDays || 1)
    && daysNumber <= (selectedItem?.maxDays || 1);
  const dailyPrice = selectedItem ? markPrice(selectedItem.yourPricePerDay) : 0;
  const totalPrice = selectedItem && daysValid ? markPrice(selectedItem.yourPricePerDay * daysNumber) : 0;
  const presets = selectedItem
    ? [1, 7, 14, 30].filter((value) => value >= selectedItem.minDays && value <= selectedItem.maxDays)
    : [];

  function stepDays(delta: number) {
    if (!selectedItem) return;
    const base = Number.isInteger(daysNumber) ? daysNumber : selectedItem.minDays;
    const next = Math.min(selectedItem.maxDays, Math.max(selectedItem.minDays, base + delta));
    onDaysChange(String(next));
  }

  return (
    <div className="space-y-4">
      <section
        aria-labelledby="nft-rent-collections-title"
        className="clay-card rounded-[26px] p-5 space-y-3"
      >
        <div className="flex items-center justify-between gap-3">
          <h2 id="nft-rent-collections-title" className="font-display text-base font-extrabold text-[var(--ink)]">
            {t.nftRentCollectionsTitle}
          </h2>
          {activeCollection && (
            <span className="clay-chip rounded-full px-3 py-1 text-[11px] font-bold text-[var(--accent)]">
              {activeCollection.name}
            </span>
          )}
        </div>

        {collectionsLoading ? (
          <div className="clay-inset flex items-center gap-2 rounded-[16px] px-4 py-3 text-sm text-[var(--ink-muted)]" role="status">
            <Loader2 size={16} className="animate-spin" aria-hidden="true" />
            <span>{t.nftRentLoading}</span>
          </div>
        ) : collectionsError ? (
          <div role="alert" className="clay-alert-danger flex items-start justify-between gap-3 rounded-2xl px-4 py-3 text-sm font-medium">
            <span className="flex items-start gap-2">
              <AlertCircle size={18} className="mt-0.5 shrink-0" aria-hidden="true" />
              <span>{t.nftRentLoadError}</span>
            </span>
            <button
              type="button"
              onClick={() => reloadCollections()}
              className="clay-btn inline-flex min-h-[36px] shrink-0 cursor-pointer items-center gap-1.5 rounded-full px-3 text-xs font-bold"
            >
              <RefreshCw size={13} aria-hidden="true" />
              <span>{t.nftRentRetry}</span>
            </button>
          </div>
        ) : (
          <>
            <label className="clay-input flex min-h-[46px] items-center gap-2.5 rounded-full px-3.5 text-[var(--ink-muted)]">
              <Search size={16} aria-hidden="true" />
              <input
                type="search"
                value={collectionQuery}
                onChange={(event) => setCollectionQuery(event.target.value)}
                placeholder={t.nftRentSearch}
                aria-label={t.nftRentSearch}
                className="min-w-0 flex-1 bg-transparent text-sm font-medium text-[var(--ink)] outline-none placeholder:text-[var(--ink-muted)]"
              />
            </label>
            <div className="grid max-h-44 grid-cols-2 gap-2 overflow-y-auto pr-1 sm:grid-cols-3">
              {filteredCollections.map((entry) => {
                const active = entry.collection === collectionAddress;
                return (
                  <button
                    key={entry.collection}
                    type="button"
                    aria-pressed={active}
                    onClick={() => selectCollection(entry.collection)}
                    className={`clay-chip min-h-[42px] cursor-pointer rounded-[16px] px-3 py-2 text-left text-xs font-bold ${
                      active ? 'is-active' : ''
                    }`}
                  >
                    <span className="line-clamp-1">{entry.name}</span>
                  </button>
                );
              })}
            </div>
          </>
        )}
      </section>

      <section
        aria-labelledby="nft-rent-items-title"
        className="clay-card rounded-[26px] p-5 space-y-3"
      >
        <h2 id="nft-rent-items-title" className="font-display text-base font-extrabold text-[var(--ink)]">
          {t.nftRentItemsTitle}
        </h2>

        {itemsLoading ? (
          <div className="grid grid-cols-2 gap-2.5" role="status" aria-label={t.nftRentLoading}>
            {[0, 1, 2, 3].map((key) => (
              <div key={key} className="clay-inset h-[126px] animate-pulse rounded-[22px]" />
            ))}
          </div>
        ) : itemsError ? (
          <div role="alert" className="clay-alert-danger flex items-start justify-between gap-3 rounded-2xl px-4 py-3 text-sm font-medium">
            <span className="flex items-start gap-2">
              <AlertCircle size={18} className="mt-0.5 shrink-0" aria-hidden="true" />
              <span>{t.nftRentLoadError}</span>
            </span>
            <button
              type="button"
              onClick={() => reloadItems()}
              className="clay-btn inline-flex min-h-[36px] shrink-0 cursor-pointer items-center gap-1.5 rounded-full px-3 text-xs font-bold"
            >
              <RefreshCw size={13} aria-hidden="true" />
              <span>{t.nftRentRetry}</span>
            </button>
          </div>
        ) : items.length === 0 ? (
          <p className="clay-inset rounded-[16px] px-4 py-3 text-sm text-[var(--ink-muted)]">
            {t.nftRentEmpty}
          </p>
        ) : (
          <div className="grid grid-cols-2 gap-2.5">
            {items.map((entry) => {
              const selected = selectedItem?.item === String(entry.item);
              const perDay = markPrice(Number(entry.your_price_per_day) || 0);
              const meta = [entry.model, entry.backdrop].filter(Boolean).join(' · ');
              return (
                <button
                  key={String(entry.item)}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => selectItem(entry)}
                  className={`clay-tile relative flex min-h-[126px] cursor-pointer flex-col justify-between gap-2 rounded-[22px] p-3 text-left ${
                    selected ? 'is-selected' : ''
                  }`}
                >
                  <div className="flex items-start gap-2.5">
                    <ItemThumb src={entry.image} alt={String(entry.name || 'NFT')} />
                    <div className="min-w-0 flex-1">
                      <span className={`line-clamp-2 block font-display text-[13px] font-bold leading-snug ${selected ? 'text-white' : 'text-[var(--ink)]'}`}>
                        {entry.name || 'NFT'}
                      </span>
                      {meta && (
                        <span className={`mt-0.5 block truncate text-[11px] ${selected ? 'text-white/80' : 'text-[var(--ink-muted)]'}`}>{meta}</span>
                      )}
                    </div>
                  </div>
                  <div>
                    <div className="flex flex-wrap items-baseline gap-x-1.5">
                      <span className={`whitespace-nowrap font-mono-num text-[13px] font-bold ${selected ? 'text-white' : 'text-[var(--gold-2)]'}`}>
                        {formatUzs(perDay, t.uzs)}
                      </span>
                      <span className={`whitespace-nowrap text-[11px] ${selected ? 'text-white/80' : 'text-[var(--ink-muted)]'}`}>/ {t.nftRentPerDay}</span>
                    </div>
                    <span className={`mt-0.5 block text-[11px] ${selected ? 'text-white/80' : 'text-[var(--ink-muted)]'}`}>
                      {Math.round(Number(entry.min_days) || 1)}–{Math.round(Number(entry.max_days) || 1)} {t.nftRentDayUnit}
                    </span>
                  </div>
                  {selected && (
                    <span className="clay-icon absolute right-2 top-2 flex size-6 items-center justify-center rounded-full text-[var(--accent)]" aria-hidden="true">
                      <Check size={13} />
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        )}
      </section>

      <section
        aria-labelledby="nft-rent-days-title"
        className="clay-card rounded-[26px] p-5 space-y-3"
      >
        <h2 id="nft-rent-days-title" className="font-display text-base font-extrabold text-[var(--ink)]">
          {t.nftRentDays}
        </h2>

        {!selectedItem ? (
          <p className="text-xs leading-relaxed text-[var(--ink-muted)]">{t.nftRentSelectHint}</p>
        ) : (
          <>
            <div className="clay-inset flex items-center gap-3 rounded-[18px] p-3">
              <ItemThumb src={selectedItem.image} alt={selectedItem.name} size="lg" />
              <div className="min-w-0">
                <p className="truncate font-display text-sm font-extrabold text-[var(--ink)]">{selectedItem.name}</p>
                <p className="text-xs text-[var(--ink-muted)]">{selectedItem.collectionName}</p>
                <p className="mt-0.5 font-mono-num text-xs font-bold text-[var(--gold-2)]">
                  {formatUzs(dailyPrice, t.uzs)} / {t.nftRentPerDay}
                </p>
              </div>
            </div>

            <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => stepDays(-1)}
                  aria-label={`-1 ${t.nftRentDayUnit}`}
                  className="clay-btn flex size-11 cursor-pointer items-center justify-center rounded-[15px]"
                >
                  <Minus size={16} aria-hidden="true" />
                </button>
                <label htmlFor="nft-rent-days" className="sr-only">
                  {t.nftRentDays}
                </label>
                <input
                  id="nft-rent-days"
                  type="number"
                  inputMode="numeric"
                  min={selectedItem.minDays}
                  max={selectedItem.maxDays}
                  step={1}
                  value={days}
                  aria-invalid={Boolean(days) && !daysValid}
                  onChange={(event) => onDaysChange(event.target.value.replace(/[^\d]/g, ''))}
                  className="clay-input min-h-[44px] w-20 rounded-[15px] px-3 text-center text-lg font-mono-num font-semibold text-[var(--ink)]"
                />
                <button
                  type="button"
                  onClick={() => stepDays(1)}
                  aria-label={`+1 ${t.nftRentDayUnit}`}
                  className="clay-btn flex size-11 cursor-pointer items-center justify-center rounded-[15px]"
                >
                  <Plus size={16} aria-hidden="true" />
                </button>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {presets.map((preset) => {
                  const active = daysNumber === preset;
                  return (
                    <button
                      key={preset}
                      type="button"
                      aria-pressed={active}
                      onClick={() => onDaysChange(String(preset))}
                      className={`clay-chip min-h-[38px] cursor-pointer rounded-full px-3.5 text-xs font-bold ${
                        active ? 'is-active' : ''
                      }`}
                    >
                      {preset} {t.nftRentDayUnit}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="clay-divider" />

            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs text-[var(--ink-muted)]">
                {t.nftRentRangeLabel}: {selectedItem.minDays}–{selectedItem.maxDays} {t.nftRentDayUnit}
              </span>
              <span aria-live="polite" className="font-mono-num text-base font-bold text-[var(--gold-2)]">
                {daysValid ? formatUzs(totalPrice, t.uzs) : '—'}
              </span>
            </div>
          </>
        )}
      </section>
    </div>
  );
}
