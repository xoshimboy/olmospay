<?php
/**
 * Olmos Pay — Telegram bot (PHP, bitta fayl, 24/7 hosting uchun)
 *
 * Botning vazifasi (faqat 3 ta):
 *   1) Majburiy obuna — foydalanuvchi kanalga obuna bo‘lmaguncha botdan foydalanmaydi.
 *   2) To‘lov cheki — foydalanuvchi yuborgan chek rasmini adminga uzatadi.
 *   3) Ilovaga tegishli yangilanishlar (Telegram Stars: pre_checkout_query,
 *      successful_payment; admin tugmalari ok:/no:/mdone:; /panel) ilova
 *      webhookiga uzatiladi — Mini App to‘lov tasdig‘i ishlashda davom etadi.
 *
 * Sozlash (.env fayli yoki hosting muhit o‘zgaruvchilari):
 *   TG_BOT_TOKEN      — @BotFather bergan token (majburiy)
 *   TG_ADMIN_ID       — cheklar yuboriladigan admin Telegram ID (majburiy).
 *                       Bir nechta admin: 123456789,987654321
 *   APP_URL           — Mini App manzili, masalan https://olmospay.vercel.app
 *                       (majburiy obuna sozlamalari ham shu manzildan o‘qiladi)
 *   TG_WEBHOOK_SECRET — setWebhook dagi secret_token (ixtiyoriy, tavsiya etiladi)
 *   TG_API_BASE       — Telegram API manzili (standart: https://api.telegram.org)
 *
 * Majburiy obuna sozlamalari admin panelda (Mini App → Admin panel →
 * «Majburiy obuna») boshqariladi va bot ularni APP_URL orqali o‘qiydi.
 * Ilovadan o‘qishni xohlamasangiz, .env da to‘g‘ridan-to‘g‘ri bering:
 *   SUBSCRIPTION_CHANNEL=@kanal_nomi   (yoki -1001234567890)
 *   SUBSCRIPTION_LINK=https://t.me/kanal_nomi
 *
 * Muhim: bot kanaldagi a’zolikni tekshirishi uchun kanalga ADMIN qilib
 * qo‘shilgan bo‘lishi kerak (Telegram talabi).
 *
 * Webhook o‘rnatish (brauzerda):
 *   https://api.telegram.org/bot<TOKEN>/setWebhook?url=https://SIZNING-DOMEN/index.php&secret_token=<SECRET>
 *
 * Xavfsizlik: token va kalitlarni kodga yozmang — .env yoki hosting
 * panelidagi muhit o‘zgaruvchilaridan foydalaning.
 */

date_default_timezone_set('Asia/Tashkent');

$CONFIG = array(
    'TG_BOT_TOKEN'         => '',
    'TG_API_BASE'          => 'https://api.telegram.org',
    'TG_ADMIN_ID'          => '',
    'TG_WEBHOOK_SECRET'    => '',
    'APP_URL'              => 'https://olmospay.vercel.app',
    'APP_WEBHOOK_URL'      => 'https://olmospay.vercel.app/.netlify/functions/tg-webhook',
    'APP_WEBHOOK_SECRET'   => '',
    'SUBSCRIPTION_CHANNEL' => '',
    'SUBSCRIPTION_LINK'    => '',
);

/* ------------------------------------------------------------------------- */
/* Konfiguratsiya                                                             */
/* ------------------------------------------------------------------------- */

function load_dotenv($dir)
{
    $values = array();
    $file = rtrim($dir, '/\\') . DIRECTORY_SEPARATOR . '.env';
    if (!is_file($file) || !is_readable($file)) {
        return $values;
    }
    $lines = file($file, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES);
    if (!is_array($lines)) {
        return $values;
    }
    foreach ($lines as $line) {
        $line = trim($line);
        if ($line === '' || $line[0] === '#' || strpos($line, '=') === false) {
            continue;
        }
        $parts = explode('=', $line, 2);
        $name = trim($parts[0]);
        $value = trim($parts[1]);
        if ($name === '') {
            continue;
        }
        $len = strlen($value);
        if ($len >= 2) {
            $first = $value[0];
            $last = $value[$len - 1];
            if (($first === '"' && $last === '"') || ($first === "'" && $last === "'")) {
                $value = substr($value, 1, -1);
            }
        }
        $values[$name] = $value;
    }
    return $values;
}

