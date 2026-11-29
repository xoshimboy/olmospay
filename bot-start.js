const LANGUAGES = [
  { code: 'uz', text: '🇺🇿 UZ' },
  { code: 'ru', text: '🇷🇺 RU' },
  { code: 'en', text: '🇺🇸 EN' },
  { code: 'tj', text: '🇹🇯 TJ' },
];

const COPY = {
  uz: {
    welcome: (name) => `👋 <b>Xush kelibsiz, ${name}!</b> 🛡️\n\n<b>Olmos Pay</b> — o‘yin valyutalari, Telegram xizmatlari va SMM uchun ishonchli do‘kon.\n\n⚡ Eng arzon · Tez · Xavfsiz`,
    openStore: '🛍 Do‘konni ochish',
    channel: '📣 Kanal / Log',
    help: '🆘 Yordam',
    back: '🏠 Bosh menyu',
    helpMessage: '<b>Yordam</b>\n\nDo‘kon yoki buyurtma bo‘yicha savolingiz bo‘lsa, admin bilan bog‘laning yoki do‘konni oching.',
    languageChanged: 'Til o‘zgartirildi',
  },
  ru: {
    welcome: (name) => `👋 <b>Добро пожаловать, ${name}!</b> 🛡️\n\n<b>Olmos Pay</b> — магазин игровой валюты, Telegram-сервисов и SMM.\n\n⚡ Выгодно · Быстро · Безопасно`,
    openStore: '🛍 Открыть магазин',
    channel: '📣 Канал / логи',
    help: '🆘 Помощь',
    back: '🏠 Главное меню',
    helpMessage: '<b>Помощь</b>\n\nЕсли у вас есть вопрос о магазине или заказе, свяжитесь с администратором или откройте магазин.',
    languageChanged: 'Язык изменён',
  },
  en: {
    welcome: (name) => `👋 <b>Welcome, ${name}!</b> 🛡️\n\n<b>Olmos Pay</b> is your trusted shop for game top-ups, Telegram services, and SMM.\n\n⚡ Great value · Fast · Secure`,
    openStore: '🛍 Open the shop',
    channel: '📣 Channel / log',
    help: '🆘 Help',
    back: '🏠 Main menu',
    helpMessage: '<b>Help</b>\n\nFor help with the shop or an order, contact the administrator or open the shop.',
    languageChanged: 'Language updated',
  },
  tj: {
    welcome: (name) => `👋 <b>Хуш омадед, ${name}!</b> 🛡️\n\n<b>Olmos Pay</b> — мағозаи боэътимод барои асъори бозӣ, хизматрасониҳои Telegram ва SMM.\n\n⚡ Арзон · Тез · Бехатар`,
    openStore: '🛍 Кушодани мағоза',
    channel: '📣 Канал / лог',
    help: '🆘 Кӯмак',
    back: '🏠 Менюи асосӣ',
    helpMessage: '<b>Кӯмак</b>\n\nАгар дар бораи мағоза ё фармоиш савол дошта бошед, бо администратор тамос гиред ё мағозаро кушоед.',
    languageChanged: 'Забон иваз шуд',
  },
};

export function getBotLanguage(languageCode) {
  const code = String(languageCode || '').toLowerCase().split('-')[0];
  if (code === 'ru' || code === 'en') return code;
  if (code === 'tj' || code === 'tg') return 'tj';
  return 'uz';
}

export function buildWelcomeText(language, firstName) {
  return COPY[getBotLanguage(language)].welcome(firstName || 'Do‘st');
}

export function buildStartKeyboard(language, { shopUrl, channelUrl = '', supportUrl = '', privateChat = true }) {
  const code = getBotLanguage(language);
  const copy = COPY[code];
  const shopButton = privateChat
    ? { text: copy.openStore, web_app: { url: shopUrl } }
    : { text: copy.openStore, url: shopUrl };
  const channelButton = channelUrl ? { text: copy.channel, url: channelUrl } : null;
  const helpButton = supportUrl
    ? { text: copy.help, url: supportUrl }
    : { text: copy.help, callback_data: `start-help:${code}` };

  return {
    inline_keyboard: [
      [shopButton],
      [...(channelButton ? [channelButton] : []), helpButton],
      LANGUAGES.map(({ code: languageCode, text }) => ({
        text,
        callback_data: `start-lang:${languageCode}`,
      })),
    ],
  };
}

export function buildHelpText(language) {
  return COPY[getBotLanguage(language)].helpMessage;
}

export function buildHelpKeyboard(language, { shopUrl, privateChat = true }) {
  const code = getBotLanguage(language);
  const copy = COPY[code];
  const shopButton = privateChat
    ? { text: copy.openStore, web_app: { url: shopUrl } }
    : { text: copy.openStore, url: shopUrl };

  return {
    inline_keyboard: [
      [shopButton],
      [{ text: copy.back, callback_data: `start-menu:${code}` }],
    ],
  };
}

export function getLanguageChangedText(language) {
  return COPY[getBotLanguage(language)].languageChanged;
}
