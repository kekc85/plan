import React, { useState, useEffect, useCallback, useRef } from 'react';
import Header from './components/Header';
import Footer from './components/Footer';
import SummaryStats from './components/SummaryStats';
import ShiftTable from './components/ShiftTable';
import NewFlightModal from './components/NewFlightModal';
import AviaBitFetchModal from './components/AviaBitFetchModal';
import LoginModal from './components/LoginModal';
import AdminModal from './components/AdminModal';
import HandoverModal from './components/HandoverModal';
import HandoverNotesModal from './components/HandoverNotesModal';
import DownloadManualModal from './components/DownloadManualModal';
import DepartureAirportsModal from './components/DepartureAirportsModal';
import FlightHistoryModal from './components/FlightHistoryModal';
import { INITIAL_FLIGHTS } from './utils/mockData';
import { exportShiftToExcel } from './utils/excelExport';
import { parseExcelToFlights } from './utils/excelImport';
import { 
  playReleaseAlertSound, 
  initAudioUnlock, 
  requestNotificationPermission, 
  showFlightReleaseNotification 
} from './utils/audioAlert';
import { 
  sortFlightsChronologically, 
  isFlightReleaseOverdue, 
  isFlightInAlertWindow, 
  isRenDeparture,
  normalizePlaneType,
  detectPlaneType
} from './utils/validators';
import { shiftTimeByHours } from './utils/timeZoneUtils';
import { 
  getStoredUser, 
  authGetMe, 
  authLogout, 
  fetchShiftVersion,
  fetchCurrentShift, 
  saveShift, 
  smartMergeSchedules,
  fetchDepartureAirports,
  fetchAviaBitSchedule
} from './utils/api';
import {
  smartMergeWithDelta,
  syncAeroBagFlightTimes,
  getFlightKey,
  getFlightKeyVariants,
  getDeletionKeyVariants,
  acknowledgeFieldChange,
  acknowledgeFlightChanges,
  acknowledgeAllChanges,
  countUnreadChanges,
  getSafeUnreadChanges
} from './utils/deltaSync';
import { refreshFleetWbFromServer } from './utils/fleetWbLookup';
import { Bell, CheckCircle2, X, Volume2, MessageSquare } from 'lucide-react';

const STORAGE_KEY = 'aeroplan_shift_journal_active';

// Безопасное чтение из LocalStorage с автоматической миграцией с предыдущих версий ключей
function getStoredWithMigration(subKey, fallback = null) {
  const currentKey = `${STORAGE_KEY}_${subKey}`;
  const val = localStorage.getItem(currentKey);
  if (val !== null) return val;
  const legacyKeys = [
    `aviabit_shift_journal_v4_${subKey}`,
    `aviabit_shift_journal_v3_${subKey}`,
    `aviabit_shift_journal_v2_${subKey}`,
    `aviabit_shift_journal_${subKey}`
  ];
  for (const lk of legacyKeys) {
    const legacyVal = localStorage.getItem(lk);
    if (legacyVal !== null) {
      try {
        localStorage.setItem(currentKey, legacyVal);
      } catch (e) {}
      return legacyVal;
    }
  }
  return fallback;
}

function normalizeFlight(f) {
  if (!f) return f;
  let status = f.status || 'pending';
  if (status === 'in_progress') status = 'pending';

  const isRen = isRenDeparture(f);

  const lir_sent = f.lir_sent === true || f.lir_sent === 1 || f.lir_sent === '1' || f.lir_sent === 'true';
  const szv_sent = f.szv_sent === true || f.szv_sent === 1 || f.szv_sent === '1' || f.szv_sent === 'true';
  const ldm_sent = f.ldm_sent === true || f.ldm_sent === 1 || f.ldm_sent === '1' || f.ldm_sent === 'true';
  const ldm_auto_applied = f.ldm_auto_applied === true || f.ldm_auto_applied === 1 || f.ldm_auto_applied === '1' || f.ldm_auto_applied === 'true';
  const astra_times_sent = isRen && (f.astra_times_sent === true || f.astra_times_sent === 1 || f.astra_times_sent === '1' || f.astra_times_sent === 'true');
  const crew_manual = f.crew_manual === true || f.crew_manual === 1 || f.crew_manual === '1' || f.crew_manual === 'true';

  if (astra_times_sent && isRen) {
    status = 'closed';
  } else if (ldm_sent && !isRen) {
    status = 'closed';
  } else if (szv_sent) {
    status = 'released';
  } else if (lir_sent) {
    if (status !== 'released' && status !== 'closed') {
      status = 'lir_sent';
    }
  }

  // Интеллектуальное определение типа ВС (332, 333, 321, 772, 739, 738, 190)
  const ac_type = f.ac_type ? normalizePlaneType(f.ac_type) : detectPlaneType(f);

  let pax_ch = (f.pax_ch !== undefined && f.pax_ch !== null && f.pax_ch !== '')
    ? String(f.pax_ch)
    : (f.pax && typeof f.pax === 'string' && f.pax.includes('/') ? (f.pax.split('/')[1]?.trim() || '0') : (f.notes?.match(/(\d+)\s*(?:рб|дети|дет|chd)/i)?.[1] || '0'));
  let pax_inf = (f.pax_inf !== undefined && f.pax_inf !== null && f.pax_inf !== '')
    ? String(f.pax_inf)
    : (f.pax && typeof f.pax === 'string' && f.pax.includes('/') && f.pax.split('/').length > 2 ? (f.pax.split('/')[2]?.trim() || '0') : (f.notes?.match(/(\d+)\s*(?:рм|млад|inf)/i)?.[1] || '0'));

  const unread_changes = getSafeUnreadChanges(f);
  const hasUnread = Object.keys(unread_changes).length > 0;

  const flight = f.flight || f.flight_no || f.flight_number || '';
  const id = f.id || `fl_${flight}_${f.flight_date || ''}_${(f.time || '').replace(':', '')}_${Math.random().toString(36).substr(2, 6)}`;

  return { 
    ...f, 
    id,
    flight,
    status, 
    lir_sent,
    szv_sent,
    ldm_sent,
    ldm_auto_applied,
    astra_times_sent, 
    crew_manual,
    ac_type,
    pax_ch: (pax_ch !== undefined && pax_ch !== null && pax_ch !== '') ? String(pax_ch) : '0',
    pax_inf: (pax_inf !== undefined && pax_inf !== null && pax_inf !== '') ? String(pax_inf) : '0',
    unread_changes: hasUnread ? unread_changes : undefined,
    is_new_flight: hasUnread ? !!f.is_new_flight : false
  };
}

// Единый детерминированный хэш состояния смены для фоновой синхронизации между вкладками/ПК
function buildShiftSyncHash(info, list = []) {
  return JSON.stringify({
    s: info || null,
    f: (Array.isArray(list) ? list : []).map(f => ({
      id: f.id,
      status: f.status,
      time: f.time,
      fuel: f.fuel_block,
      notes: f.notes,
      ac: f.ac_num,
      pax: f.pax,
      pax_ch: String(f.pax_ch ?? '0'),
      pax_inf: String(f.pax_inf ?? '0'),
      lir: Boolean(f.lir_sent),
      szv: Boolean(f.szv_sent),
      ldm: Boolean(f.ldm_sent),
      ldm_auto: Boolean(f.ldm_auto_applied),
      unread: f.unread_changes
    }))
  });
}

