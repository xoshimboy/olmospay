import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildHelpKeyboard,
  buildHelpText,
  buildStartKeyboard,
  buildWelcomeText,
  getBotLanguage,
} from './bot-start.js';

const startOptions = {
  shopUrl: 'https://olmospay.vercel.app',
  channelUrl: 'https://t.me/olmospay',
  supportUrl: '',
};

test('uses Uzbek by default and maps Telegram Tajik locale codes', () => {
  assert.equal(getBotLanguage(''), 'uz');
  assert.equal(getBotLanguage('tg-TJ'), 'tj');
  assert.equal(getBotLanguage('tj'), 'tj');
  assert.equal(getBotLanguage('ru-RU'), 'ru');
});

test('builds a localized welcome menu without an APK button', () => {
  const menu = buildStartKeyboard('uz', startOptions);
  const buttons = menu.inline_keyboard.flat();

  assert.equal(menu.inline_keyboard[0][0].web_app.url, startOptions.shopUrl);
  assert.equal(menu.inline_keyboard[1][0].url, startOptions.channelUrl);
  assert.equal(buttons.length, 7);
  assert.deepEqual(
    menu.inline_keyboard[2].map(({ callback_data }) => callback_data),
    ['start-lang:uz', 'start-lang:ru', 'start-lang:en', 'start-lang:tj'],
  );
  assert.equal(buttons.some(({ text }) => /apk/i.test(text)), false);
});

test('uses a regular shop link outside private chats and can omit an unconfigured channel', () => {
  const menu = buildStartKeyboard('en', {
    shopUrl: startOptions.shopUrl,
    privateChat: false,
  });

  assert.equal(menu.inline_keyboard[0][0].url, startOptions.shopUrl);
  assert.equal(menu.inline_keyboard[1].length, 1);
  assert.equal(menu.inline_keyboard[1][0].callback_data, 'start-help:en');
});

test('renders welcome and help copy in the selected language', () => {
  assert.match(buildWelcomeText('en', 'Alex'), /Welcome, Alex/);
  assert.match(buildWelcomeText('ru', 'Алекс'), /Добро пожаловать/);
  assert.match(buildHelpText('tj'), /Кӯмак/);
  assert.equal(buildHelpKeyboard('en', startOptions).inline_keyboard[1][0].callback_data, 'start-menu:en');
});
