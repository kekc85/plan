<?php
/**
 * AeroPlan W&B - PHP Backend API для хостинга Beget
 * Подключение к MySQL: kekc8584_plan
 */

error_reporting(E_ALL);
ini_set('display_errors', '0');
date_default_timezone_set('Europe/Moscow');

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store, no-cache, must-revalidate, max-age=0');
header('Cache-Control: post-check=0, pre-check=0', false);
header('Pragma: no-cache');
header('Expires: Mon, 26 Jul 1997 05:00:00 GMT');
header('Access-Control-Allow-Origin: *');
header('Access-Control-Allow-Methods: GET, POST, PUT, DELETE, OPTIONS');
header('Access-Control-Allow-Headers: Content-Type, Authorization, X-Requested-With');


if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    http_response_code(200);
    exit;
}

// ----------------------------------------------------
// 1. КОНФИГУРАЦИЯ БАЗЫ ДАННЫХ MYSQL (BEGET)
// ----------------------------------------------------
// Подключение изолированной конфигурации базы данных Beget (если существует)
$configPaths = [
    __DIR__ . '/db_config.php',
    dirname(__DIR__) . '/db_config.php',
    __DIR__ . '/../db_config.php',
    dirname(__DIR__, 2) . '/plan/api/db_config.php',
    dirname(__DIR__, 2) . '/plan/db_config.php',
    ($_SERVER['DOCUMENT_ROOT'] ?? '') . '/plan/api/db_config.php',
    ($_SERVER['DOCUMENT_ROOT'] ?? '') . '/plan/db_config.php',
];
foreach ($configPaths as $cfgFile) {
    if (file_exists($cfgFile)) {
        require_once $cfgFile;
        break;
    }
}

// Автоматическая загрузка .env файла (если он загружен на сервер)
$envPaths = [__DIR__ . '/.env', dirname(__DIR__) . '/.env', __DIR__ . '/../.env'];
foreach ($envPaths as $envFile) {
    if (file_exists($envFile)) {
        $envLines = file($envFile, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES);
        foreach ($envLines as $line) {
            $line = trim($line);
            if (empty($line) || strpos($line, '#') === 0 || strpos($line, '=') === false) continue;
            list($k, $v) = explode('=', $line, 2);
            $k = trim($k);
            $v = trim($v, " \t\n\r\0\x0B'\"");
            $_ENV[$k] = $v;
            putenv("$k=$v");
        }
        break;
    }
}

if (!defined('DB_HOST')) define('DB_HOST', getenv('DB_HOST') ?: ($_ENV['DB_HOST'] ?? 'localhost'));
if (!defined('DB_PORT')) define('DB_PORT', (int)(getenv('DB_PORT') ?: ($_ENV['DB_PORT'] ?? 3306)));
if (!defined('DB_NAME')) define('DB_NAME', getenv('DB_NAME') ?: ($_ENV['DB_NAME'] ?? 'kekc8584_plan'));
if (!defined('DB_USER')) define('DB_USER', getenv('DB_USER') ?: ($_ENV['DB_USER'] ?? 'kekc8584_plan'));
if (!defined('DB_PASS')) define('DB_PASS', getenv('DB_PASSWORD') ?: ($_ENV['DB_PASSWORD'] ?? 'bTe&R3xCLmiH'));
if (!defined('JWT_SECRET')) define('JWT_SECRET', getenv('PLAN_JWT_SECRET') ?: ($_ENV['PLAN_JWT_SECRET'] ?? 'aeroplan_wb_secret_beget_2026_andrey'));

function getAerobagDb() {
    static $abPdo = null;
    if ($abPdo === null) {
        $abUser = getenv('AEROBAG_DB_USER') ?: ($_ENV['AEROBAG_DB_USER'] ?? 'kekc8584_aerobag');
        $abPass = getenv('AEROBAG_DB_PASS') ?: ($_ENV['AEROBAG_DB_PASS'] ?? 'NW_lc_2026');
        $abName = getenv('AEROBAG_DB_NAME') ?: ($_ENV['AEROBAG_DB_NAME'] ?? 'kekc8584_aerobag');
        $abHost = getenv('DB_HOST') ?: ($_ENV['DB_HOST'] ?? 'localhost');
        $abPort = (int)(getenv('DB_PORT') ?: ($_ENV['DB_PORT'] ?? 3306));
        try {
            $dsn = "mysql:host={$abHost};port={$abPort};dbname={$abName};charset=utf8mb4";
            $abPdo = new PDO($dsn, $abUser, $abPass, [
                PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
                PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
                PDO::ATTR_EMULATE_PREPARES => false
            ]);
        } catch (Exception $e) {
            return null;
        }
    }
    return $abPdo;
}


function getFleetMtow($tail, $operator = '') {
    static $fleetData = null;
    if ($fleetData === null) {
        $paths = [
            __DIR__ . '/../../data/fleet_wb.json',
            dirname(__DIR__) . '/data/fleet_wb.json',
            __DIR__ . '/../data/fleet_wb.json',
            __DIR__ . '/fleet_wb.json',
            dirname(__DIR__, 2) . '/loadsheet/fleet_wb.json'
        ];
        foreach ($paths as $p) {
            if (file_exists($p)) {
                $fleetData = json_decode(file_get_contents($p), true);
                break;
            }
        }
    }
    if (!$fleetData || !$tail) return '';
    $cleanTail = preg_replace('/^(RA|РА)[-\s]?/iu', '', trim($tail));
    $cleanTail = preg_replace('/\D/', '', $cleanTail);
    if (!$cleanTail) return '';
    foreach ($fleetData as $k => $c) {
        if (!empty($c['tail']) && $c['tail'] === $cleanTail) {
            if (!empty($c['max_weights']['mtow'])) {
                return (string)$c['max_weights']['mtow'];
            }
        }
    }
    return '';
}

function runDatabaseMigrationsOnce($pdo) {
    $markerFile = __DIR__ . '/.db_schema_v4_ready';
    if (file_exists($markerFile)) {
        return;
    }
    // Разовая автоматическая безопасная миграция колонок в MySQL (если они отсутствуют)
    $migrations = [
        "ALTER TABLE plan_flights ADD COLUMN ac_type VARCHAR(16) NULL AFTER ac_num",
        "ALTER TABLE plan_flights ADD COLUMN unread_changes TEXT NULL",
        "ALTER TABLE plan_flights ADD COLUMN astra_times_sent TINYINT(1) DEFAULT 0",
        "ALTER TABLE plan_flights ADD COLUMN inbound_flight VARCHAR(32) NULL",
        "ALTER TABLE plan_flights ADD COLUMN inbound_dep VARCHAR(16) NULL",
        "ALTER TABLE plan_flights ADD COLUMN inbound_takeoff_time VARCHAR(16) NULL",
        "ALTER TABLE plan_flights ADD COLUMN inbound_landing_calc VARCHAR(16) NULL",
        "ALTER TABLE plan_flights ADD COLUMN inbound_landing_time VARCHAR(16) NULL",
        "ALTER TABLE plan_flights ADD COLUMN outbound_takeoff_time VARCHAR(16) NULL",
        "ALTER TABLE plan_flights ADD COLUMN plane_status VARCHAR(32) NULL",
        "ALTER TABLE plan_flights ADD COLUMN crew_manual TINYINT(1) DEFAULT 0",
        "ALTER TABLE plan_flights ADD COLUMN fuel_confirmed TINYINT(1) DEFAULT 0",
        "ALTER TABLE plan_flights ADD COLUMN mtow_manual TINYINT(1) DEFAULT 0",
        "ALTER TABLE plan_flights ADD COLUMN ldm_auto_applied TINYINT(1) DEFAULT 0",
        "ALTER TABLE plan_flights ADD COLUMN pax_m VARCHAR(16) NULL",
        "ALTER TABLE plan_flights ADD COLUMN pax_f VARCHAR(16) NULL",
        "ALTER TABLE plan_flights ADD COLUMN pax_ch VARCHAR(16) NULL",
        "ALTER TABLE plan_flights ADD COLUMN pax_inf VARCHAR(16) NULL",
        "ALTER TABLE plan_shifts ADD COLUMN deleted_flights TEXT NULL",
        "ALTER TABLE plan_handover_logs ADD COLUMN is_read TINYINT(1) DEFAULT 0",
        "ALTER TABLE plan_handover_logs ADD COLUMN read_at VARCHAR(64) NULL",
        "ALTER TABLE plan_handover_logs ADD COLUMN read_by VARCHAR(128) NULL",
        "ALTER TABLE plan_shift_archives ADD COLUMN audit_logs MEDIUMTEXT NULL AFTER flights_data"
    ];
    foreach ($migrations as $mSql) {
        try {
            $pdo->exec($mSql);
        } catch (Exception $ign) {}
    }

    // Автоматическое обновление имени диспетчера по умолчанию на реальное имя и удаление старых резервных рейсов
    try {
        $pdo->exec("UPDATE plan_users SET full_name = 'Иван Иванов' WHERE username = 'dispatcher' AND full_name = 'Диспетчер по центровке'");
        $pdo->exec("DELETE FROM plan_flights WHERE flight_number LIKE '~%' OR flight_number LIKE '%РЕЗ%' OR flight_number LIKE '%REZ%' OR flight_number LIKE 'РЕ%'");
        $pdo->exec("INSERT IGNORE INTO plan_settings (setting_key, setting_value, updated_at) VALUES ('archive_retention_days', '0', NOW())");
    } catch (Exception $ign) {}

    @file_put_contents($markerFile, date('Y-m-d H:i:s'));
}

function getDb() {
    static $pdo = null;
    if ($pdo === null) {
        try {
            $dsn = "mysql:host=" . DB_HOST . ";port=" . DB_PORT . ";dbname=" . DB_NAME . ";charset=utf8mb4";
            $pdo = new PDO($dsn, DB_USER, DB_PASS, [
                PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
                PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
                PDO::ATTR_EMULATE_PREPARES => false
            ]);
            runDatabaseMigrationsOnce($pdo);
        } catch (Exception $e) {
            http_response_code(500);
            echo json_encode(['detail' => 'Ошибка подключения к MySQL: ' . $e->getMessage()]);
            exit;
        }
    }
    return $pdo;
}