function cfg($key, $default = '')
{
    global $CONFIG;
    static $dotenv = null;
    if ($dotenv === null) {
        $dotenv = load_dotenv(__DIR__);
    }
    $env = getenv($key);
    if ($env !== false && trim((string) $env) !== '') {
        return trim((string) $env);
    }
    if (isset($dotenv[$key]) && trim((string) $dotenv[$key]) !== '') {
        return trim((string) $dotenv[$key]);
    }
    if (isset($CONFIG[$key]) && trim((string) $CONFIG[$key]) !== '') {
        return trim((string) $CONFIG[$key]);
    }
    return $default;
}

function app_url()
{
    $url = rtrim(cfg('APP_URL'), '/');
    return strpos($url, 'https://') === 0 ? $url : '';
}

/** Obuna sozlamalarini olish uchun manzil (lokal testda http://localhost ham mumkin). */
function config_base_url()
{
    $url = rtrim(cfg('APP_URL'), '/');
    if (strpos($url, 'https://') === 0) {
        return $url;
    }
    if (preg_match('~^http://(?:localhost|127\.0\.0\.1)(?::\d+)?$~i', $url)) {
        return $url;
    }
    return '';
}

/* ------------------------------------------------------------------------- */
/* HTTP (cURL, cURL bo‘lmasa stream)                                          */
/* ------------------------------------------------------------------------- */

function http_json($method, $url, $headers = array(), $body = null)
{
    $payload = $body === null ? null : json_encode($body, JSON_UNESCAPED_UNICODE);
    $raw = false;
    $status = 0;
    $error = '';

    if (function_exists('curl_init')) {
        $ch = curl_init($url);
        $opts = array(
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_CUSTOMREQUEST  => $method,
            CURLOPT_CONNECTTIMEOUT => 8,
            CURLOPT_TIMEOUT        => 20,
        );
        if (count($headers) > 0) {
            $opts[CURLOPT_HTTPHEADER] = $headers;
        }
        if ($payload !== null) {
            $opts[CURLOPT_POSTFIELDS] = $payload;
        }
        curl_setopt_array($ch, $opts);
        $raw = curl_exec($ch);
        $error = curl_error($ch);
        $status = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
        curl_close($ch);
    } else {
        $allHeaders = $headers;
        if ($payload !== null && !in_array('Content-Type: application/json', $allHeaders, true)) {
            $allHeaders[] = 'Content-Type: application/json';
        }
        $context = stream_context_create(array('http' => array(
            'method'        => $method,
            'header'        => implode("\r\n", $allHeaders),
            'content'       => $payload === null ? '' : $payload,
            'timeout'       => 20,
            'ignore_errors' => true,
        )));
        $raw = @file_get_contents($url, false, $context);
        if (isset($http_response_header[0]) && preg_match('~\s(\d{3})\s~', $http_response_header[0], $m)) {
            $status = (int) $m[1];
        }
    }

    if ($raw === false) {
        return array('status' => 0, 'data' => null, 'error' => $error !== '' ? $error : 'network_error');
    }

    $data = json_decode($raw, true);
    if (!is_array($data)) {
        return array('status' => $status, 'data' => null, 'error' => 'invalid_json');
    }
    return array('status' => $status, 'data' => $data, 'error' => '');
}

/* ------------------------------------------------------------------------- */
/* Telegram API                                                               */
/* ------------------------------------------------------------------------- */

