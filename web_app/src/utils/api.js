/**
 * Универсальный API-клиент для AeroPlan W&B.
 * Автоматически поддерживает работу как локально, так и на хостинге https://boostandgo.ru/plan/
 */

// Базовый путь для API: локально '/api', на хостинге под подпутем window.location.pathname
function getApiBaseUrl() {
  if (typeof window !== 'undefined') {
    // В локальном режиме разработки всегда используем /api
    if (window.location.port === '5173' || window.location.hostname === '127.0.0.1' || window.location.hostname === 'localhost') {
      return '/api';
    }
    const path = window.location.pathname;
    if (path.includes('/plan_2')) {
      return '/plan_2/api';
    }
    if (path.includes('/plan_test')) {
      return '/plan_test/api';
    }
    if (path.includes('/plan')) {
      return '/plan/api';
    }
  }
  return '/api';
}

export const API_BASE = getApiBaseUrl();

function getAuthHeader() {
  const token = localStorage.getItem('aeroplan_token');
  return token ? { 'Authorization': `Bearer ${token}` } : {};
}

async function request(endpoint, options = {}) {
  // Защита от кэширования GET-запросов мобильными браузерами (Safari/Chrome на смартфонах)
  const isGet = !options.method || options.method.toUpperCase() === 'GET';
  const separator = endpoint.includes('?') ? '&' : '?';
  const finalEndpoint = isGet ? `${endpoint}${separator}_t=${Date.now()}` : endpoint;
  const url = `${API_BASE}${finalEndpoint}`;

  const headers = {
    'Content-Type': 'application/json',
    'Cache-Control': 'no-cache, no-store, must-revalidate',
    'Pragma': 'no-cache',
    'Expires': '0',
    ...getAuthHeader(),
    ...(options.headers || {})
  };

  if (options.body instanceof FormData) {
    delete headers['Content-Type'];
  }

  const timeoutMs = options.timeoutMs || (endpoint.includes('/fetch_schedule') ? 75000 : 30000);
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timeoutId = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;

  let response;
  try {
    response = await fetch(url, {
      cache: 'no-store',
      ...options,
      headers,
      signal: options.signal || (controller ? controller.signal : undefined)
    });
  } catch (err) {
    if (err && err.name === 'AbortError') {
      throw new Error('Превышено время ожидания ответа от сервера (таймаут)');
    }
    throw err;
  } finally {
    if (timeoutId) clearTimeout(timeoutId);
  }


  if (response.status === 401 && !endpoint.includes('/auth/login')) {
    // Токен истек или недействителен (для защищенных эндпоинтов)
    localStorage.removeItem('aeroplan_token');
    localStorage.removeItem('aeroplan_user');
    window.dispatchEvent(new CustomEvent('aeroplan_auth_expired'));
    throw new Error('Сессия завершена. Пожалуйста, выполните вход.');
  }

  if (!response.ok) {
    let errorDetail = `Ошибка сервера (HTTP ${response.status})`;
    try {
      const errJson = await response.json();
      errorDetail = errJson.detail || errJson.message || errorDetail;
    } catch {
      errorDetail = `Ошибка сервера (HTTP ${response.status})`;
    }
    throw new Error(errorDetail);
  }

  return response.json();
}

// --- АВТОРИЗАЦИЯ ---

export async function authLogin(username, password) {
  const data = await request('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ username, password })
  });
  if (data.token) {
    localStorage.setItem('aeroplan_token', data.token);
    localStorage.setItem('aeroplan_user', JSON.stringify(data.user));
  }
  return data;
}

export async function authGetMe() {
  return request('/auth/me');
}

export async function getActiveUsers() {
  return request('/users/active');
}

export async function authChangePassword(oldPassword, newPassword) {
  return request('/auth/change_password', {
    method: 'POST',
    body: JSON.stringify({ old_password: oldPassword, new_password: newPassword })
  });
}

export function authLogout() {
  localStorage.removeItem('aeroplan_token');
  localStorage.removeItem('aeroplan_user');
}

export function isJwtTokenValid(token) {
  if (!token || typeof token !== 'string') return false;
  const parts = token.split('.');
  if (parts.length !== 3) return false;
  try {
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
    const payload = JSON.parse(atob(padded));
    if (!payload || typeof payload.exp !== 'number') return false;
    return payload.exp * 1000 > Date.now();
  } catch {
    return false;
  }
}

export function getStoredUser() {
  try {
    const token = localStorage.getItem('aeroplan_token');
    const raw = localStorage.getItem('aeroplan_user');
    if (!token || !raw || !isJwtTokenValid(token)) {
      localStorage.removeItem('aeroplan_token');
      localStorage.removeItem('aeroplan_user');
      return null;
    }
    return JSON.parse(raw);
  } catch {
    localStorage.removeItem('aeroplan_token');
    localStorage.removeItem('aeroplan_user');
    return null;
  }
}

