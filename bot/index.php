<?php
/**
 * Olmos Pay — Telegram bot (PHP, bitta fayl)
 *
 * SoraPay Reseller API (https://sorapay.uz/reseller/v1) orqali ishlaydi:
 *   GET  /me, /services, /catalog?service=...&lang=uz
 *   POST /order, GET /status?ref=...
 *
 * Sozlash (hech bo‘lmaganda ikkita qiymat kerak):
 *   TG_BOT_TOKEN   — @BotFather bergan bot tokeni
 *   SORA_API_KEY   — SoraPay Mini App → Profil → Reseller API → «Kalit olish»
 *
 * Qiymatlarni quyidagi joylardan o‘qiydi (shu tartibda):
 *   1) hosting panelidagi muhit o‘zgaruvchilari (getenv)
 *   2) shu fayl yonidagi .env fayli (KEY=VALUE qatorlari)
 *   3) pastdagi $CONFIG massivi
 *
 * Ixtiyoriy:
 *   TG_WEBHOOK_SECRET  — shu fayl uchun webhook maxfiy kaliti (setWebhook dagi secret_token)
 *   SORA_API_BASE      — standart: https://sorapay.uz/reseller/v1
 *   APP_URL            — Mini App havolasi (bo‘lsa «Do‘konni ochish» tugmasi chiqadi)
 *   TG_ADMIN_ID        — admin Telegram ID (/panel buyrug‘ini ilovaga uzatish uchun)
 *   APP_WEBHOOK_URL    — to‘lov tasdig‘i (pre_checkout_query, ok:/no:/mdone: tugmalari)
 *                        uzatiladigan ilova webhooki. Standart:
 *                        https://olmospay.vercel.app/.netlify/functions/tg-webhook
 *   APP_WEBHOOK_SECRET — ilova webhook siri (bo‘sh bo‘lsa TG_BOT_TOKEN dan hisoblanadi)
 *
 * Webhook o‘rnatish (brauzerda):
 *   https://api.telegram.org/bot<TOKEN>/setWebhook?url=https://SIZNING-DOMEN/index.php&secret_token=<SECRET>
 * (secret_token ni ham qo‘ysangiz, TG_WEBHOOK_SECRET ga xuddi shu qiymatni yozing.)
 *
 * Xavfsizlik: API kalitni kodga yozmang — .env yoki hosting panelidagi
 * muhit o‘zgaruvchilaridan foydalaning.
 */