function tg($method, $params = array())
{
    $token = cfg('TG_BOT_TOKEN');
    if ($token === '') {
        return array('ok' => false, 'description' => 'TG_BOT_TOKEN sozlanmagan');
    }
    $apiBase = rtrim(cfg('TG_API_BASE', 'https://api.telegram.org'), '/');
    $res = http_json(
        'POST',
        $apiBase . '/bot' . $token . '/' . $method,
        array('Content-Type: application/json'),
        $params
    );
    if ($res['data'] === null) {
        return array('ok' => false, 'description' => $res['error'] === 'network_error' ? 'Telegram bilan aloqa yo‘q' : 'Telegram javobi o‘qilmadi');
    }
    return $res['data'];
}

function send_message($chatId, $text, $keyboard = null)
{
    $params = array(
        'chat_id'                  => $chatId,
        'text'                     => $text,
        'parse_mode'               => 'HTML',
        'disable_web_page_preview' => true,
    );
    if ($keyboard !== null) {
        $params['reply_markup'] = $keyboard;
    }
    return tg('sendMessage', $params);
}

function edit_message($chatId, $messageId, $text, $keyboard = null)
{
    $params = array(
        'chat_id'                  => $chatId,
        'message_id'               => $messageId,
        'text'                     => $text,
        'parse_mode'               => 'HTML',
        'disable_web_page_preview' => true,
    );
    if ($keyboard !== null) {
        $params['reply_markup'] = $keyboard;
    }
    return tg('editMessageText', $params);
}

function answer_callback($callbackId, $text = '')
{
    $params = array('callback_query_id' => $callbackId);
    if ($text !== '') {
        $params['text'] = $text;
    }
    return tg('answerCallbackQuery', $params);
}

/* ------------------------------------------------------------------------- */
/* Kesh fayllari (sys_get_temp_dir)                                           */
/* ------------------------------------------------------------------------- */

function cache_path($name)
{
    return sys_get_temp_dir() . DIRECTORY_SEPARATOR . 'olmosbot_' . md5($name) . '.json';
}

function cache_read($name, $ttl)
{
    $file = cache_path($name);
    if (!is_file($file)) {
        return null;
    }
    $raw = @file_get_contents($file);
    if ($raw === false) {
        return null;
    }
    $data = json_decode($raw, true);
    if (!is_array($data) || !isset($data['t']) || !array_key_exists('v', $data)) {
        return null;
    }
    if (time() - (int) $data['t'] > $ttl) {
        return null;
    }
    return $data['v'];
}

function cache_write($name, $value)
{
    @file_put_contents(cache_path($name), json_encode(array('t' => time(), 'v' => $value), JSON_UNESCAPED_UNICODE), LOCK_EX);
}

function cache_delete($name)
{
    $file = cache_path($name);
    if (is_file($file)) {
        @unlink($file);
    }
}

/* ------------------------------------------------------------------------- */
/* Yordamchi funksiyalar                                                      */
/* ------------------------------------------------------------------------- */

function h($value)
{
    return htmlspecialchars((string) $value, ENT_QUOTES, 'UTF-8');
}

function admin_ids()
{
    $ids = array();
    $raw = cfg('TG_ADMIN_ID');
    if ($raw === '') {
        return $ids;
    }
    foreach (preg_split('~[\s,;]+~', $raw) as $part) {
        $part = trim($part);
        if ($part !== '' && preg_match('~^-?\d{3,20}$~', $part)) {
            $ids[] = (int) $part;
        }
    }
    return array_values(array_unique($ids));
}

/* ------------------------------------------------------------------------- */
/* Majburiy obuna                                                             */
/* ------------------------------------------------------------------------- */

function bot_config_url()
{
    $base = config_base_url();
    if ($base === '') {
        return '';
    }
    return $base . '/.netlify/functions/bot-config';
}

/**
 * Obuna sozlamalari: avval .env (SUBSCRIPTION_CHANNEL), bo‘lmasa admin
 * paneldagi sozlamalar (APP_URL orqali, 5 daqiqa kesh).
 * Qaytaradi: array('required' => bool, 'channel' => string, 'link' => string)
 */
