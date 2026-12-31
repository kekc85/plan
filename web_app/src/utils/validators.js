/**
 * Утилиты валидации и форматирования по маскам для электронного журнала центровки
 */

// Авто-маска и строгая валидация времени (ЧЧ:ММ) от 00:00 до 23:59
export function formatValidTime(raw) {
  if (!raw) return '';
  const digits = raw.replace(/\D/g, '').slice(0, 4);
  if (digits.length === 0) return '';
  
  if (digits.length === 1) {
    const d = parseInt(digits, 10);
    if (d > 2) return `0${d}:`;
    return digits;
  }
  
  let h = parseInt(digits.slice(0, 2), 10);
  if (h > 23) h = 23;
  const hStr = String(h).padStart(2, '0');

  if (digits.length === 2) {
    return raw.endsWith(':') ? `${hStr}:` : hStr;
  }

  if (digits.length === 3) {
    let m1 = parseInt(digits[2], 10);
    if (m1 > 5) m1 = 5;
    return `${hStr}:${m1}`;
  }

  let m = parseInt(digits.slice(2, 4), 10);
  if (m > 59) m = 59;
  const mStr = String(m).padStart(2, '0');

  return `${hStr}:${mStr}`;
}

// Расчет времени выпуска (по умолчанию за 40 минут до времени вылета)
export function calcReleaseTime(flightTime, offsetMinutes = 40) {
  if (!flightTime || !flightTime.includes(':')) return '';
  const parts = flightTime.split(':');
  const h = parseInt(parts[0], 10);
  const m = parseInt(parts[1], 10);
  if (isNaN(h) || isNaN(m)) return '';

  let totalMins = h * 60 + m - offsetMinutes;
  if (totalMins < 0) totalMins += 24 * 60;

  const relH = Math.floor(totalMins / 60) % 24;
  const relM = totalMins % 60;

  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(relH)}:${pad(relM)}`;
}

// Авто-маска для ввода даты рейса (ДД.ММ, например при вводе 2608 -> 26.08)
export function formatValidDayMonth(raw) {
  if (!raw) return '';
  const digits = raw.replace(/\D/g, '').slice(0, 4);
  if (digits.length === 0) return '';
  
  if (digits.length === 1) {
    const d = parseInt(digits, 10);
    if (d > 3) return `0${d}.`;
    return digits;
  }
  
  let day = parseInt(digits.slice(0, 2), 10);
  if (day > 31) day = 31;
  if (day === 0) day = 1;
  const dayStr = String(day).padStart(2, '0');

  if (digits.length === 2) {
    return `${dayStr}.`;
  }

  if (digits.length === 3) {
    let m1 = parseInt(digits[2], 10);
    if (m1 > 1) m1 = 1;
    return `${dayStr}.${m1}`;
  }

  let month = parseInt(digits.slice(2, 4), 10);
  if (month > 12) month = 12;
  if (month === 0) month = 1;
  const monthStr = String(month).padStart(2, '0');

  return `${dayStr}.${monthStr}`;
}

// Маска экипажа (Л/Б/И/П): до 4 сегментов, разделенных слэшем (например 2/4/0/0 или 8/14/1/0)
export function formatValidCrew(raw) {
  if (!raw) return '';
  // Если введены ровно 4 цифры без слэшей (быстрый ввод: 2400 -> 2/4/0/0)
  if (/^\d{4}$/.test(raw.trim())) {
    return raw.trim().split('').join('/');
  }
  // Разрешаем только цифры и слэши
  let cleaned = raw.replace(/[^0-9\/]/g, '');
  // Ограничиваем не более чем 4 сегментами (Л/Б/И/П)
  const parts = cleaned.split('/');
  if (parts.length > 4) {
    cleaned = parts.slice(0, 4).join('/');
  }
  return cleaned.slice(0, 12);
}

// Номер рейса: буквы префикса (N4, EO и т.д.) + до 5 цифр + до 1 буквы в конце
export function formatValidFlight(raw) {
  if (!raw) return '';
  return raw.toUpperCase().replace(/[^A-ZА-Я0-9]/g, '').slice(0, 8);
}

// Номер ВС: строго 5 цифр
export function formatValidAcNum(raw) {
  if (!raw) return '';
  return raw.replace(/\D/g, '').slice(0, 5);
}

// Компановка: цифры и слеш (максимум 7 символов)
export function formatValidAcConfig(raw) {
  if (!raw) return '';
  return raw.replace(/[^0-9\/]/g, '').slice(0, 7);
}

// MTOW / TOW: не более 6 цифр
export function formatValidMtow(raw) {
  if (!raw) return '';
  return raw.replace(/[^0-9.]/g, '').slice(0, 6);
}

// DOW: не более 6 символов (цифры, точка, запятая)
export function formatValidDow(raw) {
  if (!raw) return '';
  return raw.replace(/[^0-9.,]/g, '').slice(0, 6);
}

// DOI: не более 6 символов (цифры, точка, запятая, минус)
export function formatValidDoi(raw) {
  if (!raw) return '';
  return raw.replace(/[^0-9.,\-]/g, '').slice(0, 6);
}

// Топливо (BLOCK, TRIP, TAXI): не более 5 цифр/символов
export function formatValidFuel(raw) {
  if (!raw) return '';
  return raw.replace(/[^0-9.]/g, '').slice(0, 5);
}

// Авто-маска для ввода полной календарной даты (ДД.ММ.ГГГГ) без необходимости вручную ставить точки
export function formatValidFullDate(raw, prev = '') {
  if (!raw) return '';

  // Если пользователь нажал Backspace на точке (например было '06.', стало '06')
  if (prev && prev.endsWith('.') && prev.slice(0, -1) === raw) {
    raw = raw.slice(0, -1);
  }

  // Если введена строка с точками (например вставка 07.09.2026 или 7.9.2026)
  if (raw.includes('.')) {
    const parts = raw.split('.');
    if (parts.length >= 2) {
      let p0 = parts[0].replace(/\D/g, '').slice(0, 2);
      let p1 = parts[1].replace(/\D/g, '').slice(0, 2);
      let p2 = parts[2] !== undefined ? parts[2].replace(/\D/g, '').slice(0, 4) : '';

      if (parts.length === 2 && parts[1] === '' && raw.endsWith('.')) {
        let d = parseInt(p0, 10) || 1;
        if (d > 31) d = 31;
        return `${String(d).padStart(2, '0')}.`;
      }
      if (parts.length === 3 && parts[2] === '' && raw.endsWith('.')) {
        let d = parseInt(p0, 10) || 1;
        if (d > 31) d = 31;
        let m = parseInt(p1, 10) || 1;
        if (m > 12) m = 12;
        return `${String(d).padStart(2, '0')}.${String(m).padStart(2, '0')}.`;
      }
      if (parts.length === 3 && p2.length === 4) {
        let d = parseInt(p0, 10) || 1;
        if (d > 31) d = 31;
        let m = parseInt(p1, 10) || 1;
        if (m > 12) m = 12;
        return `${String(d).padStart(2, '0')}.${String(m).padStart(2, '0')}.${p2}`;
      }
    }
  }

  // Сплошной ввод цифр (пользователь набирает только цифры, точки ставятся автоматически)
  const digits = raw.replace(/\D/g, '').slice(0, 8);
  if (digits.length === 0) return '';

  if (digits.length === 1) {
    const d = parseInt(digits, 10);
    if (d > 3) return `0${d}.`;
    return digits;
  }

  let day = parseInt(digits.slice(0, 2), 10);
  if (day > 31) day = 31;
  const dayStr = String(day).padStart(2, '0');

  if (digits.length === 2) {
    return `${dayStr}.`;
  }

  if (digits.length === 3) {
    let m1 = parseInt(digits[2], 10);
    if (m1 > 1) {
      return `${dayStr}.0${m1}.`;
    }
    return `${dayStr}.${digits[2]}`;
  }

  let month = parseInt(digits.slice(2, 4), 10);
  if (month > 12) month = 12;
  const monthStr = String(month).padStart(2, '0');

  if (digits.length === 4) {
    return `${dayStr}.${monthStr}.`;
  }

  const yearStr = digits.slice(4, 8);
  return `${dayStr}.${monthStr}.${yearStr}`;
}

// Авто-маска даты и автоматический расчет суточного интервала (09:00 - 09:00)
export function formatValidDateInterval(raw) {
  if (!raw) return '';
  const digits = raw.replace(/\D/g, '');
  
  if (digits.length >= 6) {
    let day = parseInt(digits.slice(0, 2), 10) || 1;
    if (day > 31) day = 31;
    if (day < 1) day = 1;

    let month = parseInt(digits.slice(2, 4), 10) || 1;
    if (month > 12) month = 12;
    if (month < 1) month = 1;

    let year = new Date().getFullYear();
    if (digits.length === 6) {
      const y2 = parseInt(digits.slice(4, 6), 10);
      year = 2000 + y2;
    } else if (digits.length >= 8) {
      year = parseInt(digits.slice(4, 8), 10) || new Date().getFullYear();
    }

    const d1 = new Date(year, month - 1, day);
    const d2 = new Date(d1);
    d2.setDate(d2.getDate() + 1);

    const pad = (n) => String(n).padStart(2, '0');
    const s1 = `${pad(d1.getDate())}.${pad(d1.getMonth() + 1)}.${d1.getFullYear()}`;
    const s2 = `${pad(d2.getDate())}.${pad(d2.getMonth() + 1)}.${d2.getFullYear()}`;

    return `${s1} — ${s2}`;
  }

  if (digits.length <= 2) return digits;
  if (digits.length <= 4) return `${digits.slice(0, 2)}.${digits.slice(2)}`;
  return `${digits.slice(0, 2)}.${digits.slice(2, 4)}.${digits.slice(4)}`;
}

// Подбор корректного года для даты формата ДД.ММ с учётом перехода через Новый год (декабрь <-> январь)
export function resolveYearForDayMonth(day, month, refDate = new Date()) {
  const refYear = refDate.getFullYear();
  const refMonth = refDate.getMonth() + 1;
  if (refMonth === 12 && month === 1) return refYear + 1;
  if (refMonth === 1 && month === 12) return refYear - 1;
  return refYear;
}

// Хронологическая сортировка рейсов по числу/дате и времени вылета (с учетом 24-часовой смены и Нового года)
export function sortFlightsChronologically(flights, baseHour = 8) {
  if (!Array.isArray(flights)) return flights;

  let hasDec = false;
  let hasJan = false;
  for (const f of flights) {
    const dStr = f?.flight_date || f?.date || '';
    if (dStr && dStr.includes('.')) {
      const m = parseInt(dStr.split('.')[1], 10);
      if (m === 12) hasDec = true;
      if (m === 1) hasJan = true;
    }
  }
  const crossesNewYear = hasDec && hasJan;

  return [...flights].sort((a, b) => {
    const getScore = (f) => {
      if (!f) return 99999999;
      const timeStr = f.time || '';
      if (!timeStr || !timeStr.includes(':')) return 99999999;

      const parts = timeStr.split(':').map(Number);
      const h = parts[0];
      const m = parts[1];
      if (isNaN(h) || isNaN(m)) return 99999999;

      // Если указано конкретное число/дата (например 31.12 или 01.01)
      let dayOffset = 0;
      const dStr = f.flight_date || f.date || '';
      if (dStr && dStr.includes('.')) {
        const dParts = dStr.split('.').map(Number);
        const day = dParts[0];
        const month = dParts[1];
        if (!isNaN(day) && !isNaN(month)) {
          const effectiveMonth = (crossesNewYear && month === 1) ? 13 : month;
          dayOffset = (effectiveMonth * 32 + day) * 1440;
        }
      } else if (dStr) {
        const dayMatch = dStr.match(/\b(\d{1,2})\b/);
        if (dayMatch) {
          dayOffset = parseInt(dayMatch[1], 10) * 1440;
        }
      } else {
        const adjustedHour = (h < baseHour) ? (h + 24) : h;
        return adjustedHour * 60 + m;
      }

      return dayOffset + (h * 60 + m);
    };
    return getScore(a) - getScore(b);
  });
}

// Вычисление точной даты и времени выпуска ВС с учетом перехода через полночь (в часовом поясе МСК)
export function getFlightReleaseDateTime(flight) {
  if (!flight) return null;
  const relTime = flight.release_time || '';
  const flTime = flight.time || '';
  if (!relTime || !relTime.includes(':')) return null;

  const [rH, rM] = relTime.split(':').map(Number);
  if (isNaN(rH) || isNaN(rM)) return null;

  const now = new Date();
  let mskNow = now;
  try {
    const mskStr = now.toLocaleString("en-US", { timeZone: "Europe/Moscow" });
    mskNow = new Date(mskStr);
  } catch (e) {}

  const currentYear = mskNow.getFullYear();
  let day = mskNow.getDate();
  let month = mskNow.getMonth(); // 0-11

  const dStr = flight.flight_date || flight.date || '';
  if (dStr && dStr.includes('.')) {
    const dParts = dStr.split('.').map(Number);
    if (!isNaN(dParts[0]) && !isNaN(dParts[1])) {
      day = dParts[0];
      month = dParts[1] - 1;
    }
  }

  // Если время вылета указано, и время выпуска больше времени вылета (например вылет 0:10, а выпуск 23:30),
  // значит выпуск происходит накануне вечером (day - 1)!
  const resolvedYear = resolveYearForDayMonth(day, month + 1, mskNow);
  let releaseDate = new Date(resolvedYear, month, day, rH, rM, 0, 0);
  if (flTime && flTime.includes(':')) {
    const [fH] = flTime.split(':').map(Number);
    if (!isNaN(fH) && fH < rH) {
      releaseDate.setDate(releaseDate.getDate() - 1);
    }
  }

  return releaseDate;
}

// Определение, наступило ли активное окно всплывающего оповещения о выпуске (от 0 до +40 минут от времени выпуска)
export function isFlightInAlertWindow(flight) {
  if (!flight) return false;
  if (flight.status === 'released' || flight.status === 'closed' || flight.szv_sent || flight.ldm_sent) {
    return false;
  }
  const relDt = getFlightReleaseDateTime(flight);
  if (!relDt) return false;

  const now = new Date();
  let mskNow = now;
  try {
    const mskStr = now.toLocaleString("en-US", { timeZone: "Europe/Moscow" });
    mskNow = new Date(mskStr);
  } catch (e) {}

  const diffMs = mskNow.getTime() - relDt.getTime();
  const diffMins = diffMs / 60000;

  // Оповещение активно ТОЛЬКО если наступило время выпуска (diffMins >= 0) и прошло не более 40 минут (diffMins <= 40)
  return diffMins >= 0 && diffMins <= 40;
}

// Определение, просрочено ли время выпуска рейса (действие не выполнено)
export function isFlightReleaseOverdue(flight) {
  if (!flight) return false;
  // Если рейс уже выпущен или закрыт или отправлен СЗВ/LDM - не просрочен
  if (flight.status === 'released' || flight.status === 'closed' || flight.szv_sent || flight.ldm_sent) {
    return false;
  }
  const relDt = getFlightReleaseDateTime(flight);
  if (!relDt) return false;

  const now = new Date();
  let mskNow = now;
  try {
    const mskStr = now.toLocaleString("en-US", { timeZone: "Europe/Moscow" });
    mskNow = new Date(mskStr);
  } catch (e) {}

  return mskNow.getTime() >= relDt.getTime();
}

// Проверка, вылетает ли рейс из Оренбурга (REN / UWOO)
export function isRenDeparture(flight) {
  if (!flight) return false;

  // 1. Прямая проверка кода аэропорта вылета (если поле задано отдельно)
  const dep = (flight.dep_airport || flight.origin || flight.dep || '').toUpperCase().trim();
  if (dep === 'REN' || dep === 'UWOO' || dep === 'ОРЕНБУРГ') {
    return true;
  }

  // 2. Проверка первого сегмента маршрута аэропортов (например "REN-SVO", "REN - AER", "UWOO-URSS", "REN/LED")
  // ВНИМАНИЕ: route_city в системе хранит город ПРИЛЁТА, поэтому проверять route_city на Оренбург нельзя!
  const routeAirports = (
    flight.route_airports ||
    (flight.route && flight.route.includes('\n') ? flight.route.split('\n')[1] : flight.route) ||
    ''
  ).toUpperCase().trim();

  if (routeAirports) {
    const parts = routeAirports.split(/[-–—/\\]+/);
    const firstCode = (parts[0] || '').trim();
    if (firstCode === 'REN' || firstCode === 'UWOO' || firstCode === 'ОРЕНБУРГ') {
      return true;
    }
  }

  return false;
}

export const FLEET_TAIL_TO_TYPE = {
  // Airbus A330-200
  '73270': '332',
  // Airbus A330-300
  '73849': '333',
  // Airbus A321
  '73273': '321',
  '73326': '321',
  // Boeing 777-200ER
  '73272': '772',
  '73347': '772',
  // Boeing 737-900ER (73J -> 739)
  '73343': '739',
  '73344': '739',
  // Embraer E190
  '02740': '190',
  '02741': '190',
  '02743': '190',
  // Boeing 737-800 (73H -> 738)
  '73269': '738',
  '73312': '738',
  '73313': '738',
  '73314': '738',
  '73315': '738',
  '73316': '738',
  '73317': '738',
  '73318': '738',
  '73319': '738',
  '73321': '738',
  '73325': '738'
};

export const LAYOUT_TO_TYPE = {
  '365': '332', // A330-200
  '379': '333', // A330-300
  '440': '772', // B777-200
  '220': '321', // A321
  '214': '321', // A321
  '215': '739', // B737-900
  '189': '738', // B737-800
  '110': '190'  // E190
};

/**
 * Нормализация типа ВС:
 * 73H (и русское 73Н) -> 738 (Boeing 737-800)
 * 73J (и русское 73Й) -> 739 (Boeing 737-900)
 * E90 -> 190 (Embraer E190)
 */
export function normalizePlaneType(val) {
  if (!val) return '';
  const t = String(val).trim().toUpperCase();
  if (t === '73H' || t === '73Н') return '738';
  if (t === '73J' || t === '73Й') return '739';
  if (t === 'E90') return '190';
  return t;
}

/**
 * Определение типа ВС по явным данным, бортовому номеру или компоновке
 */
export function detectPlaneType(flight = {}) {
  if (!flight) return '';
  if (flight.ac_type) {
    const norm = normalizePlaneType(flight.ac_type);
    if (norm) return norm;
  }
  const cleanTail = String(flight.ac_num || flight.tail || '')
    .toUpperCase()
    .replace(/RA-?/, '')
    .replace(/\D/g, '')
    .trim();
  if (cleanTail && FLEET_TAIL_TO_TYPE[cleanTail]) {
    return FLEET_TAIL_TO_TYPE[cleanTail];
  }
  const cleanLayout = String(flight.ac_config || flight.layout || '').trim();
  if (cleanLayout && LAYOUT_TO_TYPE[cleanLayout]) {
    return LAYOUT_TO_TYPE[cleanLayout];
  }
  return '';
}

/**
 * Определение режима интегрированного комплекса (контуры plan_2 / plan_test с переходами в AeroBag и Loadsheet).
 * Основной контур (/plan/) работает как автономное приложение AeroPlan.
 */
export function isIntegratedSuiteContour() {
  return (
    typeof window !== 'undefined' &&
    (window.location.pathname.includes('plan_2') ||
     window.location.pathname.includes('plan_test') ||
     String(import.meta.env?.BASE_URL || '').includes('plan_2') ||
     String(import.meta.env?.BASE_URL || '').includes('plan_test'))
  );
}
