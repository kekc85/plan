import React from 'react';
import { Trash2, Check, Bell, History, Luggage, FileText } from 'lucide-react';
import { 
  formatValidTime, 
  calcReleaseTime, 
  formatValidCrew, 
  formatValidFlight, 
  formatValidAcNum, 
  formatValidAcConfig,
  formatValidMtow,
  formatValidDow,
  formatValidDoi,
  formatValidFuel,
  formatValidDayMonth,
  isFlightReleaseOverdue,
  isRenDeparture,
  normalizePlaneType,
  detectPlaneType,
  isIntegratedSuiteContour,
  resolveYearForDayMonth
} from '../utils/validators';
import { getSafeUnreadChanges, TRACKED_AVIABIT_FIELDS, formatFlightChangesTooltip } from '../utils/deltaSync';
import { lookupFleetWb, getAircraftMtow } from '../utils/fleetWbLookup';
import { 
  getDisplayFlightTimes, 
  convertUtcToMsk, 
  shiftTimeByHours,
  shiftDateByDays 
} from '../utils/timeZoneUtils';

// Компактный бейдж для подтверждения изменившегося параметра
function ChangeBadge({ change, onAcknowledge }) {
  if (!change) return null;
  const oldVal = change.old || '—';
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onAcknowledge?.();
      }}
      onPointerDown={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      className="inline-flex items-center justify-center gap-0.5 max-w-full bg-amber-100 hover:bg-amber-200 dark:bg-amber-950/90 dark:hover:bg-amber-900/90 text-amber-950 dark:text-amber-200 border border-amber-400 dark:border-amber-600/70 font-mono text-[8px] font-black px-1 py-0.2 rounded shadow-xs transition-transform active:scale-95 cursor-pointer shrink-0 mt-0.5 overflow-hidden"
      title={`Изменено в AviaBit!\nБыло: ${oldVal} → Стало: ${change.new}\nНажмите, чтобы подтвердить ознакомление`}
    >
      <span className="truncate">{oldVal}</span>
      <Check className="w-2 h-2 stroke-[3] text-amber-700 dark:text-amber-400 shrink-0" />
    </button>
  );
}