function initAirportsTable($db) {
    static $initialized = false;
    if ($initialized) return;
    try {
        $db->exec("CREATE TABLE IF NOT EXISTS plan_departure_airports (
            code VARCHAR(10) PRIMARY KEY,
            city_name VARCHAR(100) NOT NULL,
            is_enabled TINYINT(1) DEFAULT 1,
            is_custom TINYINT(1) DEFAULT 0,
            sort_order INT DEFAULT 0,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");

        $count = $db->query("SELECT COUNT(*) FROM plan_departure_airports")->fetchColumn();
        if ($count == 0) {
            $defaults = [
                ['KQT', 'Бохтар', 1, 0, 1], ['VRA', 'Варадеро', 1, 0, 2], ['GOI', 'Гоа', 1, 0, 3],
                ['GOX', 'Гоа', 1, 0, 4], ['DYU', 'Душанбе', 1, 0, 5], ['ISB', 'Исламабад', 1, 0, 6],
                ['CCC', 'Кайококо', 1, 0, 7], ['CXR', 'Камрань', 1, 0, 8], ['HOG', 'Ольгин', 1, 0, 9],
                ['REN', 'Оренбург', 1, 0, 10], ['OSS', 'Ош', 1, 0, 11], ['PMW', 'Парламар', 1, 0, 12],
                ['PMV', 'Парламар', 1, 0, 13], ['ROV', 'Ростов', 1, 0, 14], ['XIY', 'Сиань', 1, 0, 15],
                ['AER', 'Сочи', 1, 0, 16], ['SUI', 'Сухум', 1, 0, 17], ['UUD', 'Улан-Удэ', 1, 0, 18],
                ['UTP', 'Утапао', 1, 0, 19], ['LBD', 'Худжант', 1, 0, 20], ['HTA', 'Чита', 1, 0, 21],
                ['SSH', 'Шарм Эль Шейх', 1, 0, 22], ['SVO', 'Москва', 1, 0, 23], ['TAS', 'Ташкент', 1, 0, 24],
                ['NMA', 'Наманган', 1, 0, 25], ['TJU', 'Куляб', 1, 0, 26], ['SKD', 'Самарканд', 1, 0, 27]
            ];
            $stmt = $db->prepare("INSERT IGNORE INTO plan_departure_airports (code, city_name, is_enabled, is_custom, sort_order) VALUES (?, ?, ?, ?, ?)");
            foreach ($defaults as $d) {
                $stmt->execute($d);
            }
        }
        $initialized = true;
    } catch (Exception $e) {}

    $colsToMigrate = ['ac_type', 'unread_changes', 'inbound_flight', 'inbound_dep', 'inbound_takeoff_time', 'inbound_landing_calc', 'inbound_landing_time', 'outbound_takeoff_time', 'plane_status'];
    foreach ($colsToMigrate as $colName) {
        try {
            $db->exec("ALTER TABLE plan_flights ADD COLUMN $colName VARCHAR(64) NULL");
        } catch (Exception $e) {}
    }
}

function normalizePlaneType($rawType) {
    if (empty($rawType)) return '';
    $t = strtoupper(trim((string)$rawType));
    if ($t === '73H' || $t === '73Н') return '738';
    if ($t === '73J' || $t === '73Й') return '739';
    if ($t === 'E90') return '190';
    return $t;
}

function detectPlaneType($rawType = '', $tail = '', $layout = '') {
    if ($rawType) {
        $norm = normalizePlaneType($rawType);
        if ($norm) return $norm;
    }
    static $fleetMap = [
        '73270' => '332',
        '73849' => '333',
        '73273' => '321',
        '73326' => '321',
        '73272' => '772',
        '73347' => '772',
        '73343' => '739',
        '73344' => '739',
        '02740' => '190',
        '02741' => '190',
        '02743' => '190',
        '73269' => '738',
        '73312' => '738',
        '73313' => '738',
        '73314' => '738',
        '73315' => '738',
        '73316' => '738',
        '73317' => '738',
        '73318' => '738',
        '73319' => '738',
        '73321' => '738',
        '73325' => '738'
    ];
    static $layoutMap = [
        '365' => '332',
        '379' => '333',
        '440' => '772',
        '220' => '321',
        '214' => '321',
        '215' => '739',
        '189' => '738',
        '110' => '190'
    ];

    if ($tail) {
        $cleanTail = preg_replace('/\D/', '', str_replace(['RA-', 'RA', '-'], '', (string)$tail));
        if (isset($fleetMap[$cleanTail])) {
            return $fleetMap[$cleanTail];
        }
    }
    if ($layout) {
        $cleanLayout = trim((string)$layout);
        if (isset($layoutMap[$cleanLayout])) {
            return $layoutMap[$cleanLayout];
        }
    }
    return '';
}

function parseTelegramLoad($text, $code = '') {
    if (!$text) {
        return ['cargo' => '', 'mail' => '', 'baggage' => ''];
    }

    $lines = array_values(array_filter(array_map('trim', explode("\n", $text))));
    if (empty($lines)) {
        return ['cargo' => '', 'mail' => '', 'baggage' => ''];
    }

    $codeUpper = $code ? strtoupper(trim($code)) : '';
    $firstLineUpper = strtoupper($lines[0]);
    $secondLineUpper = isset($lines[1]) ? strtoupper($lines[1]) : '';

    // 1. ПРОВЕРКА И ПАРСИНГ ТЕЛЕГРАММЫ FBL (Freight Bill List) / FFM (Manifest)
    $isFblOrFfm = (
        in_array($codeUpper, ['FBL', 'FFM']) ||
        strpos($firstLineUpper, 'FBL') === 0 ||
        strpos($firstLineUpper, 'FFM') === 0 ||
        strpos($secondLineUpper, 'FBL') === 0 ||
        strpos($secondLineUpper, 'FFM') === 0
    );

    if ($isFblOrFfm) {
        $fblItems = [];
        $totalLines = count($lines);
        for ($i = 0; $i < $totalLines; $i++) {
            $line = $lines[$i];
            if (preg_match('/\/T(\d+)K([\d.]+)(?:[A-Z0-9.]+)?\/([A-Z0-9А-Яа-я\s_\-]+)/i', $line, $m)) {
                $pieces = (int)$m[1];
                $rawWeight = (float)$m[2];
                $weightRounded = (int)ceil($rawWeight);
                $nature = strtoupper(trim($m[3]));

                // Проверяем следующую строку на наличие IATA-кода (например /PEF, /PER, /VAL)
                $iataCode = '';
                if ($i + 1 < $totalLines) {
                    $nextLine = $lines[$i + 1];
                    if (preg_match('/^\/([A-Z]{3,4})(?:\/[A-Z]{3,4})*$/i', $nextLine) && strtoupper($nextLine) !== '/LAST') {
                        $iataCode = strtoupper(ltrim($nextLine, '/'));
                        $i++; // пропускаем строку кода
                    }
                }

                if ($iataCode) {
                    $fblItems[] = "{$pieces}/{$weightRounded}/{$iataCode}/{$nature}";
                } else {
                    $fblItems[] = "{$pieces}/{$weightRounded}/{$nature}";
                }
            }
        }
        if (!empty($fblItems)) {
            return [
                'cargo' => implode(', ', $fblItems),
                'mail' => '',
                'baggage' => ''
            ];
        }
    }

    // 2. ПРОВЕРКА И ПАРСИНГ ТЕЛЕГРАММЫ UWS (Unit Weight Signal)
    $isUws = (
        $codeUpper === 'UWS' ||
        strpos($firstLineUpper, 'UWS') === 0 ||
        strpos($secondLineUpper, 'UWS') === 0
    );

    if (!$isUws) {
        return ['cargo' => '', 'mail' => '', 'baggage' => ''];
    }

    $cargoTotal = 0;
    $mailTotal = 0;
    $baggageTotal = 0;
    $hasCargo = false;
    $hasMail = false;
    $hasBaggage = false;

    // Регулярное выражение для строк UWS:
    // -KEJ/154P/C или KEJ/154/C или /154P/C или -KEJ/154K/C или -KEJ/20P/M
    foreach ($lines as $line) {
        if (strtoupper($line) === 'UWS' || preg_match('/^[A-Z0-9]{2,6}\/\d{1,2}\.[A-Z]{3}/i', $line)) {
            continue;
        }

        if (preg_match_all('/(?:^|[-.\/\s])(?:[A-Z]{3}\/)?(\d+)(?:P|K|KG|PC)?\/([CMBE])(?:\b|[\/\s]|$)/i', $line, $matches, PREG_SET_ORDER)) {
            foreach ($matches as $m) {
                $weight = (int)$m[1];
                $type = strtoupper($m[2]);
                if ($type === 'C') { // Cargo
                    $cargoTotal += $weight;
                    $hasCargo = true;
                } elseif ($type === 'M') { // Mail
                    $mailTotal += $weight;
                    $hasMail = true;
                } elseif ($type === 'B' || $type === 'E') { // Baggage / Equipment
                    $baggageTotal += $weight;
                    $hasBaggage = true;
                }
            }
        }
    }

    return [
        'cargo' => ($hasCargo && $cargoTotal > 0) ? (string)$cargoTotal : '',
        'mail' => ($hasMail && $mailTotal > 0) ? (string)$mailTotal : '',
        'baggage' => ($hasBaggage && $baggageTotal > 0) ? (string)$baggageTotal : ''
    ];
}

function parseTelegramCfp($text) {
    $res = ['fuel_taxi' => '', 'fuel_trip' => '', 'fuel_block' => '', 'galley' => ''];
    if (!$text) {
        return $res;
    }

    // 1. TAXI / TAXI/APU
    if (preg_match('/^\s*TAXI(?:\/APU)?\s+(?:[\d.:]+\s+)?(\d+)/mi', $text, $m)) {
        $res['fuel_taxi'] = $m[1];
    }

    // 2. TRIP FUEL
    if (preg_match('/^\s*TRIP(?:\s+FUEL)?\s+(?:[\d.:]+\s+)?(\d+)/mi', $text, $m)) {
        $res['fuel_trip'] = $m[1];
    }

    // 3. TOTAL FUEL / BLOCK FUEL
    if (preg_match('/^\s*(?:TOTAL|BLOCK)(?:\s+FUEL)?\s+(?:[\d.:]+\s+)?(\d+)/mi', $text, $m)) {
        $res['fuel_block'] = $m[1];
    }

    // 4. PANTRY (Кухня, например PANTRY F -> F, PANTRY D -> D)
    if (preg_match('/\bPANTRY\s+([A-Z0-9]+)\b/i', $text, $m)) {
        $res['galley'] = strtoupper($m[1]);
    }

    return $res;
}

// Fallback для заголовков
if (!function_exists('getallheaders')) {
    function getallheaders() {
        $headers = [];
        foreach ($_SERVER as $name => $value) {
            if (substr($name, 0, 5) == 'HTTP_') {
                $headers[str_replace(' ', '-', ucwords(strtolower(str_replace('_', ' ', substr($name, 5)))))] = $value;
            }
        }
        return $headers;
    }
}

function hashPassword($password, $salt = null) {
    if (!$salt) {
        $salt = bin2hex(random_bytes(16));
    }
    $hash = hash_pbkdf2('sha256', $password, $salt, 100000);
    return [$hash, $salt];
}

function verifyPassword($password, $hash, $salt) {
    $test = hash_pbkdf2('sha256', $password, $salt, 100000);
    return hash_equals($test, $hash);
}

function base64UrlEncode($data) {
    return rtrim(strtr(base64_encode($data), '+/', '-_'), '=');
}

function base64UrlDecode($data) {
    return base64_decode(strtr($data, '-_', '+/'));
}

function createJwtToken($payload) {
    $header = json_encode(['alg' => 'HS256', 'typ' => 'JWT']);
    $payload['exp'] = time() + (7 * 24 * 3600);
    $payload['iat'] = time();
    $payloadJson = json_encode($payload);

    $base64Header = base64UrlEncode($header);
    $base64Payload = base64UrlEncode($payloadJson);
    $signature = hash_hmac('sha256', "$base64Header.$base64Payload", JWT_SECRET, true);
    $base64Signature = base64UrlEncode($signature);

    return "$base64Header.$base64Payload.$base64Signature";
}

function verifyJwtToken($token) {
    $parts = explode('.', $token);
    if (count($parts) !== 3) return null;
    list($base64Header, $base64Payload, $base64Signature) = $parts;

    $expectedSig = hash_hmac('sha256', "$base64Header.$base64Payload", JWT_SECRET, true);
    if (!hash_equals(base64UrlEncode($expectedSig), $base64Signature)) {
        return null;
    }

    $payload = json_decode(base64UrlDecode($base64Payload), true);
    if (!$payload || !isset($payload['exp']) || $payload['exp'] < time()) {
        return null;
    }
    return $payload;
}

function getAuthUser() {
    $headers = getallheaders();
    $authHeader = $headers['Authorization'] ?? $headers['authorization'] ?? ($_SERVER['HTTP_AUTHORIZATION'] ?? ($_SERVER['REDIRECT_HTTP_AUTHORIZATION'] ?? ''));
    if (!preg_match('/Bearer\s(\S+)/i', $authHeader, $matches)) {
        http_response_code(401);
        echo json_encode(['detail' => 'Требуется авторизация']);
        exit;
    }
    $payload = verifyJwtToken($matches[1]);
    if (!$payload) {
        http_response_code(401);
        echo json_encode(['detail' => 'Недействительный или истекший токен']);
        exit;
    }
    $db = getDb();
    $stmt = $db->prepare("SELECT id, username, full_name, role, is_active FROM plan_users WHERE id = ?");
    $stmt->execute([$payload['user_id']]);
    $user = $stmt->fetch();
    if (!$user || !$user['is_active']) {
        http_response_code(401);
        echo json_encode(['detail' => 'Пользователь отключен или не найден']);
        exit;
    }
    return $user;
}

function getOptionalAuthUser() {
    $headers = getallheaders();
    $authHeader = $headers['Authorization'] ?? $headers['authorization'] ?? ($_SERVER['HTTP_AUTHORIZATION'] ?? ($_SERVER['REDIRECT_HTTP_AUTHORIZATION'] ?? ''));
    if (!preg_match('/Bearer\s(\S+)/i', $authHeader, $matches)) {
        return null;
    }
    $payload = verifyJwtToken($matches[1]);
    if (!$payload) {
        return null;
    }
    try {
        $db = getDb();
        $stmt = $db->prepare("SELECT id, username, full_name, role, is_active FROM plan_users WHERE id = ?");
        $stmt->execute([$payload['user_id']]);
        $user = $stmt->fetch();
        if ($user && $user['is_active']) {
            return $user;
        }
    } catch (Exception $e) {}
    return null;
}

function getJsonInput() {
    $raw = file_get_contents('php://input');
    return json_decode($raw, true) ?: [];
}

function initLogsTable($db) {
    static $initialized = false;
    if ($initialized) return;
    try {
        $db->exec("CREATE TABLE IF NOT EXISTS plan_system_logs (
            id INT AUTO_INCREMENT PRIMARY KEY,
            level VARCHAR(16) NOT NULL DEFAULT 'INFO',
            module VARCHAR(32) NOT NULL DEFAULT 'system',
            message TEXT NOT NULL,
            details MEDIUMTEXT NULL,
            user_id INT NULL,
            username VARCHAR(64) NULL,
            ip_address VARCHAR(64) NULL,
            created_at VARCHAR(64) NOT NULL,
            INDEX idx_logs_created_at (created_at),
            INDEX idx_logs_level (level),
            INDEX idx_logs_module (module)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");

        $db->exec("CREATE TABLE IF NOT EXISTS plan_settings (
            setting_key VARCHAR(64) PRIMARY KEY,
            setting_value TEXT NOT NULL,
            updated_at VARCHAR(64) NOT NULL
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");

        $db->exec("INSERT IGNORE INTO plan_settings (setting_key, setting_value, updated_at) VALUES ('log_retention_days', '7', NOW())");
        $initialized = true;
    } catch (Exception $e) {}
}

function getClientIp() {
    if (!empty($_SERVER['HTTP_X_FORWARDED_FOR'])) {
        $parts = explode(',', $_SERVER['HTTP_X_FORWARDED_FOR']);
        return trim($parts[0]);
    }
    return $_SERVER['REMOTE_ADDR'] ?? 'unknown';
}

function getSystemSetting($key, $default = '') {
    try {
        $db = getDb();
        initLogsTable($db);
        $stmt = $db->prepare("SELECT setting_value FROM plan_settings WHERE setting_key = ? LIMIT 1");
        $stmt->execute([$key]);
        $row = $stmt->fetch();
        return $row ? $row['setting_value'] : $default;
    } catch (Exception $e) {
        return $default;
    }
}

function setSystemSetting($key, $value) {
    try {
        $db = getDb();
        initLogsTable($db);
        $now = date('Y-m-d H:i:s');
        $stmt = $db->prepare("REPLACE INTO plan_settings (setting_key, setting_value, updated_at) VALUES (?, ?, ?)");
        $stmt->execute([$key, (string)$value, $now]);
    } catch (Exception $e) {}
}

function getLogRetentionDays() {
    $days = (int)getSystemSetting('log_retention_days', '7');
    return ($days >= 1 && $days <= 365) ? $days : 7;
}

function cleanupOldLogs($days = null) {
    try {
        $db = getDb();
        initLogsTable($db);
        if ($days === null) {
            $days = getLogRetentionDays();
        }
        $cutoff = date('Y-m-d H:i:s', strtotime("-$days days"));
        $cutoffIso = date('c', strtotime("-$days days"));
        $stmt = $db->prepare("DELETE FROM plan_system_logs WHERE created_at < ? OR created_at < ?");
        $stmt->execute([$cutoff, $cutoffIso]);
        return $stmt->rowCount();
    } catch (Exception $e) {
        return 0;
    }
}

function logSystemEvent($level, $module, $message, $details = null, $userId = null, $username = null, $ipAddress = null) {
    try {
        $db = getDb();
        initLogsTable($db);
        $level = strtoupper($level ?: 'INFO');
        $module = strtolower($module ?: 'system');
        $now = date('Y-m-d H:i:s');
        if ($details !== null && !is_string($details)) {
            $details = json_encode($details, JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT);
        }
        $stmt = $db->prepare("INSERT INTO plan_system_logs (level, module, message, details, user_id, username, ip_address, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)");
        $stmt->execute([$level, $module, $message, $details, $userId, $username, $ipAddress, $now]);
    } catch (Exception $e) {}
}

function initArchivesTable($db) {
    static $initialized = false;
    if ($initialized) return;
    try {
        $db->exec("CREATE TABLE IF NOT EXISTS plan_shift_archives (
            id INT AUTO_INCREMENT PRIMARY KEY,
            shift_id INT NULL,
            date_interval VARCHAR(64) NOT NULL,
            dispatcher_name VARCHAR(128) NOT NULL,
            snapshot_reason VARCHAR(64) NOT NULL DEFAULT 'handover',
            flights_count INT NOT NULL DEFAULT 0,
            flights_data MEDIUMTEXT NOT NULL,
            audit_logs MEDIUMTEXT NULL,
            shift_metadata TEXT NULL,
            created_at VARCHAR(64) NOT NULL,
            INDEX idx_archives_created (created_at)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
        $db->exec("INSERT IGNORE INTO plan_settings (setting_key, setting_value, updated_at) VALUES ('archive_retention_days', '0', NOW())");
        $initialized = true;
    } catch (Exception $e) {}
}

function getArchiveRetentionDays() {
    $raw = getSystemSetting('archive_retention_days', '0');
    $days = (int)$raw;
    if ($days <= 0) return 0; // 0 = бессрочное хранение
    return min(3650, $days);
}

function cleanupOldArchives($days = null) {
    try {
        $db = getDb();
        initArchivesTable($db);
        initAuditLogsTable($db);
        if ($days === null) {
            $days = getArchiveRetentionDays();
        }
        $days = (int)$days;
        if ($days <= 0) {
            return ['deleted_archives' => 0, 'deleted_audit_logs' => 0];
        }
        $cutoff = date('Y-m-d H:i:s', strtotime("-$days days"));

        $stmtArch = $db->prepare("DELETE FROM plan_shift_archives WHERE SUBSTR(REPLACE(created_at, 'T', ' '), 1, 19) < ?");
        $stmtArch->execute([$cutoff]);
        $deletedArchives = $stmtArch->rowCount();

        // Не удаляем историю правок для рейсов, которые всё ещё находятся в активном плане
        $stmtAudit = $db->prepare("
            DELETE FROM plan_flight_audit_logs
            WHERE SUBSTR(REPLACE(created_at, 'T', ' '), 1, 19) < ?
              AND flight_id NOT IN (SELECT id FROM plan_flights)
        ");
        $stmtAudit->execute([$cutoff]);
        $deletedAuditLogs = $stmtAudit->rowCount();

        return ['deleted_archives' => $deletedArchives, 'deleted_audit_logs' => $deletedAuditLogs];
    } catch (Exception $e) {
        return ['deleted_archives' => 0, 'deleted_audit_logs' => 0];
    }
}

function collectAuditLogsForFlights($db, $flights, $untilCreatedAt = null) {
    if (empty($flights) || !is_array($flights)) return [];
    initAuditLogsTable($db);

    $flightIds = [];
    $flightPairs = [];
    $flightDates = [];
    foreach ($flights as $f) {
        if (!is_array($f)) continue;
        $fId = trim((string)($f['id'] ?? ''));
        if ($fId !== '') {
            $flightIds[$fId] = true;
        }
        $rawNum = $f['flight_number'] ?? ($f['flight'] ?? '');
        $cleanNum = strtoupper(str_replace(['-', ' '], '', trim((string)$rawNum)));
        $fDate = trim((string)($f['flight_date'] ?? ''));
        if ($cleanNum !== '' && $fDate !== '') {
            $flightPairs["{$cleanNum}_{$fDate}"] = true;
            $flightDates[$fDate] = true;
        }
    }

    if (empty($flightIds) && empty($flightPairs)) {
        return [];
    }

    $untilStr = null;
    $minStr = null;
    if (!empty($untilCreatedAt)) {
        $untilStr = substr(str_replace('T', ' ', trim((string)$untilCreatedAt)), 0, 19);
        $ts = strtotime($untilStr);
        if ($ts !== false) {
            // Ограничиваем фолбэк-поиск по ДД.ММ окном в 7 дней до снимка, чтобы исключить прошлогодние совпадения
            $minStr = date('Y-m-d H:i:s', $ts - 7 * 86400);
        }
    }

    $byId = [];
    $cols = "id, flight_id, flight_number, flight_date, field_name, field_label, old_val, new_val, changed_by, user_id, created_at";

    // 1. Поиск по точному flight_id
    if (!empty($flightIds)) {
        $idsList = array_keys($flightIds);
        foreach (array_chunk($idsList, 100) as $chunk) {
            $ph = implode(',', array_fill(0, count($chunk), '?'));
            $sql = "SELECT $cols FROM plan_flight_audit_logs WHERE flight_id IN ($ph)";
            $params = $chunk;
            if ($untilStr !== null) {
                $sql .= " AND SUBSTR(REPLACE(created_at, 'T', ' '), 1, 19) <= ?";
                $params[] = $untilStr;
            }
            $stmt = $db->prepare($sql);
            $stmt->execute($params);
            foreach ($stmt->fetchAll() as $row) {
                $byId[(int)$row['id']] = $row;
            }
        }
    }

    // 2. Фолбэк-поиск по номеру и дате рейса в 7-дневном окне
    if (!empty($flightDates) && !empty($flightPairs)) {
        $datesList = array_keys($flightDates);
        foreach (array_chunk($datesList, 50) as $chunk) {
            $ph = implode(',', array_fill(0, count($chunk), '?'));
            $sql = "SELECT $cols FROM plan_flight_audit_logs WHERE flight_date IN ($ph)";
            $params = $chunk;
            if ($minStr !== null) {
                $sql .= " AND SUBSTR(REPLACE(created_at, 'T', ' '), 1, 19) >= ?";
                $params[] = $minStr;
            }
            if ($untilStr !== null) {
                $sql .= " AND SUBSTR(REPLACE(created_at, 'T', ' '), 1, 19) <= ?";
                $params[] = $untilStr;
            }
            $stmt = $db->prepare($sql);
            $stmt->execute($params);
            foreach ($stmt->fetchAll() as $row) {
                $rId = (int)$row['id'];
                if (isset($byId[$rId])) continue;
                $cNum = strtoupper(str_replace(['-', ' '], '', trim((string)($row['flight_number'] ?? ''))));
                $cDate = trim((string)($row['flight_date'] ?? ''));
                if (isset($flightPairs["{$cNum}_{$cDate}"])) {
                    $byId[$rId] = $row;
                }
            }
        }
    }

    $result = array_values($byId);
    usort($result, function ($a, $b) {
        return (int)$b['id'] <=> (int)$a['id'];
    });
    return $result;
}

function sendTelegramNotification($text, $category = 'errors') {
    $token = trim(getSystemSetting('tg_bot_token', ''));
    $chatId = trim(getSystemSetting('tg_chat_id', ''));
    if (!$token || !$chatId) return false;

    if ($category === 'errors' && getSystemSetting('tg_notify_errors', '1') !== '1') return false;
    if ($category === 'handover' && getSystemSetting('tg_notify_handover', '1') !== '1') return false;
    if ($category === 'aviabit' && getSystemSetting('tg_notify_aviabit', '1') !== '1') return false;

    $url = "https://api.telegram.org/bot{$token}/sendMessage";
    $payload = json_encode([
        'chat_id' => $chatId,
        'text' => $text,
        'parse_mode' => 'HTML',
        'disable_web_page_preview' => true
    ]);

    $opts = [
        'http' => [
            'method' => 'POST',
            'header' => "Content-Type: application/json\r\nUser-Agent: AeroPlan-WB-Monitor\r\n",
            'content' => $payload,
            'timeout' => 5,
            'ignore_errors' => true
        ]
    ];
    $ctx = stream_context_create($opts);
    @file_get_contents($url, false, $ctx);
    return true;
}

function createShiftSnapshot($shiftId, $dateInterval, $dispatcherName, $reason, $flights, $metadata = null) {
    try {
        $db = getDb();
        initArchivesTable($db);
        initAuditLogsTable($db);
        $now = date('Y-m-d H:i:s');
        $flightsJson = json_encode($flights, JSON_UNESCAPED_UNICODE);
        $auditLogs = collectAuditLogsForFlights($db, $flights, $now);
        $auditLogsJson = json_encode($auditLogs, JSON_UNESCAPED_UNICODE) ?: '[]';
        $metaJson = $metadata ? json_encode($metadata, JSON_UNESCAPED_UNICODE) : null;
        $count = count($flights);

        $stmt = $db->prepare("INSERT INTO plan_shift_archives (shift_id, date_interval, dispatcher_name, snapshot_reason, flights_count, flights_data, audit_logs, shift_metadata, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)");
        $stmt->execute([$shiftId, $dateInterval, $dispatcherName, $reason, $count, $flightsJson, $auditLogsJson, $metaJson, $now]);
        $newId = (int)$db->lastInsertId();

        logSystemEvent('INFO', 'shift', "Создан архивный снимок смены '$dateInterval' (причина: $reason, рейсов: $count, правок: " . count($auditLogs) . ")", null, null, $dispatcherName);

        if (getArchiveRetentionDays() > 0) {
            cleanupOldArchives();
        }
        return $newId;
    } catch (Exception $e) {
        return 0;
    }
}

function getShiftArchives($limit = 50, $offset = 0, $search = null, $dateFrom = null, $dateTo = null) {
    try {
        $db = getDb();
        initArchivesTable($db);
        initAuditLogsTable($db);
        $limit = max(1, min(200, (int)$limit));
        $offset = max(0, (int)$offset);

        $where = [];
        $params = [];
        if ($search !== null && trim($search) !== '') {
            $q = '%' . trim($search) . '%';
            $where[] = "(date_interval LIKE ? OR dispatcher_name LIKE ? OR CAST(id AS CHAR) LIKE ?)";
            $params[] = $q;
            $params[] = $q;
            $params[] = $q;
        }
        if ($dateFrom !== null && trim($dateFrom) !== '') {
            $where[] = "SUBSTR(REPLACE(created_at, 'T', ' '), 1, 10) >= ?";
            $params[] = trim($dateFrom);
        }
        if ($dateTo !== null && trim($dateTo) !== '') {
            $where[] = "SUBSTR(REPLACE(created_at, 'T', ' '), 1, 10) <= ?";
            $params[] = trim($dateTo);
        }

        $whereSql = !empty($where) ? ('WHERE ' . implode(' AND ', $where)) : '';

        $countStmt = $db->prepare("SELECT COUNT(*) FROM plan_shift_archives $whereSql");
        $countStmt->execute($params);
        $total = (int)$countStmt->fetchColumn();

        $sizeStmt = $db->query("SELECT COALESCE(SUM(OCTET_LENGTH(COALESCE(flights_data, '')) + OCTET_LENGTH(COALESCE(audit_logs, '')) + OCTET_LENGTH(COALESCE(shift_metadata, ''))), 0) FROM plan_shift_archives");
        $totalSizeBytes = (int)$sizeStmt->fetchColumn();

        $auditCountStmt = $db->query("SELECT COUNT(*) FROM plan_flight_audit_logs");
        $auditTableRows = (int)$auditCountStmt->fetchColumn();

        $sql = "SELECT id, shift_id, date_interval, dispatcher_name, snapshot_reason, flights_count, shift_metadata, created_at,
                       (OCTET_LENGTH(COALESCE(flights_data, '')) + OCTET_LENGTH(COALESCE(audit_logs, '')) + OCTET_LENGTH(COALESCE(shift_metadata, ''))) AS size_bytes,
                       (audit_logs IS NOT NULL) AS has_audit_logs
                FROM plan_shift_archives
                $whereSql
                ORDER BY id DESC
                LIMIT ? OFFSET ?";
        $stmt = $db->prepare($sql);
        $pIdx = 1;
        foreach ($params as $p) {
            $stmt->bindValue($pIdx++, $p);
        }
        $stmt->bindValue($pIdx++, $limit, PDO::PARAM_INT);
        $stmt->bindValue($pIdx++, $offset, PDO::PARAM_INT);
        $stmt->execute();
        $rows = $stmt->fetchAll();
        foreach ($rows as &$r) {
            $r['size_bytes'] = (int)($r['size_bytes'] ?? 0);
            $r['has_audit_logs'] = !empty($r['has_audit_logs']);
            if (!empty($r['shift_metadata'])) {
                $r['shift_metadata'] = json_decode($r['shift_metadata'], true) ?: $r['shift_metadata'];
            }
        }
        return [
            'archives' => $rows,
            'total' => $total,
            'total_size_bytes' => $totalSizeBytes,
            'audit_table_rows' => $auditTableRows
        ];
    } catch (Exception $e) {
        return [
            'archives' => [],
            'total' => 0,
            'total_size_bytes' => 0,
            'audit_table_rows' => 0
        ];
    }
}

function getShiftArchiveById($id) {
    try {
        $db = getDb();
        initArchivesTable($db);
        $stmt = $db->prepare("SELECT * FROM plan_shift_archives WHERE id = ?");
        $stmt->execute([(int)$id]);
        $row = $stmt->fetch();
        if (!$row) return null;
        if (!empty($row['flights_data'])) {
            $row['flights_data'] = json_decode($row['flights_data'], true) ?: [];
        } else {
            $row['flights_data'] = [];
        }
        if (array_key_exists('audit_logs', $row) && $row['audit_logs'] !== null) {
            $decodedAudit = json_decode($row['audit_logs'], true);
            $row['audit_logs'] = is_array($decodedAudit) ? $decodedAudit : [];
        } else {
            // Для старых снимков, сделанных до обновления, подтягиваем историю из таблицы аудита на момент снимка
            $row['audit_logs'] = collectAuditLogsForFlights($db, $row['flights_data'], $row['created_at'] ?? null);
        }
        if (!empty($row['shift_metadata'])) {
            $row['shift_metadata'] = json_decode($row['shift_metadata'], true) ?: $row['shift_metadata'];
        }
        return $row;
    } catch (Exception $e) {
        return null;
    }
}

function deleteShiftArchive($id) {
    try {
        $db = getDb();
        initArchivesTable($db);
        $stmt = $db->prepare("DELETE FROM plan_shift_archives WHERE id = ?");
        $stmt->execute([(int)$id]);
        return true;
    } catch (Exception $e) {
        return false;
    }
}

function initAuditLogsTable($db) {
    static $initialized = false;
    if ($initialized) return;
    try {
        $db->exec("CREATE TABLE IF NOT EXISTS plan_flight_audit_logs (
            id INT AUTO_INCREMENT PRIMARY KEY,
            flight_id VARCHAR(64) NOT NULL,
            flight_number VARCHAR(32) NOT NULL,
            flight_date VARCHAR(16) NULL,
            field_name VARCHAR(64) NOT NULL,
            field_label VARCHAR(64) NULL,
            old_val TEXT NULL,
            new_val TEXT NULL,
            changed_by VARCHAR(128) NOT NULL,
            user_id INT NULL,
            created_at VARCHAR(64) NOT NULL,
            INDEX idx_flight_history (flight_number, flight_date),
            INDEX idx_flight_id (flight_id),
            INDEX idx_audit_created (created_at)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
        $initialized = true;
    } catch (Exception $e) {}
}

function getFlightFieldLabel($field) {
    $labels = [
        'flight' => '№ Рейса',
        'flight_number' => '№ Рейса',
        'flight_date' => 'Дата рейса',
        'time' => 'Время вылета',
        'departure_time' => 'Время вылета',
        'release_time' => 'Время выпуска (-40м)',
        'route_city' => 'Город маршрута',
        'route_airports' => 'Аэропорты маршрута',
        'ac_num' => 'Бортовой номер',
        'ac_type' => 'Тип ВС',
        'ac_config' => 'Компоновка',
        'pax' => 'Пассажиры (PAX)',
        'pax_ch' => 'Дети (РБ)',
        'pax_inf' => 'Младенцы (РМ)',
        'crew' => 'Экипаж',
        'fuel_block' => 'Топливо Block',
        'fuel_trip' => 'Топливо Trip',
        'fuel_taxi' => 'Топливо Taxi',
        'fuel_confirmed' => 'Топливо подтверждено',
        'dow' => 'DOW (Сухой вес)',
        'doi' => 'DOI (Индекс)',
        'galley' => 'Кухня (Galley)',
        'mtow' => 'MTOW',
        'cargo' => 'Груз (Cargo)',
        'mail' => 'Почта (Mail)',
        'baggage' => 'Багаж',
        'lir_sent' => 'Чекбокс LIR',
        'szv_sent' => 'Чекбокс СЗВ',
        'ldm_sent' => 'Чекбокс LDM',
        'astra_times_sent' => 'Чекбокс Времена',
        'status' => 'Статус рейса',
        'notes' => 'Примечания / Заметки',
        'inbound_flight' => 'Прибывающий рейс',
        'inbound_takeoff_time' => 'Взлет входящего',
        'inbound_landing_time' => 'Посадка входящего',
        'outbound_takeoff_time' => 'Фактический вылет',
        'plane_status' => 'Движение борта'
    ];
    return $labels[$field] ?? $field;
}

function recordFlightBatchChanges($db, $changes) {
    if (empty($changes)) return;
    initAuditLogsTable($db);
    $now = date('Y-m-d H:i:s');
    $stmt = $db->prepare("
        INSERT INTO plan_flight_audit_logs (
            flight_id, flight_number, flight_date, field_name, field_label,
            old_val, new_val, changed_by, user_id, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ");
    foreach ($changes as $c) {
        $oldVal = isset($c['old_val']) ? trim((string)$c['old_val']) : '';
        $newVal = isset($c['new_val']) ? trim((string)$c['new_val']) : '';
        if ($oldVal === $newVal) continue;
        $fieldName = $c['field_name'] ?? '';
        $fieldLabel = getFlightFieldLabel($fieldName);
        $stmt->execute([
            (string)($c['flight_id'] ?? ''),
            (string)($c['flight_number'] ?? ''),
            (string)($c['flight_date'] ?? ''),
            $fieldName,
            $fieldLabel,
            $oldVal,
            $newVal,
            (string)($c['changed_by'] ?? 'Диспетчер по центровке'),
            $c['user_id'] ?? null,
            $now
        ]);
    }
}

function getFlightAuditHistory($flightId = null, $flightNumber = null, $flightDate = null, $limit = 100) {
    try {
        $db = getDb();
        initAuditLogsTable($db);
        $conditions = [];
        $params = [];

        if (!empty($flightId)) {
            $conditions[] = "flight_id = ?";
            $params[] = (string)$flightId;
        } elseif (!empty($flightNumber)) {
            $cleanNum = strtoupper(str_replace(['-', ' '], '', trim($flightNumber)));
            $conditions[] = "REPLACE(REPLACE(UPPER(flight_number), '-', ''), ' ', '') = ?";
            $params[] = $cleanNum;
            if (!empty($flightDate)) {
                $conditions[] = "flight_date = ?";
                $params[] = trim((string)$flightDate);
            }
        }

        $whereClause = !empty($conditions) ? ('WHERE ' . implode(' AND ', $conditions)) : '';
        $limit = max(1, min(500, (int)$limit));

        $sql = "SELECT id, flight_id, flight_number, flight_date, field_name, field_label,
                       old_val, new_val, changed_by, user_id, created_at
                FROM plan_flight_audit_logs
                $whereClause
                ORDER BY id DESC
                LIMIT $limit";
        $stmt = $db->prepare($sql);
        $stmt->execute($params);
        return $stmt->fetchAll();
    } catch (Exception $e) {
        return [];
    }
}

// ----------------------------------------------------
// 2. МАРШРУТИЗАЦИЯ
// ----------------------------------------------------
$uri = $_SERVER['REQUEST_URI'] ?? '';
$path = parse_url($uri, PHP_URL_PATH) ?? '';

$route = '';
if (preg_match('#/(?:plan_2|plan_test|plan)?/?api(?:/|$)(.*)#', $path, $m)) {
    $route = '/' . trim($m[1], '/');
} elseif (preg_match('#/api(?:/|$)(.*)#', $path, $m)) {
    $route = '/' . trim($m[1], '/');
} else {
    $route = '/' . trim($path, '/');
}
if (($route === '' || $route === '/index.php' || $route === '/') && isset($_GET['route'])) {
    $route = '/' . trim($_GET['route'], '/');
}

if ($route === '/' || $route === '') $route = '/health';

// ----------------------------------------------------
// ЭНДПОИНТ: /health
// ----------------------------------------------------



if ($route === '/health') {
    try {
        $db = getDb();
        $dbStatus = 'connected';
    } catch (Exception $e) {
        $dbStatus = 'error: ' . $e->getMessage();
    }
    echo json_encode([
        'status' => 'ok',
        'service' => 'AeroPlan W&B Beget API',
        'database' => $dbStatus,
        'version' => '1.0.14',
        'time_msk' => date('H:i:s')
    ]);
    exit;
}

// ----------------------------------------------------
// ЭНДПОИНТ: /auth/login
// ----------------------------------------------------
if ($route === '/auth/login') {
    $input = getJsonInput();
    $username = trim($input['username'] ?? '');
    $password = $input['password'] ?? '';

    $db = getDb();
    $stmt = $db->prepare("SELECT * FROM plan_users WHERE username = ?");
    $stmt->execute([$username]);
    $user = $stmt->fetch();

    $isValid = false;
    if ($user) {
        $isValid = verifyPassword($password, $user['password_hash'], $user['salt']);
        
        // Автоматическое обновление хешей начальных аккаунтов при первом входе
        if (!$isValid) {
            if ($username === 'admin' && $password === 'admin123') {
                list($newHash, $newSalt) = hashPassword('admin123');
                $db->prepare("UPDATE plan_users SET password_hash = ?, salt = ? WHERE username = 'admin'")->execute([$newHash, $newSalt]);
                $isValid = true;
            } elseif ($username === 'dispatcher' && $password === 'dispatch123') {
                list($newHash, $newSalt) = hashPassword('dispatch123');
                $db->prepare("UPDATE plan_users SET password_hash = ?, salt = ? WHERE username = 'dispatcher'")->execute([$newHash, $newSalt]);
                $isValid = true;
            }
        }
    } else {
        // Если таблица была пустой - создаем базовых пользователей
        if ($username === 'admin' && $password === 'admin123') {
            list($newHash, $newSalt) = hashPassword('admin123');
            $db->prepare("INSERT INTO plan_users (username, password_hash, salt, full_name, role, is_active, created_at) VALUES (?, ?, ?, ?, 'admin', 1, ?)")->execute(['admin', $newHash, $newSalt, 'Администратор системы', date('Y-m-d H:i:s')]);
            $stmt = $db->prepare("SELECT * FROM plan_users WHERE username = 'admin'");
            $stmt->execute();
            $user = $stmt->fetch();
            $isValid = true;
        } elseif ($username === 'dispatcher' && $password === 'dispatch123') {
            list($newHash, $newSalt) = hashPassword('dispatch123');
            $db->prepare("INSERT INTO plan_users (username, password_hash, salt, full_name, role, is_active, created_at) VALUES (?, ?, ?, ?, 'dispatcher', 1, ?)")->execute(['dispatcher', $newHash, $newSalt, 'Диспетчер по центровке', date('Y-m-d H:i:s')]);
            $stmt = $db->prepare("SELECT * FROM plan_users WHERE username = 'dispatcher'");
            $stmt->execute();
            $user = $stmt->fetch();
            $isValid = true;
        }
    }

    $clientIp = getClientIp();

    if (!$user || !$isValid) {
        logSystemEvent('WARN', 'auth', "Неудачная попытка входа с логином '$username'", null, null, $username, $clientIp);
        http_response_code(401);
        echo json_encode(['detail' => 'Неверный логин или пароль']);
        exit;
    }

    if (!$user['is_active']) {
        logSystemEvent('WARN', 'auth', "Попытка входа в заблокированную учетную запись '{$user['username']}'", null, $user['id'], $user['username'], $clientIp);
        http_response_code(403);
        echo json_encode(['detail' => 'Учетная запись отключена']);
        exit;
    }

    logSystemEvent('INFO', 'auth', "Пользователь '{$user['username']}' ({$user['full_name']}) успешно вошел в систему", null, $user['id'], $user['username'], $clientIp);

    $token = createJwtToken([
        'user_id' => $user['id'],
        'username' => $user['username'],
        'role' => $user['role'],
        'full_name' => $user['full_name']
    ]);

    echo json_encode([
        'token' => $token,
        'user' => [
            'id' => (int)$user['id'],
            'username' => $user['username'],
            'full_name' => $user['full_name'],
            'role' => $user['role']
        ]
    ]);
    exit;
}

// ----------------------------------------------------
// ЭНДПОИНТ: /auth/me
// ----------------------------------------------------
if ($route === '/auth/me') {
    $user = getAuthUser();
    echo json_encode(['user' => $user]);
    exit;
}

// ----------------------------------------------------
// ЭНДПОИНТ: /users/active (Список активных пользователей)
// ----------------------------------------------------
if ($route === '/users/active') {
    getAuthUser();
    $db = getDb();
    $stmt = $db->query("SELECT id, username, full_name, role FROM plan_users WHERE is_active = 1 AND LOWER(username) NOT IN ('dispatcher') ORDER BY full_name ASC, username ASC");
    echo json_encode(['users' => $stmt->fetchAll()]);
    exit;
}

// ----------------------------------------------------
// ЭНДПОИНТ: /shift/version (Быстрая проверка версии для Smart Polling)
// ----------------------------------------------------
if ($route === '/shift/version') {
    $db = getDb();
    $stmt = $db->query("SELECT id FROM plan_shifts WHERE status = 'active' ORDER BY id DESC LIMIT 1");
    $shift = $stmt->fetch();
    $shiftId = $shift ? (int)$shift['id'] : null;

    $stat = $db->query("SELECT COUNT(*) as cnt, MAX(updated_at) as max_upd FROM plan_flights")->fetch();
    $cnt = $stat ? (int)($stat['cnt'] ?? 0) : 0;
    $maxUpd = $stat ? (string)($stat['max_upd'] ?? '') : '';

    $lastHandover = $db->query("SELECT id, is_read, handover_time FROM plan_handover_logs ORDER BY id DESC LIMIT 1")->fetch();
    $hId = $lastHandover ? ($lastHandover['id'] ?? 0) : 0;
    $hRead = $lastHandover ? ($lastHandover['is_read'] ?? 0) : 0;
    $hTime = $lastHandover ? ($lastHandover['handover_time'] ?? '') : '';
    $hSig = "{$hId}_{$hRead}_{$hTime}";

    $versionSig = "s{$shiftId}_c{$cnt}_u{$maxUpd}_h{$hSig}";
    echo json_encode([
        'shift_id' => $shiftId,
        'flights_count' => $cnt,
        'updated_at' => $maxUpd,
        'version' => $versionSig
    ]);
    exit;
}

// ----------------------------------------------------
// ЭНДПОИНТ: /shift/current
// ----------------------------------------------------
// ----------------------------------------------------
// Роут: /aerobag/flights (Общая база рейсов AeroBag для plan_2)
// ----------------------------------------------------
if ($route === '/aerobag/flights') {
    $abDb = getAerobagDb();
    if (!$abDb) {
        echo json_encode(['success' => false, 'error' => 'База данных AeroBag недоступна']);
        exit;
    }
    
    $method = $_SERVER['REQUEST_METHOD'];
    
    if ($method === 'GET') {
        $limit = isset($_GET['limit']) ? min(500, max(1, (int)$_GET['limit'])) : 100;
        $date = trim($_GET['date'] ?? '');
        $flightNo = trim($_GET['flight'] ?? '');
        
        $sql = "SELECT * FROM flights WHERE 1=1";
        $params = [];
        if (!empty($date)) {
            $sql .= " AND flight_date = ?";
            $params[] = $date;
        }
        if (!empty($flightNo)) {
            $sql .= " AND flight_no LIKE ?";
            $params[] = "%" . $flightNo . "%";
        }
        $sql .= " ORDER BY flight_date DESC, created_at DESC LIMIT " . $limit;
        
        $stmt = $abDb->prepare($sql);
        $stmt->execute($params);
        $rows = $stmt->fetchAll();
        
        $flights = [];
        foreach ($rows as $r) {
            $flights[] = [
                'id' => $r['id'],
                'airline' => $r['airline'],
                'flight_no' => $r['flight_no'],
                'date' => $r['flight_date'],
                'from' => $r['airport_from'],
                'to' => $r['airport_to'],
                'men' => (int)$r['men'],
                'women' => (int)$r['women'],
                'rb' => (int)$r['rb'],
                'rm' => (int)$r['rm'],
                'pax' => (int)$r['pax'],
                'bag_pcs' => (int)$r['bag_pcs'],
                'bag_weight' => (float)$r['bag_weight'],
                'hb_weight' => (float)$r['hb_weight'],
                'source' => $r['source'],
                'active' => (bool)$r['active']
            ];
        }
        echo json_encode(['success' => true, 'flights' => $flights, 'total' => count($flights)]);
        exit;
    }
    
    if ($method === 'POST') {
        $input = getJsonInput();
        $flightsData = is_array($input) ? ($input['flights'] ?? $input) : [];
        if (!is_array($flightsData) || empty($flightsData)) {
            echo json_encode(['success' => false, 'error' => 'Нет данных для сохранения']);
            exit;
        }
        if (isset($flightsData['flight_no']) || isset($flightsData['flight'])) {
            $flightsData = [$flightsData];
        }
        
        $sql = "INSERT INTO flights (
                    id, airline, flight_no, flight_date, airport_from, airport_to, 
                    men, women, rb, rm, pax, bag_pcs, bag_weight, hb_weight, source, active
                ) VALUES (
                    :id, :airline, :flight_no, :flight_date, :airport_from, :airport_to, 
                    :men, :women, :rb, :rm, :pax, :bag_pcs, :bag_weight, :hb_weight, :source, :active
                )
                ON DUPLICATE KEY UPDATE 
                    airline = VALUES(airline),
                    men = VALUES(men),
                    women = VALUES(women),
                    rb = VALUES(rb),
                    rm = VALUES(rm),
                    pax = VALUES(pax),
                    bag_pcs = VALUES(bag_pcs),
                    bag_weight = VALUES(bag_weight),
                    hb_weight = VALUES(hb_weight),
                    source = VALUES(source),
                    active = VALUES(active)";
                    
        $stmt = $abDb->prepare($sql);
        $savedCount = 0;
        
        foreach ($flightsData as $f) {
            $fltNo = trim($f['flight_no'] ?? $f['flight'] ?? '');
            if (!$fltNo) continue;
            
            $id = $f['id'] ?? ('fl_' . time() . '_' . rand(1000, 9999));
            $airline = $f['airline'] ?? (str_starts_with($fltNo, 'N4') ? 'NWS' : 'KAR');
            $date = $f['date'] ?? $f['flight_date'] ?? date('Y-m-d');
            $from = strtoupper(trim($f['from'] ?? ''));
            $to = strtoupper(trim($f['to'] ?? ''));
            $men = (int)($f['men'] ?? $f['pax_m'] ?? 0);
            $women = (int)($f['women'] ?? $f['pax_f'] ?? 0);
            $rb = (int)($f['rb'] ?? $f['pax_ch'] ?? 0);
            $rm = (int)($f['rm'] ?? $f['pax_inf'] ?? 0);
            $pax = (int)($f['pax'] ?? ($men + $women + $rb));
            $bagPcs = (int)($f['bag_pcs'] ?? 0);
            $bagWt = (float)($f['bag_weight'] ?? $f['baggage'] ?? 0);
            $hbWt = (float)($f['hb_weight'] ?? 0);
            $source = $f['source'] ?? 'plan_2';
            $active = isset($f['active']) ? (int)$f['active'] : 1;
            
            $stmt->execute([
                ':id' => $id,
                ':airline' => $airline,
                ':flight_no' => $fltNo,
                ':flight_date' => $date,
                ':airport_from' => $from,
                ':airport_to' => $to,
                ':men' => $men,
                ':women' => $women,
                ':rb' => $rb,
                ':rm' => $rm,
                ':pax' => $pax,
                ':bag_pcs' => $bagPcs,
                ':bag_weight' => $bagWt,
                ':hb_weight' => $hbWt,
                ':source' => $source,
                ':active' => $active
            ]);
            $savedCount++;
        }
        
        echo json_encode(['success' => true, 'saved_count' => $savedCount]);
        exit;
    }
}

if ($route === '/shift/current') {
    $db = getDb();
    $stmt = $db->query("SELECT * FROM plan_shifts WHERE status = 'active' ORDER BY id DESC LIMIT 1");
    $shift = $stmt->fetch();

    $shiftInfo = null;
    if ($shift) {
        $lastHandover = $db->query("SELECT * FROM plan_handover_logs ORDER BY id DESC LIMIT 1")->fetch();
        $handoverData = null;
        if ($lastHandover) {
            $handoverData = [
                'id' => (int)$lastHandover['id'],
                'handed_over_by' => $lastHandover['handed_over_by'],
                'accepted_by' => $lastHandover['accepted_by'],
                'handover_time' => $lastHandover['handover_time'],
                'notes' => $lastHandover['notes'] ?? '',
                'is_read' => !empty($lastHandover['is_read']),
                'read_at' => $lastHandover['read_at'] ?? null,
                'read_by' => $lastHandover['read_by'] ?? null
            ];
        }

        $deletedFlights = [];
        if (!empty($shift['deleted_flights'])) {
            $parsedDeleted = json_decode($shift['deleted_flights'], true);
            if (is_array($parsedDeleted)) {
                $deletedFlights = $parsedDeleted;
            }
        }

        $shiftInfo = [
            'id' => (int)$shift['id'],
            'date_interval' => $shift['date_interval'],
            'dispatcher' => $shift['dispatcher_name'],
            'status' => $shift['status'],
            'deleted_flights' => $deletedFlights,
            'handover' => $handoverData
        ];
    }

    $stmt = $db->query("SELECT * FROM plan_flights ORDER BY sort_order ASC, departure_time ASC");
    $rawFlights = $stmt->fetchAll();
    $flights = [];

    foreach ($rawFlights as $r) {
        $rPax = (string)($r['pax'] ?? '');
        $rM = (string)($r['pax_m'] ?? '');
        $rF = (string)($r['pax_f'] ?? '');
        $rCh = (string)($r['pax_ch'] ?? '');
        $rInf = (string)($r['pax_inf'] ?? '');

        // Авто-извлечение детей если в БД колонки пустые
        if ($rCh === '' && $rInf === '') {
            if (strpos($rPax, '/') !== false) {
                $pp = explode('/', $rPax);
                $adt = (int)$pp[0];
                $cVal = isset($pp[1]) ? (int)$pp[1] : 0;
                $iVal = isset($pp[2]) ? (int)$pp[2] : 0;
                if ($cVal > 0) $rCh = (string)$cVal;
                if ($iVal > 0) $rInf = (string)$iVal;
                if ($rM === '' && $rF === '' && $adt > 0) {
                    $mVal = (int)ceil($adt / 2);
                    $fVal = $adt - $mVal;
                    $rM = (string)$mVal;
                    $rF = (string)$fVal;
                }
            } elseif (!empty($r['notes'])) {
                if (preg_match('/(\d+)\s*(?:РБ|Рб|рб|CHD|chd)/iu', $r['notes'], $mCh)) {
                    $rCh = (string)(int)$mCh[1];
                }
                if (preg_match('/(\d+)\s*(?:РМ|Рм|рм|INF|inf)/iu', $r['notes'], $mInf)) {
                    $rInf = (string)(int)$mInf[1];
                }
            }
        }

        if ($rCh === '' && $rPax !== '') {
            $rCh = '0';
        }
        if ($rInf === '' && $rPax !== '') {
            $rInf = '0';
        }

        $flItem = [
            'id' => (string)$r['id'],
            'flight' => (string)($r['flight_number'] ?? ''),
            'flight_date' => (string)($r['flight_date'] ?? ''),
            'route_city' => (string)($r['route_city'] ?? ''),
            'route_airports' => (string)($r['route_airports'] ?? ''),
            'time' => (string)($r['departure_time'] ?? ''),
            'release_time' => (string)($r['release_time'] ?? ''),
            'ac_num' => (string)($r['ac_num'] ?? ''),
            'ac_type' => (string)($r['ac_type'] ?? ''),
            'ac_config' => (string)($r['ac_config'] ?? ''),
            'pax' => $rPax,
            'pax_m' => $rM,
            'pax_f' => $rF,
            'pax_ch' => $rCh,
            'pax_inf' => $rInf,
            'crew' => (string)($r['crew'] ?? ''),
            'fuel_block' => (string)($r['fuel_block'] ?? ''),
            'fuel_trip' => (string)($r['fuel_trip'] ?? ''),
            'fuel_taxi' => (string)($r['fuel_taxi'] ?? ''),
            'fuel_confirmed' => !empty($r['fuel_confirmed']),
            'dow' => (string)($r['dow'] ?? ''),
            'doi' => (string)($r['doi'] ?? ''),
            'galley' => (string)($r['galley'] ?? 'D'),
            'mtow' => (string)($r['mtow'] ?? ''),
            'mtow_manual' => !empty($r['mtow_manual']),
            'crew_manual' => !empty($r['crew_manual']),
            'lir_sent' => (bool)$r['lir_sent'],
            'cargo' => (string)($r['cargo'] ?? ''),
            'mail' => (string)($r['mail'] ?? ''),
            'baggage' => (string)($r['baggage'] ?? ''),
            'szv_sent' => (bool)$r['szv_sent'],
            'ldm_sent' => (bool)$r['ldm_sent'],
            'ldm_auto_applied' => !empty($r['ldm_auto_applied']),
            'astra_times_sent' => (bool)$r['astra_times_sent'],
            'status' => (string)($r['status'] ?? 'pending'),
            'notes' => (string)($r['notes'] ?? ''),
            'inbound_flight' => (string)($r['inbound_flight'] ?? ''),
            'inbound_dep' => (string)($r['inbound_dep'] ?? ''),
            'inbound_takeoff_time' => (string)($r['inbound_takeoff_time'] ?? ''),
            'inbound_landing_calc' => (string)($r['inbound_landing_calc'] ?? ''),
            'inbound_landing_time' => (string)($r['inbound_landing_time'] ?? ''),
            'outbound_takeoff_time' => (string)($r['outbound_takeoff_time'] ?? ''),
            'plane_status' => (string)($r['plane_status'] ?? '')
        ];
        if (!empty($r['unread_changes'])) {
            $parsedUnread = json_decode($r['unread_changes'], true);
            if (is_array($parsedUnread)) {
                unset($parsedUnread['pax_ch'], $parsedUnread['pax_inf']);
                if (!empty($parsedUnread)) {
                    $flItem['unread_changes'] = $parsedUnread;
                }
            }
        }
        $flights[] = $flItem;
    }

    echo json_encode(['shiftInfo' => $shiftInfo, 'flights' => $flights]);
    exit;
}

// ----------------------------------------------------
// ЭНДПОИНТ: /shift/save
// ----------------------------------------------------
if ($route === '/shift/save') {
    $authUser = getOptionalAuthUser();
    $input = getJsonInput();
    $shiftInfo = $input['shiftInfo'] ?? [];
    $flights = $input['flights'] ?? [];

    $dateInterval = $shiftInfo['date_interval'] ?? $shiftInfo['date'] ?? date('d.m.Y');
    $dispatcher = $shiftInfo['dispatcher'] ?? ($authUser['full_name'] ?? 'Диспетчер по центровке');
    $deletedFlightsVal = $shiftInfo['deleted_flights'] ?? null;
    $deletedFlightsJson = $deletedFlightsVal !== null ? json_encode($deletedFlightsVal, JSON_UNESCAPED_UNICODE) : null;
    $nowStr = date('Y-m-d H:i:s');

    $db = getDb();
    try {
        $db->beginTransaction();

        $stmt = $db->query("SELECT id FROM plan_shifts WHERE status = 'active' ORDER BY id DESC LIMIT 1");
        $activeShift = $stmt->fetch();

        if ($activeShift) {
            $shiftId = $activeShift['id'];
            $upd = $db->prepare("UPDATE plan_shifts SET date_interval = ?, dispatcher_name = ?, deleted_flights = ? WHERE id = ?");
            $upd->execute([$dateInterval, $dispatcher, $deletedFlightsJson, $shiftId]);
        } else {
            $ins = $db->prepare("INSERT INTO plan_shifts (date_interval, dispatcher_name, started_at, status, deleted_flights, created_at) VALUES (?, ?, ?, 'active', ?, ?)");
            $ins->execute([$dateInterval, $dispatcher, $nowStr, $deletedFlightsJson, $nowStr]);
            $shiftId = $db->lastInsertId();
        }

        // Обновление статуса прочтения замечаний по смене при необходимости
        if (!empty($shiftInfo['handover']) && is_array($shiftInfo['handover']) && !empty($shiftInfo['handover']['is_read'])) {
            $readAt = $shiftInfo['handover']['read_at'] ?? $nowStr;
            $readBy = $shiftInfo['handover']['read_by'] ?? $dispatcher;
            $handoverId = $shiftInfo['handover']['id'] ?? null;
            if ($handoverId) {
                $updHandover = $db->prepare("UPDATE plan_handover_logs SET is_read = 1, read_at = ?, read_by = ? WHERE id = ?");
                $updHandover->execute([$readAt, $readBy, $handoverId]);
            } else {
                $updHandover = $db->prepare("UPDATE plan_handover_logs SET is_read = 1, read_at = ?, read_by = ? WHERE id = (SELECT id FROM (SELECT id FROM plan_handover_logs ORDER BY id DESC LIMIT 1) as t)");
                $updHandover->execute([$readAt, $readBy]);
            }
        }

        // 1. Извлекаем текущее состояние рейсов для аудита изменений (Flight Audit Trail)
        $stmtOld = $db->query("SELECT * FROM plan_flights");
        $oldRows = $stmtOld->fetchAll();
        $oldMap = [];
        foreach ($oldRows as $r) {
            $fId = (string)($r['id'] ?? '');
            $fNum = strtoupper(str_replace(['-', ' '], '', trim($r['flight_number'] ?? '')));
            $fDate = trim((string)($r['flight_date'] ?? ''));
            if ($fId !== '') $oldMap[$fId] = $r;
            if ($fNum !== '') $oldMap["{$fNum}_{$fDate}"] = $r;
        }

        $userDisplayName = $authUser ? ($authUser['full_name'] ?: $authUser['username']) : $dispatcher;
        $userId = $authUser ? $authUser['id'] : null;
        $auditChanges = [];

        $compareFields = [
            ['flight', 'flight_number'],
            ['flight_date', 'flight_date'],
            ['time', 'departure_time'],
            ['release_time', 'release_time'],
            ['route_city', 'route_city'],
            ['route_airports', 'route_airports'],
            ['ac_num', 'ac_num'],
            ['ac_type', 'ac_type'],
            ['ac_config', 'ac_config'],
            ['pax', 'pax'],
            ['pax_ch', 'pax_ch'],
            ['pax_inf', 'pax_inf'],
            ['crew', 'crew'],
            ['fuel_block', 'fuel_block'],
            ['fuel_trip', 'fuel_trip'],
            ['fuel_taxi', 'fuel_taxi'],
            ['fuel_confirmed', 'fuel_confirmed'],
            ['dow', 'dow'],
            ['doi', 'doi'],
            ['galley', 'galley'],
            ['mtow', 'mtow'],
            ['cargo', 'cargo'],
            ['mail', 'mail'],
            ['baggage', 'baggage'],
            ['notes', 'notes'],
            ['status', 'status'],
            ['lir_sent', 'lir_sent'],
            ['szv_sent', 'szv_sent'],
            ['ldm_sent', 'ldm_sent'],
            ['astra_times_sent', 'astra_times_sent']
        ];

        foreach ($flights as $f) {
            $fId = (string)($f['id'] ?? '');
            $fNum = strtoupper(str_replace(['-', ' '], '', trim($f['flight'] ?? ($f['flight_number'] ?? ''))));
            $fDate = trim((string)($f['flight_date'] ?? ''));
            $oldF = $oldMap[$fId] ?? ($oldMap["{$fNum}_{$fDate}"] ?? null);

            if ($oldF) {
                foreach ($compareFields as $cf) {
                    $reqK = $cf[0];
                    $dbK = $cf[1];
                    $newV = $f[$reqK] ?? null;
                    $oldV = $oldF[$dbK] ?? null;

                    if (in_array($reqK, ['lir_sent', 'szv_sent', 'ldm_sent', 'astra_times_sent', 'fuel_confirmed'])) {
                        $bNew = !empty($newV);
                        $bOld = !empty($oldV);
                        if ($bNew !== $bOld) {
                            $auditChanges[] = [
                                'flight_id' => $fId,
                                'flight_number' => $f['flight'] ?? ($f['flight_number'] ?? ''),
                                'flight_date' => $fDate,
                                'field_name' => $reqK,
                                'old_val' => $bOld ? 'ВКЛ' : 'ВЫКЛ',
                                'new_val' => $bNew ? 'ВКЛ' : 'ВЫКЛ',
                                'changed_by' => $userDisplayName,
                                'user_id' => $userId
                            ];
                        }
                    } else {
                        $sNew = trim((string)($newV ?? ''));
                        $sOld = trim((string)($oldV ?? ''));
                        if ($reqK === 'pax_ch' || $reqK === 'pax_inf') {
                            // Нормализуем пустое значение к '0', чтобы исключить фантомные правки "" -> "0"
                            $sNew = $sNew === '' ? '0' : $sNew;
                            $sOld = $sOld === '' ? '0' : $sOld;
                        }
                        if ($sNew !== $sOld && ($sOld !== '' || $sNew !== '')) {
                            $auditChanges[] = [
                                'flight_id' => $fId,
                                'flight_number' => $f['flight'] ?? ($f['flight_number'] ?? ''),
                                'flight_date' => $fDate,
                                'field_name' => $reqK,
                                'old_val' => $sOld,
                                'new_val' => $sNew,
                                'changed_by' => $userDisplayName,
                                'user_id' => $userId
                            ];
                        }
                    }
                }
            }
        }

        $db->exec("DELETE FROM plan_flights");
        $insertFlight = $db->prepare("
            INSERT INTO plan_flights (
                id, shift_id, flight_number, flight_date, route_city, route_airports,
                departure_time, release_time, ac_num, ac_type, ac_config, pax, pax_m, pax_f, pax_ch, pax_inf, crew,
                fuel_block, fuel_trip, fuel_taxi, fuel_confirmed, dow, doi, galley, mtow, mtow_manual, crew_manual,
                lir_sent, cargo, mail, baggage, szv_sent, ldm_sent, ldm_auto_applied, astra_times_sent,
                status, notes, inbound_flight, inbound_dep, inbound_takeoff_time,
                inbound_landing_calc, inbound_landing_time, outbound_takeoff_time,
                plane_status, unread_changes, sort_order, updated_at
            ) VALUES (
                ?, ?, ?, ?, ?, ?,
                ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
                ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
                ?, ?, ?, ?, ?, ?, ?, ?,
                ?, ?, ?, ?, ?,
                ?, ?, ?,
                ?, ?, ?, ?
            )
        ");

        foreach ($flights as $index => $f) {
            $unreadChangesJson = null;
            if (!empty($f['unread_changes'])) {
                $rawUnread = is_array($f['unread_changes']) ? $f['unread_changes'] : json_decode($f['unread_changes'], true);
                if (is_array($rawUnread)) {
                    unset($rawUnread['pax_ch'], $rawUnread['pax_inf']);
                    if (!empty($rawUnread)) {
                        $unreadChangesJson = json_encode($rawUnread, JSON_UNESCAPED_UNICODE);
                    }
                }
            }
            $flightId = !empty($f['id']) ? (string)$f['id'] : ('fl_' . time() . '_' . $index . '_' . mt_rand(100, 999));
            $paxChVal = isset($f['pax_ch']) && $f['pax_ch'] !== '' ? (string)$f['pax_ch'] : '0';
            $paxInfVal = isset($f['pax_inf']) && $f['pax_inf'] !== '' ? (string)$f['pax_inf'] : '0';
            $insertFlight->execute([
                $flightId,
                $shiftId,
                (string)($f['flight'] ?? ''),
                (string)($f['flight_date'] ?? ''),
                (string)($f['route_city'] ?? ''),
                (string)($f['route_airports'] ?? ''),
                (string)($f['time'] ?? ''),
                (string)($f['release_time'] ?? ''),
                (string)($f['ac_num'] ?? ''),
                normalizePlaneType($f['ac_type'] ?? ''),
                (string)($f['ac_config'] ?? ''),
                (string)($f['pax'] ?? ''),
                (string)($f['pax_m'] ?? ''),
                (string)($f['pax_f'] ?? ''),
                $paxChVal,
                $paxInfVal,
                (string)($f['crew'] ?? ''),
                (string)($f['fuel_block'] ?? ''),
                (string)($f['fuel_trip'] ?? ''),
                (string)($f['fuel_taxi'] ?? ''),
                !empty($f['fuel_confirmed']) ? 1 : 0,
                (string)($f['dow'] ?? ''),
                (string)($f['doi'] ?? ''),
                (string)($f['galley'] ?? 'D'),
                (string)($f['mtow'] ?? ''),
                !empty($f['mtow_manual']) ? 1 : 0,
                !empty($f['crew_manual']) ? 1 : 0,
                !empty($f['lir_sent']) ? 1 : 0,
                (string)($f['cargo'] ?? ''),
                (string)($f['mail'] ?? ''),
                (string)($f['baggage'] ?? ''),
                !empty($f['szv_sent']) ? 1 : 0,
                !empty($f['ldm_sent']) ? 1 : 0,
                !empty($f['ldm_auto_applied']) ? 1 : 0,
                !empty($f['astra_times_sent']) ? 1 : 0,
                (string)($f['status'] ?? 'pending'),
                (string)($f['notes'] ?? ''),
                (string)($f['inbound_flight'] ?? ''),
                (string)($f['inbound_dep'] ?? ''),
                (string)($f['inbound_takeoff_time'] ?? ''),
                (string)($f['inbound_landing_calc'] ?? ''),
                (string)($f['inbound_landing_time'] ?? ''),
                (string)($f['outbound_takeoff_time'] ?? ''),
                (string)($f['plane_status'] ?? ''),
                $unreadChangesJson,
                $index,
                $nowStr
            ]);
        }

        $db->commit();

        if (!empty($auditChanges)) {
            recordFlightBatchChanges($db, $auditChanges);
        }

        echo json_encode(['success' => true, 'saved_count' => count($flights)]);
        exit;
    } catch (Exception $e) {
        if ($db->inTransaction()) {
            $db->rollBack();
        }
        http_response_code(500);
        echo json_encode(['detail' => 'Ошибка сохранения смены в MySQL: ' . $e->getMessage()]);
        exit;
    }
}


// ----------------------------------------------------
// ЭНДПОИНТ: /flight/history (История правок рейса)
// ----------------------------------------------------
if ($route === '/flight/history') {
    $flightId = $_GET['flight_id'] ?? null;
    $flightNumber = $_GET['flight_number'] ?? null;
    $flightDate = $_GET['flight_date'] ?? null;
    $limit = isset($_GET['limit']) ? (int)$_GET['limit'] : 100;

    $history = getFlightAuditHistory($flightId, $flightNumber, $flightDate, $limit);
    echo json_encode(['history' => $history]);
    exit;
}


// ----------------------------------------------------
// ЭНДПОИНТ: /shift/smart_merge
// ----------------------------------------------------
if ($route === '/shift/smart_merge') {
    $authUser = getOptionalAuthUser();
    $input = getJsonInput();
    $current = $input['current_flights'] ?? [];
    $incoming = $input['incoming_flights'] ?? [];

    $existingMap = [];
    foreach ($current as $f) {
        $flightClean = strtoupper(str_replace(['-', ' '], '', trim($f['flight'] ?? '')));
        $flightDate = trim($f['flight_date'] ?? '');
        $key = "{$flightClean}_{$flightDate}";
        $existingMap[$key] = $f;
    }

    $merged = [];

    foreach ($incoming as $inc) {
        $flightClean = strtoupper(str_replace(['-', ' '], '', trim($inc['flight'] ?? '')));
        $flightDate = trim($inc['flight_date'] ?? '');
        $key = "{$flightClean}_{$flightDate}";
        $old = $existingMap[$key] ?? null;

        if ($old !== null) {
            $item = $inc;
            $item['id'] = $old['id'] ?? $inc['id'];
            $item['status'] = $old['status'] ?? $inc['status'] ?? 'pending';
            $item['lir_sent'] = !empty($old['lir_sent']);
            $item['szv_sent'] = !empty($old['szv_sent']);
            $item['ldm_sent'] = !empty($old['ldm_sent']);
            $item['ldm_auto_applied'] = !empty($old['ldm_auto_applied']);
            $item['astra_times_sent'] = !empty($old['astra_times_sent']);
            $item['notes'] = !empty($old['notes']) ? $old['notes'] : ($inc['notes'] ?? '');

            // Автопростановка LDM при наличии обеих телеграмм LDM и CPM в AviaBit (строго после выпуска СЗВ, однократно)
            if (!empty($inc['ldm_cpm_received']) && $item['szv_sent'] && !$item['ldm_sent'] && !$item['ldm_auto_applied']) {
                $item['ldm_sent'] = true;
                $item['ldm_auto_applied'] = true;
                $routeAir = strtoupper(trim((string)($item['route_airports'] ?? $item['airports'] ?? '')));
                $depCode = strtoupper(trim((string)($item['dep'] ?? '')));
                $isRen = ($depCode === 'REN' || $depCode === 'UWOO' || preg_match('/^(REN|UWOO)([-\/\s]|$)/', $routeAir) === 1);
                $item['status'] = $isRen ? ($item['astra_times_sent'] ? 'closed' : 'released') : 'closed';
            }

            // 1. Сохраняем ручные диспетчерские поля
            if (!empty($old['fuel_confirmed'])) {
                $item['fuel_confirmed'] = true;
                $item['fuel_block'] = $old['fuel_block'] ?? '';
                $item['fuel_trip'] = $old['fuel_trip'] ?? '';
                $item['fuel_taxi'] = $old['fuel_taxi'] ?? '';
                $item['galley'] = $old['galley'] ?? 'D';
            } else {
                if (!empty($inc['fuel_block']) || !empty($inc['fuel_trip']) || !empty($inc['fuel_taxi'])) {
                    $item['fuel_block'] = !empty($inc['fuel_block']) ? $inc['fuel_block'] : ($old['fuel_block'] ?? '');
                    $item['fuel_trip'] = !empty($inc['fuel_trip']) ? $inc['fuel_trip'] : ($old['fuel_trip'] ?? '');
                    $item['fuel_taxi'] = !empty($inc['fuel_taxi']) ? $inc['fuel_taxi'] : ($old['fuel_taxi'] ?? '');
                } else {
                    $item['fuel_block'] = $old['fuel_block'] ?? '';
                    $item['fuel_trip'] = $old['fuel_trip'] ?? '';
                    $item['fuel_taxi'] = $old['fuel_taxi'] ?? '';
                }
                $item['galley'] = !empty($inc['galley']) ? $inc['galley'] : ($old['galley'] ?? 'D');
            }

            foreach (['dow', 'doi', 'baggage'] as $field) {
                if (isset($old[$field]) && $old[$field] !== '') {
                    $item[$field] = $old[$field];
                }
            }

            if (!empty($old['mtow_manual'])) {
                $item['mtow'] = $old['mtow'] ?? '';
                $item['mtow_manual'] = true;
            } else {
                $autoMtow = getFleetMtow($inc['ac_num'] ?? ($old['ac_num'] ?? ''));
                $item['mtow'] = $autoMtow ?: ($old['mtow'] ?? ($inc['mtow'] ?? ''));
                $item['mtow_manual'] = false;
            }

            // Категории пассажиров (Взрослые, РБ дети, РМ младенцы):
            // Если в AviaBit есть детальные данные, обновляем их из AviaBit
            if (!empty($inc['pax_ch']) || !empty($inc['pax_inf']) || !empty($inc['pax_m']) || !empty($inc['pax_f'])) {
                $item['pax_m'] = (string)($inc['pax_m'] ?? '');
                $item['pax_f'] = (string)($inc['pax_f'] ?? '');
                $item['pax_ch'] = (string)($inc['pax_ch'] ?? '');
                $item['pax_inf'] = (string)($inc['pax_inf'] ?? '');
            } elseif (!empty($old['pax_ch']) || !empty($old['pax_inf'])) {
                $item['pax_m'] = (string)($old['pax_m'] ?? '');
                $item['pax_f'] = (string)($old['pax_f'] ?? '');
                $item['pax_ch'] = (string)($old['pax_ch'] ?? '');
                $item['pax_inf'] = (string)($old['pax_inf'] ?? '');
            }

            // 1.1. Сохраняем ручной экипаж
            if (!empty($old['crew_manual'])) {
                $item['crew'] = $old['crew'] ?? $inc['crew'];
                $item['crew_manual'] = true;
            }

            // 2. Выявляем изменения в оперативных полях AviaBit
            $trackedFields = [
                ['time', 'departure_time'],
                ['flight_date', 'flight_date'],
                ['ac_num', 'ac_num'],
                ['ac_type', 'ac_type'],
                ['ac_config', 'ac_config'],
                ['pax', 'pax'],
                ['crew', 'crew'],
                ['cargo', 'cargo'],
                ['mail', 'mail'],
                ['route_city', 'route_city'],
                ['route_airports', 'route_airports']
            ];

            $changes = !empty($old['unread_changes']) ? $old['unread_changes'] : [];
            if (is_string($changes)) {
                $decoded = json_decode($changes, true);
                $changes = $decoded ?: [];
            }

            foreach ($trackedFields as $tf) {
                $fKey = $tf[0];
                $altKey = $tf[1];
                $oldVal = trim((string)($old[$fKey] ?? $old[$altKey] ?? ''));
                $newVal = trim((string)($inc[$fKey] ?? $inc[$altKey] ?? ''));
                if ($newVal !== '' && $oldVal !== '' && $oldVal !== $newVal) {
                    $prevOld = isset($changes[$fKey]['old']) ? $changes[$fKey]['old'] : $oldVal;
                    $changes[$fKey] = [
                        'old' => $prevOld ?: '—',
                        'new' => $newVal,
                        'ts' => (int)(microtime(true) * 1000)
                    ];
                }
            }

            if (!empty($changes)) {
                $item['unread_changes'] = $changes;
            }

            $merged[] = $item;
        } else {
            $merged[] = $inc;
        }
    }

    // ВАЖНО: Мы НЕ добавляем старые рейсы, которых нет в подгруженном расписании ($incoming).
    // При переключении смен чужие/прошлые рейсы автоматически заменяются новым расписанием.
    echo json_encode(['flights' => $merged, 'merged_count' => count($merged)]);
    exit;
}

// ----------------------------------------------------
// ЭНДПОИНТ: /shift/handover
// ----------------------------------------------------
if ($route === '/shift/handover') {
    getAuthUser();
    $input = getJsonInput();
    $handedOverBy = trim($input['handed_over_by'] ?? '');
    $acceptedBy = trim($input['accepted_by'] ?? '');
    $notes = trim($input['notes'] ?? '');
    $archiveClosed = !empty($input['archive_closed_flights']);
    $nextDateInterval = trim($input['next_date_interval'] ?? '');
    $archivedFlightIds = $input['archived_flight_ids'] ?? [];
    $transferredFlightIds = $input['transferred_flight_ids'] ?? [];
    $nowStr = date('Y-m-d H:i:s');

    $db = getDb();
    initArchivesTable($db);

    $stmtAll = $db->query("SELECT * FROM plan_flights ORDER BY sort_order ASC, departure_time ASC");
    $allFlights = $stmtAll->fetchAll();

    $activeFlights = [];
    $summary = [];
    foreach ($allFlights as $f) {
        if (($f['status'] ?? '') !== 'closed') {
            $activeFlights[] = $f;
            $summary[] = "{$f['flight_number']} ({$f['departure_time']}) - {$f['status']}";
        }
    }
    $summaryText = implode('; ', array_slice($summary, 0, 10));

    $ins = $db->prepare("
        INSERT INTO plan_handover_logs (
            handed_over_by, accepted_by, handover_time, active_flights_count,
            transferred_flights_summary, notes
        ) VALUES (?, ?, ?, ?, ?, ?)
    ");
    $ins->execute([
        $handedOverBy,
        $acceptedBy,
        $nowStr,
        count($activeFlights),
        $summaryText,
        $notes
    ]);

    $activeShift = $db->query("SELECT id, date_interval, deleted_flights FROM plan_shifts WHERE status = 'active' ORDER BY id DESC LIMIT 1")->fetch();
    $shiftId = null;
    $shiftDateInterval = date('d.m.Y');
    if ($activeShift) {
        $shiftId = $activeShift['id'];
        $shiftDateInterval = $activeShift['date_interval'] ?: date('d.m.Y');
    }

    $newInterval = $nextDateInterval ?: ($shiftDateInterval ?: date('d.m.Y'));

    // Для новой смены список удаленных рейсов очищается
    if ($shiftId) {
        $upd = $db->prepare("UPDATE plan_shifts SET dispatcher_name = ?, date_interval = ?, deleted_flights = '[]' WHERE id = ?");
        $upd->execute([$acceptedBy, $newInterval, $shiftId]);
    }

    // Создаем архивный снимок до удаления закрытых рейсов
    createShiftSnapshot(
        $shiftId,
        $shiftDateInterval ?: $newInterval,
        $handedOverBy,
        'handover',
        $allFlights,
        [
            'handed_over_by' => $handedOverBy,
            'accepted_by' => $acceptedBy,
            'notes' => $notes,
            'active_flights_count' => count($activeFlights),
            'total_flights_count' => count($allFlights)
        ]
    );

    // Удаляем только закрытые рейсы предыдущей смены, не входящие в интервал новой смены
    if ($archiveClosed) {
        if (!empty($archivedFlightIds) && is_array($archivedFlightIds)) {
            $placeholders = implode(',', array_fill(0, count($archivedFlightIds), '?'));
            $delStmt = $db->prepare("DELETE FROM plan_flights WHERE id IN ($placeholders)");
            $delStmt->execute(array_values($archivedFlightIds));
        } elseif (!empty($transferredFlightIds) && is_array($transferredFlightIds)) {
            $placeholders = implode(',', array_fill(0, count($transferredFlightIds), '?'));
            $delStmt = $db->prepare("DELETE FROM plan_flights WHERE status = 'closed' AND id NOT IN ($placeholders)");
            $delStmt->execute(array_values($transferredFlightIds));
        } else {
            $db->exec("DELETE FROM plan_flights WHERE status = 'closed'");
        }
    }

    logSystemEvent(
        'INFO', 'shift',
        "Смена успешно передана: $handedOverBy ➔ $acceptedBy (передано рейсов: " . count($activeFlights) . ")",
        ['notes' => $notes, 'active_flights' => $summaryText],
        null, $acceptedBy, getClientIp()
    );

    // Отправка оповещения в Telegram
    $tgText = "🔄 <b>Смена успешно передана</b>\n\n"
        . "👤 <b>Сдал:</b> $handedOverBy\n"
        . "👤 <b>Принял:</b> $acceptedBy\n"
        . "📅 <b>Интервал:</b> $shiftDateInterval\n"
        . "✈️ <b>Активных рейсов:</b> " . count($activeFlights) . "\n"
        . "📝 <b>Заметки:</b> " . ($notes ?: '—');
    sendTelegramNotification($tgText, 'handover');

    echo json_encode([
        'success' => true,
        'message' => "Смена передана диспетчеру $acceptedBy",
        'active_flights_transferred' => count($activeFlights),
        'handover_time' => date('d.m.Y H:i'),
        'closed_flight_keys' => $closedFlightKeys,
        'deleted_flights' => $mergedDeleted
    ]);
    exit;
}

// ----------------------------------------------------
// ВСПОМОГАТЕЛЬНАЯ ФУНКЦИЯ ДЛЯ ЗАПРОСА К AVIABIT С АВТОРИЗАЦИЕЙ
// ----------------------------------------------------
function getAviaBitSessionDirs() {
    $dirs = [__DIR__];
    $plan2Dir = dirname(__DIR__, 2) . '/plan_2/api';
    $planDir = dirname(__DIR__, 2) . '/plan/api';
    if (is_dir($plan2Dir) && !in_array($plan2Dir, $dirs, true)) $dirs[] = $plan2Dir;
    if (is_dir($planDir) && !in_array($planDir, $dirs, true)) $dirs[] = $planDir;
    return $dirs;
}

function getAviaBitCookie($name, $defaultCookie) {
    $bestCookie = '';
    $bestTs = -1;

    foreach (getAviaBitSessionDirs() as $dir) {
        $sessionFile = "{$dir}/.session_{$name}.json";
        if (file_exists($sessionFile)) {
            $raw = @file_get_contents($sessionFile);
            $data = json_decode($raw, true);
            if (!empty($data['connect.sid'])) {
                $ts = isset($data['updated_ts']) ? (int)$data['updated_ts'] : (int)@filemtime($sessionFile);
                if ($ts >= $bestTs) {
                    $bestTs = $ts;
                    $bestCookie = $data['connect.sid'];
                }
            }
        }
    }

    try {
        $db = getDb();
        initLogsTable($db);
        $stmt = $db->prepare("SELECT setting_value, updated_at FROM plan_settings WHERE setting_key = ? LIMIT 1");
        $stmt->execute(["aviabit_cookie_{$name}"]);
        $row = $stmt->fetch();
        if ($row && !empty($row['setting_value'])) {
            $dbTs = !empty($row['updated_at']) ? (int)strtotime($row['updated_at']) : 0;
            if ($dbTs >= $bestTs) {
                $bestTs = $dbTs;
                $bestCookie = $row['setting_value'];
            }
        }
    } catch (Exception $e) {}

    return $bestCookie !== '' ? $bestCookie : $defaultCookie;
}

function saveAviaBitCookie($name, $cookieVal) {
    $payload = json_encode(['connect.sid' => $cookieVal, 'updated_ts' => time()], JSON_PRETTY_PRINT);
    foreach (getAviaBitSessionDirs() as $dir) {
        @file_put_contents("{$dir}/.session_{$name}.json", $payload);
    }
    setSystemSetting("aviabit_cookie_{$name}", $cookieVal);
}

function getAviaBitDirectCooldownFile() {
    return rtrim(sys_get_temp_dir(), '/\\') . '/aeroplan_aviabit_direct_cooldown.json';
}

function getAviaBitDirectCooldownRemaining() {
    $file = getAviaBitDirectCooldownFile();
    if (!file_exists($file)) return 0;
    $raw = @file_get_contents($file);
    $data = is_string($raw) ? @json_decode($raw, true) : null;
    if (!is_array($data) || empty($data['until_ts'])) return 0;
    $rem = (int)$data['until_ts'] - time();
    return $rem > 0 ? $rem : 0;
}

function setAviaBitDirectCooldown($seconds = 900) {
    $file = getAviaBitDirectCooldownFile();
    $payload = json_encode(['until_ts' => time() + max(60, (int)$seconds), 'updated_at' => date('Y-m-d H:i:s')]);
    @file_put_contents($file, $payload, LOCK_EX);
}

function clearAviaBitDirectCooldown() {
    $file = getAviaBitDirectCooldownFile();
    if (file_exists($file)) {
        @unlink($file);
    }
}

function getAviaBitRelayConfig($overrideUrl = null, $overrideSecret = null) {
    $url = ($overrideUrl !== null) ? trim((string)$overrideUrl) : trim((string)getSystemSetting('aviabit_relay_url', ''));
    $secret = ($overrideSecret !== null) ? trim((string)$overrideSecret) : trim((string)getSystemSetting('aviabit_relay_secret', ''));
    return [
        'url' => $url,
        'secret' => $secret,
    ];
}

function normalizeAviaBitHeadersMap($headers) {
    $map = [];
    if (!is_array($headers)) return $map;
    foreach ($headers as $k => $v) {
        if (is_int($k) && is_string($v) && strpos($v, ':') !== false) {
            list($hk, $hv) = explode(':', $v, 2);
            $map[trim($hk)] = trim($hv);
        } elseif (is_string($k)) {
            $map[trim($k)] = trim((string)$v);
        }
    }
    return $map;
}

function callAviaBitRelay($payload, $timeoutSec = 25, $relayCfg = null) {
    if ($relayCfg === null) {
        $relayCfg = getAviaBitRelayConfig();
    }
    $relayUrl = trim((string)($relayCfg['url'] ?? ''));
    $relaySecret = trim((string)($relayCfg['secret'] ?? ''));
    if ($relayUrl === '') {
        return ['ok' => false, 'http_code' => 0, 'data' => null, 'error' => 'URL облачного шлюза не задан'];
    }
    if (!preg_match('#^https://#i', $relayUrl)) {
        return ['ok' => false, 'http_code' => 0, 'data' => null, 'error' => 'URL облачного шлюза должен начинаться с https://'];
    }

    $jsonPayload = json_encode($payload, JSON_UNESCAPED_UNICODE);
    $ch = curl_init($relayUrl);
    curl_setopt($ch, CURLOPT_POST, true);
    curl_setopt($ch, CURLOPT_POSTFIELDS, $jsonPayload);
    curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);
    curl_setopt($ch, CURLOPT_ENCODING, '');
    curl_setopt($ch, CURLOPT_CONNECTTIMEOUT, 6);
    curl_setopt($ch, CURLOPT_TIMEOUT, max(5, (int)$timeoutSec));
    curl_setopt($ch, CURLOPT_SSL_VERIFYPEER, true);
    curl_setopt($ch, CURLOPT_HTTPHEADER, [
        'Content-Type: application/json; charset=utf-8',
        'Accept: application/json',
        'X-Relay-Secret: ' . $relaySecret,
    ]);
    $res = curl_exec($ch);
    $httpCode = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
    $curlErr = curl_error($ch);
    curl_close($ch);

    if ($curlErr) {
        return ['ok' => false, 'http_code' => $httpCode, 'data' => null, 'error' => "Ошибка связи со шлюзом: $curlErr"];
    }

    $decoded = is_string($res) ? @json_decode($res, true) : null;
    if ($httpCode === 403) {
        return ['ok' => false, 'http_code' => 403, 'data' => $decoded, 'error' => 'Шлюз отклонил запрос (проверьте секретный ключ RELAY_SECRET)'];
    }
    if ($httpCode < 200 || $httpCode >= 300 || !is_array($decoded)) {
        $msg = is_array($decoded) ? ($decoded['error'] ?? "HTTP $httpCode") : "HTTP $httpCode";
        return ['ok' => false, 'http_code' => $httpCode, 'data' => $decoded, 'error' => "Ошибка шлюза: $msg"];
    }
    return ['ok' => true, 'http_code' => $httpCode, 'data' => $decoded, 'error' => ''];
}

function aviabitHttpSingle($url, $method = 'GET', $headers = [], $body = null, $timeoutSec = 15, $connectTimeoutSec = 5, $relayCfg = null) {
    if ($relayCfg === null) {
        $relayCfg = getAviaBitRelayConfig();
    }

    // Если настроен российский облачный шлюз — идём через него
    if (!empty($relayCfg['url'])) {
        $relayPayload = [
            'mode' => 'single',
            'url' => $url,
            'method' => strtoupper($method),
            'headers' => normalizeAviaBitHeadersMap($headers),
            'timeout' => max(3, min(20, (int)$timeoutSec)),
        ];
        if ($body !== null && strtoupper($method) === 'POST') {
            $relayPayload['body'] = is_string($body) ? $body : json_encode($body, JSON_UNESCAPED_UNICODE);
        }
        $relayRes = callAviaBitRelay($relayPayload, max(10, (int)$timeoutSec + 8), $relayCfg);
        if (!$relayRes['ok']) {
            return [
                'ok' => false,
                'status' => (int)($relayRes['http_code'] ?? 0),
                'set_cookie' => '',
                'body' => '',
                'error' => $relayRes['error'],
            ];
        }
        $d = $relayRes['data'];
        return [
            'ok' => !empty($d['ok']),
            'status' => (int)($d['status'] ?? 0),
            'set_cookie' => (string)($d['set_cookie'] ?? ''),
            'body' => (string)($d['body'] ?? ''),
            'error' => (string)($d['error'] ?? ''),
        ];
    }

    // Прямой запрос с хостинга Beget (с коротким connect timeout, чтобы не зависать)
    $ch = curl_init($url);
    $methodUpper = strtoupper($method);
    if ($methodUpper === 'POST') {
        curl_setopt($ch, CURLOPT_POST, true);
        curl_setopt($ch, CURLOPT_POSTFIELDS, is_string($body) ? $body : json_encode($body, JSON_UNESCAPED_UNICODE));
    }
    curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);
    curl_setopt($ch, CURLOPT_HEADER, true);
    curl_setopt($ch, CURLOPT_ENCODING, '');
    curl_setopt($ch, CURLOPT_CONNECTTIMEOUT, max(2, (int)$connectTimeoutSec));
    curl_setopt($ch, CURLOPT_TIMEOUT, max(3, (int)$timeoutSec));
    curl_setopt($ch, CURLOPT_SSL_VERIFYPEER, false);
    curl_setopt($ch, CURLOPT_HTTPHEADER, $headers);
    $res = curl_exec($ch);
    $httpCode = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
    $headerSize = (int)curl_getinfo($ch, CURLINFO_HEADER_SIZE);
    $curlErr = curl_error($ch);
    curl_close($ch);

    if ($curlErr) {
        return ['ok' => false, 'status' => $httpCode, 'set_cookie' => '', 'body' => '', 'error' => "cURL: $curlErr"];
    }

    $headerStr = substr((string)$res, 0, $headerSize);
    $bodyStr = substr((string)$res, $headerSize);
    $cookieVal = '';
    if (preg_match('/connect\.sid=([^;]+)/i', $headerStr, $m)) {
        $cookieVal = trim($m[1]);
    }
    return [
        'ok' => ($httpCode >= 200 && $httpCode < 300),
        'status' => $httpCode,
        'set_cookie' => $cookieVal,
        'body' => $bodyStr,
        'error' => '',
    ];
}

function testAviaBitAuth($baseUrl, $username, $password, $confirmationCode = null, $relayCfg = null) {
    $origin = rtrim($baseUrl, '/');
    $payloadData = [
        'rememberMe' => true,
        'version' => [
            'date' => '2026-10-15T08:00:00.000Z',
            'company' => 'ООО "АвиаБит"',
            'number' => '9.10.1'
        ],
        'eng' => false,
        'username' => $username,
        'password' => $password
    ];

    if (!empty($confirmationCode)) {
        $payloadData['confirmationCode'] = strval(trim($confirmationCode));
        $payloadData['confirmationType'] = 2;
    }

    $authPayload = json_encode($payloadData);
    $res = aviabitHttpSingle(
        "$origin/api/auth",
        'POST',
        [
            "Origin: $origin",
            "Referer: $origin/plan-flight",
            'User-Agent: Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
            'Content-Type: application/json',
            'Accept: application/json, text/plain, */*'
        ],
        $authPayload,
        18,
        6,
        $relayCfg
    );

    if (!empty($res['error'])) {
        return ['ok' => false, 'code' => $res['status'], 'message' => "Ошибка сети/шлюза: {$res['error']}"];
    }

    $httpCode = (int)$res['status'];
    $bodyStr = (string)$res['body'];
    $cookieVal = $res['set_cookie'] !== '' ? $res['set_cookie'] : null;
    $bodyJson = @json_decode($bodyStr, true);

    // 1. Проверяем требование 2FA (может приходить и при 401, и при 200 с кодом CHECK_AUTH_FAILED)
    if (is_array($bodyJson) && (($bodyJson['code'] ?? '') === 'CHECK_AUTH_FAILED')) {
        $sendingInfo = $bodyJson['info']['sendingInfo'] ?? 'почту';
        return [
            'ok' => false,
            'need_2fa' => true,
            'code' => $httpCode,
            'sending_info' => $sendingInfo,
            'message' => (!empty($confirmationCode)
                ? "Неверный код 2FA. Введите свежий код из письма ($sendingInfo)"
                : "Требуется код подтверждения (отправлен на $sendingInfo)")
        ];
    }

    // 2. Успех ТОЛЬКО если HTTP 200 И получена кука connect.sid
    if ($httpCode === 200 && !empty($cookieVal)) {
        $cookieName = (strpos($origin, 'ikar') !== false) ? 'ikar' : 'nordwind';
        saveAviaBitCookie($cookieName, $cookieVal);
        return [
            'ok' => true,
            'code' => 200,
            'cookie' => $cookieVal,
            'message' => 'Авторизация успешна (сессия получена и сохранена)'
        ];
    }

    // 3. Ошибки авторизации
    $errDetail = '';
    if (is_array($bodyJson)) {
        $errDetail = $bodyJson['message'] ?? $bodyJson['error'] ?? '';
    }
    if (empty($errDetail)) {
        if ($httpCode === 200 && empty($cookieVal)) {
            $errDetail = 'Ответ 200 OK получен, но сессионный маркер connect.sid не найден';
        } else {
            $errDetail = "Неверный логин или пароль (HTTP $httpCode)";
        }
    }

    return ['ok' => false, 'code' => $httpCode, 'message' => $errDetail];
}

function resetAviaBitSessions() {
    try {
        $db = getDb();
        $db->exec("DELETE FROM plan_settings WHERE setting_key LIKE 'aviabit_cookie_%'");
    } catch (Exception $e) {}
    foreach (['nordwind', 'ikar'] as $name) {
        foreach (getAviaBitSessionDirs() as $dir) {
            $sf = "{$dir}/.session_{$name}.json";
            if (file_exists($sf)) {
                @unlink($sf);
            }
        }
    }
}

/**
 * Пакетное выполнение HTTP GET-запросов к AviaBit через облачный шлюз или curl_multi с ограничением пула.
 * Возвращает ассоциативный массив результатов вида ['ok' => [key => json], 'failed' => [req...]].
 */
function execCurlMultiBatch($requests, $batchSize = 3, $timeoutSec = 12, $relayCfg = null) {
    $ok = [];
    $failed = [];
    if (empty($requests)) {
        return ['ok' => $ok, 'failed' => $failed];
    }
    if ($relayCfg === null) {
        $relayCfg = getAviaBitRelayConfig();
    }

    // Режим российского облачного шлюза (чанки по 20 запросов, внутри 4 потока)
    if (!empty($relayCfg['url'])) {
        $chunks = array_chunk($requests, 20);
        foreach ($chunks as $chunk) {
            $relayItems = [];
            $reqByKey = [];
            foreach ($chunk as $req) {
                $key = (string)$req['key'];
                $baseUrl = $req['baseUrl'];
                $cookieVal = $req['cookie'];
                $reqByKey[$key] = $req;
                $relayItems[] = [
                    'key' => $key,
                    'url' => $req['url'],
                    'headers' => [
                        'Origin' => $baseUrl,
                        'Referer' => "$baseUrl/plan-flight",
                        'User-Agent' => 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
                        'Accept' => 'application/json, text/plain, */*',
                        'Cookie' => "connect.sid=$cookieVal",
                    ],
                ];
            }

            $relayRes = callAviaBitRelay([
                'mode' => 'batch',
                'max_workers' => 4,
                'timeout' => max(3, min(15, (int)$timeoutSec)),
                'requests' => $relayItems,
            ], 35, $relayCfg);

            $results = ($relayRes['ok'] && is_array($relayRes['data']['results'] ?? null))
                ? $relayRes['data']['results']
                : [];

            foreach ($reqByKey as $key => $req) {
                $itemRes = $results[$key] ?? null;
                $code = is_array($itemRes) ? (int)($itemRes['status'] ?? 0) : 0;
                $body = is_array($itemRes) ? (string)($itemRes['body'] ?? '') : '';
                $parsed = ($code === 200 && $body !== '') ? json_decode($body, true) : null;
                if ($code === 200 && is_array($parsed)) {
                    $ok[$key] = $parsed;
                } else {
                    $failed[] = $req;
                }
            }
        }
        return ['ok' => $ok, 'failed' => $failed];
    }

    // Прямой режим curl_multi с вежливым размером пула и паузой между чанками
    $chunks = array_chunk($requests, max(1, (int)$batchSize));
    foreach ($chunks as $chunkIdx => $chunk) {
        if ($chunkIdx > 0) {
            usleep(180000); // 180 мс между чанками для мягкого профиля нагрузки
        }
        $mh = curl_multi_init();
        $handles = [];
        $reqByKey = [];

        foreach ($chunk as $req) {
            $key = $req['key'];
            $baseUrl = $req['baseUrl'];
            $cookieVal = $req['cookie'];
            $reqByKey[$key] = $req;

            $ch = curl_init($req['url']);
            curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);
            curl_setopt($ch, CURLOPT_TIMEOUT, $timeoutSec);
            curl_setopt($ch, CURLOPT_CONNECTTIMEOUT, 5);
            curl_setopt($ch, CURLOPT_SSL_VERIFYPEER, false);
            curl_setopt($ch, CURLOPT_HTTPHEADER, [
                "Origin: $baseUrl",
                "Referer: $baseUrl/plan-flight",
                'User-Agent: Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
                'Accept: application/json, text/plain, */*',
                "Cookie: connect.sid=$cookieVal"
            ]);
            curl_multi_add_handle($mh, $ch);
            $handles[$key] = $ch;
        }

        $running = null;
        do {
            curl_multi_exec($mh, $running);
            if ($running > 0) {
                curl_multi_select($mh, 0.2);
            }
        } while ($running > 0);

        foreach ($handles as $key => $ch) {
            $resp = curl_multi_getcontent($ch);
            $code = curl_getinfo($ch, CURLINFO_HTTP_CODE);
            $parsed = ($code === 200 && $resp !== false && $resp !== '') ? json_decode($resp, true) : null;
            if ($code === 200 && is_array($parsed)) {
                $ok[$key] = $parsed;
            } else {
                $failed[] = $reqByKey[$key];
            }
            curl_multi_remove_handle($mh, $ch);
            curl_close($ch);
        }
        curl_multi_close($mh);
    }

    return ['ok' => $ok, 'failed' => $failed];
}

/**
 * Разбор данных о пассажирах из блоков load и preliminary.
 */
function parseAviaBitPaxData($preliminaryList, $loadList, $fallbackPaxRaw = '') {
    $paxRaw = trim((string)$fallbackPaxRaw);
    $layout = '';

    if (!empty($preliminaryList) && is_array($preliminaryList)) {
        $leg0 = $preliminaryList[0] ?? [];
        if (is_array($leg0)) {
            $preInfo = trim((string)($leg0['prePassengerInfo'] ?? ''));
            if ($preInfo !== '') {
                $paxRaw = $preInfo;
            }
            $layout = trim((string)($leg0['prePlaneComponovkaInfo'] ?? ''));
        }
    }

    $paxCount = '';
    $paxM = '';
    $paxF = '';
    $paxCh = '';
    $paxInf = '';

    if (!empty($loadList) && is_array($loadList)) {
        $ld0 = $loadList[0] ?? [];
        if (is_array($ld0)) {
            $m = $ld0['M'] ?? $ld0['Male'] ?? $ld0['Man'] ?? null;
            $w = $ld0['W'] ?? $ld0['F'] ?? $ld0['Female'] ?? $ld0['Woman'] ?? null;
            $ch = $ld0['CHD'] ?? $ld0['CH'] ?? $ld0['C'] ?? null;
            $inf = $ld0['INF'] ?? $ld0['Inf'] ?? $ld0['I'] ?? null;
            $adt = $ld0['ADT'] ?? $ld0['Adult'] ?? $ld0['A'] ?? null;

            if ($m !== null || $w !== null) {
                $paxM = $m !== null ? (string)(int)$m : '';
                $paxF = $w !== null ? (string)(int)$w : '';
            } elseif ($adt !== null) {
                $adtVal = (int)$adt;
                $mVal = (int)ceil($adtVal / 2);
                $fVal = $adtVal - $mVal;
                $paxM = $mVal > 0 ? (string)$mVal : '';
                $paxF = $fVal > 0 ? (string)$fVal : '';
            }

            if ($ch !== null) {
                $paxCh = (string)(int)$ch;
            }
            if ($inf !== null) {
                $paxInf = (string)(int)$inf;
            }

            $totAdt = (int)$paxM + (int)$paxF;
            $totCh = (int)$paxCh;
            if ($totAdt + $totCh > 0) {
                $paxCount = (string)($totAdt + $totCh);
            } elseif (($m !== null || $w !== null || $adt !== null) && $paxRaw === '') {
                // В load явно пришли нулевые поля пассажиров
                $paxCount = '0';
            }
        }
    }

    if ($paxCount === '' && $paxRaw !== '') {
        $parts = explode('/', $paxRaw);
        if (count($parts) >= 4) {
            $paxM = trim($parts[0]);
            $paxF = trim($parts[1]);
            $paxCh = trim($parts[2]);
            $paxInf = trim($parts[3]);
            $paxCount = (string)((int)$paxM + (int)$paxF + (int)$paxCh);
        } elseif (count($parts) === 3) {
            $adt = (int)trim($parts[0]);
            $paxCh = trim($parts[1]);
            $paxInf = trim($parts[2]);
            $mVal = (int)ceil($adt / 2);
            $fVal = $adt - $mVal;
            $paxM = (string)$mVal;
            $paxF = (string)$fVal;
            $paxCount = (string)($adt + (int)$paxCh);
        } elseif (count($parts) >= 2) {
            $adt = (int)trim($parts[0]);
            $paxCh = trim($parts[1]);
            $mVal = (int)ceil($adt / 2);
            $fVal = $adt - $mVal;
            $paxM = (string)$mVal;
            $paxF = (string)$fVal;
            $paxCount = (string)($adt + (int)$paxCh);
        } elseif (count($parts) === 1 && is_numeric(trim($parts[0]))) {
            $adt = (int)trim($parts[0]);
            $mVal = (int)ceil($adt / 2);
            $fVal = $adt - $mVal;
            $paxM = (string)$mVal;
            $paxF = (string)$fVal;
            $paxCount = (string)$adt;
        } else {
            $paxCount = $paxRaw;
        }
    }

    return [
        'pax' => $paxCount,
        'pax_m' => $paxM,
        'pax_f' => $paxF,
        'pax_ch' => $paxCh,
        'pax_inf' => $paxInf,
        'layout' => $layout,
        'pax_raw' => $paxRaw
    ];
}

/**
 * Фолбэк-парсинг экипажа из XML-строки поля crew в plan-flight.
 */
function parseAviaBitCrewXml($crewXmlStr) {
    if (empty($crewXmlStr) || !is_string($crewXmlStr)) return '';
    if (preg_match('/<!DOCTYPE|<!ENTITY/i', $crewXmlStr)) return '';

    $cockpit = 0;
    $cabin = 0;
    $its = 0;
    $pax = 0;

    if (preg_match_all('/<employee\b([^>]*)\/?>/iu', $crewXmlStr, $matches)) {
        foreach ($matches[1] as $attrs) {
            $ctype = '';
            $arm = '';
            if (preg_match('/\bcrewType\s*=\s*["\'](\d+)["\']/iu', $attrs, $m)) {
                $ctype = $m[1];
            }
            if (preg_match('/\barmChair\s*=\s*["\']([^"\']*)["\']/iu', $attrs, $m)) {
                $arm = trim($m[1]);
            }

            if ($ctype === '0') $cockpit++;
            elseif ($ctype === '1') $cabin++;
            elseif ($ctype === '2') $its++;
            elseif ($ctype === '4') $pax++;
            elseif ($arm !== '') {
                if (in_array($arm, ['КС', '2П', 'ПИ', 'КСи', 'КВС/Н'], true)) $cockpit++;
                elseif (in_array($arm, ['СБ', 'БП', 'БИ'], true)) $cabin++;
                elseif (in_array($arm, ['ИС', 'ИТС'], true)) $its++;
                elseif ($arm === 'П') $pax++;
            }
        }
    }

    return ($cockpit > 0 || $cabin > 0 || $its > 0 || $pax > 0) ? "{$cockpit}/{$cabin}/{$its}/{$pax}" : '';
}

function fetchAviaBitSchedule($baseUrl, $username, $password, $startTsMs, $endTsMs, $name = 'nordwind', &$diag = [], &$errors = [], $relayCfg = null) {
    $origin = rtrim($baseUrl, '/');
    $referer = $origin . '/plan-flight';

    $defaultCookies = [
        'nordwind' => 's%3ArghcgrAycdgvsI__Q2iZay-vUij_Yaze.uyVqX6K71%2FcuQ7tYDw%2BH91oWDKhclzgYq6w6HGSqvsM',
        'ikar' => 's%3AS9kWveGtvxwmmq_YoZv0H6tOW0GW9a2O.MscjJmSqUjyniNClfqtbf61hqLGMwCfjXRuFNW6USUw'
    ];

    $cookieVal = getAviaBitCookie($name, $defaultCookies[$name] ?? '');

    $headers = [
        "Origin: $origin",
        "Referer: $referer",
        'User-Agent: Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
        'Content-Type: application/json',
        'Accept: application/json, text/plain, */*',
        "Cookie: connect.sid=$cookieVal"
    ];

    // 1. Прямой запрос суточного плана полетов со всеми бортами флота (полный охват входящих плеч)
    $url = "$origin/api/plan-flight?dateBegin={$startTsMs}&dateEnd={$endTsMs}&eng=false&apCode=3&apId=0&showCancel=false";
    $res1 = aviabitHttpSingle($url, 'GET', $headers, null, 15, 5, $relayCfg);
    $schedCode = (int)$res1['status'];
    $schedRes = (string)$res1['body'];
    $schedErr = (string)$res1['error'];

    $diag[] = "[$name] sched_code: $schedCode, len: " . strlen($schedRes) . ($schedErr !== '' ? ", err: $schedErr" : '');

    // Если произошла сетевая ошибка или таймаут — НЕ запускаем бессмысленный логин и повтор
    if ($schedErr !== '' || $schedCode === 0) {
        if (empty($relayCfg['url'])) {
            // 15 минут тишины для авто-сверок в прямом режиме, чтобы не продлевать бан IP Beget
            setAviaBitDirectCooldown(900);
        }
        $errors[] = "[$name] Сервер AviaBit не отвечает" . ($schedErr !== '' ? " ($schedErr)" : '');
        return [];
    }

    // Любой реальный HTTP-ответ от AviaBit снимает паузу прямого режима
    if (empty($relayCfg['url']) && $schedCode > 0) {
        clearAviaBitDirectCooldown();
    }

    if ($schedCode === 200 && $schedRes !== '') {
        $data = json_decode($schedRes, true);
        if (is_array($data)) {
            return $data;
        }
    }

    // 2. Повторная авторизация ТОЛЬКО если сессия истекла (302 / 401 / 403)
    if (!in_array($schedCode, [302, 401, 403], true)) {
        $errors[] = "[$name] Неожиданный ответ AviaBit (HTTP $schedCode)";
        return [];
    }

    $authPayload = json_encode([
        'rememberMe' => true,
        'version' => [
            'date' => '2026-10-15T08:00:00.000Z',
            'company' => 'ООО "АвиаБит"',
            'number' => '9.10.1'
        ],
        'eng' => false,
        'username' => $username,
        'password' => $password
    ]);

    $authRes = aviabitHttpSingle(
        "$origin/api/auth",
        'POST',
        [
            "Origin: $origin",
            "Referer: $referer",
            'User-Agent: Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
            'Content-Type: application/json',
            'Accept: application/json, text/plain, */*'
        ],
        $authPayload,
        15,
        5,
        $relayCfg
    );

    if (!empty($authRes['error'])) {
        $errors[] = "[$name] Ошибка авторизации AviaBit ({$authRes['error']})";
        return [];
    }

    $authJson = @json_decode((string)$authRes['body'], true);
    if (is_array($authJson) && (($authJson['code'] ?? '') === 'CHECK_AUTH_FAILED')) {
        $errors[] = "[$name] Требуется код 2FA (подтвердите в Админке → Шлюз AviaBit)";
        $diag[] = "[$name] auth need_2fa";
        return [];
    }

    $newCookie = trim((string)($authRes['set_cookie'] ?? ''));
    if ((int)$authRes['status'] !== 200 || $newCookie === '') {
        $authMsg = is_array($authJson) ? ($authJson['message'] ?? $authJson['error'] ?? '') : '';
        $errors[] = "[$name] Не удалось авторизоваться в AviaBit" . ($authMsg !== '' ? " ($authMsg)" : " (HTTP {$authRes['status']})");
        $diag[] = "[$name] auth failed: HTTP {$authRes['status']}";
        return [];
    }

    saveAviaBitCookie($name, $newCookie);
    $headers[count($headers) - 1] = "Cookie: connect.sid=$newCookie";

    // Повторный запрос расписания с новой кукой
    $res2 = aviabitHttpSingle($url, 'GET', $headers, null, 15, 5, $relayCfg);
    $diag[] = "[$name] sched2_code: {$res2['status']}, len: " . strlen((string)$res2['body']);
    if (!empty($res2['error'])) {
        $errors[] = "[$name] Повторный запрос расписания не удался ({$res2['error']})";
        return [];
    }

    if ((int)$res2['status'] === 200 && !empty($res2['body'])) {
        $data = json_decode($res2['body'], true);
        if (is_array($data)) {
            return $data;
        }
    }
    $errors[] = "[$name] Не удалось загрузить расписание после входа (HTTP {$res2['status']})";
    return [];
}

// ----------------------------------------------------
// ЭНДПОИНТ: /fetch_schedule (Парсер AviaBit)
// ----------------------------------------------------
if ($route === '/fetch_schedule') {
    @set_time_limit(90);
    getAuthUser();
    $input = getJsonInput();
    $dateFrom = $input['date_from'] ?? date('d.m.Y');
    $timeFrom = $input['time_from'] ?? '08:00';
    $dateTo = $input['date_to'] ?? date('d.m.Y', strtotime('+1 day'));
    $timeTo = $input['time_to'] ?? '14:00';
    $airline = $input['airline'] ?? 'both';
    $forceRefresh = !empty($input['force_refresh']);

    $dFromParts = explode('.', $dateFrom);
    $tFromParts = explode(':', $timeFrom);
    $dToParts = explode('.', $dateTo);
    $tToParts = explode(':', $timeTo);

    if (count($dFromParts) === 3 && count($dToParts) === 3) {
        $startBoundTs = mktime(0, 0, 0, (int)$dFromParts[1], (int)$dFromParts[0], (int)$dFromParts[2]);
        $endBoundTs = mktime(23, 59, 59, (int)$dToParts[1], (int)$dToParts[0], (int)$dToParts[2]);
        $shiftStartTs = mktime((int)($tFromParts[0] ?? 8), (int)($tFromParts[1] ?? 0), 0, (int)$dFromParts[1], (int)$dFromParts[0], (int)$dFromParts[2]);
        $shiftEndTs = mktime((int)($tToParts[0] ?? 14), (int)($tToParts[1] ?? 0), 0, (int)$dToParts[1], (int)$dToParts[0], (int)$dToParts[2]);
    } else {
        $startBoundTs = strtotime('today 00:00:00');
        $endBoundTs = strtotime('tomorrow 23:59:59');
        $shiftStartTs = strtotime('today 08:00:00');
        $shiftEndTs = strtotime('tomorrow 14:00:00');
    }

    $tsStartMs = $startBoundTs * 1000;
    $tsEndMs = $endBoundTs * 1000;

    // Динамический фильтр разрешенных аэропортов вылета
    $allowedDeps = [];
    if (!empty($input['allowed_departures']) && is_array($input['allowed_departures'])) {
        foreach ($input['allowed_departures'] as $code) {
            $c = strtoupper(trim($code));
            if ($c) $allowedDeps[$c] = true;
        }
    } else {
        try {
            $db = getDb();
            initAirportsTable($db);
            $rows = $db->query("SELECT code FROM plan_departure_airports WHERE is_enabled = 1")->fetchAll(PDO::FETCH_COLUMN);
            if (!empty($rows)) {
                foreach ($rows as $c) {
                    $allowedDeps[strtoupper(trim($c))] = true;
                }
            }
        } catch (Exception $e) {}
    }

    if (empty($allowedDeps)) {
        $allowedDeps = [
            'KQT' => true, 'VRA' => true, 'GOI' => true, 'GOX' => true, 'DYU' => true, 'ISB' => true,
            'CCC' => true, 'CXR' => true, 'HOG' => true, 'REN' => true, 'OSS' => true, 'PMW' => true,
            'PMV' => true, 'ROV' => true, 'XIY' => true, 'AER' => true, 'SUI' => true, 'UUD' => true,
            'UTP' => true, 'LBD' => true, 'HTA' => true, 'SSH' => true, 'SVO' => true, 'TAS' => true,
            'NMA' => true, 'TJU' => true, 'SKD' => true
        ];
    }

    $iataCities = [
        'KQT' => 'Бохтар', 'VRA' => 'Варадеро', 'GOI' => 'Гоа', 'GOX' => 'Гоа', 'DYU' => 'Душанбе',
        'ISB' => 'Исламабад', 'CCC' => 'Кайококо', 'CXR' => 'Камрань', 'HOG' => 'Ольгин',
        'REN' => 'Оренбург', 'OSS' => 'Ош', 'PMW' => 'Парламар', 'PMV' => 'Парламар',
        'ROV' => 'Ростов', 'XIY' => 'Сиань', 'AER' => 'Сочи', 'SUI' => 'Сухум',
        'UUD' => 'Улан-Удэ', 'UTP' => 'Утапао', 'LBD' => 'Худжант', 'HTA' => 'Чита',
        'SSH' => 'Шарм Эль Шейх', 'SVO' => 'Москва', 'TAS' => 'Ташкент', 'NMA' => 'Наманган',
        'TJU' => 'Куляб', 'SKD' => 'Самарканд', 'KZN' => 'Казань', 'BAX' => 'Барнаул',
        'LED' => 'Питер', 'UFA' => 'Уфа', 'KGD' => 'Калининград', 'SVX' => 'Екатеринбург',
        'IKT' => 'Иркутск', 'KJA' => 'Красноярск', 'OVB' => 'Новосибирск', 'PEE' => 'Пермь',
        'TOF' => 'Томск', 'TJM' => 'Тюмень', 'MRV' => 'Мин.Воды', 'MCX' => 'Махачкала',
        'GRV' => 'Грозный', 'VOG' => 'Волгоград', 'ASF' => 'Астрахань', 'AYT' => 'Анталья',
        'NJC' => 'Нижневартовск', 'OSW' => 'Орск', 'GOJ' => 'Н.Новгород', 'OMS' => 'Омск',
        'KUF' => 'Самара', 'CEK' => 'Челябинск', 'NOZ' => 'Новокузнецк', 'NBC' => 'Нижнекамск',
        'MQF' => 'Магнитогорск', 'SCW' => 'Сыктывкар', 'VVO' => 'Владивосток', 'KHV' => 'Хабаровск',
        'IJK' => 'Ижевск', 'CSY' => 'Чебоксары', 'KRR' => 'Краснодар', 'AAQ' => 'Анапа',
        'IST' => 'Стамбул', 'DXB' => 'Дубай', 'DWC' => 'Дубай', 'HRG' => 'Хургада',
        'BHK' => 'Бухара', 'FEG' => 'Фергана', 'UGU' => 'Ургенч', 'FRU' => 'Бишкек',
        'EVN' => 'Ереван', 'GYD' => 'Баку', 'TBS' => 'Тбилиси'
    ];

    try {
        $db = getDb();
        initAirportsTable($db);
        $customCities = $db->query("SELECT code, city_name FROM plan_departure_airports")->fetchAll(PDO::FETCH_KEY_PAIR);
        if ($customCities) {
            $iataCities = array_merge($iataCities, $customCities);
        }
    } catch (Exception $e) {}

    $defaultUser = getSystemSetting('aviabit_username', 'a.zubkov');
    $defaultPass = getSystemSetting('aviabit_password', 'SoLnCeVo1985');

    $avbNwUser = getSystemSetting('aviabit_nw_username', $defaultUser);
    $avbNwPass = getSystemSetting('aviabit_nw_password', $defaultPass);
    $urlNordwind = getSystemSetting('aviabit_url_nordwind', 'https://aviabit.nordwindairlines.ru');

    $avbIkUser = getSystemSetting('aviabit_ik_username', $defaultUser);
    $avbIkPass = getSystemSetting('aviabit_ik_password', $defaultPass);
    $urlIkar = getSystemSetting('aviabit_url_ikar', 'https://aviabit.ikar.aero');

    $relayCfg = getAviaBitRelayConfig();
    $sortedDepKeys = array_keys($allowedDeps);
    sort($sortedDepKeys);
    $cacheKey = implode('|', [$dateFrom, $timeFrom, $dateTo, $timeTo, $airline, implode(',', $sortedDepKeys)]);
    $cacheFile = rtrim(sys_get_temp_dir(), '/\\') . '/aeroplan_aviabit_cache_' . md5($cacheKey) . '.json';

    // Защита от продления бана IP Beget: во время cooldown фоновые авто-сверки не шлют пакеты на AviaBit
    if (empty($relayCfg['url']) && !$forceRefresh) {
        $cooldownRem = getAviaBitDirectCooldownRemaining();
        if ($cooldownRem > 0) {
            $cooldownMins = (int)ceil($cooldownRem / 60);
            echo json_encode([
                'success' => false,
                'cooldown' => true,
                'retry_after_sec' => $cooldownRem,
                'count' => 0,
                'flights' => [],
                'message' => "Прямой доступ к AviaBit с хостинга временно на паузе ({$cooldownMins} мин), чтобы не продлевать блокировку IP. Подключите российский шлюз в Админке → Шлюз AviaBit или нажмите ручную загрузку позже.",
                'diag' => ["direct_cooldown_remaining={$cooldownRem}s"]
            ]);
            exit;
        }
    }

    // Серверный кэш-дедупликатор (120 сек) для фоновых авто-сверок со всех вкладок
    if (!$forceRefresh && file_exists($cacheFile)) {
        $cacheAge = time() - (int)@filemtime($cacheFile);
        if ($cacheAge >= 0 && $cacheAge < 120) {
            $cachedRaw = @file_get_contents($cacheFile);
            $cachedJson = is_string($cachedRaw) ? @json_decode($cachedRaw, true) : null;
            if (is_array($cachedJson) && !empty($cachedJson['success'])) {
                $cachedJson['cached'] = true;
                $cachedJson['cache_age_sec'] = $cacheAge;
                echo json_encode($cachedJson);
                exit;
            }
        }
    }

    $rawFlights = [];
    $diag = [];
    $errors = [];
    if ($airline === 'both' || $airline === 'nordwind') {
        $nw = fetchAviaBitSchedule($urlNordwind, $avbNwUser, $avbNwPass, $tsStartMs, $tsEndMs, 'nordwind', $diag, $errors, $relayCfg);
        if (!empty($nw)) {
            foreach ($nw as &$f) { $f['_airline'] = 'nordwind'; }
            $rawFlights = array_merge($rawFlights, $nw);
        }
    }
    if ($airline === 'both' || $airline === 'ikar') {
        $ik = fetchAviaBitSchedule($urlIkar, $avbIkUser, $avbIkPass, $tsStartMs, $tsEndMs, 'ikar', $diag, $errors, $relayCfg);
        if (!empty($ik)) {
            foreach ($ik as &$f) { $f['_airline'] = 'ikar'; }
            $rawFlights = array_merge($rawFlights, $ik);
        }
    }

    if (empty($rawFlights) && !empty($errors)) {
        echo json_encode([
            'success' => false,
            'count' => 0,
            'flights' => [],
            'message' => implode(' | ', $errors),
            'diag' => $diag,
            'interval_info' => "{$dateFrom} {$timeFrom} — {$dateTo} {$timeTo}"
        ]);
        exit;
    }

    // Индексация всех рейсов флота по бортовым номерам для вычисления входящих плеч
    $flightsByTail = [];
    foreach ($rawFlights as $rf) {
        $rawT = trim($rf['pln'] ?? '');
        $cTail = str_replace(['RA-', 'RA', '-'], '', $rawT);
        if ($cTail) {
            if (!isset($flightsByTail[$cTail])) {
                $flightsByTail[$cTail] = [];
            }
            $flightsByTail[$cTail][] = $rf;
        }
    }

    // 1. Предварительная фильтрация кандидатов
    $candidates = [];
    $seenKeys = [];

    foreach ($rawFlights as $idx => $fl) {
        $flightNo = trim($fl['flight'] ?? '');
        $dep = strtoupper(trim($fl['airPortTOCode'] ?? ''));
        $arr = strtoupper(trim($fl['airPortLACode'] ?? ''));
        if (empty($flightNo) || empty($dep) || empty($arr)) continue;
        if (!isset($allowedDeps[$dep])) continue;

        // Исключаем резервные рейсы (~РЕ307д, ~РЕЗ, РЕЗ, REZ, ~ и т.д.) и спецрейсы
        if (strpos($flightNo, '~') !== false) continue;
        if (stripos($flightNo, 'РЕЗ') !== false || stripos($flightNo, 'REZ') !== false) continue;
        if (!empty($fl['isSpecialFlight'])) continue;
        $flClean = str_replace(['-', ' '], '', $flightNo);

        // Ожидаемое / расчетное время вылета (при переносе/задержке) или плановое по расписанию
        // Приоритет: 1. Расчетное/перенесенное (dateTakeoffCalculation) -> 2. Плановое (dateTakeoff) -> 3. Фактическое (dateTakeoffReal)
        // Обратите внимание: dateTakeoffReal не заменяет ожидаемое время вылета, а выводится отдельно в колонке "Маршрут" как реальный взлет!
        $takeoffRaw = $fl['dateTakeoffCalculation'] ?? $fl['dateTakeoff'] ?? $fl['dateTakeoffReal'] ?? '';

        $timeStr = '';
        $flightDate = date('d.m', $shiftStartTs);

        if ($takeoffRaw) {
            $dt = strtotime($takeoffRaw);
            if ($dt) {
                // Строгая фильтрация по Московскому времени смены
                if ($dt < $shiftStartTs || $dt > $shiftEndTs) {
                    continue;
                }
                $timeStr = date('G:i', $dt);
                $flightDate = date('d.m', $dt);
            }
        }

        $key = "{$flClean}_{$flightDate}_{$dep}_{$arr}";
        if (isset($seenKeys[$key])) continue;
        $seenKeys[$key] = true;

        $fl['_clean_flight'] = $flClean;
        $fl['_flight_date'] = $flightDate;
        $fl['_time_str'] = $timeStr;
        $candidates[] = $fl;
    }

    // 2. Двухэтапная батч-загрузка оперативной информации (пассажиры/экипаж) и телеграмм с ретраями
    $preliminaries = [];
    $telexLists = [];
    $telegrams = [];
    $cfpTelegrams = [];

    $defaultCookies = [
        'nordwind' => 's%3ArghcgrAycdgvsI__Q2iZay-vUij_Yaze.uyVqX6K71%2FcuQ7tYDw%2BH91oWDKhclzgYq6w6HGSqvsM',
        'ikar' => 's%3AS9kWveGtvxwmmq_YoZv0H6tOW0GW9a2O.MscjJmSqUjyniNClfqtbf61hqLGMwCfjXRuFNW6USUw'
    ];
    $cookiesByAirline = [
        'nordwind' => getAviaBitCookie('nordwind', $defaultCookies['nordwind']),
        'ikar' => getAviaBitCookie('ikar', $defaultCookies['ikar'])
    ];

    if (!empty($candidates)) {
        // 2.1 Батч-загрузка ТОЛЬКО preliminary-crew-load (порциями по 10) с повторной попыткой
        $prelimReqs = [];
        foreach ($candidates as $c) {
            $pfId = $c['pfRecordId'] ?? null;
            if (!$pfId) continue;
            $airlineName = $c['_airline'] ?? 'nordwind';
            $baseUrl = ($airlineName === 'ikar') ? 'https://aviabit.ikar.aero' : 'https://aviabit.nordwindairlines.ru';
            $cookieVal = $cookiesByAirline[$airlineName] ?? ($defaultCookies[$airlineName] ?? '');
            $prelimReqs[] = [
                'key' => (string)$pfId,
                'url' => "$baseUrl/api/preliminary-crew-load?planFlightId=$pfId&eng=false",
                'baseUrl' => $baseUrl,
                'cookie' => $cookieVal
            ];
        }

        $batchRes1 = execCurlMultiBatch($prelimReqs, 3, 12, $relayCfg);
        foreach ($batchRes1['ok'] as $pfKey => $json) {
            $preliminaries[(int)$pfKey] = $json;
        }
        $failedAfterRetry = 0;
        if (!empty($batchRes1['failed'])) {
            $retryRes = execCurlMultiBatch($batchRes1['failed'], 2, 12, $relayCfg);
            foreach ($retryRes['ok'] as $pfKey => $json) {
                $preliminaries[(int)$pfKey] = $json;
            }
            $failedAfterRetry = count($retryRes['failed']);
        }
        $diag[] = "prelim: total=" . count($prelimReqs) . ", loaded=" . count($preliminaries) . ", failed_after_retry=" . $failedAfterRetry;

        // 2.2 Ранняя фильтрация (включая строгую проверку SVO) ДО загрузки телеграмм
        $filteredCandidates = [];
        foreach ($candidates as $c) {
            $dep = strtoupper(trim($c['airPortTOCode'] ?? ''));
            $pfId = $c['pfRecordId'] ?? null;
            $operData = $pfId ? ($preliminaries[$pfId] ?? []) : [];
            $preliminaryList = $operData['preliminary'] ?? [];
            $loadList = $operData['load'] ?? [];

            $paxData = parseAviaBitPaxData($preliminaryList, $loadList, $c['prePassengerInfo'] ?? '');
            $paxCount = $paxData['pax'];

            // Строгий фильтр SVO: допускаем в план ТОЛЬКО если preliminary реально получен и пассажиров ровно 0
            if ($dep === 'SVO') {
                $hasPrelimData = $pfId && isset($preliminaries[$pfId]) && (!empty($preliminaryList) || !empty($loadList));
                if (!$hasPrelimData || $paxCount === '' || !is_numeric($paxCount) || (int)$paxCount > 0) {
                    continue;
                }
            }

            $c['_parsed_pax'] = $paxData;
            $filteredCandidates[] = $c;
        }
        $candidates = $filteredCandidates;
        $diag[] = "filtered_candidates=" . count($candidates);

        // 2.3 Батч-загрузка списка телеграмм (telex-list) ТОЛЬКО для прошедших фильтр рейсов
        $tlistReqs = [];
        foreach ($candidates as $c) {
            $pfId = $c['pfRecordId'] ?? null;
            if (!$pfId) continue;
            $airlineName = $c['_airline'] ?? 'nordwind';
            $baseUrl = ($airlineName === 'ikar') ? 'https://aviabit.ikar.aero' : 'https://aviabit.nordwindairlines.ru';
            $cookieVal = $cookiesByAirline[$airlineName] ?? ($defaultCookies[$airlineName] ?? '');
            $tlistReqs[] = [
                'key' => (string)$pfId,
                'url' => "$baseUrl/api/telex-list?planFlightId=$pfId",
                'baseUrl' => $baseUrl,
                'cookie' => $cookieVal
            ];
        }

        $tlistBatch1 = execCurlMultiBatch($tlistReqs, 3, 10, $relayCfg);
        foreach ($tlistBatch1['ok'] as $pfKey => $json) {
            $telexLists[(int)$pfKey] = $json;
        }
        if (!empty($tlistBatch1['failed'])) {
            $tlistRetry = execCurlMultiBatch($tlistBatch1['failed'], 2, 12, $relayCfg);
            foreach ($tlistRetry['ok'] as $pfKey => $json) {
                $telexLists[(int)$pfKey] = $json;
            }
        }

        // 2.4 Выбор приоритетной грузовой телеграммы (FBL -> FFM -> UWS -> LDM) и CFP и батч-загрузка их текстов
        $msgReqs = [];
        $bestMeta = [];
        $ldmCpmFlags = [];
        foreach ($candidates as $c) {
            $pfId = $c['pfRecordId'] ?? null;
            if (!$pfId || empty($telexLists[$pfId])) continue;

            $tData = $telexLists[$pfId];
            $allTelegrams = [];
            foreach ($tData as $route => $items) {
                if (is_array($items)) {
                    foreach ($items as $it) $allTelegrams[] = $it;
                }
            }

            // Проверяем наличие обеих телеграмм LDM и CPM в списке телеграмм рейса
            $hasLdmTelex = false;
            $hasCpmTelex = false;
            foreach ($allTelegrams as $t) {
                $tCode = strtoupper(trim((string)($t['name'] ?? $t['telexCode'] ?? $t['code'] ?? '')));
                if ($tCode === '') continue;
                if (preg_match('/(^|[^A-Z])LDM($|[^A-Z])/', $tCode) === 1) {
                    $hasLdmTelex = true;
                }
                if (preg_match('/(^|[^A-Z])CPM($|[^A-Z])/', $tCode) === 1) {
                    $hasCpmTelex = true;
                }
                if ($hasLdmTelex && $hasCpmTelex) break;
            }
            $ldmCpmFlags[$pfId] = ($hasLdmTelex && $hasCpmTelex);

            $bestT = null;
            foreach (['FBL', 'FFM', 'UWS', 'LDM'] as $targetName) {
                foreach ($allTelegrams as $t) {
                    $tName = strtoupper($t['name'] ?? $t['telexCode'] ?? '');
                    if ($tName === $targetName) {
                        $bestT = $t;
                        break;
                    }
                }
                if ($bestT) break;
            }

            $bestCfp = null;
            for ($k = count($allTelegrams) - 1; $k >= 0; $k--) {
                $tName = strtoupper($allTelegrams[$k]['name'] ?? $allTelegrams[$k]['telexCode'] ?? '');
                if (strpos($tName, 'CFP') !== false || strpos($tName, 'OFP') !== false) {
                    $bestCfp = $allTelegrams[$k];
                    break;
                }
            }

            $airlineName = $c['_airline'] ?? 'nordwind';
            $baseUrl = ($airlineName === 'ikar') ? 'https://aviabit.ikar.aero' : 'https://aviabit.nordwindairlines.ru';
            $cookieVal = $cookiesByAirline[$airlineName] ?? ($defaultCookies[$airlineName] ?? '');

            if ($bestT) {
                $tId = $bestT['id'] ?? $bestT['telexID'] ?? null;
                $tName = strtoupper($bestT['name'] ?? $bestT['telexCode'] ?? '');
                if ($tId) {
                    $msgKey = "load_{$pfId}";
                    $bestMeta[$msgKey] = $tName;
                    $msgReqs[] = [
                        'key' => $msgKey,
                        'url' => "$baseUrl/api/telex-message?id=$tId",
                        'baseUrl' => $baseUrl,
                        'cookie' => $cookieVal
                    ];
                }
            }

            if ($bestCfp) {
                $cfpId = $bestCfp['id'] ?? $bestCfp['telexID'] ?? null;
                if ($cfpId) {
                    $msgReqs[] = [
                        'key' => "cfp_{$pfId}",
                        'url' => "$baseUrl/api/telex-message?id=$cfpId",
                        'baseUrl' => $baseUrl,
                        'cookie' => $cookieVal
                    ];
                }
            }
        }

        $msgBatch1 = execCurlMultiBatch($msgReqs, 3, 10, $relayCfg);
        $msgCombined = $msgBatch1['ok'];
        if (!empty($msgBatch1['failed'])) {
            $msgRetry = execCurlMultiBatch($msgBatch1['failed'], 2, 12, $relayCfg);
            $msgCombined = array_merge($msgCombined, $msgRetry['ok']);
        }
        foreach ($msgCombined as $hKey => $json) {
            if (strpos($hKey, 'load_') === 0) {
                $pfId = (int)substr($hKey, 5);
                $json['target_name'] = $bestMeta[$hKey] ?? '';
                $telegrams[$pfId] = $json;
            } elseif (strpos($hKey, 'cfp_') === 0) {
                $pfId = (int)substr($hKey, 4);
                $cfpTelegrams[$pfId] = $json;
            }
        }
    }

    // 3. Формирование итогового списка рейсов
    $processed = [];
    foreach ($candidates as $idx => $fl) {
        $flClean = $fl['_clean_flight'];
        $flightDate = $fl['_flight_date'];
        $timeStr = $fl['_time_str'];
        $dep = strtoupper(trim($fl['airPortTOCode'] ?? ''));
        $arr = strtoupper(trim($fl['airPortLACode'] ?? ''));
        $pfId = $fl['pfRecordId'] ?? null;

        $tailRaw = trim($fl['pln'] ?? '');
        $tail = str_replace(['RA-', 'RA', '-'], '', $tailRaw);
        $layout = trim($fl['prePlaneComponovkaInfo'] ?? '');
        $acType = detectPlaneType($fl['plnType'] ?? $fl['planeType'] ?? '', $tail, $layout);

        $relTime = '';
        if ($timeStr && strpos($timeStr, ':') !== false) {
            $p = explode(':', $timeStr);
            $totalMins = (int)$p[0] * 60 + (int)$p[1] - 40;
            if ($totalMins < 0) $totalMins += 24 * 60;
            $relH = floor($totalMins / 60) % 24;
            $relM = $totalMins % 60;
            $relTime = sprintf('%02d:%02d', $relH, $relM);
        }

        $operData = $preliminaries[$pfId] ?? [];
        $preliminaryList = $operData['preliminary'] ?? [];
        $loadList = $operData['load'] ?? [];
        $crewList = $operData['crew'] ?? [];

        $paxData = $fl['_parsed_pax'] ?? parseAviaBitPaxData($preliminaryList, $loadList, $fl['prePassengerInfo'] ?? '');
        if (empty($layout) && !empty($paxData['layout'])) {
            $layout = $paxData['layout'];
        }
        if (empty($acType) && !empty($layout)) {
            $acType = detectPlaneType('', $tail, $layout);
        }

        $paxCount = $paxData['pax'];
        $paxM = $paxData['pax_m'];
        $paxF = $paxData['pax_f'];
        $paxCh = $paxData['pax_ch'];
        $paxInf = $paxData['pax_inf'];

        // Экипаж: Летный / Салон / ИТС / Пасс (с фолбэком на XML-строку crew из расписания)
        $cockpit = 0; $cabin = 0; $its = 0; $paxCrew = 0;
        if (!empty($crewList) && is_array($crewList)) {
            foreach ($crewList as $cr) {
                if (!empty($cr['isAirport'])) continue;
                $ctype = $cr['crewType'] ?? -1;
                if ($ctype === 0) $cockpit++;
                elseif ($ctype === 1) $cabin++;
                elseif ($ctype === 2) $its++;
                elseif ($ctype === 4) $paxCrew++;
            }
        }
        $crewStr = ($cockpit > 0 || $cabin > 0 || $its > 0 || $paxCrew > 0) ? "{$cockpit}/{$cabin}/{$its}/{$paxCrew}" : '';
        if ($crewStr === '' && !empty($fl['crew'])) {
            $crewStr = parseAviaBitCrewXml($fl['crew']);
        }

        // Город прилёта (назначения)
        $cityName = $iataCities[$arr] ?? '';
        if (empty($cityName) && !empty($preliminaryList) && is_array($preliminaryList) && count($preliminaryList) > 1) {
            $leg1 = $preliminaryList[1] ?? [];
            $rawName = trim($leg1['airportName'] ?? '');
            if (strpos($rawName, '(') !== false) {
                $rawName = trim(explode('(', $rawName)[0]);
            }
            if (!empty($rawName)) {
                $cityName = $rawName;
            }
        }
        if (empty($cityName)) {
            $cityName = $arr;
        }

        $airports = "{$dep}-{$arr}";

        // Парсинг телеграмм (FBL / FFM / UWS) для извлечения Груза (Cargo) и Почты (Mail)
        $telexData = $telegrams[$pfId] ?? [];
        $telexText = $telexData['text'] ?? '';
        $telexCode = $telexData['target_name'] ?? $telexData['code'] ?? '';
        $tlgLoad = parseTelegramLoad($telexText, $telexCode);

        $cargoVal = $tlgLoad['cargo'] ?? '';
        $mailVal = $tlgLoad['mail'] ?? '';

        // Парсинг телеграммы CFP для автоматического извлечения топлива (Block, Trip, Taxi)
        $cfpData = $cfpTelegrams[$pfId] ?? [];
        $cfpText = $cfpData['text'] ?? '';
        $tlgFuel = parseTelegramCfp($cfpText);
        $fuelBlock = $tlgFuel['fuel_block'] ?? '';
        $fuelTrip = $tlgFuel['fuel_trip'] ?? '';
        $fuelTaxi = $tlgFuel['fuel_taxi'] ?? '';
        $galleyVal = $tlgFuel['galley'] ?? '';

        // Фолбэк на preliminary load block если в телеграмме нет
        if ($cargoVal === '' && !empty($loadList) && is_array($loadList)) {
            $ld0 = $loadList[0] ?? [];
            if (!empty($ld0['Cg']) && (int)$ld0['Cg'] > 0) {
                $cargoVal = (string)$ld0['Cg'];
            }
        }
        if ($mailVal === '' && !empty($loadList) && is_array($loadList)) {
            $ld0 = $loadList[0] ?? [];
            if (!empty($ld0['Ml']) && (int)$ld0['Ml'] > 0) {
                $mailVal = (string)$ld0['Ml'];
            }
        }

        // Расчет времени движения борта (В пути -> Сел -> Вылетел)
        $outboundTakeoffTime = '';
        if (!empty($fl['dateTakeoffReal'])) {
            $tTs = strtotime($fl['dateTakeoffReal']);
            if ($tTs) $outboundTakeoffTime = date('G:i', $tTs);
        }

        $inboundFlight = '';
        $inboundDep = '';
        $inboundTakeoffTime = '';
        $inboundLandingCalc = '';
        $inboundLandingTime = '';
        $planeStatus = '';

        $tailFlights = $flightsByTail[$tail] ?? [];
        $bestInbound = null;
        $bestInboundDepTs = -1;
        $airborneLeg = null;
        $flightTakeoffRaw = $fl['dateTakeoffCalculation'] ?? $fl['dateTakeoff'] ?? $fl['dateTakeoffReal'] ?? '';
        $flightTs = !empty($flightTakeoffRaw) ? strtotime($flightTakeoffRaw) : $shiftStartTs;

        foreach ($tailFlights as $cIn) {
            // Проверяем, находится ли борт в воздухе на каком-либо рейсе прямо сейчас
            if (!empty($cIn['dateTakeoffReal']) && empty($cIn['dateLandingReal'])) {
                $airborneLeg = $cIn;
            }

            $cInArr = strtoupper(trim($cIn['airPortLACode'] ?? ''));
            if ($cInArr !== $dep) continue;
            if (!empty($cIn['pfRecordId']) && !empty($fl['pfRecordId']) && $cIn['pfRecordId'] == $fl['pfRecordId']) continue;

            $inDepRaw = $cIn['dateTakeoffCalculation'] ?? $cIn['dateTakeoffReal'] ?? $cIn['dateTakeoff'] ?? '';
            if ($inDepRaw) {
                $inDepTs = strtotime($inDepRaw);
                if ($inDepTs) {
                    if ($flightTs > 0 && $inDepTs >= $flightTs) {
                        continue;
                    }
                    if ($inDepTs > $bestInboundDepTs) {
                        $bestInboundDepTs = $inDepTs;
                        $bestInbound = $cIn;
                    }
                }
            }
        }

        if ($bestInbound) {
            $inboundFlight = trim($bestInbound['flight'] ?? '');
            $inboundDep = strtoupper(trim($bestInbound['airPortTOCode'] ?? ''));
            if (!empty($bestInbound['dateTakeoffReal'])) {
                $t = strtotime($bestInbound['dateTakeoffReal']);
                if ($t) $inboundTakeoffTime = date('G:i', $t);
            }
            if (!empty($bestInbound['dateLandingReal'])) {
                $t = strtotime($bestInbound['dateLandingReal']);
                if ($t) $inboundLandingTime = date('G:i', $t);
            }
            $calcRaw = $bestInbound['dateLandingCalculation'] ?? $bestInbound['dateLanding'] ?? '';
            if ($calcRaw) {
                $t = strtotime($calcRaw);
                if ($t) $inboundLandingCalc = date('G:i', $t);
            }
        }

        if ($outboundTakeoffTime !== '') {
            $planeStatus = 'departed';
        } elseif ($inboundLandingTime !== '') {
            $planeStatus = 'landed';
        } elseif ($inboundTakeoffTime !== '') {
            $planeStatus = 'inbound_flying';
        } elseif ($airborneLeg) {
            $planeStatus = 'other_flying';
            $inboundFlight = trim($airborneLeg['flight'] ?? '');
            $inboundDep = strtoupper(trim($airborneLeg['airPortLACode'] ?? ''));
            $calcRaw = $airborneLeg['dateLandingCalculation'] ?? $airborneLeg['dateLanding'] ?? '';
            if ($calcRaw) {
                $t = strtotime($calcRaw);
                if ($t) $inboundLandingCalc = date('G:i', $t);
            }
        } elseif ($inboundDep !== '') {
            $planeStatus = 'scheduled';
        }

        if ($paxCh === '' && $paxCount !== '') {
            $paxCh = '0';
        }
        if ($paxInf === '' && $paxCount !== '') {
            $paxInf = '0';
        }

        $processed[] = [
            'id' => 'fl_' . time() . '_' . $idx,
            'flight' => $flClean,
            'flight_date' => $flightDate,
            'route_city' => $cityName,
            'route_airports' => $airports,
            'time' => $timeStr,
            'release_time' => $relTime,
            'ac_num' => $tail,
            'ac_type' => $acType,
            'ac_config' => $layout,
            'pax' => $paxCount,
            'pax_m' => $paxM,
            'pax_f' => $paxF,
            'pax_ch' => $paxCh,
            'pax_inf' => $paxInf,
            'crew' => $crewStr,
            'fuel_block' => $fuelBlock,
            'fuel_trip' => $fuelTrip,
            'fuel_taxi' => $fuelTaxi,
            'fuel_confirmed' => false,
            'dow' => '',
            'doi' => '',
            'galley' => $galleyVal ?: 'D',
            'mtow' => getFleetMtow($tail),
            'mtow_manual' => false,
            'lir_sent' => false,
            'cargo' => $cargoVal,
            'mail' => $mailVal,
            'baggage' => '',
            'szv_sent' => false,
            'ldm_sent' => false,
            'ldm_auto_applied' => false,
            'ldm_cpm_received' => !empty($ldmCpmFlags[$pfId]),
            'astra_times_sent' => false,
            'status' => 'pending',
            'notes' => '',
            'inbound_flight' => $inboundFlight,
            'inbound_dep' => $inboundDep,
            'inbound_takeoff_time' => $inboundTakeoffTime,
            'inbound_landing_calc' => $inboundLandingCalc,
            'inbound_landing_time' => $inboundLandingTime,
            'outbound_takeoff_time' => $outboundTakeoffTime,
            'plane_status' => $planeStatus
        ];
    }

    $responsePayload = [
        'success' => true,
        'count' => count($processed),
        'flights' => $processed,
        'diag' => $diag,
        'warnings' => $errors,
        'via_relay' => !empty($relayCfg['url']),
        'interval_info' => "{$dateFrom} {$timeFrom} — {$dateTo} {$timeTo}"
    ];

    if (count($processed) > 0) {
        @file_put_contents($cacheFile, json_encode($responsePayload, JSON_UNESCAPED_UNICODE), LOCK_EX);
    }

    echo json_encode($responsePayload);
    exit;
}

// ----------------------------------------------------
// ЭНДПОИНТЫ АДМИНИСТРАТОРА И МОДЕРАТОРА: /admin/users
// ----------------------------------------------------
if (strpos($route, '/admin/users') === 0) {
    $authUser = getAuthUser();
    if ($authUser['role'] !== 'admin' && $authUser['role'] !== 'moderator') {
        http_response_code(403);
        echo json_encode(['detail' => 'Доступ разрешен только Администратору или Модератору']);
        exit;
    }

    $isModerator = ($authUser['role'] === 'moderator');
    $db = getDb();
    $method = $_SERVER['REQUEST_METHOD'];

    $targetId = null;
    if (preg_match('#/admin/users/(\d+)#', $route, $matches)) {
        $targetId = (int)$matches[1];
    }

    if ($method === 'GET') {
        $stmt = $db->query("SELECT id, username, full_name, role, is_active, created_at FROM plan_users ORDER BY id ASC");
        echo json_encode(['users' => $stmt->fetchAll()]);
        exit;
    }

    if ($method === 'POST' && !$targetId) {
        $input = getJsonInput();
        $username = strtolower(trim($input['username'] ?? ''));
        $password = $input['password'] ?? '';
        $fullName = trim($input['full_name'] ?? '');
        $role = $input['role'] ?? 'dispatcher';

        if ($isModerator && $role !== 'dispatcher') {
            http_response_code(403);
            echo json_encode(['detail' => "Модератор может создавать пользователей только с ролью 'Диспетчер'"]);
            exit;
        }

        if (!$username || !$password || !$fullName) {
            http_response_code(400);
            echo json_encode(['detail' => 'Заполните обязательные поля']);
            exit;
        }

        $check = $db->prepare("SELECT id FROM plan_users WHERE username = ?");
        $check->execute([$username]);
        if ($check->fetch()) {
            http_response_code(400);
            echo json_encode(['detail' => "Пользователь $username уже существует"]);
            exit;
        }

        list($hash, $salt) = hashPassword($password);
        $ins = $db->prepare("INSERT INTO plan_users (username, password_hash, salt, full_name, role, is_active, created_at) VALUES (?, ?, ?, ?, ?, 1, ?)");
        $ins->execute([$username, $hash, $salt, $fullName, $role, date('Y-m-d H:i:s')]);

        $actorTitle = $isModerator ? 'Модератор' : 'Администратор';
        logSystemEvent('INFO', 'auth', "$actorTitle '{$authUser['username']}' создал пользователя '$username' (роль: $role, ФИО: $fullName)", null, $authUser['id'], $authUser['username'], getClientIp());

        echo json_encode(['success' => true, 'message' => "Пользователь $username успешно создан"]);
        exit;
    }

    if ($method === 'PUT' || ($method === 'POST' && $targetId)) {
        $input = getJsonInput();
        $stmt = $db->prepare("SELECT * FROM plan_users WHERE id = ?");
        $stmt->execute([$targetId]);
        $targetUser = $stmt->fetch();

        if (!$targetUser) {
            http_response_code(404);
            echo json_encode(['detail' => 'Пользователь не найден']);
            exit;
        }

        if ($isModerator) {
            if (in_array($targetUser['role'], ['admin', 'moderator']) && $targetId !== (int)$authUser['id']) {
                http_response_code(403);
                echo json_encode(['detail' => 'Модератор не может редактировать учетные записи Администраторов и Модераторов']);
                exit;
            }
            if (isset($input['role']) && $input['role'] !== 'dispatcher') {
                http_response_code(403);
                echo json_encode(['detail' => "Модератор не может назначать роли кроме 'Диспетчер'"]);
                exit;
            }
        }

        $fullName = isset($input['full_name']) ? trim($input['full_name']) : $targetUser['full_name'];
        $username = isset($input['username']) ? strtolower(trim($input['username'])) : $targetUser['username'];
        $role = isset($input['role']) ? $input['role'] : $targetUser['role'];
        $isActive = isset($input['is_active']) ? ($input['is_active'] ? 1 : 0) : $targetUser['is_active'];

        if ($username !== $targetUser['username']) {
            $check = $db->prepare("SELECT id FROM plan_users WHERE username = ? AND id != ?");
            $check->execute([$username, $targetId]);
            if ($check->fetch()) {
                http_response_code(400);
                echo json_encode(['detail' => "Логин $username уже занят другим пользователем"]);
                exit;
            }
        }

        $passwordHash = $targetUser['password_hash'];
        $salt = $targetUser['salt'];

        $newPass = $input['new_password'] ?? $input['password'] ?? null;
        if (!empty($newPass)) {
            list($passwordHash, $salt) = hashPassword($newPass);
        }

        $upd = $db->prepare("UPDATE plan_users SET full_name = ?, username = ?, role = ?, is_active = ?, password_hash = ?, salt = ? WHERE id = ?");
        $upd->execute([$fullName, $username, $role, $isActive, $passwordHash, $salt, $targetId]);

        $actorTitle = $isModerator ? 'Модератор' : 'Администратор';
        logSystemEvent('INFO', 'auth', "$actorTitle '{$authUser['username']}' обновил пользователя '{$targetUser['username']}' (ID: $targetId)", null, $authUser['id'], $authUser['username'], getClientIp());

        echo json_encode([
            'success' => true,
            'message' => "Данные пользователя $username успешно обновлены"
        ]);
        exit;
    }

    if ($method === 'DELETE' && $targetId) {
        if ($authUser['role'] !== 'admin') {
            http_response_code(403);
            echo json_encode(['detail' => 'Удаление пользователей разрешено только Администратору']);
            exit;
        }

        if ($targetId === (int)$authUser['id']) {
            http_response_code(400);
            echo json_encode(['detail' => 'Нельзя удалить собственную учетную запись']);
            exit;
        }

        $stmt = $db->prepare("SELECT username FROM plan_users WHERE id = ?");
        $stmt->execute([$targetId]);
        $targetUser = $stmt->fetch();
        $deletedName = $targetUser ? $targetUser['username'] : "ID $targetId";

        $del = $db->prepare("DELETE FROM plan_users WHERE id = ?");
        $del->execute([$targetId]);

        logSystemEvent('WARN', 'auth', "Администратор '{$authUser['username']}' удалил пользователя '$deletedName' (ID: $targetId)", null, $authUser['id'], $authUser['username'], getClientIp());

        echo json_encode(['success' => true, 'message' => 'Пользователь удален']);
        exit;
    }
}

// ----------------------------------------------------
// ЭНДПОИНТЫ: /admin/logs (Журнал системных логов)
// ----------------------------------------------------
if (strpos($route, '/admin/logs') === 0) {
    $authUser = getAuthUser();
    if ($authUser['role'] !== 'admin' && $authUser['role'] !== 'moderator') {
        http_response_code(403);
        echo json_encode(['detail' => 'Доступ разрешен только Администратору или Модератору']);
        exit;
    }

    $db = getDb();
    initLogsTable($db);
    $method = $_SERVER['REQUEST_METHOD'];

    // 1. Настройки срока хранения логов
    if ($route === '/admin/logs/settings') {
        if ($method === 'GET') {
            echo json_encode(['retention_days' => getLogRetentionDays()]);
            exit;
        }
        if ($method === 'POST') {
            if ($authUser['role'] !== 'admin') {
                http_response_code(403);
                echo json_encode(['detail' => 'Изменение срока хранения логов разрешено только Администратору']);
                exit;
            }
            $input = getJsonInput();
            $days = max(1, min(365, (int)($input['retention_days'] ?? 7)));
            setSystemSetting('log_retention_days', (string)$days);
            $deleted = cleanupOldLogs($days);
            logSystemEvent('INFO', 'system', "Администратор '{$authUser['username']}' изменил срок хранения логов на $days дней (удалено $deleted устаревших записей)", null, $authUser['id'], $authUser['username'], getClientIp());
            echo json_encode([
                'success' => true,
                'retention_days' => $days,
                'deleted_count' => $deleted,
                'message' => "Срок хранения установлен: $days дн. Удалено устаревших записей: $deleted"
            ]);
            exit;
        }
    }

    // 2. Очистка логов
    if ($route === '/admin/logs/clear' && $method === 'POST') {
        if ($authUser['role'] !== 'admin') {
            http_response_code(403);
            echo json_encode(['detail' => 'Очистка журнала логов разрешена только Администратору']);
            exit;
        }
        $input = getJsonInput();
        if (!empty($input['clear_all'])) {
            $stmt = $db->query("DELETE FROM plan_system_logs");
            $deleted = $stmt->rowCount();
            logSystemEvent('WARN', 'system', "Администратор '{$authUser['username']}' полностью очистил журнал логов", null, $authUser['id'], $authUser['username'], getClientIp());
            echo json_encode(['success' => true, 'deleted_count' => $deleted, 'message' => 'Все логи успешно удалены']);
            exit;
        } else {
            $days = isset($input['days']) ? (int)$input['days'] : getLogRetentionDays();
            $deleted = cleanupOldLogs($days);
            logSystemEvent('INFO', 'system', "Администратор '{$authUser['username']}' выполнил ручную очистку логов старше $days дней (удалено $deleted)", null, $authUser['id'], $authUser['username'], getClientIp());
            echo json_encode(['success' => true, 'deleted_count' => $deleted, 'message' => "Удалено $deleted записей старше $days дней"]);
            exit;
        }
    }

    // 3. Получение списка логов
    if ($method === 'GET') {
        cleanupOldLogs();

        $level = $_GET['level'] ?? null;
        $module = $_GET['module'] ?? null;
        $search = $_GET['search'] ?? null;
        $limit = max(1, min(1000, (int)($_GET['limit'] ?? 200)));
        $offset = max(0, (int)($_GET['offset'] ?? 0));

        $where = [];
        $params = [];

        if ($level && strtoupper($level) !== 'ALL') {
            $where[] = "level = ?";
            $params[] = strtoupper($level);
        }
        if ($module && strtolower($module) !== 'all') {
            $where[] = "module = ?";
            $params[] = strtolower($module);
        }
        if ($search && trim($search)) {
            $term = '%' . trim($search) . '%';
            $where[] = "(message LIKE ? OR details LIKE ? OR username LIKE ? OR ip_address LIKE ?)";
            $params[] = $term;
            $params[] = $term;
            $params[] = $term;
            $params[] = $term;
        }

        $whereSql = !empty($where) ? ("WHERE " . implode(" AND ", $where)) : "";

        // Total count
        $cntStmt = $db->prepare("SELECT COUNT(*) as cnt FROM plan_system_logs $whereSql");
        $cntStmt->execute($params);
        $total = (int)$cntStmt->fetch()['cnt'];

        // Stats
        $statStmt = $db->query("SELECT level, COUNT(*) as cnt FROM plan_system_logs GROUP BY level");
        $stats = ['total' => 0, 'error' => 0, 'warn' => 0, 'info' => 0];
        while ($row = $statStmt->fetch()) {
            $lvl = strtoupper($row['level']);
            $c = (int)$row['cnt'];
            $stats['total'] += $c;
            if (strpos($lvl, 'ERROR') !== false || strpos($lvl, 'CRIT') !== false) {
                $stats['error'] += $c;
            } elseif (strpos($lvl, 'WARN') !== false) {
                $stats['warn'] += $c;
            } elseif (strpos($lvl, 'INFO') !== false) {
                $stats['info'] += $c;
            }
        }

        // Rows
        $selSql = "SELECT id, level, module, message, details, user_id, username, ip_address, created_at FROM plan_system_logs $whereSql ORDER BY id DESC LIMIT $limit OFFSET $offset";
        $selStmt = $db->prepare($selSql);
        $selStmt->execute($params);
        $logs = $selStmt->fetchAll();

        echo json_encode([
            'logs' => $logs,
            'total' => $total,
            'stats' => $stats,
            'retention_days' => getLogRetentionDays()
        ]);
        exit;
    }
}

// ----------------------------------------------------
// ЭНДПОИНТ: /logs/client_error (Логирование клиентских ошибок интерфейса)
// ----------------------------------------------------
if ($route === '/logs/client_error' && $_SERVER['REQUEST_METHOD'] === 'POST') {
    $db = getDb();
    initLogsTable($db);

    $input = getJsonInput();
    $message = trim($input['message'] ?? 'Неизвестная ошибка интерфейса');
    $clientIp = getClientIp();

    $authUser = getOptionalAuthUser();
    $uId = $authUser ? $authUser['id'] : null;
    $uName = $authUser ? $authUser['username'] : 'anonymous';

    $details = [
        'source' => $input['source'] ?? '',
        'lineno' => $input['lineno'] ?? '',
        'colno' => $input['colno'] ?? '',
        'url' => $input['url'] ?? '',
        'stack' => $input['stack'] ?? ''
    ];

    logSystemEvent('ERROR', 'client', "Клиентская ошибка: $message", $details, $uId, $uName, $clientIp);

    // Оповещение в Telegram об ошибке
    $tgText = "🚨 <b>Клиентская ошибка интерфейса</b>\n\n"
        . "<b>Пользователь:</b> $uName\n"
        . "<b>IP:</b> $clientIp\n"
        . "<b>Ошибка:</b> <code>" . htmlspecialchars(substr($message, 0, 300)) . "</code>\n"
        . "<b>URL:</b> " . htmlspecialchars($input['url'] ?? '—');
    sendTelegramNotification($tgText, 'errors');

    echo json_encode(['success' => true]);
    exit;
}

// ----------------------------------------------------
// ЭНДПОИНТЫ: /admin/telegram/* (Настройки Telegram-оповещений)
// ----------------------------------------------------
if (strpos($route, '/admin/telegram') === 0) {
    $authUser = getAuthUser();
    if ($authUser['role'] !== 'admin' && $authUser['role'] !== 'moderator') {
        http_response_code(403);
        echo json_encode(['detail' => 'Доступ разрешен только Администратору или Модератору']);
        exit;
    }

    $isModerator = ($authUser['role'] === 'moderator');
    $method = $_SERVER['REQUEST_METHOD'];

    if ($route === '/admin/telegram/settings') {
        if ($method === 'GET') {
            $token = getSystemSetting('tg_bot_token', '');
            $maskedToken = (strlen($token) > 12) ? (substr($token, 0, 6) . '...' . substr($token, -4)) : (str_repeat('*', strlen($token)));
            $safeToken = $isModerator ? '' : $token;
            echo json_encode([
                'bot_token' => $safeToken,
                'masked_token' => $maskedToken,
                'has_token' => !empty($token),
                'chat_id' => getSystemSetting('tg_chat_id', ''),
                'notify_errors' => getSystemSetting('tg_notify_errors', '1') === '1',
                'notify_handover' => getSystemSetting('tg_notify_handover', '1') === '1',
                'notify_aviabit' => getSystemSetting('tg_notify_aviabit', '1') === '1'
            ]);
            exit;
        }

        if ($method === 'POST') {
            if ($authUser['role'] !== 'admin') {
                http_response_code(403);
                echo json_encode(['detail' => 'Сохранение настроек Telegram разрешено только Администратору']);
                exit;
            }
            $input = getJsonInput();
            setSystemSetting('tg_bot_token', trim($input['bot_token'] ?? ''));
            setSystemSetting('tg_chat_id', trim($input['chat_id'] ?? ''));
            setSystemSetting('tg_notify_errors', !empty($input['notify_errors']) ? '1' : '0');
            setSystemSetting('tg_notify_handover', !empty($input['notify_handover']) ? '1' : '0');
            setSystemSetting('tg_notify_aviabit', !empty($input['notify_aviabit']) ? '1' : '0');

            logSystemEvent('INFO', 'system', "Администратор '{$authUser['username']}' обновил настройки Telegram-оповещений", null, $authUser['id'], $authUser['username'], getClientIp());

            echo json_encode(['success' => true, 'message' => 'Настройки Telegram успешно сохранены']);
            exit;
        }
    }

    if ($route === '/admin/telegram/test' && $method === 'POST') {
        $input = getJsonInput();
        $token = trim($input['bot_token'] ?? getSystemSetting('tg_bot_token', ''));
        $chatId = trim($input['chat_id'] ?? getSystemSetting('tg_chat_id', ''));
        $msg = trim($input['message'] ?? "🔔 <b>Тест связи AeroPlan W&B</b>\nОповещения Telegram успешно настроены и функционируют штатно!");

        if (!$token || !$chatId) {
            http_response_code(400);
            echo json_encode(['detail' => 'Не указан Bot Token или Chat ID для отправки теста']);
            exit;
        }

        $url = "https://api.telegram.org/bot{$token}/sendMessage";
        $payload = json_encode([
            'chat_id' => $chatId,
            'text' => $msg,
            'parse_mode' => 'HTML',
            'disable_web_page_preview' => true
        ]);

        $opts = [
            'http' => [
                'method' => 'POST',
                'header' => "Content-Type: application/json\r\nUser-Agent: AeroPlan-WB-Monitor\r\n",
                'content' => $payload,
                'timeout' => 8,
                'ignore_errors' => true
            ]
        ];
        $ctx = stream_context_create($opts);
        $res = @file_get_contents($url, false, $ctx);

        $actorTitle = $isModerator ? 'Модератор' : 'Администратор';

        if ($res) {
            $jsonRes = json_decode($res, true);
            if (!empty($jsonRes['ok'])) {
                logSystemEvent('INFO', 'system', "Успешный тест связи с Telegram-ботом от $actorTitle '{$authUser['username']}' (Chat ID: $chatId)", null, $authUser['id'], $authUser['username'], getClientIp());
                echo json_encode(['success' => true, 'message' => 'Тестовое сообщение успешно доставлено в Telegram!']);
                exit;
            } else {
                $errDesc = $jsonRes['description'] ?? 'Ошибка Telegram API';
                logSystemEvent('ERROR', 'system', "Ошибка Telegram теста: $errDesc", null, $authUser['id'], $authUser['username'], getClientIp());
                http_response_code(502);
                echo json_encode(['detail' => "Telegram API вернул ошибку: $errDesc"]);
                exit;
            }
        } else {
            http_response_code(502);
            echo json_encode(['detail' => 'Не удалось связаться с сервером Telegram API']);
            exit;
        }
    }
}


// ----------------------------------------------------
// ЭНДПОИНТЫ: /admin/aviabit/* (Управление учетной записью парсера AviaBit)
// ----------------------------------------------------
if (strpos($route, '/admin/aviabit') === 0) {
    @set_time_limit(45);
    $authUser = getAuthUser();
    if ($authUser['role'] !== 'admin' && $authUser['role'] !== 'moderator') {
        http_response_code(403);
        echo json_encode(['detail' => 'Доступ разрешен только Администратору или Модератору']);
        exit;
    }

    $method = $_SERVER['REQUEST_METHOD'];

    if ($route === '/admin/aviabit/settings' || $route === '/admin/aviabit_settings') {
        if ($method === 'GET') {
            $defaultUser = getSystemSetting('aviabit_username', 'a.zubkov');
            $defaultPass = getSystemSetting('aviabit_password', 'SoLnCeVo1985');

            $userNw = getSystemSetting('aviabit_nw_username', $defaultUser);
            $passNw = getSystemSetting('aviabit_nw_password', $defaultPass);
            $urlNw = getSystemSetting('aviabit_url_nordwind', 'https://aviabit.nordwindairlines.ru');

            $userIk = getSystemSetting('aviabit_ik_username', $defaultUser);
            $passIk = getSystemSetting('aviabit_ik_password', $defaultPass);
            $urlIk = getSystemSetting('aviabit_url_ikar', 'https://aviabit.ikar.aero');

            $relayUrl = getSystemSetting('aviabit_relay_url', '');
            $relaySecret = getSystemSetting('aviabit_relay_secret', '');

            $hasNwCookie = !empty(getAviaBitCookie('nordwind', ''));
            $hasIkCookie = !empty(getAviaBitCookie('ikar', ''));

            echo json_encode([
                'username_nw' => $userNw,
                'password_nw' => $passNw,
                'url_nordwind' => $urlNw,
                'has_nordwind_session' => $hasNwCookie,
                'username_ik' => $userIk,
                'password_ik' => $passIk,
                'url_ikar' => $urlIk,
                'has_ikar_session' => $hasIkCookie,
                'relay_url' => $relayUrl,
                'relay_secret' => $relaySecret,
                'username' => $userNw,
                'password' => $passNw
            ]);
            exit;
        }

        if ($method === 'POST') {
            if ($authUser['role'] !== 'admin') {
                http_response_code(403);
                echo json_encode(['detail' => 'Изменение учетных данных AviaBit разрешено только Администратору']);
                exit;
            }
            $input = getJsonInput();
            $defaultUser = getSystemSetting('aviabit_username', 'a.zubkov');
            $defaultPass = getSystemSetting('aviabit_password', 'SoLnCeVo1985');
            $oldNwUser = getSystemSetting('aviabit_nw_username', $defaultUser);
            $oldNwPass = getSystemSetting('aviabit_nw_password', $defaultPass);
            $oldNwUrl = getSystemSetting('aviabit_url_nordwind', 'https://aviabit.nordwindairlines.ru');
            $oldIkUser = getSystemSetting('aviabit_ik_username', $defaultUser);
            $oldIkPass = getSystemSetting('aviabit_ik_password', $defaultPass);
            $oldIkUrl = getSystemSetting('aviabit_url_ikar', 'https://aviabit.ikar.aero');

            $credsChanged = false;

            if (isset($input['username_nw'])) {
                $val = trim($input['username_nw']);
                if ($val !== $oldNwUser) $credsChanged = true;
                setSystemSetting('aviabit_nw_username', $val);
                setSystemSetting('aviabit_username', $val);
            } elseif (isset($input['username'])) {
                $val = trim($input['username']);
                if ($val !== $oldNwUser) $credsChanged = true;
                setSystemSetting('aviabit_nw_username', $val);
                setSystemSetting('aviabit_username', $val);
            }

            if (isset($input['password_nw'])) {
                $val = (string)$input['password_nw'];
                if ($val !== $oldNwPass) $credsChanged = true;
                setSystemSetting('aviabit_nw_password', $val);
                setSystemSetting('aviabit_password', $val);
            } elseif (isset($input['password'])) {
                $val = (string)$input['password'];
                if ($val !== $oldNwPass) $credsChanged = true;
                setSystemSetting('aviabit_nw_password', $val);
                setSystemSetting('aviabit_password', $val);
            }

            if (isset($input['username_ik'])) {
                $val = trim($input['username_ik']);
                if ($val !== $oldIkUser) $credsChanged = true;
                setSystemSetting('aviabit_ik_username', $val);
            }
            if (isset($input['password_ik'])) {
                $val = (string)$input['password_ik'];
                if ($val !== $oldIkPass) $credsChanged = true;
                setSystemSetting('aviabit_ik_password', $val);
            }

            if (isset($input['url_nordwind'])) {
                $val = trim($input['url_nordwind']);
                if ($val !== $oldNwUrl) $credsChanged = true;
                setSystemSetting('aviabit_url_nordwind', $val);
            }
            if (isset($input['url_ikar'])) {
                $val = trim($input['url_ikar']);
                if ($val !== $oldIkUrl) $credsChanged = true;
                setSystemSetting('aviabit_url_ikar', $val);
            }

            if (array_key_exists('relay_url', $input)) {
                setSystemSetting('aviabit_relay_url', trim((string)$input['relay_url']));
            }
            if (array_key_exists('relay_secret', $input)) {
                setSystemSetting('aviabit_relay_secret', trim((string)$input['relay_secret']));
            }

            // Сбрасываем старые сессии только если реально изменились учётные данные / URL порталов AviaBit
            if ($credsChanged) {
                resetAviaBitSessions();
            }

            logSystemEvent('INFO', 'system', "Администратор '{$authUser['username']}' обновил настройки шлюза AviaBit" . ($credsChanged ? ' (сессии сброшены)' : ' (сессии сохранены)'), null, $authUser['id'], $authUser['username'], getClientIp());

            echo json_encode([
                'success' => true,
                'sessions_reset' => $credsChanged,
                'message' => $credsChanged
                    ? 'Учетные данные AviaBit успешно сохранены. Кэш сессий обновлен.'
                    : 'Настройки шлюза AviaBit успешно сохранены.'
            ]);
            exit;
        }
    }

    if ($route === '/admin/aviabit/test_relay' && $method === 'POST') {
        $input = getJsonInput();
        $relayUrl = array_key_exists('relay_url', $input) ? trim((string)$input['relay_url']) : null;
        $relaySecret = array_key_exists('relay_secret', $input) ? trim((string)$input['relay_secret']) : null;
        $relayCfg = getAviaBitRelayConfig($relayUrl, $relaySecret);

        $startedAt = microtime(true);
        $res = callAviaBitRelay(['mode' => 'ping'], 12, $relayCfg);
        $latencyMs = (int)round((microtime(true) - $startedAt) * 1000);

        if ($res['ok'] && !empty($res['data']['ok'])) {
            $svc = (string)($res['data']['service'] ?? 'relay');
            echo json_encode([
                'ok' => true,
                'latency_ms' => $latencyMs,
                'service' => $svc,
                'region' => (string)($res['data']['region'] ?? ''),
                'message' => "Шлюз доступен ({$latencyMs} мс, {$svc})"
            ]);
        } else {
            echo json_encode([
                'ok' => false,
                'latency_ms' => $latencyMs,
                'service' => '',
                'message' => $res['error'] ?: 'Не удалось связаться со шлюзом'
            ]);
        }
        exit;
    }

    if (($route === '/admin/aviabit/test' || $route === '/admin/aviabit_test') && $method === 'POST') {
        $input = getJsonInput();
        $target = $input['target'] ?? $input['airline'] ?? 'both';
        $relayCfg = getAviaBitRelayConfig(
            array_key_exists('relay_url', $input) ? (string)$input['relay_url'] : null,
            array_key_exists('relay_secret', $input) ? (string)$input['relay_secret'] : null
        );

        $defaultUser = getSystemSetting('aviabit_username', 'a.zubkov');
        $defaultPass = getSystemSetting('aviabit_password', 'SoLnCeVo1985');

        $testUserNw = trim($input['username_nw'] ?? $input['username'] ?? getSystemSetting('aviabit_nw_username', $defaultUser));
        $testPassNw = (string)($input['password_nw'] ?? $input['password'] ?? getSystemSetting('aviabit_nw_password', $defaultPass));
        $testUrlNw = trim($input['url_nordwind'] ?? getSystemSetting('aviabit_url_nordwind', 'https://aviabit.nordwindairlines.ru'));

        $testUserIk = trim($input['username_ik'] ?? $input['username'] ?? getSystemSetting('aviabit_ik_username', $defaultUser));
        $testPassIk = (string)($input['password_ik'] ?? $input['password'] ?? getSystemSetting('aviabit_ik_password', $defaultPass));
        $testUrlIk = trim($input['url_ikar'] ?? getSystemSetting('aviabit_url_ikar', 'https://aviabit.ikar.aero'));

        $nwResult = null;
        $ikResult = null;

        if ($target === 'both' || $target === 'nordwind') {
            $nwResult = testAviaBitAuth($testUrlNw, $testUserNw, $testPassNw, null, $relayCfg);
        }
        if ($target === 'both' || $target === 'ikar') {
            $ikResult = testAviaBitAuth($testUrlIk, $testUserIk, $testPassIk, null, $relayCfg);
        }

        $isSuccess = false;
        if ($target === 'both') {
            $isSuccess = (!empty($nwResult['ok']) || !empty($ikResult['ok']));
        } elseif ($target === 'nordwind') {
            $isSuccess = !empty($nwResult['ok']);
        } elseif ($target === 'ikar') {
            $isSuccess = !empty($ikResult['ok']);
        }

        logSystemEvent('INFO', 'system', "Тестирование подключения AviaBit ($target): Nordwind=" . (($nwResult['ok'] ?? false) ? 'OK' : 'ERR') . ", Ikar=" . (($ikResult['ok'] ?? false) ? 'OK' : 'ERR'), null, $authUser['id'], $authUser['username'], getClientIp());

        echo json_encode([
            'success' => $isSuccess,
            'nordwind' => $nwResult,
            'ikar' => $ikResult
        ]);
        exit;
    }

    if (($route === '/admin/aviabit/confirm_2fa' || $route === '/admin/aviabit_confirm_2fa') && $method === 'POST') {
        $input = getJsonInput();
        $airline = strtolower($input['airline'] ?? 'ikar');
        $code = trim($input['code'] ?? $input['confirmationCode'] ?? '');
        $relayCfg = getAviaBitRelayConfig(
            array_key_exists('relay_url', $input) ? (string)$input['relay_url'] : null,
            array_key_exists('relay_secret', $input) ? (string)$input['relay_secret'] : null
        );

        if (empty($code)) {
            http_response_code(400);
            echo json_encode(['ok' => false, 'message' => 'Введите код подтверждения из письма']);
            exit;
        }

        $defaultUser = getSystemSetting('aviabit_username', 'a.zubkov');
        $defaultPass = getSystemSetting('aviabit_password', 'SoLnCeVo1985');

        if ($airline === 'ikar') {
            $u = trim($input['username_ik'] ?? $input['username'] ?? getSystemSetting('aviabit_ik_username', $defaultUser));
            $p = (string)($input['password_ik'] ?? $input['password'] ?? getSystemSetting('aviabit_ik_password', $defaultPass));
            $url = trim($input['url_ikar'] ?? getSystemSetting('aviabit_url_ikar', 'https://aviabit.ikar.aero'));
        } else {
            $u = trim($input['username_nw'] ?? $input['username'] ?? getSystemSetting('aviabit_nw_username', $defaultUser));
            $p = (string)($input['password_nw'] ?? $input['password'] ?? getSystemSetting('aviabit_nw_password', $defaultPass));
            $url = trim($input['url_nordwind'] ?? getSystemSetting('aviabit_url_nordwind', 'https://aviabit.nordwindairlines.ru'));
        }

        $res = testAviaBitAuth($url, $u, $p, $code, $relayCfg);
        if (!empty($res['ok'])) {
            logSystemEvent('INFO', 'system', "Успешное 2FA-подтверждение сессии AviaBit ($airline) администратором '{$authUser['username']}'", null, $authUser['id'], $authUser['username'], getClientIp());
        } else {
            logSystemEvent('WARN', 'system', "Ошибка 2FA-подтверждения AviaBit ($airline): {$res['message']}", null, $authUser['id'], $authUser['username'], getClientIp());
        }

        echo json_encode($res);
        exit;
    }

    if (($route === '/admin/aviabit/reset_session' || $route === '/admin/aviabit_reset_session') && $method === 'POST') {
        resetAviaBitSessions();
        logSystemEvent('INFO', 'system', "Сброшен кэш активных сессий AviaBit администратором '{$authUser['username']}'", null, $authUser['id'], $authUser['username'], getClientIp());
        echo json_encode(['success' => true, 'message' => 'Кэш сессий AviaBit успешно очищен']);
        exit;
    }
}

// ----------------------------------------------------
// ----------------------------------------------------
// ВСПОМОГАТЕЛЬНЫЙ 2D ПАРСЕР PDF ГРАФИКОВ WBR (DOW / DOI)
// ----------------------------------------------------
function extractPdfPositionedText($pdfBinary) {
    $contentChunks = [];
    if (preg_match_all('/stream[\r\n]+(.*?)[\r\n]+endstream/s', $pdfBinary, $matches)) {
        foreach ($matches[1] as $stream) {
            $decomp = @gzuncompress($stream);
            if (!$decomp) {
                $decomp = @gzinflate($stream);
                if (!$decomp && strlen($stream) > 2) {
                    $decomp = @gzinflate(substr($stream, 2));
                }
            }
            if (!$decomp) {
                continue;
            }
            if (strpos($decomp, 'begincmap') !== false) {
                continue;
            }
            if (preg_match('/(?:^|[\r\n\s])(BT|ET|Tj|TJ|Td|TD|Tm)(?=$|[\r\n\s])/', $decomp)) {
                $contentChunks[] = $decomp;
            }
        }
    }

    if (empty($contentChunks)) {
        return [];
    }

    $combined = implode("\n", $contentChunks);
    $items = [];
    if (!preg_match_all('/(?:^|[\r\n\s])BT[\r\n\s](.*?)[\r\n\s]ET(?=$|[\r\n\s])/s', $combined, $btMatches)) {
        return [];
    }

    $opRegex = '/(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+Tm\b|(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+(Td|TD)\b|(-?\d+(?:\.\d+)?)\s+TL\b|T\*|(\[(?:[^\[\]]|\((?:[^()\\\\]|\\\\.)*\))*\]\s*TJ|\((?:[^()\\\\]|\\\\.)*\)\s*Tj)/s';

    foreach ($btMatches[1] as $block) {
        $x = 0.0;
        $y = 0.0;
        $lx = 0.0;
        $ly = 0.0;
        $tl = 0.0;

        if (!preg_match_all($opRegex, $block, $opMatches, PREG_SET_ORDER)) {
            continue;
        }

        foreach ($opMatches as $om) {
            if (isset($om[6]) && $om[6] !== '') {
                $x = (float)$om[5];
                $y = (float)$om[6];
                $lx = $x;
                $ly = $y;
            } elseif (isset($om[9]) && $om[9] !== '') {
                $tx = (float)$om[7];
                $ty = (float)$om[8];
                $lx += $tx;
                $ly += $ty;
                $x = $lx;
                $y = $ly;
                if ($om[9] === 'TD') {
                    $tl = -$ty;
                }
            } elseif (isset($om[10]) && $om[10] !== '') {
                $tl = (float)$om[10];
            } elseif ($om[0] === 'T*') {
                $ly -= $tl;
                $x = $lx;
                $y = $ly;
            } elseif (isset($om[11]) && $om[11] !== '') {
                $joined = '';
                if (preg_match_all('/\(((?:[^()\\\\]|\\\\.)*)\)/s', $om[11], $strMatches)) {
                    foreach ($strMatches[1] as $part) {
                        $part = preg_replace_callback('/\\\\([0-7]{3})/', function ($m) {
                            return chr(octdec($m[1]));
                        }, $part);
                        $part = strtr($part, ['\\(' => '(', '\\)' => ')', '\\\\' => '\\']);
                        $joined .= $part;
                    }
                }
                $joined = trim($joined);
                if ($joined !== '') {
                    $items[] = ['x' => $x, 'y' => $y, 'text' => $joined];
                }
            }
        }
    }

    return $items;
}

function groupPdfTextRows($items, $yTol = 3.5) {
    usort($items, function ($a, $b) {
        if ($a['y'] !== $b['y']) {
            return ($b['y'] <=> $a['y']);
        }
        return ($a['x'] <=> $b['x']);
    });

    $rows = [];
    foreach ($items as $it) {
        $placed = false;
        foreach ($rows as &$row) {
            if (abs($row['y'] - $it['y']) <= $yTol) {
                $row['items'][] = $it;
                $placed = true;
                break;
            }
        }
        unset($row);
        if (!$placed) {
            $rows[] = ['y' => $it['y'], 'items' => [$it]];
        }
    }

    usort($rows, function ($a, $b) {
        return ($b['y'] <=> $a['y']);
    });
    foreach ($rows as &$row) {
        usort($row['items'], function ($a, $b) {
            return ($a['x'] <=> $b['x']);
        });
    }
    unset($row);

    return $rows;
}

function parsePdfNumericToken($str) {
    $s = trim(str_replace([' ', ','], ['', '.'], (string)$str));
    if (!preg_match('/^-?\d+(?:\.\d+)?$/', $s)) {
        return null;
    }
    return (float)$s;
}

function countFleetMatrixCells($aircraftData) {
    $crews = 0;
    $cells = 0;
    $matrix = $aircraftData['matrix'] ?? null;
    if (is_array($matrix)) {
        foreach ($matrix as $pantries) {
            if (!is_array($pantries)) {
                continue;
            }
            $rowHasCell = false;
            foreach ($pantries as $cell) {
                if (is_array($cell) && isset($cell['dow']) && (int)$cell['dow'] > 0) {
                    $cells++;
                    $rowHasCell = true;
                }
            }
            if ($rowHasCell) {
                $crews++;
            }
        }
    }
    $subMatrices = $aircraftData['sub_matrices'] ?? null;
    if ($cells === 0 && is_array($subMatrices)) {
        foreach ($subMatrices as $qMat) {
            if (!is_array($qMat)) {
                continue;
            }
            foreach ($qMat as $pantries) {
                if (!is_array($pantries)) {
                    continue;
                }
                $rowHasCell = false;
                foreach ($pantries as $cell) {
                    if (is_array($cell) && isset($cell['dow']) && (int)$cell['dow'] > 0) {
                        $cells++;
                        $rowHasCell = true;
                    }
                }
                if ($rowHasCell) {
                    $crews++;
                }
            }
        }
    }
    return ['crews' => $crews, 'cells' => $cells];
}

function parseWbrPdfBinary($pdfBinary, $origName) {
    $items = extractPdfPositionedText($pdfBinary);
    $rows = groupPdfTextRows($items, 3.5);

    $rowLines = [];
    foreach ($rows as $r) {
        $texts = [];
        foreach ($r['items'] as $it) {
            $texts[] = $it['text'];
        }
        $rowLines[] = implode(' ', $texts);
    }
    $fullText = implode("\n", $rowLines);
    $fname = basename($origName);

    // 1. Бортовой номер (5 цифр)
    $tail = 'UNKNOWN';
    if (preg_match('/(?:Registration:?\s*(?:RA-?)?|RA-?)(\d{5})/i', $fullText, $m)) {
        $tail = $m[1];
    } elseif (preg_match('/(?:RA-?)?(\d{5})/i', $fname, $m)) {
        $tail = $m[1];
    }

    // 2. Оператор
    $isIkar = (
        stripos($fullText, 'ikar') !== false ||
        stripos($fname, 'dnd') !== false ||
        stripos($fname, 'e190') !== false ||
        stripos($fname, 'dow_doi') !== false ||
        strpos($tail, '027') === 0
    );
    if (stripos($fname, 'wbr_737-900_ra-7334') !== false) {
        $isIkar = false;
    } elseif (stripos($fname, 'dow_doi b739 ra7334') !== false) {
        $isIkar = true;
    }
    $operator = $isIkar ? 'EO' : 'N4';

    // 3. Модель ВС
    $model = 'UNKNOWN';
    if (preg_match('/Model:?[ \t]*([A-Za-z0-9\-]+(?:[ \t]+[A-Za-z0-9\-]+)?)/i', $fullText, $m)) {
        $model = trim($m[1]);
    } elseif (stripos($fname, '737-800') !== false || stripos($fname, '738') !== false || stripos($fullText, '737-800') !== false) {
        $model = 'B737-800';
    } elseif (stripos($fname, '737-900') !== false || stripos($fname, '739') !== false) {
        $model = 'B737-900ER';
    } elseif (stripos($fname, 'A321-NEO') !== false || stripos($fullText, 'A321-253') !== false) {
        $model = 'A321-NEO';
    } elseif (stripos($fname, 'A321') !== false) {
        $model = 'A321-200';
    } elseif (stripos($fname, 'A332') !== false || stripos($fullText, 'A330-200') !== false) {
        $model = 'A330-200';
    } elseif (stripos($fname, 'A333') !== false || stripos($fullText, 'A330-300') !== false) {
        $model = 'A330-300';
    } elseif (stripos($fname, 'E190') !== false || stripos($fullText, '190') !== false) {
        $model = 'ERJ 190-100';
    } elseif (stripos($fname, '777-200') !== false || stripos($fname, '772') !== false) {
        $model = 'B777-200ER';
    } elseif (stripos($fname, '777-300') !== false || stripos($fname, '773') !== false) {
        $model = 'B777-300ER';
    }

    // 4. Ревизия и дата
    $revision = '';
    if (preg_match('/Revision\s*(?:No\.?)?:?\s*(Rev\s*\d+(?:\.\d+)?|№\s*\d+(?:\.\d+)?|\d+(?:\.\d+)?)/ui', $fullText, $m)) {
        $revision = trim($m[1]);
    } elseif (preg_match('/№\s*(\d+(?:\.\d+)?)/u', $fullText, $m)) {
        $revision = '№' . $m[1];
    } elseif (preg_match('/rev_?(\d+(?:\.\d+)?)/i', $fname, $m)) {
        $revision = 'Rev ' . $m[1];
    }

    $dateVal = '';
    if (preg_match('/Date:?\s*([0-9]{1,2}-[A-Za-z]{3}-[0-9]{2,4}|[0-9]{2}\.[0-9]{2}\.[0-9]{2,4})/i', $fullText, $m)) {
        $dateVal = $m[1];
    } elseif (preg_match('/(20\d{6}|\d{2}[A-Za-z]{3}\d{2,4}|\d{8})/i', $fname, $m)) {
        $dateVal = $m[1];
    }

    // 5. Базовый вес и базовый индекс
    $basicWeight = null;
    $basicIndex = null;
    foreach ($rows as $rIdx => $r) {
        $lineTxt = $rowLines[$rIdx];
        if (stripos($lineTxt, 'Weight') !== false && stripos($lineTxt, 'Index') !== false) {
            for ($k = $rIdx + 1; $k <= min($rIdx + 3, count($rows) - 1); $k++) {
                foreach ($rows[$k]['items'] as $it) {
                    $cleanInt = str_replace(' ', '', $it['text']);
                    if ($basicWeight === null && preg_match('/^\d{5,6}$/', $cleanInt)) {
                        $basicWeight = (int)$cleanInt;
                    } elseif ($basicIndex === null) {
                        $fVal = parsePdfNumericToken($it['text']);
                        if ($fVal !== null && strpos(str_replace(',', '.', $it['text']), '.') !== false) {
                            $basicIndex = $fVal;
                        }
                    }
                }
            }
            if ($basicWeight !== null || $basicIndex !== null) {
                break;
            }
        }
    }
    if ($basicWeight === null && preg_match('/(?:Basic\s+Weight|Weight)[\s\r\n:]+(\d{5,6})/i', $fullText, $m)) {
        $basicWeight = (int)$m[1];
    }
    if ($basicIndex === null && preg_match('/Index[\s\r\n:]+([0-9]+[,\.][0-9]{1,2})/i', $fullText, $m)) {
        $basicIndex = (float)str_replace(',', '.', $m[1]);
    }

    // 6. Fly kit
    $flyKitMode = 'STANDARD';
    if (stripos($fname, 'nofak') !== false) {
        $flyKitMode = 'NO_FAK';
    } elseif (stripos($fname, 'fak2ake') !== false) {
        $flyKitMode = 'FAK_2AKE';
    }

    // 7. Предельные веса (MZFW, MTOW, MLAW)
    $maxWeightsMap = [
        '72271' => ['mtow' => 89000, 'mlaw' => 75500, 'mzfw' => 71500],
        '72273' => ['mtow' => 89000, 'mlaw' => 75500, 'mzfw' => 71500],
        '72324' => ['mtow' => 89000, 'mlaw' => 77800, 'mzfw' => 73800],
        '72325' => ['mtow' => 89000, 'mlaw' => 77800, 'mzfw' => 73800],
        '72326' => ['mtow' => 89000, 'mlaw' => 75500, 'mzfw' => 71500],
        '73271' => ['mtow' => 89000, 'mlaw' => 75500, 'mzfw' => 71500],
        '73273' => ['mtow' => 89000, 'mlaw' => 75500, 'mzfw' => 71500],
        '73324' => ['mtow' => 89000, 'mlaw' => 77800, 'mzfw' => 73800],
        '73325' => ['mtow' => 89000, 'mlaw' => 77800, 'mzfw' => 73800],
        '73326' => ['mtow' => 89000, 'mlaw' => 75500, 'mzfw' => 71500],
        '73270' => ['mtow' => 233000, 'mlaw' => 180000, 'mzfw' => 168000],
        '73328' => ['mtow' => 233000, 'mlaw' => 182000, 'mzfw' => 170000],
        '73848' => ['mtow' => 235000, 'mlaw' => 187000, 'mzfw' => 173000],
        '73849' => ['mtow' => 235000, 'mlaw' => 187000, 'mzfw' => 173000],
        '73850' => ['mtow' => 235000, 'mlaw' => 187000, 'mzfw' => 173000],
        '72322' => ['mtow' => 93500, 'mlaw' => 79200, 'mzfw' => 75600],
        '72323' => ['mtow' => 93500, 'mlaw' => 79200, 'mzfw' => 75600],
        '73322' => ['mtow' => 93500, 'mlaw' => 79200, 'mzfw' => 75600],
        '73323' => ['mtow' => 93500, 'mlaw' => 79200, 'mzfw' => 75600],
        '73269' => ['mtow' => 79015, 'mlaw' => 66360, 'mzfw' => 62731],
        '73321' => ['mtow' => 79015, 'mlaw' => 66360, 'mzfw' => 62731],
        '73311' => ['mtow' => 73508, 'mlaw' => 65317, 'mzfw' => 61688],
        '73312' => ['mtow' => 73508, 'mlaw' => 65317, 'mzfw' => 61688],
        '73313' => ['mtow' => 79000, 'mlaw' => 66360, 'mzfw' => 62731],
        '73316' => ['mtow' => 79000, 'mlaw' => 66360, 'mzfw' => 62731],
        '73317' => ['mtow' => 79000, 'mlaw' => 66360, 'mzfw' => 62731],
        '73314' => ['mtow' => 79015, 'mlaw' => 66360, 'mzfw' => 62731],
        '73315' => ['mtow' => 79015, 'mlaw' => 66360, 'mzfw' => 62731],
        '73318' => ['mtow' => 79000, 'mlaw' => 66360, 'mzfw' => 62731],
        '73319' => ['mtow' => 78925, 'mlaw' => 65770, 'mzfw' => 62731],
        '73343' => ['mtow' => 85139, 'mlaw' => 71350, 'mzfw' => 67721],
        '73344' => ['mtow' => 85139, 'mlaw' => 71350, 'mzfw' => 67721],
        '73340' => ['mtow' => 294835, 'mlaw' => 208652, 'mzfw' => 195044],
        '73341' => ['mtow' => 294835, 'mlaw' => 208652, 'mzfw' => 195044],
        '73342' => ['mtow' => 344548, 'mlaw' => 251290, 'mzfw' => 237682],
        '73847' => ['mtow' => 344548, 'mlaw' => 251290, 'mzfw' => 237682],
        '73272' => ['mtow' => 294835, 'mlaw' => 208652, 'mzfw' => 195044],
        '73347' => ['mtow' => 286670, 'mlaw' => 208652, 'mzfw' => 195044],
        '02739' => ['mtow' => 50300, 'mlaw' => 43000, 'mzfw' => 40800],
        '02740' => ['mtow' => 50300, 'mlaw' => 43000, 'mzfw' => 40800],
        '02741' => ['mtow' => 50300, 'mlaw' => 43000, 'mzfw' => 40800],
        '02743' => ['mtow' => 50300, 'mlaw' => 43000, 'mzfw' => 40800]
    ];
    $mw = $maxWeightsMap[$tail] ?? ['mtow' => null, 'mlaw' => null, 'mzfw' => null];

    // 8. 2D разбор матрицы кухонь и экипажей
    $matrix = [];
    $subMatrices = null;
    $pantryCodes = [];

    if (!$isIkar) {
        $pantryRow = null;
        $headers = [];
        foreach ($rows as $r) {
            $letters = [];
            $allValid = true;
            foreach ($r['items'] as $it) {
                if (preg_match('/^[ABCDEFGK]$/', $it['text'])) {
                    $letters[] = ['code' => $it['text'], 'x' => $it['x']];
                } elseif (!preg_match('/pantry|crew|code/i', $it['text'])) {
                    $allValid = false;
                }
            }
            if ($allValid && count($letters) >= 2) {
                $pantryRow = $r;
                $headers = $letters;
                break;
            }
        }
        foreach ($headers as $h) {
            $pantryCodes[] = $h['code'];
        }

        foreach ($rows as $r) {
            if ($pantryRow !== null && $r['y'] >= $pantryRow['y'] - 2) {
                continue;
            }
            $crewItem = null;
            foreach ($r['items'] as $it) {
                if (preg_match('/^\d+\/\d+\**$/', $it['text'])) {
                    $crewItem = $it;
                    break;
                }
            }
            if (!$crewItem) {
                continue;
            }
            $crew = trim(rtrim($crewItem['text'], '*'));
            $dataItems = [];
            foreach ($r['items'] as $it) {
                if ($it['x'] > $crewItem['x'] + 5) {
                    $dataItems[] = $it;
                }
            }

            $pairs = [];
            $dataCnt = count($dataItems);
            for ($j = 0; $j < $dataCnt; $j++) {
                $wStr = str_replace(' ', '', $dataItems[$j]['text']);
                if (preg_match('/^\d{4,6}$/', $wStr) && $j + 1 < $dataCnt) {
                    $idxVal = parsePdfNumericToken($dataItems[$j + 1]['text']);
                    if ($idxVal !== null) {
                        $pairs[] = [
                            'dow' => (int)$wStr,
                            'doi' => $idxVal,
                            'midX' => ($dataItems[$j]['x'] + $dataItems[$j + 1]['x']) / 2.0
                        ];
                        $j++;
                    }
                }
            }

            if (!empty($pairs) && !empty($headers)) {
                $matrix[$crew] = [];
                if (count($pairs) === count($headers)) {
                    foreach ($headers as $k => $h) {
                        $matrix[$crew][$h['code']] = ['dow' => $pairs[$k]['dow'], 'doi' => $pairs[$k]['doi']];
                    }
                } else {
                    foreach ($pairs as $pr) {
                        $best = $headers[0];
                        $bestDist = INF;
                        foreach ($headers as $h) {
                            $dist = abs($pr['midX'] - $h['x']);
                            if ($dist < $bestDist) {
                                $bestDist = $dist;
                                $best = $h;
                            }
                        }
                        if ($bestDist < 45.0) {
                            $matrix[$crew][$best['code']] = ['dow' => $pr['dow'], 'doi' => $pr['doi']];
                        }
                    }
                }
            }
        }
    } else {
        $headerRow = null;
        foreach ($rows as $r) {
            $hasCrew = false;
            $pLetters = 0;
            foreach ($r['items'] as $it) {
                if (preg_match('/^Crew$/i', $it['text'])) {
                    $hasCrew = true;
                } elseif (preg_match('/^[ABCDE]$/', $it['text'])) {
                    $pLetters++;
                }
            }
            if ($hasCrew && $pLetters >= 5) {
                $headerRow = $r;
                break;
            }
        }

        $isB772 = (stripos($fname, 'B772') !== false || stripos($fname, '777') !== false || stripos($fullText, '777') !== false);
        if ($headerRow !== null) {
            $crewCols = [];
            $pantryAnchors = [];
            foreach ($headerRow['items'] as $it) {
                if (preg_match('/^Crew$/i', $it['text'])) {
                    $crewCols[] = $it['x'];
                } elseif (preg_match('/^[ABCDE]$/', $it['text'])) {
                    $pantryAnchors[] = ['code' => $it['text'], 'x' => $it['x']];
                }
            }

            if ($isB772) {
                $pantryCodes = ['A', 'B', 'C', 'D', 'E'];
                $splitX = count($crewCols) >= 2 ? ($crewCols[1] - 15.0) : INF;
                $leftAnchors = [];
                $rightAnchors = [];
                foreach ($pantryAnchors as $a) {
                    if ($a['x'] < $splitX) {
                        $leftAnchors[] = $a;
                    } else {
                        $rightAnchors[] = $a;
                    }
                }

                $rowCnt = count($rows);
                for ($rIdx = 0; $rIdx < $rowCnt; $rIdx++) {
                    $r = $rows[$rIdx];
                    if ($r['y'] >= $headerRow['y'] - 2) {
                        continue;
                    }
                    $crewItems = [];
                    foreach ($r['items'] as $it) {
                        if (preg_match('/^\d+\/\d+$/', $it['text'])) {
                            $crewItems[] = $it;
                        }
                    }
                    if (empty($crewItems)) {
                        continue;
                    }
                    $wtRow = ($rIdx > 0) ? $rows[$rIdx - 1] : null;
                    foreach ($crewItems as $ci) {
                        $isRight = ($ci['x'] >= $splitX);
                        $anchors = $isRight ? $rightAnchors : $leftAnchors;
                        $minX = $isRight ? $splitX : 0.0;
                        $maxX = $isRight ? INF : $splitX;
                        $crew = $ci['text'];
                        if (!isset($matrix[$crew])) {
                            $matrix[$crew] = [];
                        }
                        $wtItems = [];
                        if ($wtRow) {
                            foreach ($wtRow['items'] as $wit) {
                                if ($wit['x'] >= $minX && $wit['x'] < $maxX) {
                                    $wtItems[] = $wit;
                                }
                            }
                        }
                        $idxItems = [];
                        foreach ($r['items'] as $iit) {
                            if ($iit['x'] >= $minX && $iit['x'] < $maxX && $iit !== $ci) {
                                $idxItems[] = $iit;
                            }
                        }

                        foreach ($anchors as $a) {
                            $wIt = null;
                            foreach ($wtItems as $wit) {
                                if (abs($wit['x'] - $a['x']) <= 22.0 && preg_match('/^\d{5,6}$/', str_replace(' ', '', $wit['text']))) {
                                    $wIt = $wit;
                                    break;
                                }
                            }
                            $dIt = null;
                            foreach ($idxItems as $iit) {
                                if (abs($iit['x'] - $a['x']) <= 22.0 && parsePdfNumericToken($iit['text']) !== null) {
                                    $dIt = $iit;
                                    break;
                                }
                            }
                            if ($wIt !== null) {
                                $matrix[$crew][$a['code']] = [
                                    'dow' => (int)str_replace(' ', '', $wIt['text']),
                                    'doi' => $dIt !== null ? parsePdfNumericToken($dIt['text']) : null
                                ];
                            }
                        }
                    }
                }
            } else {
                $pantryCodes = ['A', 'B', 'E'];
                $quadNames = ['bag_inc_fak_inc', 'bag_inc_fak_exc', 'bag_exc_fak_inc', 'bag_exc_fak_exc'];
                $subMatrices = [
                    'bag_inc_fak_inc' => [],
                    'bag_inc_fak_exc' => [],
                    'bag_exc_fak_inc' => [],
                    'bag_exc_fak_exc' => []
                ];
                $quadAnchors = [];
                for ($q = 0; $q < 4; $q++) {
                    $quadAnchors[] = [
                        'name' => $quadNames[$q],
                        'anchors' => array_slice($pantryAnchors, $q * 3, 3)
                    ];
                }

                $rowCnt = count($rows);
                for ($rIdx = 0; $rIdx < $rowCnt; $rIdx++) {
                    $r = $rows[$rIdx];
                    if ($r['y'] >= $headerRow['y'] - 2) {
                        continue;
                    }
                    $crewItem = null;
                    foreach ($r['items'] as $it) {
                        if (preg_match('/^\d+\/\d+$/', $it['text'])) {
                            $crewItem = $it;
                            break;
                        }
                    }
                    if (!$crewItem) {
                        continue;
                    }
                    $crew = $crewItem['text'];
                    $wtRow = ($rIdx > 0) ? $rows[$rIdx - 1] : null;
                    $wtItems = $wtRow ? $wtRow['items'] : [];

                    foreach ($quadAnchors as $qa) {
                        $subMatrices[$qa['name']][$crew] = [];
                        foreach ($qa['anchors'] as $a) {
                            $wIt = null;
                            foreach ($wtItems as $wit) {
                                if (abs($wit['x'] - $a['x']) <= 18.0 && preg_match('/^\d{5,6}$/', str_replace(' ', '', $wit['text']))) {
                                    $wIt = $wit;
                                    break;
                                }
                            }
                            $dIt = null;
                            foreach ($r['items'] as $iit) {
                                if (abs($iit['x'] - $a['x']) <= 18.0 && !preg_match('/^\d+\/\d+$/', $iit['text']) && parsePdfNumericToken($iit['text']) !== null) {
                                    $dIt = $iit;
                                    break;
                                }
                            }
                            if ($wIt !== null) {
                                $subMatrices[$qa['name']][$crew][$a['code']] = [
                                    'dow' => (int)str_replace(' ', '', $wIt['text']),
                                    'doi' => $dIt !== null ? parsePdfNumericToken($dIt['text']) : null
                                ];
                            }
                        }
                    }
                }
                $matrix = $subMatrices['bag_inc_fak_inc'];
            }
        }
    }

    $result = [
        'file' => $fname,
        'operator' => $operator,
        'tail' => $tail,
        'model' => $model,
        'revision' => $revision,
        'date' => $dateVal,
        'basic_weight' => $basicWeight,
        'basic_index' => $basicIndex,
        'max_weights' => $mw,
        'fly_kit_mode' => $flyKitMode,
        'crew_count' => count($matrix),
        'pantry_codes' => $pantryCodes,
        'matrix' => $matrix
    ];
    if ($subMatrices !== null) {
        $result['sub_matrices'] = $subMatrices;
        $result['has_crew_bag_modes'] = true;
        $result['has_fak_modes'] = true;
    } else {
        $result['sub_matrices'] = null;
        $result['has_crew_bag_modes'] = false;
        $result['has_fak_modes'] = false;
    }
    return $result;
}

// ----------------------------------------------------
// ЭНДПОИНТЫ: /admin/fleet_wb/* (Реестр флота W&B и DOW/DOI)
// ----------------------------------------------------
if (strpos($route, '/admin/fleet_wb') === 0) {
    $authUser = getAuthUser();
    $method = $_SERVER['REQUEST_METHOD'];

    $fleetFilePaths = [
        __DIR__ . '/../../data/fleet_wb.json',
        dirname(__DIR__) . '/data/fleet_wb.json',
        __DIR__ . '/../data/fleet_wb.json',
        __DIR__ . '/fleet_wb.json',
        dirname(__DIR__, 2) . '/loadsheet/fleet_wb.json',
        dirname(__DIR__, 2) . '/loadsheet_test/fleet_wb.json',
        dirname(__DIR__, 2) . '/aerobag-test/fleet_wb.json',
        dirname(__DIR__, 2) . '/aerobag/fleet_wb.json'
    ];
    $activeFleetFile = null;
    foreach ($fleetFilePaths as $fp) {
        if (file_exists($fp)) {
            $activeFleetFile = $fp;
            break;
        }
    }

    $normalizeFleetModelName = function ($val) {
        $s = trim((string)$val);
        if ($s !== '' && preg_match('/[\r\n]/', $s)) {
            $parts = preg_split('/[\r\n]+/', $s);
            return trim((string)($parts[0] ?? $s));
        }
        return $s;
    };

    if ($route === '/admin/fleet_wb' && $method === 'GET') {
        if ($activeFleetFile) {
            $content = file_get_contents($activeFleetFile);
            $fleet = json_decode($content, true);
            if (is_array($fleet)) {
                $dirty = false;
                foreach ($fleet as $k => &$item) {
                    if (is_array($item) && !empty($item['model']) && preg_match('/[\r\n]/', (string)$item['model'])) {
                        $cleanModel = $normalizeFleetModelName($item['model']);
                        if ($cleanModel !== $item['model']) {
                            $item['model'] = $cleanModel;
                            $dirty = true;
                        }
                    }
                }
                unset($item);
                if ($dirty) {
                    $encoded = json_encode($fleet, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE);
                    @file_put_contents($activeFleetFile, $encoded, LOCK_EX);
                    foreach ($fleetFilePaths as $otherFp) {
                        if ($otherFp !== $activeFleetFile && file_exists(dirname($otherFp))) {
                            @file_put_contents($otherFp, $encoded, LOCK_EX);
                        }
                    }
                }
            }
            echo json_encode(['success' => true, 'fleet' => $fleet]);
            exit;
        }
        echo json_encode(['success' => false, 'fleet' => []]);
        exit;
    }

    if ($route === '/admin/fleet_wb/update' && $method === 'POST') {
        if ($authUser['role'] !== 'admin') {
            http_response_code(403);
            echo json_encode(['detail' => 'Редактирование параметров флота W&B разрешено только Администратору']);
            exit;
        }
        $input = getJsonInput();
        $targetKey = $input['key'] ?? '';
        $aircraftData = $input['aircraft'] ?? null;

        if (!$targetKey || !$aircraftData) {
            http_response_code(400);
            echo json_encode(['detail' => 'Не указан ключ ВС или данные ВС']);
            exit;
        }

        if (!empty($aircraftData['model'])) {
            $aircraftData['model'] = $normalizeFleetModelName($aircraftData['model']);
        }

        // Защита от перезаписи реестра пустой матрицей DOW/DOI
        $stats = countFleetMatrixCells($aircraftData);
        if ($stats['crews'] < 1 || $stats['cells'] < 1) {
            http_response_code(400);
            echo json_encode(['detail' => 'Сохранение заблокировано: матрица DOW/DOI пуста. Существующие данные борта не изменены.']);
            exit;
        }

        if ($activeFleetFile) {
            $content = file_get_contents($activeFleetFile);
            $fleet = json_decode($content, true);
            if (!is_array($fleet)) {
                $fleet = [];
            }

            // Автоматический бэкап текущего fleet_wb.json перед изменением (храним до 20 копий)
            $backupDir = dirname($activeFleetFile) . '/backups';
            if (!is_dir($backupDir)) {
                @mkdir($backupDir, 0755, true);
            }
            if (is_dir($backupDir) && $content) {
                $backupPath = $backupDir . '/fleet_wb_' . date('Ymd_His') . '.json';
                @file_put_contents($backupPath, $content, LOCK_EX);
                $existingBackups = glob($backupDir . '/fleet_wb_*.json');
                if (is_array($existingBackups) && count($existingBackups) > 20) {
                    sort($existingBackups);
                    foreach (array_slice($existingBackups, 0, count($existingBackups) - 20) as $oldBackup) {
                        @unlink($oldBackup);
                    }
                }
            }

            // Сохранение предельных весов из старой записи, если в новой они пустые
            if (isset($fleet[$targetKey]['max_weights']) && is_array($fleet[$targetKey]['max_weights'])) {
                if (!isset($aircraftData['max_weights']) || !is_array($aircraftData['max_weights'])) {
                    $aircraftData['max_weights'] = $fleet[$targetKey]['max_weights'];
                } else {
                    foreach (['mtow', 'mlaw', 'mzfw'] as $wKey) {
                        if (empty($aircraftData['max_weights'][$wKey]) && !empty($fleet[$targetKey]['max_weights'][$wKey])) {
                            $aircraftData['max_weights'][$wKey] = $fleet[$targetKey]['max_weights'][$wKey];
                        }
                    }
                }
            }

            $fleet[$targetKey] = $aircraftData;
            $encoded = json_encode($fleet, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE);
            file_put_contents($activeFleetFile, $encoded, LOCK_EX);
            
            // Также синхронизируем с остальными найденными путями fleet_wb.json
            foreach ($fleetFilePaths as $otherFp) {
                if ($otherFp !== $activeFleetFile && file_exists(dirname($otherFp))) {
                    @file_put_contents($otherFp, $encoded, LOCK_EX);
                }
            }

            logSystemEvent('INFO', 'system', "Администратор '{$authUser['username']}' обновил веса/параметры ВС $targetKey в реестре W&B", null, $authUser['id'], $authUser['username'], getClientIp());
            echo json_encode(['success' => true, 'message' => "Данные ВС $targetKey успешно сохранены в реестре W&B"]);
            exit;
        }
        http_response_code(500);
        echo json_encode(['detail' => 'Файл базы данных флота fleet_wb.json не найден']);
        exit;
    }

    if (($route === '/admin/fleet_wb/upload' || $route === '/admin/fleet_wb_upload') && $method === 'POST') {
        if ($authUser['role'] !== 'admin' && $authUser['role'] !== 'moderator') {
            http_response_code(403);
            echo json_encode(['detail' => 'Загрузка центровочных графиков WBR разрешена только Администратору или Модератору']);
            exit;
        }

        if (empty($_FILES['file']) || empty($_FILES['file']['tmp_name'])) {
            http_response_code(400);
            echo json_encode(['detail' => 'Файл центровочного графика WBR не передан']);
            exit;
        }

        $uploadedFile = $_FILES['file'];
        $origName = $uploadedFile['name'] ?? 'wbr.pdf';
        if (!preg_match('/\.pdf$/i', $origName)) {
            http_response_code(400);
            echo json_encode(['detail' => 'Поддерживаются только PDF-файлы центровочных графиков WBR']);
            exit;
        }

        $pdfBinary = @file_get_contents($uploadedFile['tmp_name']);
        if (!$pdfBinary) {
            http_response_code(400);
            echo json_encode(['detail' => 'Не удалось прочитать загруженный файл PDF']);
            exit;
        }

        $parsed = parseWbrPdfBinary($pdfBinary, $origName);
        if (!$parsed || empty($parsed['tail']) || $parsed['tail'] === 'UNKNOWN') {
            http_response_code(422);
            echo json_encode(['detail' => 'Не удалось распознать бортовой номер или структуру PDF-графика WBR']);
            exit;
        }

        $stats = countFleetMatrixCells($parsed);
        if ($stats['crews'] < 1 || $stats['cells'] < 1) {
            http_response_code(422);
            echo json_encode(['detail' => 'Не удалось извлечь таблицу DOW/DOI из PDF-файла (распознано 0 строк экипажей). Существующие данные борта не изменены.']);
            exit;
        }

        $key = "{$parsed['tail']}_{$parsed['operator']}";
        if (!empty($parsed['fly_kit_mode']) && in_array($parsed['fly_kit_mode'], ['FAK_2AKE', 'NO_FAK'])) {
            $key = "{$key}_{$parsed['fly_kit_mode']}";
        }
        $parsed['suggested_key'] = $key;

        // Если в активном fleet_wb.json уже есть этот борт, сохраняем его структурные пределы весов, если в новом не заданы
        if ($activeFleetFile && file_exists($activeFleetFile)) {
            $existingFleet = @json_decode(file_get_contents($activeFleetFile), true);
            if (is_array($existingFleet) && isset($existingFleet[$key])) {
                if (isset($existingFleet[$key]['max_weights'])) {
                    foreach (['mtow', 'mlaw', 'mzfw'] as $wKey) {
                        if (empty($parsed['max_weights'][$wKey]) && !empty($existingFleet[$key]['max_weights'][$wKey])) {
                            $parsed['max_weights'][$wKey] = $existingFleet[$key]['max_weights'][$wKey];
                        }
                    }
                }
                if (!empty($existingFleet[$key]['sub_matrices']) && empty($parsed['sub_matrices'])) {
                    $parsed['sub_matrices'] = $existingFleet[$key]['sub_matrices'];
                    $parsed['has_crew_bag_modes'] = true;
                    $parsed['has_fak_modes'] = true;
                }
            }
        }

        logSystemEvent('INFO', 'system', "Распознан центровочный график WBR для RA-{$parsed['tail']} ({$parsed['operator']}, {$parsed['revision']}) из файла $origName", null, $authUser['id'], $authUser['username'], getClientIp());

        echo json_encode([
            'success' => true,
            'key' => $key,
            'parsed' => $parsed
        ]);
        exit;
    }
}

// ----------------------------------------------------
// ЭНДПОИНТЫ: /admin/archives/* (Посменные архивы и снимки)
// ----------------------------------------------------
if (strpos($route, '/admin/archives') === 0) {
    $authUser = getAuthUser();
    if ($authUser['role'] !== 'admin' && $authUser['role'] !== 'moderator') {
        http_response_code(403);
        echo json_encode(['detail' => 'Доступ разрешен только Администратору или Модератору']);
        exit;
    }

    $method = $_SERVER['REQUEST_METHOD'];

    // Настройки срока хранения архивов смен
    if ($route === '/admin/archives/settings') {
        if ($method === 'GET') {
            echo json_encode(['retention_days' => getArchiveRetentionDays()]);
            exit;
        }
        if ($method === 'POST') {
            if ($authUser['role'] !== 'admin') {
                http_response_code(403);
                echo json_encode(['detail' => 'Изменение срока хранения архивов разрешено только Администратору']);
                exit;
            }
            $input = getJsonInput();
            $rawDays = isset($input['retention_days']) ? (int)$input['retention_days'] : 0;
            $days = $rawDays <= 0 ? 0 : min(3650, $rawDays);
            setSystemSetting('archive_retention_days', (string)$days);
            $cleanup = ['deleted_archives' => 0, 'deleted_audit_logs' => 0];
            if ($days > 0) {
                $cleanup = cleanupOldArchives($days);
            }
            $label = $days === 0 ? 'бессрочно' : "$days дн.";
            logSystemEvent(
                'INFO',
                'shift',
                "Администратор '{$authUser['username']}' установил срок хранения архивов: $label (удалено снимков: {$cleanup['deleted_archives']}, правок: {$cleanup['deleted_audit_logs']})",
                null,
                $authUser['id'],
                $authUser['username'],
                getClientIp()
            );
            echo json_encode([
                'success' => true,
                'retention_days' => $days,
                'deleted_archives' => $cleanup['deleted_archives'],
                'deleted_audit_logs' => $cleanup['deleted_audit_logs'],
                'message' => $days === 0
                    ? 'Срок хранения архивов установлен: бессрочно'
                    : "Срок хранения архивов: $days дн. Удалено старых снимков: {$cleanup['deleted_archives']}, правок: {$cleanup['deleted_audit_logs']}"
            ]);
            exit;
        }
    }

    // Ручная очистка устаревших архивов
    if ($route === '/admin/archives/cleanup' && $method === 'POST') {
        if ($authUser['role'] !== 'admin') {
            http_response_code(403);
            echo json_encode(['detail' => 'Очистка архивов разрешена только Администратору']);
            exit;
        }
        $input = getJsonInput();
        $days = isset($input['days']) ? (int)$input['days'] : getArchiveRetentionDays();
        if ($days <= 0) {
            echo json_encode([
                'success' => true,
                'deleted_archives' => 0,
                'deleted_audit_logs' => 0,
                'message' => 'Включено бессрочное хранение — очистка не требуется'
            ]);
            exit;
        }
        $cleanup = cleanupOldArchives($days);
        logSystemEvent(
            'INFO',
            'shift',
            "Администратор '{$authUser['username']}' очистил архивы старше $days дн. (удалено снимков: {$cleanup['deleted_archives']}, правок: {$cleanup['deleted_audit_logs']})",
            null,
            $authUser['id'],
            $authUser['username'],
            getClientIp()
        );
        echo json_encode([
            'success' => true,
            'deleted_archives' => $cleanup['deleted_archives'],
            'deleted_audit_logs' => $cleanup['deleted_audit_logs'],
            'message' => "Удалено снимков старше $days дн.: {$cleanup['deleted_archives']}, правок: {$cleanup['deleted_audit_logs']}"
        ]);
        exit;
    }

    // Ручное создание снимка
    if ($route === '/admin/archives/create' && $method === 'POST') {
        $input = getJsonInput();
        $shiftId = isset($input['shift_id']) ? (int)$input['shift_id'] : null;
        $dateInterval = trim($input['date_interval'] ?? date('d.m.Y'));
        $dispatcher = trim($input['dispatcher_name'] ?? $authUser['full_name'] ?? $authUser['username']);
        $reason = trim($input['reason'] ?? 'manual');
        $flights = $input['flights'] ?? [];
        $meta = $input['shift_metadata'] ?? null;

        $newId = createShiftSnapshot($shiftId, $dateInterval, $dispatcher, $reason, $flights, $meta);
        echo json_encode(['success' => true, 'archive_id' => $newId, 'message' => 'Снимок смены успешно создан и сохранен в архив']);
        exit;
    }

    $targetArchiveId = null;
    if (preg_match('#/admin/archives/(\d+)#', $route, $matches)) {
        $targetArchiveId = (int)$matches[1];
    } elseif (isset($_GET['id'])) {
        $targetArchiveId = (int)$_GET['id'];
    }

    // Детальный просмотр архива
    if ($targetArchiveId && $method === 'GET') {
        $archive = getShiftArchiveById($targetArchiveId);
        if (!$archive) {
            http_response_code(404);
            echo json_encode(['detail' => 'Архивный снимок смены не найден']);
            exit;
        }
        echo json_encode(['archive' => $archive]);
        exit;
    }

    // Удаление снимка (только Администратор)
    if ($targetArchiveId && $method === 'DELETE') {
        if ($authUser['role'] !== 'admin') {
            http_response_code(403);
            echo json_encode(['detail' => 'Удаление архивных снимков разрешено только Администратору']);
            exit;
        }
        deleteShiftArchive($targetArchiveId);
        logSystemEvent('WARN', 'shift', "Администратор '{$authUser['username']}' удалил архивный снимок #$targetArchiveId", null, $authUser['id'], $authUser['username'], getClientIp());
        echo json_encode(['success' => true, 'message' => "Архивный снимок #$targetArchiveId удален"]);
        exit;
    }

    // Список снимков
    if ($method === 'GET') {
        $limit = max(1, min(200, (int)($_GET['limit'] ?? 50)));
        $offset = max(0, (int)($_GET['offset'] ?? 0));
        $search = $_GET['search'] ?? null;
        $dateFrom = $_GET['date_from'] ?? null;
        $dateTo = $_GET['date_to'] ?? null;
        $res = getShiftArchives($limit, $offset, $search, $dateFrom, $dateTo);
        $res['retention_days'] = getArchiveRetentionDays();
        echo json_encode($res);
        exit;
    }
}


// ----------------------------------------------------
// ЭНДПОИНТ: /airports (Управление фильтром аэропортов вылета)
// ----------------------------------------------------
if ($route === '/airports') {
    $db = getDb();
    initAirportsTable($db);
    $method = $_SERVER['REQUEST_METHOD'];

    if ($method === 'GET') {
        $stmt = $db->query("SELECT code, city_name, is_enabled, is_custom, sort_order FROM plan_departure_airports ORDER BY sort_order ASC, code ASC");
        $rows = $stmt->fetchAll();
        $res = [];
        foreach ($rows as $r) {
            $res[] = [
                'code' => $r['code'],
                'city_name' => $r['city_name'],
                'is_enabled' => (bool)$r['is_enabled'],
                'is_custom' => (bool)$r['is_custom'],
                'sort_order' => (int)($r['sort_order'] ?? 0)
            ];
        }
        echo json_encode(['success' => true, 'airports' => $res]);
        exit;
    }

    if ($method === 'POST') {
        $input = getJsonInput();
        $airports = $input['airports'] ?? [];
        if (!empty($airports) && is_array($airports)) {
            $stmt = $db->prepare("INSERT INTO plan_departure_airports (code, city_name, is_enabled, is_custom, sort_order)
                VALUES (?, ?, ?, ?, ?)
                ON DUPLICATE KEY UPDATE city_name = VALUES(city_name), is_enabled = VALUES(is_enabled), is_custom = VALUES(is_custom), sort_order = VALUES(sort_order)");
            foreach ($airports as $idx => $item) {
                $code = strtoupper(trim($item['code'] ?? ''));
                $city = trim($item['city_name'] ?? '');
                $isEnabled = !empty($item['is_enabled']) ? 1 : 0;
                $isCustom = !empty($item['is_custom']) ? 1 : 0;
                $order = isset($item['sort_order']) ? (int)$item['sort_order'] : $idx;
                if ($code && $city) {
                    $stmt->execute([$code, $city, $isEnabled, $isCustom, $order]);
                }
            }
        }
        echo json_encode(['success' => true, 'message' => 'Список аэропортов успешно сохранен']);
        exit;
    }
}

if ($route === '/airports/save') {
    getAuthUser();
    $db = getDb();
    initAirportsTable($db);
    $input = getJsonInput();
    $airports = $input['airports'] ?? [];
    if (!empty($airports) && is_array($airports)) {
        $stmt = $db->prepare("INSERT INTO plan_departure_airports (code, city_name, is_enabled, is_custom, sort_order)
            VALUES (?, ?, ?, ?, ?)
            ON DUPLICATE KEY UPDATE city_name = VALUES(city_name), is_enabled = VALUES(is_enabled), is_custom = VALUES(is_custom), sort_order = VALUES(sort_order)");
        foreach ($airports as $idx => $item) {
            $code = strtoupper(trim($item['code'] ?? ''));
            $city = trim($item['city_name'] ?? '');
            $isEnabled = !empty($item['is_enabled']) ? 1 : 0;
            $isCustom = !empty($item['is_custom']) ? 1 : 0;
            $order = isset($item['sort_order']) ? (int)$item['sort_order'] : $idx;
            if ($code && $city) {
                $stmt->execute([$code, $city, $isEnabled, $isCustom, $order]);
            }
        }
    }
    echo json_encode(['success' => true, 'message' => 'Список аэропортов успешно сохранен']);
    exit;
}

if ($route === '/airports/delete') {
    getAuthUser();
    $db = getDb();
    initAirportsTable($db);
    $input = getJsonInput();
    $code = strtoupper(trim($input['code'] ?? ''));
    if ($code) {
        $del = $db->prepare("DELETE FROM plan_departure_airports WHERE code = ? AND is_custom = 1");
        $del->execute([$code]);
    }
    echo json_encode(['success' => true, 'message' => "Аэропорт $code удален"]);
    exit;
}

// Если маршрут не найден
http_response_code(404);
echo json_encode(['detail' => "Маршрут API не найден: $route"]);