function subscription_config()
{
    $envChannel = cfg('SUBSCRIPTION_CHANNEL');
    if ($envChannel !== '') {
        $link = cfg('SUBSCRIPTION_LINK');
        if ($link === '' && $envChannel[0] === '@') {
            $link = 'https://t.me/' . substr($envChannel, 1);
        }
        return array('required' => true, 'channel' => $envChannel, 'link' => $link);
    }

    $empty = array('required' => false, 'channel' => '', 'link' => '');
    $url = bot_config_url();
    if ($url === '') {
        return $empty;
    }

    $cached = cache_read('bot_config', 300);
    if (is_array($cached)) {
        return $cached;
    }

    $res = http_json('GET', $url, array('Accept: application/json'));
    if ($res['data'] === null || empty($res['data']['subscription']) || !is_array($res['data']['subscription'])) {
        return $empty;
    }

    $sub = $res['data']['subscription'];
    $channel = isset($sub['channel']) ? trim((string) $sub['channel']) : '';
    $link = isset($sub['link']) ? trim((string) $sub['link']) : '';
    $required = !empty($sub['required']) && $channel !== '';
    if ($link === '' && $channel !== '' && $channel[0] === '@') {
        $link = 'https://t.me/' . substr($channel, 1);
    }
    $config = array('required' => $required, 'channel' => $channel, 'link' => $link);
    cache_write('bot_config', $config);
    return $config;
}

/**
 * Kanalga a’zolikni tekshiradi. Telegram javob bermasa foydalanuvchini
 * bloklamaymiz (bot kanalda admin qilinmagan bo‘lsa ham bot ishlayveradi).
 */
function is_subscribed($userId, $config)
{
    if (empty($config['required']) || $config['channel'] === '') {
        return array('subscribed' => true, 'error' => '');
    }

    $cacheKey = 'sub_' . (int) $userId;
    $cached = cache_read($cacheKey, 60);
    if (is_array($cached) && isset($cached['subscribed'])) {
        return $cached;
    }

    $res = tg('getChatMember', array(
        'chat_id' => $config['channel'],
        'user_id' => (int) $userId,
    ));
    if (!is_array($res) || empty($res['ok'])) {
        error_log('[OlmosPayBot] getChatMember: ' . (isset($res['description']) ? $res['description'] : 'unknown error'));
        return array('subscribed' => true, 'error' => 'check_failed');
    }

    $member = isset($res['result']) && is_array($res['result']) ? $res['result'] : array();
    $status = isset($member['status']) ? (string) $member['status'] : '';
    $subscribed = in_array($status, array('creator', 'administrator', 'member'), true)
        || ($status === 'restricted' && !empty($member['is_member']));

    $result = array('subscribed' => $subscribed, 'error' => '');
    cache_write($cacheKey, $result);
    return $result;
}

function subscription_gate_keyboard($link)
{
    $rows = array();
    if ($link !== '' && strpos($link, 'https://') === 0) {
        $rows[] = array(array('text' => '📢 Kanalga obuna bo‘lish', 'url' => $link));
    }
    $rows[] = array(array('text' => '✅ Tekshirish', 'callback_data' => 'sub:check'));
    return array('inline_keyboard' => $rows);
}

function welcome_keyboard($link)
{
    $rows = array();
    $base = app_url();
    if ($base !== '') {
        $rows[] = array(array('text' => '🛍 Do‘konni ochish', 'web_app' => array('url' => $base)));
    }
    if ($link !== '' && strpos($link, 'https://') === 0) {
        $rows[] = array(array('text' => '📢 Kanalimiz', 'url' => $link));
    }
    if (count($rows) === 0) {
        return null;
    }
    return array('inline_keyboard' => $rows);
}