function FlightRow({
  flight,
  index,
  onUpdateFlight,
  onDeleteFlight,
  onAcknowledgeField,
  onAcknowledgeFlight,
  onOpenHistory,
  timeMode = 'MSK'
}) {

  const isIntegratedSuite = isIntegratedSuiteContour();

  // Временные поля рейса с учетом активного часового пояса (МСК или UTC)
  const displayTimes = getDisplayFlightTimes(flight, timeMode);

  // Непрочитанные изменения
  const unread = getSafeUnreadChanges(flight);
  const unreadCount = Object.keys(unread).filter(
    k => TRACKED_AVIABIT_FIELDS.includes(k) || k === '_is_new'
  ).length;
  const hasUnreadChanges = unreadCount > 0 || !!flight.is_new_flight;
  const isChanged = (field) => !!unread[field];
  const getChangedStyle = (field) => isChanged(field)
    ? 'ring-2 ring-amber-500 bg-amber-100/90 dark:bg-amber-950/80 text-amber-950 dark:text-amber-100 font-bold'
    : '';



  const handleCellChange = (field, value) => {
    const updates = { [field]: value };
    if (field === 'crew') {
      updates.crew_manual = true;
    }
    if (field === 'dow') {
      updates.dow_manual = true;
    }
    if (field === 'doi') {
      updates.doi_manual = true;
    }
    // Автоматический пересчет DOW и DOI при изменении экипажа или кухни
    if (field === 'crew' || field === 'galley') {
      if (!flight.dow_manual || !flight.doi_manual) {
        const simulated = { ...flight, ...updates };
        const wb = lookupFleetWb(simulated);
        if (wb && wb.success) {
          if (!flight.dow_manual) updates.dow = String(wb.dow);
          if (!flight.doi_manual) updates.doi = String(wb.doi);
        }
      }
    }
    // При ручном редактировании поля диспетчером автоматически снимаем подсветку с этого поля
    if (unread[field] && onAcknowledgeField) {
      onAcknowledgeField(flight.id, field);
    }
    onUpdateFlight(flight.id, updates);
  };

  // Изменение времени вылета -> авто-расчет времени выпуска (-40 мин)
  // При переходе через полночь (напр. с 23:xx на 00:xx) автоматически сдвигаем дату рейса
  const handleDepartureTimeChange = (e) => {
    const rawVal = e.target.value;
    const formatted = formatValidTime(rawVal);
    let mskTime = formatted;
    let mskRelTime = '';
    // Новая дата рейса если переход через полночь (null = не меняем)
    let newMskDate = null;

    if (timeMode === 'UTC') {
      if (formatted.length === 5 && formatted.includes(':')) {
        // convertUtcToMsk возвращает { time, date } — date сдвинута если UTC >= 21:00 (переходит за 00:00 MSK)
        const converted = convertUtcToMsk(formatted, flight.flight_date);
        mskTime = converted.time;
        mskRelTime = calcReleaseTime(mskTime);
        // Если дата изменилась при конвертации, запоминаем новую
        if (converted.date && converted.date !== flight.flight_date) {
          newMskDate = converted.date;
        }
      } else {
        mskTime = formatted;
      }
    } else {
      if (formatted.length === 5 && formatted.includes(':')) {
        mskRelTime = calcReleaseTime(formatted);
        // В MSK-режиме: детектируем переход через полночь по разнице часов
        if (
          flight.flight_date && flight.flight_date.length >= 4 &&
          flight.time && flight.time.length === 5 && flight.time.includes(':')
        ) {
          const oldH = parseInt(flight.time.split(':')[0], 10);
          const newH = parseInt(formatted.split(':')[0], 10);
          // Переход через полночь вперёд: было день/вечер (>=12:00), стало утро (<=08:00)
          if (oldH >= 12 && newH <= 8) {
            newMskDate = shiftDateByDays(flight.flight_date, 1);
          }
          // Переход через полночь назад: было утро (<=08:00), стало день/вечер (>=12:00)
          else if (oldH <= 8 && newH >= 12) {
            newMskDate = shiftDateByDays(flight.flight_date, -1);
          }
        }
      }
    }

    const updates = { time: mskTime };
    if (mskRelTime) updates.release_time = mskRelTime;
    if (newMskDate) updates.flight_date = newMskDate;

    if (unread['time'] && onAcknowledgeField) {
      onAcknowledgeField(flight.id, 'time');
    }
    onUpdateFlight(flight.id, updates);
  };

  // Авто-сортировка при потере фокуса на поле времени вылета
  const handleDepartureTimeBlur = () => {
    onUpdateFlight(flight.id, {}, true);
  };

  // Сортировка по нажатию клавиши Enter
  const handleDepartureTimeKeyDown = (e) => {
    e.stopPropagation();
    if (e.key === 'Enter') {
      e.target.blur();
    }
  };

  // Изменение времени выпуска вручную
  const handleReleaseTimeChange = (e) => {
    const rawVal = e.target.value;
    const formatted = formatValidTime(rawVal);
    let mskRelease = formatted;
    if (timeMode === 'UTC' && formatted.length === 5 && formatted.includes(':')) {
      mskRelease = shiftTimeByHours(formatted, 3);
    }
    handleCellChange('release_time', mskRelease);
  };

  // Изменение даты рейса с учетом часового пояса
  const handleFlightDateChange = (rawDate) => {
    const formatted = formatValidDayMonth(rawDate);
    let mskDate = formatted;
    if (timeMode === 'UTC' && formatted.length >= 4) {
      const flTime = flight.time || '';
      if (flTime.includes(':')) {
        const [h] = flTime.split(':').map(Number);
        if (!isNaN(h) && h < 3) {
          mskDate = shiftDateByDays(formatted, 1);
        }
      }
    }
    handleCellChange('flight_date', mskDate);
  };

  // Изменение бортового номера (с интеллектуальным определением типа ВС, если еще не задан)
  const handleAcNumChange = (e) => {
    const rawVal = e.target.value;
    const formatted = formatValidAcNum(rawVal);
    const updates = { ac_num: formatted };
    if (!flight.ac_type) {
      const detected = detectPlaneType({ ...flight, ac_num: formatted });
      if (detected) updates.ac_type = detected;
    }
    if (!flight.dow_manual || !flight.doi_manual) {
      const simulated = { ...flight, ...updates };
      const wb = lookupFleetWb(simulated);
      if (wb && wb.success) {
        if (!flight.dow_manual) updates.dow = String(wb.dow);
        if (!flight.doi_manual) updates.doi = String(wb.doi);
      }
    }
    if (!flight.mtow_manual) {
      const autoMtow = getAircraftMtow(formatted);
      if (autoMtow) {
        updates.mtow = autoMtow;
      }
    }
    onUpdateFlight(flight.id, updates);
  };

  // Изменение компоновки (с интеллектуальным определением типа ВС, если еще не задан)
  const handleAcConfigChange = (e) => {
    const rawVal = e.target.value;
    const formatted = formatValidAcConfig(rawVal);
    const updates = { ac_config: formatted };
    if (!flight.ac_type) {
      const detected = detectPlaneType({ ...flight, ac_config: formatted });
      if (detected) updates.ac_type = detected;
    }
    onUpdateFlight(flight.id, updates);
  };

  // Смена статуса из выпадающего списка (с двусторонней синхронизацией чек-боксов)
  const handleStatusSelectChange = (e) => {
    const newStatus = e.target.value;
    const updates = { status: newStatus };
    if (flight.ldm_sent && newStatus !== 'closed') {
      // Фиксируем, что LDM был снят вручную, чтобы авто-сверка не возвращала его
      updates.ldm_auto_applied = true;
    }

    if (newStatus === 'pending') {
      // Ожидание: все чекбоксы сброшены
      updates.lir_sent = false;
      updates.szv_sent = false;
      updates.ldm_sent = false;
      updates.astra_times_sent = false;
    } else if (newStatus === 'prepared') {
      // Подготовлен: данные внесены, чекбоксы еще не проставлены
      updates.lir_sent = false;
      updates.szv_sent = false;
      updates.ldm_sent = false;
      updates.astra_times_sent = false;
    } else if (newStatus === 'lir_sent') {
      // LIR отправлен: ставится чек-бокс LIR
      updates.lir_sent = true;
      updates.szv_sent = false;
      updates.ldm_sent = false;
      updates.astra_times_sent = false;
    } else if (newStatus === 'released') {
      // Выпущен: ставится чек-бокс СЗВ (и LIR)
      updates.lir_sent = true;
      updates.szv_sent = true;
      updates.ldm_sent = false;
      updates.astra_times_sent = false;
    } else if (newStatus === 'closed') {
      // Закрыт: на обычных рейсах ставится LDM, на REN (Оренбург) - ставится Времена (Astra)
      updates.lir_sent = true;
      updates.szv_sent = true;
      if (isRen) {
        updates.astra_times_sent = true;
        updates.ldm_sent = true;
      } else {
        updates.ldm_sent = true;
        updates.astra_times_sent = false;
      }
    }

    onUpdateFlight(flight.id, updates);
  };

  
  // Справочник ключевых городов и аэропортов маршрутной сети АК
  const CITY_TO_IATA_MAP = {
    'МОСКВА': 'SVO', 'ШЕРЕМЕТЬЕВО': 'SVO', 'ВНУКОВО': 'VKO', 'ДОМОДЕДОВО': 'DME',
    'КРАСНОЯРСК': 'KJA', 'КАЗАНЬ': 'KZN', 'НОВОСИБИРСК': 'OVB', 'ТОЛМАЧЕВО': 'OVB',
    'ИРКУТСК': 'IKT', 'ХАБАРОВСК': 'KHV', 'ВЛАДИВОСТОК': 'VVO', 'СОЧИ': 'AER',
    'САНКТ-ПЕТЕРБУРГ': 'LED', 'ПЕТЕРБУРГ': 'LED', 'ПУЛКОВО': 'LED',
    'ЕКАТЕРИНБУРГ': 'SVX', 'КОЛЬЦОВО': 'SVX', 'САМАРА': 'KUF', 'КУРУМОЧ': 'KUF',
    'УФА': 'UFA', 'ТЮМЕНЬ': 'TJM', 'РОЩИНО': 'TJM', 'ПЕРМЬ': 'PEE', 'ЧЕЛЯБИНСК': 'CEK',
    'ОМСК': 'OMS', 'ОРЕНБУРГ': 'REN', 'МИНЕРАЛЬНЫЕ ВОДЫ': 'MRV', 'МИНВОДЫ': 'MRV',
    'МАХАЧКАЛА': 'MCX', 'ГРОЗНЫЙ': 'GRV', 'ВЛАДИКАВКАЗ': 'OGZ', 'НАЛЬЧИК': 'NAL',
    'КАЛИНИНГРАД': 'KGD', 'МУРМАНСК': 'MMK', 'АРХАНГЕЛЬСК': 'ARH',
    'КАМРАНЬ': 'CXR', 'НЯЧАНГ': 'CXR', 'ПХУКЕТ': 'HKT', 'БАНГКОК': 'BKK',
    'УТАПАО': 'UTP', 'ПАТТАЙЯ': 'UTP', 'ВАРАДЕРО': 'VRA', 'КАЙО-КОКО': 'CCC', 'КАЙОКОКО': 'CCC',
    'ГОА': 'GOI', 'ТАШКЕНТ': 'TAS', 'САМАРКАНД': 'SKD', 'БУХАРА': 'BHK', 'НАМАНГАН': 'NMA',
    'ФЕРГАНА': 'FEG', 'ДУШАНБЕ': 'DYU', 'ХУДЖАНД': 'LBD', 'ХУДЖАНТ': 'LBD', 'БОХТАР': 'KQT',
    'КУЛЯБ': 'TJU', 'ОШ': 'OSS', 'БИШКЕК': 'FRU', 'ЕРЕВАН': 'EVN', 'БАКУ': 'GYD',
    'ТБИЛИСИ': 'TBS', 'БАТУМИ': 'BUS', 'АНТАЛЬЯ': 'AYT', 'СТАМБУЛ': 'IST',
    'БОДРУМ': 'BJV', 'ДАЛАМАН': 'DLM', 'ДУБАЙ': 'DXB', 'ШАРМ-ЭЛЬ-ШЕЙХ': 'SSH', 'ШАРМ': 'SSH', 'ХУРГАДА': 'HRG'
  };

  const resolveAirportIata = (str) => {
    if (!str) return '';
    const clean = String(str).trim().toUpperCase();
    if (/^[A-Z]{3}$/.test(clean)) return clean;
    if (CITY_TO_IATA_MAP[clean]) return CITY_TO_IATA_MAP[clean];
    const match = Object.keys(CITY_TO_IATA_MAP).find(k => clean.includes(k));
    return match ? CITY_TO_IATA_MAP[match] : clean;
  };

  // Получение актуальных параметров W&B (DOW, DOI, кухня, MTOW) из рейса или базы флота
  const getResolvedWbParams = () => {
    const acNum = (flight.ac_num || '').trim();
    let dow = flight.dow || '';
    let doi = flight.doi || '';
    let galley = flight.galley || '';
    if ((!dow || !doi) && acNum) {
      const wb = lookupFleetWb(flight);
      if (wb && wb.success) {
        if (!dow) dow = String(wb.dow);
        if (!doi) doi = String(wb.doi);
        if (!galley && wb.galley) galley = String(wb.galley);
      }
    }
    const mtow = flight.mtow || (acNum ? getAircraftMtow(acNum) : '');
    return { dow, doi, galley, mtow };
  };

  // Извлечение кода авиакомпании (N4 / EO) и числового номера рейса
  const extractFlightOperatorAndNumber = (rawFlightStr) => {
    const raw = String(rawFlightStr || '').trim().toUpperCase();
    if (!raw) return { operator: '', flightNum: '', fullFlight: '' };

    let operator = '';
    if (/^(EO|KAR|ЕО|ИК)(?=[\d\-\s]|$)/i.test(raw)) {
      operator = 'EO';
    } else if (/^(N4|NWS|Н4|СВ)(?=[\d\-\s]|$)/i.test(raw)) {
      operator = 'N4';
    } else if (flight.operator) {
      const op = String(flight.operator).toUpperCase().trim();
      if (op === 'EO' || op === 'KAR') operator = 'EO';
      else if (op === 'N4' || op === 'NWS') operator = 'N4';
    }

    let cleanFlt = raw
      .replace(/^(N4|EO|NWS|KAR|NW|WZ|S7|SU|DP|UT|A4|U6|FV|5N|7R|KL|КЛ|Н4|ЕО|СВ|ИК)[-\s]?/i, '')
      .replace(/^[A-ZА-Я][A-ZА-Я0-9]{0,2}[-\s]?/i, '');
    const fltMatch = cleanFlt.match(/\d+/);
    const flightNum = fltMatch ? fltMatch[0] : cleanFlt.replace(/\D/g, '');
    const fullFlight = (operator && flightNum) ? `${operator} ${flightNum}` : flightNum;
    return { operator, flightNum, fullFlight };
  };

  // Расчет взлетного топлива: Block - Taxi
  const computeTakeoffFuel = (blockRaw, taxiRaw) => {
    const block = parseInt(String(blockRaw || '').replace(/\D/g, ''), 10) || 0;
    const taxi = parseInt(String(taxiRaw || '').replace(/\D/g, ''), 10) || 0;
    return block > 0 ? Math.max(0, block - taxi) : 0;
  };

  // Подготовка пассажиров: всех взрослых записываем в M, в F ставим 0
  const resolvePassengersForTransfer = () => {
    let ch = flight.pax_ch || (flight.pax?.includes('/') ? flight.pax.split('/')[1] : null);
    let inf = flight.pax_inf || (flight.pax?.includes('/') && flight.pax.split('/').length > 2 ? flight.pax.split('/')[2] : null);
    if (!ch && !inf) {
      const notesStr = String(flight.notes || '');
      const rbM = notesStr.match(/(\d+)\s*(?:РБ|Рб|рб|CHD|chd|дет)/i);
      const rmM = notesStr.match(/(\d+)\s*(?:РМ|Рм|рм|INF|inf|младен|инф)/i);
      if (rbM) ch = rbM[1];
      if (rmM) inf = rmM[1];
    }

    let totalAdt = (parseInt(flight.pax_m, 10) || 0) + (parseInt(flight.pax_f, 10) || 0);
    if (totalAdt <= 0 && flight.pax) {
      const pStr = String(flight.pax).trim();
      const firstPart = pStr.includes('/') ? (parseInt(pStr.split('/')[0], 10) || 0) : (parseInt(pStr, 10) || 0);
      totalAdt = ch ? Math.max(0, firstPart - (parseInt(ch, 10) || 0)) : firstPart;
    }

    const paxM = totalAdt > 0 ? String(totalAdt) : (flight.pax ? '0' : '');
    const paxF = (totalAdt > 0 || flight.pax) ? '0' : '';
    return { paxM, paxF, paxCh: ch || '', paxInf: inf || '' };
  };

  // Переход в калькулятор веса коммерческой загрузки AeroBag Predictor
  const handleOpenAeroBag = () => {
    const rawFlight = (flight.flight || flight.flight_no || flight.flight_number || '').trim();
    const { operator, flightNum, fullFlight } = extractFlightOperatorAndNumber(rawFlight);
    if (!flightNum) return;

    let from = '';
    let to = '';

    // 1. Извлекаем из поля route_airports (любые разделители: -, —, –, /, пробел)
    const rawAirports = (flight.route_airports || '').trim();
    if (rawAirports) {
      const parts = rawAirports.split(/[\-\—\–\/\\,\s]+/).filter(Boolean);
      if (parts.length >= 2) {
        from = resolveAirportIata(parts[0]);
        to = resolveAirportIata(parts[1]);
      } else if (parts.length === 1) {
        from = resolveAirportIata(parts[0]);
      }
    }

    // 2. Если to все еще пустой, проверяем route_city
    const rawCity = (flight.route_city || '').trim();
    if (!to && rawCity) {
      const cityParts = rawCity.split(/[\-\—\–\/\\,]+/).filter(Boolean);
      if (cityParts.length >= 2) {
        if (!from) from = resolveAirportIata(cityParts[0]);
        to = resolveAirportIata(cityParts[1]);
      } else if (cityParts.length === 1) {
        to = resolveAirportIata(cityParts[0]);
      }
    }

    // 3. Дополнительные поля объекта (от парсера Aviabit / API)
    if (!from && flight.dep) from = resolveAirportIata(flight.dep);
    if (!to && flight.arr) to = resolveAirportIata(flight.arr);

    const acNum = (flight.ac_num || '').trim();
    const acConfig = (flight.ac_config || '').trim();
    const depTime = (displayTimes?.time || flight.time || flight.departure_time || '').trim();
    const pax = flight.pax ? String(flight.pax).trim() : '';

    let date = flight.flight_date || '';
    if (date && date.includes('.')) {
      const p = date.split('.');
      if (p.length === 2) {
        const year = resolveYearForDayMonth(parseInt(p[0], 10), parseInt(p[1], 10));
        date = `${year}-${p[1].padStart(2, '0')}-${p[0].padStart(2, '0')}`;
      } else if (p.length === 3) {
        date = `${p[2]}-${p[1].padStart(2, '0')}-${p[0].padStart(2, '0')}`;
      }
    }

    const isLocal = typeof window !== 'undefined' && 
                   (window.location.hostname === 'localhost' || 
                    window.location.hostname === '127.0.0.1');
    const isPlan2 = window.location.href.includes('plan_2');
    const isTest = !isPlan2 && (window.location.href.includes('plan_test') || isLocal);
    
    // В локальном режиме направляем на локальный /aerobag/, иначе на хостинг
    let targetAeroBagUrl = (isPlan2 || isTest)
      ? 'https://boostandgo.ru/aerobag-test/' 
      : 'https://boostandgo.ru/aerobag/';
    if (isLocal) {
      targetAeroBagUrl = `${window.location.origin}/aerobag/`;
    }

    const params = new URLSearchParams();
    params.set('flight', flightNum);
    if (operator) params.set('operator', operator);
    if (fullFlight) params.set('flight_full', fullFlight);
    if (from) params.set('from', from);
    if (to) params.set('to', to);
    if (date) params.set('date', date);
    if (pax) params.set('pax', pax);
    if (acNum) params.set('ac_num', acNum);
    if (acConfig) params.set('ac_config', acConfig);
    if (depTime) params.set('dep_time', depTime);
    if (flight.crew) params.set('crew', flight.crew);

    const { paxM: abM, paxF: abF, paxCh: abCh, paxInf: abInf } = resolvePassengersForTransfer();
    const cleanBlockFuel = String(flight.fuel_block || '').replace(/\D/g, '');
    const cleanTaxiFuel = String(flight.fuel_taxi || '').replace(/\D/g, '');
    const computedToFuel = computeTakeoffFuel(cleanBlockFuel, cleanTaxiFuel);

    if (computedToFuel > 0) params.set('to_fuel', String(computedToFuel));
    if (cleanBlockFuel) params.set('fuel_block', cleanBlockFuel);
    if (cleanTaxiFuel) params.set('taxi_fuel', cleanTaxiFuel);
    if (flight.fuel_trip) params.set('trip_fuel', String(flight.fuel_trip).replace(/\D/g, ''));
    if (abM) params.set('pax_m', abM);
    if (abF) params.set('pax_f', abF);
    if (abCh) params.set('pax_ch', abCh);
    if (abInf) params.set('pax_inf', abInf);
    if (flight.cargo) params.set('cargo', flight.cargo);
    if (flight.mail) params.set('mail', flight.mail);
    const wbParams = getResolvedWbParams();
    if (wbParams.dow) params.set('dow', wbParams.dow);
    if (wbParams.doi) params.set('doi', wbParams.doi);
    if (wbParams.galley) params.set('galley', wbParams.galley);
    if (wbParams.mtow) params.set('mtow', wbParams.mtow);
    if (flight.dow_manual) params.set('dow_manual', '1');
    if (flight.doi_manual) params.set('doi_manual', '1');
    if (flight.crew_manual) params.set('crew_manual', '1');
    if (flight.mtow_manual) params.set('mtow_manual', '1');
    params.set('return_url', window.location.href);

    // Прямой переход в этой же вкладке: 100% надежность без блокировок Chrome
    window.location.href = `${targetAeroBagUrl}?${params.toString()}`;
  };

  // Переход в центровочный график W&B Loadsheet
  const handleOpenLoadsheet = () => {
    const rawFlight = (flight.flight || flight.flight_no || flight.flight_number || '').trim();
    const { operator, flightNum, fullFlight } = extractFlightOperatorAndNumber(rawFlight);
    if (!flightNum) return;

    let from = '';
    let to = '';
    const rawAirports = (flight.route_airports || '').trim();
    if (rawAirports) {
      const parts = rawAirports.split(/[\-\—\–\/\\,\s]+/).filter(Boolean);
      if (parts.length >= 2) {
        from = resolveAirportIata(parts[0]);
        to = resolveAirportIata(parts[1]);
      } else if (parts.length === 1) {
        from = resolveAirportIata(parts[0]);
      }
    }
    const rawCity = (flight.route_city || '').trim();
    if (!to && rawCity) {
      const cityParts = rawCity.split(/[\-\—\–\/\\,]+/).filter(Boolean);
      if (cityParts.length >= 2) {
        if (!from) from = resolveAirportIata(cityParts[0]);
        to = resolveAirportIata(cityParts[1]);
      } else if (cityParts.length === 1) {
        to = resolveAirportIata(cityParts[0]);
      }
    }
    if (!from && flight.dep) from = resolveAirportIata(flight.dep);
    if (!to && flight.arr) to = resolveAirportIata(flight.arr);

    const acNum = (flight.ac_num || '').trim();
    const acConfig = (flight.ac_config || '').trim();
    const depTime = (displayTimes?.time || flight.time || flight.departure_time || '').trim();
    const pax = flight.pax ? String(flight.pax).trim() : '';

    let crewVal = (flight.crew || '').trim();
    if (crewVal) {
      const cParts = crewVal.split(/[\/\-\s]+/).filter(Boolean);
      if (cParts.length >= 2) {
        crewVal = `${cParts[0]}/${cParts[1]}`;
      }
    }

    let date = flight.flight_date || '';
    if (date && date.includes('.')) {
      const p = date.split('.');
      if (p.length === 2) {
        const year = resolveYearForDayMonth(parseInt(p[0], 10), parseInt(p[1], 10));
        date = `${year}-${p[1].padStart(2, '0')}-${p[0].padStart(2, '0')}`;
      } else if (p.length === 3) {
        date = `${p[2]}-${p[1].padStart(2, '0')}-${p[0].padStart(2, '0')}`;
      }
    }

    const isLocal = typeof window !== 'undefined' && 
                   (window.location.hostname === 'localhost' || 
                    window.location.hostname === '127.0.0.1');
    const isPlan2 = window.location.href.includes('plan_2');
    const isTest = !isPlan2 && (window.location.href.includes('plan_test') || isLocal);
    
    let targetLoadsheetUrl = isTest 
      ? 'https://boostandgo.ru/loadsheet_test/' 
      : 'https://boostandgo.ru/loadsheet/';
    if (isLocal) {
      targetLoadsheetUrl = `${window.location.origin}/loadsheet/`;
    }

    const params = new URLSearchParams();
    params.set('flight', fullFlight || flightNum);
    if (operator) params.set('operator', operator);
    if (from) params.set('from', from);
    if (to) params.set('to', to);
    if (date) params.set('date', date);
    if (acNum) params.set('acreg', acNum);
    if (acConfig) params.set('version', acConfig);
    if (crewVal) params.set('crew', crewVal);
    if (depTime) params.set('time', depTime);

    const { paxM: lsM, paxF: lsF, paxCh: lsCh, paxInf: lsInf } = resolvePassengersForTransfer();
    const cleanBlockFuel = String(flight.fuel_block || '').replace(/\D/g, '');
    const cleanTaxiFuel = String(flight.fuel_taxi || '').replace(/\D/g, '');
    const computedToFuel = computeTakeoffFuel(cleanBlockFuel, cleanTaxiFuel);

    if (computedToFuel > 0) params.set('to_fuel', String(computedToFuel));
    if (cleanBlockFuel) params.set('fuel_block', cleanBlockFuel);
    if (cleanTaxiFuel) params.set('taxi_fuel', cleanTaxiFuel);
    if (flight.fuel_trip) params.set('trip_fuel', String(flight.fuel_trip).replace(/\D/g, ''));
    if (lsM) params.set('pax_m', lsM);
    if (lsF) params.set('pax_f', lsF);
    if (lsCh) params.set('pax_ch', lsCh);
    if (lsInf) params.set('pax_inf', lsInf);
    if (pax) params.set('pax', pax);
    if (flight.notes) params.set('notes', flight.notes);
    if (flight.cargo) params.set('cargo', flight.cargo);
    if (flight.mail) params.set('mail', flight.mail);
    const wbParams = getResolvedWbParams();
    if (wbParams.dow) params.set('dow', wbParams.dow);
    if (wbParams.doi) params.set('doi', wbParams.doi);
    if (wbParams.galley) params.set('galley', wbParams.galley);
    if (wbParams.mtow) params.set('mtow', wbParams.mtow);
    if (flight.dow_manual) params.set('dow_manual', '1');
    if (flight.doi_manual) params.set('doi_manual', '1');
    if (flight.crew_manual) params.set('crew_manual', '1');
    if (flight.mtow_manual) params.set('mtow_manual', '1');

    params.set('return_url', window.location.href);

    window.location.href = `${targetLoadsheetUrl}?${params.toString()}`;
  };

  // Чекбокс LIR -> синхронизация
  const handleToggleLir = (e) => {
    if (e) e.stopPropagation();
    const nextVal = !flight.lir_sent;
    const updates = { lir_sent: nextVal };
    if (nextVal) {
      // Когда ставится LIR -> статус становится LIR отправлен (если рейс еще не выпущен/закрыт)
      if (flight.status !== 'released' && flight.status !== 'closed') {
        updates.status = 'lir_sent';
      }
    } else {
      // Когда снимается LIR -> если статус был lir_sent, возвращаем в prepared
      if (flight.status === 'lir_sent') {
        updates.status = 'prepared';
      }
    }
    onUpdateFlight(flight.id, updates);
  };

  // Чекбокс СЗВ -> синхронизация
  const handleToggleSzv = (e) => {
    if (e) e.stopPropagation();
    const nextVal = !flight.szv_sent;
    const updates = { szv_sent: nextVal };
    if (nextVal) {
      // Когда ставится СЗВ -> статус становится Выпущен, LIR также true
      updates.status = 'released';
      updates.lir_sent = true;
    } else {
      // Когда снимается СЗВ -> если был выпущен или закрыт, возвращаем в lir_sent (если lir_sent) или prepared
      if (flight.status === 'released' || flight.status === 'closed') {
        updates.status = flight.lir_sent ? 'lir_sent' : 'prepared';
        updates.ldm_sent = false;
        updates.astra_times_sent = false;
      }
    }
    onUpdateFlight(flight.id, updates);
  };

  const isRen = isRenDeparture(flight);

  // Чекбокс LDM -> синхронизация
  const handleToggleLdm = (e) => {
    if (e) e.stopPropagation();
    const nextVal = !flight.ldm_sent;
    const updates = { ldm_sent: nextVal };
    if (nextVal) {
      updates.lir_sent = true;
      updates.szv_sent = true;
      // Для рейсов из Оренбурга (REN) при проставлении LDM статус НЕ меняется на closed, а остается 'released'
      if (isRen) {
        updates.status = flight.astra_times_sent ? 'closed' : 'released';
      } else {
        // На обычных рейсах ставится 'closed'
        updates.status = 'closed';
      }
    } else {
      // Запоминаем ручное снятие LDM, чтобы авто-сверка AviaBit не выставляла его снова
      updates.ldm_auto_applied = true;
      if (flight.status === 'closed' && !isRen) {
        updates.status = flight.szv_sent ? 'released' : (flight.lir_sent ? 'lir_sent' : 'prepared');
      }
    }
    onUpdateFlight(flight.id, updates);
  };

  // Чекбокс Проставить времена в Astra (для рейсов из REN Оренбург)
  const handleToggleAstraTimes = (e) => {
    if (e) e.stopPropagation();
    const nextVal = !flight.astra_times_sent;
    const updates = { astra_times_sent: nextVal };
    if (nextVal) {
      // На рейсах из Оренбурга статус меняется на "Закрыт" именно при установке чекбокса "Времена"
      updates.status = 'closed';
      updates.lir_sent = true;
      updates.szv_sent = true;
    } else {
      if (flight.status === 'closed') {
        updates.status = flight.szv_sent ? 'released' : (flight.lir_sent ? 'lir_sent' : 'prepared');
      }
    }
    onUpdateFlight(flight.id, updates);
  };

  const handleCheckboxKeyDown = (e, toggleFn) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      toggleFn();
    }
  };

  const currentStatus = flight.status || 'pending';
  const isOverdue = isFlightReleaseOverdue(flight);

  // Раздельные цветовые схемы для СВЕТЛОЙ и ТЕМНОЙ тем
  const rowStatusTheme = {
    pending: 'bg-white dark:bg-slate-900/60 hover:bg-slate-50 dark:hover:bg-slate-850 text-slate-900 dark:text-slate-100 border-l-4 border-l-slate-400 dark:border-l-slate-500',
    prepared: 'bg-sky-50/95 dark:bg-sky-950/80 hover:bg-sky-100/90 dark:hover:bg-sky-950/95 text-slate-950 dark:text-sky-100 border-l-4 border-l-sky-500 border-b border-b-sky-200 dark:border-b-sky-500/30',
    lir_sent: 'bg-indigo-50/95 dark:bg-indigo-950/85 hover:bg-indigo-100/90 dark:hover:bg-indigo-950/95 text-slate-950 dark:text-indigo-100 border-l-4 border-l-indigo-500 border-b border-b-indigo-200 dark:border-b-indigo-500/30',
    released: 'bg-emerald-50/95 dark:bg-emerald-950/80 hover:bg-emerald-100/90 dark:hover:bg-emerald-950/95 text-slate-950 dark:text-emerald-100 border-l-4 border-l-emerald-500 border-b border-b-emerald-200 dark:border-b-emerald-500/30',
    closed: 'bg-slate-300 dark:bg-black/95 hover:bg-slate-350 dark:hover:bg-black text-slate-950 dark:text-zinc-400 border-l-4 border-l-slate-800 dark:border-l-zinc-600 opacity-80 dark:opacity-60 font-semibold',
  };

  const stickyStatusTheme = {
    pending: 'bg-white dark:bg-slate-900 group-hover:bg-slate-50 dark:group-hover:bg-slate-850',
    prepared: 'bg-sky-50 dark:bg-sky-950 group-hover:bg-sky-100 dark:group-hover:bg-sky-900',
    lir_sent: 'bg-indigo-50 dark:bg-indigo-950 group-hover:bg-indigo-100 dark:group-hover:bg-indigo-900',
    released: 'bg-emerald-50 dark:bg-emerald-950 group-hover:bg-emerald-100 dark:group-hover:bg-emerald-900',
    closed: 'bg-slate-300 dark:bg-black group-hover:bg-slate-350 dark:group-hover:bg-black',
  };

  const activeRowTheme = isOverdue
    ? 'bg-rose-50/95 dark:bg-rose-950/40 hover:bg-rose-100/90 dark:hover:bg-rose-950/60 text-slate-950 dark:text-rose-100 shadow-sm'
    : (rowStatusTheme[currentStatus] || rowStatusTheme.pending);

  const activeStickyBg = isOverdue
    ? 'bg-rose-50 dark:bg-rose-950 group-hover:bg-rose-100 dark:group-hover:bg-rose-900'
    : (stickyStatusTheme[currentStatus] || stickyStatusTheme.pending);

  const overdueBorderTopBottom = isOverdue
    ? 'border-t-2 border-b-2 border-rose-500'
    : 'border-t border-b border-slate-200/80 dark:border-slate-800/80';

  const statusBadgeStyle = {
    pending: 'bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 border-slate-300 dark:border-slate-600 font-semibold',
    prepared: 'bg-sky-100 dark:bg-sky-500/30 text-sky-900 dark:text-sky-200 border-sky-400 dark:border-sky-500 font-bold',
    lir_sent: 'bg-indigo-100 dark:bg-indigo-500/30 text-indigo-900 dark:text-indigo-200 border-indigo-400 dark:border-indigo-500 font-bold',
    released: 'bg-emerald-100 dark:bg-emerald-500/30 text-emerald-900 dark:text-emerald-200 border-emerald-400 dark:border-emerald-500 font-bold',
    closed: 'bg-slate-400 dark:bg-slate-800 text-slate-950 dark:text-zinc-300 border-slate-500 dark:border-slate-700 font-extrabold',
  };

  const leftStatusBorderColor = isOverdue
    ? 'border-l-rose-500'
    : currentStatus === 'prepared'
    ? 'border-l-sky-500'
    : currentStatus === 'lir_sent'
    ? 'border-l-indigo-500'
    : currentStatus === 'released'
    ? 'border-l-emerald-500'
    : currentStatus === 'closed'
    ? 'border-l-slate-800 dark:border-l-zinc-600'
    : 'border-l-slate-400 dark:border-l-slate-500';

  return (
    <tr
      className={`group transition-colors duration-100 ${activeRowTheme} rounded-2xl`}
    >
      {/* 1. Номер строки */}
      <td
        className={`sticky left-0 z-10 py-1 px-0.5 text-center whitespace-nowrap no-print w-7 min-w-[28px] max-w-[28px] ${activeStickyBg} transition-colors shadow-[1px_0_0_0_#cbd5e1] dark:shadow-[1px_0_0_0_#334155] rounded-l-2xl border-l-4 ${leftStatusBorderColor} ${
          isOverdue ? 'border-t-2 border-b-2 border-rose-500' : 'border-t border-b border-slate-200/80 dark:border-slate-800/80'
        }`}
      >
        <span className="font-mono text-xs font-bold text-slate-500 dark:text-slate-400">{index + 1}</span>
      </td>

      {/* 2. № Рейса */}
      <td className={`sticky left-[28px] z-10 py-1 px-0.5 font-mono font-extrabold text-sm text-sky-700 dark:text-sky-400 whitespace-nowrap w-[68px] min-w-[64px] max-w-[72px] text-center ${activeStickyBg} transition-colors shadow-[2px_0_5px_-2px_rgba(0,0,0,0.15)] ${overdueBorderTopBottom}`}>
        <div className="flex flex-col items-center justify-center gap-0.5">
          <input
            type="text"
            value={flight.flight || flight.flight_no || ''}
            onChange={(e) => handleCellChange('flight', formatValidFlight(e.target.value))}
            onFocus={(e) => e.target.select()}
            onPointerDown={(e) => e.stopPropagation()}
            onMouseDown={(e) => e.stopPropagation()}
            onKeyDown={(e) => e.stopPropagation()}
            className="bg-transparent focus:bg-white dark:focus:bg-slate-800 focus:ring-1 focus:ring-sky-500 rounded px-0.5 py-0.5 w-[58px] font-black font-mono text-sm text-sky-700 dark:text-sky-400 outline-none cursor-text tracking-wide text-center"
          />
          {flight.is_new_flight && (
            <button
              type="button"
              onClick={(e) => { e.stopPropagation(); onAcknowledgeFlight?.(flight.id); }}
              onPointerDown={(e) => e.stopPropagation()}
              onMouseDown={(e) => e.stopPropagation()}
              className="inline-flex items-center gap-0.5 bg-amber-100 hover:bg-amber-200 dark:bg-amber-950/90 dark:hover:bg-amber-900 text-amber-950 dark:text-amber-200 border border-amber-400 dark:border-amber-500/80 text-[9px] font-black uppercase px-1 py-0.5 rounded shadow-xs cursor-pointer shrink-0 max-w-[60px] truncate"
              title="Новый рейс из AviaBit! Нажмите для подтверждения"
            >
              <span className="truncate">НОВЫЙ</span>
              <Check className="w-2.5 h-2.5 stroke-[3] text-amber-700 dark:text-amber-400 shrink-0" />
            </button>
          )}
          {isIntegratedSuite && (
            <>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  handleOpenAeroBag();
                }}
                onPointerDown={(e) => e.stopPropagation()}
                onMouseDown={(e) => e.stopPropagation()}
                className="inline-flex items-center justify-center gap-1 bg-sky-500/10 hover:bg-sky-500/20 dark:bg-sky-950/60 dark:hover:bg-sky-900/80 text-sky-700 dark:text-sky-300 border border-sky-400/50 hover:border-sky-400 font-mono text-[9px] font-black px-1 py-0.5 rounded shadow-2xs hover:shadow-xs transition-all active:scale-95 cursor-pointer shrink-0 w-[58px]"
                title="Открыть расчет коммерческой загрузки в AeroBag Predictor"
              >
                <Luggage className="w-2.5 h-2.5 text-sky-600 dark:text-sky-400 shrink-0" />
                <span className="tracking-tighter">AeroBag</span>
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  handleOpenLoadsheet();
                }}
                onPointerDown={(e) => e.stopPropagation()}
                onMouseDown={(e) => e.stopPropagation()}
                className="inline-flex items-center justify-center gap-0.5 bg-emerald-500/10 hover:bg-emerald-500/20 dark:bg-emerald-950/60 dark:hover:bg-emerald-900/80 text-emerald-700 dark:text-emerald-300 border border-emerald-400/50 hover:border-emerald-400 font-mono text-[9px] font-black px-1 py-0.5 rounded shadow-2xs hover:shadow-xs transition-all active:scale-95 cursor-pointer shrink-0 w-[58px]"
                title="Открыть центровочный график W&B Loadsheet"
              >
                <FileText className="w-2.5 h-2.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span className="tracking-tighter">Loadsheet</span>
              </button>
            </>
          )}
        </div>
      </td>

      {/* 3. Маршрут */}
      <td className={`py-1 px-0.5 whitespace-nowrap leading-tight text-center w-[104px] min-w-[98px] max-w-[112px] ${overdueBorderTopBottom}`}>
        <div className={`flex flex-col items-center justify-center gap-0.5 w-full rounded p-0.5 ${
          isChanged('route_city') || isChanged('route_airports') ? 'ring-2 ring-amber-500 bg-amber-50 dark:bg-amber-950/40' : ''
        }`}>
          <input
            type="text"
            value={flight.route_city || ''}
            onChange={(e) => handleCellChange('route_city', e.target.value)}
            onFocus={(e) => e.target.select()}
            onPointerDown={(e) => e.stopPropagation()}
            onMouseDown={(e) => e.stopPropagation()}
            onKeyDown={(e) => e.stopPropagation()}
            placeholder="Город"
            className={`bg-transparent focus:bg-white dark:focus:bg-slate-800 focus:ring-1 focus:ring-sky-500 rounded px-1 py-0.5 text-xs font-bold text-slate-900 dark:text-slate-100 outline-none w-full cursor-text text-center truncate ${getChangedStyle('route_city')}`}
            title={flight.route_city || ''}
          />
          <ChangeBadge change={unread.route_city} onAcknowledge={() => onAcknowledgeField?.(flight.id, 'route_city')} />
          <input
            type="text"
            value={flight.route_airports || ''}
            onChange={(e) => handleCellChange('route_airports', e.target.value.toUpperCase())}
            onFocus={(e) => e.target.select()}
            onPointerDown={(e) => e.stopPropagation()}
            onMouseDown={(e) => e.stopPropagation()}
            onKeyDown={(e) => e.stopPropagation()}
            placeholder="DEP-ARR"
            className={`bg-transparent focus:bg-white dark:focus:bg-slate-800 focus:ring-1 focus:ring-sky-500 rounded px-1 py-0.5 text-[11px] font-mono font-bold text-slate-600 dark:text-slate-400 outline-none w-full uppercase cursor-text tracking-wider text-center ${getChangedStyle('route_airports')}`}
          />
          <ChangeBadge change={unread.route_airports} onAcknowledge={() => onAcknowledgeField?.(flight.id, 'route_airports')} />

          {/* Индикатор фактического движения борта (В пути -> Сел -> Вылетел) */}
          {(() => {
            const dep = (flight.route_airports || '').split('-')[0].trim().toUpperCase() || 'А/П';
            const status = flight.plane_status || (
              flight.outbound_takeoff_time ? 'departed' :
              flight.inbound_landing_time ? 'landed' :
              flight.inbound_takeoff_time ? 'inbound_flying' : ''
            );

            if (status === 'departed' || flight.outbound_takeoff_time) {
              const t = displayTimes.outbound_takeoff_time || '';
              return (
                <div
                  className="inline-flex items-center justify-center gap-0.5 px-1 py-0.5 mt-0.5 rounded bg-blue-500/15 dark:bg-blue-950/60 border border-blue-400/50 text-blue-700 dark:text-blue-300 text-[9px] font-extrabold tracking-tight leading-none w-full max-w-full truncate cursor-default shadow-xs"
                  title={`Борт вылетел из ${dep}${t ? ' в ' + t + ` (${timeMode})` : ''}. Рейс отправлен.`}
                >
                  <span className="text-[10px]">🛫</span>
                  <span className="truncate">ВЫЛЕТ {dep}{t ? ' ' + t : ''}</span>
                </div>
              );
            }

            if (status === 'landed' || flight.inbound_landing_time) {
              const t = displayTimes.inbound_landing_time || '';
              return (
                <div
                  className="inline-flex items-center justify-center gap-0.5 px-1 py-0.5 mt-0.5 rounded bg-emerald-500/20 dark:bg-emerald-950/70 border-2 border-emerald-500 text-emerald-900 dark:text-emerald-100 text-[9px] font-black tracking-tight leading-none shadow-sm w-full max-w-full truncate cursor-default ring-1 ring-emerald-500/40"
                  title={`БОРТ СЕЛ В ${dep}${t ? ' в ' + t + ` (${timeMode})` : ''}! Запросите трип-инфо у экипажа.`}
                >
                  <span className="text-[10px]">🛬</span>
                  <span className="truncate">СЕЛ В {dep}{t ? ' ' + t : ''}</span>
                </div>
              );
            }

            if (status === 'inbound_flying' || flight.inbound_takeoff_time) {
              const calcT = displayTimes.inbound_landing_calc ? ` (~${displayTimes.inbound_landing_calc})` : '';
              const fromStr = flight.inbound_dep ? `из ${flight.inbound_dep}` : '';
              return (
                <div
                  className="inline-flex items-center justify-center gap-0.5 px-1 py-0.5 mt-0.5 rounded bg-amber-500/15 dark:bg-amber-950/60 border border-amber-500/40 text-amber-800 dark:text-amber-200 text-[9px] font-bold tracking-tight leading-none w-full max-w-full truncate cursor-default"
                  title={`Борт в воздухе: летит ${fromStr} в ${dep}${calcT ? ', расчетная посадка' + calcT + ` (${timeMode})` : ''}`}
                >
                  <span className="text-[10px]">✈️</span>
                  <span className="truncate">В пути к {dep}{calcT}</span>
                </div>
              );
            }

            if (status === 'other_flying') {
              const calcT = displayTimes.inbound_landing_calc ? ` (~${displayTimes.inbound_landing_calc})` : '';
              const otherFl = flight.inbound_flight || '';
              const targetCity = flight.inbound_dep || '';
              return (
                <div
                  className="inline-flex items-center justify-center gap-0.5 px-1 py-0.5 mt-0.5 rounded bg-purple-500/15 dark:bg-purple-950/60 border border-purple-400/50 text-purple-800 dark:text-purple-200 text-[9px] font-bold tracking-tight leading-none w-full max-w-full truncate cursor-default"
                  title={`Борт в воздухе: выполняет другой рейс ${otherFl} (прилёт в ${targetCity}${calcT}). До нашего вылета из ${dep} запланированы промежуточные плечи.`}
                >
                  <span className="text-[10px]">✈️</span>
                  <span className="truncate">В рейсе ➔ {targetCity}{calcT}</span>
                </div>
              );
            }

            if (flight.inbound_dep) {
              return (
                <div
                  className="inline-flex items-center justify-center gap-0.5 px-1 py-0.5 mt-0.5 rounded bg-slate-100 dark:bg-slate-800/80 border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-400 text-[9px] font-semibold tracking-tight leading-none w-full max-w-full truncate cursor-default"
                  title={`Ожидает вылета из ${flight.inbound_dep} в ${dep}`}
                >
                  <span className="text-[10px]">⏳</span>
                  <span className="truncate">Из {flight.inbound_dep}</span>
                </div>
              );
            }

            return null;
          })()}
        </div>
      </td>

      {/* 4. ВРЕМЯ */}
      <td className={`py-0.5 px-0.5 whitespace-nowrap text-center w-[84px] min-w-[80px] max-w-[88px] ${overdueBorderTopBottom}`}>
        <div className={`flex flex-col items-center gap-0.5 rounded-md p-0.5 w-full transition-colors ${
          isOverdue
            ? 'bg-rose-100/95 dark:bg-rose-950/80 border-2 border-rose-500 shadow-sm'
            : isChanged('time') || isChanged('flight_date')
            ? 'bg-amber-50 dark:bg-amber-950/40 border-2 border-amber-500 shadow-sm'
            : 'bg-slate-50 dark:bg-slate-900/90 border border-slate-300 dark:border-slate-700'
        }`}>
          {/* 1. Время выпуска (-40 мин) */}
          <div className="flex items-center justify-center gap-0.5 w-full">
            <span className={`text-[9px] font-extrabold uppercase leading-none ${
              isOverdue ? 'text-rose-700 dark:text-rose-300 font-black' : 'text-emerald-600 dark:text-emerald-400'
            }`}>
              ВЫП:
            </span>
            <input
              type="text"
              value={displayTimes.release_time || ''}
              onChange={handleReleaseTimeChange}
              onFocus={(e) => e.target.select()}
              onPointerDown={(e) => e.stopPropagation()}
              onMouseDown={(e) => e.stopPropagation()}
              onKeyDown={(e) => e.stopPropagation()}
              placeholder="--:--"
              className={`bg-transparent focus:bg-white dark:focus:bg-slate-800 focus:ring-1 rounded px-0.5 text-center font-mono font-extrabold text-xs outline-none w-12 cursor-text ${
                isOverdue
                  ? 'text-rose-900 dark:text-rose-100 focus:ring-rose-500 font-black'
                  : 'text-emerald-700 dark:text-emerald-300 focus:ring-emerald-500'
              }`}
              title={isOverdue ? 'ВНИМАНИЕ: Срок выпуска рейса истек! Выполните выпуск.' : `Время выпуска (-40 мин) [${timeMode}]`}
            />
          </div>

          {/* 2. Время вылета */}
          <div className="flex flex-col items-center justify-center w-full border-t border-slate-200 dark:border-slate-800 pt-0.5">
            <div className="flex items-center justify-center gap-0.5 w-full">
              <span className="text-[9px] font-bold text-amber-600 dark:text-amber-400 uppercase leading-none">ВЫЛ:</span>
              <input
                type="text"
                value={displayTimes.time || ''}
                onChange={handleDepartureTimeChange}
                onBlur={handleDepartureTimeBlur}
                onKeyDown={handleDepartureTimeKeyDown}
                onFocus={(e) => e.target.select()}
                onPointerDown={(e) => e.stopPropagation()}
                onMouseDown={(e) => e.stopPropagation()}
                placeholder="00:00"
                className={`bg-transparent focus:bg-white dark:focus:bg-slate-800 focus:ring-1 focus:ring-amber-500 rounded px-0.5 text-center font-mono font-black text-xs text-amber-700 dark:text-amber-300 outline-none w-12 cursor-text ${getChangedStyle('time')}`}
                title={`Время вылета (${timeMode}) — нажмите Enter или смените поле для авто-сортировки`}
              />
            </div>
            <ChangeBadge change={unread.time} onAcknowledge={() => onAcknowledgeField?.(flight.id, 'time')} />
          </div>

          {/* 3. Дата рейса */}
          <div className="flex flex-col items-center justify-center w-full border-t border-slate-200 dark:border-slate-800 pt-0.5">
            <input
              type="text"
              value={displayTimes.flight_date || ''}
              onChange={(e) => handleFlightDateChange(e.target.value)}
              onBlur={() => onUpdateFlight(flight.id, {}, true)}
              onFocus={(e) => e.target.select()}
              onPointerDown={(e) => e.stopPropagation()}
              onMouseDown={(e) => e.stopPropagation()}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === 'Enter') {
                  e.target.blur();
                }
              }}
              placeholder="25.08"
              maxLength={5}
              className={`bg-sky-50 dark:bg-sky-950/60 hover:bg-sky-100 dark:hover:bg-sky-900/60 focus:bg-white dark:focus:bg-slate-800 border border-sky-200 dark:border-sky-800/80 focus:ring-1 focus:ring-sky-500 rounded px-0.5 text-center font-mono font-extrabold text-[11px] text-sky-800 dark:text-sky-300 outline-none w-12 cursor-text tracking-wide ${getChangedStyle('flight_date')}`}
              title={`Дата рейса (${timeMode})`}
            />
            <ChangeBadge change={unread.flight_date} onAcknowledge={() => onAcknowledgeField?.(flight.id, 'flight_date')} />
          </div>
        </div>
      </td>

      {/* 5. Номер ВС и Тип ВС */}
      <td className={`py-1 px-0.5 font-mono whitespace-nowrap text-center w-14 min-w-[54px] max-w-[58px] ${overdueBorderTopBottom}`}>
        <div className="flex flex-col items-center justify-center gap-0.5">
          <input
            type="text"
            value={flight.ac_num || ''}
            onChange={handleAcNumChange}
            onFocus={(e) => e.target.select()}
            onPointerDown={(e) => e.stopPropagation()}
            onMouseDown={(e) => e.stopPropagation()}
            onKeyDown={(e) => e.stopPropagation()}
            placeholder="73314"
            maxLength={5}
            className={`bg-transparent focus:bg-white dark:focus:bg-slate-800 focus:ring-1 focus:ring-sky-500 rounded px-0.5 py-0.5 w-14 text-center font-mono text-xs font-bold text-slate-900 dark:text-white outline-none cursor-text tracking-wider ${getChangedStyle('ac_num')}`}
            title="Бортовой номер ВС"
          />
          <ChangeBadge change={unread.ac_num} onAcknowledge={() => onAcknowledgeField?.(flight.id, 'ac_num')} />

          <div className="border-t border-slate-200 dark:border-slate-800 w-full pt-0.5 flex flex-col items-center justify-center">
            <input
              type="text"
              value={flight.ac_type || ''}
              onChange={(e) => handleCellChange('ac_type', normalizePlaneType(e.target.value))}
              onFocus={(e) => e.target.select()}
              onPointerDown={(e) => e.stopPropagation()}
              onMouseDown={(e) => e.stopPropagation()}
              onKeyDown={(e) => e.stopPropagation()}
              placeholder="—"
              maxLength={4}
              className={`bg-slate-100 dark:bg-slate-800/80 hover:bg-slate-200 dark:hover:bg-slate-700/80 focus:bg-white dark:focus:bg-slate-800 border border-slate-300 dark:border-slate-700 focus:ring-1 focus:ring-sky-500 rounded px-0.5 py-0 text-center font-mono font-bold text-[11px] text-slate-700 dark:text-slate-300 outline-none w-11 cursor-text tracking-wider shadow-inner ${getChangedStyle('ac_type')}`}
              title="Тип ВС"
            />
            <ChangeBadge change={unread.ac_type} onAcknowledge={() => onAcknowledgeField?.(flight.id, 'ac_type')} />
          </div>
        </div>
      </td>

      {/* 6. Компановка */}
      <td className={`py-1 px-0.5 font-mono text-xs text-slate-800 dark:text-slate-200 whitespace-nowrap text-center w-10 min-w-[38px] max-w-[42px] ${overdueBorderTopBottom}`}>
        <div className="flex flex-col items-center justify-center max-w-full">
          <input
            type="text"
            value={flight.ac_config || ''}
            onChange={handleAcConfigChange}
            onFocus={(e) => e.target.select()}
            onPointerDown={(e) => e.stopPropagation()}
            onMouseDown={(e) => e.stopPropagation()}
            onKeyDown={(e) => e.stopPropagation()}
            placeholder="189"
            maxLength={7}
            className={`bg-transparent focus:bg-white dark:focus:bg-slate-800 focus:ring-1 focus:ring-sky-500 rounded px-0.5 py-0.5 w-9 text-center font-mono text-xs font-bold text-slate-800 dark:text-slate-200 outline-none cursor-text ${getChangedStyle('ac_config')}`}
          />
          <ChangeBadge change={unread.ac_config} onAcknowledge={() => onAcknowledgeField?.(flight.id, 'ac_config')} />
        </div>
      </td>

      {/* 7. PAX */}
      <td className={`py-1 px-0.5 font-mono font-extrabold text-sm text-slate-950 dark:text-white whitespace-nowrap text-center w-11 min-w-[42px] max-w-[46px] ${overdueBorderTopBottom}`}>
        <div className="flex flex-col items-center justify-center max-w-full">
          <input
            type="text"
            value={flight.pax || ''}
            onChange={(e) => {
              const val = e.target.value.replace(/[^0-9/]/g, '').slice(0, 10);
              if (val.includes('/')) {
                const parts = val.split('/');
                const adt = parseInt(parts[0], 10) || 0;
                const ch = parseInt(parts[1], 10) || 0;
                const inf = parts.length > 2 ? (parseInt(parts[2], 10) || 0) : 0;
                const m = Math.ceil(adt / 2);
                const f = adt - m;
                onUpdateFlight?.(flight.id, {
                  pax: val,
                  pax_m: String(m),
                  pax_f: String(f),
                  pax_ch: String(ch),
                  pax_inf: String(inf)
                });
              } else {
                handleCellChange('pax', val);
              }
            }}
            onFocus={(e) => e.target.select()}
            onPointerDown={(e) => e.stopPropagation()}
            onMouseDown={(e) => e.stopPropagation()}
            onKeyDown={(e) => e.stopPropagation()}
            placeholder="0"
            maxLength={10}
            title={(() => {
              const ch = flight.pax_ch || (flight.pax?.includes('/') ? flight.pax.split('/')[1] : null) || (flight.notes?.match(/(\d+)\s*(?:рб|дети|дет|CHD|chd)/i)?.[1]) || '0';
              const inf = flight.pax_inf || (flight.pax?.includes('/') && flight.pax.split('/').length > 2 ? flight.pax.split('/')[2] : null) || (flight.notes?.match(/(\d+)\s*(?:рм|млад|INF|inf)/i)?.[1]) || '0';
              return `Пассажиры (PAX): ${flight.pax || 0} (РБ: ${ch}, РМ: ${inf})`;
            })()}
            className={`bg-transparent focus:bg-white dark:focus:bg-slate-800 focus:ring-1 focus:ring-sky-500 rounded px-0.5 py-0.5 w-11 text-center font-mono font-black text-sm text-slate-950 dark:text-white outline-none cursor-text ${
              getChangedStyle('pax')
            }`}
          />
          {(() => {
            const ch = flight.pax_ch || (flight.pax?.includes('/') ? flight.pax.split('/')[1] : null) || (flight.notes?.match(/(\d+)\s*(?:рб|дети|дет|CHD|chd)/i)?.[1]) || '';
            const inf = flight.pax_inf || (flight.pax?.includes('/') && flight.pax.split('/').length > 2 ? flight.pax.split('/')[2] : null) || (flight.notes?.match(/(\d+)\s*(?:рм|млад|INF|inf)/i)?.[1]) || '';
            const numCh = parseInt(ch, 10) || 0;
            const numInf = parseInt(inf, 10) || 0;
            const hasChOrInf = numCh > 0 || numInf > 0;

            if (!hasChOrInf) return null;

            return (
              <div className="flex flex-col items-center mt-0.5 gap-0.5">
                <span className="text-[8px] tracking-tight leading-none px-1 py-0.2 rounded text-sky-600 dark:text-sky-400 font-bold" title={`Дети: ${numCh} рб, Младенцы: ${numInf} рм`}>
                  {numCh > 0 ? `${numCh}рб` : ''}{numCh > 0 && numInf > 0 ? ' ' : ''}{numInf > 0 ? `${numInf}рм` : ''}
                </span>
              </div>
            );
          })()}
          <ChangeBadge change={unread.pax} onAcknowledge={() => onAcknowledgeField?.(flight.id, 'pax')} />
        </div>
      </td>

      {/* 8. Экипаж */}
      <td className={`py-1 px-0.5 font-mono text-xs text-slate-900 dark:text-slate-200 whitespace-nowrap text-center w-[72px] min-w-[68px] max-w-[76px] ${overdueBorderTopBottom}`}>
        <div className="flex flex-col items-center justify-center max-w-full">
          <input
            type="text"
            value={flight.crew || ''}
            onChange={(e) => handleCellChange('crew', formatValidCrew(e.target.value))}
            onFocus={(e) => e.target.select()}
            onPointerDown={(e) => e.stopPropagation()}
            onMouseDown={(e) => e.stopPropagation()}
            onKeyDown={(e) => e.stopPropagation()}
            placeholder="2/4/0/0"
            className={`bg-transparent focus:bg-white dark:focus:bg-slate-800 focus:ring-1 focus:ring-sky-500 rounded px-0.5 py-0.5 w-full text-center font-mono font-extrabold text-[11px] text-slate-900 dark:text-slate-100 outline-none cursor-text tracking-tight ${getChangedStyle('crew')}`}
          />
          <ChangeBadge change={unread.crew} onAcknowledge={() => onAcknowledgeField?.(flight.id, 'crew')} />
        </div>
      </td>

      {/* 9. ТОПЛИВО И ВЕСА */}
      <td className={`py-0.5 px-0.5 w-[174px] min-w-[174px] max-w-[174px] ${overdueBorderTopBottom}`}>
        <div className="flex items-center gap-1 w-full">
          <div className={`flex-1 min-w-0 border rounded-lg p-1 flex flex-col gap-1 shadow-sm transition-colors duration-150 ${
            flight.fuel_confirmed
              ? 'bg-emerald-50/90 dark:bg-emerald-950/40 border-emerald-500/80 dark:border-emerald-500/70'
              : 'bg-white dark:bg-slate-900/95 border-slate-300 dark:border-slate-700'
          }`}>
            <div className="grid grid-cols-3 gap-0.5 text-xs">
              <div>
                <span className={`text-[10px] font-extrabold block leading-none mb-0.5 ${
                  flight.fuel_confirmed ? 'text-emerald-800 dark:text-emerald-300' : 'text-sky-700 dark:text-sky-400'
                }`}>BLOCK</span>
                <input
                  type="text"
                  value={flight.fuel_block || ''}
                  onChange={(e) => handleCellChange('fuel_block', formatValidFuel(e.target.value))}
                  onFocus={(e) => e.target.select()}
                  onPointerDown={(e) => e.stopPropagation()}
                  onMouseDown={(e) => e.stopPropagation()}
                  onKeyDown={(e) => e.stopPropagation()}
                  placeholder="—"
                  maxLength={5}
                  className={`w-full border rounded px-0.5 py-0.5 font-mono text-xs font-extrabold text-center outline-none cursor-text ${
                    flight.fuel_confirmed
                      ? 'bg-emerald-100/50 dark:bg-emerald-900/40 border-emerald-300 dark:border-emerald-700/60 text-emerald-900 dark:text-emerald-100 focus:bg-white'
                      : 'bg-slate-50 dark:bg-slate-800 border-slate-300 dark:border-slate-700 text-sky-800 dark:text-sky-200 focus:border-sky-500 focus:bg-white'
                  }`}
                />
              </div>
              <div>
                <span className={`text-[10px] font-bold block leading-none mb-0.5 ${
                  flight.fuel_confirmed ? 'text-emerald-700 dark:text-emerald-400' : 'text-slate-600 dark:text-slate-400'
                }`}>TRIP</span>
                <input
                  type="text"
                  value={flight.fuel_trip || ''}
                  onChange={(e) => handleCellChange('fuel_trip', formatValidFuel(e.target.value))}
                  onFocus={(e) => e.target.select()}
                  onPointerDown={(e) => e.stopPropagation()}
                  onMouseDown={(e) => e.stopPropagation()}
                  onKeyDown={(e) => e.stopPropagation()}
                  placeholder="—"
                  maxLength={5}
                  className={`w-full border rounded px-0.5 py-0.5 font-mono text-xs font-bold text-center outline-none cursor-text ${
                    flight.fuel_confirmed
                      ? 'bg-emerald-100/50 dark:bg-emerald-900/40 border-emerald-300 dark:border-emerald-700/60 text-emerald-900 dark:text-emerald-100 focus:bg-white'
                      : 'bg-slate-50 dark:bg-slate-800 border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 focus:border-sky-500 focus:bg-white'
                  }`}
                />
              </div>
              <div>
                <span className={`text-[10px] font-bold block leading-none mb-0.5 ${
                  flight.fuel_confirmed ? 'text-emerald-700 dark:text-emerald-400' : 'text-slate-600 dark:text-slate-400'
                }`}>TAXI</span>
                <input
                  type="text"
                  value={flight.fuel_taxi || ''}
                  onChange={(e) => handleCellChange('fuel_taxi', formatValidFuel(e.target.value))}
                  onFocus={(e) => e.target.select()}
                  onPointerDown={(e) => e.stopPropagation()}
                  onMouseDown={(e) => e.stopPropagation()}
                  onKeyDown={(e) => e.stopPropagation()}
                  placeholder="—"
                  maxLength={5}
                  className={`w-full border rounded px-0.5 py-0.5 font-mono text-xs font-bold text-center outline-none cursor-text ${
                    flight.fuel_confirmed
                      ? 'bg-emerald-100/50 dark:bg-emerald-900/40 border-emerald-300 dark:border-emerald-700/60 text-emerald-900 dark:text-emerald-100 focus:bg-white'
                      : 'bg-slate-50 dark:bg-slate-800 border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 focus:border-sky-500 focus:bg-white'
                  }`}
                />
              </div>
            </div>

            <div className={`grid grid-cols-[1.15fr_1.15fr_0.7fr] gap-0.5 text-xs pt-0.5 border-t items-center ${
              flight.fuel_confirmed ? 'border-emerald-200 dark:border-emerald-800/60' : 'border-slate-200 dark:border-slate-800'
            }`}>
              <div>
                <span className={`text-[10px] font-extrabold block leading-none mb-0.5 ${
                  flight.fuel_confirmed ? 'text-emerald-800 dark:text-emerald-300' : 'text-indigo-700 dark:text-indigo-400'
                }`}>DOW</span>
                <input
                  type="text"
                  value={flight.dow || ''}
                  onChange={(e) => handleCellChange('dow', formatValidDow(e.target.value))}
                  onFocus={(e) => e.target.select()}
                  onPointerDown={(e) => e.stopPropagation()}
                  onMouseDown={(e) => e.stopPropagation()}
                  onKeyDown={(e) => e.stopPropagation()}
                  placeholder="—"
                  maxLength={6}
                  className={`w-full border rounded px-0.5 py-0.5 font-mono text-[11px] font-extrabold text-center outline-none cursor-text tracking-tight ${
                    flight.fuel_confirmed
                      ? 'bg-emerald-100/50 dark:bg-emerald-900/40 border-emerald-300 dark:border-emerald-700/60 text-emerald-900 dark:text-emerald-100 focus:bg-white'
                      : 'bg-slate-50 dark:bg-slate-800 border-slate-300 dark:border-slate-700 text-indigo-800 dark:text-indigo-200 focus:border-indigo-500 focus:bg-white'
                  }`}
                />
              </div>
              <div>
                <span className={`text-[10px] font-extrabold block leading-none mb-0.5 ${
                  flight.fuel_confirmed ? 'text-emerald-800 dark:text-emerald-300' : 'text-indigo-700 dark:text-indigo-400'
                }`}>DOI</span>
                <input
                  type="text"
                  value={flight.doi || ''}
                  onChange={(e) => handleCellChange('doi', formatValidDoi(e.target.value))}
                  onFocus={(e) => e.target.select()}
                  onPointerDown={(e) => e.stopPropagation()}
                  onMouseDown={(e) => e.stopPropagation()}
                  onKeyDown={(e) => e.stopPropagation()}
                  placeholder="—"
                  maxLength={6}
                  className={`w-full border rounded px-0.5 py-0.5 font-mono text-[11px] font-extrabold text-center outline-none cursor-text tracking-tight ${
                    flight.fuel_confirmed
                      ? 'bg-emerald-100/50 dark:bg-emerald-900/40 border-emerald-300 dark:border-emerald-700/60 text-emerald-900 dark:text-emerald-100 focus:bg-white'
                      : 'bg-slate-50 dark:bg-slate-800 border-slate-300 dark:border-slate-700 text-indigo-800 dark:text-indigo-200 focus:border-indigo-500 focus:bg-white'
                  }`}
                />
              </div>
              <div>
                <span className={`text-[10px] font-extrabold block leading-none mb-0.5 ${
                  flight.fuel_confirmed ? 'text-emerald-800 dark:text-emerald-300' : 'text-amber-700 dark:text-amber-400'
                }`}>КУХНЯ</span>
                <select
                  value={flight.galley || 'D'}
                  onChange={(e) => handleCellChange('galley', e.target.value)}
                  onPointerDown={(e) => e.stopPropagation()}
                  onMouseDown={(e) => e.stopPropagation()}
                  onKeyDown={(e) => e.stopPropagation()}
                  className={`w-full border rounded px-0.5 py-0.5 font-mono text-xs text-center font-extrabold outline-none cursor-pointer ${
                    flight.fuel_confirmed
                      ? 'bg-emerald-100/50 dark:bg-emerald-900/40 border-emerald-300 dark:border-emerald-700/60 text-emerald-900 dark:text-emerald-100 focus:border-emerald-500'
                      : 'bg-slate-50 dark:bg-slate-800 border-slate-300 dark:border-slate-700 text-amber-800 dark:text-amber-300 focus:border-amber-500'
                  }`}
                >
                  <option value="">—</option>
                  <option value="A">A</option>
                  <option value="B">B</option>
                  <option value="D">D</option>
                  <option value="F">F</option>
                  <option value="E">E</option>
                  <option value="G">G</option>
                  <option value="K">K</option>
                </select>
              </div>
            </div>
          </div>

          {/* Чекбокс подтверждения окончательного топлива */}
          <button
            type="button"
            onClick={() => handleCellChange('fuel_confirmed', !flight.fuel_confirmed)}
            onPointerDown={(e) => e.stopPropagation()}
            onMouseDown={(e) => e.stopPropagation()}
            title={flight.fuel_confirmed ? "Топливо подтверждено (окончательное)" : "Подтвердить окончательное топливо"}
            className={`w-5 h-5 rounded flex items-center justify-center transition-all cursor-pointer border shrink-0 ${
              flight.fuel_confirmed
                ? 'bg-emerald-600 hover:bg-emerald-700 border-emerald-600 text-white shadow-sm ring-1 ring-emerald-400'
                : 'bg-white hover:bg-slate-100 dark:bg-slate-800 dark:hover:bg-slate-700 border-slate-300 dark:border-slate-600 text-transparent'
            }`}
          >
            <svg className={`w-3.5 h-3.5 ${flight.fuel_confirmed ? 'opacity-100 text-white' : 'opacity-0'}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3.5}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
            </svg>
          </button>
        </div>
      </td>

      {/* 10. MTOW */}
      <td className={`py-1 px-0.5 text-center w-14 min-w-[54px] max-w-[58px] ${overdueBorderTopBottom}`}>
        <input
          type="text"
          value={flight.mtow || (!flight.mtow_manual && flight.ac_num ? getAircraftMtow(flight.ac_num) : '')}
          onChange={(e) => {
            const val = formatValidMtow(e.target.value);
            onUpdateFlight(flight.id, {
              mtow: val,
              mtow_manual: val !== ''
            });
          }}
          onFocus={(e) => e.target.select()}
          onPointerDown={(e) => e.stopPropagation()}
          onMouseDown={(e) => e.stopPropagation()}
          onKeyDown={(e) => e.stopPropagation()}
          placeholder="MTOW"
          maxLength={6}
          className={`w-full bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-750 focus:bg-white dark:focus:bg-slate-900 border ${
            flight.mtow_manual 
              ? 'border-amber-500/80 dark:border-amber-500/80 font-black text-amber-900 dark:text-amber-200' 
              : 'border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-200'
          } focus:border-sky-500 rounded px-0.5 py-0.5 text-center font-mono text-[11px] font-extrabold tracking-tight placeholder:text-[9px] placeholder:text-slate-400 dark:placeholder:text-slate-500 outline-none cursor-text`}
          title={flight.mtow_manual ? 'MTOW (установлен вручную диспетчером)' : 'MTOW (автоматически из базы флота)'}
        />
      </td>
      {/* 11. LIR */}
      <td className={`py-1 px-0.5 text-center whitespace-nowrap w-11 min-w-[42px] max-w-[46px] ${overdueBorderTopBottom}`}>
        <button
          type="button"
          onClick={handleToggleLir}
          onKeyDown={(e) => handleCheckboxKeyDown(e, handleToggleLir)}
          onPointerDown={(e) => e.stopPropagation()}
          onMouseDown={(e) => e.stopPropagation()}
          tabIndex={0}
          className={`flex items-center justify-center gap-0.5 px-1 py-1 rounded border text-[11px] font-extrabold transition-all focus:outline-none focus:ring-1 focus:ring-indigo-400 shadow-sm w-full ${
            flight.lir_sent
              ? 'bg-indigo-600 text-white border-indigo-700 dark:bg-indigo-500/30 dark:text-indigo-200 dark:border-indigo-400'
              : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700 hover:border-slate-400'
          }`}
          title="LIR"
        >
          <div className={`w-3.5 h-3.5 rounded flex items-center justify-center border ${
            flight.lir_sent ? 'bg-white text-indigo-700 border-white' : 'border-slate-400 dark:border-slate-500'
          }`}>
            {flight.lir_sent && <Check className="w-2.5 h-2.5 stroke-[3]" />}
          </div>
          <span>LIR</span>
        </button>
      </td>

      {/* 12. Груз */}
      <td className={`py-1 px-0.5 text-center w-[120px] min-w-[110px] max-w-[135px] ${overdueBorderTopBottom}`}>
        <div className="flex flex-col items-center justify-center">
          <textarea
            rows={2}
            value={flight.cargo || ''}
            onChange={(e) => handleCellChange('cargo', e.target.value)}
            onPointerDown={(e) => e.stopPropagation()}
            onMouseDown={(e) => e.stopPropagation()}
            onKeyDown={(e) => e.stopPropagation()}
            placeholder="Груз..."
            title={flight.cargo || ''}
            className={`w-full resize-none overflow-hidden hover:overflow-y-auto focus:overflow-y-auto leading-tight bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-750 focus:bg-white dark:focus:bg-slate-900 border border-slate-300 dark:border-slate-700 focus:border-sky-500 rounded px-0.5 py-0.5 text-center outline-none cursor-text transition-all shadow-sm break-words [word-break:break-word] ${
              (flight.cargo || '').length > 15
                ? 'text-[11px] leading-[1.2] font-mono font-semibold tracking-tight'
                : 'text-xs font-medium'
            } text-slate-900 dark:text-slate-200 ${getChangedStyle('cargo')}`}
          />
          <ChangeBadge change={unread.cargo} onAcknowledge={() => onAcknowledgeField?.(flight.id, 'cargo')} />
        </div>
      </td>

      {/* 13. Почта */}
      <td className={`py-1 px-0.5 text-center w-12 min-w-[46px] max-w-[50px] ${overdueBorderTopBottom}`}>
        <div className="flex flex-col items-center justify-center max-w-[48px] mx-auto">
          <textarea
            rows={2}
            value={flight.mail || ''}
            onChange={(e) => handleCellChange('mail', e.target.value)}
            onPointerDown={(e) => e.stopPropagation()}
            onMouseDown={(e) => e.stopPropagation()}
            onKeyDown={(e) => e.stopPropagation()}
            placeholder="Почта"
            title={flight.mail || ''}
            className={`w-full resize-none overflow-hidden hover:overflow-y-auto focus:overflow-y-auto leading-tight bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-750 focus:bg-white dark:focus:bg-slate-900 border border-slate-300 dark:border-slate-700 focus:border-sky-500 rounded px-0.5 py-0.5 text-center outline-none cursor-text transition-all shadow-sm break-words [word-break:break-word] ${
              (flight.mail || '').length > 8
                ? 'text-[10px] leading-[1.2] font-mono font-semibold tracking-tight'
                : 'text-xs font-medium'
            } text-slate-900 dark:text-slate-200 ${getChangedStyle('mail')}`}
          />
          <ChangeBadge change={unread.mail} onAcknowledge={() => onAcknowledgeField?.(flight.id, 'mail')} />
        </div>
      </td>

      {/* 14. Багаж */}
      <td className={`py-1 px-0.5 w-16 min-w-[60px] max-w-[70px] ${overdueBorderTopBottom}`}>
        <textarea
          rows={2}
          value={flight.baggage || ''}
          onChange={(e) => handleCellChange('baggage', e.target.value)}
          onPointerDown={(e) => e.stopPropagation()}
          onMouseDown={(e) => e.stopPropagation()}
          onKeyDown={(e) => e.stopPropagation()}
          placeholder="Багаж..."
          title={flight.baggage || ''}
          className="w-full resize-none overflow-hidden hover:overflow-y-auto focus:overflow-y-auto leading-tight bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-750 focus:bg-white dark:focus:bg-slate-900 border border-slate-300 dark:border-slate-700 focus:border-sky-500 rounded px-0.5 py-0.5 text-xs font-medium text-slate-900 dark:text-slate-200 outline-none cursor-text transition-all shadow-sm"
        />
      </td>

      {/* 15. СЗВ */}
      <td className={`py-1 px-0.5 text-center whitespace-nowrap w-12 min-w-[48px] max-w-[52px] ${overdueBorderTopBottom}`}>
        <button
          type="button"
          onClick={handleToggleSzv}
          onKeyDown={(e) => handleCheckboxKeyDown(e, handleToggleSzv)}
          onPointerDown={(e) => e.stopPropagation()}
          onMouseDown={(e) => e.stopPropagation()}
          tabIndex={0}
          className={`flex items-center justify-center gap-0.5 px-1 py-1 rounded border text-[11px] font-extrabold transition-all focus:outline-none focus:ring-1 focus:ring-amber-400 shadow-sm w-full ${
            flight.szv_sent
              ? 'bg-amber-600 text-white border-amber-700 dark:bg-amber-500/30 dark:text-amber-200 dark:border-amber-400'
              : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700 hover:border-slate-400'
          }`}
          title="СЗВ"
        >
          <div className={`w-3.5 h-3.5 rounded flex items-center justify-center border ${
            flight.szv_sent ? 'bg-white text-amber-700 border-white' : 'border-slate-400 dark:border-slate-500'
          }`}>
            {flight.szv_sent && <Check className="w-2.5 h-2.5 stroke-[3]" />}
          </div>
          <span>СЗВ</span>
        </button>
      </td>

      {/* 16. ЛДМ */}
      <td className={`py-1 px-0.5 text-center whitespace-nowrap w-12 min-w-[48px] max-w-[52px] ${overdueBorderTopBottom}`}>
        <button
          type="button"
          onClick={handleToggleLdm}
          onKeyDown={(e) => handleCheckboxKeyDown(e, handleToggleLdm)}
          onPointerDown={(e) => e.stopPropagation()}
          onMouseDown={(e) => e.stopPropagation()}
          tabIndex={0}
          className={`flex items-center justify-center gap-0.5 px-1 py-1 rounded border text-[11px] font-extrabold transition-all focus:outline-none focus:ring-1 focus:ring-emerald-400 shadow-sm w-full ${
            flight.ldm_sent
              ? 'bg-emerald-600 text-white border-emerald-700 dark:bg-emerald-500/30 dark:text-emerald-200 dark:border-emerald-400'
              : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700 hover:border-slate-400'
          }`}
          title="LDM"
        >
          <div className={`w-3.5 h-3.5 rounded flex items-center justify-center border ${
            flight.ldm_sent ? 'bg-white text-emerald-700 border-white' : 'border-slate-400 dark:border-slate-500'
          }`}>
            {flight.ldm_sent && <Check className="w-2.5 h-2.5 stroke-[3]" />}
          </div>
          <span>LDM</span>
        </button>
      </td>

      {/* 17. ВРЕМЕНА В ASTRA (Строго для рейсов вылетающих из REN Оренбург) */}
      <td className={`py-1 px-0.5 text-center whitespace-nowrap w-12 min-w-[48px] max-w-[52px] ${overdueBorderTopBottom}`}>
        {isRen ? (
          <button
            type="button"
            onClick={handleToggleAstraTimes}
            onKeyDown={(e) => handleCheckboxKeyDown(e, handleToggleAstraTimes)}
            onPointerDown={(e) => e.stopPropagation()}
            onMouseDown={(e) => e.stopPropagation()}
            tabIndex={0}
            className={`flex items-center justify-center gap-0.5 px-0.5 py-1 rounded border text-[10px] font-extrabold transition-all focus:outline-none focus:ring-1 focus:ring-teal-400 shadow-sm w-full ${
              flight.astra_times_sent
                ? 'bg-teal-600 text-white border-teal-700 dark:bg-teal-500/30 dark:text-teal-200 dark:border-teal-400'
                : 'bg-teal-50 dark:bg-teal-950/40 text-teal-800 dark:text-teal-300 border-teal-400/60 dark:border-teal-600/50 hover:bg-teal-100/70 hover:border-teal-500'
            }`}
            title="Для рейса из Оренбурга (REN) необходимо вручную проставить время движения и взлёта в Astra!"
          >
            <div className={`w-3.5 h-3.5 rounded flex items-center justify-center border shrink-0 ${
              flight.astra_times_sent ? 'bg-white text-teal-700 border-white' : 'border-teal-500 dark:border-teal-400 bg-white dark:bg-slate-900'
            }`}>
              {flight.astra_times_sent && <Check className="w-2.5 h-2.5 stroke-[3]" />}
            </div>
            <span className="truncate tracking-tighter">Врем.</span>
          </button>
        ) : (
          <span className="text-slate-300 dark:text-slate-700 font-mono text-xs select-none">—</span>
        )}
      </td>

      {/* 18. СТАТУС РЕЙСА */}
      <td className={`py-1 px-0.5 text-center whitespace-nowrap w-[100px] min-w-[96px] max-w-[104px] ${overdueBorderTopBottom}`}>
        <select
          value={currentStatus}
          onChange={handleStatusSelectChange}
          onPointerDown={(e) => e.stopPropagation()}
          onMouseDown={(e) => e.stopPropagation()}
          className={`text-[10.5px] font-bold rounded px-1 py-1 pr-1 border focus:outline-none cursor-pointer shadow-sm w-full leading-tight tracking-tight ${statusBadgeStyle[currentStatus] || statusBadgeStyle.pending}`}
        >
          <option value="pending" className="bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-300">⚪ Ожидание</option>
          <option value="prepared" className="bg-white dark:bg-slate-900 text-sky-700 dark:text-sky-300">🔵 Подготовлен</option>
          <option value="lir_sent" className="bg-white dark:bg-slate-900 text-indigo-700 dark:text-indigo-300">🟣 LIR отправлен</option>
          <option value="released" className="bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-300">🟢 Выпущен</option>
          <option value="closed" className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-300">⚫ Закрыт</option>
        </select>
      </td>

      {/* 19. Примечания */}
      <td className={`py-1 px-0.5 w-[95px] min-w-[90px] max-w-[105px] overflow-hidden ${overdueBorderTopBottom}`}>
        <textarea
          rows={2}
          value={flight.notes || ''}
          onChange={(e) => handleCellChange('notes', e.target.value)}
          onPointerDown={(e) => e.stopPropagation()}
          onMouseDown={(e) => e.stopPropagation()}
          onKeyDown={(e) => e.stopPropagation()}
          placeholder="Заметка..."
          title={flight.notes || ''}
          className="w-full resize-none overflow-hidden hover:overflow-y-auto focus:overflow-y-auto leading-tight bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-750 focus:bg-white dark:focus:bg-slate-900 border border-slate-300 dark:border-slate-700 focus:border-sky-500 rounded px-1 py-0.5 text-xs font-medium text-slate-900 dark:text-slate-200 placeholder:text-slate-400 dark:placeholder:text-slate-600 outline-none cursor-text transition-all shadow-sm block"
        />
      </td>

      {/* 20. Действия */}
      <td className={`py-1 px-1 pr-2 text-center whitespace-nowrap no-print rounded-r-2xl w-[120px] min-w-[115px] max-w-[125px] ${
        isOverdue ? 'border-r-2 border-r-rose-500 border-t-2 border-b-2 border-rose-500' : 'border-r border-t border-b border-slate-200/80 dark:border-slate-800/80'
      }`}>
        <div className="flex items-center justify-center gap-1 w-full">
          {hasUnreadChanges && (
            <button
              type="button"
              onClick={(e) => { e.stopPropagation(); onAcknowledgeFlight?.(flight.id); }}
              onPointerDown={(e) => e.stopPropagation()}
              onMouseDown={(e) => e.stopPropagation()}
              className="flex items-center justify-center gap-0.5 bg-amber-100 hover:bg-amber-200 dark:bg-amber-950/90 dark:hover:bg-amber-900 text-amber-950 dark:text-amber-200 border border-amber-400 dark:border-amber-500/80 text-[8px] font-black px-1 py-0.5 rounded shadow-xs transition-all active:scale-95 shrink-0 cursor-pointer"
              title="Подтвердить ознакомление со всеми изменениями в этом рейсе"
            >
              <Check className="w-2 h-2 stroke-[3] text-amber-700 dark:text-amber-400" />
              <span>✓{unreadCount > 0 ? ` (${unreadCount})` : ''}</span>
            </button>
          )}

          <div className="flex items-center justify-center gap-1 opacity-80 group-hover:opacity-100 transition-opacity shrink-0">
            <button
              type="button"
              onClick={(e) => { e.stopPropagation(); onOpenHistory?.(flight); }}
              onPointerDown={(e) => e.stopPropagation()}
              onMouseDown={(e) => e.stopPropagation()}
              className="p-1.5 text-slate-500 hover:text-sky-600 dark:hover:text-sky-300 rounded-lg hover:bg-sky-100 dark:hover:bg-slate-800 transition-colors shrink-0 cursor-pointer"
              title="История изменений рейса (Flight Audit Trail)"
            >
              <History className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={(e) => { e.stopPropagation(); onDeleteFlight(flight.id); }}
              onPointerDown={(e) => e.stopPropagation()}
              onMouseDown={(e) => e.stopPropagation()}
              className="p-1.5 text-rose-500 hover:text-rose-700 dark:hover:text-rose-300 rounded-lg hover:bg-rose-100 dark:hover:bg-rose-950/50 transition-colors shrink-0 cursor-pointer"
              title="Удалить рейс"
            >
              <Trash2 className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400" />
            </button>
          </div>
        </div>
      </td>
    </tr>
  );
}

function areFlightRowsEqual(prevProps, nextProps) {
  if (prevProps.flight !== nextProps.flight) return false;
  if (prevProps.index !== nextProps.index) return false;
  if (prevProps.timeMode !== nextProps.timeMode) return false;
  return true;
}

export default React.memo(FlightRow, areFlightRowsEqual);