$CONFIG = array(
    'TG_BOT_TOKEN'       => '',
    'SORA_API_KEY'       => '',
    'SORA_API_BASE'      => 'https://sorapay.uz/reseller/v1',
    'TG_WEBHOOK_SECRET'  => '',
    'TG_ADMIN_ID'        => '',
    'APP_URL'            => '',
    'APP_WEBHOOK_URL'    => 'https://olmospay.vercel.app/.netlify/functions/tg-webhook',
    'APP_WEBHOOK_SECRET' => '',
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

function sora_api_base()
{
    return rtrim(cfg('SORA_API_BASE', 'https://sorapay.uz/reseller/v1'), '/');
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
            CURLOPT_HTTPHEADER     => $headers,
            CURLOPT_CONNECTTIMEOUT => 8,
            CURLOPT_TIMEOUT        => 25,
        );
        if ($payload !== null) {
            $opts[CURLOPT_POSTFIELDS] = $payload;
        }
        curl_setopt_array($ch, $opts);
        $raw = curl_exec($ch);
        $error = curl_error($ch);
        $status = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
        curl_close($ch);
    } else {
        $allHeaders = array_merge($headers, array('Content-Type: application/json'));
        $context = stream_context_create(array('http' => array(
            'method'        => $method,
            'header'        => implode("\r\n", $allHeaders),
            'content'       => $payload === null ? '' : $payload,
            'timeout'       => 25,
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
    $res = http_json(
        'POST',
        'https://api.telegram.org/bot' . $token . '/' . $method,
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
/* SoraPay Reseller API                                                       */
/* ------------------------------------------------------------------------- */

function sora_request($path, $method = 'GET', $body = null, $retry = 0)
{
    $key = cfg('SORA_API_KEY');
    if ($key === '') {
        return array('ok' => false, 'status' => 503, 'error' => array('code' => 'sora_not_configured', 'message' => 'SORA_API_KEY sozlanmagan'));
    }

    $res = http_json(
        $method,
        sora_api_base() . $path,
        array(
            'Authorization: Bearer ' . $key,
            'Accept: application/json',
            'Content-Type: application/json',
        ),
        $body
    );

    if ($res['error'] === 'network_error') {
        return array('ok' => false, 'status' => 503, 'error' => array('code' => 'network_error', 'message' => 'Sora API bilan aloqa o‘rnatilmadi'));
    }
    if ($res['data'] === null) {
        return array('ok' => false, 'status' => $res['status'] > 0 ? $res['status'] : 502, 'error' => array('code' => 'invalid_json', 'message' => 'Sora API JSON javob qaytarmadi'));
    }

    $data = $res['data'];
    $status = (int) $res['status'];

    if ($status === 429 && $retry < 1) {
        sleep(2);
        return sora_request($path, $method, $body, $retry + 1);
    }
    if ($status === 409 && $method === 'POST' && $retry < 1) {
        usleep(1500000);
        return sora_request($path, $method, $body, $retry + 1);
    }
    if ($status >= 400 || (isset($data['ok']) && $data['ok'] === false)) {
        $err = isset($data['error']) && is_array($data['error'])
            ? $data['error']
            : array('code' => 'http_' . $status, 'message' => 'Sora API xatosi');
        return array('ok' => false, 'status' => $status, 'error' => $err);
    }

    return array('ok' => true, 'status' => $status, 'data' => $data);
}

function sora_error_text($res)
{
    $code = isset($res['error']['code']) ? (string) $res['error']['code'] : '';
    $message = isset($res['error']['message']) ? (string) $res['error']['message'] : '';
    if ($message === '' && $code === '') {
        $message = 'Noma’lum xatolik';
    }
    return '❌ ' . ($message !== '' ? $message : $code) . ($code !== '' && $message !== '' ? ' (' . $code . ')' : '');
}

/* ------------------------------------------------------------------------- */
/* Kesh va holat fayllari                                                     */
/* ------------------------------------------------------------------------- */

function cache_path($name)
{
    return sys_get_temp_dir() . DIRECTORY_SEPARATOR . 'olmosbot_cache_' . md5($name) . '.json';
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

function state_path($chatId)
{
    return sys_get_temp_dir() . DIRECTORY_SEPARATOR . 'olmosbot_state_' . (int) $chatId . '.json';
}

function state_get($chatId)
{
    $file = state_path($chatId);
    if (!is_file($file)) {
        return array();
    }
    $raw = @file_get_contents($file);
    if ($raw === false) {
        return array();
    }
    $data = json_decode($raw, true);
    return is_array($data) ? $data : array();
}

function state_set($chatId, $state)
{
    @file_put_contents(state_path($chatId), json_encode($state, JSON_UNESCAPED_UNICODE), LOCK_EX);
}

function state_clear($chatId)
{
    $state = state_get($chatId);
    $orders = isset($state['orders']) && is_array($state['orders']) ? $state['orders'] : array();
    if (count($orders) > 5) {
        $orders = array_slice($orders, -5, 5, true);
    }
    state_set($chatId, array('orders' => $orders));
}

/* ------------------------------------------------------------------------- */
/* Yordamchi funksiyalar                                                      */
/* ------------------------------------------------------------------------- */

function h($value)
{
    return htmlspecialchars((string) $value, ENT_QUOTES, 'UTF-8');
}

function money($amount)
{
    return number_format((float) $amount, 0, '.', ' ') . ' so‘m';
}

function trim_label($text, $max)
{
    $text = trim((string) $text);
    if (function_exists('mb_strlen') && function_exists('mb_substr')) {
        if (mb_strlen($text, 'UTF-8') > $max) {
            return rtrim(mb_substr($text, 0, $max - 1, 'UTF-8')) . '…';
        }
        return $text;
    }
    if (strlen($text) > $max) {
        return rtrim(substr($text, 0, $max - 1)) . '…';
    }
    return $text;
}

function normalize_services($data)
{
    $list = array();
    if (isset($data['services']) && is_array($data['services'])) {
        $list = $data['services'];
    } elseif (isset($data['items']) && is_array($data['items'])) {
        $list = $data['items'];
    } elseif (isset($data[0]) && is_array($data)) {
        $list = $data;
    }

    $services = array();
    foreach ($list as $row) {
        if (!is_array($row)) {
            continue;
        }
        $id = '';
        foreach (array('service', 'id', 'code') as $field) {
            if (isset($row[$field]) && (string) $row[$field] !== '') {
                $id = (string) $row[$field];
                break;
            }
        }
        if ($id === '') {
            continue;
        }
        $name = '';
        foreach (array('name', 'title', 'label') as $field) {
            if (isset($row[$field]) && (string) $row[$field] !== '') {
                $name = (string) $row[$field];
                break;
            }
        }
        $type = isset($row['type']) ? strtolower((string) $row['type']) : '';
        $services[] = array('id' => $id, 'name' => $name !== '' ? $name : $id, 'type' => $type);
    }
    return $services;
}

function normalize_catalog($data)
{
    $list = array();
    if (isset($data['items']) && is_array($data['items'])) {
        $list = $data['items'];
    } elseif (isset($data['catalog']) && is_array($data['catalog'])) {
        $list = $data['catalog'];
    } elseif (isset($data[0]) && is_array($data)) {
        $list = $data;
    }

    $items = array();
    foreach ($list as $row) {
        if (!is_array($row)) {
            continue;
        }
        $id = '';
        foreach (array('item', 'id', 'code') as $field) {
            if (isset($row[$field]) && (string) $row[$field] !== '') {
                $id = (string) $row[$field];
                break;
            }
        }
        if ($id === '') {
            continue;
        }
        $name = '';
        foreach (array('name', 'title', 'label') as $field) {
            if (isset($row[$field]) && (string) $row[$field] !== '') {
                $name = (string) $row[$field];
                break;
            }
        }
        $price = isset($row['price']) ? (float) $row['price'] : 0.0;
        $yourPrice = isset($row['your_price']) && $row['your_price'] !== null && $row['your_price'] !== ''
            ? (float) $row['your_price']
            : $price;
        $items[] = array(
            'id'        => $id,
            'name'      => $name !== '' ? $name : $id,
            'price'     => $price,
            'your_price'=> $yourPrice,
            'available' => !isset($row['available']) || $row['available'] !== false,
            'min'       => isset($row['min']) ? (int) $row['min'] : 0,
            'max'       => isset($row['max']) ? (int) $row['max'] : 0,
        );
    }
    return $items;
}

function get_services()
{
    $cached = cache_read('services', 120);
    if (is_array($cached)) {
        return array('ok' => true, 'services' => $cached);
    }
    $res = sora_request('/services');
    if (!$res['ok']) {
        return $res;
    }
    $services = normalize_services($res['data']);
    cache_write('services', $services);
    return array('ok' => true, 'services' => $services);
}

function get_catalog($serviceId)
{
    $cacheKey = 'catalog_' . $serviceId;
    $cached = cache_read($cacheKey, 120);
    if (is_array($cached)) {
        return array('ok' => true, 'items' => $cached);
    }
    $res = sora_request('/catalog?service=' . rawurlencode($serviceId) . '&lang=uz');
    if (!$res['ok']) {
        return $res;
    }
    $items = normalize_catalog($res['data']);
    cache_write($cacheKey, $items);
    return array('ok' => true, 'items' => $items);
}

function infer_service_type($service)
{
    $type = isset($service['type']) ? strtolower((string) $service['type']) : '';
    $known = array('telegram', 'game', 'smm', 'gift', 'nft', 'shop', 'number', 'giveaway', 'nft_rent');
    if (in_array($type, $known, true)) {
        return $type;
    }
    $text = strtolower($service['name'] . ' ' . $service['id']);
    if (strpos($text, 'smm') !== false) {
        return 'smm';
    }
    if (strpos($text, 'ijara') !== false || strpos($text, 'rent') !== false) {
        return 'nft_rent';
    }
    if (strpos($text, 'nft') !== false) {
        return 'nft';
    }
    if (strpos($text, 'gift') !== false || strpos($text, 'sovg') !== false) {
        return 'gift';
    }
    if (strpos($text, 'stars') !== false || strpos($text, 'premium') !== false) {
        return 'telegram';
    }
    if (strpos($text, 'raqam') !== false || strpos($text, 'number') !== false) {
        return 'number';
    }
    if (strpos($text, 'giveaway') !== false) {
        return 'giveaway';
    }
    return 'game';
}

function steps_for_type($type, $item)
{
    $steps = array();
    if ($type === 'telegram') {
        $steps[] = array('field' => 'target', 'prompt' => "👤 Qabul qiluvchi Telegram username ni yuboring.\nMasalan: <code>@durov</code>", 'rule' => 'username');
    } elseif ($type === 'game') {
        $steps[] = array('field' => 'player_id', 'prompt' => "🎮 O‘yinchi ID sini yuboring.\nMasalan: <code>5123456789</code>", 'rule' => 'player_id');
        $steps[] = array('field' => 'server', 'prompt' => "🖥 Server / Zone ID yuboring.\nAgar kerak bo‘lmasa «-» deb yozing.", 'rule' => 'optional');
    } elseif ($type === 'smm') {
        $steps[] = array('field' => 'link', 'prompt' => "🔗 Kanal, post yoki profil havolasini yuboring.\nMasalan: <code>https://t.me/kanal</code>", 'rule' => 'url');
        $min = isset($item['min']) && (int) $item['min'] > 0 ? (int) $item['min'] : 1;
        $max = isset($item['max']) && (int) $item['max'] > 0 ? (int) $item['max'] : 1000000;
        $steps[] = array('field' => 'quantity', 'prompt' => "🔢 Miqdorni butun son bilan yuboring.\nRuxsat: {$min} – {$max}", 'rule' => 'int', 'min' => $min, 'max' => $max);
    } elseif ($type === 'gift') {
        $steps[] = array('field' => 'target', 'prompt' => "🎁 Qabul qiluvchi username ni yuboring.\nMasalan: <code>@durov</code>", 'rule' => 'username');
        $steps[] = array('field' => 'comment', 'prompt' => "💬 Sovg‘a izohini yuboring (120 belgigacha).\nKerak bo‘lmasa «-» deb yozing.", 'rule' => 'optional');
    } elseif ($type === 'nft') {
        $steps[] = array('field' => 'target', 'prompt' => "👤 Qabul qiluvchi username ni yuboring.\nMasalan: <code>@durov</code>", 'rule' => 'username');
    } elseif ($type === 'nft_rent') {
        $steps[] = array('field' => 'days', 'prompt' => "📅 Ijara muddatini kunlarda yuboring.\nMasalan: <code>7</code>", 'rule' => 'int', 'min' => 1, 'max' => 365);
    } elseif ($type === 'giveaway') {
        $steps[] = array('field' => 'kind', 'prompt' => "🎉 Giveaway turini tanlang:", 'rule' => 'kind');
        $steps[] = array('field' => 'target', 'prompt' => "📣 Giveaway ochiladigan ochiq kanalni yuboring.\nMasalan: <code>@kanal</code>", 'rule' => 'username');
        $steps[] = array('field' => 'winners', 'prompt' => "🏆 G‘oliblar sonini yuboring.\nMasalan: <code>3</code>", 'rule' => 'int', 'min' => 1, 'max' => 100);
    }
    return $steps;
}

/* ------------------------------------------------------------------------- */
/* Klaviaturalar                                                              */
/* ------------------------------------------------------------------------- */

function menu_keyboard()
{
    $rows = array();
    $appUrl = cfg('APP_URL');
    if ($appUrl !== '' && strpos($appUrl, 'https://') === 0) {
        $rows[] = array(array('text' => '🛍 Do‘konni ochish', 'web_app' => array('url' => $appUrl)));
    }
    $rows[] = array(array('text' => '🛍 Xizmatlar', 'callback_data' => 'sv:0'));
    $rows[] = array(
        array('text' => '💰 Balans', 'callback_data' => 'me'),
        array('text' => '📦 Buyurtmalarim', 'callback_data' => 'orders'),
    );
    $rows[] = array(array('text' => '🆘 Yordam', 'callback_data' => 'help'));
    return array('inline_keyboard' => $rows);
}

function back_menu_keyboard()
{
    return array('inline_keyboard' => array(
        array(array('text' => '🏠 Bosh menyu', 'callback_data' => 'menu')),
    ));
}

function cancel_keyboard()
{
    return array('inline_keyboard' => array(
        array(array('text' => '✖️ Bekor qilish', 'callback_data' => 'cancel')),
    ));
}

/* ------------------------------------------------------------------------- */
/* Ekranlar                                                                   */
/* ------------------------------------------------------------------------- */

function screen_main_menu($chatId, $messageId, $firstName)
{
    $text = "👋 <b>Xush kelibsiz, " . h($firstName !== '' ? $firstName : 'do‘st') . "!</b>\n\n"
        . "<b>Olmos Pay</b> — o‘yin donatlari, Telegram xizmatlari, SMM, raqamlar va raqamli mahsulotlar.\n\n"
        . "Quyidagi bo‘limlardan birini tanlang:";

    if ($messageId) {
        edit_message($chatId, $messageId, $text, menu_keyboard());
    } else {
        send_message($chatId, $text, menu_keyboard());
    }
}

function screen_services($chatId, $messageId, $page)
{
    $res = get_services();
    if (!$res['ok']) {
        $text = sora_error_text($res) . "\n\nKeyinroq qayta urinib ko‘ring.";
        edit_message($chatId, $messageId, $text, back_menu_keyboard());
        return;
    }

    $services = $res['services'];
    if (count($services) === 0) {
        edit_message($chatId, $messageId, "📭 Hozircha faol xizmatlar topilmadi.", back_menu_keyboard());
        return;
    }

    $perPage = 8;
    $total = count($services);
    $pages = (int) ceil($total / $perPage);
    $page = max(0, min((int) $page, $pages - 1));
    $offset = $page * $perPage;
    $slice = array_slice($services, $offset, $perPage, true);

    $lines = array("<b>🛍 Xizmatlar</b> ({$total})", '');
    $rows = array();
    $row = array();
    $n = 0;
    foreach ($slice as $index => $service) {
        $n++;
        $lines[] = $n . '. ' . h($service['name']);
        $row[] = array('text' => trim_label($service['name'], 22), 'callback_data' => 's:' . $index . ':0');
        if (count($row) === 2) {
            $rows[] = $row;
            $row = array();
        }
    }
    if (count($row) > 0) {
        $rows[] = $row;
    }

    $nav = array();
    if ($page > 0) {
        $nav[] = array('text' => '⬅️ Oldingi', 'callback_data' => 'sv:' . ($page - 1));
    }
    if ($page < $pages - 1) {
        $nav[] = array('text' => 'Keyingi ➡️', 'callback_data' => 'sv:' . ($page + 1));
    }
    if (count($nav) > 0) {
        $rows[] = $nav;
    }
    $rows[] = array(array('text' => '🏠 Bosh menyu', 'callback_data' => 'menu'));

    edit_message($chatId, $messageId, implode("\n", $lines), array('inline_keyboard' => $rows));
}

function screen_catalog($chatId, $messageId, $serviceIndex, $page)
{
    $res = get_services();
    if (!$res['ok']) {
        edit_message($chatId, $messageId, sora_error_text($res), back_menu_keyboard());
        return;
    }
    $services = $res['services'];
    if (!isset($services[$serviceIndex])) {
        edit_message($chatId, $messageId, "⚠️ Xizmat topilmadi. Ro‘yxatni qaytadan oching.", back_menu_keyboard());
        return;
    }
    $service = $services[$serviceIndex];

    $catRes = get_catalog($service['id']);
    if (!$catRes['ok']) {
        edit_message($chatId, $messageId, sora_error_text($catRes), array('inline_keyboard' => array(
            array(array('text' => '⬅️ Xizmatlar', 'callback_data' => 'sv:0')),
        )));
        return;
    }

    $items = array();
    foreach ($catRes['items'] as $it) {
        if (!empty($it['available'])) {
            $items[] = $it;
        }
    }
    if (count($items) === 0) {
        edit_message($chatId, $messageId, "📭 <b>" . h($service['name']) . "</b> uchun hozircha mavjud mahsulot yo‘q.", array('inline_keyboard' => array(
            array(array('text' => '⬅️ Xizmatlar', 'callback_data' => 'sv:0')),
        )));
        return;
    }

    // Keyingi qadamda i:<index> callback orqali tanlash uchun keshga yozamiz.
    cache_write('view_' . $chatId, array(
        'service_index' => (int) $serviceIndex,
        'service'       => $service,
        'items'         => $items,
    ));

    $perPage = 8;
    $total = count($items);
    $pages = (int) ceil($total / $perPage);
    $page = max(0, min((int) $page, $pages - 1));
    $offset = $page * $perPage;

    $lines = array("<b>" . h($service['name']) . "</b>", '');
    $rows = array();
    $row = array();
    for ($i = $offset; $i < min($offset + $perPage, $total); $i++) {
        $item = $items[$i];
        $lines[] = ($i + 1) . '. ' . h($item['name']) . ' — <b>' . h(money($item['your_price'])) . '</b>';
        $row[] = array('text' => trim_label($item['name'], 20) . ' · ' . number_format((float) $item['your_price'], 0, '.', ' '), 'callback_data' => 'i:' . $i);
        if (count($row) === 2) {
            $rows[] = $row;
            $row = array();
        }
    }
    if (count($row) > 0) {
        $rows[] = $row;
    }

    $nav = array();
    if ($page > 0) {
        $nav[] = array('text' => '⬅️ Oldingi', 'callback_data' => 's:' . $serviceIndex . ':' . ($page - 1));
    }
    if ($page < $pages - 1) {
        $nav[] = array('text' => 'Keyingi ➡️', 'callback_data' => 's:' . $serviceIndex . ':' . ($page + 1));
    }
    if (count($nav) > 0) {
        $rows[] = $nav;
    }
    $rows[] = array(array('text' => '⬅️ Xizmatlar', 'callback_data' => 'sv:0'), array('text' => '🏠 Bosh menyu', 'callback_data' => 'menu'));

    edit_message($chatId, $messageId, implode("\n", $lines), array('inline_keyboard' => $rows));
}

function screen_confirm($chatId, $messageId, $state)
{
    $service = $state['svc'];
    $item = $state['item'];
    $data = isset($state['data']) && is_array($state['data']) ? $state['data'] : array();
    $type = isset($state['type']) ? $state['type'] : 'game';

    $lines = array(
        '<b>🧾 Buyurtmani tasdiqlang</b>',
        '',
        '<b>Xizmat:</b> ' . h($service['name']),
        '<b>Mahsulot:</b> ' . h($item['name']),
    );

    if (!empty($data['quantity'])) {
        $lines[] = '<b>Miqdor:</b> ' . h((string) $data['quantity']);
    }
    if (!empty($data['link'])) {
        $lines[] = '<b>Havola:</b> <code>' . h($data['link']) . '</code>';
    }
    if (!empty($data['player_id'])) {
        $lines[] = '<b>O‘yinchi ID:</b> <code>' . h($data['player_id']) . '</code>';
    }
    if (!empty($data['server'])) {
        $lines[] = '<b>Server:</b> <code>' . h($data['server']) . '</code>';
    }
    if (!empty($data['target'])) {
        $lines[] = '<b>Qabul qiluvchi:</b> <code>' . h($data['target']) . '</code>';
    }
    if (!empty($data['comment'])) {
        $lines[] = '<b>Izoh:</b> ' . h($data['comment']);
    }
    if (!empty($data['kind'])) {
        $lines[] = '<b>Turi:</b> ' . h($data['kind'] === 'premium' ? 'Premium' : 'Stars');
    }
    if (!empty($data['winners'])) {
        $lines[] = '<b>G‘oliblar:</b> ' . h((string) $data['winners']);
    }
    if (!empty($data['months'])) {
        $lines[] = '<b>Muddat:</b> ' . h((string) $data['months']) . ' oy';
    }
    if (!empty($data['days'])) {
        $lines[] = '<b>Kunlar:</b> ' . h((string) $data['days']);
    }

    if ($type === 'smm') {
        $lines[] = '';
        $lines[] = '<b>Narx:</b> birlik uchun ' . h(money($item['your_price'])) . ' · yakuniy summa Sora tomonidan hisoblanadi';
    } else {
        $lines[] = '<b>Narx:</b> ' . h(money($item['your_price']));
    }
    $lines[] = '';
    $lines[] = 'Tasdiqlasangiz, buyurtma SoraPay orqali yuboriladi.';

    $keyboard = array('inline_keyboard' => array(
        array(array('text' => '✅ Buyurtma berish', 'callback_data' => 'confirm')),
        array(array('text' => '⬅️ Orqaga', 'callback_data' => 'back_service'), array('text' => '✖️ Bekor qilish', 'callback_data' => 'cancel')),
    ));

    edit_message($chatId, $messageId, implode("\n", $lines), $keyboard);
}

function order_text($order, $title = '')
{
    $status = isset($order['status']) ? (string) $order['status'] : 'processing';
    if ($status === 'completed') {
        $head = '✅ <b>Buyurtma bajarildi</b>';
    } elseif ($status === 'canceled') {
        $head = '↩️ <b>Buyurtma bekor qilindi</b>';
    } else {
        $head = '⏳ <b>Buyurtma qayta ishlanmoqda</b>';
    }

    $lines = array();
    if ($title !== '') {
        $lines[] = '<b>' . h($title) . '</b>';
        $lines[] = '';
    }
    $lines[] = $head;
    if (!empty($order['ref'])) {
        $lines[] = '<b>Raqam:</b> <code>' . h($order['ref']) . '</code>';
    }
    if (!empty($order['service'])) {
        $lines[] = '<b>Xizmat:</b> ' . h($order['service']);
    }
    if (!empty($order['item'])) {
        $lines[] = '<b>Mahsulot:</b> ' . h($order['item']);
    }
    if (!empty($order['target'])) {
        $lines[] = '<b>Qabul qiluvchi:</b> <code>' . h($order['target']) . '</code>';
    }
    if (isset($order['charged']) && $order['charged'] !== null) {
        $lines[] = '<b>Yechildi:</b> ' . h(money($order['charged']));
    }
    if ($status === 'canceled') {
        $lines[] = !empty($order['refunded'])
            ? '💰 Pul balansga avtomatik qaytarildi.'
            : '⚠️ Buyurtma bajarilmadi.';
    }
    if (!empty($order['number'])) {
        $lines[] = '<b>Telegram raqami:</b> <code>' . h($order['number']) . '</code>';
    }
    if (!empty($order['code'])) {
        $lines[] = '<b>Kirish kodi:</b> <code>' . h($order['code']) . '</code>';
    } elseif (!empty($order['number']) && $status !== 'canceled' && empty($order['code'])) {
        $lines[] = 'Kod hali kelmagan — 5–10 soniyadan so‘ng «Holatni yangilash» tugmasini bosing.';
    }
    if (!empty($order['data']) && is_string($order['data'])) {
        $lines[] = '<b>Mahsulot ma’lumoti:</b>' . "\n" . '<code>' . h($order['data']) . '</code>';
    }
    if (!empty($order['rent']) && is_array($order['rent'])) {
        $rent = $order['rent'];
        if (isset($rent['days'])) {
            $lines[] = '<b>Ijara muddati:</b> ' . h((string) $rent['days']) . ' kun';
        }
        if (!empty($rent['ends_at'])) {
            $lines[] = '<b>Tugash vaqti:</b> ' . h(date('Y-m-d H:i', (int) $rent['ends_at']));
        }
        if (isset($rent['connected']) && $rent['connected']) {
            $lines[] = '✅ Profilga ulangan.';
        } elseif (!empty($rent['nft'])) {
            $lines[] = '<b>NFT:</b> <code>' . h($rent['nft']) . '</code>';
        }
    }

    return implode("\n", $lines);
}

function order_keyboard($order)
{
    $rows = array();
    $status = isset($order['status']) ? (string) $order['status'] : '';
    if ($status === '' || $status === 'processing') {
        if (!empty($order['ref'])) {
            $rows[] = array(array('text' => '🔄 Holatni yangilash', 'callback_data' => 'st:' . $order['ref']));
        }
    }
    $rows[] = array(array('text' => '🏠 Bosh menyu', 'callback_data' => 'menu'));
    return array('inline_keyboard' => $rows);
}

/* ------------------------------------------------------------------------- */
/* Buyurtma oqimi                                                             */
/* ------------------------------------------------------------------------- */

function begin_item_flow($chatId, $messageId, $itemIndex)
{
    $view = cache_read('view_' . $chatId, 600);
    if (!is_array($view) || !isset($view['items'][$itemIndex])) {
        edit_message($chatId, $messageId, "⚠️ Mahsulot topilmadi. Xizmatlar ro‘yxatini qaytadan oching.", back_menu_keyboard());
        return;
    }

    $state = state_get($chatId);
    $service = $view['service'];
    $item = $view['items'][$itemIndex];
    $type = infer_service_type($service);
    $steps = steps_for_type($type, $item);

    $state['svc'] = array('id' => $service['id'], 'name' => $service['name'], 'type' => $type);
    $state['type'] = $type;
    $state['item'] = array(
        'id'         => $item['id'],
        'name'       => $item['name'],
        'price'      => $item['price'],
        'your_price' => $item['your_price'],
    );
    $state['service_index'] = isset($view['service_index']) ? (int) $view['service_index'] : 0;
    $state['data'] = array();
    $state['steps'] = $steps;
    $state['step_index'] = 0;
    unset($state['ref']);
    state_set($chatId, $state);

    if (count($steps) === 0) {
        screen_confirm($chatId, $messageId, $state);
        return;
    }

    ask_step($chatId, $messageId, $state);
}

function ask_step($chatId, $messageId, $state)
{
    $index = isset($state['step_index']) ? (int) $state['step_index'] : 0;
    $steps = isset($state['steps']) && is_array($state['steps']) ? $state['steps'] : array();
    if (!isset($steps[$index])) {
        screen_confirm($chatId, $messageId, $state);
        return;
    }
    $step = $steps[$index];

    if ($step['rule'] === 'kind') {
        $text = $step['prompt'];
        $keyboard = array('inline_keyboard' => array(
            array(
                array('text' => '⭐ Stars', 'callback_data' => 'kind:stars'),
                array('text' => '💎 Premium', 'callback_data' => 'kind:premium'),
            ),
            array(array('text' => '✖️ Bekor qilish', 'callback_data' => 'cancel')),
        ));
    } else {
        $text = $step['prompt'] . "\n\n<i>Bekor qilish uchun /bekor yozing.</i>";
        $keyboard = cancel_keyboard();
    }

    if ($messageId) {
        edit_message($chatId, $messageId, $text, $keyboard);
    } else {
        send_message($chatId, $text, $keyboard);
    }
}

function validate_step_input($rule, $text, $step = array())
{
    $text = trim((string) $text);

    if ($rule === 'optional') {
        if ($text === '-' || strtolower($text) === 'skip' || $text === '') {
            return array('ok' => true, 'value' => '');
        }
        if (strlen($text) > 64 || preg_match('~[\s<>"\'`]~u', $text)) {
            return array('ok' => false, 'error' => 'Qiymat noto‘g‘ri. Qaytadan yuboring yoki «-» deb yozing.');
        }
        return array('ok' => true, 'value' => $text);
    }

    if ($rule === 'username') {
        $clean = ltrim($text, '@');
        if (!preg_match('~^[A-Za-z0-9_]{3,32}$~', $clean)) {
            return array('ok' => false, 'error' => 'Username 3–32 ta harf, raqam yoki _ dan iborat bo‘lishi kerak. Masalan: @durov');
        }
        return array('ok' => true, 'value' => '@' . $clean);
    }

    if ($rule === 'url') {
        if (strlen($text) < 4 || strlen($text) > 200 || preg_match('~[\s<>"\'`]~u', $text)) {
            return array('ok' => false, 'error' => 'Havola noto‘g‘ri. Masalan: https://t.me/kanal');
        }
        if (strpos($text, '@') === 0) {
            $text = 'https://t.me/' . substr($text, 1);
        } elseif (!preg_match('~^https?://~i', $text)) {
            $text = 'https://' . $text;
        }
        $host = parse_url($text, PHP_URL_HOST);
        if (!$host || strpos($host, '.') === false) {
            return array('ok' => false, 'error' => 'Havola noto‘g‘ri. Masalan: https://t.me/kanal');
        }
        return array('ok' => true, 'value' => $text);
    }

    if ($rule === 'player_id') {
        if (!preg_match('~^[A-Za-z0-9_.:-]{3,32}$~', $text)) {
            return array('ok' => false, 'error' => 'ID noto‘g‘ri (3–32 ta harf, raqam yoki _ . : -). Qaytadan yuboring.');
        }
        return array('ok' => true, 'value' => $text);
    }

    if ($rule === 'int') {
        if (!preg_match('~^\d{1,7}$~', $text)) {
            return array('ok' => false, 'error' => 'Butun son yuboring. Masalan: 1000');
        }
        $min = isset($step['min']) ? (int) $step['min'] : 1;
        $max = isset($step['max']) ? (int) $step['max'] : 1000000;
        $value = (int) $text;
        if ($value < $min || $value > $max) {
            return array('ok' => false, 'error' => "Qiymat {$min} – {$max} oralig‘ida bo‘lishi kerak.");
        }
        return array('ok' => true, 'value' => $value);
    }

    return array('ok' => true, 'value' => trim_label($text, 200));
}

function build_order_body($state)
{
    $data = isset($state['data']) && is_array($state['data']) ? $state['data'] : array();
    $type = isset($state['type']) ? $state['type'] : 'game';
    $item = $state['item'];

    $ref = $state['ref'];

    $body = array(
        'service' => $state['svc']['id'],
        'ref'     => $ref,
        'item'    => $item['id'],
    );

    if ($type === 'telegram' || $type === 'gift' || $type === 'nft') {
        $body['target'] = $data['target'];
    } elseif ($type === 'game') {
        $body['player_id'] = $data['player_id'];
        if (!empty($data['server'])) {
            $body['server'] = $data['server'];
        }
    } elseif ($type === 'smm') {
        $body['link'] = $data['link'];
        $body['quantity'] = (int) $data['quantity'];
    } elseif ($type === 'giveaway') {
        $body['kind'] = $data['kind'];
        $body['target'] = $data['target'];
        $body['winners'] = (int) $data['winners'];
        if ($data['kind'] === 'premium' && !empty($data['months'])) {
            $body['months'] = (int) $data['months'];
        } elseif ($data['kind'] === 'stars' && !empty($data['stars'])) {
            $body['stars'] = (int) $data['stars'];
        }
    } elseif ($type === 'nft_rent') {
        $body['days'] = (int) $data['days'];
    }

    if (!empty($data['comment']) && $type === 'gift') {
        $body['comment'] = $data['comment'];
    }

    // SMM va giveaway uchun yakuniy narx miqdorga bog‘liq — price yuborilmaydi.
    if ($type !== 'smm' && $type !== 'giveaway' && !empty($item['price']) && $item['price'] > 0) {
        $body['price'] = (int) round($item['price']);
    }

    return $body;
}

function new_order_ref($chatId)
{
    $time = base_convert((string) time(), 10, 36);
    $rand = substr(bin2hex(random_bytes(3)), 0, 5);
    return 'olmos-' . (int) $chatId . '-' . $time . '-' . $rand;
}

function save_order_history($state, $order)
{
    $orders = isset($state['orders']) && is_array($state['orders']) ? $state['orders'] : array();
    $ref = isset($order['ref']) ? (string) $order['ref'] : '';
    if ($ref === '') {
        return $orders;
    }
    $prev = isset($orders[$ref]) && is_array($orders[$ref]) ? $orders[$ref] : array();
    $orders[$ref] = array(
        'ref'    => $ref,
        'status' => isset($order['status']) ? (string) $order['status'] : 'processing',
        'name'   => !empty($state['svc']['name']) ? $state['svc']['name'] : (isset($prev['name']) ? $prev['name'] : ''),
        'item'   => !empty($state['item']['name']) ? $state['item']['name'] : (isset($prev['item']) ? $prev['item'] : ''),
    );
    if (count($orders) > 5) {
        $orders = array_slice($orders, -5, 5, true);
    }
    return $orders;
}

function place_order($chatId, $messageId)
{
    $state = state_get($chatId);
    if (empty($state['svc']) || empty($state['item'])) {
        edit_message($chatId, $messageId, "⚠️ Buyurtma ma’lumotlari topilmadi. Boshidan boshlang.", back_menu_keyboard());
        return;
    }

    if (empty($state['ref'])) {
        $state['ref'] = new_order_ref($chatId);
        state_set($chatId, $state);
    }

    $body = build_order_body($state);
    edit_message($chatId, $messageId, "⏳ <b>Buyurtma yuborilmoqda...</b>\nRaqam: <code>" . h($state['ref']) . '</code>');

    $res = sora_request('/order', 'POST', $body);
    if (!$res['ok']) {
        $text = sora_error_text($res) . "\n\n<b>Raqam:</b> <code>" . h($state['ref']) . '</code>';
        edit_message($chatId, $messageId, $text, array('inline_keyboard' => array(
            array(array('text' => '🔁 Qayta yuborish', 'callback_data' => 'confirm'), array('text' => '✖️ Bekor qilish', 'callback_data' => 'cancel')),
        )));
        return;
    }

    $order = isset($res['data']['order']) && is_array($res['data']['order']) ? $res['data']['order'] : array();
    if (empty($order['ref'])) {
        $order['ref'] = $state['ref'];
    }

    // Qisqa kutish: processing bo‘lsa, bir necha marta holatni tekshiramiz.
    $tries = 0;
    while (isset($order['status']) && $order['status'] === 'processing' && $tries < 3) {
        $tries++;
        sleep(2);
        $st = sora_request('/status?ref=' . rawurlencode($order['ref']));
        if ($st['ok'] && isset($st['data']['order']) && is_array($st['data']['order'])) {
            $order = $st['data']['order'];
        } else {
            break;
        }
    }

    $state['orders'] = save_order_history($state, $order);
    unset($state['ref'], $state['steps'], $state['step_index'], $state['data'], $state['item'], $state['svc']);
    state_set($chatId, $state);

    $text = order_text($order, '🧾 Buyurtma');
    edit_message($chatId, $messageId, $text, order_keyboard($order));
}

function refresh_order($chatId, $messageId, $ref)
{
    $res = sora_request('/status?ref=' . rawurlencode($ref));
    if (!$res['ok']) {
        edit_message($chatId, $messageId, sora_error_text($res) . "\n\n<b>Raqam:</b> <code>" . h($ref) . '</code>', array('inline_keyboard' => array(
            array(array('text' => '🔄 Holatni yangilash', 'callback_data' => 'st:' . $ref)),
            array(array('text' => '🏠 Bosh menyu', 'callback_data' => 'menu')),
        )));
        return;
    }
    $order = isset($res['data']['order']) && is_array($res['data']['order']) ? $res['data']['order'] : array();
    if (empty($order['ref'])) {
        $order['ref'] = $ref;
    }

    $state = state_get($chatId);
    $state['orders'] = save_order_history($state, $order);
    state_set($chatId, $state);

    edit_message($chatId, $messageId, order_text($order, '🧾 Buyurtma'), order_keyboard($order));
}

/* ------------------------------------------------------------------------- */
/* Buyruqlar                                                                  */
/* ------------------------------------------------------------------------- */

function screen_balance($chatId, $messageId)
{
    $res = sora_request('/me');
    if (!$res['ok']) {
        $text = sora_error_text($res);
        if ($messageId) {
            edit_message($chatId, $messageId, $text, back_menu_keyboard());
        } else {
            send_message($chatId, $text, back_menu_keyboard());
        }
        return;
    }
    $me = $res['data'];
    $lines = array(
        '<b>💰 Hisob</b>',
        '',
        '<b>Balans:</b> ' . h(money(isset($me['balance']) ? $me['balance'] : 0)),
        '<b>Chegirma:</b> ' . h((string) (isset($me['discount_percent']) ? $me['discount_percent'] : 0)) . '%',
        '<b>Bugun sarflandi:</b> ' . h(money(isset($me['spent_today']) ? $me['spent_today'] : 0)),
        '<b>Kunlik limit:</b> ' . (!empty($me['daily_limit']) ? h(money($me['daily_limit'])) : 'Cheksiz'),
    );
    if ($messageId) {
        edit_message($chatId, $messageId, implode("\n", $lines), back_menu_keyboard());
    } else {
        send_message($chatId, implode("\n", $lines), back_menu_keyboard());
    }
}

function screen_orders($chatId, $messageId)
{
    $state = state_get($chatId);
    $orders = isset($state['orders']) && is_array($state['orders']) ? $state['orders'] : array();
    if (count($orders) === 0) {
        $text = "📦 Hali buyurtmalaringiz yo‘q.";
        if ($messageId) {
            edit_message($chatId, $messageId, $text, back_menu_keyboard());
        } else {
            send_message($chatId, $text, back_menu_keyboard());
        }
        return;
    }
    $orders = array_reverse($orders, true);
    $lines = array('<b>📦 Oxirgi buyurtmalar</b>', '');
    $rows = array();
    foreach ($orders as $ref => $order) {
        $status = isset($order['status']) ? $order['status'] : 'processing';
        $mark = $status === 'completed' ? '✅' : ($status === 'canceled' ? '↩️' : '⏳');
        $lines[] = $mark . ' <code>' . h($ref) . '</code> — ' . h(isset($order['name']) ? $order['name'] : '');
        $rows[] = array(array('text' => '🔄 ' . trim_label((isset($order['name']) ? $order['name'] : $ref), 26), 'callback_data' => 'st:' . $ref));
    }
    $rows[] = array(array('text' => '🏠 Bosh menyu', 'callback_data' => 'menu'));
    if ($messageId) {
        edit_message($chatId, $messageId, implode("\n", $lines), array('inline_keyboard' => $rows));
    } else {
        send_message($chatId, implode("\n", $lines), array('inline_keyboard' => $rows));
    }
}

function screen_help($chatId, $messageId)
{
    $text = "<b>🆘 Yordam</b>\n\n"
        . "1. «🛍 Xizmatlar» bo‘limidan xizmatni tanlang.\n"
        . "2. Mahsulotni tanlab, so‘ralgan ma’lumotlarni kiriting.\n"
        . "3. Buyurtmani tasdiqlang — u SoraPay orqali avtomatik bajariladi.\n\n"
        . "<b>Buyruqlar:</b>\n"
        . "/start — bosh menyu\n"
        . "/xizmatlar — xizmatlar ro‘yxati\n"
        . "/balans — balans va chegirma\n"
        . "/holat — buyurtmalar holati\n"
        . "/bekor — joriy amalni bekor qilish\n\n"
        . "Savollar bo‘lsa, admin bilan bog‘laning.";
    if ($messageId) {
        edit_message($chatId, $messageId, $text, back_menu_keyboard());
    } else {
        send_message($chatId, $text, back_menu_keyboard());
    }
}

function handle_command($chatId, $messageId, $text, $firstName)
{
    $parts = preg_split('~\s+~u', trim($text));
    $command = isset($parts[0]) ? strtolower($parts[0]) : '';
    $command = preg_replace('~@.*$~', '', $command);
    $arg = isset($parts[1]) ? trim($parts[1]) : '';

    if ($command === '/start' || $command === '/menu') {
        state_clear($chatId);
        screen_main_menu($chatId, $messageId, $firstName);
        return true;
    }
    if ($command === '/xizmatlar' || $command === '/services') {
        screen_services($chatId, $messageId, 0);
        return true;
    }
    if ($command === '/balans' || $command === '/balance') {
        screen_balance($chatId, $messageId);
        return true;
    }
    if ($command === '/holat' || $command === '/status') {
        if ($arg !== '') {
            refresh_order($chatId, $messageId, $arg);
        } else {
            screen_orders($chatId, $messageId);
        }
        return true;
    }
    if ($command === '/yordam' || $command === '/help') {
        screen_help($chatId, $messageId);
        return true;
    }
    if ($command === '/bekor' || $command === '/cancel') {
        state_clear($chatId);
        send_message($chatId, '✖️ Amal bekor qilindi.', menu_keyboard());
        return true;
    }
    return false;
}

function handle_text_input($chatId, $messageId, $text)
{
    $state = state_get($chatId);
    $steps = isset($state['steps']) && is_array($state['steps']) ? $state['steps'] : array();
    $index = isset($state['step_index']) ? (int) $state['step_index'] : 0;

    if (!isset($steps[$index])) {
        return false;
    }

    $step = $steps[$index];
    if ($step['rule'] === 'kind') {
        edit_message($chatId, $messageId, "Iltimos, yuqoridagi tugmalardan birini tanlang.", array('inline_keyboard' => array(
            array(
                array('text' => '⭐ Stars', 'callback_data' => 'kind:stars'),
                array('text' => '💎 Premium', 'callback_data' => 'kind:premium'),
            ),
            array(array('text' => '✖️ Bekor qilish', 'callback_data' => 'cancel')),
        )));
        return true;
    }

    $check = validate_step_input($step['rule'], $text, $step);
    if (!$check['ok']) {
        edit_message($chatId, $messageId, '⚠️ ' . h($check['error']), cancel_keyboard());
        return true;
    }

    $field = $step['field'];
    $state['data'][$field] = $check['value'];
    $state['step_index'] = $index + 1;

    // Premium giveaway uchun oylar tanlovi (3/6/12) qo‘shiladi.
    if ($state['type'] === 'giveaway' && $field === 'winners') {
        $kind = isset($state['data']['kind']) ? $state['data']['kind'] : 'stars';
        if ($kind === 'premium') {
            $state['steps'][] = array('field' => 'months', 'prompt' => '', 'rule' => 'months');
        } else {
            $state['steps'][] = array('field' => 'stars', 'prompt' => "⭐ Stars miqdorini yuboring.\nMasalan: <code>1000</code>", 'rule' => 'int', 'min' => 1, 'max' => 1000000);
        }
    }

    state_set($chatId, $state);

    if (!isset($state['steps'][$state['step_index']])) {
        screen_confirm($chatId, $messageId, $state);
        return true;
    }

    $next = $state['steps'][$state['step_index']];
    if ($next['rule'] === 'months') {
        edit_message($chatId, $messageId, "📅 <b>Premium muddatini tanlang:</b>", array('inline_keyboard' => array(
            array(
                array('text' => '3 oy', 'callback_data' => 'months:3'),
                array('text' => '6 oy', 'callback_data' => 'months:6'),
                array('text' => '12 oy', 'callback_data' => 'months:12'),
            ),
            array(array('text' => '✖️ Bekor qilish', 'callback_data' => 'cancel')),
        )));
        return true;
    }

    ask_step($chatId, $messageId, $state);
    return true;
}

/* ------------------------------------------------------------------------- */
/* Callback va update handleri                                                */
/* ------------------------------------------------------------------------- */

function handle_callback($callback)
{
    $callbackId = isset($callback['id']) ? (string) $callback['id'] : '';
    $data = isset($callback['data']) ? (string) $callback['data'] : '';
    $message = isset($callback['message']) && is_array($callback['message']) ? $callback['message'] : array();
    $chat = isset($message['chat']) && is_array($message['chat']) ? $message['chat'] : array();
    $chatId = isset($chat['id']) ? (int) $chat['id'] : 0;
    $messageId = isset($message['message_id']) ? (int) $message['message_id'] : 0;

    if ($chatId === 0 || (isset($chat['type']) && $chat['type'] !== 'private')) {
        answer_callback($callbackId, '');
        return;
    }
    answer_callback($callbackId, '');

    $parts = explode(':', $data);
    $action = isset($parts[0]) ? $parts[0] : '';

    if ($action === 'menu') {
        state_clear($chatId);
        screen_main_menu($chatId, $messageId, '');
        return;
    }
    if ($action === 'help') {
        screen_help($chatId, $messageId);
        return;
    }
    if ($action === 'cancel') {
        state_clear($chatId);
        edit_message($chatId, $messageId, '✖️ Amal bekor qilindi.', menu_keyboard());
        return;
    }
    if ($action === 'me') {
        screen_balance($chatId, $messageId);
        return;
    }
    if ($action === 'orders') {
        screen_orders($chatId, $messageId);
        return;
    }
    if ($action === 'sv') {
        screen_services($chatId, $messageId, isset($parts[1]) ? (int) $parts[1] : 0);
        return;
    }
    if ($action === 's') {
        $serviceIndex = isset($parts[1]) ? (int) $parts[1] : -1;
        $page = isset($parts[2]) ? (int) $parts[2] : 0;
        screen_catalog($chatId, $messageId, $serviceIndex, $page);
        return;
    }
    if ($action === 'i') {
        begin_item_flow($chatId, $messageId, isset($parts[1]) ? (int) $parts[1] : -1);
        return;
    }
    if ($action === 'back_service') {
        $state = state_get($chatId);
        $serviceIndex = isset($state['service_index']) ? (int) $state['service_index'] : -1;
        screen_catalog($chatId, $messageId, $serviceIndex, 0);
        return;
    }
    if ($action === 'kind') {
        $kind = isset($parts[1]) ? $parts[1] : '';
        if ($kind !== 'stars' && $kind !== 'premium') {
            return;
        }
        $state = state_get($chatId);
        $state['data']['kind'] = $kind;
        $state['step_index'] = isset($state['step_index']) ? (int) $state['step_index'] + 1 : 0;
        state_set($chatId, $state);
        ask_step($chatId, $messageId, $state);
        return;
    }
    if ($action === 'months') {
        $months = isset($parts[1]) ? (int) $parts[1] : 0;
        if (!in_array($months, array(3, 6, 12), true)) {
            return;
        }
        $state = state_get($chatId);
        $state['data']['months'] = $months;
        $state['step_index'] = isset($state['step_index']) ? (int) $state['step_index'] + 1 : 0;
        state_set($chatId, $state);
        screen_confirm($chatId, $messageId, $state);
        return;
    }
    if ($action === 'confirm') {
        place_order($chatId, $messageId);
        return;
    }
    if ($action === 'st') {
        $ref = isset($parts[1]) ? $parts[1] : '';
        if (preg_match('~^[A-Za-z0-9_.:-]{1,64}$~', $ref)) {
            refresh_order($chatId, $messageId, $ref);
        }
        return;
    }
}

/**
 * Ilova (Vercel) javob beradigan yangilanishlar: to‘lov tasdig‘i (Stars),
 * muvaffaqiyatli to‘lov va Mini App buyurtmalarini tasdiqlash/rad etish tugmalari.
 * Bot domenda ishlaganda ham to‘lov tasdig‘i ilovada davom etishi uchun uzatiladi.
 */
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
        && (string) $update['message']['from']['id'] === $adminId
        && strpos(trim((string) $update['message']['text']), '/panel') === 0) {
        return true;
    }
    return false;
}

function forward_to_app($update)
{
    $target = (string) cfg('APP_WEBHOOK_URL');
    if ($target === '' || strpos($target, 'https://') !== 0) {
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
        $chat = isset($update['callback_query']['message']['chat']) ? $update['callback_query']['message']['chat'] : array();
        if (isset($chat['type']) && $chat['type'] !== 'private') {
            return;
        }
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
    if (!isset($message['text']) || trim((string) $message['text']) === '') {
        return;
    }

    $chatId = (int) $chat['id'];
    // Foydalanuvchi xabarini tahrirlab bo‘lmaydi — javoblarni yangi xabar sifatida yuboramiz.
    $messageId = 0;
    $text = trim((string) $message['text']);
    $firstName = isset($message['from']['first_name']) ? (string) $message['from']['first_name'] : '';

    // Buyruqlar
    if ($text !== '' && $text[0] === '/') {
        if (handle_command($chatId, $messageId, $text, $firstName)) {
            return;
        }
    }

    // Matnli tugmalar (agar foydalanuvchi yozsa)
    $lower = function_exists('mb_strtolower') ? mb_strtolower($text, 'UTF-8') : strtolower($text);
    if ($lower === 'xizmatlar' || $lower === '🛍 xizmatlar') {
        screen_services($chatId, $messageId, 0);
        return;
    }
    if ($lower === 'balans' || $lower === '💰 balans') {
        screen_balance($chatId, $messageId);
        return;
    }
    if ($lower === 'yordam' || $lower === '🆘 yordam') {
        screen_help($chatId, $messageId);
        return;
    }

    // Joriy qadamga javob
    if (handle_text_input($chatId, $messageId, $text)) {
        return;
    }

    send_message($chatId, "Buyruqni tanlang yoki /start ni bosing.", menu_keyboard());
}

/* ------------------------------------------------------------------------- */
/* Kirish nuqtasi                                                             */
/* ------------------------------------------------------------------------- */

$method = isset($_SERVER['REQUEST_METHOD']) ? strtoupper((string) $_SERVER['REQUEST_METHOD']) : 'GET';

if ($method !== 'POST') {
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode(array(
        'ok' => true,
        'service' => 'Olmos Pay Telegram bot',
        'configured' => cfg('TG_BOT_TOKEN') !== '' && cfg('SORA_API_KEY') !== '',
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