// --- АДМИНИСТРИРОВАНИЕ УЧЕТНЫХ ЗАПИСЕЙ ---

export async function adminListUsers() {
  return request('/admin/users');
}

export async function adminCreateUser(userData) {
  return request('/admin/users', {
    method: 'POST',
    body: JSON.stringify(userData)
  });
}

export async function adminUpdateUser(userId, userData) {
  return request(`/admin/users/${userId}`, {
    method: 'PUT',
    body: JSON.stringify(userData)
  });
}

export async function adminDeleteUser(userId) {
  return request(`/admin/users/${userId}`, {
    method: 'DELETE'
  });
}

// --- СИНХРОНИЗАЦИЯ СМЕНЫ И РЕЙСОВ ---

export async function fetchShiftVersion() {
  return request('/shift/version');
}

export async function fetchCurrentShift() {
  return request('/shift/current');
}

export async function saveShift(shiftInfo, flights) {
  return request('/shift/save', {
    method: 'POST',
    body: JSON.stringify({ shiftInfo, flights })
  });
}

export async function smartMergeSchedules(currentFlights, incomingFlights) {
  return request('/shift/smart_merge', {
    method: 'POST',
    body: JSON.stringify({
      current_flights: currentFlights,
      incoming_flights: incomingFlights
    })
  });
}

export async function handoverShift(handoverData) {
  return request('/shift/handover', {
    method: 'POST',
    body: JSON.stringify(handoverData)
  });
}

export async function fetchHandoverHistory() {
  return request('/shift/handovers');
}

// --- ПАРСЕР AVIABIT ---

export async function fetchAviaBitSchedule(params) {
  return request('/fetch_schedule', {
    method: 'POST',
    body: JSON.stringify(params)
  });
}

// --- УПРАВЛЕНИЕ АЭРОПОРТАМИ ВЫЛЕТА (ФИЛЬТР) ---

export async function fetchDepartureAirports() {
  return request('/airports');
}

export async function saveDepartureAirports(airportsList) {
  return request('/airports/save', {
    method: 'POST',
    body: JSON.stringify({ airports: airportsList })
  });
}

export async function deleteDepartureAirport(code) {
  return request('/airports/delete', {
    method: 'POST',
    body: JSON.stringify({ code })
  });
}

// --- АДМИНИСТРИРОВАНИЕ ЖУРНАЛА СИСТЕМНЫХ ЛОГОВ И ОШИБОК ---

export async function adminGetLogs(params = {}) {
  const query = new URLSearchParams();
  if (params.level) query.append('level', params.level);
  if (params.module) query.append('module', params.module);
  if (params.search) query.append('search', params.search);
  if (params.limit) query.append('limit', params.limit);
  if (params.offset) query.append('offset', params.offset);
  const qStr = query.toString();
  return request(`/admin/logs${qStr ? `?${qStr}` : ''}`);
}

export async function adminGetLogSettings() {
  return request('/admin/logs/settings');
}

export async function adminUpdateLogSettings(retentionDays) {
  return request('/admin/logs/settings', {
    method: 'POST',
    body: JSON.stringify({ retention_days: retentionDays })
  });
}

export async function adminClearLogs(options = {}) {
  return request('/admin/logs/clear', {
    method: 'POST',
    body: JSON.stringify({
      clear_all: Boolean(options.clearAll),
      days: options.days
    })
  });
}

export async function sendClientErrorLog(errorData) {
  try {
    return await request('/logs/client_error', {
      method: 'POST',
      body: JSON.stringify(errorData)
    });
  } catch (e) {
    // Игнорируем сбои отправки отчета об ошибке
    return null;
  }
}

// Защита от спама повторными ошибками на клиенте
const reportedErrorSet = new Set();

export function initGlobalErrorLogging() {
  if (typeof window === 'undefined') return;

  window.onerror = (message, source, lineno, colno, error) => {
    const key = `${message}:${source}:${lineno}`;
    if (reportedErrorSet.has(key)) return;
    reportedErrorSet.add(key);
    setTimeout(() => reportedErrorSet.delete(key), 30000);

    sendClientErrorLog({
      message: String(message),
      source: String(source || ''),
      lineno: lineno || null,
      colno: colno || null,
      stack: error && error.stack ? String(error.stack) : '',
      url: window.location.href
    });
  };

  window.onunhandledrejection = (event) => {
    const reason = event.reason || 'Unhandled Promise Rejection';
    const message = reason.message || String(reason);
    const key = `rejection:${message}`;
    if (reportedErrorSet.has(key)) return;
    reportedErrorSet.add(key);
    setTimeout(() => reportedErrorSet.delete(key), 30000);

    sendClientErrorLog({
      message: `Unhandled Rejection: ${message}`,
      stack: reason.stack ? String(reason.stack) : '',
      url: window.location.href
    });
  };
}

// --- ИНТЕГРАЦИЯ С TELEGRAM-БОТОМ (АДМИНИСТРАТОР) ---

