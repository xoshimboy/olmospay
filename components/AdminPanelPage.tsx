import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  BarChart3,
  Bot,
  Check,
  CheckCircle2,
  ChevronRight,
  Clock3,
  CreditCard,
  Download,
  ExternalLink,
  Gift,
  ImageIcon,
  ImagePlus,
  Images,
  KeyRound,
  Layers,
  Loader2,
  LogOut,
  RefreshCw,
  Search,
  Send,
  Settings,
  ShieldCheck,
  ShoppingBag,
  Store,
  Tag,
  Trash2,
  Users,
  X,
  Zap,
} from 'lucide-react';
import { BANNER_IMAGES, CARD_INFO } from '../data/catalog';
import { COIN_REWARDS } from '../data/coin-rewards.js';
import type { I18nDict } from '../data/i18n';
import type { CardInfo, GameItem, Lang, OrderStatus, ThemeMode } from '../types';
import { compressBannerImage, compressCoverImage, formatOrderDate, formatUzs } from '../utils/format';
import { GameEmblem } from './GameEmblem';

type AdminTab = 'stats' | 'orders' | 'subs' | 'prices' | 'promos' | 'rewards' | 'covers' | 'banners' | 'message' | 'settings';
type CoverScope = 'services' | 'packs';

interface SubscriberRecord {
  id: string;
  username: string;
  firstName: string;
  lastName: string;
  lastActiveAt: number;
  firstSeenAt: number;
  ordersCount: number;
  completedCount: number;
  spentUzs: number;
  lastOrderAt: number;
}

interface BotProblem {
  code: string;
  level: 'error' | 'warn';
  title: string;
  hint: string;
}

function formatRelativeTime(timestamp: number, now = Date.now()): string {
  if (!timestamp) return '—';
  const minutes = Math.floor(Math.max(0, now - timestamp) / 60_000);
  if (minutes < 1) return 'hozir';
  if (minutes < 60) return `${minutes} daqiqa oldin`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} soat oldin`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days} kun oldin`;
  const months = Math.floor(days / 30);
  if (months < 12) return `${months} oy oldin`;
  return `${Math.floor(days / 365)} yil oldin`;
}

interface AdminOrderRecord {
  ref: string;
  status: OrderStatus;
  gameId: string;
  gameName: string;
  packId: string;
  packLabel: string;
  priceUzs: number;
  coinsReward?: number;
  playerId: string;
  playerDisplay: string;
  server?: string;
  tgUserId?: string;
  tgUsername?: string;
  tgFirstName?: string;
  sourceType?: string;
  paymentMethod?: string;
  hasReceipt?: boolean;
  receiptUploadedAt?: number;
  mapped?: boolean;
  soraService?: string;
  soraOrderId?: string | null;
  charged?: number | null;
  refunded?: boolean;
  lastError?: string;
  createdAt: number;
  updatedAt?: number;
}

interface AdminPromoCode {
  code: string;
  discountPercent: number;
  maxUses: number;
  usedCount: number;
  enabled: boolean;
  createdAt: number;
}

interface StorefrontSettings {
  priceOverrides: Record<string, Record<string, number>>;
  disabledPackIds: string[];
  proofChannelId: string;
  adminContactLink: string;
}

interface AdminMessageLog {
  id: string;
  createdAt: number;
  target: 'broadcast' | 'admin' | 'custom';
  preview: string;
  totalTargets: number;
  sentCount: number;
  failedCount: number;
  status: 'sent' | 'partial' | 'failed';
}

interface AdminDashboardData {
  ok: boolean;
  authMode: string;
  stats: {
    totalOrders: number;
    completedOrders: number;
    pendingOrders: number;
    processingOrders: number;
    canceledOrders: number;
    totalRevenueUzs: number;
    uniqueCustomers: number;
    activeUsers: number;
    storeServicesCount: number;
  };
  orders: AdminOrderRecord[];
  subscriberStats?: {
    total: number;
    active24h: number;
    active7d: number;
    withUsername: number;
  };
  messageLogs: AdminMessageLog[];
  card: CardInfo;
  storefrontSettings: StorefrontSettings;
  promoCodes: AdminPromoCode[];
  games: GameItem[];
  adminGames?: GameItem[];
  sora: {
    ok: boolean;
    balance: number | null;
    currency: string;
    discountPercent: number | null;
    spentToday: number | null;
    dailyLimit: number | null;
    servicesCount: number;
    services: Array<{ service: string; name: string; type: string }>;
    error: string | null;
  };
  bot: {
    configured: boolean;
    connected: boolean;
    error: string | null;
    adminIdSet: boolean;
    username: string | null;
    webhookConfigured?: boolean;
    webhookUrl?: string;
    webhookExternal?: boolean;
    webhookError?: string | null;
    webhookLastError?: string;
    webhookLastErrorAt?: number;
    webhookPendingCount?: number;
    problems?: BotProblem[];
    receiptBot?: {
      separate: boolean;
      connected: boolean;
      username: string | null;
      error: string | null;
      webhookOk: boolean;
      webhookError: string | null;
    };
  };
}

interface AdminPanelPageProps {
  t: I18nDict;
  lang: Lang;
  theme?: ThemeMode;
  onToggleTheme?: (mode: ThemeMode) => void;
  games: GameItem[];
  customMedia: Record<string, string>;
  cardInfo: CardInfo;
  initData: string;
  initialAdminToken?: string;
  onMediaUpdated: (media: Record<string, string>) => void;
  onCardUpdated: (card: CardInfo) => void;
  onCatalogUpdated: (games: GameItem[]) => void;
  onAdminContactUpdated: (link: string) => void;
  onBackToStore?: () => void;
}

const ADMIN_KEY_STORAGE = 'gamepin_admin_key_v1';
export const ADMIN_TOKEN_STORAGE = 'gamepin_admin_token_v1';