function subscription_text()
{
    return "🔒 <b>Majburiy obuna</b>\n\n"
        . "Botdan foydalanish uchun avval kanalimizga obuna bo‘ling.\n\n"
        . "1. «Kanalga obuna bo‘lish» tugmasini bosing.\n"
        . "2. Kanalga qo‘shilgach, «✅ Tekshirish» tugmasini bosing.";
}

function welcome_text($firstName)
{
    $name = trim((string) $firstName);
    $hello = $name !== '' ? 'Salom, ' . h($name) . '!' : 'Salom!';
    return "<b>🧾 Olmos Pay — to‘lov cheki boti</b>\n\n"
        . $hello . "\n\n"
        . "To‘lovni tasdiqlash uchun <b>to‘lov cheki rasmini</b> shu botga yuboring — u adminga yetib boradi.\n\n"
        . "📎 Chekni rasm (skrinshot) sifatida yuboring.\n"
        . "🛍 Xarid qilish uchun «Do‘konni ochish» tugmasidan foydalaning.";
}

function help_text()
{
    return "<b>🆘 Yordam</b>\n\n"
        . "1. To‘lovni amalga oshiring.\n"
        . "2. Chek skrinshotini shu botga rasm qilib yuboring.\n"
        . "3. Admin tekshirgach, buyurtma tasdiqlanadi.\n\n"
        . "<b>Buyruqlar:</b>\n"
        . "/start — bosh menyu\n"
        . "/help — yordam";
}

function send_subscription_gate($chatId, $config, $messageId = 0)
{
    $keyboard = subscription_gate_keyboard(isset($config['link']) ? $config['link'] : '');
    $text = subscription_text();
    if ($messageId) {
        $res = edit_message($chatId, $messageId, $text, $keyboard);
        if (is_array($res) && !empty($res['ok'])) {
            return $res;
        }
    }
    return send_message($chatId, $text, $keyboard);
}

/* ------------------------------------------------------------------------- */
/* To‘lov cheki → admin                                                       */
/* ------------------------------------------------------------------------- */

function is_receipt_message($message)
{
    if (isset($message['photo']) && is_array($message['photo']) && count($message['photo']) > 0) {
        return true;
    }
    if (isset($message['document']) && is_array($message['document'])) {
        $mime = isset($message['document']['mime_type']) ? strtolower((string) $message['document']['mime_type']) : '';
        if (strpos($mime, 'image/') === 0) {
            return true;
        }
    }
    return false;
}

function receipt_caption($from)
{
    $name = trim(
        (isset($from['first_name']) ? (string) $from['first_name'] : '') . ' ' .
        (isset($from['last_name']) ? (string) $from['last_name'] : '')
    );
    if ($name === '') {
        $name = 'Noma’lum';
    }
    $username = isset($from['username']) && $from['username'] !== '' ? '@' . $from['username'] : 'yo‘q';
    $id = isset($from['id']) ? (string) $from['id'] : '';
    return "🧾 <b>Yangi to‘lov cheki</b>\n\n"
        . "👤 <b>Yuboruvchi:</b> " . h($name) . "\n"
        . "🔗 <b>Username:</b> " . h($username) . "\n"
        . "🆔 <b>Telegram ID:</b> <code>" . h($id) . "</code>\n"
        . "🕒 <b>Vaqt:</b> " . h(date('d.m.Y H:i'));
}