export default function App() {
  const [isDark, setIsDark] = useState(() => {
    const savedTheme = getStoredWithMigration('theme');
    if (savedTheme !== null) {
      return savedTheme === 'dark';
    }
    return false; // По умолчанию светлая тема
  });
  const [searchQuery, setSearchQuery] = useState('');
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [isAviaBitModalOpen, setIsAviaBitModalOpen] = useState(false);
  const [isAirportsModalOpen, setIsAirportsModalOpen] = useState(false);
  const [isLoginModalOpen, setIsLoginModalOpen] = useState(false);
  const [isAdminModalOpen, setIsAdminModalOpen] = useState(false);
  const [isHandoverModalOpen, setIsHandoverModalOpen] = useState(false);
  const [isManualModalOpen, setIsManualModalOpen] = useState(false);
  const [isHistoryModalOpen, setIsHistoryModalOpen] = useState(false);
  const [selectedHistoryFlight, setSelectedHistoryFlight] = useState(null);
  const [isHandoverNotesModalOpen, setIsHandoverNotesModalOpen] = useState(false);
  const [isHandoverNotesDismissed, setIsHandoverNotesDismissed] = useState(() => {
    const saved = getStoredWithMigration('dismissed_handover_note');
    return !!saved;
  });
  const [isMobileMenuCollapsed, setIsMobileMenuCollapsed] = useState(false);

  const [departureAirports, setDepartureAirports] = useState(() => {
    try {
      const saved = localStorage.getItem('aeroplan_departure_airports');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch (e) {}
    return [];
  });

  const [currentUser, setCurrentUser] = useState(() => getStoredUser());
  const currentUserRef = React.useRef(currentUser);
  currentUserRef.current = currentUser;
  const [lastSaved, setLastSaved] = useState('');

  // Глобальный режим времени: 'MSK' (UTC+3) или 'UTC' (ZULU)
  const [timeMode, setTimeMode] = useState(() => {
    try {
      return localStorage.getItem('aeroplan_time_mode') || 'MSK';
    } catch (e) {
      return 'MSK';
    }
  });

  const handleTimeModeChange = (mode) => {
    setTimeMode(mode);
    try {
      localStorage.setItem('aeroplan_time_mode', mode);
    } catch (e) {}
  };

  // Состояние умной авто-подкачки AviaBit (Smart Delta Polling)
  const [autoSyncEnabled, setAutoSyncEnabled] = useState(() => {
    const saved = getStoredWithMigration('auto_sync_enabled');
    return saved !== null ? saved === 'true' : true;
  });
  const [autoSyncInterval, setAutoSyncInterval] = useState(() => {
    const saved = getStoredWithMigration('auto_sync_interval');
    return saved ? Number(saved) : 10;
  });
  const [isSyncing, setIsSyncing] = useState(false);
  const [lastSyncTime, setLastSyncTime] = useState('');
  const lastSyncTimestampRef = React.useRef(Date.now());
  const triggerAutoSyncRef = React.useRef();
  const isSyncingRef = React.useRef(false);
  const [changeToast, setChangeToast] = useState(null);

  const [activeAlert, setActiveAlert] = useState(null);
  const [dismissedAlerts, setDismissedAlerts] = useState(() => {
    try {
      const saved = sessionStorage.getItem(`${STORAGE_KEY}_dismissed_alerts`);
      return saved ? JSON.parse(saved) : {};
    } catch (e) {
      return {};
    }
  });
  const playedAlertsRef = React.useRef({});
  // Хранилище отложенных на 5 минут оповещений (flightId -> timestamp)
  const snoozedAlertsRef = React.useRef({});

  // Разблокировка Web Audio и запрос разрешений на системные уведомления Windows на первый клик пользователя
  useEffect(() => {
    initAudioUnlock();

    const askNotificationPerm = () => {
      requestNotificationPermission();
      window.removeEventListener('click', askNotificationPerm);
      window.removeEventListener('keydown', askNotificationPerm);
    };
    window.addEventListener('click', askNotificationPerm, { once: true });
    window.addEventListener('keydown', askNotificationPerm, { once: true });
    return () => {
      window.removeEventListener('click', askNotificationPerm);
      window.removeEventListener('keydown', askNotificationPerm);
    };
  }, []);

  // Мигание заголовка окна / вкладки на панели задач Windows при наступлении времени выпуска рейса
  useEffect(() => {
    if (!activeAlert) {
      document.title = 'AeroPlan W&B - Журнал суточного плана';
      return;
    }

    let isFlipped = false;
    const flightNum = activeAlert.flight || 'Рейс';
    const interval = setInterval(() => {
      isFlipped = !isFlipped;
      document.title = isFlipped ? `🔔 ВЫПУСК: ${flightNum}!` : `⚠️ ПОРА ВЫПУСКАТЬ ДОКУМЕНТЫ`;
    }, 1200);

    return () => {
      clearInterval(interval);
      document.title = 'AeroPlan W&B - Журнал суточного плана';
    };
  }, [activeAlert]);

  const isInitialServerSyncCompletedRef = React.useRef(false);
  const hasUserModifiedRef = React.useRef(false);
  const isSavingToServerRef = React.useRef(false);
  const lastServerDataHashRef = React.useRef('');
  const lastServerVersionRef = React.useRef('');
  const autoSaveTimerRef = React.useRef(null);
  // Режим активности окна: 'focused' | 'visible' | 'hidden'
  // focused  — браузер в фокусе (пользователь работает в программе)
  // visible  — вкладка видна, но фокус в другой программе (Excel, 1С на другом мониторе)
  // hidden   — вкладка полностью скрыта (другая вкладка браузера или окно свёрнуто)
  const windowModeRef = React.useRef(
    document.hidden ? 'hidden' : (document.hasFocus() ? 'focused' : 'visible')
  );

  // Shift metadata (интервал 24-часовой смены 09:00 - 09:00)
  const [shiftInfo, setShiftInfo] = useState(() => {
    const saved = getStoredWithMigration('info');
    if (saved) {
      try { return JSON.parse(saved); } catch (e) {}
    }
    const today = new Date();
    const tomorrow = new Date(today);
    tomorrow.setDate(tomorrow.getDate() + 1);

    const formatD = (date) => {
      const d = String(date.getDate()).padStart(2, '0');
      const m = String(date.getMonth() + 1).padStart(2, '0');
      const y = date.getFullYear();
      return `${d}.${m}.${y}`;
    };

    return {
      date: `${formatD(today)} — ${formatD(tomorrow)}`,
      date_interval: `${formatD(today)} — ${formatD(tomorrow)}`,
      dispatcher: ''
    };
  });

  // Flights list
  const [flights, setFlights] = useState(() => {
    const saved = getStoredWithMigration('flights');
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed.map(normalizeFlight);
      } catch (e) {}
    }
    return [];
  });

  // Изоляция удаленных рейсов: список рейсов, удаленных диспетчером в текущей смене (строго с датой!)
  const [deletedFlightKeys, setDeletedFlightKeys] = useState(() => {
    const saved = getStoredWithMigration('deleted_flights');
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          return parsed.filter(k => typeof k === 'string' && k.includes('_'));
        }
      } catch (e) {}
    }
    return [];
  });
  const deletedFlightKeysRef = React.useRef(deletedFlightKeys);
  deletedFlightKeysRef.current = deletedFlightKeys;

  const latestFlightsRef = React.useRef(flights);
  latestFlightsRef.current = flights;
  const latestShiftInfoRef = React.useRef(shiftInfo);
  latestShiftInfoRef.current = shiftInfo;

  // Подсчет общего количества неподтвержденных изменений
  const unreadChangesCount = React.useMemo(() => countUnreadChanges(flights), [flights]);

  // Автозагрузка с сервера SQLite/MySQL при старте (Сервер — главный источник правды)
  useEffect(() => {
    fetchCurrentShift()
      .then((data) => {
        if (data) {
          if (Array.isArray(data.flights)) {
            const normalized = data.flights.map(normalizeFlight);
            setFlights(normalized);
            try {
              localStorage.setItem(`${STORAGE_KEY}_flights`, JSON.stringify(normalized));
            } catch (e) {}
          }
          if (data.shiftInfo) {
            setShiftInfo(prev => {
              const updated = { ...prev, ...data.shiftInfo };
              try {
                localStorage.setItem(`${STORAGE_KEY}_info`, JSON.stringify(updated));
              } catch (e) {}
              return updated;
            });
            if (Array.isArray(data.shiftInfo.deleted_flights)) {
              const cleanDeleted = data.shiftInfo.deleted_flights.filter(k => typeof k === 'string' && k.includes('_'));
              setDeletedFlightKeys(cleanDeleted);
              try {
                localStorage.setItem(`${STORAGE_KEY}_deleted_flights`, JSON.stringify(cleanDeleted));
              } catch (e) {}
            }

            // Проверяем, было ли уже подтверждено ознакомление с этим замечанием
            if (data.shiftInfo.handover) {
              const noteKey = `${data.shiftInfo.handover.handover_time || ''}_${data.shiftInfo.handover.notes || ''}`;
              const dismissedKey = getStoredWithMigration('dismissed_handover_note');
              if (dismissedKey === noteKey || data.shiftInfo.handover.is_read || !data.shiftInfo.handover.notes?.trim()) {
                setIsHandoverNotesDismissed(true);
              } else {
                setIsHandoverNotesDismissed(false);
              }
            }
          }
          lastServerDataHashRef.current = buildShiftSyncHash(data.shiftInfo, data.flights);
        }
        isInitialServerSyncCompletedRef.current = true;
      })
      .catch((err) => {
        console.warn('Initial server sync note:', err.message);
        isInitialServerSyncCompletedRef.current = true;
      });

    // Загрузка актуального списка аэропортов вылета
    fetchDepartureAirports()
      .then((res) => {
        if (res && res.airports && res.airports.length > 0) {
          setDepartureAirports(res.airports);
          localStorage.setItem('aeroplan_departure_airports', JSON.stringify(res.airports));
        }
      })
      .catch((err) => {
        console.warn('Departure airports fetch note:', err.message);
      });

    // Подгружаем актуальную копию справочника весов флота с сервера
    refreshFleetWbFromServer();
  }, []);

  // Проверка сессии пользователя и слушатель события истечения сессии
  useEffect(() => {
    if (currentUser) {
      authGetMe()
        .then((res) => {
          if (res && res.user) {
            setCurrentUser(res.user);
          }
        })
        .catch(() => {
          authLogout();
          setIsLoginModalOpen(false);
          setCurrentUser(null);
        });
    }

    const handleAuthExpired = () => {
      setIsLoginModalOpen(false);
      setCurrentUser(null);
    };
    window.addEventListener('aeroplan_auth_expired', handleAuthExpired);
    return () => window.removeEventListener('aeroplan_auth_expired', handleAuthExpired);
  }, []);

  // Toggle dark class on root document
  useEffect(() => {
    localStorage.setItem(`${STORAGE_KEY}_theme`, isDark ? 'dark' : 'light');
    if (isDark) {
      document.documentElement.classList.add('dark');
      document.body.className = 'bg-slate-950 text-slate-100 min-h-screen font-sans antialiased select-none';
    } else {
      document.documentElement.classList.remove('dark');
      document.body.className = 'bg-slate-100 text-slate-900 min-h-screen font-sans antialiased select-none';
    }
  }, [isDark]);

  // Auto-save to LocalStorage AND Database API (debounced)
  useEffect(() => {
    localStorage.setItem(`${STORAGE_KEY}_flights`, JSON.stringify(flights));
    syncAeroBagFlightTimes(flights);
    localStorage.setItem(`${STORAGE_KEY}_info`, JSON.stringify(shiftInfo));
    const now = new Date();
    const timeStr = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}:${String(now.getSeconds()).padStart(2, '0')}`;
    setLastSaved(timeStr);

    // Защита от перезаписи: не сохраняем на сервер до первичной загрузки с сервера и пока не было явных правок
    if (!isInitialServerSyncCompletedRef.current || !hasUserModifiedRef.current) {
      return;
    }

    if (autoSaveTimerRef.current) {
      clearTimeout(autoSaveTimerRef.current);
      autoSaveTimerRef.current = null;
    }

    autoSaveTimerRef.current = setTimeout(async () => {
      autoSaveTimerRef.current = null;
      try {
        isSavingToServerRef.current = true;
        await saveShift(shiftInfo, flights);
        hasUserModifiedRef.current = false;
        lastServerDataHashRef.current = buildShiftSyncHash(shiftInfo, flights);
      } catch (e) {
        console.warn('Auto-save error:', e);
      } finally {
        isSavingToServerRef.current = false;
      }
    }, 2000);

    return () => {
      if (autoSaveTimerRef.current) {
        clearTimeout(autoSaveTimerRef.current);
        autoSaveTimerRef.current = null;
      }
    };
  }, [flights, shiftInfo]);

  // Фоновая синхронизация с сервером между вкладками / устройствами (Smart Version Polling)
  // Использует requestIdleCallback — браузер запускает опрос ТОЛЬКО в моменты своего простоя:
  // нет рендеринга, нет анимаций, нет ввода пользователя. Если браузер занят — ждём.
  useEffect(() => {
    const checkServerForRemoteUpdates = async () => {
      if (!isInitialServerSyncCompletedRef.current || isSavingToServerRef.current || hasUserModifiedRef.current || isSyncing) {
        return;
      }

      try {
        // Сначала запрашиваем ультра-легковесную версию (<100 байт), не нагружая память и процессор
        const verData = await fetchShiftVersion();
        if (verData && verData.version) {
          if (lastServerVersionRef.current && verData.version === lastServerVersionRef.current) {
            // Версия на сервере не изменилась — выходим сразу (0% нагрузки на CPU и RAM)
            return;
          }
        }

        // Если версия изменилась (или первичная проверка), загружаем полный суточный план
        const data = await fetchCurrentShift();
        if (data && Array.isArray(data.flights)) {
          if (verData && verData.version) {
            lastServerVersionRef.current = verData.version;
          }
          const remoteHash = buildShiftSyncHash(data.shiftInfo, data.flights);

          if (lastServerDataHashRef.current && remoteHash !== lastServerDataHashRef.current) {
            lastServerDataHashRef.current = remoteHash;
            setFlights(data.flights.map(normalizeFlight));
            if (data.shiftInfo) {
              setShiftInfo(prev => ({ ...prev, ...data.shiftInfo }));
              if (data.shiftInfo.handover?.is_read) {
                setIsHandoverNotesDismissed(true);
              }
              if (Array.isArray(data.shiftInfo.deleted_flights)) {
                const cleanDeleted = data.shiftInfo.deleted_flights.filter(k => typeof k === 'string' && k.includes('_'));
                setDeletedFlightKeys(cleanDeleted);
                try {
                  localStorage.setItem(`${STORAGE_KEY}_deleted_flights`, JSON.stringify(cleanDeleted));
                } catch (e) {}
              }
            }
          }
        }
      } catch (err) {
        // Фоновый тихий опрос
      }
    };

    let pollTimer = null;
    let idleCbHandle = null;

    // Трёхрежимный планировщик опроса версии:
    // 'focused' — окно в фокусе: 30 сек + requestIdleCallback (только в простой браузера)
    // 'visible' — видно, но фокус в другом приложении: 90 сек
    // 'hidden'  — вкладка скрыта: тихий опрос раз в 120 сек (легкий запрос <100 байт)
    const scheduleNextPoll = () => {
      const mode = windowModeRef.current;
      const delay = mode === 'focused' ? 30000 : (mode === 'visible' ? 90000 : 120000);

      pollTimer = setTimeout(() => {
        const currentMode = windowModeRef.current;

        if (currentMode === 'focused' && typeof requestIdleCallback !== 'undefined') {
          idleCbHandle = requestIdleCallback(async () => {
            await checkServerForRemoteUpdates();
            scheduleNextPoll();
          }, { timeout: 5000 });
        } else {
          checkServerForRemoteUpdates().then(scheduleNextPoll).catch(scheduleNextPoll);
        }
      }, delay);
    };

    scheduleNextPoll();

    // Обновляем windowModeRef при изменении видимости вкладки
    const handleVisibility = () => {
      windowModeRef.current = document.hidden ? 'hidden' : (document.hasFocus() ? 'focused' : 'visible');
      if (pollTimer) clearTimeout(pollTimer);
      if (idleCbHandle && typeof cancelIdleCallback !== 'undefined') cancelIdleCallback(idleCbHandle);
      if (!document.hidden) {
        checkServerForRemoteUpdates();
      }
      scheduleNextPoll();
    };

    // Обновляем windowModeRef при получении/потере фокуса окна (3 монитора!)
    const handleFocus = () => {
      if (!document.hidden) {
        windowModeRef.current = 'focused';
        // При получении фокуса перезапускаем с более частым интервалом
        if (pollTimer) clearTimeout(pollTimer);
        if (idleCbHandle && typeof cancelIdleCallback !== 'undefined') cancelIdleCallback(idleCbHandle);
        scheduleNextPoll();
      }
    };
    const handleBlur = () => {
      if (!document.hidden) {
        windowModeRef.current = 'visible';
        // При потере фокуса перезапускаем с редким интервалом (экономим CPU)
        if (pollTimer) clearTimeout(pollTimer);
        if (idleCbHandle && typeof cancelIdleCallback !== 'undefined') cancelIdleCallback(idleCbHandle);
        scheduleNextPoll();
      }
    };

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('focus', handleFocus);
    window.addEventListener('blur', handleBlur);

    return () => {
      if (pollTimer) clearTimeout(pollTimer);
      if (idleCbHandle && typeof cancelIdleCallback !== 'undefined') cancelIdleCallback(idleCbHandle);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('focus', handleFocus);
      window.removeEventListener('blur', handleBlur);
    };
  }, [isSyncing]);


  const initialSuppressionDoneRef = React.useRef(false);

  // При первой загрузке страницы: подавляем всплывающие окна для рейсов, чье время УЖЕ прошло в прошлом
  useEffect(() => {
    if (initialSuppressionDoneRef.current || flights.length === 0) return;

    const initialDismissed = {};
    flights.forEach((flight) => {
      if (isFlightReleaseOverdue(flight)) {
        initialDismissed[flight.id] = true;
        playedAlertsRef.current[flight.id] = true;
      }
    });

    setDismissedAlerts((prev) => ({ ...prev, ...initialDismissed }));
    initialSuppressionDoneRef.current = true;
  }, [flights]);

  // Непрерывный таймер проверки рейсов на выпуск (-40 минут)
  useEffect(() => {
    const checkAlerts = () => {
      const nowTs = Date.now();

      for (const f of flights) {
        if (f.status === 'released' || f.status === 'closed' || f.szv_sent || f.ldm_sent) {
          continue;
        }

        if (dismissedAlerts[f.id]) {
          continue;
        }

        // Проверка откладывания оповещения («Напомнить через 5 минут»)
        const snoozedUntil = snoozedAlertsRef.current[f.id];
        if (snoozedUntil && nowTs < snoozedUntil) {
          continue;
        }

        if (isFlightInAlertWindow(f)) {
          if (!playedAlertsRef.current[f.id]) {
            playedAlertsRef.current[f.id] = true;
            playReleaseAlertSound();

            // Всплывающее системное уведомление Windows прямо на рабочий стол
            const rTime = timeMode === 'UTC' ? shiftTimeByHours(f.release_time, -3) : f.release_time;
            const tTime = timeMode === 'UTC' ? shiftTimeByHours(f.time, -3) : f.time;
            showFlightReleaseNotification(f, rTime, tTime);
          }
          setActiveAlert(f);
          break;
        }
      }
    };

    // Запускаем первую проверку немедленно
    checkAlerts();

    // Надёжный планировщик проверки оповещений (таймер выпуска за 40 мин):
    // Оповещения ДОЛЖНЫ срабатывать всегда (звук + Windows notification), даже если вкладка свернута!
    // 'focused' — 20 сек + requestIdleCallback (в моменты простоя браузера)
    // 'visible' — 25 сек через setTimeout (окно на 2/3 мониторе)
    // 'hidden'  — 25 сек через setTimeout (вкладка свернута — 0% CPU, но звук и уведомление сработают вовремя!)
    let alertTimerId = null;
    let alertIdleHandle = null;

    const scheduleAlertCheck = () => {
      const mode = windowModeRef.current;
      // В фоне проверяем каждые 25 сек, чтобы точно не пропустить 40-минутное окно выпуска
      const delay = mode === 'focused' ? 20000 : 25000;

      alertTimerId = setTimeout(() => {
        const currentMode = windowModeRef.current;

        if (currentMode === 'focused' && typeof requestIdleCallback !== 'undefined') {
          alertIdleHandle = requestIdleCallback(() => {
            checkAlerts();
            scheduleAlertCheck();
          }, { timeout: 3000 });
        } else {
          checkAlerts();
          scheduleAlertCheck();
        }
      }, delay);
    };
    scheduleAlertCheck();

    const onAlertVisChange = () => {
      windowModeRef.current = document.hidden ? 'hidden' : (document.hasFocus() ? 'focused' : 'visible');
      if (alertTimerId) clearTimeout(alertTimerId);
      if (alertIdleHandle && typeof cancelIdleCallback !== 'undefined') cancelIdleCallback(alertIdleHandle);
      checkAlerts();
      scheduleAlertCheck();
    };
    const onAlertFocus = () => {
      if (!document.hidden) {
        windowModeRef.current = 'focused';
        if (alertTimerId) clearTimeout(alertTimerId);
        if (alertIdleHandle && typeof cancelIdleCallback !== 'undefined') cancelIdleCallback(alertIdleHandle);
        scheduleAlertCheck();
      }
    };
    const onAlertBlur = () => {
      if (!document.hidden) {
        windowModeRef.current = 'visible';
        if (alertTimerId) clearTimeout(alertTimerId);
        if (alertIdleHandle && typeof cancelIdleCallback !== 'undefined') cancelIdleCallback(alertIdleHandle);
        scheduleAlertCheck();
      }
    };
    document.addEventListener('visibilitychange', onAlertVisChange);
    window.addEventListener('focus', onAlertFocus);
    window.addEventListener('blur', onAlertBlur);

    return () => {
      if (alertTimerId) clearTimeout(alertTimerId);
      if (alertIdleHandle && typeof cancelIdleCallback !== 'undefined') cancelIdleCallback(alertIdleHandle);
      document.removeEventListener('visibilitychange', onAlertVisChange);
      window.removeEventListener('focus', onAlertFocus);
      window.removeEventListener('blur', onAlertBlur);
    };
  }, [flights, dismissedAlerts, timeMode]);

  // Отложить всплывающее оповещение ровно на 5 минут (300 000 мс)
  const handleSnoozeAlert = useCallback((flight) => {
    if (!flight) return;
    snoozedAlertsRef.current[flight.id] = Date.now() + 5 * 60 * 1000;
    // Сбрасываем флаг, чтобы через 5 минут повторно проиграл звук и появилось уведомление
    delete playedAlertsRef.current[flight.id];
    setActiveAlert(null);
  }, []);

  // Окончательно скрыть всплывающее оповещение для текущей сессии
  const handleDismissAlert = useCallback((flight) => {
    if (!flight) return;
    setDismissedAlerts(prev => {
      const updated = { ...prev, [flight.id]: true };
      try {
        sessionStorage.setItem(`${STORAGE_KEY}_dismissed_alerts`, JSON.stringify(updated));
      } catch (e) {}
      return updated;
    });
    setActiveAlert(null);
  }, []);

  // Быстрый выпуск рейса из всплывающего окна
  const handleQuickRelease = useCallback((flightId) => {
    hasUserModifiedRef.current = true;
    setFlights(prev =>
      prev.map(f => {
        if (f.id === flightId) {
          return {
            ...f,
            szv_sent: true,
            status: 'released'
          };
        }
        return f;
      })
    );
    handleDismissAlert({ id: flightId });
  }, [handleDismissAlert]);


  // Обновление отдельного поля рейса (мемоизировано)
  const handleUpdateFlight = useCallback((id, updatedFields = {}, shouldSort = false) => {
    hasUserModifiedRef.current = true;
    setFlights(prev => {
      const updatedList = prev.map(f => {
        if (f.id === id) {
          return { ...f, ...updatedFields };
        }
        return f;
      });

      if (shouldSort) {
        return sortFlightsChronologically(updatedList);
      }
      return updatedList;
    });
  }, []);

  // Удаление рейса (мемоизировано)
  const handleDeleteFlight = useCallback((id) => {
    hasUserModifiedRef.current = true;
    setFlights(prev => {
      const targetFlight = prev.find(f => f.id === id);
      if (targetFlight) {
        const newKeys = getDeletionKeyVariants(targetFlight);

        setDeletedFlightKeys(prevKeys => {
          const currentList = Array.isArray(prevKeys) ? prevKeys : [];
          const updated = Array.from(new Set([...currentList, ...newKeys]));
          deletedFlightKeysRef.current = updated;
          try {
            localStorage.setItem(`${STORAGE_KEY}_deleted_flights`, JSON.stringify(updated));
          } catch (e) {}
          return updated;
        });

        setShiftInfo(prevShift => {
          const currentDeleted = Array.isArray(prevShift?.deleted_flights) ? prevShift.deleted_flights : [];
          const nextDeleted = Array.from(new Set([...currentDeleted, ...newKeys]));
          const updatedShift = {
            ...prevShift,
            deleted_flights: nextDeleted
          };
          try {
            localStorage.setItem(`${STORAGE_KEY}_info`, JSON.stringify(updatedShift));
          } catch (e) {}
          return updatedShift;
        });
      }
      return prev.filter(f => f.id !== id);
    });
  }, []);

  // Добавление нового рейса
  const handleAddFlight = (newFlightData) => {
    hasUserModifiedRef.current = true;
    const newFlight = normalizeFlight({
      id: `flight_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`,
      ...newFlightData
    });
    setFlights(prev => sortFlightsChronologically([...prev, newFlight]));
  };

  // Подтверждение ознакомления с отдельным измененным параметром (мемоизировано)
  const handleAcknowledgeField = useCallback((flightId, fieldName) => {
    hasUserModifiedRef.current = true;
    setFlights(prev => {
      const updated = prev.map(f => String(f.id) === String(flightId) ? acknowledgeFieldChange(f, fieldName) : f);
      if (countUnreadChanges(updated) === 0) {
        setChangeToast(null);
      }
      return updated;
    });
  }, []);

  // Подтверждение ознакомления со всеми изменениями конкретного рейса (мемоизировано)
  const handleAcknowledgeFlight = useCallback((flightId) => {
    hasUserModifiedRef.current = true;
    setFlights(prev => {
      const updated = prev.map(f => String(f.id) === String(flightId) ? acknowledgeFlightChanges(f) : f);
      if (countUnreadChanges(updated) === 0) {
        setChangeToast(null);
      }
      return updated;
    });
  }, []);

  // Подтверждение ознакомления со всеми изменениями суточного плана
  const handleAcknowledgeAll = useCallback(() => {
    hasUserModifiedRef.current = true;
    setChangeToast(null);
    setFlights(prev => {
      const ackFlights = acknowledgeAllChanges(prev);
      try {
        localStorage.setItem(`${STORAGE_KEY}_flights`, JSON.stringify(ackFlights));
      } catch (e) {}
      // Немедленное сохранение подтверждения на сервер без ожидания дебаунса
      saveShift(shiftInfo, ackFlights).catch(err => console.warn('Instant ack save error:', err));
      lastServerDataHashRef.current = buildShiftSyncHash(shiftInfo, ackFlights);
      return ackFlights;
    });
  }, [shiftInfo]);

  // Переключение тумблера авто-подкачки
  const handleToggleAutoSync = () => {
    setAutoSyncEnabled(prev => {
      const next = !prev;
      localStorage.setItem(`${STORAGE_KEY}_auto_sync_enabled`, String(next));
      return next;
    });
  };

  // Смена интервала авто-подкачки
  const handleChangeAutoSyncInterval = (val) => {
    setAutoSyncInterval(val);
    localStorage.setItem(`${STORAGE_KEY}_auto_sync_interval`, String(val));
  };

  // Фоновая умная сверка с AviaBit (Smart Delta Polling)
  const triggerAutoSync = React.useCallback(async (isManual = false) => {
    if (!currentUserRef.current || isSyncing || !isInitialServerSyncCompletedRef.current) return;
    setIsSyncing(true);

    try {
      let dateFrom = '';
      let dateTo = '';
      const timeFrom = '08:00';
      const timeTo = '14:00';

      const intervalStr = shiftInfo.date_interval || shiftInfo.date || '';
      const parts = intervalStr.split('—').map(s => s.trim());
      if (parts.length >= 2) {
        dateFrom = parts[0];
        dateTo = parts[1];
      } else {
        const today = new Date();
        const tomorrow = new Date(today);
        tomorrow.setDate(tomorrow.getDate() + 1);
        const formatD = (d) => `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}.${d.getFullYear()}`;
        dateFrom = formatD(today);
        dateTo = formatD(tomorrow);
      }

      const activeAirportCodes = (departureAirports && departureAirports.length > 0)
        ? departureAirports.filter(a => a.is_enabled).map(a => a.code)
        : undefined;

      const payload = {
        date_from: dateFrom,
        time_from: timeFrom,
        date_to: dateTo,
        time_to: timeTo,
        airline: 'both',
        filter_name: 'WBGarantiya',
        allowed_departures: activeAirportCodes
      };

      const result = await fetchAviaBitSchedule(payload);
      if (result && result.success === false) {
        throw new Error(result.message || 'Не удалось получить данные от AviaBit');
      }
      if (result && result.success && Array.isArray(result.flights) && result.flights.length > 0) {
        hasUserModifiedRef.current = true;
        setFlights(prevFlights => {
          const activeDeleted = (deletedFlightKeysRef.current && deletedFlightKeysRef.current.length > 0)
            ? deletedFlightKeysRef.current
            : deletedFlightKeys;

          const { mergedFlights, totalNewChanges, newFlightsCount, autoLdmCount } = smartMergeWithDelta(
            prevFlights,
            result.flights,
            { deletedFlightKeys: activeDeleted }
          );

          if (totalNewChanges > 0 || newFlightsCount > 0 || autoLdmCount > 0) {
            const msgParts = [];
            if (totalNewChanges > 0) msgParts.push(`изменено ${totalNewChanges} параметров`);
            if (newFlightsCount > 0) msgParts.push(`новых рейсов: ${newFlightsCount}`);
            if (autoLdmCount > 0) msgParts.push(`LDM авто: ${autoLdmCount}`);
            setChangeToast(`AviaBit: ${msgParts.join(', ')}`);
            setTimeout(() => setChangeToast(null), 8000);
          }

          const normalized = sortFlightsChronologically(mergedFlights.map(normalizeFlight));
          syncAeroBagFlightTimes(normalized);
          return normalized;
        });
      }

      const now = new Date();
      const timeStr = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
      setLastSyncTime(timeStr);
      lastSyncTimestampRef.current = Date.now();
      try {
        localStorage.setItem(`${STORAGE_KEY}_last_sync_time`, timeStr);
      } catch (e) {}
    } catch (err) {
      console.warn('Auto-sync note:', err.message);
      if (isManual) {
        alert('Не удалось выполнить авто-сверку с AviaBit: ' + (err.message || 'Ошибка сети'));
      }
    } finally {
      setIsSyncing(false);
      isSyncingRef.current = false;
    }
  }, [isSyncing, shiftInfo, departureAirports, deletedFlightKeys]);

  triggerAutoSyncRef.current = triggerAutoSync;
  isSyncingRef.current = isSyncing;

  // Надежный фоновый таймер авто-подкачки AviaBit (сверка по астрономическому времени)
  // Работает через requestIdleCallback — не мешает браузеру рендерить и обрабатывать ввод
  useEffect(() => {
    if (!autoSyncEnabled) return;

    const checkAndTrigger = () => {
      if (!autoSyncEnabled || isSyncingRef.current || !isInitialServerSyncCompletedRef.current) return;
      const intervalMs = (autoSyncInterval || 10) * 60 * 1000;
      const elapsed = Date.now() - (lastSyncTimestampRef.current || 0);

      if (elapsed >= intervalMs) {
        if (triggerAutoSyncRef.current) {
          triggerAutoSyncRef.current(false);
        }
      }
    };

    // Фоновый планировщик таймера автосинхронизации AviaBit:
    // Сверка происходит строго по выставленному интервалу диспетчера (напр. 10 или 15 мин),
    // в том числе когда вкладка свернута или не активна!
    // Сама проверка checkAndTrigger занимает 0.0001 мс (просто вычитание времени), поэтому 0% CPU.
    // В промежутках между 10 минутами сетевых запросов НЕТ — система вообще не нагружается.
    let syncTimerId = null;
    let syncIdleHandle = null;

    const scheduleSyncCheck = () => {
      const mode = windowModeRef.current;
      // В фоновом режиме достаточно проверять наступление таймера раз в 45 сек
      const delay = mode === 'focused' ? 30000 : 45000;

      syncTimerId = setTimeout(() => {
        const currentMode = windowModeRef.current;

        if (currentMode === 'focused' && typeof requestIdleCallback !== 'undefined') {
          syncIdleHandle = requestIdleCallback(() => {
            checkAndTrigger();
            scheduleSyncCheck();
          }, { timeout: 5000 });
        } else {
          checkAndTrigger();
          scheduleSyncCheck();
        }
      }, delay);
    };
    scheduleSyncCheck();

    // Мгновенная проверка при возвращении пользователя на вкладку браузера
    const handleVisibilityChange = () => {
      windowModeRef.current = document.hidden ? 'hidden' : (document.hasFocus() ? 'focused' : 'visible');
      if (syncTimerId) clearTimeout(syncTimerId);
      if (syncIdleHandle && typeof cancelIdleCallback !== 'undefined') cancelIdleCallback(syncIdleHandle);
      checkAndTrigger();
      scheduleSyncCheck();
    };
    const onSyncFocus = () => {
      if (!document.hidden) {
        windowModeRef.current = 'focused';
        if (syncTimerId) clearTimeout(syncTimerId);
        if (syncIdleHandle && typeof cancelIdleCallback !== 'undefined') cancelIdleCallback(syncIdleHandle);
        scheduleSyncCheck();
      }
    };
    const onSyncBlur = () => {
      if (!document.hidden) {
        windowModeRef.current = 'visible';
        if (syncTimerId) clearTimeout(syncTimerId);
        if (syncIdleHandle && typeof cancelIdleCallback !== 'undefined') cancelIdleCallback(syncIdleHandle);
        scheduleSyncCheck();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('focus', onSyncFocus);
    window.addEventListener('blur', onSyncBlur);

    return () => {
      if (syncTimerId) clearTimeout(syncTimerId);
      if (syncIdleHandle && typeof cancelIdleCallback !== 'undefined') cancelIdleCallback(syncIdleHandle);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('focus', onSyncFocus);
      window.removeEventListener('blur', onSyncBlur);
    };
  }, [autoSyncEnabled, autoSyncInterval]);

  // Загрузка расписания из AviaBit
  const handleAviaBitScheduleLoaded = (loadedFlights, newShiftInfo) => {
    hasUserModifiedRef.current = true;
    const normalized = sortFlightsChronologically(loadedFlights.map(normalizeFlight));
    setFlights(normalized);

    const now = new Date();
    const timeStr = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    setLastSyncTime(timeStr);
    lastSyncTimestampRef.current = Date.now();

    // При ручной загрузке расписания по кнопке AviaBit список удаленных сбрасывается для новой смены
    setDeletedFlightKeys([]);
    deletedFlightKeysRef.current = [];

    const updatedShift = {
      ...(newShiftInfo ? { ...shiftInfo, ...newShiftInfo } : shiftInfo),
      deleted_flights: []
    };
    setShiftInfo(updatedShift);
    try {
      localStorage.setItem(`${STORAGE_KEY}_flights`, JSON.stringify(normalized));
      localStorage.setItem(`${STORAGE_KEY}_info`, JSON.stringify(updatedShift));
      localStorage.setItem(`${STORAGE_KEY}_deleted_flights`, JSON.stringify([]));
      localStorage.setItem(`${STORAGE_KEY}_last_sync_time`, timeStr);
    } catch (e) {}

    // Мгновенное сохранение в базу данных
    saveShift(updatedShift, normalized).catch(err => console.warn('Instant save error:', err));
  };


  // Импорт из файла Excel
  const handleImportExcelFile = async (file) => {
    try {
      const parsedData = await parseExcelToFlights(file);
      if (parsedData.flights && parsedData.flights.length > 0) {
        hasUserModifiedRef.current = true;
        // Умное слияние с текущими данными
        let finalFlights = parsedData.flights;
        if (flights && flights.length > 0) {
          try {
            const mergeRes = await smartMergeSchedules(flights, parsedData.flights);
            if (mergeRes && mergeRes.flights) {
              finalFlights = mergeRes.flights;
            }
          } catch {
            finalFlights = parsedData.flights;
          }
        }

        setFlights(finalFlights.map(normalizeFlight));
        if (parsedData.shiftInfo?.date_interval) {
          setShiftInfo(prev => ({
            ...prev,
            date_interval: parsedData.shiftInfo.date_interval,
            date: parsedData.shiftInfo.date_interval
          }));
        }
      }
    } catch (err) {
      console.error(err);
      alert('Ошибка при чтении Excel файла: ' + err.message);
    }
  };

  // Экспорт в файл Excel
  const handleExportExcel = () => {
    exportShiftToExcel(flights, shiftInfo);
  };

  // Сброс журнала смены
  const handleResetShift = () => {
    if (window.confirm('Сбросить весь суточный план к началу? Все несохраненные данные будут удалены.')) {
      hasUserModifiedRef.current = true;
      setFlights([]);
      setDeletedFlightKeys([]);
      setShiftInfo(prev => ({ ...prev, deleted_flights: [] }));
      localStorage.removeItem(`${STORAGE_KEY}_flights`);
      localStorage.removeItem(`${STORAGE_KEY}_deleted_flights`);
    }
  };


  // Подтверждение ознакомления с замечаниями сменщика
  const handleDismissHandoverNotes = async () => {
    hasUserModifiedRef.current = true;
    setIsHandoverNotesDismissed(true);
    const noteKey = `${shiftInfo?.handover?.handover_time || ''}_${shiftInfo?.handover?.notes || ''}`;
    localStorage.setItem(`${STORAGE_KEY}_dismissed_handover_note`, noteKey);

    const nowIso = new Date().toISOString();
    const readerName = currentUser?.full_name || currentUser?.username || shiftInfo?.dispatcher || 'Диспетчер';

    const updatedHandover = shiftInfo?.handover ? {
      ...shiftInfo.handover,
      is_read: true,
      read_at: nowIso,
      read_by: readerName
    } : null;

    const updatedShift = {
      ...shiftInfo,
      handover: updatedHandover
    };

    setShiftInfo(updatedShift);
    try {
      localStorage.setItem(`${STORAGE_KEY}_info`, JSON.stringify(updatedShift));
      await saveShift(updatedShift, flights);
    } catch (e) {
      console.warn('Error saving dismissed handover notes state:', e);
    }
  };

  // Передача смены
  const handleHandoverSuccess = async (newDispatcherName, archiveClosed, handoverData) => {
    hasUserModifiedRef.current = true;

    // Переходящие рейсы (включая закрытые рейсы, попадающие в интервал принимаемой смены)
    const activeFlights = (handoverData && Array.isArray(handoverData.transferredFlights))
      ? handoverData.transferredFlights
      : flights.filter(f => f.status !== 'closed');

    // Для новой смены список удаленных рейсов очищается
    setDeletedFlightKeys([]);
    deletedFlightKeysRef.current = [];
    try {
      localStorage.setItem(`${STORAGE_KEY}_deleted_flights`, JSON.stringify([]));
    } catch (e) {}

    const newInterval = handoverData?.next_date_interval || shiftInfo?.date_interval;

    const updatedShift = {
      ...shiftInfo,
      dispatcher: newDispatcherName,
      date_interval: newInterval,
      date: newInterval,
      handover: handoverData || shiftInfo?.handover,
      deleted_flights: []
    };

    setShiftInfo(updatedShift);
    setFlights(activeFlights);
    localStorage.removeItem(`${STORAGE_KEY}_dismissed_handover_note`);
    setIsHandoverNotesDismissed(false);

    try {
      localStorage.setItem(`${STORAGE_KEY}_flights`, JSON.stringify(activeFlights));
      localStorage.setItem(`${STORAGE_KEY}_info`, JSON.stringify(updatedShift));
      await saveShift(updatedShift, activeFlights);
    } catch (e) {
      console.warn('Error saving shift after handover:', e);
    }
  };


  // Вход пользователя
  const handleLoginSuccess = (user) => {
    setIsLoginModalOpen(false);
    setCurrentUser(user);
    if (user.full_name) {
      setShiftInfo(prev => ({
        ...prev,
        dispatcher: user.full_name
      }));
    }
  };

  // Выход пользователя
  const handleLogout = () => {
    authLogout();
    setIsLoginModalOpen(false);
    setCurrentUser(null);
  };

  // Открытие истории изменений рейса (Flight Audit Trail, с мгновенным до-сохранением правок)
  const handleOpenFlightHistory = useCallback(async (flight) => {
    if (isInitialServerSyncCompletedRef.current && hasUserModifiedRef.current && !isSavingToServerRef.current) {
      if (autoSaveTimerRef.current) {
        clearTimeout(autoSaveTimerRef.current);
        autoSaveTimerRef.current = null;
      }
      try {
        isSavingToServerRef.current = true;
        const curInfo = latestShiftInfoRef.current;
        const curFlights = latestFlightsRef.current;
        await saveShift(curInfo, curFlights);
        hasUserModifiedRef.current = false;
        lastServerDataHashRef.current = buildShiftSyncHash(curInfo, curFlights);
      } catch (e) {
        console.warn('Flush save before opening flight history error:', e);
      } finally {
        isSavingToServerRef.current = false;
      }
    }
    setSelectedHistoryFlight(flight);
    setIsHistoryModalOpen(true);
  }, []);

  // Filter flights by search query
  const filteredFlights = flights.filter(f => {
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase();
    return (
      (f.flight || '').toLowerCase().includes(q) ||
      (f.route_city || '').toLowerCase().includes(q) ||
      (f.route_airports || '').toLowerCase().includes(q) ||
      (f.ac_num || '').toLowerCase().includes(q) ||
      (f.baggage || '').toLowerCase().includes(q) ||
      (f.notes || '').toLowerCase().includes(q)
    );
  });

  // Если пользователь не авторизован - показываем изолированный экран входа (приложение полностью скрыто)
  if (!currentUser) {
    return (
      <div className="min-h-screen bg-slate-950 flex flex-col items-center justify-center p-4">
        <LoginModal
          isOpen={true}
          isFullScreen={true}
          onClose={() => setIsLoginModalOpen(false)}
          onLoginSuccess={handleLoginSuccess}
        />
      </div>
    );
  }

  return (
    <div className="h-[100dvh] max-h-[100dvh] flex flex-col bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 transition-colors duration-150 overflow-hidden">
      {/* Header Bar */}
      <Header
        shiftInfo={shiftInfo}
        setShiftInfo={setShiftInfo}
        onOpenAviaBitModal={() => setIsAviaBitModalOpen(true)}
        onOpenAirportsModal={() => setIsAirportsModalOpen(true)}
        departureAirportsCount={departureAirports.filter(a => a.is_enabled).length}
        onAddFlight={() => setIsAddModalOpen(true)}
        onExportExcel={handleExportExcel}
        onResetShift={handleResetShift}
        searchQuery={searchQuery}
        setSearchQuery={setSearchQuery}
        isDark={isDark}
        setIsDark={setIsDark}
        lastSaved={lastSaved}
        currentUser={currentUser}
        onOpenLoginModal={() => setIsLoginModalOpen(true)}
        onOpenAdminModal={() => setIsAdminModalOpen(true)}
        onOpenHandoverModal={() => setIsHandoverModalOpen(true)}
        onOpenHandoverNotesModal={() => setIsHandoverNotesModalOpen(true)}
        hasHandoverNotes={Boolean(shiftInfo?.handover?.notes && shiftInfo.handover.notes.trim())}
        onOpenManualModal={() => setIsManualModalOpen(true)}
        onLogout={handleLogout}
        autoSyncEnabled={autoSyncEnabled}
        autoSyncInterval={autoSyncInterval}
        onToggleAutoSync={handleToggleAutoSync}
        onChangeAutoSyncInterval={handleChangeAutoSyncInterval}
        onTriggerAutoSync={() => triggerAutoSync(true)}
        isSyncing={isSyncing}
        lastSyncTime={lastSyncTime}
        unreadChangesCount={unreadChangesCount}
        onAcknowledgeAll={handleAcknowledgeAll}
        timeMode={timeMode}
        onTimeModeChange={handleTimeModeChange}
        flightsCount={flights.length}
        flights={flights}
        isMobileMenuCollapsed={isMobileMenuCollapsed}
        setIsMobileMenuCollapsed={setIsMobileMenuCollapsed}
      />

      {/* Main Content Area */}
      <main className="flex-1 min-h-0 flex flex-col p-1 sm:p-2 lg:p-2.5 max-w-[1920px] w-full mx-auto overflow-hidden">
        
        {/* Printable Shift Title Header (visible only on print) */}
        <div className="hidden print-only mb-4 text-center">
          <h1 className="text-xl font-bold uppercase">
            Суточный план Диспетчера группы центровки
          </h1>
          <p className="text-sm">
            Смена: <strong>{shiftInfo.date_interval || shiftInfo.date} (09:00 - 09:00)</strong> | Диспетчер: <strong>{shiftInfo.dispatcher || currentUser?.full_name || '—'}</strong>
          </p>
        </div>

        {/* Всплывающее уведомление об обнаруженных изменениях из AviaBit */}
        {changeToast && (
          <div className="mb-3.5 bg-amber-50 dark:bg-slate-900 border-2 border-amber-400 dark:border-amber-500 text-amber-950 dark:text-amber-100 font-extrabold text-xs px-4 py-2.5 rounded-2xl shadow-lg flex items-center justify-between gap-3 animate-in fade-in slide-in-from-top-2 no-print">
            <div className="flex items-center gap-2.5">
              <div className="p-1.5 bg-amber-200 dark:bg-amber-500/20 text-amber-800 dark:text-amber-400 rounded-lg">
                <Bell className="w-4 h-4 fill-current animate-bounce" />
              </div>
              <span className="tracking-wide">{changeToast}</span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleAcknowledgeAll}
                className="bg-amber-600 hover:bg-amber-700 dark:bg-amber-500 dark:hover:bg-amber-400 text-white dark:text-slate-950 font-black text-[11px] px-2.5 py-1 rounded-lg shadow transition-all active:scale-95 cursor-pointer whitespace-nowrap"
              >
                Ознакомиться со всеми ✓
              </button>
              <button
                type="button"
                onClick={() => setChangeToast(null)}
                className="p-1 text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-black/5 dark:hover:bg-white/10 rounded-lg cursor-pointer transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        {/* Карточка особых замечаний по смене (переданных сменщиком) */}
        {shiftInfo?.handover?.notes && shiftInfo.handover.notes.trim() && !shiftInfo.handover.is_read && !isHandoverNotesDismissed && (
          <div className="mb-3.5 bg-gradient-to-r from-amber-500/15 via-amber-500/10 to-amber-500/5 dark:from-amber-950/40 dark:via-amber-900/20 dark:to-transparent border-2 border-amber-400/60 dark:border-amber-500/50 rounded-2xl p-3.5 shadow-md backdrop-blur-md flex items-start gap-3.5 animate-in fade-in slide-in-from-top-2 duration-200">
            <div className="p-2 bg-amber-500/20 text-amber-600 dark:text-amber-400 rounded-xl flex-shrink-0 shadow-sm mt-0.5">
              <MessageSquare className="w-5 h-5" />
            </div>
            <div className="flex-1 min-w-0">
              <div className="flex items-center justify-between gap-2 flex-wrap mb-1.5">
                <div className="flex items-center gap-2">
                  <span className="font-black text-xs uppercase tracking-wider text-amber-900 dark:text-amber-300">
                    📌 Особые замечания по смене
                  </span>
                  <span className="text-[11px] font-bold text-slate-700 dark:text-slate-300">
                    (Сдал: {shiftInfo.handover.handed_over_by || 'Предыдущий диспетчер'})
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  {shiftInfo.handover.handover_time && (
                    <span className="text-[10px] font-bold text-slate-500 dark:text-slate-400 font-mono">
                      {new Date(shiftInfo.handover.handover_time).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={handleDismissHandoverNotes}
                    className="text-[10px] font-bold px-2 py-0.5 bg-amber-500/20 hover:bg-amber-500/30 text-amber-900 dark:text-amber-200 rounded-lg transition-colors cursor-pointer"
                    title="Подтвердить ознакомление"
                  >
                    Ознакомлен ✕
                  </button>
                </div>
              </div>
              <p className="text-xs font-bold text-slate-900 dark:text-slate-100 whitespace-pre-wrap leading-relaxed bg-white/70 dark:bg-slate-900/70 p-2.5 rounded-xl border border-amber-200 dark:border-amber-900/40 shadow-inner">
                {shiftInfo.handover.notes}
              </p>
            </div>
          </div>
        )}

        {/* Interactive Sortable Shift Table */}
        <ShiftTable
          flights={filteredFlights}
          onUpdateFlight={handleUpdateFlight}
          onDeleteFlight={handleDeleteFlight}
          onAcknowledgeField={handleAcknowledgeField}
          onAcknowledgeFlight={handleAcknowledgeFlight}
          onOpenHistory={handleOpenFlightHistory}
          onAddFlight={() => setIsAddModalOpen(true)}
          timeMode={timeMode}
          isMobileMenuCollapsed={isMobileMenuCollapsed}
          onAutoCollapseMobileMenu={() => setIsMobileMenuCollapsed(true)}
        />
      </main>

      {/* Footer с версией и авторством */}
      <Footer />

      {/* Всплывающее окно оповещения о времени выпуска рейса */}
      {activeAlert && (
        <div className="fixed bottom-5 right-5 z-50 animate-in slide-in-from-bottom-5 fade-in duration-200 max-w-md w-full no-print">
          <div className="bg-amber-500 dark:bg-slate-900 border-2 border-amber-400 dark:border-amber-500 rounded-2xl p-4 shadow-2xl text-slate-950 dark:text-white flex flex-col gap-3">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2.5 text-amber-950 dark:text-amber-300 font-extrabold text-sm">
                <div className="p-2 rounded-lg bg-amber-600 dark:bg-amber-500/20 text-white dark:text-amber-400">
                  <Bell className="w-5 h-5 animate-bounce" />
                </div>
                <span>ВРЕМЯ ВЫПУСКА РЕЙСА! ({timeMode})</span>
              </div>
              <div className="flex items-center gap-1">
                <button
                  onClick={playReleaseAlertSound}
                  className="p-1 text-amber-900 dark:text-slate-400 hover:text-black dark:hover:text-white rounded"
                  title="Повторить звуковой сигнал"
                >
                  <Volume2 className="w-4 h-4" />
                </button>
                <button
                  onClick={() => handleDismissAlert(activeAlert)}
                  className="text-amber-900 dark:text-slate-400 hover:text-black dark:hover:text-white p-1 rounded-lg"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="text-xs text-amber-950 dark:text-slate-200 bg-white/60 dark:bg-slate-800/80 p-2.5 rounded-lg border border-amber-300 dark:border-slate-700 leading-snug">
              Пора выпускать рейс <strong className="text-sm font-mono text-sky-700 dark:text-sky-400">{activeAlert.flight}</strong> ({activeAlert.route_city || ''} {activeAlert.route_airports || ''}).
              <div className="flex items-center gap-3 mt-1.5 font-mono text-xs">
                <span>Выпуск: <strong className="text-emerald-700 dark:text-emerald-400">{timeMode === 'UTC' ? shiftTimeByHours(activeAlert.release_time, -3) : activeAlert.release_time}</strong></span>
                <span>Вылет: <strong className="text-amber-700 dark:text-amber-400">{timeMode === 'UTC' ? shiftTimeByHours(activeAlert.time, -3) : activeAlert.time}</strong></span>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => handleSnoozeAlert(activeAlert)}
                className="px-3 py-1 rounded-lg text-xs font-semibold text-amber-950 dark:text-slate-200 hover:bg-amber-400 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                title="Отложить звуковой сигнал и оповещение ровно на 5 минут"
              >
                ⏰ Напомнить через 5 мин
              </button>
              <button
                onClick={() => handleQuickRelease(activeAlert.id)}
                className="flex items-center gap-1.5 bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs px-3.5 py-1.5 rounded-xl shadow transition-transform active:scale-95"
              >
                <CheckCircle2 className="w-4 h-4" /> Выпустить рейс
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Модальное окно авторизации */}
      <LoginModal
        isOpen={isLoginModalOpen}
        onClose={() => setIsLoginModalOpen(false)}
        onLoginSuccess={handleLoginSuccess}
      />

      {/* Панель администратора (управление учетными записями) */}
      <AdminModal
        isOpen={isAdminModalOpen}
        onClose={() => setIsAdminModalOpen(false)}
        currentUser={currentUser}
      />

      {/* Модальное окно передачи смены */}
      <HandoverModal
        isOpen={isHandoverModalOpen}
        onClose={() => setIsHandoverModalOpen(false)}
        flights={flights}
        shiftInfo={shiftInfo}
        currentUser={currentUser}
        onHandoverSuccess={handleHandoverSuccess}
      />

      {/* Модальное окно просмотра замечаний по смене */}
      <HandoverNotesModal
        isOpen={isHandoverNotesModalOpen}
        onClose={() => setIsHandoverNotesModalOpen(false)}
        handoverData={shiftInfo?.handover}
      />

      {/* Модальное окно прямой загрузки из AviaBit */}
      <AviaBitFetchModal
        isOpen={isAviaBitModalOpen}
        onClose={() => setIsAviaBitModalOpen(false)}
        onScheduleLoaded={handleAviaBitScheduleLoaded}
        currentFlights={flights}
        deletedFlightKeys={deletedFlightKeysRef.current || deletedFlightKeys}
        airports={departureAirports}
        onOpenAirportsModal={() => setIsAirportsModalOpen(true)}
      />

      {/* Модальное окно настройки городов вылета (Фильтр AviaBit) */}
      <DepartureAirportsModal
        isOpen={isAirportsModalOpen}
        onClose={() => setIsAirportsModalOpen(false)}
        airports={departureAirports}
        onAirportsChange={(updated) => {
          setDepartureAirports(updated);
          localStorage.setItem('aeroplan_departure_airports', JSON.stringify(updated));
        }}
      />

      {/* Add Flight Modal */}
      <NewFlightModal
        isOpen={isAddModalOpen}
        onClose={() => setIsAddModalOpen(false)}
        onAdd={handleAddFlight}
        timeMode={timeMode}
      />

      {/* Модальное окно скачивания руководства пользователя */}
      <DownloadManualModal
        isOpen={isManualModalOpen}
        onClose={() => setIsManualModalOpen(false)}
      />

      {/* Модальное окно истории правок рейса (Flight Audit Trail) */}
      <FlightHistoryModal
        isOpen={isHistoryModalOpen}
        onClose={() => {
          setIsHistoryModalOpen(false);
          setSelectedHistoryFlight(null);
        }}
        flight={selectedHistoryFlight}
      />
    </div>
  );
}
