import { Suspense, lazy, memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  ShieldCheck,
  User,
  Zap,
  Headphones,
  AlertCircle,
  Clapperboard,
  ArrowUpRight,
  Search,
  Gem,
  ChevronRight,
} from 'lucide-react';
import { AppLoader } from './components/AppLoader';
import { BannerCarousel } from './components/BannerCarousel';
import { BottomNav } from './components/BottomNav';
import { CheckoutPage } from './components/CheckoutPage';
import { GameEmblem } from './components/GameEmblem';
import type { NftRentSelection } from './components/NftRentSection';
import { CARD_INFO, DEFAULT_GAMES } from './data/catalog';
import { markPrice } from './pricing.js';
import { I18N } from './data/i18n';
import type {
  CardInfo,
  GameCategory,
  GameItem,
  Lang,
  OrderHistoryItem,
  PackItem,
  GameRegion,
  PageId,
  ThemeMode,
  TgUser,
} from './types';
import { formatUzs, validatePlayerInput } from './utils/format';
import { calculateSmmPrice } from './smm-pricing.js';
import { getTg, initTelegramApp, readyTelegramApp, triggerHaptic } from './utils/telegram';

const AdminPanelPage = lazy(() =>
  import('./components/AdminPanelPage').then((m) => ({ default: m.AdminPanelPage }))
);
const DeveloperSupport = lazy(() =>
  import('./components/DeveloperSupport').then((m) => ({ default: m.DeveloperSupport }))
);
const HistoryPage = lazy(() =>
  import('./components/HistoryPage').then((m) => ({ default: m.HistoryPage }))
);
const NewYearCountdown = lazy(() =>
  import('./components/NewYearCountdown').then((m) => ({ default: m.NewYearCountdown }))
);
const NftRentSection = lazy(() =>
  import('./components/NftRentSection').then((m) => ({ default: m.NftRentSection }))
);

const ADMIN_TOKEN_STORAGE = 'gamepin_admin_token_v1';
const HISTORY_STORAGE_KEY = 'gamepin_orders_v2';
const LANG_STORAGE_KEY = 'gamepin_lang_v2';
const THEME_STORAGE_KEY = 'olmospay_theme_v3';
const CATALOG_CACHE_KEY = 'olmospay_catalog_cache_v1';
const MEDIA_CACHE_KEY = 'olmospay_media_cache_v1';
const CARD_CACHE_KEY = 'olmospay_card_cache_v1';

function getPackGroup(gameId: string, pack: PackItem): string {
  if (gameId === 'pubg') {
    if (pack.id === 'pubg_elite') return 'elite';
    if (pack.id.startsWith('pubg_prime')) return 'prime';
    if (pack.id.startsWith('pubg_') && pack.id !== 'pubg_60' && pack.id !== 'pubg_325' && pack.id !== 'pubg_660' && pack.id !== 'pubg_1800' && pack.id !== 'pubg_2460') return 'bundles';
    return 'uc';
  }
  if (gameId === 'freefire') return pack.unit.toLowerCase() === 'pass' ? 'pass' : 'diamonds';
  if (gameId === 'mlbb') return pack.unit.toLowerCase() === 'pass' ? 'pass' : 'diamonds';
  if (gameId.startsWith('smm-')) {
    if (pack.id.includes('view') || pack.id.includes('reels')) return 'views';
    if (pack.id.includes('like')) return 'likes';
    if (pack.id.includes('react')) return 'reactions';
    if (pack.id.includes('comment')) return 'comments';
    if (pack.id.includes('share')) return 'shares';
    if (pack.id.includes('sub') || pack.id.includes('follow')) return 'followers';
    if (pack.id.includes('boost')) return 'boost';
    if (pack.id.includes('history') || pack.id.includes('story')) return 'stories';
    if (pack.id.includes('voice')) return 'voices';
    if (pack.id.includes('start')) return 'starts';
    if (pack.id.includes('auto')) return 'auto';
    return 'other';
  }
  const unitGroups: Record<string, string> = {
    gem: 'gems',
    pass: 'pass',
    hero: 'heroes',
    skin: 'skins',
    pack: 'bundles',
    robux: 'robux',
    coins: 'coins',
    prime: 'prime',
    g: 'gold',
  };
  return unitGroups[pack.unit.toLowerCase()] || 'all';
}

const PACKAGE_GROUP_LABELS: Record<string, string> = {
  all: 'Barchasi',
  uc: 'UC',
  elite: 'Elite Pass',
  bundles: 'Paketlar',
  prime: 'Prime',
  diamonds: 'Olmoslar',
  pass: 'Pass',
  views: 'Ko‘rishlar',
  likes: 'Layklar',
  reactions: 'Reaksiyalar',
  comments: 'Izohlar',
  shares: 'Ulashishlar',
  followers: 'Obunachilar',
  boost: 'Boost',
  stories: 'Istoriya',
  voices: 'Ovozlar',
  starts: 'Bot start',
  auto: 'Avto',
  other: 'Boshqa',
  gems: 'Gemlar',
  heroes: 'Qahramonlar',
  skins: 'Bezalar',
  robux: 'Robux',
  coins: 'WOW Coins',
  gold: 'Gold',
};

interface PackTileProps {
  gameId: string;
  pack: PackItem;
  packCoverUrl?: string;
  gameCoverUrl?: string;
  selected: boolean;
  automaticForRegion: boolean;
  autoLabel: string;
  manualLabel: string;
  uzs: string;
  onSelect: (pack: PackItem) => void;
}

// Memoized so typing an ID or quantity in the form does not re-render every pack tile
// (games such as Clash of Clans have close to 100 packs).
const PackTile = memo(function PackTile({
  gameId,
  pack,
  packCoverUrl,
  gameCoverUrl,
  selected,
  automaticForRegion,
  autoLabel,
  manualLabel,
  uzs,
  onSelect,
}: PackTileProps) {
  return (
    <button
      type="button"
      onClick={() => onSelect(pack)}
      aria-pressed={selected}
      className={`clay-tile min-h-[92px] text-left rounded-[22px] p-3 cursor-pointer flex flex-col justify-between gap-2 ${
        selected ? 'is-selected' : ''
      }`}
    >
      <div className="flex items-start gap-2">
        {packCoverUrl ? (
          <img
            src={packCoverUrl}
            alt={pack.label}
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
            className="h-9 w-9 rounded-[12px] object-cover shrink-0"
          />
        ) : (
          <GameEmblem
            gameId={gameId}
            name={pack.label}
            coverUrl={gameCoverUrl}
            size="sm"
          />
        )}
        <span className={`font-display text-[13px] sm:text-sm font-bold leading-snug ${selected ? 'text-white' : 'text-[var(--ink)]'}`}>
          {pack.label}
        </span>
      </div>
      <div className="space-y-0.5">
        <span className={`block font-mono-num text-[13px] sm:text-sm font-bold ${selected ? 'text-white' : 'text-[var(--gold-2)]'}`}>
          {formatUzs(pack.priceUzs, uzs)}
        </span>
        <span className={`block text-[11px] font-medium ${selected ? 'text-white/85' : 'text-[var(--ink-muted)]'}`}>
          {automaticForRegion ? autoLabel : manualLabel}
        </span>
      </div>
    </button>
  );
});

function readCacheJson<T>(key: string, fallback: T): T {
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return parsed ?? fallback;
  } catch {
    return fallback;
  }
}