export async function adminGetTelegramSettings() {
  return request('/admin/telegram/settings');
}

export async function adminUpdateTelegramSettings(settings) {
  return request('/admin/telegram/settings', {
    method: 'POST',
    body: JSON.stringify(settings)
  });
}

export async function adminTestTelegram(testData = {}) {
  return request('/admin/telegram/test', {
    method: 'POST',
    body: JSON.stringify(testData)
  });
}

// --- ПОСМЕННЫЕ АРХИВЫ И СНИМКИ (АДМИНИСТРАТОР) ---

export async function adminGetArchives(params = {}) {
  const query = new URLSearchParams();
  if (params.limit !== undefined && params.limit !== null) query.append('limit', params.limit);
  if (params.offset !== undefined && params.offset !== null) query.append('offset', params.offset);
  if (params.search) query.append('search', params.search);
  if (params.dateFrom) query.append('date_from', params.dateFrom);
  if (params.dateTo) query.append('date_to', params.dateTo);
  const qStr = query.toString();
  return request(`/admin/archives${qStr ? `?${qStr}` : ''}`);
}

export async function adminGetArchiveSettings() {
  return request('/admin/archives/settings');
}

export async function adminUpdateArchiveSettings(retentionDays) {
  return request('/admin/archives/settings', {
    method: 'POST',
    body: JSON.stringify({ retention_days: retentionDays })
  });
}

export async function adminCleanupArchives(days = null) {
  return request('/admin/archives/cleanup', {
    method: 'POST',
    body: JSON.stringify(days !== null ? { days } : {})
  });
}

export async function adminGetArchiveDetail(archiveId) {
  return request(`/admin/archives/${archiveId}`);
}

export async function adminCreateArchive(archiveData) {
  return request('/admin/archives/create', {
    method: 'POST',
    body: JSON.stringify(archiveData)
  });
}

export async function adminDeleteArchive(archiveId) {
  return request(`/admin/archives/${archiveId}`, {
    method: 'DELETE'
  });
}

// --- ИСТОРИЯ ПРАВОК ПО РЕЙСАМ (FLIGHT AUDIT TRAIL) ---

export async function fetchFlightHistory(params = {}) {
  const query = new URLSearchParams();
  if (params.flightId) query.append('flight_id', params.flightId);
  if (params.flightNumber) query.append('flight_number', params.flightNumber);
  if (params.flightDate) query.append('flight_date', params.flightDate);
  if (params.limit) query.append('limit', params.limit);
  const qStr = query.toString();
  return request(`/flight/history${qStr ? `?${qStr}` : ''}`);
}



// --- УПРАВЛЕНИЕ РЕЕСТРОМ ФЛОТА W&B (DOW / DOI) ---

export async function adminGetFleetWb() {
  return request('/admin/fleet_wb');
}

export async function adminUpdateFleetWb(key, aircraft) {
  return request('/admin/fleet_wb/update', {
    method: 'POST',
    body: JSON.stringify({ key, aircraft })
  });
}

export async function adminUploadFleetWbr(file) {
  const formData = new FormData();
  formData.append('file', file);
  return request('/admin/fleet_wb/upload', {
    method: 'POST',
    body: formData
  });
}

// --- УПРАВЛЕНИЕ УЧЕТНОЙ ЗАПИСЬЮ И ШЛЮЗОМ AVIABIT ---

export async function adminGetAviabitSettings() {
  return request('/admin/aviabit/settings');
}

export async function adminUpdateAviabitSettings(payload) {
  return request('/admin/aviabit/settings', {
    method: 'POST',
    body: JSON.stringify(payload)
  });
}

export async function adminTestAviabit(payload) {
  return request('/admin/aviabit/test', {
    method: 'POST',
    body: JSON.stringify(payload || {})
  });
}

export async function adminTestAviabitRelay(payload) {
  return request('/admin/aviabit/test_relay', {
    method: 'POST',
    body: JSON.stringify(payload || {})
  });
}

export async function adminResetAviabitSession() {
  return request('/admin/aviabit/reset_session', {
    method: 'POST'
  });
}

export async function adminConfirmAviabit2FA(payload) {
  return request('/admin/aviabit/confirm_2fa', {
    method: 'POST',
    body: JSON.stringify(payload || {})
  });
}
// --- Эндпоинты для работы с общей базой рейсов AeroBag ---
export async function fetchAeroBagFlights(params = {}) {
  const query = new URLSearchParams();
  if (params.date) query.set('date', params.date);
  if (params.flight) query.set('flight', params.flight);
  if (params.limit) query.set('limit', String(params.limit));
  const qs = query.toString();
  return request(qs ? ('/aerobag/flights?' + qs) : '/aerobag/flights');
}

export async function saveAeroBagFlights(flights) {
  return request('/aerobag/flights', {
    method: 'POST',
    body: JSON.stringify({ flights })
  });
}