export function AdminPanelPage({
  t,
  lang,
  games,
  customMedia,
  cardInfo,
  initData,
  initialAdminToken = '',
  onMediaUpdated,
  onCardUpdated,
  onCatalogUpdated,
  onAdminContactUpdated,
  onBackToStore,
}: AdminPanelPageProps) {
  const [activeTab, setActiveTab] = useState<AdminTab>('stats');

  const [adminKey, setAdminKey] = useState<string>(() => {
    try {
      return window.sessionStorage.getItem(ADMIN_KEY_STORAGE) || '';
    } catch {
      return '';
    }
  });
  const [keyInput, setKeyInput] = useState<string>(() => {
    try {
      return window.sessionStorage.getItem(ADMIN_KEY_STORAGE) || '';
    } catch {
      return '';
    }
  });
  const [adminToken, setAdminToken] = useState<string>(() => {
    if (initialAdminToken) return initialAdminToken;
    try {
      return window.sessionStorage.getItem(ADMIN_TOKEN_STORAGE) || '';
    } catch {
      return '';
    }
  });

  const [loading, setLoading] = useState<boolean>(true);
  const [unauthorizedMsg, setUnauthorizedMsg] = useState<string>('');
  const [dashboard, setDashboard] = useState<AdminDashboardData | null>(null);
  const [bannerNotice, setBannerNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [downloadingPart, setDownloadingPart] = useState<'' | 'site'>('');

  // Orders tab state
  const [orderFilter, setOrderFilter] = useState<'all' | 'pending' | 'processing' | 'completed' | 'canceled'>('all');
  const [orderSearch, setOrderSearch] = useState('');
  const [busyOrderRef, setBusyOrderRef] = useState('');
  const [receiptDialog, setReceiptDialog] = useState<{ ref: string; dataUrl: string; order: AdminOrderRecord } | null>(null);
  const [receiptLoadingRef, setReceiptLoadingRef] = useState('');

  // Subscribers tab state
  const [subscribers, setSubscribers] = useState<SubscriberRecord[] | null>(null);
  const [subscribersLoading, setSubscribersLoading] = useState(false);
  const [subscribersError, setSubscribersError] = useState('');
  const [subscriberSearch, setSubscriberSearch] = useState('');
  const [subscriberFilter, setSubscriberFilter] = useState<'all' | 'active24h' | 'active7d' | 'withOrders'>('all');
  const [subscriberVisible, setSubscriberVisible] = useState(60);
  const subscribersLoadedRef = useRef(false);

  // Covers & banners upload state
  const [coverScope, setCoverScope] = useState<CoverScope>('services');
  const [selectedCoverGameId, setSelectedCoverGameId] = useState<string>('all');
  const [busyMediaId, setBusyMediaId] = useState('');
  const coverInputsRef = useRef<Record<string, HTMLInputElement | null>>({});
  const bannerInputsRef = useRef<Record<string, HTMLInputElement | null>>({});
  const dashboardRequestRef = useRef(0);

  // Settings / Card form state
  const [cardNumber, setCardNumber] = useState(cardInfo.number || CARD_INFO.number);
  const [cardHolder, setCardHolder] = useState(cardInfo.holder || CARD_INFO.holder);
  const [cardBank, setCardBank] = useState(cardInfo.bank || CARD_INFO.bank);
  const [savingCard, setSavingCard] = useState(false);
  const [savingPrices, setSavingPrices] = useState(false);
  const [savingShopSettings, setSavingShopSettings] = useState(false);
  const [priceDraft, setPriceDraft] = useState<Record<string, Record<string, string>>>({});
  const [disabledPackIds, setDisabledPackIds] = useState<string[]>([]);
  const [promoCodeInput, setPromoCodeInput] = useState('');
  const [promoMaxUses, setPromoMaxUses] = useState('100');
  const [busyPromoCode, setBusyPromoCode] = useState('');
  const [proofChannelId, setProofChannelId] = useState('');
  const [adminContactLink, setAdminContactLink] = useState('');

  // Telegram broadcast / direct message state
  const [msgTarget, setMsgTarget] = useState<'admin' | 'broadcast' | 'custom'>('admin');
  const [customChatId, setCustomChatId] = useState('');
  const [msgText, setMsgText] = useState('');
  const [broadcastConfirmed, setBroadcastConfirmed] = useState(false);
  const [sendingMsg, setSendingMsg] = useState(false);

  const buildAuthHeaders = useCallback(
    (overrideKey?: string) => {
      const effectiveKey = overrideKey !== undefined ? overrideKey : adminKey;
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (initData) headers['X-Tg-Init-Data'] = initData;
      if (adminToken) headers['X-Admin-Token'] = adminToken;
      if (effectiveKey) headers['X-Admin-Key'] = effectiveKey;
      return headers;
    },
    [adminKey, adminToken, initData]
  );

  const loadDashboard = useCallback(
    async (overrideKey?: string) => {
      const requestId = ++dashboardRequestRef.current;
      setLoading(true);
      setUnauthorizedMsg('');
      try {
        const res = await fetch('/.netlify/functions/admin-panel', {
          method: 'GET',
          headers: buildAuthHeaders(overrideKey),
        });
        const data = await res.json().catch(() => null);
        if (requestId !== dashboardRequestRef.current) return;
        if (res.status === 401 || !res.ok || !data?.ok) {
          setDashboard(null);
          if (data?.code === 'auth_required') {
            setUnauthorizedMsg('');
          } else {
            setUnauthorizedMsg(
              data?.error || 'Kirish tasdiqlanmadi. Botda /panel yozing yoki ADMIN_PANEL_KEY ni kiriting.'
            );
          }
          return;
        }
        const adminGames = Array.isArray(data.adminGames) ? data.adminGames : data.games;
        setDashboard({ ...data, games: adminGames });
        if (Array.isArray(adminGames)) {
          setPriceDraft(Object.fromEntries(adminGames.map((game: GameItem) => [
            game.id,
            Object.fromEntries(game.packs.map((pack) => [pack.id, String(pack.priceUzs)])),
          ])));
        }
        if (data.storefrontSettings) {
          setDisabledPackIds(Array.isArray(data.storefrontSettings.disabledPackIds) ? data.storefrontSettings.disabledPackIds : []);
          setProofChannelId(data.storefrontSettings.proofChannelId || '');
          setAdminContactLink(data.storefrontSettings.adminContactLink || '');
        }
        if (data.card) {
          onCardUpdated(data.card);
          setCardNumber(data.card.number);
          setCardHolder(data.card.holder);
          setCardBank(data.card.bank);
        }
      } catch {
        if (requestId === dashboardRequestRef.current) {
          setUnauthorizedMsg('Server bilan bog‘lanib bo‘lmadi.');
        }
      } finally {
        if (requestId === dashboardRequestRef.current) setLoading(false);
      }
    },
    [buildAuthHeaders, onCardUpdated]
  );

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  useEffect(() => {
    if (!dashboard) return;
    const refreshTimer = window.setInterval(() => {
      void loadDashboard();
    }, 60_000);
    return () => window.clearInterval(refreshTimer);
  }, [dashboard, loadDashboard]);

  const loadSubscribers = useCallback(async () => {
    setSubscribersLoading(true);
    setSubscribersError('');
    try {
      const res = await fetch('/.netlify/functions/admin-panel?subscribers=1', {
        method: 'GET',
        headers: buildAuthHeaders(),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok) {
        setSubscribersError(data?.error || 'Obunachilar ro‘yxatini olib bo‘lmadi.');
        return;
      }
      setSubscribers(Array.isArray(data.subscribers) ? data.subscribers : []);
    } catch {
      setSubscribersError('Server bilan bog‘lanib bo‘lmadi.');
    } finally {
      setSubscribersLoading(false);
    }
  }, [buildAuthHeaders]);

  useEffect(() => {
    if (activeTab !== 'subs' || subscribersLoadedRef.current) return;
    subscribersLoadedRef.current = true;
    void loadSubscribers();
  }, [activeTab, loadSubscribers]);

  useEffect(() => {
    setSubscriberVisible(60);
  }, [subscriberSearch, subscriberFilter]);

  const filteredSubscribers = useMemo(() => {
    if (!subscribers) return [];
    const term = subscriberSearch.trim().toLowerCase().replace(/^@/, '');
    const now = Date.now();
    return subscribers.filter((sub) => {
      if (subscriberFilter === 'active24h' && sub.lastActiveAt < now - 86_400_000) return false;
      if (subscriberFilter === 'active7d' && sub.lastActiveAt < now - 7 * 86_400_000) return false;
      if (subscriberFilter === 'withOrders' && sub.ordersCount <= 0) return false;
      if (!term) return true;
      const haystack = [sub.id, sub.username, sub.firstName, sub.lastName].join(' ').toLowerCase();
      return haystack.includes(term);
    });
  }, [subscribers, subscriberSearch, subscriberFilter]);

  function handleKeySubmit(e: React.FormEvent) {
    e.preventDefault();
    const clean = keyInput.trim();
    setAdminKey(clean);
    try {
      window.sessionStorage.setItem(ADMIN_KEY_STORAGE, clean);
    } catch {
      // Ignore storage error
    }
    loadDashboard(clean);
  }

  function handleSignOut() {
    setAdminKey('');
    setKeyInput('');
    setAdminToken('');
    setDashboard(null);
    subscribersLoadedRef.current = false;
    setSubscribers(null);
    try {
      window.sessionStorage.removeItem(ADMIN_KEY_STORAGE);
      window.sessionStorage.removeItem(ADMIN_TOKEN_STORAGE);
    } catch {
      // Ignore
    }
    loadDashboard('');
  }

  async function runOrderAction(ref: string, action: 'approve-order' | 'check-order' | 'manual-done' | 'reject-order' | 'delete-order') {
    if (action === 'delete-order' && !window.confirm('Faqat kutilayotgan yoki bekor qilingan buyurtma o‘chiriladi. Davom etasizmi?')) return false;
    setBannerNotice(null);
    setBusyOrderRef(ref);
    try {
      const res = await fetch('/.netlify/functions/admin-panel', {
        method: 'POST',
        headers: buildAuthHeaders(),
        body: JSON.stringify({ action, ref, initData, adminKey, adminToken }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok) {
        setBannerNotice({ type: 'err', text: data?.error || 'Buyurtma amalini bajarib bo‘lmadi.' });
        return false;
      }
      if (action === 'delete-order') {
        setDashboard((prev) => prev ? { ...prev, orders: prev.orders.filter((o) => o.ref !== ref) } : prev);
        setReceiptDialog((current) => (current && current.ref === ref ? null : current));
      } else if (data.order) {
        setDashboard((prev) => {
          if (!prev) return prev;
          const nextOrders = prev.orders.map((o) => (o.ref === ref ? { ...o, ...data.order } : o));
          return { ...prev, orders: nextOrders };
        });
        if (action === 'approve-order' || action === 'manual-done' || action === 'reject-order') {
          setReceiptDialog((current) => (current && current.ref === ref ? null : current));
        }
      }
      setBannerNotice({
        type: 'ok',
        text: data.note || `Buyurtma (${ref}) yangilandi.`,
      });
      if (action === 'approve-order') {
        loadDashboard();
      }
      return true;
    } catch {
      setBannerNotice({ type: 'err', text: t.errNetwork });
      return false;
    } finally {
      setBusyOrderRef('');
    }
  }

  async function openReceipt(ord: AdminOrderRecord) {
    if (receiptLoadingRef) return;
    setReceiptLoadingRef(ord.ref);
    try {
      const res = await fetch(`/.netlify/functions/admin-panel?receipt=${encodeURIComponent(ord.ref)}`, {
        method: 'GET',
        headers: buildAuthHeaders(),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok || !data.receipt?.dataUrl) {
        setBannerNotice({ type: 'err', text: data?.error || 'To‘lov chekini yuklab bo‘lmadi.' });
        return;
      }
      setReceiptDialog({ ref: ord.ref, dataUrl: data.receipt.dataUrl, order: ord });
    } catch {
      setBannerNotice({ type: 'err', text: t.errNetwork });
    } finally {
      setReceiptLoadingRef('');
    }
  }

  useEffect(() => {
    if (!receiptDialog) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setReceiptDialog(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [receiptDialog]);

  async function handleMediaUpload(targetId: string, file?: File, isBanner = false) {
    if (!file) return;
    setBannerNotice(null);
    setBusyMediaId(targetId);
    try {
      const compressed = isBanner ? await compressBannerImage(file) : await compressCoverImage(file);
      const res = await fetch('/.netlify/functions/admin-media', {
        method: 'POST',
        headers: buildAuthHeaders(),
        body: JSON.stringify({
          gameId: targetId,
          photo: compressed,
          initData,
          adminKey,
          adminToken,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok) {
        setBannerNotice({ type: 'err', text: data?.error || t.errNetwork });
        return;
      }
      onMediaUpdated(data.media || {});
      setBannerNotice({
        type: 'ok',
        text: isBanner ? 'Banner oblojkasi saqlandi va do‘konda yangilandi.' : t.adminSavedMsg,
      });
    } catch (err) {
      const code = err instanceof Error ? err.message : '';
      if (code === 'FILE_TOO_LARGE') setBannerNotice({ type: 'err', text: t.errFileTooLarge });
      else if (code === 'UNSUPPORTED_TYPE') setBannerNotice({ type: 'err', text: t.errFileType });
      else setBannerNotice({ type: 'err', text: t.errNetwork });
    } finally {
      setBusyMediaId('');
    }
  }

  async function handleMediaDelete(targetId: string, isBanner = false) {
    setBannerNotice(null);
    setBusyMediaId(targetId);
    try {
      const res = await fetch('/.netlify/functions/admin-media', {
        method: 'DELETE',
        headers: buildAuthHeaders(),
        body: JSON.stringify({ gameId: targetId, initData, adminKey, adminToken }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok) {
        setBannerNotice({ type: 'err', text: data?.error || t.errNetwork });
        return;
      }
      onMediaUpdated(data.media || {});
      setBannerNotice({
        type: 'ok',
        text: isBanner ? 'Banner asl rasmga qaytarildi.' : t.adminDeletedMsg,
      });
    } catch {
      setBannerNotice({ type: 'err', text: t.errNetwork });
    } finally {
      setBusyMediaId('');
    }
  }

  async function handleSaveCard(e: React.FormEvent) {
    e.preventDefault();
    setBannerNotice(null);
    setSavingCard(true);
    try {
      const res = await fetch('/.netlify/functions/admin-panel', {
        method: 'POST',
        headers: buildAuthHeaders(),
        body: JSON.stringify({
          action: 'save-card',
          number: cardNumber,
          holder: cardHolder,
          bank: cardBank,
          initData,
          adminKey,
          adminToken,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok) {
        setBannerNotice({ type: 'err', text: data?.error || 'Karta ma’lumotlari noto‘g‘ri.' });
        return;
      }
      if (data.card) {
        onCardUpdated(data.card);
        setCardNumber(data.card.number);
        setCardHolder(data.card.holder);
        setCardBank(data.card.bank);
      }
      setBannerNotice({ type: 'ok', text: 'To‘lov kartasi saqlandi va do‘konda yangilandi.' });
    } catch {
      setBannerNotice({ type: 'err', text: t.errNetwork });
    } finally {
      setSavingCard(false);
    }
  }

  async function handleSavePrices() {
    if (!dashboard) return;
    const priceOverrides: Record<string, Record<string, number>> = {};
    for (const game of dashboard.games || games) {
      const packs: Record<string, number> = {};
      for (const pack of game.packs) {
        const value = Number(priceDraft[game.id]?.[pack.id]);
        if (!Number.isSafeInteger(value) || value < 1 || value > 100_000_000) {
          setBannerNotice({ type: 'err', text: `${game.name} · ${pack.label}: 1 dan 100 000 000 so‘mgacha narx kiriting.` });
          return;
        }
        packs[pack.id] = value;
      }
      priceOverrides[game.id] = packs;
    }
    setSavingPrices(true);
    setBannerNotice(null);
    try {
      const res = await fetch('/.netlify/functions/admin-panel', {
        method: 'POST',
        headers: buildAuthHeaders(),
        body: JSON.stringify({ action: 'save-storefront-settings', priceOverrides, disabledPackIds, initData, adminKey, adminToken }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok) {
        setBannerNotice({ type: 'err', text: data?.error || 'Narxlarni saqlab bo‘lmadi.' });
        return;
      }
      setDashboard((current) => current ? { ...current, storefrontSettings: data.storefrontSettings, games: data.adminGames || data.games } : current);
      setDisabledPackIds(data.storefrontSettings?.disabledPackIds || []);
      if (Array.isArray(data.games)) onCatalogUpdated(data.games);
      setBannerNotice({ type: 'ok', text: 'Narx va paket mavjudligi sozlamalari saqlandi.' });
    } catch {
      setBannerNotice({ type: 'err', text: t.errNetwork });
    } finally {
      setSavingPrices(false);
    }
  }

  async function handleSaveShopSettings(e: React.FormEvent) {
    e.preventDefault();
    setSavingShopSettings(true);
    setBannerNotice(null);
    try {
      const res = await fetch('/.netlify/functions/admin-panel', {
        method: 'POST',
        headers: buildAuthHeaders(),
        body: JSON.stringify({
          action: 'save-storefront-settings',
          proofChannelId,
          adminContactLink,
          initData,
          adminKey,
          adminToken,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok) {
        setBannerNotice({ type: 'err', text: data?.error || 'Do‘kon sozlamalarini saqlab bo‘lmadi.' });
        return;
      }
      setDashboard((current) => current ? { ...current, storefrontSettings: data.storefrontSettings } : current);
      const savedAdminContact = data.storefrontSettings?.adminContactLink || '';
      setAdminContactLink(savedAdminContact);
      onAdminContactUpdated(savedAdminContact);
      setBannerNotice({ type: 'ok', text: 'Do‘kon va admin kontakt sozlamalari saqlandi.' });
    } catch {
      setBannerNotice({ type: 'err', text: t.errNetwork });
    } finally {
      setSavingShopSettings(false);
    }
  }

  async function handlePromoAction(action: 'save-promo-code' | 'toggle-promo-code' | 'delete-promo-code', code = '', enabled?: boolean) {
    if (action === 'delete-promo-code' && !window.confirm(`${code} promokodini o‘chirasizmi?`)) return;
    setBusyPromoCode(code || 'new');
    setBannerNotice(null);
    try {
      const res = await fetch('/.netlify/functions/admin-panel', {
        method: 'POST',
        headers: buildAuthHeaders(),
        body: JSON.stringify({ action, code: code || promoCodeInput, maxUses: promoMaxUses, enabled, initData, adminKey, adminToken }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok) {
        setBannerNotice({ type: 'err', text: data?.error || 'Promokod amalini bajarib bo‘lmadi.' });
        return;
      }
      setDashboard((current) => current ? { ...current, promoCodes: data.promoCodes || current.promoCodes } : current);
      if (action === 'save-promo-code') {
        setPromoCodeInput('');
        setBannerNotice({ type: 'ok', text: 'Promokod saqlandi. Chegirma: 2%.' });
      } else {
        setBannerNotice({ type: 'ok', text: action === 'delete-promo-code' ? 'Promokod o‘chirildi.' : 'Promokod holati yangilandi.' });
      }
    } catch {
      setBannerNotice({ type: 'err', text: t.errNetwork });
    } finally {
      setBusyPromoCode('');
    }
  }

  async function handleSendMessage(e: React.FormEvent) {
    e.preventDefault();
    if (!msgText.trim()) return;
    setBannerNotice(null);
    setSendingMsg(true);
    try {
      const targetValue = msgTarget === 'custom' ? customChatId.trim() : msgTarget;
      const res = await fetch('/.netlify/functions/admin-panel', {
        method: 'POST',
        headers: buildAuthHeaders(),
        body: JSON.stringify({
          action: 'send-message',
          target: targetValue,
          targetType: msgTarget,
          text: msgText.trim(),
          initData,
          adminKey,
          adminToken,
        }),
      });
      const data = await res.json().catch(() => null);
      if (Array.isArray(data?.messageLogs)) {
        setDashboard((current) => (current ? { ...current, messageLogs: data.messageLogs } : current));
      }
      if (!res.ok || !data?.ok) {
        setBannerNotice({ type: 'err', text: data?.error || 'Xabar yuborib bo‘lmadi.' });
        return;
      }
      setMsgText('');
      setBroadcastConfirmed(false);
      setBannerNotice({
        type: data.failedCount > 0 ? 'err' : 'ok',
        text: data.failedCount > 0
          ? `${data.sentCount} ta yuborildi, ${data.failedCount} ta yetkazilmadi.`
          : `Xabar yuborildi (${data.sentCount || 1} ta qabul qiluvchiga).`,
      });
    } catch {
      setBannerNotice({ type: 'err', text: t.errNetwork });
    } finally {
      setSendingMsg(false);
    }
  }

  async function handleDownloadZip(part: 'site') {
    setBannerNotice(null);
    setDownloadingPart(part);
    const filename = 'olmos-pay-sayt.zip';
    try {
      const res = await fetch(`/api/export-zip?part=${part}`, {
        method: 'GET',
        headers: buildAuthHeaders(),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => null);
        setBannerNotice({ type: 'err', text: err?.error || 'ZIP arxivni yuklab bo‘lmadi.' });
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
      setBannerNotice({ type: 'ok', text: `${filename} yuklab olindi.` });
    } catch {
      setBannerNotice({ type: 'err', text: t.errNetwork });
    } finally {
      setDownloadingPart('');
    }
  }

  const filteredOrders = useMemo(() => {
    const list = dashboard?.orders || [];
    const q = orderSearch.trim().toLowerCase();
    return list.filter((o) => {
      if (orderFilter !== 'all') {
        if (orderFilter === 'pending' && o.status !== 'pending' && o.status !== 'manual_pending' && o.status !== 'awaiting_payment') return false;
        if (orderFilter !== 'pending' && o.status !== orderFilter) return false;
      }
      if (!q) return true;
      return (
        o.ref.toLowerCase().includes(q) ||
        o.gameName.toLowerCase().includes(q) ||
        o.playerDisplay.toLowerCase().includes(q) ||
        (o.tgUsername || '').toLowerCase().includes(q)
      );
    });
  }, [dashboard?.orders, orderFilter, orderSearch]);

  const coverSections = useMemo(
    () => [
      {
        title: `${t.sectionGamesTitle} va ${t.sectionCardsTitle}`,
        items: games.filter((g) => g.category === 'games' || g.category === 'cards'),
      },
      {
        title: t.sectionTelegramTitle,
        items: games.filter((g) => g.category === 'telegram'),
      },
      {
        title: t.sectionSmmTitle,
        items: games.filter((g) => g.category === 'smm'),
      },
      {
        title: t.sectionAiTitle,
        items: games.filter((g) => g.category === 'ai'),
      },
    ],
    [games, t.sectionAiTitle, t.sectionCardsTitle, t.sectionGamesTitle, t.sectionSmmTitle, t.sectionTelegramTitle]
  );

  const visiblePackGroups = useMemo(() => {
    if (selectedCoverGameId === 'all') return games;
    return games.filter((g) => g.id === selectedCoverGameId);
  }, [games, selectedCoverGameId]);

  const navTabs: Array<{ id: AdminTab; label: string; icon: typeof BarChart3 }> = [
  { id: 'stats', label: 'Statistika', icon: BarChart3 },
  { id: 'orders', label: 'Buyurtmalar', icon: ShoppingBag },
  { id: 'subs', label: 'Obunachilar', icon: Users },
    { id: 'prices', label: 'Narxlar', icon: CreditCard },
    { id: 'promos', label: 'Promokod', icon: Tag },
    { id: 'rewards', label: 'Mukofotlar', icon: Gift },
    { id: 'covers', label: 'Oblojkalar', icon: Images },
    { id: 'banners', label: 'Bannerlar', icon: ImageIcon },
    { id: 'message', label: 'Xabar', icon: Send },
    { id: 'settings', label: 'Sozlamalar', icon: Settings },
  ];

  function getStatusMeta(status: OrderStatus) {
    switch (status) {
      case 'awaiting_payment':
        return { label: t.statusMap.awaiting_payment, cls: 'text-[var(--accent-hover)] bg-[var(--accent)]/10' };
      case 'completed':
        return { label: t.statusMap.completed, cls: 'text-[#1F8B4D] bg-[#34C759]/12' };
      case 'processing':
        return { label: t.statusMap.processing, cls: 'text-[#C96B00] bg-[#FF9500]/14' };
      case 'canceled':
        return { label: t.statusMap.canceled, cls: 'text-[#D70015] bg-[#FF3B30]/12' };
      case 'manual_pending':
        return { label: t.statusMap.manual_pending, cls: 'text-[var(--accent-hover)] bg-[var(--accent)]/12' };
      default:
        return { label: t.statusMap.pending, cls: 'text-[var(--accent-hover)] bg-[var(--accent)]/10' };
    }
  }

  return (
    <div className="admin-enter min-h-screen bg-[#F2F2F7] text-[#1C1C1E] flex flex-col">
      {/* Apple iOS Translucent Frosted Top Navigation Bar */}
      <header className="sticky top-0 z-30 border-b border-black/[0.08] bg-white/85 backdrop-blur-xl pt-safe">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 h-16 flex items-center justify-between gap-3 sm:gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="h-10 w-10 rounded-[12px] bg-[var(--accent)] text-white flex items-center justify-center shrink-0 shadow-sm shadow-[var(--accent)]/25">
              <ShieldCheck size={22} strokeWidth={2.1} />
            </div>
            <div className="min-w-0">
              <p className="text-[11px] font-semibold tracking-wider text-[#8E8E93] uppercase truncate">
                OLMOS PAY
              </p>
              <h1 className="font-display text-lg font-bold text-[#1C1C1E] leading-tight whitespace-nowrap">
                Admin panel
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {dashboard && (
              <>
                <button
                  type="button"
                  onClick={() => handleDownloadZip('site')}
                  aria-label="Sayt ZIP faylini yuklab olish"
                  disabled={Boolean(downloadingPart)}
                  className="min-h-[40px] px-3 rounded-full border border-black/[0.08] bg-white hover:bg-[#F2F2F7] text-[#1C1C1E] text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
                >
                  {downloadingPart === 'site' ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />}
                  <span className="hidden sm:inline">Sayt ZIP</span>
                </button>
              </>
            )}

            <button
              type="button"
              onClick={() => loadDashboard()}
              disabled={loading}
              aria-label="Yangilash"
              className="min-h-[40px] min-w-[40px] rounded-full border border-black/[0.08] bg-[#F2F2F7] hover:bg-[#E5E5EA] flex items-center justify-center text-[#1C1C1E] cursor-pointer disabled:opacity-50"
            >
              <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
            </button>

            <button
              type="button"
              onClick={() => {
                if (onBackToStore) {
                  onBackToStore();
                } else {
                  window.location.href = '/';
                }
              }}
              aria-label="Do‘konga qaytish"
              className="min-h-[40px] px-3.5 rounded-full border border-black/[0.08] bg-white hover:bg-[#F2F2F7] text-xs font-semibold text-[var(--accent)] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer shadow-[0_1px_2px_rgba(0,0,0,0.04)]"
            >
              <Store size={15} />
              <span className="hidden sm:inline">Do‘kon</span>
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 w-full max-w-7xl mx-auto px-3 sm:px-6 py-4 sm:py-6 space-y-5 sm:space-y-6">
        {/* Initial loading or iOS Sign-In Sheet */}
        {!dashboard ? (
          loading ? (
            <div className="max-w-md mx-auto rounded-[24px] border border-black/[0.06] bg-white p-8 text-center space-y-3 shadow-sm">
              <Loader2 size={28} className="mx-auto animate-spin text-[var(--accent)]" />
              <p className="text-sm text-[#6C6C70]">Admin panel yuklanmoqda...</p>
            </div>
          ) : (
            <div className="max-w-md mx-auto rounded-[24px] border border-black/[0.06] bg-white p-6 sm:p-8 space-y-5 shadow-[0_4px_20px_rgba(0,0,0,0.04)]">
              <div className="flex items-start gap-3.5">
                <div className="h-12 w-12 rounded-[14px] bg-[var(--accent)]/12 text-[var(--accent)] flex items-center justify-center shrink-0">
                  <KeyRound size={22} />
                </div>
                <div>
                  <h2 className="font-display text-xl font-bold text-[#1C1C1E]">Admin kirishi</h2>
                  <p className="mt-1 text-sm text-[#6C6C70]">
                    Telegram botda <span className="font-mono-num font-semibold text-[#1C1C1E]">/panel</span> buyrug‘ini yuboring yoki <span className="font-mono-num font-semibold text-[#1C1C1E]">ADMIN_PANEL_KEY</span> ni kiriting.
                  </p>
                </div>
              </div>

              {unauthorizedMsg && (
                <div
                  role="alert"
                  className="rounded-2xl border border-[#FF3B30]/25 bg-[#FF3B30]/8 px-4 py-3 text-sm text-[#D70015] flex items-start gap-2.5"
                >
                  <AlertCircle size={18} className="shrink-0 mt-0.5" />
                  <span>{unauthorizedMsg}</span>
                </div>
              )}

              <form onSubmit={handleKeySubmit} className="space-y-3.5">
                <div>
                  <label htmlFor="admin-gate-key" className="block text-xs font-medium text-[#6C6C70] mb-1.5">
                    Admin kaliti (ADMIN_PANEL_KEY)
                  </label>
                  <input
                    id="admin-gate-key"
                    type="password"
                    value={keyInput}
                    onChange={(e) => setKeyInput(e.target.value)}
                    placeholder="Maxfiy kalitni kiriting"
                    autoComplete="off"
                    className="w-full min-h-[48px] rounded-[14px] border border-black/[0.08] bg-[#F2F2F7] px-4 text-sm font-mono-num text-[#1C1C1E] placeholder:text-[#8E8E93] focus:outline-none focus:bg-white focus:border-[var(--accent)] transition-colors"
                  />
                </div>
                <button
                  type="submit"
                  className="w-full min-h-[48px] rounded-[14px] bg-[var(--accent)] hover:bg-[var(--accent-hover)] active:scale-[0.99] text-white font-semibold text-sm cursor-pointer transition-all shadow-sm"
                >
                  Panelga kirish
                </button>
              </form>
            </div>
          )
        ) : (
          <div key={activeTab} className="admin-tab-content space-y-5">
            {/* Admin section navigation */}
            <nav
              aria-label="Admin bo‘limlari"
              className="grid grid-cols-5 lg:grid-cols-10 gap-1.5 p-1.5 rounded-[20px] bg-[#E5E5EA]/85 border border-black/[0.04]"
            >
              {navTabs.map((tab) => {
                const Icon = tab.icon;
                const active = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(tab.id);
                      setBannerNotice(null);
                    }}
                    aria-current={active ? 'page' : undefined}
                    className={`min-h-[60px] rounded-[15px] px-2.5 py-2 flex flex-col items-center justify-center gap-1 transition-all cursor-pointer ${
                      active
                        ? 'bg-white text-[var(--accent)] shadow-[0_2px_8px_rgba(0,0,0,0.08)]'
                        : 'text-[#6C6C70] hover:text-[#1C1C1E]'
                    }`}
                  >
                    <Icon size={19} strokeWidth={active ? 2.2 : 1.8} />
                    <span className="text-[11px] font-semibold whitespace-nowrap">{tab.label}</span>
                  </button>
                );
              })}
            </nav>

            {bannerNotice && (
              <div
                role="alert"
                className={`rounded-2xl border px-4 py-3 text-sm flex items-center gap-2.5 bg-white shadow-sm ${
                  bannerNotice.type === 'ok'
                    ? 'border-[#34C759]/35 text-[#1F8B4D]'
                    : 'border-[#FF3B30]/35 text-[#D70015]'
                }`}
              >
                {bannerNotice.type === 'ok' ? <CheckCircle2 size={18} /> : <AlertCircle size={18} />}
                <span>{bannerNotice.text}</span>
              </div>
            )}

            {/* TAB 1: STATISTIKA */}
            {activeTab === 'stats' && (
              <div className="space-y-6">
                <div className="flex items-center justify-between gap-4">
                  <h2 className="font-display text-2xl font-bold text-[#1C1C1E]">Statistika</h2>
                  <button
                    type="button"
                    onClick={() => loadDashboard()}
                    className="min-h-[40px] px-4 rounded-full border border-black/[0.08] bg-white hover:bg-[#F9F9FB] text-xs font-semibold text-[var(--accent)] inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer shadow-xs"
                  >
                    <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
                    <span>API tekshirish</span>
                  </button>
                </div>

                {/* Dashboard KPI cards */}
                <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-3.5">
                  <div className="rounded-[20px] border border-black/[0.05] bg-white p-5 space-y-1 shadow-[0_1px_3px_rgba(0,0,0,0.04)]">
                    <p className="text-xs font-medium text-[#8E8E93]">Jami buyurtmalar</p>
                    <p className="font-mono-num text-2xl font-bold text-[#1C1C1E]">
                      {dashboard.stats.totalOrders}
                    </p>
                  </div>
                  <div className="rounded-[20px] border border-black/[0.05] bg-white p-5 space-y-1 shadow-[0_1px_3px_rgba(0,0,0,0.04)]">
                    <p className="text-xs font-medium text-[#8E8E93]">Bajarilgan</p>
                    <p className="font-mono-num text-2xl font-bold text-[#248A3D]">
                      {dashboard.stats.completedOrders}
                    </p>
                  </div>
                  <div className="rounded-[20px] border border-black/[0.05] bg-white p-5 space-y-1 shadow-[0_1px_3px_rgba(0,0,0,0.04)]">
                    <p className="text-xs font-medium text-[#8E8E93]">Kutilmoqda / Jarayonda</p>
                    <p className="font-mono-num text-2xl font-bold text-[#FF9500]">
                      {dashboard.stats.pendingOrders + dashboard.stats.processingOrders}
                    </p>
                  </div>
                  <div className="rounded-[20px] border border-black/[0.05] bg-white p-5 space-y-1 shadow-[0_1px_3px_rgba(0,0,0,0.04)]">
                    <p className="text-xs font-medium text-[#8E8E93]">Tasdiqlangan tushum</p>
                    <p className="font-mono-num text-xl sm:text-2xl font-bold text-[var(--accent)]">
                      {formatUzs(dashboard.stats.totalRevenueUzs, t.uzs)}
                    </p>
                  </div>
                  <div className="rounded-[20px] border border-black/[0.05] bg-white p-5 space-y-1 shadow-[0_1px_3px_rgba(0,0,0,0.04)]">
                    <p className="text-xs font-medium text-[#8E8E93]">Jami bot foydalanuvchilari</p>
                    <p className="font-mono-num text-2xl font-bold text-[#1C1C1E]">{dashboard.stats.uniqueCustomers}</p>
                    <p className="text-xs text-[#8E8E93]">/start bosgan yoki buyurtma qilganlar</p>
                  </div>
                  <div className="rounded-[20px] border border-[var(--accent)]/15 bg-[var(--accent)]/[0.04] p-5 space-y-1 shadow-[0_1px_3px_rgba(0,0,0,0.04)]">
                    <p className="text-xs font-medium text-[#6C6C70]">Faol userlar · 5 daqiqa</p>
                    <p className="font-mono-num text-2xl font-bold text-[var(--accent)]">{dashboard.stats.activeUsers}</p>
                    <p className="text-xs text-[#6C6C70]">Oxirgi 5 daqiqada botga yozganlar</p>
                  </div>
                </div>

                {/* Live Sora API & Telegram Bot Status */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-stretch">
                  <section className="rounded-[22px] border border-black/[0.05] bg-white p-5 space-y-4 shadow-[0_1px_3px_rgba(0,0,0,0.04)]">
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5">
                        <div className="h-9 w-9 rounded-xl bg-[var(--accent)]/10 text-[var(--accent)] flex items-center justify-center">
                          <Zap size={18} />
                        </div>
                        <h3 className="font-display text-base font-bold text-[#1C1C1E]">Sora Reseller API</h3>
                      </div>
                      <span
                        className={`px-2.5 py-1 rounded-full text-xs font-semibold ${
                          dashboard.sora.ok
                            ? 'bg-[#34C759]/14 text-[#1F8B4D]'
                            : 'bg-[#FF3B30]/12 text-[#D70015]'
                        }`}
                      >
                        {dashboard.sora.ok ? 'Ulangan · Faol' : 'Ulanish xatosi'}
                      </span>
                    </div>

                    {dashboard.sora.ok ? (
                      <div className="grid grid-cols-2 gap-3 text-sm">
                        <div className="rounded-2xl bg-[#F2F2F7] p-3.5">
                          <p className="text-xs text-[#6C6C70]">Joriy balans</p>
                          <p className="font-mono-num font-bold text-lg text-[#1C1C1E] mt-0.5">
                            {formatUzs(Number(dashboard.sora.balance || 0), dashboard.sora.currency || 'so‘m')}
                          </p>
                        </div>
                        <div className="rounded-2xl bg-[#F2F2F7] p-3.5">
                          <p className="text-xs text-[#6C6C70]">Chegirma</p>
                          <p className="font-mono-num font-bold text-lg text-[#1C1C1E] mt-0.5">
                            {Number(dashboard.sora.discountPercent || 0)}%
                          </p>
                        </div>
                        <div className="rounded-2xl bg-[#F2F2F7] p-3.5">
                          <p className="text-xs text-[#6C6C70]">Bugungi xarajat</p>
                          <p className="font-mono-num font-semibold text-[#1C1C1E] mt-0.5">
                            {formatUzs(Number(dashboard.sora.spentToday || 0), 'so‘m')}
                          </p>
                        </div>
                        <div className="rounded-2xl bg-[#F2F2F7] p-3.5">
                          <p className="text-xs text-[#6C6C70]">Kunlik limit</p>
                          <p className="font-mono-num font-semibold text-[#1C1C1E] mt-0.5">
                            {dashboard.sora.dailyLimit === 0
                              ? 'Cheksiz'
                              : formatUzs(Number(dashboard.sora.dailyLimit || 0), 'so‘m')}
                          </p>
                        </div>
                      </div>
                    ) : (
                      <div className="rounded-2xl border border-[#FF3B30]/25 bg-[#FF3B30]/8 px-4 py-3 text-sm text-[#D70015]">
                        {dashboard.sora.error || 'SORA_API_KEY tekshirilmadi.'}
                      </div>
                    )}

                    {dashboard.sora.services.length > 0 && (
                      <div className="pt-3 border-t border-black/[0.06] space-y-2">
                        <p className="text-xs font-semibold text-[#6C6C70]">
                          Faol Sora xizmatlari ({dashboard.sora.servicesCount})
                        </p>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-xs">
                          {dashboard.sora.services.map((svc) => (
                            <div
                              key={svc.service}
                              className="flex items-center justify-between gap-2 rounded-xl bg-[#F2F2F7] px-3 py-2"
                            >
                              <span className="font-medium text-[#1C1C1E] truncate">{svc.name}</span>
                              <span className="font-mono-num text-[#6C6C70] shrink-0">{svc.service}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </section>

                  <section className="rounded-[22px] border border-black/[0.05] bg-white p-5 space-y-4 shadow-[0_1px_3px_rgba(0,0,0,0.04)]">
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5">
                        <div className="h-9 w-9 rounded-xl bg-[#34C759]/12 text-[#1F8B4D] flex items-center justify-center">
                          <Bot size={18} />
                        </div>
                        <h3 className="font-display text-base font-bold text-[#1C1C1E]">Olmos Pay Bot</h3>
                      </div>
                      <span
                        className={`px-2.5 py-1 rounded-full text-xs font-semibold ${
                          dashboard.bot.connected
                            ? 'bg-[#34C759]/14 text-[#1F8B4D]'
                            : 'bg-[#FF3B30]/12 text-[#D70015]'
                        }`}
                      >
                        {dashboard.bot.connected ? 'Ulangan · Faol' : dashboard.bot.configured ? 'Token xatosi' : 'Token yo‘q'}
                      </span>
                    </div>

                    {(() => {
                      const problems: BotProblem[] =
                        dashboard.bot.problems ??
                        (!dashboard.bot.connected
                          ? [
                              {
                                code: 'bot_disconnected',
                                level: 'error',
                                title: dashboard.bot.error || 'Bot tokenini tekshiring.',
                                hint: '',
                              },
                            ]
                          : []);
                      const hasError = problems.some((problem) => problem.level === 'error');
                      if (problems.length === 0) {
                        return (
                          <div className="flex items-center gap-2 rounded-2xl border border-[#34C759]/25 bg-[#34C759]/8 px-4 py-3 text-xs font-medium text-[#1F8B4D]">
                            <CheckCircle2 size={16} className="shrink-0" />
                            <span>Muammo aniqlanmadi — bot va webhook ishlayapti.</span>
                          </div>
                        );
                      }
                      return (
                        <div role="status" className="space-y-2">
                          <p className="text-xs font-semibold text-[#1C1C1E] flex items-center gap-1.5">
                            <AlertCircle size={14} className={hasError ? 'text-[#D70015]' : 'text-[#A65F00]'} />
                            <span>Aniqlangan muammolar ({problems.length})</span>
                          </p>
                          {problems.map((problem) => (
                            <div
                              key={problem.code}
                              className={`rounded-2xl border px-4 py-3 text-xs ${
                                problem.level === 'error'
                                  ? 'border-[#FF3B30]/20 bg-[#FF3B30]/8 text-[#D70015]'
                                  : 'border-[#FF9500]/25 bg-[#FF9500]/8 text-[#A65F00]'
                              }`}
                            >
                              <p className="font-semibold">{problem.title}</p>
                              {problem.hint && <p className="mt-0.5 opacity-90">{problem.hint}</p>}
                            </div>
                          ))}
                        </div>
                      );
                    })()}

                    <div className="rounded-2xl bg-[#F2F2F7] divide-y divide-black/[0.06] text-sm overflow-hidden">
                      <div className="flex items-center justify-between gap-4 px-4 py-3">
                        <span className="text-[#6C6C70]">Bot username</span>
                        {dashboard.bot.username ? (
                          <a
                            href={`https://t.me/${dashboard.bot.username}`}
                            target="_blank"
                            rel="noreferrer"
                            className="font-mono-num font-semibold text-[var(--accent)] inline-flex items-center gap-1 hover:underline"
                          >
                            <span>@{dashboard.bot.username}</span>
                            <ExternalLink size={13} />
                          </a>
                        ) : (
                          <span className="text-[#8E8E93]">—</span>
                        )}
                      </div>
                      {dashboard.bot.receiptBot?.separate && (
                        <>
                          <div className="flex items-center justify-between gap-4 px-4 py-3">
                            <span className="text-[#6C6C70]">Chek boti</span>
                            {dashboard.bot.receiptBot.username ? (
                              <a
                                href={`https://t.me/${dashboard.bot.receiptBot.username}`}
                                target="_blank"
                                rel="noreferrer"
                                className="font-mono-num font-semibold text-[var(--accent)] inline-flex items-center gap-1 hover:underline"
                              >
                                <span>@{dashboard.bot.receiptBot.username}</span>
                                <ExternalLink size={13} />
                              </a>
                            ) : (
                              <span className="font-semibold text-[#D70015]">Ulanmagan</span>
                            )}
                          </div>
                          <div className="flex items-center justify-between gap-4 px-4 py-3">
                            <span className="text-[#6C6C70]">Chek webhook</span>
                            <span
                              className={`font-semibold ${
                                dashboard.bot.receiptBot.webhookOk ? 'text-[#1F8B4D]' : 'text-[#A65F00]'
                              }`}
                            >
                              {dashboard.bot.receiptBot.webhookOk ? 'Ilovaga ulangan' : 'O‘rnatilmagan'}
                            </span>
                          </div>
                        </>
                      )}
                      <div className="flex items-center justify-between gap-4 px-4 py-3">
                        <span className="text-[#6C6C70]">Webhook holati</span>
                        <span className={`font-semibold ${dashboard.bot.webhookConfigured ? 'text-[#1F8B4D]' : 'text-[#A65F00]'}`}>
                          {dashboard.bot.webhookConfigured
                            ? 'Ilovaga ulangan'
                            : 'O‘rnatilmagan'}
                        </span>
                      </div>
                      {dashboard.bot.webhookUrl && (
                        <div className="flex items-center justify-between gap-4 px-4 py-3">
                          <span className="text-[#6C6C70] shrink-0">Webhook URL</span>
                          <span
                            className="font-mono-num text-xs text-[#1C1C1E] truncate max-w-[60%]"
                            title={dashboard.bot.webhookUrl}
                          >
                            {dashboard.bot.webhookUrl.replace(/^https?:\/\//, '')}
                          </span>
                        </div>
                      )}
                      {Number(dashboard.bot.webhookPendingCount || 0) > 0 && (
                        <div className="flex items-center justify-between gap-4 px-4 py-3">
                          <span className="text-[#6C6C70]">Navbatdagi xabarlar</span>
                          <span className="font-mono-num font-semibold text-[#A65F00]">
                            {Number(dashboard.bot.webhookPendingCount || 0)} ta
                          </span>
                        </div>
                      )}
                      <div className="flex items-center justify-between gap-4 px-4 py-3">
                        <span className="text-[#6C6C70]">Yetkazish tezligi</span>
                        <span className="font-semibold text-[#1F8B4D]">1 daqiqa (avto)</span>
                      </div>
                      <div className="flex items-center justify-between gap-4 px-4 py-3">
                        <span className="text-[#6C6C70]">Admin Telegram ID</span>
                        <span className="font-mono-num font-medium text-[#1C1C1E]">
                          {dashboard.bot.adminIdSet ? 'Kiritilgan' : 'Kiritilmagan'}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-4 px-4 py-3">
                        <span className="text-[#6C6C70]">Do‘kon xizmatlari</span>
                        <span className="font-mono-num font-medium text-[#1C1C1E]">
                          {dashboard.stats.storeServicesCount} ta
                        </span>
                      </div>
                    </div>

                    <div className="pt-1 text-xs text-[#6C6C70] space-y-1">
                      <p className="font-semibold text-[#1C1C1E]">Admin buyruqlari va cheklar:</p>
                      <p>
                        <span className="font-mono-num">/panel</span> ·{' '}
                        <span className="font-mono-num">/balans</span> · <span className="font-mono-num">/holat GP-...</span> ·{' '}
                        <span className="font-mono-num font-semibold text-[var(--accent)]">Ctrl + X</span>
                      </p>
                      <p>
                        To‘lov cheklari Ilovadan to‘g‘ridan-to‘g‘ri adminning shaxsiy Telegram chatiga (<span className="font-mono-num">TG_ADMIN_ID</span>) yuboriladi — alohida bot hostingi talab qilinmaydi.
                      </p>
                    </div>
                  </section>
                </div>
              </div>
            )}

            {/* TAB: OBUNACHILAR */}
            {activeTab === 'subs' && (
              <div className="space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h2 className="font-display text-2xl font-bold text-[#1C1C1E]">Bot obunachilari</h2>
                    <p className="text-sm text-[#6C6C70]">
                      Botda /start bosgan yoki Ilovadan foydalangan har bir foydalanuvchi.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      void loadSubscribers();
                      void loadDashboard();
                    }}
                    disabled={subscribersLoading}
                    className="min-h-[40px] px-4 rounded-full border border-black/[0.08] bg-white hover:bg-[#F9F9FB] text-xs font-semibold text-[var(--accent)] inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer shadow-xs disabled:opacity-50"
                  >
                    <RefreshCw size={14} className={subscribersLoading ? 'animate-spin' : ''} />
                    <span>Yangilash</span>
                  </button>
                </div>

                {dashboard.subscriberStats && (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div className="rounded-[20px] border border-black/[0.05] bg-white p-4 space-y-1 shadow-[0_1px_3px_rgba(0,0,0,0.04)]">
                      <p className="text-xs font-medium text-[#8E8E93]">Jami obunachilar</p>
                      <p className="font-mono-num text-2xl font-bold text-[#1C1C1E]">{dashboard.subscriberStats.total}</p>
                    </div>
                    <div className="rounded-[20px] border border-black/[0.05] bg-white p-4 space-y-1 shadow-[0_1px_3px_rgba(0,0,0,0.04)]">
                      <p className="text-xs font-medium text-[#8E8E93]">24 soatda faol</p>
                      <p className="font-mono-num text-2xl font-bold text-[#1F8B4D]">{dashboard.subscriberStats.active24h}</p>
                    </div>
                    <div className="rounded-[20px] border border-black/[0.05] bg-white p-4 space-y-1 shadow-[0_1px_3px_rgba(0,0,0,0.04)]">
                      <p className="text-xs font-medium text-[#8E8E93]">7 kunda faol</p>
                      <p className="font-mono-num text-2xl font-bold text-[var(--accent)]">{dashboard.subscriberStats.active7d}</p>
                    </div>
                    <div className="rounded-[20px] border border-black/[0.05] bg-white p-4 space-y-1 shadow-[0_1px_3px_rgba(0,0,0,0.04)]">
                      <p className="text-xs font-medium text-[#8E8E93]">Username bor</p>
                      <p className="font-mono-num text-2xl font-bold text-[#1C1C1E]">{dashboard.subscriberStats.withUsername}</p>
                    </div>
                  </div>
                )}

                <div className="flex flex-col lg:flex-row gap-3 lg:items-center">
                  <div className="relative w-full lg:max-w-sm">
                    <Search
                      size={16}
                      className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#8E8E93] pointer-events-none"
                    />
                    <input
                      type="search"
                      value={subscriberSearch}
                      onChange={(e) => setSubscriberSearch(e.target.value)}
                      placeholder="Ism, @username yoki Telegram ID"
                      aria-label="Obunachilarni qidirish"
                      className="w-full min-h-[42px] rounded-full border border-black/[0.08] bg-white pl-9 pr-4 text-sm text-[#1C1C1E] placeholder:text-[#8E8E93] focus:outline-none focus:border-[var(--accent)]"
                    />
                  </div>
                  <div className="inline-flex items-center gap-1 p-1 rounded-2xl bg-[#E5E5EA]/85 overflow-x-auto max-w-full">
                    {(
                      [
                        ['all', 'Barchasi'],
                        ['active24h', '24 soatda faol'],
                        ['active7d', '7 kunda faol'],
                        ['withOrders', 'Buyurtma berganlar'],
                      ] as const
                    ).map(([id, label]) => (
                      <button
                        key={id}
                        type="button"
                        onClick={() => setSubscriberFilter(id)}
                        className={`min-h-[36px] px-3.5 rounded-xl text-xs font-semibold whitespace-nowrap cursor-pointer transition-all ${
                          subscriberFilter === id
                            ? 'bg-white text-[#1C1C1E] shadow-xs'
                            : 'text-[#6C6C70] hover:text-[#1C1C1E]'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                {subscribersError && (
                  <div
                    role="alert"
                    className="flex items-start gap-2 rounded-2xl border border-[#FF3B30]/25 bg-[#FF3B30]/8 px-4 py-3 text-sm text-[#D70015]"
                  >
                    <AlertCircle size={16} className="mt-0.5 shrink-0" />
                    <span>{subscribersError}</span>
                  </div>
                )}

                {subscribersLoading && subscribers === null ? (
                  <div className="rounded-[22px] border border-black/[0.05] bg-white p-10 text-center space-y-2 shadow-xs">
                    <Loader2 size={26} className="mx-auto text-[var(--accent)] animate-spin" />
                    <p className="text-sm text-[#6C6C70]">Obunachilar ro‘yxati yuklanmoqda...</p>
                  </div>
                ) : filteredSubscribers.length === 0 ? (
                  <div className="rounded-[22px] border border-black/[0.05] bg-white p-10 text-center space-y-2 shadow-xs">
                    <Users size={28} className="mx-auto text-[#8E8E93]" />
                    <p className="font-display text-base font-bold text-[#1C1C1E]">Obunachilar topilmadi</p>
                    <p className="text-sm text-[#6C6C70]">
                      {subscribers && subscribers.length > 0
                        ? 'Qidiruv yoki filtrga mos foydalanuvchi yo‘q.'
                        : 'Botda /start bosgan foydalanuvchilar shu ro‘yxatda paydo bo‘ladi.'}
                    </p>
                  </div>
                ) : (
                  <>
                    <p className="text-xs text-[#8E8E93]">
                      Ko‘rsatilmoqda: {Math.min(subscriberVisible, filteredSubscribers.length)} / {filteredSubscribers.length}
                    </p>
                    <div className="space-y-2.5">
                      {filteredSubscribers.slice(0, subscriberVisible).map((sub) => {
                        const fullName = [sub.firstName, sub.lastName].filter(Boolean).join(' ') || 'Ismsiz foydalanuvchi';
                        const initials = (sub.firstName || sub.username || '?').trim().slice(0, 2).toUpperCase();
                        return (
                          <div
                            key={sub.id}
                            className="rounded-[18px] border border-black/[0.05] bg-white p-4 flex items-start gap-3 shadow-[0_1px_3px_rgba(0,0,0,0.04)]"
                          >
                            <div className="h-10 w-10 shrink-0 rounded-full bg-[var(--accent)]/10 text-[var(--accent)] font-display text-sm font-bold flex items-center justify-center">
                              {initials}
                            </div>
                            <div className="min-w-0 flex-1 space-y-1">
                              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                                <span className="font-semibold text-sm text-[#1C1C1E] truncate">{fullName}</span>
                                {sub.username ? (
                                  <a
                                    href={`https://t.me/${sub.username}`}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="font-mono-num text-xs text-[var(--accent)] inline-flex items-center gap-1 hover:underline"
                                  >
                                    <span>@{sub.username}</span>
                                    <ExternalLink size={11} />
                                  </a>
                                ) : (
                                  <span className="text-xs text-[#8E8E93]">username yo‘q</span>
                                )}
                                {sub.ordersCount > 0 && (
                                  <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[#34C759]/12 text-[#1F8B4D]">
                                    {sub.completedCount > 0
                                      ? `${sub.completedCount} buyurtma · ${formatUzs(sub.spentUzs, t.uzs)}`
                                      : `${sub.ordersCount} buyurtma`}
                                  </span>
                                )}
                              </div>
                              <p className="text-[11px] text-[#8E8E93] font-mono-num">ID {sub.id}</p>
                              <p className="text-xs text-[#6C6C70]">
                                Oxirgi faollik:{' '}
                                {sub.lastActiveAt
                                  ? `${formatRelativeTime(sub.lastActiveAt)} · ${formatOrderDate(sub.lastActiveAt, lang)}`
                                  : '—'}
                                {sub.firstSeenAt ? ` · Birinchi marta: ${formatOrderDate(sub.firstSeenAt, lang)}` : ''}
                              </p>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                    {subscriberVisible < filteredSubscribers.length && (
                      <button
                        type="button"
                        onClick={() => setSubscriberVisible((visible) => visible + 60)}
                        className="w-full min-h-[44px] rounded-full border border-black/[0.08] bg-white hover:bg-[#F9F9FB] text-xs font-semibold text-[var(--accent)] cursor-pointer"
                      >
                        Yana {Math.min(60, filteredSubscribers.length - subscriberVisible)} ta ko‘rsatish
                      </button>
                    )}
                  </>
                )}
              </div>
            )}

            {/* TAB 2: BUYURTMALAR */}
            {activeTab === 'orders' && (
              <div className="space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <h2 className="font-display text-2xl font-bold text-[#1C1C1E]">Buyurtmalar</h2>
                  <div className="relative w-full sm:w-72">
                    <Search
                      size={16}
                      className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#8E8E93] pointer-events-none"
                    />
                    <input
                      type="search"
                      value={orderSearch}
                      onChange={(e) => setOrderSearch(e.target.value)}
                      placeholder="GP-... yoki ID bo‘yicha qidirish"
                      className="w-full min-h-[42px] rounded-full border border-black/[0.08] bg-white pl-9 pr-4 text-sm text-[#1C1C1E] placeholder:text-[#8E8E93] focus:outline-none focus:border-[var(--accent)]"
                    />
                  </div>
                </div>

                <div className="inline-flex items-center gap-1 p-1 rounded-2xl bg-[#E5E5EA]/85 overflow-x-auto max-w-full">
                  {(
                    [
                      ['all', 'Barchasi'],
                      ['pending', 'Kutilmoqda'],
                      ['processing', 'Jarayonda'],
                      ['completed', 'Bajarildi'],
                      ['canceled', 'Bekor qilindi'],
                    ] as const
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setOrderFilter(id)}
                      className={`min-h-[36px] px-3.5 rounded-xl text-xs font-semibold whitespace-nowrap cursor-pointer transition-all ${
                        orderFilter === id
                          ? 'bg-white text-[#1C1C1E] shadow-xs'
                          : 'text-[#6C6C70] hover:text-[#1C1C1E]'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                {filteredOrders.length === 0 ? (
                  <div className="rounded-[22px] border border-black/[0.05] bg-white p-10 text-center space-y-2 shadow-xs">
                    <ShoppingBag size={28} className="mx-auto text-[#8E8E93]" />
                    <p className="font-display text-base font-bold text-[#1C1C1E]">Buyurtmalar topilmadi</p>
                    <p className="text-sm text-[#6C6C70]">
                      Yangi chek yuborilganida buyurtmalar shu ro‘yxatda paydo bo‘ladi.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {filteredOrders.map((ord) => {
                      const meta = getStatusMeta(ord.status);
                      const isBusy = busyOrderRef === ord.ref;
                      const canApprove = ord.status === 'pending' || ord.status === 'manual_pending';
                      const canCheck = ord.status === 'processing' && ord.mapped;
                      const canFinishOrReject =
                        ord.status === 'pending' || ord.status === 'manual_pending' || ord.status === 'processing';
                      const canDelete = ord.status === 'pending' || ord.status === 'manual_pending' || ord.status === 'canceled';

                      return (
                        <div
                          key={ord.ref}
                          className="rounded-[20px] border border-black/[0.05] bg-white p-4 sm:p-5 space-y-3 shadow-[0_1px_3px_rgba(0,0,0,0.04)]"
                        >
                          <div className="flex flex-wrap items-start justify-between gap-3">
                            <div className="space-y-1 min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="font-display text-base font-bold text-[#1C1C1E]">
                                  {ord.gameName} · {ord.packLabel}
                                </span>
                                <span className={`px-2.5 py-0.5 rounded-full text-xs font-semibold ${meta.cls}`}>
                                  {meta.label}
                                </span>
                              </div>
                              <p className="text-xs text-[#6C6C70] font-mono-num">
                                {ord.ref} · {ord.playerDisplay}
                                {ord.server ? ` (${ord.server})` : ''} · {formatOrderDate(ord.createdAt, lang)}
                              </p>
                              <p className="text-xs text-[#6C6C70]">
                                {ord.tgUserId
                                  ? `Mijoz: ${ord.tgFirstName || 'Telegram foydalanuvchisi'}${ord.tgUsername ? ` (@${ord.tgUsername})` : ''}`
                                  : 'Mijoz: veb-brauzer (Telegram hisobi yo‘q)'}
                              </p>
                              {ord.lastError && <p className="text-xs text-[#D70015]">{ord.lastError}</p>}
                            </div>

                            <div className="text-right shrink-0">
                              <p className="font-mono-num text-base font-bold text-[var(--accent)]">
                                {formatUzs(ord.priceUzs, t.uzs)}
                              </p>
                              {ord.tgUserId && (
                                <p className="text-[11px] text-[#8E8E93] font-mono-num">TG {ord.tgUserId}</p>
                              )}
                            </div>
                          </div>

                          {(ord.hasReceipt || canFinishOrReject || canDelete) && (
                            <div className="pt-3 border-t border-black/[0.06] flex flex-wrap items-center gap-2">
                              {ord.hasReceipt && (
                                <button
                                  type="button"
                                  disabled={receiptLoadingRef === ord.ref}
                                  onClick={() => void openReceipt(ord)}
                                  className="min-h-[40px] px-4 rounded-full border border-black/[0.08] bg-white hover:bg-[#F2F2F7] text-xs font-semibold text-[#1C1C1E] inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-50"
                                >
                                  {receiptLoadingRef === ord.ref ? (
                                    <Loader2 size={14} className="animate-spin" />
                                  ) : (
                                    <ImageIcon size={14} />
                                  )}
                                  <span>To‘lov cheki</span>
                                </button>
                              )}

                              {canApprove && (
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => runOrderAction(ord.ref, 'approve-order')}
                                  className="min-h-[40px] px-4 rounded-full bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-50"
                                >
                                  {isBusy ? <Loader2 size={14} className="animate-spin" /> : <Zap size={14} />}
                                  <span>{ord.mapped ? 'Tasdiqlash (Sora)' : 'Qo‘lda navbat'}</span>
                                </button>
                              )}

                              {canCheck && (
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => runOrderAction(ord.ref, 'check-order')}
                                  className="min-h-[40px] px-4 rounded-full border border-black/[0.08] bg-[#F2F2F7] hover:bg-[#E5E5EA] text-xs font-semibold text-[#1C1C1E] inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-50"
                                >
                                  <RefreshCw size={14} className={isBusy ? 'animate-spin' : ''} />
                                  <span>Holatni tekshirish</span>
                                </button>
                              )}

                              {canFinishOrReject && (
                                <>
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => runOrderAction(ord.ref, 'manual-done')}
                                    className="min-h-[40px] px-4 rounded-full bg-[#34C759]/14 hover:bg-[#34C759]/22 text-[#1F8B4D] text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-50"
                                  >
                                    <Check size={14} />
                                    <span>Bajarildi</span>
                                  </button>

                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => runOrderAction(ord.ref, 'reject-order')}
                                    className="min-h-[40px] px-4 rounded-full bg-[#FF3B30]/12 hover:bg-[#FF3B30]/20 text-[#D70015] text-xs font-semibold whitespace-nowrap cursor-pointer disabled:opacity-50"
                                  >
                                    Rad etish
                                  </button>
                                </>
                              )}

                              {canDelete && (
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => runOrderAction(ord.ref, 'delete-order')}
                                  className="min-h-[40px] px-4 rounded-full border border-[#FF3B30]/20 text-[#D70015] text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-50"
                                >
                                  {isBusy ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />}
                                  <span>O‘chirish</span>
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {activeTab === 'prices' && (
              <section className="admin-enter space-y-4">
                <div>
                  <h2 className="font-display text-2xl font-bold text-[#1C1C1E]">Paket narxlari</h2>
                  <p className="mt-1 text-sm text-[#6C6C70]">Narxni o‘zgartiring yoki paketni vaqtincha o‘chirib qo‘ying. O‘chirilgan paket mijozlarga ko‘rinmaydi va buyurtma qilib bo‘lmaydi.</p>
                </div>
                {(dashboard.games || games).map((game) => (
                  <details key={game.id} open={game.id === 'pubg'} className="rounded-[20px] border border-black/[0.05] bg-white p-4 shadow-[0_1px_3px_rgba(0,0,0,0.04)]">
                    <summary className="cursor-pointer list-none font-display text-base font-bold text-[#1C1C1E] flex items-center justify-between gap-3">
                      <span>{game.name} <span className="text-xs font-normal text-[#8E8E93]">· {game.packs.length} paket</span></span>
                      <ChevronRight size={18} className="text-[#8E8E93] transition-transform open:rotate-90" />
                    </summary>
                    <div className="mt-4 grid grid-cols-1 md:grid-cols-2 gap-3">
                      {game.packs.map((pack) => {
                        const inputId = `price-${game.id}-${pack.id}`;
                        return (
                          <div key={pack.id} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-[#F2F2F7] px-3.5 py-3">
                            <label htmlFor={inputId} className="min-w-0 text-sm font-medium text-[#1C1C1E]">{pack.label}</label>
                            <div className="flex flex-wrap items-center justify-end gap-2 shrink-0">
                              <input
                                id={inputId}
                                type="number"
                                inputMode="numeric"
                                min={1}
                                max={100000000}
                                step={1}
                                value={priceDraft[game.id]?.[pack.id] ?? String(pack.priceUzs)}
                                onChange={(event) => setPriceDraft((current) => ({
                                  ...current,
                                  [game.id]: { ...current[game.id], [pack.id]: event.target.value },
                                }))}
                                className="w-32 min-h-[42px] rounded-xl border border-black/[0.08] bg-white px-3 text-right font-mono-num text-sm font-semibold text-[#1C1C1E] focus:outline-none focus:border-[var(--accent)]"
                              />
                              <span className="text-xs text-[#6C6C70]">so‘m</span>
                              <label className="ml-2 inline-flex min-h-10 items-center gap-2 rounded-xl bg-white px-2.5 text-xs font-semibold text-[#1C1C1E]">
                                <input
                                  type="checkbox"
                                  checked={!disabledPackIds.includes(`${game.id}:${pack.id}`)}
                                  onChange={() => setDisabledPackIds((current) => {
                                    const packKey = `${game.id}:${pack.id}`;
                                    return current.includes(packKey) ? current.filter((id) => id !== packKey) : [...current, packKey];
                                  })}
                                  aria-label={`${pack.label} do‘konda mavjud bo‘lsin`}
                                  className="h-4 w-4 accent-[var(--accent)]"
                                />
                                Sotuvda
                              </label>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </details>
                ))}
                <button
                  type="button"
                  disabled={savingPrices}
                  onClick={handleSavePrices}
                  className="min-h-[46px] px-5 rounded-full bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-50 text-white font-semibold text-sm inline-flex items-center gap-2 cursor-pointer"
                >
                  {savingPrices && <Loader2 size={15} className="animate-spin" />}
                  <span>Narxlarni saqlash</span>
                </button>
              </section>
            )}

            {activeTab === 'promos' && (
              <section className="admin-enter grid grid-cols-1 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] gap-4 items-start">
                <form
                  onSubmit={(event) => { event.preventDefault(); void handlePromoAction('save-promo-code'); }}
                  className="rounded-[22px] border border-black/[0.05] bg-white p-5 space-y-4 shadow-[0_1px_3px_rgba(0,0,0,0.04)]"
                >
                  <div className="flex items-center gap-2.5">
                    <div className="h-9 w-9 rounded-xl bg-[var(--accent)]/10 text-[var(--accent)] flex items-center justify-center"><Tag size={18} /></div>
                    <div>
                      <h2 className="font-display text-lg font-bold text-[#1C1C1E]">Promokod yaratish</h2>
                      <p className="text-xs text-[#6C6C70]">Hozirgi bazada chegirma 2% qilib belgilangan.</p>
                    </div>
                  </div>
                  <div>
                    <label htmlFor="promo-code-input" className="block text-xs font-medium text-[#6C6C70] mb-1.5">Promokod</label>
                    <input
                      id="promo-code-input"
                      value={promoCodeInput}
                      onChange={(event) => setPromoCodeInput(event.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, ''))}
                      placeholder="MASALAN: OLMOS2"
                      maxLength={32}
                      autoCapitalize="characters"
                      className="w-full min-h-[46px] rounded-[14px] border border-black/[0.08] bg-[#F2F2F7] px-3.5 font-mono-num text-sm text-[#1C1C1E] focus:outline-none focus:bg-white focus:border-[var(--accent)]"
                    />
                  </div>
                  <div>
                    <label htmlFor="promo-max-uses" className="block text-xs font-medium text-[#6C6C70] mb-1.5">Foydalanish limiti</label>
                    <input
                      id="promo-max-uses"
                      type="number"
                      min={1}
                      max={1000000}
                      step={1}
                      value={promoMaxUses}
                      onChange={(event) => setPromoMaxUses(event.target.value)}
                      className="w-full min-h-[46px] rounded-[14px] border border-black/[0.08] bg-[#F2F2F7] px-3.5 font-mono-num text-sm text-[#1C1C1E] focus:outline-none focus:bg-white focus:border-[var(--accent)]"
                    />
                  </div>
                  <button type="submit" disabled={busyPromoCode === 'new' || promoCodeInput.length < 3} className="min-h-[44px] px-5 rounded-full bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-50 text-white font-semibold text-sm inline-flex items-center gap-2 cursor-pointer">
                    {busyPromoCode === 'new' && <Loader2 size={15} className="animate-spin" />}
                    <span>Promokodni saqlash</span>
                  </button>
                </form>

                <div className="rounded-[22px] border border-black/[0.05] bg-white p-5 space-y-3 shadow-[0_1px_3px_rgba(0,0,0,0.04)]">
                  <div className="flex items-center justify-between gap-3">
                    <h2 className="font-display text-lg font-bold text-[#1C1C1E]">Mavjud promokodlar</h2>
                    <span className="rounded-full bg-[#F2F2F7] px-2.5 py-1 text-xs font-semibold text-[#6C6C70]">{dashboard.promoCodes?.length || 0}</span>
                  </div>
                  {(dashboard.promoCodes || []).length === 0 ? (
                    <p className="rounded-2xl border border-dashed border-black/10 bg-[#F8F9FC] p-6 text-center text-sm text-[#6C6C70]">Hozircha promokod yo‘q.</p>
                  ) : (
                    <div className="space-y-2.5">
                      {dashboard.promoCodes.map((promo) => (
                        <article key={promo.code} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-[#F2F2F7] p-3.5">
                          <div>
                            <p className="font-mono-num font-bold text-[#1C1C1E]">{promo.code} <span className="ml-1 rounded-full bg-white px-2 py-0.5 text-xs text-[var(--accent)]">-{promo.discountPercent}%</span></p>
                            <p className="mt-1 text-xs text-[#6C6C70]">Ishlatildi: {promo.usedCount} / {promo.maxUses}</p>
                          </div>
                          <div className="flex items-center gap-2">
                            <button type="button" disabled={busyPromoCode === promo.code} onClick={() => void handlePromoAction('toggle-promo-code', promo.code, !promo.enabled)} className={`min-h-[38px] px-3 rounded-full text-xs font-semibold cursor-pointer disabled:opacity-50 ${promo.enabled ? 'bg-[#34C759]/15 text-[#1F8B4D]' : 'bg-white text-[#6C6C70]'}`}>
                              {busyPromoCode === promo.code ? <Loader2 size={14} className="animate-spin" /> : promo.enabled ? 'Faol' : 'O‘chiq'}
                            </button>
                            <button type="button" aria-label={`${promo.code} promokodini o‘chirish`} disabled={busyPromoCode === promo.code} onClick={() => void handlePromoAction('delete-promo-code', promo.code)} className="min-h-[38px] min-w-[38px] rounded-full bg-[#FF3B30]/10 text-[#D70015] flex items-center justify-center cursor-pointer disabled:opacity-50">
                              <Trash2 size={14} />
                            </button>
                          </div>
                        </article>
                      ))}
                    </div>
                  )}
                </div>
              </section>
            )}

            {activeTab === 'rewards' && (
              <section className="admin-enter space-y-4">
                <div>
                  <h2 className="font-display text-2xl font-bold text-[#1C1C1E]">Mukofot rasmlari</h2>
                  <p className="mt-1 text-sm text-[#6C6C70]">Har bir mukofotga alohida rasm yuklang. Rasm foydalanuvchining mukofotlar oynasida ko‘rinadi.</p>
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {COIN_REWARDS.map((reward) => {
                    const mediaId = `reward:${reward.id}`;
                    const imageUrl = customMedia[mediaId];
                    const isBusy = busyMediaId === mediaId;
                    return (
                      <article key={reward.id} className="flex items-center gap-4 rounded-[20px] border border-black/[0.05] bg-white p-4 shadow-[0_1px_3px_rgba(0,0,0,0.04)]">
                        {imageUrl ? (
                          <img src={imageUrl} alt={`${reward.orderLabel} mukofoti`} className="h-20 w-20 shrink-0 rounded-2xl border border-black/10 object-cover" />
                        ) : (
                          <div className="flex h-20 w-20 shrink-0 items-center justify-center rounded-2xl border border-dashed border-black/15 bg-[#F8F9FC] text-[#8E8E93]" aria-hidden="true">
                            <ImagePlus size={24} />
                          </div>
                        )}
                        <div className="min-w-0 flex-1 space-y-2">
                          <div>
                            <h3 className="text-sm font-bold text-[#1C1C1E]">{reward.orderLabel}</h3>
                            <p className="mt-0.5 text-xs text-[#8E8E93]">{reward.coinCost} tanga</p>
                          </div>
                          <div className="flex flex-wrap gap-2">
                            <label className="inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-full bg-[var(--accent)] px-3 text-xs font-semibold text-white hover:bg-[var(--accent-hover)]">
                              {isBusy ? <Loader2 size={14} className="animate-spin" /> : <ImagePlus size={14} />}
                              {imageUrl ? 'Rasmni almashtirish' : 'Rasm yuklash'}
                              <input
                                type="file"
                                accept="image/jpeg,image/png,image/webp"
                                aria-label={`${reward.orderLabel} uchun rasm yuklash`}
                                className="sr-only"
                                disabled={isBusy}
                                onChange={(event) => { void handleMediaUpload(mediaId, event.target.files?.[0]); event.currentTarget.value = ''; }}
                              />
                            </label>
                            {imageUrl && (
                              <button
                                type="button"
                                disabled={isBusy}
                                aria-label={`${reward.orderLabel} rasmini olib tashlash`}
                                onClick={() => void handleMediaDelete(mediaId)}
                                className="min-h-10 rounded-full border border-black/10 px-3 text-xs font-semibold text-[#D70015] disabled:opacity-50"
                              >
                                Olib tashlash
                              </button>
                            )}
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
                <p className="text-xs text-[#8E8E93]">JPEG, PNG yoki WebP formatida, 4 MB gacha.</p>
              </section>
            )}

            {/* TAB 3: OBLOJKA VA RASMLAR (O'yinlar + Barcha UC/Olmos paketlari) */}
            {activeTab === 'covers' && (
              <div className="space-y-6">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div>
                    <h2 className="font-display text-2xl font-bold text-[#1C1C1E]">Oblojkalar va Paket rasmlari</h2>
                    <p className="mt-1 text-sm text-[#6C6C70]">
                      O‘yinlar, Telegram/SMM xizmatlari hamda barcha UC / Olmos paketlariga alohida rasm yuklang.
                    </p>
                  </div>

                  {/* iOS Segmented Scope Switcher */}
                  <div className="inline-flex items-center gap-1 p-1 rounded-2xl bg-[#E5E5EA]/90 self-start">
                    <button
                      type="button"
                      onClick={() => setCoverScope('services')}
                      className={`min-h-[38px] px-4 rounded-xl text-xs font-semibold whitespace-nowrap cursor-pointer transition-all ${
                        coverScope === 'services'
                          ? 'bg-white text-[#1C1C1E] shadow-xs'
                          : 'text-[#6C6C70] hover:text-[#1C1C1E]'
                      }`}
                    >
                      O‘yinlar va xizmatlar ({games.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setCoverScope('packs');
                        setSelectedCoverGameId('all');
                      }}
                      className={`min-h-[38px] px-4 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-all ${
                        coverScope === 'packs' && selectedCoverGameId !== 'tg-gifts'
                          ? 'bg-white text-[var(--accent)] shadow-xs'
                          : 'text-[#6C6C70] hover:text-[#1C1C1E]'
                      }`}
                    >
                      <Layers size={14} />
                      <span>Barcha paket rasmlari</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setCoverScope('packs');
                        setSelectedCoverGameId('tg-gifts');
                      }}
                      aria-pressed={coverScope === 'packs' && selectedCoverGameId === 'tg-gifts'}
                      className={`min-h-[38px] px-4 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-all ${
                        coverScope === 'packs' && selectedCoverGameId === 'tg-gifts'
                          ? 'bg-white text-[var(--accent)] shadow-xs'
                          : 'text-[#6C6C70] hover:text-[#1C1C1E]'
                      }`}
                    >
                      <Gift size={14} />
                      <span>Sovg‘a rasmlari ({games.find((game) => game.id === 'tg-gifts')?.packs.length || 0})</span>
                    </button>
                  </div>
                </div>

                {coverScope === 'services' ? (
                  <div className="space-y-6">
                    {coverSections.map((section) => (
                      <section key={section.title} className="space-y-3">
                        <h3 className="font-display text-sm font-semibold uppercase tracking-wider text-[#8E8E93] px-1">
                          {section.title}
                        </h3>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          {section.items.map((game) => {
                            const coverUrl = customMedia[game.id];
                            const isBusy = busyMediaId === game.id;
                            return (
                              <div
                                key={game.id}
                                className="rounded-[18px] border border-black/[0.05] bg-white p-4 flex items-center justify-between gap-3 shadow-[0_1px_2px_rgba(0,0,0,0.03)]"
                              >
                                <div className="flex items-center gap-3 min-w-0">
                                  <GameEmblem gameId={game.id} name={game.name} coverUrl={coverUrl} size="md" />
                                  <div className="min-w-0">
                                    <p className="font-display text-sm font-bold text-[#1C1C1E] truncate">
                                      {game.name}
                                    </p>
                                    <p className="text-xs text-[#6C6C70] truncate">
                                      {t.gameSubtitles[game.id] || game.subtitle}
                                    </p>
                                  </div>
                                </div>

                                <div className="flex items-center gap-1.5 shrink-0">
                                  <input
                                    ref={(el) => {
                                      coverInputsRef.current[game.id] = el;
                                    }}
                                    type="file"
                                    accept="image/jpeg,image/png,image/webp"
                                    aria-label={`${t.adminUploadBtn}: ${game.name}`}
                                    onChange={(e) => {
                                      handleMediaUpload(game.id, e.target.files?.[0], false);
                                      e.target.value = '';
                                    }}
                                    className="sr-only"
                                  />
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => coverInputsRef.current[game.id]?.click()}
                                    className="min-h-[38px] px-3.5 rounded-full bg-[#F2F2F7] hover:bg-[#E5E5EA] text-xs font-semibold text-[var(--accent)] inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-50"
                                  >
                                    {isBusy ? <Loader2 size={14} className="animate-spin" /> : <ImagePlus size={14} />}
                                    <span>{coverUrl ? t.adminChangeBtn : t.adminUploadBtn}</span>
                                  </button>

                                  {coverUrl && (
                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      aria-label={`${t.adminDeleteBtn}: ${game.name}`}
                                      onClick={() => handleMediaDelete(game.id, false)}
                                      className="min-h-[38px] min-w-[38px] rounded-full bg-[#FF3B30]/10 hover:bg-[#FF3B30]/20 text-[#D70015] flex items-center justify-center cursor-pointer disabled:opacity-50"
                                    >
                                      <Trash2 size={14} />
                                    </button>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </section>
                    ))}
                  </div>
                ) : (
                  <div className="space-y-5">
                    {/* Game filter pills for UC / Olmos / Stars / SMM pack images */}
                    <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                      <button
                        type="button"
                        onClick={() => setSelectedCoverGameId('all')}
                        className={`min-h-[36px] px-3.5 rounded-full text-xs font-semibold whitespace-nowrap cursor-pointer transition-all ${
                          selectedCoverGameId === 'all'
                            ? 'bg-[var(--accent)] text-white shadow-xs'
                            : 'bg-white text-[#6C6C70] border border-black/[0.06] hover:text-[#1C1C1E]'
                        }`}
                      >
                        Barchasi ({games.reduce((acc, g) => acc + g.packs.length, 0)})
                      </button>
                      {games.map((g) => (
                        <button
                          key={g.id}
                          type="button"
                          onClick={() => setSelectedCoverGameId(g.id)}
                          className={`min-h-[36px] px-3.5 rounded-full text-xs font-semibold whitespace-nowrap cursor-pointer transition-all ${
                            selectedCoverGameId === g.id
                              ? 'bg-[var(--accent)] text-white shadow-xs'
                              : 'bg-white text-[#6C6C70] border border-black/[0.06] hover:text-[#1C1C1E]'
                          }`}
                        >
                          {g.name} ({g.packs.length})
                        </button>
                      ))}
                    </div>

                    {visiblePackGroups.map((game) => (
                      <section key={game.id} className="space-y-2.5">
                        <div className="flex items-center gap-2 px-1">
                          <GameEmblem gameId={game.id} name={game.name} coverUrl={customMedia[game.id]} size="sm" />
                          <h3 className="font-display text-base font-bold text-[#1C1C1E]">{game.name}</h3>
                          <ChevronRight size={14} className="text-[#8E8E93]" />
                          <span className="text-xs text-[#6C6C70]">{game.packs.length} ta paket</span>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                          {game.packs.map((pack) => {
                            const packKey = `pack:${pack.id}`;
                            const packCover = customMedia[packKey];
                            const isBusy = busyMediaId === packKey;
                            return (
                              <div
                                key={packKey}
                                className="rounded-[18px] border border-black/[0.05] bg-white p-3.5 flex items-center justify-between gap-3 shadow-[0_1px_2px_rgba(0,0,0,0.03)]"
                              >
                                <div className="flex items-center gap-3 min-w-0">
                                  {packCover ? (
                                    <img
                                      src={packCover}
                                      alt={pack.label}
                                      referrerPolicy="no-referrer"
                                      className="h-11 w-11 rounded-xl object-cover border border-black/[0.06] shrink-0"
                                    />
                                  ) : (
                                    <GameEmblem
                                      gameId={game.id}
                                      name={pack.label}
                                      coverUrl={customMedia[game.id]}
                                      size="md"
                                    />
                                  )}
                                  <div className="min-w-0">
                                    <p className="font-display text-sm font-bold text-[#1C1C1E] truncate">
                                      {pack.label}
                                    </p>
                                    <p className="font-mono-num text-xs text-[var(--accent)] font-semibold">
                                      {formatUzs(pack.priceUzs, t.uzs)}
                                    </p>
                                  </div>
                                </div>

                                <div className="flex items-center gap-1.5 shrink-0">
                                  <input
                                    ref={(el) => {
                                      coverInputsRef.current[packKey] = el;
                                    }}
                                    type="file"
                                    accept="image/jpeg,image/png,image/webp"
                                    aria-label={`Rasm yuklash: ${pack.label}`}
                                    onChange={(e) => {
                                      handleMediaUpload(packKey, e.target.files?.[0], false);
                                      e.target.value = '';
                                    }}
                                    className="sr-only"
                                  />
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => coverInputsRef.current[packKey]?.click()}
                                    className="min-h-[36px] px-3 rounded-full bg-[#F2F2F7] hover:bg-[#E5E5EA] text-xs font-semibold text-[var(--accent)] inline-flex items-center gap-1 whitespace-nowrap cursor-pointer disabled:opacity-50"
                                  >
                                    {isBusy ? <Loader2 size={13} className="animate-spin" /> : <ImagePlus size={13} />}
                                    <span>{packCover ? 'Almashtir' : 'Yuklash'}</span>
                                  </button>

                                  {packCover && (
                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      aria-label={`Rasm o‘chirish: ${pack.label}`}
                                      onClick={() => handleMediaDelete(packKey, false)}
                                      className="min-h-[36px] min-w-[36px] rounded-full bg-[#FF3B30]/10 hover:bg-[#FF3B30]/20 text-[#D70015] flex items-center justify-center cursor-pointer disabled:opacity-50"
                                    >
                                      <Trash2 size={13} />
                                    </button>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </section>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* TAB 4: BANNERLAR */}
            {activeTab === 'banners' && (
              <div className="space-y-6">
                <div>
                  <h2 className="font-display text-2xl font-bold text-[#1C1C1E]">Bosh sahifa bannerlari</h2>
                  <p className="mt-1 text-sm text-[#6C6C70]">
                    Asosiy sahifadagi 3 ta slayd bannerga oblojka yuklang yoki almashtiring (tavsiya: 16:9).
                  </p>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                  {t.banners.map((slide, idx) => {
                    const bannerId = `banner-${idx + 1}`;
                    const customSrc = customMedia[bannerId];
                    const previewSrc = customSrc || BANNER_IMAGES[idx] || BANNER_IMAGES[0];
                    const isBusy = busyMediaId === bannerId;

                    return (
                      <div
                        key={bannerId}
                        className="rounded-[22px] border border-black/[0.05] bg-white overflow-hidden flex flex-col shadow-[0_2px_8px_rgba(0,0,0,0.04)]"
                      >
                        <div className="relative aspect-video bg-[#1C1C1E] overflow-hidden">
                          <img
                            src={previewSrc}
                            alt={slide.title}
                            referrerPolicy="no-referrer"
                            className="h-full w-full object-cover"
                          />
                          <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/20 to-transparent" />
                          <div className="absolute bottom-3 left-3.5 right-3.5 text-white">
                            <p className="text-[11px] font-semibold text-[#60A5FA]">
                              Banner {idx + 1} · {customSrc ? 'Maxsus oblojka' : 'Standart rasm'}
                            </p>
                            <p className="font-display text-sm font-bold line-clamp-1">{slide.title}</p>
                          </div>
                        </div>

                        <div className="p-4 flex-1 flex flex-col justify-between gap-4">
                          <p className="text-xs text-[#6C6C70]">{slide.desc}</p>

                          <div className="flex items-center gap-2">
                            <input
                              ref={(el) => {
                                bannerInputsRef.current[bannerId] = el;
                              }}
                              type="file"
                              accept="image/jpeg,image/png,image/webp"
                              aria-label={`Banner ${idx + 1} yuklash`}
                              onChange={(e) => {
                                handleMediaUpload(bannerId, e.target.files?.[0], true);
                                e.target.value = '';
                              }}
                              className="sr-only"
                            />
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => bannerInputsRef.current[bannerId]?.click()}
                              className="flex-1 min-h-[42px] px-4 rounded-full bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-50"
                            >
                              {isBusy ? <Loader2 size={14} className="animate-spin" /> : <ImagePlus size={14} />}
                              <span>{customSrc ? 'Oblojkani almashtirish' : 'Oblojka yuklash'}</span>
                            </button>

                            {customSrc && (
                              <button
                                type="button"
                                disabled={isBusy}
                                aria-label={`Banner ${idx + 1} o‘chirish`}
                                onClick={() => handleMediaDelete(bannerId, true)}
                                className="min-h-[42px] px-3.5 rounded-full bg-[#FF3B30]/12 hover:bg-[#FF3B30]/20 text-[#D70015] text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap cursor-pointer disabled:opacity-50"
                              >
                                <Trash2 size={14} />
                                <span>O‘chirish</span>
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* TAB 5: XABAR */}
            {activeTab === 'message' && (
              <form
                onSubmit={handleSendMessage}
                className="grid max-w-none grid-cols-1 gap-5 items-start xl:grid-cols-[minmax(0,1.1fr)_minmax(360px,0.9fr)]"
              >
                <div className="space-y-5">
                  <div>
                    <h2 className="font-display text-2xl font-bold text-[#1C1C1E]">Telegram xabarlar</h2>
                    <p className="mt-1 text-sm text-[#6C6C70]">
                      Olmos Pay boti orqali admin, aniq mijoz yoki barcha Telegram mijozlariga xabar yuboring.
                    </p>
                  </div>

                  {!dashboard.bot.connected && (
                    <div role="status" className="flex items-start gap-2.5 rounded-2xl border border-[#FF3B30]/25 bg-[#FF3B30]/8 px-4 py-3 text-sm text-[#D70015]">
                      <AlertCircle size={18} className="mt-0.5 shrink-0" />
                      <span>{dashboard.bot.error || 'Telegram bot ulanmagan. Token va bot holatini tekshiring.'}</span>
                    </div>
                  )}

                  <div className="rounded-[22px] border border-black/[0.05] bg-white p-5 space-y-4 shadow-[0_1px_3px_rgba(0,0,0,0.04)]">
                    <div className="space-y-2">
                      <span className="block text-xs font-medium text-[#6C6C70]">Qabul qiluvchi</span>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5 p-1 rounded-2xl bg-[#E5E5EA]/85">
                        {(
                          [
                            ['admin', 'Admin (Test)'],
                            ['broadcast', 'Barcha mijozlar'],
                            ['custom', 'Aniq Chat ID'],
                          ] as const
                        ).map(([mode, label]) => (
                          <button
                            key={mode}
                            type="button"
                            onClick={() => {
                              setMsgTarget(mode);
                              setBroadcastConfirmed(false);
                            }}
                            aria-pressed={msgTarget === mode}
                            className={`min-h-[44px] px-3 rounded-xl text-xs font-semibold cursor-pointer transition-all ${
                              msgTarget === mode
                                ? 'bg-white text-[var(--accent)] shadow-xs'
                                : 'text-[#6C6C70] hover:text-[#1C1C1E]'
                            }`}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    </div>

                    {msgTarget === 'broadcast' && (
                      <div className="space-y-3 rounded-2xl border border-[var(--accent)]/15 bg-[var(--accent)]/[0.04] p-4">
                        <div className="flex items-center gap-3">
                          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--accent)]/10 text-[var(--accent)]">
                            <Users size={19} />
                          </div>
                          <div>
                            <p className="text-sm font-bold text-[#1C1C1E]">{dashboard.stats.uniqueCustomers} ta bot foydalanuvchisi</p>
                            <p className="text-xs text-[#6C6C70]">Xabar /start bosgan yoki buyurtma qilgan foydalanuvchilarga yuboriladi.</p>
                          </div>
                        </div>
                        <label className="flex items-start gap-2.5 text-sm text-[#1C1C1E]">
                          <input
                            type="checkbox"
                            checked={broadcastConfirmed}
                            onChange={(event) => setBroadcastConfirmed(event.target.checked)}
                            className="mt-0.5 h-4 w-4 accent-[var(--accent)]"
                          />
                          <span>Barcha mijozlarga yuborishni tasdiqlayman.</span>
                        </label>
                      </div>
                    )}

                    {msgTarget === 'custom' && (
                      <div>
                        <label htmlFor="custom-chat-id" className="block text-xs font-medium text-[#6C6C70] mb-1.5">
                          Telegram Chat ID
                        </label>
                        <input
                          id="custom-chat-id"
                          type="text"
                          value={customChatId}
                          onChange={(e) => setCustomChatId(e.target.value)}
                          placeholder="Masalan: 123456789"
                          className="w-full min-h-[48px] rounded-[14px] border border-black/[0.08] bg-[#F2F2F7] px-3.5 text-sm font-mono-num text-[#1C1C1E] focus:outline-none focus:bg-white focus:border-[var(--accent)]"
                        />
                      </div>
                    )}

                    <div>
                      <label htmlFor="admin-msg-text" className="block text-xs font-medium text-[#6C6C70] mb-1.5">
                        Xabar matni
                      </label>
                      <textarea
                        id="admin-msg-text"
                        rows={7}
                        maxLength={3500}
                        value={msgText}
                        onChange={(e) => setMsgText(e.target.value)}
                        placeholder="Aksiya yoki muhim xabar matnini yozing..."
                        className="w-full min-h-[190px] rounded-[16px] border border-black/[0.08] bg-[#F2F2F7] p-3.5 text-sm text-[#1C1C1E] focus:outline-none focus:bg-white focus:border-[var(--accent)]"
                      />
                      <p className="mt-1.5 text-right text-xs text-[#8E8E93]">{msgText.length}/3500</p>
                    </div>

                    <button
                      type="submit"
                      disabled={sendingMsg || !msgText.trim() || !dashboard.bot.connected || (msgTarget === 'broadcast' && !broadcastConfirmed)}
                      className="min-h-[48px] w-full sm:w-auto px-6 rounded-full bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-50 text-white font-semibold text-sm inline-flex items-center justify-center gap-2 cursor-pointer shadow-sm"
                    >
                      {sendingMsg ? <Loader2 size={16} className="animate-spin" /> : <Send size={16} />}
                      <span>{sendingMsg ? 'Yuborilmoqda...' : 'Xabarni yuborish'}</span>
                    </button>
                  </div>
                </div>

                <aside aria-labelledby="message-history-title" className="rounded-[22px] border border-black/[0.05] bg-white p-5 shadow-[0_1px_3px_rgba(0,0,0,0.04)]">
                  <div className="mb-4 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5">
                      <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--accent)]/10 text-[var(--accent)]">
                        <Clock3 size={19} />
                      </div>
                      <div>
                        <h3 id="message-history-title" className="font-display text-lg font-bold text-[#1C1C1E]">Xabarlar tarixi</h3>
                        <p className="text-xs text-[#6C6C70]">So‘nggi yuborishlar va natijalar</p>
                      </div>
                    </div>
                    <span className="rounded-full bg-[#F2F2F7] px-2.5 py-1 text-xs font-semibold text-[#6C6C70]">
                      {(dashboard.messageLogs || []).length}
                    </span>
                  </div>

                  <div className="max-h-[720px] min-h-[420px] space-y-3 overflow-y-auto pr-1 sm:min-h-[520px]">
                    {(dashboard.messageLogs || []).length === 0 ? (
                      <div className="flex min-h-[400px] flex-col items-center justify-center rounded-2xl border border-dashed border-black/10 bg-[#F8F9FC] px-6 text-center">
                        <Send size={24} className="text-[#8E8E93]" />
                        <p className="mt-3 text-sm font-semibold text-[#1C1C1E]">Hali xabar yuborilmagan</p>
                        <p className="mt-1 text-xs text-[#6C6C70]">Yuborilgan xabarlar natijasi shu yerda saqlanadi.</p>
                      </div>
                    ) : (
                      (dashboard.messageLogs || []).map((log) => (
                        <article key={log.id} className="rounded-2xl border border-black/[0.06] bg-[#F8F9FC] p-4">
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0">
                              <p className="text-sm font-bold text-[#1C1C1E]">
                                {log.target === 'broadcast' ? 'Barcha mijozlar' : log.target === 'custom' ? 'Aniq mijoz' : 'Admin (test)'}
                              </p>
                              <p className="mt-0.5 text-[11px] text-[#8E8E93]">{new Date(log.createdAt).toLocaleString('uz-UZ')}</p>
                            </div>
                            <span className={`shrink-0 rounded-full px-2.5 py-1 text-[10px] font-bold ${log.status === 'sent' ? 'bg-[#34C759]/14 text-[#1F8B4D]' : log.status === 'partial' ? 'bg-[#FF9500]/14 text-[#A65F00]' : 'bg-[#FF3B30]/12 text-[#D70015]'}`}>
                              {log.status === 'sent' ? 'Yuborildi' : log.status === 'partial' ? 'Qisman' : 'Xato'}
                            </span>
                          </div>
                          <p className="mt-3 whitespace-pre-wrap break-words text-sm text-[#3A3A3C]">{log.preview}</p>
                          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-black/[0.06] pt-3 text-xs text-[#6C6C70]">
                            <span>Yuborildi: <strong className="text-[#1F8B4D]">{log.sentCount}</strong></span>
                            <span>Yetkazilmadi: <strong className="text-[#D70015]">{log.failedCount}</strong></span>
                            <span>Jami: <strong className="text-[#1C1C1E]">{log.totalTargets}</strong></span>
                          </div>
                        </article>
                      ))
                    )}
                  </div>
                </aside>
              </form>
            )}

            {/* TAB 6: SOZLAMALAR */}
            {activeTab === 'settings' && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
                <form
                  onSubmit={handleSaveCard}
                  className="rounded-[22px] border border-black/[0.05] bg-white p-5 space-y-4 shadow-[0_1px_3px_rgba(0,0,0,0.04)]"
                >
                  <div className="flex items-center gap-2.5">
                    <div className="h-9 w-9 rounded-xl bg-[var(--accent)]/10 text-[var(--accent)] flex items-center justify-center">
                      <CreditCard size={18} />
                    </div>
                    <h2 className="font-display text-lg font-bold text-[#1C1C1E]">To‘lov kartasi sozlamalari</h2>
                  </div>

                  <div>
                    <label htmlFor="card-num-input" className="block text-xs font-medium text-[#6C6C70] mb-1.5">
                      Karta raqami (16 ta raqam)
                    </label>
                    <input
                      id="card-num-input"
                      type="text"
                      inputMode="numeric"
                      autoComplete="cc-number"
                      maxLength={24}
                      value={cardNumber}
                      onChange={(e) => setCardNumber(e.target.value)}
                      placeholder="4916 9903 5856 6955"
                      className="w-full min-h-[48px] rounded-[14px] border border-black/[0.08] bg-[#F2F2F7] px-3.5 text-base font-mono-num text-[#1C1C1E] focus:outline-none focus:bg-white focus:border-[var(--accent)]"
                    />
                    <p className="mt-2 text-xs text-[#6C6C70]">Saqlangandan so‘ng karta raqami mijozlarning to‘lov oynasida avtomatik ko‘rinadi.</p>
                  </div>

                  <div>
                    <label htmlFor="card-holder-input" className="block text-xs font-medium text-[#6C6C70] mb-1.5">
                      Karta egasi
                    </label>
                    <input
                      id="card-holder-input"
                      type="text"
                      value={cardHolder}
                      onChange={(e) => setCardHolder(e.target.value)}
                      placeholder="OLMOS PAY"
                      className="w-full min-h-[44px] rounded-[14px] border border-black/[0.08] bg-[#F2F2F7] px-3.5 text-sm text-[#1C1C1E] focus:outline-none focus:bg-white focus:border-[var(--accent)]"
                    />
                  </div>

                  <div>
                    <label htmlFor="card-bank-input" className="block text-xs font-medium text-[#6C6C70] mb-1.5">
                      Bank / To‘lov tizimi
                    </label>
                    <input
                      id="card-bank-input"
                      type="text"
                      value={cardBank}
                      onChange={(e) => setCardBank(e.target.value)}
                      placeholder="Humo / Uzcard"
                      className="w-full min-h-[44px] rounded-[14px] border border-black/[0.08] bg-[#F2F2F7] px-3.5 text-sm text-[#1C1C1E] focus:outline-none focus:bg-white focus:border-[var(--accent)]"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={savingCard}
                    className="min-h-[44px] px-5 rounded-full bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-50 text-white font-semibold text-sm inline-flex items-center gap-2 cursor-pointer"
                  >
                    {savingCard && <Loader2 size={15} className="animate-spin" />}
                    <span>Kartani saqlash</span>
                  </button>
                </form>

                <div className="rounded-[22px] border border-black/[0.05] bg-white p-5 space-y-4 shadow-[0_1px_3px_rgba(0,0,0,0.04)]">
                  <div className="flex items-center gap-2.5">
                    <div className="h-9 w-9 rounded-xl bg-[#34C759]/12 text-[#1F8B4D] flex items-center justify-center">
                      <KeyRound size={18} />
                    </div>
                    <h2 className="font-display text-lg font-bold text-[#1C1C1E]">Kirish va tezkor klavish</h2>
                  </div>

                  <div className="text-sm space-y-2 text-[#6C6C70]">
                    <p>
                      Faol kirish usuli:{' '}
                      <span className="font-mono-num font-semibold text-[#1C1C1E]">{dashboard.authMode}</span>
                    </p>
                    <p>
                      Admin panel Mini App foydalanuvchilariga ko‘rinmaydi — brauzerda{' '}
                      <span className="font-mono-num font-semibold text-[var(--accent)]">Ctrl + X</span> bosilganda,{' '}
                      <span className="font-mono-num">/panel</span> manzilida yoki botda{' '}
                      <span className="font-mono-num">/panel</span> yozilganda ochiladi.
                    </p>
                  </div>

                  <form onSubmit={handleKeySubmit} className="space-y-3 pt-3 border-t border-black/[0.06]">
                    <label htmlFor="settings-admin-key" className="block text-xs font-medium text-[#6C6C70]">
                      ADMIN_PANEL_KEY bilan kirish
                    </label>
                    <input
                      id="settings-admin-key"
                      type="password"
                      value={keyInput}
                      onChange={(e) => setKeyInput(e.target.value)}
                      placeholder="Vercel ADMIN_PANEL_KEY"
                      className="w-full min-h-[44px] rounded-[14px] border border-black/[0.08] bg-[#F2F2F7] px-3.5 text-sm font-mono-num text-[#1C1C1E] focus:outline-none focus:bg-white focus:border-[var(--accent)]"
                    />
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="submit"
                        className="min-h-[42px] px-4 rounded-full bg-[#F2F2F7] hover:bg-[#E5E5EA] text-xs font-semibold text-[#1C1C1E] cursor-pointer"
                      >
                        Kalit bilan kirish
                      </button>
                      <button
                        type="button"
                        onClick={handleSignOut}
                        className="min-h-[42px] px-4 rounded-full bg-[#FF3B30]/12 hover:bg-[#FF3B30]/20 text-[#D70015] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <LogOut size={14} />
                        <span>Sessiyani yopish</span>
                      </button>
                    </div>
                  </form>
                </div>

                <form onSubmit={handleSaveShopSettings} className="rounded-[22px] border border-black/[0.05] bg-white p-5 space-y-4 lg:col-span-2 shadow-[0_1px_3px_rgba(0,0,0,0.04)]">
                  <div className="flex items-center gap-2.5">
                    <div className="h-9 w-9 rounded-xl bg-[var(--accent)]/10 text-[var(--accent)] flex items-center justify-center"><Bot size={18} /></div>
                    <div>
                      <h2 className="font-display text-lg font-bold text-[#1C1C1E]">Telegram kanal sozlamalari</h2>
                      <p className="text-xs text-[#6C6C70]">Bot kanalga admin qilib qo‘shilgan bo‘lishi kerak.</p>
                    </div>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="proof-channel-id" className="block text-xs font-medium text-[#6C6C70] mb-1.5">Bajarilgan buyurtmalar uchun isbot kanali ID yoki @username</label>
                      <input id="proof-channel-id" value={proofChannelId} onChange={(event) => setProofChannelId(event.target.value)} placeholder="@isbot_kanali yoki -1001234567890" className="w-full min-h-[44px] rounded-[14px] border border-black/[0.08] bg-[#F2F2F7] px-3.5 font-mono-num text-sm text-[#1C1C1E] focus:outline-none focus:bg-white focus:border-[var(--accent)]" />
                    </div>
                    <div>
                      <label htmlFor="admin-contact-link" className="block text-xs font-medium text-[#6C6C70] mb-1.5">Mijozlar uchun admin Telegram kontakt</label>
                      <input id="admin-contact-link" type="text" value={adminContactLink} onChange={(event) => setAdminContactLink(event.target.value)} placeholder="@admin yoki https://t.me/admin" className="w-full min-h-[44px] rounded-[14px] border border-black/[0.08] bg-[#F2F2F7] px-3.5 font-mono-num text-sm text-[#1C1C1E] focus:outline-none focus:bg-white focus:border-[var(--accent)]" />
                    </div>
                  </div>
                  <p className="text-xs text-[#6C6C70]">Isbot yuborish uchun botni isbot kanaliga admin qilib, xabar yuborish huquqini bering. Admin Telegram kontaktini kiritsangiz, do‘kon pastida mijozlarga “Adminga yozish” tugmasi ko‘rinadi.</p>
                  <button type="submit" disabled={savingShopSettings} className="min-h-[44px] px-5 rounded-full bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-50 text-white font-semibold text-sm inline-flex items-center gap-2 cursor-pointer">
                    {savingShopSettings && <Loader2 size={15} className="animate-spin" />}
                    <span>Kanal sozlamalarini saqlash</span>
                  </button>
                </form>

                <div className="rounded-[22px] border border-black/[0.05] bg-white p-5 space-y-4 lg:col-span-2 shadow-[0_1px_3px_rgba(0,0,0,0.04)]">
                  <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2.5">
                        <Download size={18} className="text-[var(--accent)]" />
                        <h2 className="font-display text-lg font-bold text-[#1C1C1E]">
                          Sayt va Mini App kodi (.zip)
                        </h2>
                      </div>
                      <p className="text-sm text-[#6C6C70]">
                        Butun loyiha kodi (<span className="font-mono-num">olmos-pay-sayt.zip</span>) bitta arxivda yuklab olinadi. To‘lov cheklari “Buyurtmalar” bo‘limida saqlanadi va bot ulangan bo‘lsa, adminning shaxsiy Telegram chatiga ham yuboriladi — alohida bot hostingi yoki bot arxivi kerak emas. Maxfiy kalitlar panelda yoki kod arxivida saqlanmaydi.
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleDownloadZip('site')}
                        disabled={Boolean(downloadingPart)}
                        className="min-h-[44px] px-5 rounded-full bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-50 text-white font-semibold text-xs sm:text-sm inline-flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer shadow-sm"
                      >
                        {downloadingPart === 'site' ? <Loader2 size={15} className="animate-spin" /> : <Download size={15} />}
                        <span>Sayt kodi (.zip)</span>
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </main>

      {receiptDialog && createPortal((() => {
        const ord = receiptDialog.order;
        const isBusy = busyOrderRef === ord.ref;
        const canApprove = ord.status === 'pending' || ord.status === 'manual_pending';
        const canFinishOrReject = canApprove || ord.status === 'processing';
        return (
          <div
            className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-3 sm:items-center sm:p-6"
            role="presentation"
            onClick={() => setReceiptDialog(null)}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="receipt-dialog-title"
              className="flex max-h-[92vh] w-full max-w-lg flex-col overflow-hidden rounded-[24px] bg-white shadow-2xl"
              onClick={(event) => event.stopPropagation()}
            >
              <div className="flex items-start justify-between gap-3 border-b border-black/[0.06] px-5 py-4">
                <div className="min-w-0">
                  <h3 id="receipt-dialog-title" className="font-display text-base font-bold text-[#1C1C1E]">
                    To‘lov cheki
                  </h3>
                  <p className="font-mono-num text-xs text-[#6C6C70]">
                    {ord.ref} · {formatUzs(ord.priceUzs, t.uzs)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setReceiptDialog(null)}
                  aria-label="Chek oynasini yopish"
                  className="min-h-[40px] min-w-[40px] shrink-0 rounded-full bg-[#F2F2F7] hover:bg-[#E5E5EA] flex items-center justify-center text-[#1C1C1E] cursor-pointer"
                >
                  <X size={18} />
                </button>
              </div>

              <div className="space-y-3 overflow-y-auto px-5 py-4">
                <div className="space-y-1 rounded-[18px] bg-[#F2F2F7] p-3.5 text-xs text-[#3A3A3C]">
                  <p>
                    <span className="text-[#8E8E93]">Xizmat:</span> {ord.gameName} · {ord.packLabel}
                  </p>
                  <p>
                    <span className="text-[#8E8E93]">Qabul qiluvchi:</span> {ord.playerDisplay}
                    {ord.server ? ` (${ord.server})` : ''}
                  </p>
                  <p>
                    <span className="text-[#8E8E93]">Mijoz:</span>{' '}
                    {ord.tgUserId
                      ? `${ord.tgFirstName || 'Telegram foydalanuvchisi'}${ord.tgUsername ? ` (@${ord.tgUsername})` : ''} · ID ${ord.tgUserId}`
                      : 'veb-brauzer (Telegram hisobi yo‘q)'}
                  </p>
                  <p className="pt-1 font-semibold text-[#1C1C1E]">
                    Kartaga aynan {formatUzs(ord.priceUzs, t.uzs)} tushganini tekshirib, keyin tasdiqlang.
                  </p>
                </div>
                <div className="overflow-hidden rounded-[18px] border border-black/[0.08] bg-[#F2F2F7]">
                  <img
                    src={receiptDialog.dataUrl}
                    alt={`${ord.ref} buyurtma uchun to‘lov cheki`}
                    className="mx-auto max-h-[52vh] w-full object-contain"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 border-t border-black/[0.06] px-5 py-4">
                {canApprove && (
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void runOrderAction(ord.ref, 'approve-order')}
                    className="min-h-[44px] px-5 rounded-full bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-50"
                  >
                    {isBusy ? <Loader2 size={14} className="animate-spin" /> : <Zap size={14} />}
                    <span>{ord.mapped ? 'Tasdiqlash (Sora)' : 'Qo‘lda navbat'}</span>
                  </button>
                )}
                {canFinishOrReject && (
                  <>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void runOrderAction(ord.ref, 'manual-done')}
                      className="min-h-[44px] px-4 rounded-full bg-[#34C759]/14 hover:bg-[#34C759]/22 text-[#1F8B4D] text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-50"
                    >
                      <Check size={14} />
                      <span>Qo‘lda bajarildi</span>
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void runOrderAction(ord.ref, 'reject-order')}
                      className="min-h-[44px] px-4 rounded-full bg-[#FF3B30]/12 hover:bg-[#FF3B30]/20 text-[#D70015] text-xs font-semibold whitespace-nowrap cursor-pointer disabled:opacity-50"
                    >
                      Rad etish
                    </button>
                  </>
                )}
                {!canFinishOrReject && (
                  <p className="text-xs text-[#6C6C70]">
                    Buyurtma yakunlangan — chek faqat ma’lumot uchun saqlanadi.
                  </p>
                )}
              </div>
            </div>
          </div>
        );
      })(), document.body)}
    </div>
  );
}