function deliver_receipt($message)
{
    $admins = admin_ids();
    if (count($admins) === 0) {
        error_log('[OlmosPayBot] TG_ADMIN_ID sozlanmagan — chek yuborilmadi');
        return false;
    }
    $chatId = isset($message['chat']['id']) ? (int) $message['chat']['id'] : 0;
    $messageId = isset($message['message_id']) ? (int) $message['message_id'] : 0;
    if ($chatId === 0 || $messageId === 0) {
        return false;
    }

    $from = isset($message['from']) && is_array($message['from']) ? $message['from'] : array();
    $caption = receipt_caption($from);
    $delivered = false;

    foreach ($admins as $adminId) {
        $res = tg('copyMessage', array(
            'chat_id'      => $adminId,
            'from_chat_id' => $chatId,
            'message_id'   => $messageId,
            'caption'      => $caption,
            'parse_mode'   => 'HTML',
        ));
        if (!is_array($res) || empty($res['ok'])) {
            // copyMessage ishlamasa, oddiy forward + ma’lumot xabari.
            $res = tg('forwardMessage', array(
                'chat_id'      => $adminId,
                'from_chat_id' => $chatId,
                'message_id'   => $messageId,
            ));
            send_message($adminId, $caption);
        }
        if (is_array($res) && !empty($res['ok'])) {
            $delivered = true;
        } else {
            error_log('[OlmosPayBot] chek yuborilmadi: ' . (isset($res['description']) ? $res['description'] : 'unknown error'));
        }
    }
    return $delivered;
}

/* ------------------------------------------------------------------------- */
/* Buyruqlar                                                                  */
/* ------------------------------------------------------------------------- */

function screen_admin_status($chatId)
{
    $config = subscription_config();
    $lines = array(
        '<b>⚙️ Bot holati</b>',
        '',
        '<b>Majburiy obuna:</b> ' . (!empty($config['required']) ? 'yoqilgan' : 'o‘chirilgan'),
        '<b>Kanal:</b> ' . h($config['channel'] !== '' ? $config['channel'] : '—'),
        '<b>Kanal havolasi:</b> ' . h($config['link'] !== '' ? $config['link'] : '—'),
    );
    if (!empty($config['required']) && $config['channel'] !== '') {
        $res = tg('getChatMember', array('chat_id' => $config['channel'], 'user_id' => (int) $chatId));
        if (is_array($res) && !empty($res['ok'])) {
            $lines[] = '<b>Kanal tekshiruvi:</b> ishlayapti ✅';
        } else {
            $lines[] = '<b>Kanal tekshiruvi:</b> xato ❌ — botni kanalga admin qiling';
            if (isset($res['description'])) {
                $lines[] = h((string) $res['description']);
            }
        }
    }
    if (count(admin_ids()) === 0) {
        $lines[] = '<b>TG_ADMIN_ID:</b> sozlanmagan ❌ (cheklar yuborilmaydi)';
    }
    send_message($chatId, implode("\n", $lines));
}

function handle_command($chatId, $text, $firstName, $userId)
{
    $parts = preg_split('~\s+~u', trim($text));
    $command = isset($parts[0]) ? strtolower($parts[0]) : '';
    $command = preg_replace('~@.*$~', '', $command);

    if ($command === '/start' || $command === '/menu') {
        $config = subscription_config();
        $membership = is_subscribed($userId, $config);
        if (empty($membership['subscribed'])) {
            send_subscription_gate($chatId, $config);
            return true;
        }
        send_message($chatId, welcome_text($firstName), welcome_keyboard(isset($config['link']) ? $config['link'] : ''));
        return true;
    }
    if ($command === '/help' || $command === '/yordam') {
        $config = subscription_config();
        send_message($chatId, help_text(), welcome_keyboard(isset($config['link']) ? $config['link'] : ''));
        return true;
    }
    if ($command === '/holat' || $command === '/admin') {
        if (in_array((int) $userId, admin_ids(), true)) {
            screen_admin_status($chatId);
            return true;
        }
    }
    return false;
}