function writeCacheJson(key: string, value: unknown) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota errors
  }
}

function detectPanelRoute(): boolean {
  if (typeof window === 'undefined') return false;
  const cleanPath = window.location.pathname.replace(/\/+$/, '');
  return cleanPath === '/panel' || window.location.hash === '#/panel';
}

function consumeAdminTokenFromUrl(): string {
  if (typeof window === 'undefined') return '';
  try {
    const url = new URL(window.location.href);
    const token = url.searchParams.get('admin_token') || '';
    if (token) {
      window.sessionStorage.setItem(ADMIN_TOKEN_STORAGE, token);
      url.searchParams.delete('admin_token');
      window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
      return token;
    }
    return window.sessionStorage.getItem(ADMIN_TOKEN_STORAGE) || '';
  } catch {
    return '';
  }
}

export default function App() {
  const [isPanelRoute, setIsPanelRoute] = useState<boolean>(() => detectPanelRoute());
  const [isBootReady, setIsBootReady] = useState(false);
  const telegramReadyRef = useRef(false);
  const [urlAdminToken] = useState<string>(() => consumeAdminTokenFromUrl());
  const [pageStack, setPageStack] = useState<PageId[]>(['p-home']);
  const activePage = pageStack[pageStack.length - 1];

  const [lang, setLang] = useState<Lang>(() => {
    const saved = typeof window !== 'undefined' ? window.localStorage.getItem(LANG_STORAGE_KEY) : null;
    return saved === 'ru' || saved === 'en' ? saved : 'uz';
  });

  const [theme, setThemeState] = useState<ThemeMode>('light');

  const [games, setGames] = useState<GameItem[]>(() => {
    const cached = readCacheJson<GameItem[]>(CATALOG_CACHE_KEY, DEFAULT_GAMES);
    return Array.isArray(cached) && cached.length > 0 ? cached : DEFAULT_GAMES;
  });
  const [customMedia, setCustomMedia] = useState<Record<string, string>>(() =>
    readCacheJson<Record<string, string>>(MEDIA_CACHE_KEY, {})
  );
  const [cardInfo, setCardInfo] = useState<CardInfo>(() =>
    readCacheJson<CardInfo>(CARD_CACHE_KEY, CARD_INFO)
  );
  const [adminContactLink, setAdminContactLink] = useState('');
  const updateCardInfo = useCallback((nextCard: CardInfo) => {
    setCardInfo(nextCard);
    writeCacheJson(CARD_CACHE_KEY, nextCard);
  }, []);
  const [category, setCategory] = useState<GameCategory>('all');
  const [catalogQuery, setCatalogQuery] = useState('');
  const [selectedGameId, setSelectedGameId] = useState<string>('pubg');
  const [selectedPackId, setSelectedPackId] = useState<string>('');
  const [packageGroup, setPackageGroup] = useState<string>('all');
  const [selectedRegion, setSelectedRegion] = useState<GameRegion>('global');
  const [playerID, setPlayerID] = useState<string>('');
  const [serverID, setServerID] = useState<string>('');
  const [smmQuantity, setSmmQuantity] = useState('1000');
  const [nftRentItem, setNftRentItem] = useState<NftRentSelection | null>(null);
  const [nftRentDays, setNftRentDays] = useState('');
  const [gameFormError, setGameFormError] = useState<string>('');
  const [promoInput, setPromoInput] = useState('');
  const [appliedPromo, setAppliedPromo] = useState<{ code: string; discountPercent: number } | null>(null);
  const [promoNotice, setPromoNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [applyingPromo, setApplyingPromo] = useState(false);
  const [subscriptionPrompt, setSubscriptionPrompt] = useState<{ channelLink: string; needsTelegram?: boolean; error?: string } | null>(null);
  const [checkingSubscription, setCheckingSubscription] = useState(false);

  const [checkoutData, setCheckoutData] = useState<{
    game: GameItem;
    pack: PackItem;
    playerID: string;
    serverID: string;
    region: GameRegion;
    promoCode: string;
    nftRent?: {
      collection: string;
      collectionName: string;
      item: string;
      days: number;
    } | null;
  } | null>(null);

  const [tgUser, setTgUser] = useState<TgUser | null>(null);
  const [initData, setInitData] = useState<string>('');
  const [sessionHistory, setSessionHistory] = useState<OrderHistoryItem[]>(() => {
    try {
      const raw = window.localStorage.getItem(HISTORY_STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });
  const [refreshingHistory, setRefreshingHistory] = useState(false);

  const t = I18N[lang];
  const applyTheme = useCallback((_nextTheme: ThemeMode) => {
    setThemeState('light');
    window.localStorage.setItem(THEME_STORAGE_KEY, 'light');
    document.documentElement.classList.remove('dark');
    document.body.classList.remove('theme-dark');
  }, []);

  const applyLanguage = useCallback((nextLang: Lang) => {
    setLang(nextLang);
    window.localStorage.setItem(LANG_STORAGE_KEY, nextLang);
    document.documentElement.lang = nextLang;
  }, []);

  useEffect(() => {
    const { user, initData: rawInit } = initTelegramApp();
    if (user) setTgUser(user);
    if (rawInit) setInitData(rawInit);
  }, []);

  useEffect(() => {
    if (isPanelRoute) {
      setIsBootReady(true);
      return;
    }
    if (isBootReady) return;

    let active = true;
    let revealTimer = 0;
    const finish = () => {
      if (!active) return;
      setIsBootReady(true);
      if (!telegramReadyRef.current) {
        readyTelegramApp();
        telegramReadyRef.current = true;
      }
    };
    // Reveal the first screen on the next frame instead of waiting for every
    // image: covers below the fold keep loading lazily while the user scrolls.
    const frame = window.requestAnimationFrame(() => {
      revealTimer = window.setTimeout(finish, 80);
    });
    const fallback = window.setTimeout(finish, 350);

    return () => {
      active = false;
      window.cancelAnimationFrame(frame);
      window.clearTimeout(revealTimer);
      window.clearTimeout(fallback);
    };
  }, [isBootReady, isPanelRoute]);

  useEffect(() => {
    applyTheme(theme);
  }, [applyTheme, theme]);

  useEffect(() => {
    applyLanguage(lang);
  }, [applyLanguage, lang]);

  useEffect(() => {
    const syncRoute = () => setIsPanelRoute(detectPanelRoute());
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName || '';
      const isEditable = tag === 'INPUT' || tag === 'TEXTAREA' || target?.isContentEditable;
      const hasSelection = Boolean(window.getSelection()?.toString());
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'x' && !isEditable && !hasSelection) {
        e.preventDefault();
        if (window.location.pathname !== '/panel') {
          window.history.pushState({}, '', '/panel');
        }
        setIsPanelRoute(true);
      }
    };
    window.addEventListener('popstate', syncRoute);
    window.addEventListener('hashchange', syncRoute);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('popstate', syncRoute);
      window.removeEventListener('hashchange', syncRoute);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  // Refresh catalog and media in the background once the first screen is
  // painted: cached or bundled data renders instantly without competing
  // network work during startup.
  useEffect(() => {
    let active = true;
    let idleId = 0;
    let timeoutId = 0;

    const refresh = () => {
      void (async () => {
        try {
          const catRes = await fetch('/.netlify/functions/sora?path=public-catalog');
          if (catRes.ok) {
            const data = await catRes.json();
            if (active && Array.isArray(data?.games) && data.games.length > 0) {
              setGames(data.games);
              writeCacheJson(CATALOG_CACHE_KEY, data.games);
            }
            if (active && typeof data?.adminContactLink === 'string') {
              setAdminContactLink(data.adminContactLink);
            }
          }
        } catch {
          // Retain cached / static DEFAULT_GAMES fallback offline
        }
      })();
      void (async () => {
        try {
          const mediaRes = await fetch('/.netlify/functions/admin-media');
          if (mediaRes.ok) {
            const mData = await mediaRes.json();
            if (active && mData?.media && typeof mData.media === 'object') {
              setCustomMedia(mData.media);
              writeCacheJson(MEDIA_CACHE_KEY, mData.media);
            }
            if (active && mData?.card && mData.card.number) {
              setCardInfo(mData.card);
              writeCacheJson(CARD_CACHE_KEY, mData.card);
            }
          }
        } catch {
          // Keep the cached covers when media is unavailable
        }
      })();
    };

    const idleWindow = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    if (typeof idleWindow.requestIdleCallback === 'function') {
      idleId = idleWindow.requestIdleCallback(refresh, { timeout: 800 });
    } else {
      timeoutId = window.setTimeout(refresh, 50);
    }

    return () => {
      active = false;
      if (idleId && typeof idleWindow.cancelIdleCallback === 'function') idleWindow.cancelIdleCallback(idleId);
      if (timeoutId) window.clearTimeout(timeoutId);
    };
  }, []);

  const saveHistory = useCallback((items: OrderHistoryItem[]) => {
    setSessionHistory(items);
    try {
      window.localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(items.slice(0, 30)));
    } catch {
      // Ignore storage quota errors
    }
  }, []);

  const refreshOrderStatuses = useCallback(async () => {
    if (sessionHistory.length === 0 && !initData) return;
    setRefreshingHistory(true);
    try {
      const res = await fetch('/.netlify/functions/order-status', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          initData,
          items: sessionHistory.map((o) => ({ ref: o.ref, orderToken: o.orderToken || '' })),
        }),
      });
      if (!res.ok) return;
      const data = await res.json();
      if (Array.isArray(data?.orders)) {
        const remoteMap = new Map<string, OrderHistoryItem>();
        for (const r of data.orders) {
          remoteMap.set(r.ref, r);
        }
        const merged = sessionHistory.map((local) => {
          const remote = remoteMap.get(local.ref);
          if (!remote) return local;
          return {
            ...local,
            status: remote.status,
            refunded: remote.refunded,
            updatedAt: remote.updatedAt,
          };
        });
        for (const r of data.orders) {
          if (!merged.some((m) => m.ref === r.ref)) {
            merged.push(r);
          }
        }
        merged.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
        saveHistory(merged);
      }
    } catch {
      // Silent retry later
    } finally {
      setRefreshingHistory(false);
    }
  }, [initData, saveHistory, sessionHistory]);

  const scrollToTop = useCallback(() => {
    // Instant reset: smooth scrolling across a page swap stutters and leaves the
    // new page parked at the old scroll offset while it animates back.
    window.scrollTo(0, 0);
  }, []);

  const navPage = useCallback(
    (next: PageId) => {
      triggerHaptic('light');
      setPageStack((prev) => {
        if (['p-home', 'p-games', 'p-wallet', 'p-history', 'p-profile'].includes(next)) {
          return [next];
        }
        if (prev[prev.length - 1] === next) return prev;
        return [...prev, next];
      });
      scrollToTop();
    },
    [scrollToTop]
  );

  const goBack = useCallback(() => {
    triggerHaptic('light');
    setPageStack((prev) => (prev.length > 1 ? prev.slice(0, -1) : ['p-home']));
    scrollToTop();
  }, [scrollToTop]);

  // Sync Telegram WebApp BackButton
  useEffect(() => {
    const tg = getTg();
    if (!tg?.BackButton) return;
    const isSubpage = pageStack.length > 1;
    if (isSubpage) {
      tg.BackButton.show();
      tg.BackButton.onClick(goBack);
    } else {
      tg.BackButton.hide();
    }
    return () => {
      tg.BackButton?.offClick(goBack);
    };
  }, [goBack, pageStack.length]);

  useEffect(() => {
    if (activePage === 'p-history') {
      refreshOrderStatuses();
    }
  }, [activePage]); // eslint-disable-line react-hooks/exhaustive-deps

  const openGame = useCallback(
    (gameId: string) => {
      const target = games.find((g) => g.id === gameId) || games[0];
      setSelectedGameId(target.id);
      setSelectedPackId(target.packs[0]?.id || '');
      setPackageGroup(target.packs[0] ? getPackGroup(target.id, target.packs[0]) : 'all');
      setSelectedRegion('global');
      setPlayerID('');
      setServerID('');
      setSmmQuantity(String(target.packs[0]?.amount || 1000));
      setNftRentItem(null);
      setNftRentDays('');
      setGameFormError('');
      setPromoInput('');
      setAppliedPromo(null);
      setPromoNotice(null);
      navPage('p-game');
    },
    [games, navPage]
  );

  const handleSelectPack = useCallback((pack: PackItem) => {
    setSelectedPackId(pack.id);
    setSmmQuantity(String(pack.amount));
    setAppliedPromo(null);
    setPromoNotice(null);
    setGameFormError('');
    triggerHaptic('light');
  }, []);

  const selectedGame = useMemo(
    () => games.find((g) => g.id === selectedGameId) || games[0],
    [games, selectedGameId]
  );

  const nftRentPack = useMemo<PackItem | null>(() => {
    if (selectedGame.id !== 'nft-rent' || !nftRentItem) return null;
    const days = Number(nftRentDays);
    if (!Number.isInteger(days) || days < nftRentItem.minDays || days > nftRentItem.maxDays) return null;
    return {
      id: `nft_rent_${nftRentItem.item}_${days}`,
      label: `${nftRentItem.name} · ${days} ${t.nftRentDayUnit}`,
      amount: days,
      unit: t.nftRentDayUnit,
      priceUzs: markPrice(nftRentItem.yourPricePerDay * days),
    };
  }, [selectedGame.id, nftRentItem, nftRentDays, t.nftRentDayUnit]);

  const selectedPack = useMemo(() => {
    if (selectedGame.id === 'nft-rent') return nftRentPack;
    return selectedGame.packs.find((p) => p.id === selectedPackId) || null;
  }, [selectedGame, selectedPackId, nftRentPack]);

  useEffect(() => {
    if (selectedGame.category === 'smm' && selectedPack) {
      setSmmQuantity(String(selectedPack.amount));
    }
  }, [selectedGame.category, selectedGame.id, selectedPack?.id]);

  const selectedOrderPack = useMemo(() => {
    if (!selectedPack) return null;
    if (selectedGame.category !== 'smm') return selectedPack;

    const quantity = Number(smmQuantity);
    if (!Number.isSafeInteger(quantity) || quantity < selectedPack.amount || quantity > 1_000_000) return null;

    const quantityLabel = quantity.toLocaleString('uz-UZ');
    return {
      ...selectedPack,
      amount: quantity,
      label: selectedPack.label.replace(/^[\d\s,._]+/, `${quantityLabel} `),
      priceUzs: calculateSmmPrice(quantity, selectedPack.amount, selectedPack.priceUzs),
    };
  }, [selectedGame.category, selectedPack, smmQuantity]);

  const checkoutPack = useMemo(() => {
    if (!selectedOrderPack) return null;
    if (!appliedPromo) return selectedOrderPack;
    const priceUzs = Math.round(selectedOrderPack.priceUzs * (100 - appliedPromo.discountPercent) / 100);
    return {
      ...selectedOrderPack,
      priceUzs,
    };
  }, [appliedPromo, selectedGame.category, selectedOrderPack]);

  const packageGroups = Array.from(new Set(selectedGame.packs.map((pack) => getPackGroup(selectedGame.id, pack))));
  const visiblePacks = selectedGame.packs.filter(
    (pack) => packageGroup === 'all' || getPackGroup(selectedGame.id, pack) === packageGroup
  );

  const filteredGames = useMemo(() => {
    const query = catalogQuery.trim().toLocaleLowerCase('uz');
    return games.filter((game) => {
      const matchesCategory = category === 'all' || game.category === category;
      const matchesQuery = !query || game.name.toLocaleLowerCase('uz').includes(query);
      return matchesCategory && matchesQuery;
    });
  }, [catalogQuery, category, games]);

  const homeSections = useMemo(
    () => [
      {
        id: 'games' as GameCategory,
        title: t.sectionGamesTitle,
        items: games.filter((g) => g.category === 'games'),
      },
      {
        id: 'telegram' as GameCategory,
        title: t.sectionTelegramTitle,
        items: games.filter((g) => g.category === 'telegram'),
      },
      {
        id: 'smm' as GameCategory,
        title: t.sectionSmmTitle,
        items: games.filter((g) => g.category === 'smm'),
      },
      {
        id: 'ai' as GameCategory,
        title: t.sectionAiTitle,
        items: games.filter((g) => g.category === 'ai'),
      },
      {
        id: 'cards' as GameCategory,
        title: t.sectionCardsTitle,
        items: games.filter((g) => g.category === 'cards'),
      },
    ],
    [games, t.sectionCardsTitle, t.sectionGamesTitle, t.sectionSmmTitle, t.sectionTelegramTitle]
  );

  async function ensureChannelSubscription() {
    setCheckingSubscription(true);
    try {
      const res = await fetch('/.netlify/functions/subscription', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ initData }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok) {
        setGameFormError(data?.error || t.errNetwork);
        return false;
      }
      if (data.required && !data.subscribed) {
        setSubscriptionPrompt({
          channelLink: data.channelLink || '',
          needsTelegram: Boolean(data.needsTelegram),
          error: data.error || '',
        });
        return false;
      }
      setSubscriptionPrompt(null);
      return true;
    } catch {
      setGameFormError(t.errNetwork);
      return false;
    } finally {
      setCheckingSubscription(false);
    }
  }

  const handleNftRentSelect = useCallback((item: NftRentSelection | null) => {
    setNftRentItem(item);
    setNftRentDays(item ? String(Math.min(Math.max(7, item.minDays), item.maxDays)) : '');
    setAppliedPromo(null);
    setPromoNotice(null);
    setGameFormError('');
  }, []);

  const handleNftRentDaysChange = useCallback((value: string) => {
    setNftRentDays(value);
    setAppliedPromo(null);
    setPromoNotice(null);
    setGameFormError('');
  }, []);

  async function applyPromoCode() {
    if (!selectedPack || !selectedOrderPack || !promoInput.trim() || applyingPromo) return;
    setApplyingPromo(true);
    setPromoNotice(null);
    try {
      const res = await fetch('/.netlify/functions/order', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'validate-promo',
          promoCode: promoInput.trim(),
          gameId: selectedGame.id,
          packId: selectedPack.id,
          ...(selectedGame.category === 'smm' ? { quantity: selectedOrderPack.amount } : {}),
          ...(selectedGame.id === 'nft-rent' && nftRentItem
            ? { collection: nftRentItem.collection, item: nftRentItem.item, days: Number(nftRentDays) }
            : {}),
          initData,
        }),
      });
      const data = await res.json().catch(() => null);
      if (data?.code === 'subscription_required') {
        setSubscriptionPrompt({ channelLink: data.channelLink || '', needsTelegram: Boolean(data.needsTelegram), error: data.error || '' });
      }
      if (!res.ok || !data?.ok) {
        setAppliedPromo(null);
        setPromoNotice({ ok: false, text: data?.error || 'Promokod qo‘llanmadi.' });
        return;
      }
      setAppliedPromo({ code: data.code, discountPercent: Number(data.discountPercent) });
      setPromoInput(data.code);
      setPromoNotice({ ok: true, text: `${data.discountPercent}% chegirma qo‘llandi.` });
      triggerHaptic('success');
    } catch {
      setPromoNotice({ ok: false, text: t.errNetwork });
    } finally {
      setApplyingPromo(false);
    }
  }

  async function confirmSelection() {
    setGameFormError('');
    const isNftRent = selectedGame.id === 'nft-rent';
    if (!selectedPack) {
      setGameFormError(isNftRent ? t.nftRentSelectError : t.errSelectPack);
      triggerHaptic('error');
      return;
    }
    if (!checkoutPack) {
      setGameFormError(isNftRent ? t.nftRentSelectError : 'Miqdor paket minimumidan 1 000 000 gacha bo‘lishi kerak.');
      triggerHaptic('error');
      return;
    }
    let cleanId = playerID;
    let cleanServer = serverID;
    if (isNftRent) {
      cleanId = nftRentItem?.item || '';
      cleanServer = '';
    } else {
      const check = validatePlayerInput(
        playerID,
        selectedGame.inputType,
        selectedGame.requiresServer,
        serverID
      );
      if (!check.ok) {
        if (check.code === 'username') setGameFormError(t.errInvalidUsername);
        else if (check.code === 'url') setGameFormError(t.errInvalidUrl);
        else if (check.code === 'server') setGameFormError(t.errServerRequired);
        else setGameFormError(t.errInvalidId);
        triggerHaptic('error');
        return;
      }
      cleanId = check.cleanId;
      cleanServer = check.cleanServer;
    }
    if (!(await ensureChannelSubscription())) return;

    setCheckoutData({
      game: selectedGame,
      pack: checkoutPack,
      playerID: cleanId,
      serverID: cleanServer,
      region: selectedRegion,
      promoCode: appliedPromo?.code || '',
      nftRent: isNftRent && nftRentItem
        ? {
            collection: nftRentItem.collection,
            collectionName: nftRentItem.collectionName,
            item: nftRentItem.item,
            days: Number(nftRentDays),
          }
        : null,
    });
    navPage('p-checkout');
  }

  if (isPanelRoute) {
    return (
      <Suspense
        fallback={
          <div className="min-h-screen bg-[#F2F2F7] text-[#6C6C70] flex items-center justify-center text-sm font-medium">
            Admin panel yuklanmoqda...
          </div>
        }
      >
        <AdminPanelPage
          t={t}
          lang={lang}
          theme={theme}
          onToggleTheme={applyTheme}
          games={games}
          customMedia={customMedia}
          cardInfo={cardInfo}
          initData={initData}
          initialAdminToken={urlAdminToken}
          onMediaUpdated={(nextMedia) => {
            setCustomMedia(nextMedia);
            writeCacheJson(MEDIA_CACHE_KEY, nextMedia);
          }}
          onCardUpdated={updateCardInfo}
          onCatalogUpdated={(nextGames) => {
            setGames(nextGames);
            writeCacheJson(CATALOG_CACHE_KEY, nextGames);
          }}
          onAdminContactUpdated={setAdminContactLink}
          onBackToStore={() => {
            window.history.pushState({}, '', '/');
            setIsPanelRoute(false);
          }}
        />
      </Suspense>
    );
  }

  const isSubpage = activePage === 'p-game' || activePage === 'p-checkout';

  return (
    <div className="app-enter relative min-h-screen text-[var(--ink)] flex flex-col">
      <AppLoader visible={!isBootReady} />
      <div aria-hidden="true" className="new-year-backdrop fixed inset-0 -z-10 overflow-hidden pointer-events-none" />

      {/* Top Bar */}
      <header className="ios-header sticky top-0 z-30 pt-safe">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 shrink-0">
            {isSubpage ? (
              <button
                type="button"
                onClick={goBack}
                aria-label={t.backLabel}
                className="clay-btn flex h-10 w-10 items-center justify-center rounded-full text-[var(--ink)] cursor-pointer"
              >
                <ArrowLeft size={19} />
              </button>
            ) : (
              <span aria-hidden="true" className="clay-icon-accent flex h-9 w-9 items-center justify-center rounded-[13px]">
                <Gem size={18} />
              </span>
            )}
            <button
              type="button"
              onClick={() => navPage('p-home')}
              className="font-display text-[19px] font-extrabold tracking-tight text-[var(--ink)] whitespace-nowrap shrink-0 cursor-pointer"
            >
              Olmos <span className="text-[var(--accent)]">Pay</span>
            </button>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => navPage('p-games')}
              aria-label="Katalogdan izlash"
              className="clay-btn flex h-10 w-10 items-center justify-center rounded-full text-[var(--ink)] cursor-pointer"
            >
              <Search size={17} />
            </button>
            <button
              type="button"
              onClick={() => navPage('p-profile')}
              aria-label={t.navProfile}
              className="clay-btn flex h-10 w-10 items-center justify-center rounded-full text-[var(--ink)] cursor-pointer"
            >
              <User size={17} />
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="tablet-nav-main flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 pt-5 sm:pt-7 pb-36">
        <Suspense fallback={<div className="py-16 text-center text-sm font-medium text-[var(--ink-muted)]">Yuklanmoqda…</div>}>
        {/* HOME PAGE */}
        {activePage === 'p-home' && (
          <div className="space-y-7">
            <BannerCarousel t={t} customMedia={customMedia} onSelectGame={openGame} />

            <a
              href="https://kinoset.lovable.app/"
              target="_blank"
              rel="noopener noreferrer"
              className="clay-card group flex min-h-20 items-center gap-4 rounded-[26px] px-4 py-4 transition-transform active:scale-[0.99] sm:px-5"
              aria-label={`${t.movieTitle} — ${t.movieAction}`}
            >
              <span className="clay-icon-gold flex h-12 w-12 shrink-0 items-center justify-center rounded-[17px]">
                <Clapperboard size={22} aria-hidden="true" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block font-display text-base font-extrabold text-[var(--ink)]">{t.movieTitle}</span>
                <span className="mt-1 block text-[13px] leading-relaxed text-[var(--ink-muted)]">{t.movieDescription}</span>
              </span>
              <span className="clay-btn flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[var(--gold-2)]">
                <ArrowUpRight size={17} aria-hidden="true" />
              </span>
            </a>

            {/* Trust strip */}
            <div className="clay-card rounded-[26px] px-4 py-1.5">
              <div className="flex items-center gap-3 py-2.5">
                <span className="clay-icon-soft flex h-9 w-9 shrink-0 items-center justify-center rounded-[13px]">
                  <Zap size={17} aria-hidden="true" />
                </span>
                <span className="text-[13.5px] font-semibold text-[var(--ink)]">{t.trustFast}</span>
              </div>
              <div className="clay-divider" />
              <div className="flex items-center gap-3 py-2.5">
                <span className="clay-icon-soft flex h-9 w-9 shrink-0 items-center justify-center rounded-[13px]">
                  <ShieldCheck size={17} aria-hidden="true" />
                </span>
                <span className="text-[13.5px] font-semibold text-[var(--ink)]">{t.trustSecure}</span>
              </div>
              <div className="clay-divider" />
              <div className="flex items-center gap-3 py-2.5">
                <span className="clay-icon-soft flex h-9 w-9 shrink-0 items-center justify-center rounded-[13px]">
                  <Headphones size={17} aria-hidden="true" />
                </span>
                <span className="text-[13.5px] font-semibold text-[var(--ink)]">{t.trustSupport}</span>
              </div>
            </div>

            {/* Home Catalog Sections — Side-by-side compact cards */}
            <div className="space-y-7">
              {homeSections.map((section) => (
                <section key={section.id} className="space-y-3">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-baseline gap-2">
                      <h2 className="font-display text-[19px] sm:text-xl font-extrabold text-[var(--ink)]">
                        {section.title}
                      </h2>
                      <span className="clay-chip rounded-full px-2 py-0.5 text-[11px] font-bold leading-none">
                        {section.items.length}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setCategory(section.id);
                        navPage('p-games');
                      }}
                      className="clay-btn min-h-[36px] rounded-full px-3.5 text-xs font-bold text-[var(--accent)] whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      {t.viewAll}
                    </button>
                  </div>

                  <div className="grid grid-cols-3 gap-2.5 sm:gap-3">
                    {section.items.map((game) => {
                      const minPrice = game.packs.length > 0 ? Math.min(...game.packs.map((p) => p.priceUzs)) : null;
                      return (
                        <button
                          key={game.id}
                          type="button"
                          onClick={() => openGame(game.id)}
                          className="clay-card group text-center rounded-[24px] p-3 transition-transform duration-150 active:scale-[0.97] flex flex-col items-center gap-2 cursor-pointer"
                        >
                          <GameEmblem
                            gameId={game.id}
                            name={game.name}
                            coverUrl={customMedia[game.id]}
                            size="sm"
                          />
                          <div className="min-w-0 w-full">
                            <h3 className="font-display text-[12px] sm:text-[13px] font-bold text-[var(--ink)] truncate">
                              {game.name}
                            </h3>
                            <p className="mt-0.5 text-[11px] sm:text-xs font-mono-num font-bold text-[var(--gold-2)] truncate">
                              {minPrice !== null ? formatUzs(minPrice, t.uzs) : t.nftRentPriceHint}
                            </p>
                            <p className="mt-0.5 text-[10px] text-[var(--ink-muted)] truncate">
                              {minPrice !== null ? `${game.packs.length} ${t.packsCount}` : t.nftRentCountLabel}
                            </p>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </section>
              ))}
            </div>
          </div>
        )}

        {/* CATALOG PAGE — Side-by-side compact grid */}
        {activePage === 'p-games' && (
          <div className="space-y-5">
            <div className="flex flex-col gap-3">
              <h1 className="font-display text-[26px] font-extrabold text-[var(--ink)]">{t.navGames}</h1>
              <label className="clay-input flex min-h-[50px] items-center gap-3 rounded-full px-4 text-[var(--ink-muted)]">
                <Search size={17} aria-hidden="true" />
                <input
                  type="search"
                  value={catalogQuery}
                  onChange={(event) => setCatalogQuery(event.target.value)}
                  placeholder="Xizmat qidirish"
                  className="min-w-0 flex-1 bg-transparent text-sm font-medium text-[var(--ink)] outline-none placeholder:text-[var(--ink-muted)]"
                />
              </label>

              <div
                role="tablist"
                aria-label="Katalog toifalari"
                className="clay-segment"
              >
                {(
                  [
                    ['all', t.catAll],
                    ['games', t.catGames],
                    ['telegram', t.catTelegram],
                    ['smm', t.catSmm],
                    ['ai', t.catAi],
                    ['cards', t.catCards],
                  ] as Array<[GameCategory, string]>
                ).map(([catId, label]) => {
                  const active = category === catId;
                  return (
                    <button
                      key={catId}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setCategory(catId)}
                      className={`clay-segment__item ${active ? 'is-active' : ''}`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2.5 sm:gap-3">
              {filteredGames.map((game) => {
                const minPrice = game.packs.length > 0 ? Math.min(...game.packs.map((p) => p.priceUzs)) : null;


                return (
                  <button
                    key={game.id}
                    type="button"
                    onClick={() => openGame(game.id)}
                    className="clay-card text-center rounded-[24px] p-3 transition-transform active:scale-[0.97] flex flex-col items-center gap-2 cursor-pointer"
                  >
                    <GameEmblem
                      gameId={game.id}
                      name={game.name}
                      coverUrl={customMedia[game.id]}
                      size="sm"
                    />
                    <div className="min-w-0 w-full">
                      <h2 className="font-display text-[12px] sm:text-[13px] font-bold text-[var(--ink)] truncate">
                        {game.name}
                      </h2>
                      <p className="mt-0.5 text-[11px] sm:text-xs font-mono-num font-bold text-[var(--gold-2)] truncate">
                        {minPrice !== null ? formatUzs(minPrice, t.uzs) : t.nftRentPriceHint}
                      </p>
                      <p className="mt-0.5 text-[10px] text-[var(--ink-muted)] truncate">
                        {minPrice !== null ? `${game.packs.length} ${t.packsCount}` : t.nftRentCountLabel}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* SINGLE SERVICE / PACKAGE SELECTION PAGE */}
        {activePage === 'p-game' && (
          <div className="max-w-3xl mx-auto space-y-5 pb-32 md:pb-8">
            <div className="clay-card rounded-[28px] p-5 flex items-center gap-4">
              <GameEmblem
                gameId={selectedGame.id}
                name={selectedGame.name}
                coverUrl={customMedia[selectedGame.id]}
                size="lg"
              />
              <div className="min-w-0">
                <h1 className="font-display text-xl sm:text-2xl font-extrabold text-[var(--ink)]">
                  {selectedGame.name}
                </h1>
                <p className="mt-0.5 text-[13px] leading-relaxed text-[var(--ink-muted)]">
                  {t.gameSubtitles[selectedGame.id] || selectedGame.subtitle}
                </p>
              </div>
            </div>

            {/* Put player details before the package grid so the game ID stays visible on mobile. */}
            {selectedGame.id !== 'nft-rent' && (
            <section aria-labelledby="recipient-id-title" className="clay-card scroll-mt-24 rounded-[26px] p-5 space-y-4">
              <div className="flex items-center justify-between gap-3">
                <h2 id="recipient-id-title" className="font-display text-base font-extrabold text-[var(--ink)]">{t.enterDetails}</h2>
                <span className="clay-chip rounded-full px-3 py-1 text-[10px] font-bold tracking-wide text-[var(--accent)]">1-QADAM</span>
              </div>
              <p className="text-xs text-[var(--ink-muted)]">O‘yin ID raqamini paket tanlashdan oldin kiriting.</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className={selectedGame.requiresServer ? '' : 'sm:col-span-2'}>
                  <label htmlFor="player-id-input" className="block text-xs font-semibold text-[var(--ink)] mb-1.5">
                    {selectedGame.inputLabel[lang] || selectedGame.inputLabel.uz}
                  </label>
                  <input
                    id="player-id-input"
                    type={selectedGame.inputType === 'url' ? 'url' : 'text'}
                    value={playerID}
                    onChange={(e) => {
                      setPlayerID(e.target.value);
                      setGameFormError('');
                    }}
                    placeholder={selectedGame.inputPlaceholder}
                    autoComplete="off"
                    aria-invalid={gameFormError ? true : undefined}
                    aria-describedby={gameFormError ? 'game-form-error' : undefined}
                    className="clay-input w-full min-h-[56px] rounded-[18px] px-4 text-base sm:text-lg font-mono-num font-semibold text-[var(--ink)] placeholder:text-[var(--ink-muted)]/70"
                  />
                </div>
                {selectedGame.requiresServer && (
                  <div>
                    <label htmlFor="server-id-input" className="block text-xs font-semibold text-[var(--ink)] mb-1.5">
                      {selectedGame.serverLabel?.[lang] || 'Server ID'}
                    </label>
                    <input
                      id="server-id-input"
                      type="text"
                      value={serverID}
                      onChange={(e) => {
                        setServerID(e.target.value);
                        setGameFormError('');
                      }}
                      placeholder={selectedGame.serverPlaceholder || '1234'}
                      autoComplete="off"
                      aria-invalid={gameFormError ? true : undefined}
                      aria-describedby={gameFormError ? 'game-form-error' : undefined}
                      className="clay-input w-full min-h-[56px] rounded-[18px] px-4 text-base sm:text-lg font-mono-num font-semibold text-[var(--ink)] placeholder:text-[var(--ink-muted)]/70"
                    />
                  </div>
                )}
              </div>
              {gameFormError && (
                <div id="game-form-error" role="alert" className="clay-alert-danger rounded-2xl px-4 py-3 text-sm font-medium flex items-start gap-2">
                  <AlertCircle size={18} className="shrink-0 mt-0.5" />
                  <span>{gameFormError}</span>
                </div>
              )}
            </section>
            )}

            {selectedGame.id === 'nft-rent' && gameFormError && (
              <div role="alert" className="clay-alert-danger rounded-2xl px-4 py-3 text-sm font-medium flex items-start gap-2">
                <AlertCircle size={18} className="shrink-0 mt-0.5" />
                <span>{gameFormError}</span>
              </div>
            )}

            {selectedGame.id === 'nft-rent' ? (
              <NftRentSection
                t={t}
                selectedItem={nftRentItem}
                days={nftRentDays}
                onSelectItem={handleNftRentSelect}
                onDaysChange={handleNftRentDaysChange}
              />
            ) : (
            <section aria-labelledby="pkg-grid-title" className="space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <h2 id="pkg-grid-title" className="font-display text-base font-extrabold text-[var(--ink)]">
                  {t.selectPackage}
                </h2>
                {packageGroups.length > 1 && (
                  <div role="tablist" aria-label="Paket turlari" className="clay-segment">
                    {['all', ...packageGroups].map((group) => {
                      const active = packageGroup === group;
                      return (
                        <button
                          key={group}
                          type="button"
                          role="tab"
                          aria-selected={active}
                          onClick={() => {
                            setPackageGroup(group);
                            const nextPack = selectedGame.packs.find(
                              (pack) => group === 'all' || getPackGroup(selectedGame.id, pack) === group
                            );
                            if (nextPack) {
                              setSelectedPackId(nextPack.id);
                              setSmmQuantity(String(nextPack.amount));
                              setAppliedPromo(null);
                              setPromoNotice(null);
                            }
                            setGameFormError('');
                          }}
                          className={`min-h-[38px] px-3 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                            active
                              ? 'bg-[var(--accent)] text-white dark:bg-[var(--accent)] dark:text-[#09090B]'
                              : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                          }`}
                        >
                          {PACKAGE_GROUP_LABELS[group] || group}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 sm:gap-3">
                {visiblePacks.map((pack) => (
                  <PackTile
                    key={pack.id}
                    gameId={selectedGame.id}
                    pack={pack}
                    packCoverUrl={customMedia[`pack:${pack.id}`]}
                    gameCoverUrl={customMedia[selectedGame.id]}
                    selected={selectedPackId === pack.id}
                    automaticForRegion={Boolean(pack.autoDelivery) && (selectedGame.id !== 'freefire' || selectedRegion === 'global')}
                    autoLabel={t.autoLabel}
                    manualLabel={t.manualLabel}
                    uzs={t.uzs}
                    onSelect={handleSelectPack}
                  />
                ))}
              </div>
            </section>
            )}

            {selectedGame.category === 'smm' && selectedPack && (
              <section aria-labelledby="smm-quantity-title" className="clay-card rounded-[26px] p-5 space-y-3">
                <label id="smm-quantity-title" htmlFor="smm-quantity" className="block text-sm font-semibold text-[var(--ink)]">
                  Buyurtma miqdori ({selectedPack.unit})
                </label>
                <input
                  id="smm-quantity"
                  type="number"
                  inputMode="numeric"
                  min={selectedPack.amount}
                  max={1_000_000}
                  step={1}
                  value={smmQuantity}
                  aria-invalid={!selectedOrderPack}
                  onChange={(event) => {
                    setSmmQuantity(event.target.value);
                    setGameFormError('');
                  }}
                  className="clay-input w-full min-h-[52px] rounded-[18px] px-4 text-lg font-mono-num font-semibold text-[var(--ink)]"
                />
                <p className="text-xs text-[var(--ink-muted)]">
                  Minimal miqdor {selectedPack.amount.toLocaleString('uz-UZ')}. Narx tanlangan xizmat tarifiga qarab avtomatik hisoblanadi.
                </p>
              </section>
            )}

            <section aria-labelledby="promo-code-title" className="clay-card rounded-[26px] p-4 sm:p-5 space-y-3">
              <label id="promo-code-title" htmlFor="store-promo-code" className="block text-xs font-bold uppercase tracking-[0.08em] text-[var(--ink-muted)]">Promokod</label>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  id="store-promo-code"
                  value={promoInput}
                  onChange={(event) => {
                    const value = event.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, '');
                    setPromoInput(value);
                    if (value !== appliedPromo?.code) setAppliedPromo(null);
                    setPromoNotice(null);
                  }}
                  maxLength={32}
                  autoCapitalize="characters"
                  placeholder="Promokodni kiriting"
                  className="clay-input min-h-[48px] min-w-0 flex-1 rounded-[16px] px-4 text-sm font-mono-num text-[var(--ink)] placeholder:text-[var(--ink-muted)]"
                />
                <button type="button" onClick={applyPromoCode} disabled={applyingPromo || promoInput.trim().length < 3} className="clay-btn min-h-[48px] px-5 rounded-[16px] font-bold text-sm disabled:opacity-50 cursor-pointer inline-flex items-center justify-center gap-2">
                  {applyingPromo && <span className="h-4 w-4 rounded-full border-2 border-current border-t-transparent animate-spin" aria-hidden="true" />}
                  {appliedPromo ? 'Qo‘llandi' : 'Qo‘llash'}
                </button>
              </div>
              {promoNotice && <p role="status" aria-live="polite" className={`text-xs font-semibold ${promoNotice.ok ? 'text-[#1c7a3d]' : 'text-[#b3261e]'}`}>{promoNotice.text}</p>}
            </section>

            {/* Sticky Purchase Bar */}
            <div className="fixed bottom-0 left-1/2 z-30 w-full max-w-[480px] -translate-x-1/2 px-4 pb-safe md:static md:left-auto md:max-w-none md:translate-x-0 md:px-0 md:pb-0">
              <div className="clay-dock rounded-[28px] p-3">
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0 pl-2">
                    <p className="text-[11px] font-semibold text-[var(--ink-muted)] truncate">
                      {checkoutPack ? (
                        <>
                          <span>{checkoutPack.label}</span>
                          {appliedPromo && <span className="ml-1 rounded-full bg-[#dff6e7] px-2 py-0.5 text-[#1c7a3d]">-{appliedPromo.discountPercent}%</span>}
                        </>
                      ) : (
                        t.selectedPack
                      )}
                    </p>
                    <p className="font-mono-num text-lg font-bold text-[var(--gold-2)] whitespace-nowrap">
                      {checkoutPack ? formatUzs(checkoutPack.priceUzs, t.uzs) : '—'}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={checkingSubscription || (selectedGame.id === 'nft-rent' && !checkoutPack)}
                    onClick={confirmSelection}
                    className="clay-btn-primary min-h-[50px] px-5 sm:px-6 rounded-[20px] font-bold text-sm inline-flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <span>{checkingSubscription ? 'Obuna tekshirilmoqda...' : t.confirmOrder}</span>
                    {checkingSubscription ? <span className="h-4 w-4 rounded-full border-2 border-current border-t-transparent animate-spin" aria-hidden="true" /> : <ArrowRight size={16} />}
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* CHECKOUT PAGE */}
        {activePage === 'p-checkout' && checkoutData && (
          <CheckoutPage
            t={t}
            lang={lang}
            game={checkoutData.game}
            pack={checkoutData.pack}
            promoCode={checkoutData.promoCode}
            playerID={checkoutData.playerID}
            serverID={checkoutData.serverID}
            region={checkoutData.region}
            initData={initData}
            cardInfo={cardInfo}
            nftRent={checkoutData.nftRent || null}
            onOrderCreated={(ord) => saveHistory([ord, ...sessionHistory])}
            onGoHistory={() => navPage('p-history')}
          />
        )}

        {/* WALLET / PAYMENT DETAILS PAGE */}
        {activePage === 'p-wallet' && (
          <div className="max-w-2xl mx-auto space-y-5">
            <div>
              <h1 className="font-display text-[26px] font-extrabold text-[var(--ink)]">{t.walletTitle}</h1>
              <p className="mt-1 text-sm text-[var(--ink-muted)]">{t.walletSubtitle}</p>
            </div>

            <section aria-labelledby="wallet-card-title">
              <div className="clay-payment-card p-5">
                <div className="relative z-10">
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-white/75">{cardInfo.bank}</p>
                      <h2 id="wallet-card-title" className="mt-0.5 font-display text-base font-extrabold text-white">{t.cardPayTitle}</h2>
                    </div>
                    <span className="clay-icon flex h-10 w-10 items-center justify-center rounded-[14px] text-[var(--accent)]">
                      <ShieldCheck size={19} aria-hidden="true" />
                    </span>
                  </div>
                  <p className="mt-4 font-mono-num text-[19px] sm:text-[22px] font-bold tracking-[0.08em] text-white">
                    {cardInfo.number}
                  </p>
                  <div className="mt-4 flex items-end justify-between gap-4">
                    <p className="text-xs font-semibold text-white/80">{cardInfo.holder}</p>
                    <p className="text-[11px] font-semibold text-white/65">UZS</p>
                  </div>
                </div>
              </div>
              <p className="mt-3 px-2 text-[13px] leading-relaxed text-[var(--ink-muted)]">{t.cardHint}</p>
            </section>

            <div className="clay-card rounded-[26px] p-5 space-y-2.5 text-sm leading-relaxed text-[var(--ink-muted)]">
              <p className="text-[var(--ink)] font-bold">{t.walletStep1}</p>
              <p>{t.walletStep2}</p>
              <p>{t.walletStep3}</p>
            </div>
          </div>
        )}

        {/* HISTORY PAGE */}
        {activePage === 'p-history' && (
          <HistoryPage
            t={t}
            lang={lang}
            orders={sessionHistory}
            refreshing={refreshingHistory}
            onRefresh={refreshOrderStatuses}
            onBrowseGames={() => navPage('p-games')}
          />
        )}

        {/* PROFILE & SETTINGS PAGE */}
        {activePage === 'p-profile' && (
          <div className="max-w-2xl mx-auto space-y-5">
            <h1 className="font-display text-[26px] font-extrabold text-[var(--ink)]">{t.profileTitle}</h1>

            <div className="clay-card rounded-[26px] p-4 flex items-center gap-4">
              <span className="clay-icon-accent flex h-14 w-14 shrink-0 items-center justify-center rounded-[20px]">
                <User size={25} />
              </span>
              <div className="min-w-0">
                <p className="font-display text-base font-extrabold text-[var(--ink)] truncate">
                  {tgUser ? `${tgUser.first_name || ''} ${tgUser.last_name || ''}`.trim() || 'Telegram User' : 'Olmos Pay'}
                </p>
                <p className="mt-0.5 text-xs text-[var(--ink-muted)] truncate">
                  {tgUser?.username ? `@${tgUser.username} · ID ${tgUser.id}` : t.profileGuest}
                </p>
              </div>
            </div>

            <NewYearCountdown
              lang={lang}
              title={t.newYearTitle}
              subtitle={t.newYearSubtitle}
              daysLabel={t.newYearDays}
              hoursLabel={t.newYearHours}
              minutesLabel={t.newYearMinutes}
              secondsLabel={t.newYearSeconds}
            />

            {/* Language Selector */}
            <div className="clay-card rounded-[26px] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <span className="px-1 text-sm font-bold text-[var(--ink)]">{t.profileLanguage}</span>
              <div className="clay-segment">
                {(['uz', 'ru', 'en'] as Lang[]).map((code) => (
                  <button
                    key={code}
                    type="button"
                    onClick={() => applyLanguage(code)}
                    aria-pressed={lang === code}
                    className={`clay-segment__item uppercase ${lang === code ? 'is-active' : ''}`}
                  >
                    {code}
                  </button>
                ))}
              </div>
            </div>

            <div className="clay-card rounded-[26px] p-4 flex items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <span className="clay-icon-soft flex h-11 w-11 shrink-0 items-center justify-center rounded-[15px]">
                  <Gem size={19} aria-hidden="true" />
                </span>
                <div>
                  <p className="text-sm font-bold text-[var(--ink)]">{t.profileDesignTitle}</p>
                  <p className="mt-0.5 text-xs text-[var(--ink-muted)]">{t.profileDesignSubtitle}</p>
                </div>
              </div>
              <span className="clay-chip rounded-full px-3 py-1.5 text-[11px] font-bold text-[var(--accent)]">{t.profileDesignBadge}</span>
            </div>

            <div className="clay-card rounded-[26px] p-4 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center gap-3">
                <span className="clay-icon-soft flex h-11 w-11 shrink-0 items-center justify-center rounded-[15px]">
                  <Headphones size={19} aria-hidden="true" />
                </span>
                <div className="space-y-1">
                  <h2 className="font-display text-base font-extrabold text-[var(--ink)]">{t.profileSupport}</h2>
                  <p className="text-[13px] leading-relaxed text-[var(--ink-muted)]">{t.supportDesc}</p>
                </div>
              </div>
            </div>

            <DeveloperSupport initData={initData} lang={lang} />
          </div>
        )}
        {!isSubpage && (
          <section className="clay-card mt-7 rounded-[26px] px-5 py-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between" aria-label="Admin bilan bog‘lanish">
            <div>
              <h2 className="font-display text-sm font-extrabold text-[var(--ink)]">Savollaringiz bormi?</h2>
              <p className="mt-1 text-xs text-[var(--ink-muted)]">Savollar bo‘lsa, adminga yozing.</p>
            </div>
            {adminContactLink ? (
              <a href={adminContactLink} target="_blank" rel="noopener noreferrer" className="clay-btn-primary min-h-11 inline-flex items-center justify-center gap-2 rounded-full px-5 text-sm font-bold">
                <Headphones size={16} aria-hidden="true" />
                <span>Adminga yozish</span>
              </a>
            ) : (
              <p className="text-xs text-[var(--ink-muted)]">Admin kontaktini panel sozlamalarida kiriting.</p>
            )}
          </section>
        )}
        </Suspense>
      </main>

      {/* Bottom Tab Navigation */}
      {!isSubpage && <BottomNav activePage={activePage} t={t} onNavigate={navPage} />}

      {subscriptionPrompt && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-[#1b2033]/40 p-4 backdrop-blur-sm" role="presentation">
          <section role="dialog" aria-modal="true" aria-labelledby="subscription-title" className="clay-sheet admin-enter w-full max-w-md rounded-[32px] p-6">
            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-[22px] clay-icon-accent"><ShieldCheck size={28} /></div>
            <h2 id="subscription-title" className="mt-4 text-center font-display text-xl font-extrabold text-[var(--ink)]">Kanalga obuna bo‘ling</h2>
            <p className="mt-2 text-center text-sm leading-relaxed text-[var(--ink-muted)]">
              {subscriptionPrompt.needsTelegram
                ? 'Obuna holatini tekshirish uchun do‘konni Telegram bot ichidan oching.'
                : 'Xarid qilishdan oldin majburiy Telegram kanaliga obuna bo‘ling.'}
            </p>
            {subscriptionPrompt.error && <p role="status" className="mt-3 text-center text-xs font-semibold text-[#b45309]">{subscriptionPrompt.error}</p>}
            <div className="mt-5 flex flex-col gap-2.5">
              {subscriptionPrompt.channelLink && (
                <a href={subscriptionPrompt.channelLink} target="_blank" rel="noreferrer" className="clay-btn-primary min-h-[48px] rounded-[17px] px-4 text-center text-sm font-bold leading-[48px]">Telegram kanalga o‘tish</a>
              )}
              <button type="button" disabled={checkingSubscription} onClick={() => void ensureChannelSubscription()} className="clay-btn min-h-[48px] rounded-[17px] px-4 text-sm font-bold disabled:opacity-50">
                {checkingSubscription ? 'Tekshirilmoqda…' : 'Obunani qayta tekshirish'}
              </button>
              <button type="button" onClick={() => setSubscriptionPrompt(null)} className="min-h-[42px] text-sm font-semibold text-[var(--ink-muted)]">Yopish</button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