function handle_callback($callback)
{
    $callbackId = isset($callback['id']) ? (string) $callback['id'] : '';
    $data = isset($callback['data']) ? (string) $callback['data'] : '';
    $message = isset($callback['message']) && is_array($callback['message']) ? $callback['message'] : array();
    $chat = isset($message['chat']) && is_array($message['chat']) ? $message['chat'] : array();
    $chatId = isset($chat['id']) ? (int) $chat['id'] : 0;
    $messageId = isset($message['message_id']) ? (int) $message['message_id'] : 0;
    $from = isset($callback['from']) && is_array($callback['from']) ? $callback['from'] : array();
    $userId = isset($from['id']) ? (int) $from['id'] : $chatId;
    $firstName = isset($from['first_name']) ? (string) $from['first_name'] : '';

    if ($chatId === 0 || (isset($chat['type']) && $chat['type'] !== 'private')) {
        answer_callback($callbackId, '');
        return;
    }

    if ($data === 'sub:check') {
        cache_delete('sub_' . $userId);
        $config = subscription_config();
        $membership = is_subscribed($userId, $config);
        if (!empty($membership['subscribed'])) {
            answer_callback($callbackId, 'Obuna tasdiqlandi ✅');
            $keyboard = welcome_keyboard(isset($config['link']) ? $config['link'] : '');
            if ($messageId) {
                $res = edit_message($chatId, $messageId, welcome_text($firstName), $keyboard);
                if (is_array($res) && !empty($res['ok'])) {
                    return;
                }
            }
            send_message($chatId, welcome_text($firstName), $keyboard);
            return;
        }
        if (!empty($membership['error'])) {
            answer_callback($callbackId, 'Hozir tekshirib bo‘lmadi. Birozdan so‘ng qayta urinib ko‘ring.');
        } else {
            answer_callback($callbackId, 'Siz hali kanalga obuna bo‘lmagansiz ❌');
        }
        return;
    }

    answer_callback($callbackId, '');
}

/* ------------------------------------------------------------------------- */
/* Ilovaga uzatish (Telegram Stars to‘lovi, admin tugmalari, /panel)          */
/* ------------------------------------------------------------------------- */

function should_forward_to_app($update)
{
    if (!is_array($update)) {
        return false;
    }
    if (isset($update['pre_checkout_query']) && is_array($update['pre_checkout_query'])) {
        return true;
    }
    if (isset($update['message']['successful_payment'])) {
        return true;
    }
    if (isset($update['callback_query']['data']) && is_string($update['callback_query']['data'])) {
        $data = $update['callback_query']['data'];
        if (strpos($data, 'ok:') === 0 || strpos($data, 'no:') === 0 || strpos($data, 'mdone:') === 0) {
            return true;
        }
    }
    $adminId = (string) cfg('TG_ADMIN_ID');
    if ($adminId !== ''
        && isset($update['message']['text'], $update['message']['from']['id'])
        && in_array((int) $update['message']['from']['id'], admin_ids(), true)
        && strpos(trim((string) $update['message']['text']), '/panel') === 0) {
        return true;
    }
    return false;
}

function forward_to_app($update)
{
    $target = (string) cfg('APP_WEBHOOK_URL');
    $isLocal = (bool) preg_match('~^http://(?:localhost|127\.0\.0\.1)(?::\d+)?(?:/|$)~i', $target);
    if ($target === '' || (strpos($target, 'https://') !== 0 && !$isLocal)) {
        return false;
    }
    $token = (string) cfg('TG_BOT_TOKEN');
    $secret = (string) cfg('APP_WEBHOOK_SECRET');
    if ($secret === '' && $token !== '') {
        // Ilovadagi standart sir: HMAC-SHA256(kalit = bot tokeni, matn = 'olmos-pay-telegram-webhook')
        $secret = hash_hmac('sha256', 'olmos-pay-telegram-webhook', $token);
    }
    $headers = array('Content-Type: application/json');
    if ($secret !== '') {
        $headers[] = 'X-Telegram-Bot-Api-Secret-Token: ' . $secret;
    }
    $res = http_json('POST', $target, $headers, $update);
    if ($res['error'] !== '') {
        error_log('[OlmosPayBot] forward error: ' . $res['error']);
    }
    return $res['status'] >= 200 && $res['status'] < 300;
}

/* ------------------------------------------------------------------------- */
/* Update handleri                                                            */
/* ------------------------------------------------------------------------- */

function handle_update($update)
{
    if (!is_array($update)) {
        return;
    }

    if (should_forward_to_app($update)) {
        forward_to_app($update);
        return;
    }

    if (isset($update['callback_query']) && is_array($update['callback_query'])) {
        handle_callback($update['callback_query']);
        return;
    }

    if (!isset($update['message']) || !is_array($update['message'])) {
        return;
    }
    $message = $update['message'];
    $chat = isset($message['chat']) && is_array($message['chat']) ? $message['chat'] : array();
    if (!isset($chat['id'])) {
        return;
    }
    if (isset($chat['type']) && $chat['type'] !== 'private') {
        return;
    }

    $chatId = (int) $chat['id'];
    $from = isset($message['from']) && is_array($message['from']) ? $message['from'] : array();
    $userId = isset($from['id']) ? (int) $from['id'] : $chatId;
    $firstName = isset($from['first_name']) ? (string) $from['first_name'] : '';
    $text = isset($message['text']) ? trim((string) $message['text']) : '';

    if ($text !== '' && $text[0] === '/') {
        if (handle_command($chatId, $text, $firstName, $userId)) {
            return;
        }
    }

    // Majburiy obuna: obuna bo‘lmaguncha chek ham qabul qilinmaydi.
    $config = subscription_config();
    $membership = is_subscribed($userId, $config);
    if (empty($membership['subscribed'])) {
        send_subscription_gate($chatId, $config);
        return;
    }

    // To‘lov cheki (rasm yoki rasm fayl) → admin(lar)ga.
    if (is_receipt_message($message)) {
        if (deliver_receipt($message)) {
            send_message(
                $chatId,
                "✅ <b>Chekingiz adminga yuborildi.</b>\n\nAdmin to‘lovni tekshirgach, buyurtma holati yangilanadi.",
                welcome_keyboard(isset($config['link']) ? $config['link'] : '')
            );
        } else {
            send_message(
                $chatId,
                "⚠️ Chekni adminga yuborib bo‘lmadi. Iltimos, birozdan so‘ng qayta urinib ko‘ring yoki admin bilan bog‘laning."
            );
        }
        return;
    }

    send_message(
        $chatId,
        "🧾 To‘lov chekini <b>rasm</b> (skrinshot) qilib yuboring.\n\n/start — bosh menyu, /help — yordam.",
        welcome_keyboard(isset($config['link']) ? $config['link'] : '')
    );
}

/* ------------------------------------------------------------------------- */
/* Kirish nuqtasi                                                             */
/* ------------------------------------------------------------------------- */

$method = isset($_SERVER['REQUEST_METHOD']) ? strtoupper((string) $_SERVER['REQUEST_METHOD']) : 'GET';

if ($method !== 'POST') {
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode(array(
        'ok' => true,
        'service' => 'Olmos Pay chek boti',
        'configured' => cfg('TG_BOT_TOKEN') !== '' && count(admin_ids()) > 0,
    ), JSON_UNESCAPED_UNICODE);
    exit;
}

$webhookSecret = cfg('TG_WEBHOOK_SECRET');
if ($webhookSecret !== '') {
    $got = isset($_SERVER['HTTP_X_TELEGRAM_BOT_API_SECRET_TOKEN']) ? (string) $_SERVER['HTTP_X_TELEGRAM_BOT_API_SECRET_TOKEN'] : '';
    if (!hash_equals($webhookSecret, $got)) {
        http_response_code(401);
        echo 'unauthorized';
        exit;
    }
}

$rawInput = file_get_contents('php://input');
$update = json_decode($rawInput, true);

if (!is_array($update)) {
    http_response_code(400);
    echo 'bad request';
    exit;
}

try {
    handle_update($update);
} catch (Exception $e) {
    error_log('[OlmosPayBot] ' . $e->getMessage());
} catch (Throwable $e) {
    error_log('[OlmosPayBot] ' . $e->getMessage());
}

header('Content-Type: application/json; charset=utf-8');
echo json_encode(array('ok' => true));
