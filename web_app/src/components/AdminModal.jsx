import React, { useState, useEffect, useMemo } from 'react';
import { 
  X, Users, UserPlus, Shield, Trash2, CheckCircle2, AlertCircle, 
  RefreshCw, Edit3, Eye, EyeOff, Save, Activity, Terminal, 
  Search, Download, Clock, Filter, ChevronRight, Copy, Check,
  AlertTriangle, Info, Server, Laptop, Database, Lock, Send,
  Bell, Archive, FileSpreadsheet, Calendar, CheckSquare, MessageSquare,
  ExternalLink, Plane, Layers, HelpCircle, Key, KeyRound, History
} from 'lucide-react';
import FleetWbManager from './FleetWbManager';
import FlightHistoryModal from './FlightHistoryModal';
import { 
  adminListUsers, 
  adminCreateUser, 
  adminUpdateUser, 
  adminDeleteUser,
  adminGetLogs,
  adminGetLogSettings,
  adminUpdateLogSettings,
  adminClearLogs,
  adminGetTelegramSettings,
  adminUpdateTelegramSettings,
  adminTestTelegram,
  adminGetArchives,
  adminGetArchiveDetail,
  adminCreateArchive,
  adminDeleteArchive,
  adminGetArchiveSettings,
  adminUpdateArchiveSettings,
  adminCleanupArchives,
  adminGetAviabitSettings,
  adminUpdateAviabitSettings,
  adminTestAviabit,
  adminTestAviabitRelay,
  adminResetAviabitSession,
  adminConfirmAviabit2FA
} from '../utils/api';

export default function AdminModal({ isOpen, onClose, currentUser }) {
  const isModerator = currentUser?.role === 'moderator';

  // Навигация по вкладкам: 'users' | 'logs' | 'archives' | 'telegram'
  const [activeTab, setActiveTab] = useState('users');

  // Состояние: Пользователи
  const [users, setUsers] = useState([]);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  // Форма добавления нового пользователя
  const [showAddForm, setShowAddForm] = useState(false);
  const [newUsername, setNewUsername] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [newFullName, setNewFullName] = useState('');
  const [newRole, setNewRole] = useState('dispatcher');

  // Состояние полного редактирования пользователя
  const [editingUserId, setEditingUserId] = useState(null);
  const [editFullName, setEditFullName] = useState('');
  const [editUsername, setEditUsername] = useState('');
  const [editRole, setEditRole] = useState('dispatcher');
  const [editNewPassword, setEditNewPassword] = useState('');
  const [showEditPassword, setShowEditPassword] = useState(false);
  const [editIsActive, setEditIsActive] = useState(true);

  // Состояние: Журнал событий и логов
  const [logs, setLogs] = useState([]);
  const [logsLoading, setLogsLoading] = useState(false);
  const [logStats, setLogStats] = useState({ total: 0, error: 0, warn: 0, info: 0 });
  const [retentionDays, setRetentionDays] = useState(7);
  const [logFilterLevel, setLogFilterLevel] = useState('ALL');
  const [logFilterModule, setLogFilterModule] = useState('all');
  const [logSearch, setLogSearch] = useState('');
  const [selectedLogDetail, setSelectedLogDetail] = useState(null);
  const [copiedSuccess, setCopiedSuccess] = useState(false);
  const [isChangingRetention, setIsChangingRetention] = useState(false);

  // Состояние: Telegram-оповещения
  const [tgBotToken, setTgBotToken] = useState('');
  const [tgChatId, setTgChatId] = useState('');
  const [tgNotifyErrors, setTgNotifyErrors] = useState(true);
  const [tgNotifyHandover, setTgNotifyHandover] = useState(true);
  const [tgNotifyAviabit, setTgNotifyAviabit] = useState(true);
  const [showTgToken, setShowTgToken] = useState(false);
  const [tgLoading, setTgLoading] = useState(false);
  const [tgSaving, setTgSaving] = useState(false);
  const [tgTesting, setTgTesting] = useState(false);
  const [tgTestResult, setTgTestResult] = useState(null);

  // Состояние: Шлюз AviaBit - Nordwind Airlines
  const [avbNwUsername, setAvbNwUsername] = useState('a.zubkov');
  const [avbNwPassword, setAvbNwPassword] = useState('');
  const [showAvbNwPassword, setShowAvbNwPassword] = useState(false);
  const [avbUrlNordwind, setAvbUrlNordwind] = useState('https://aviabit.nordwindairlines.ru');
  const [avbHasNwSession, setAvbHasNwSession] = useState(false);
  const [avbNwTesting, setAvbNwTesting] = useState(false);
  const [avbNwTestResult, setAvbNwTestResult] = useState(null);
  const [avbNw2FaCode, setAvbNw2FaCode] = useState('');
  const [avbNw2FaConfirming, setAvbNw2FaConfirming] = useState(false);
  const [showManualNw2Fa, setShowManualNw2Fa] = useState(false);

  // Состояние: Шлюз AviaBit - Ikar Airlines
  const [avbIkUsername, setAvbIkUsername] = useState('a.zubkov');
  const [avbIkPassword, setAvbIkPassword] = useState('');
  const [showAvbIkPassword, setShowAvbIkPassword] = useState(false);
  const [avbUrlIkar, setAvbUrlIkar] = useState('https://aviabit.ikar.aero');
  const [avbHasIkSession, setAvbHasIkSession] = useState(false);
  const [avbIkTesting, setAvbIkTesting] = useState(false);
  const [avbIkTestResult, setAvbIkTestResult] = useState(null);
  const [avbIk2FaCode, setAvbIk2FaCode] = useState('');
  const [avbIk2FaConfirming, setAvbIk2FaConfirming] = useState(false);
  const [showManualIk2Fa, setShowManualIk2Fa] = useState(false);

  const [avbLoading, setAvbLoading] = useState(false);
  const [avbSaving, setAvbSaving] = useState(false);
  const [avbResetting, setAvbResetting] = useState(false);

  // Состояние: Российский облачный шлюз (Yandex Cloud Relay)
  const [avbRelayUrl, setAvbRelayUrl] = useState('');
  const [avbRelaySecret, setAvbRelaySecret] = useState('');
  const [showAvbRelaySecret, setShowAvbRelaySecret] = useState(false);
  const [avbRelayTesting, setAvbRelayTesting] = useState(false);
  const [avbRelayTestResult, setAvbRelayTestResult] = useState(null);

  // Состояние: Посменные архивы
  const [archives, setArchives] = useState([]);
  const [archivesTotal, setArchivesTotal] = useState(0);
  const [archivesTotalSizeBytes, setArchivesTotalSizeBytes] = useState(0);
  const [archivesLoading, setArchivesLoading] = useState(false);
  const [archivesLoadingMore, setArchivesLoadingMore] = useState(false);
  const [archiveSearch, setArchiveSearch] = useState('');
  const [archiveDateFrom, setArchiveDateFrom] = useState('');
  const [archiveDateTo, setArchiveDateTo] = useState('');
  const [archiveRetentionDays, setArchiveRetentionDays] = useState(0);
  const [isChangingArchiveRetention, setIsChangingArchiveRetention] = useState(false);
  const [selectedArchiveDetail, setSelectedArchiveDetail] = useState(null);
  const [archiveDetailLoading, setArchiveDetailLoading] = useState(false);
  const [archiveFlightSearch, setArchiveFlightSearch] = useState('');
  const [selectedArchiveFlightHistory, setSelectedArchiveFlightHistory] = useState(null);

  useEffect(() => {
    if (isOpen) {
      if (activeTab === 'users') {
        loadUsers();
      } else if (activeTab === 'logs') {
        loadLogs();
        loadRetentionSettings();
      } else if (activeTab === 'archives') {
        loadArchives();
      } else if (activeTab === 'telegram') {
        loadTelegramSettings();
      } else if (activeTab === 'aviabit') {
        loadAviabitSettings();
      }
    }
  }, [isOpen, activeTab]);

  const loadUsers = async () => {
    setIsLoading(true);
    setErrorMsg('');
    try {
      const res = await adminListUsers();
      if (res && res.users) {
        setUsers(res.users);
      }
    } catch (err) {
      setErrorMsg(err.message || 'Не удалось загрузить список пользователей');
    } finally {
      setIsLoading(false);
    }
  };

  const loadLogs = async (overrideParams = {}) => {
    setLogsLoading(true);
    try {
      const params = {
        level: overrideParams.level !== undefined ? overrideParams.level : (logFilterLevel !== 'ALL' ? logFilterLevel : undefined),
        module: overrideParams.module !== undefined ? overrideParams.module : (logFilterModule !== 'all' ? logFilterModule : undefined),
        search: overrideParams.search !== undefined ? overrideParams.search : (logSearch.trim() || undefined),
        limit: 300
      };
      const res = await adminGetLogs(params);
      if (res && res.logs) {
        setLogs(res.logs);
        if (res.stats) setLogStats(res.stats);
        if (res.retention_days) setRetentionDays(res.retention_days);
      }
    } catch (err) {
      setErrorMsg(err.message || 'Не удалось загрузить журнал логов');
    } finally {
      setLogsLoading(false);
    }
  };

  const loadRetentionSettings = async () => {
    try {
      const res = await adminGetLogSettings();
      if (res && res.retention_days) {
        setRetentionDays(res.retention_days);
      }
    } catch (err) {}
  };

  const handleRetentionChange = async (days) => {
    setIsChangingRetention(true);
    try {
      const res = await adminUpdateLogSettings(days);
      setRetentionDays(days);
      setSuccessMsg(`Срок хранения логов изменен на ${days} дней. ${res.message || ''}`);
      await loadLogs();
    } catch (err) {
      setErrorMsg(err.message || 'Ошибка обновления срока хранения');
    } finally {
      setIsChangingRetention(false);
    }
  };

  const handleClearLogs = async (clearAll = false) => {
    const confirmText = clearAll 
      ? 'Вы уверены, что хотите ПОЛНОСТЬЮ очистить все записи журнала логов?' 
      : `Очистить все логи старше ${retentionDays} дней?`;
    
    if (window.confirm(confirmText)) {
      setLogsLoading(true);
      try {
        const res = await adminClearLogs({ clearAll, days: retentionDays });
        setSuccessMsg(res.message || 'Логи успешно очищены');
        await loadLogs();
      } catch (err) {
        setErrorMsg(err.message || 'Ошибка при очистке логов');
      } finally {
        setLogsLoading(false);
      }
    }
  };

  const handleExportLogs = () => {
    if (!logs || logs.length === 0) return;
    const lines = logs.map(l => {
      const details = l.details ? `\nDetails: ${l.details}` : '';
      return `[${l.created_at}] [${l.level}] [${(l.module || '').toUpperCase()}] [User: ${l.username || 'system'}] [IP: ${l.ip_address || '-'}]\nMessage: ${l.message}${details}\n------------------------------------------------------------`;
    });
    const content = `AEROPLAN W&B - СИСТЕМНЫЙ ЖУРНАЛ И АУДИТ ОШИБОК\nВыгрузка от: ${new Date().toLocaleString('ru-RU')}\nВсего записей: ${logs.length}\n============================================================\n\n` + lines.join('\n\n');
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `aeroplan_logs_${new Date().toISOString().slice(0, 10)}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const copyDetailToClipboard = (text) => {
    navigator.clipboard.writeText(text);
    setCopiedSuccess(true);
    setTimeout(() => setCopiedSuccess(false), 2000);
  };


  // --- МЕТОДЫ УПРАВЛЕНИЯ УЧЕТНЫМИ ЗАПИСЯМИ AVIABIT ---

  const refreshSessionBadgesOnly = async () => {
    try {
      const res = await adminGetAviabitSettings();
      if (res) {
        setAvbHasNwSession(Boolean(res.has_nordwind_session));
        setAvbHasIkSession(Boolean(res.has_ikar_session));
      }
    } catch (_) {}
  };

  const loadAviabitSettings = async () => {
    setAvbLoading(true);
    try {
      const res = await adminGetAviabitSettings();
      if (res) {
        setAvbNwUsername(res.username_nw || res.username || 'a.zubkov');
        setAvbNwPassword(res.password_nw || res.password || '');
        setAvbUrlNordwind(res.url_nordwind || 'https://aviabit.nordwindairlines.ru');
        setAvbHasNwSession(Boolean(res.has_nordwind_session));

        setAvbIkUsername(res.username_ik || res.username || 'a.zubkov');
        setAvbIkPassword(res.password_ik || res.password || '');
        setAvbUrlIkar(res.url_ikar || 'https://aviabit.ikar.aero');
        setAvbHasIkSession(Boolean(res.has_ikar_session));

        setAvbRelayUrl(res.relay_url || '');
        setAvbRelaySecret(res.relay_secret || '');
      }
    } catch (err) {
      setErrorMsg(err.message || 'Не удалось загрузить настройки AviaBit');
    } finally {
      setAvbLoading(false);
    }
  };

  const handleSaveAviabit = async (e) => {
    if (e) e.preventDefault();
    setAvbSaving(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      const res = await adminUpdateAviabitSettings({
        username_nw: avbNwUsername.trim(),
        password_nw: avbNwPassword,
        url_nordwind: avbUrlNordwind.trim(),
        username_ik: avbIkUsername.trim(),
        password_ik: avbIkPassword,
        url_ikar: avbUrlIkar.trim(),
        relay_url: avbRelayUrl.trim(),
        relay_secret: avbRelaySecret.trim()
      });
      setSuccessMsg(res?.message || 'Настройки шлюза AviaBit успешно сохранены.');
      await refreshSessionBadgesOnly();
    } catch (err) {
      setErrorMsg(err.message || 'Ошибка сохранения настроек AviaBit');
    } finally {
      setAvbSaving(false);
    }
  };

  const handleTestRelay = async () => {
    if (!avbRelayUrl.trim()) {
      setErrorMsg('Укажите URL облачной функции Yandex Cloud для проверки шлюза');
      return;
    }
    setAvbRelayTesting(true);
    setAvbRelayTestResult(null);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      const res = await adminTestAviabitRelay({
        relay_url: avbRelayUrl.trim(),
        relay_secret: avbRelaySecret.trim()
      });
      setAvbRelayTestResult(res);
      if (res?.ok) {
        setSuccessMsg(res.message || 'Российский облачный шлюз доступен!');
      } else {
        setErrorMsg(res?.message || 'Не удалось подключиться к облачному шлюзу');
      }
    } catch (err) {
      setAvbRelayTestResult({ ok: false, message: err.message || 'Ошибка проверки шлюза' });
      setErrorMsg(err.message || 'Ошибка проверки шлюза');
    } finally {
      setAvbRelayTesting(false);
    }
  };

  const handleTestNordwind = async () => {
    if (!avbNwUsername.trim() || !avbNwPassword) {
      setErrorMsg('Укажите имя пользователя и пароль Nordwind для проверки');
      return;
    }
    setAvbNwTesting(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      const res = await adminTestAviabit({
        airline: 'nordwind',
        username_nw: avbNwUsername.trim(),
        password_nw: avbNwPassword,
        url_nordwind: avbUrlNordwind.trim(),
        relay_url: avbRelayUrl.trim(),
        relay_secret: avbRelaySecret.trim()
      });
      const nw = res?.nordwind || res;
      setAvbNwTestResult(nw);
      if (nw?.ok) {
        setSuccessMsg('Nordwind Airlines: авторизация успешна, сессия получена!');
        setAvbHasNwSession(true);
        setShowManualNw2Fa(false);
        await refreshSessionBadgesOnly();
      } else if (nw?.need_2fa) {
        setShowManualNw2Fa(true);
        setErrorMsg(nw.message || 'Требуется код подтверждения из письма');
      } else {
        setErrorMsg(nw?.message || 'Ошибка авторизации Nordwind');
      }
    } catch (err) {
      setErrorMsg(err.message || 'Ошибка тестирования Nordwind');
    } finally {
      setAvbNwTesting(false);
    }
  };

  const handleTestIkar = async () => {
    if (!avbIkUsername.trim() || !avbIkPassword) {
      setErrorMsg('Укажите имя пользователя и пароль Ikar для проверки');
      return;
    }
    setAvbIkTesting(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      const res = await adminTestAviabit({
        airline: 'ikar',
        username_ik: avbIkUsername.trim(),
        password_ik: avbIkPassword,
        url_ikar: avbUrlIkar.trim(),
        relay_url: avbRelayUrl.trim(),
        relay_secret: avbRelaySecret.trim()
      });
      const ik = res?.ikar || res;
      setAvbIkTestResult(ik);
      if (ik?.ok) {
        setSuccessMsg('Ikar Airlines: авторизация успешна, сессия получена!');
        setAvbHasIkSession(true);
        setShowManualIk2Fa(false);
        await refreshSessionBadgesOnly();
      } else if (ik?.need_2fa) {
        setShowManualIk2Fa(true);
        setErrorMsg(ik.message || 'Требуется код подтверждения из письма');
      } else {
        setErrorMsg(ik?.message || 'Ошибка авторизации Ikar');
      }
    } catch (err) {
      setErrorMsg(err.message || 'Ошибка тестирования Ikar');
    } finally {
      setAvbIkTesting(false);
    }
  };

  const handleConfirm2FA = async (airline) => {
    const isIk = (airline === 'ikar');
    const code = isIk ? avbIk2FaCode.trim() : avbNw2FaCode.trim();
    if (!code) {
      setErrorMsg('Введите код подтверждения из письма');
      return;
    }
    if (isIk) setAvbIk2FaConfirming(true);
    else setAvbNw2FaConfirming(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      const res = await adminConfirmAviabit2FA({
        airline,
        code,
        username_nw: avbNwUsername.trim(),
        password_nw: avbNwPassword,
        url_nordwind: avbUrlNordwind.trim(),
        username_ik: avbIkUsername.trim(),
        password_ik: avbIkPassword,
        url_ikar: avbUrlIkar.trim(),
        relay_url: avbRelayUrl.trim(),
        relay_secret: avbRelaySecret.trim()
      });
      if (res?.ok) {
        setSuccessMsg(`2FA-авторизация в ${isIk ? 'Ikar' : 'Nordwind'} успешна! Сессия сохранена.`);
        if (isIk) {
          setAvbHasIkSession(true);
          setAvbIkTestResult({ ok: true, code: 200, message: 'Авторизация успешна (сессия получена)' });
          setAvbIk2FaCode('');
        } else {
          setAvbHasNwSession(true);
          setAvbNwTestResult({ ok: true, code: 200, message: 'Авторизация успешна (сессия получена)' });
          setAvbNw2FaCode('');
        }
        await loadAviabitSettings();
      } else {
        setErrorMsg(res?.message || 'Не удалось подтвердить 2FA код');
      }
    } catch (err) {
      setErrorMsg(err.message || 'Ошибка отправки 2FA кода');
    } finally {
      if (isIk) setAvbIk2FaConfirming(false);
      else setAvbNw2FaConfirming(false);
    }
  };

  const handleResetAviabitSession = async () => {
    if (window.confirm('Сбросить активные сессии AviaBit? При следующем запросе парсер выполнит повторный вход.')) {
      setAvbResetting(true);
      setErrorMsg('');
      setSuccessMsg('');
      try {
        await adminResetAviabitSession();
        setSuccessMsg('Сессии AviaBit успешно сброшены');
        await loadAviabitSettings();
      } catch (err) {
        setErrorMsg(err.message || 'Ошибка сброса сессий');
      } finally {
        setAvbResetting(false);
      }
    }
  };

  // --- МЕТОДЫ TELEGRAM-ОПОВЕЩЕНИЙ ---

  const loadTelegramSettings = async () => {
    setTgLoading(true);
    setTgTestResult(null);
    try {
      const res = await adminGetTelegramSettings();
      if (res) {
        setTgBotToken(res.bot_token || '');
        setTgChatId(res.chat_id || '');
        setTgNotifyErrors(res.notify_errors !== false);
        setTgNotifyHandover(res.notify_handover !== false);
        setTgNotifyAviabit(res.notify_aviabit !== false);
      }
    } catch (err) {
      setErrorMsg(err.message || 'Не удалось загрузить настройки Telegram');
    } finally {
      setTgLoading(false);
    }
  };

  const handleSaveTelegram = async (e) => {
    if (e) e.preventDefault();
    setTgSaving(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      await adminUpdateTelegramSettings({
        bot_token: tgBotToken.trim(),
        chat_id: tgChatId.trim(),
        notify_errors: tgNotifyErrors,
        notify_handover: tgNotifyHandover,
        notify_aviabit: tgNotifyAviabit
      });
      setSuccessMsg('Настройки Telegram успешно сохранены');
    } catch (err) {
      setErrorMsg(err.message || 'Ошибка сохранения настроек Telegram');
    } finally {
      setTgSaving(false);
    }
  };

  const handleTestTelegram = async () => {
    if (!isModerator && (!tgBotToken.trim() || !tgChatId.trim())) {
      setErrorMsg('Укажите Bot Token и Chat ID для отправки тестового оповещения');
      return;
    }
    setTgTesting(true);
    setTgTestResult(null);
    setErrorMsg('');
    try {
      const payload = {
        message: '🔔 <b>Тест связи AeroPlan W&B</b>\n\nОповещения Telegram успешно настроены и функционируют штатно!'
      };
      if (tgBotToken.trim()) payload.bot_token = tgBotToken.trim();
      if (tgChatId.trim()) payload.chat_id = tgChatId.trim();

      const res = await adminTestTelegram(payload);
      setTgTestResult({ success: true, message: res.message || 'Сообщение успешно доставлено!' });
      setSuccessMsg(res.message || 'Тестовое сообщение доставлено в Telegram');
    } catch (err) {
      setTgTestResult({ success: false, message: err.message || 'Не удалось отправить сообщение в Telegram' });
      setErrorMsg(err.message || 'Ошибка отправки теста Telegram');
    } finally {
      setTgTesting(false);
    }
  };

  // --- МЕТОДЫ ПОСМЕННЫХ АРХИВОВ ---

  const formatBytes = (bytes) => {
    const val = Number(bytes) || 0;
    if (val < 1024) return `${val} Б`;
    if (val < 1024 * 1024) return `${(val / 1024).toFixed(1)} КБ`;
    return `${(val / (1024 * 1024)).toFixed(2)} МБ`;
  };

  const extractArchivePaxSubCounts = (f) => {
    const paxStr = String(f?.pax ?? '');
    const paxParts = paxStr.includes('/') ? paxStr.split('/') : [];
    const notesStr = String(f?.notes ?? '');
    const chRaw = (f?.pax_ch !== undefined && f?.pax_ch !== null && String(f.pax_ch).trim() !== '')
      ? String(f.pax_ch).trim()
      : (paxParts[1] || notesStr.match(/(\d+)\s*(?:рб|дети|дет|CHD)/i)?.[1] || '0');
    const infRaw = (f?.pax_inf !== undefined && f?.pax_inf !== null && String(f.pax_inf).trim() !== '')
      ? String(f.pax_inf).trim()
      : ((paxParts.length > 2 ? paxParts[2] : null) || notesStr.match(/(\d+)\s*(?:рм|млад|инф|INF)/i)?.[1] || '0');
    return {
      ch: chRaw || '0',
      inf: infRaw || '0'
    };
  };

  const loadArchives = async ({
    append = false,
    search = archiveSearch,
    dateFrom = archiveDateFrom,
    dateTo = archiveDateTo
  } = {}) => {
    const nextOffset = append ? archives.length : 0;
    if (append) {
      setArchivesLoadingMore(true);
    } else {
      setArchivesLoading(true);
    }
    setErrorMsg('');
    try {
      const res = await adminGetArchives({
        limit: 50,
        offset: nextOffset,
        search: search.trim() || undefined,
        dateFrom: dateFrom || undefined,
        dateTo: dateTo || undefined
      });
      if (res && Array.isArray(res.archives)) {
        setArchives(prev => (append ? [...prev, ...res.archives] : res.archives));
        setArchivesTotal(typeof res.total === 'number' ? res.total : res.archives.length);
        setArchivesTotalSizeBytes(typeof res.total_size_bytes === 'number' ? res.total_size_bytes : 0);
        if (typeof res.retention_days === 'number') {
          setArchiveRetentionDays(res.retention_days);
        }
      }
    } catch (err) {
      setErrorMsg(err.message || 'Не удалось загрузить список архивов');
    } finally {
      setArchivesLoading(false);
      setArchivesLoadingMore(false);
    }
  };

  const handleArchiveRetentionChange = async (rawDays) => {
    const days = Number(rawDays);
    if (days > 0) {
      const ok = window.confirm(
        `Установить срок хранения архивов ${days} дн.? Архивы и история правок старше ${days} дней будут удалены автоматически.`
      );
      if (!ok) return;
    }
    setIsChangingArchiveRetention(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      const res = await adminUpdateArchiveSettings(days);
      setArchiveRetentionDays(days);
      setSuccessMsg(res.message || 'Срок хранения архивов обновлен');
      await loadArchives();
    } catch (err) {
      setErrorMsg(err.message || 'Ошибка обновления срока хранения архивов');
    } finally {
      setIsChangingArchiveRetention(false);
    }
  };

  const handleCleanupOldArchives = async () => {
    if (archiveRetentionDays <= 0) return;
    if (!window.confirm(`Удалить все архивы смен и историю правок старше ${archiveRetentionDays} дн.?`)) {
      return;
    }
    setArchivesLoading(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      const res = await adminCleanupArchives(archiveRetentionDays);
      setSuccessMsg(res.message || 'Старые архивы очищены');
      await loadArchives();
    } catch (err) {
      setErrorMsg(err.message || 'Ошибка очистки старых архивов');
    } finally {
      setArchivesLoading(false);
    }
  };

  const handleViewArchiveDetail = async (archiveId) => {
    setArchiveDetailLoading(true);
    setArchiveFlightSearch('');
    setSelectedArchiveFlightHistory(null);
    try {
      const res = await adminGetArchiveDetail(archiveId);
      if (res && res.archive) {
        setSelectedArchiveDetail(res.archive);
      }
    } catch (err) {
      setErrorMsg(err.message || 'Не удалось загрузить детальный состав архива');
    } finally {
      setArchiveDetailLoading(false);
    }
  };

  const getFlightAuditHistoryFromArchive = useMemo(() => {
    if (!selectedArchiveDetail || !Array.isArray(selectedArchiveDetail.audit_logs)) {
      return () => [];
    }
    const byId = new Map();
    const byPair = new Map();
    selectedArchiveDetail.audit_logs.forEach((entry) => {
      const fId = String(entry.flight_id || '').trim();
      if (fId) {
        if (!byId.has(fId)) byId.set(fId, []);
        byId.get(fId).push(entry);
      }
      const cleanNum = String(entry.flight_number || '').replace(/[-\s]/g, '').toUpperCase();
      const fDate = String(entry.flight_date || '').trim();
      if (cleanNum && fDate) {
        const pairKey = `${cleanNum}_${fDate}`;
        if (!byPair.has(pairKey)) byPair.set(pairKey, []);
        byPair.get(pairKey).push(entry);
      }
    });

    return (flightObj) => {
      const fId = String(flightObj?.id || '').trim();
      const cleanNum = String(flightObj?.flight_number || flightObj?.flight || '').replace(/[-\s]/g, '').toUpperCase();
      const fDate = String(flightObj?.flight_date || '').trim();
      const mergedMap = new Map();
      if (fId && byId.has(fId)) {
        byId.get(fId).forEach((item) => mergedMap.set(item.id, item));
      }
      if (cleanNum && fDate) {
        const pairKey = `${cleanNum}_${fDate}`;
        if (byPair.has(pairKey)) {
          byPair.get(pairKey).forEach((item) => mergedMap.set(item.id, item));
        }
      }
      return Array.from(mergedMap.values()).sort((a, b) => Number(b.id || 0) - Number(a.id || 0));
    };
  }, [selectedArchiveDetail]);

  const handleDeleteArchive = async (archiveId, title) => {
    if (window.confirm(`Вы уверены, что хотите удалить архивный снимок #${archiveId} (${title})?`)) {
      try {
        await adminDeleteArchive(archiveId);
        setSuccessMsg(`Архив #${archiveId} удален`);
        await loadArchives();
      } catch (err) {
        setErrorMsg(err.message || 'Ошибка удаления архива');
      }
    }
  };

  const handleExportArchiveJson = (archive) => {
    if (!archive) return;
    const content = JSON.stringify(archive, null, 2);
    const blob = new Blob([content], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `shift_archive_${archive.id}_${(archive.date_interval || '').replace(/[^\w.-]/g, '_')}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };


  if (!isOpen) return null;

  const handleCreate = async (e) => {
    e.preventDefault();
    if (!newUsername.trim() || !newPassword || !newFullName.trim()) {
      setErrorMsg('Заполните все обязательные поля');
      return;
    }

    setIsLoading(true);
    setErrorMsg('');
    setSuccessMsg('');

    try {
      await adminCreateUser({
        username: newUsername.trim().toLowerCase(),
        password: newPassword,
        full_name: newFullName.trim(),
        role: newRole
      });
      setSuccessMsg(`Пользователь ${newUsername} успешно создан`);
      setNewUsername('');
      setNewPassword('');
      setNewFullName('');
      setShowAddForm(false);
      await loadUsers();
    } catch (err) {
      setErrorMsg(err.message || 'Ошибка создания пользователя');
    } finally {
      setIsLoading(false);
    }
  };

  const startEditUser = (user) => {
    setEditingUserId(user.id);
    setEditFullName(user.full_name || '');
    setEditUsername(user.username || '');
    setEditRole(user.role || 'dispatcher');
    setEditNewPassword('');
    setEditIsActive(Boolean(user.is_active));
    setShowEditPassword(false);
    setErrorMsg('');
    setSuccessMsg('');
  };

  const cancelEditUser = () => {
    setEditingUserId(null);
    setEditFullName('');
    setEditUsername('');
    setEditNewPassword('');
    setErrorMsg('');
  };

  const handleSaveEditUser = async (userId) => {
    if (!editFullName.trim() || !editUsername.trim()) {
      setErrorMsg('ФИО и логин не могут быть пустыми');
      return;
    }

    setIsLoading(true);
    setErrorMsg('');
    setSuccessMsg('');

    try {
      const payload = {
        full_name: editFullName.trim(),
        username: editUsername.trim().toLowerCase(),
        role: editRole,
        is_active: editIsActive
      };
      if (editNewPassword.trim()) {
        payload.new_password = editNewPassword.trim();
      }

      await adminUpdateUser(userId, payload);
      setSuccessMsg(`Данные пользователя ${editUsername} успешно сохранены`);
      setEditingUserId(null);
      await loadUsers();
    } catch (err) {
      setErrorMsg(err.message || 'Ошибка сохранения пользователя');
    } finally {
      setIsLoading(false);
    }
  };

  const handleToggleStatus = async (user) => {
    try {
      await adminUpdateUser(user.id, { is_active: !user.is_active });
      await loadUsers();
    } catch (err) {
      setErrorMsg(err.message);
    }
  };

  const handleDelete = async (userId, username) => {
    if (window.confirm(`Вы уверены, что хотите удалить пользователя "${username}"?`)) {
      try {
        await adminDeleteUser(userId);
        setSuccessMsg(`Пользователь ${username} удален`);
        await loadUsers();
      } catch (err) {
        setErrorMsg(err.message);
      }
    }
  };

  const getLevelBadge = (level) => {
    const lvl = (level || '').toUpperCase();
    if (lvl.includes('ERROR') || lvl.includes('CRIT')) {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black bg-rose-100 dark:bg-rose-950/70 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300">
          <AlertCircle className="w-3 h-3" />
          ERROR
        </span>
      );
    }
    if (lvl.includes('WARN')) {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black bg-amber-100 dark:bg-amber-950/70 border border-amber-200 dark:border-amber-800 text-amber-700 dark:text-amber-300">
          <AlertTriangle className="w-3 h-3" />
          WARN
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-sky-100 dark:bg-sky-950/70 border border-sky-200 dark:border-sky-800 text-sky-700 dark:text-sky-300">
        <Info className="w-3 h-3" />
        INFO
      </span>
    );
  };

  const getModuleBadge = (module) => {
    const mod = (module || 'system').toLowerCase();
    let label = mod.toUpperCase();
    let icon = <Server className="w-3 h-3" />;
    let colorClass = "bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700";

    if (mod === 'aviabit') {
      label = 'AviaBit';
      colorClass = 'bg-cyan-50 dark:bg-cyan-950/60 text-cyan-700 dark:text-cyan-300 border-cyan-200 dark:border-cyan-800';
    } else if (mod === 'auth') {
      label = 'Авторизация';
      icon = <Lock className="w-3 h-3" />;
      colorClass = 'bg-purple-50 dark:bg-purple-950/60 text-purple-700 dark:text-purple-300 border-purple-200 dark:border-purple-800';
    } else if (mod === 'shift') {
      label = 'Смена';
      colorClass = 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800';
    } else if (mod === 'client') {
      label = 'Клиент (JS)';
      icon = <Laptop className="w-3 h-3" />;
      colorClass = 'bg-pink-50 dark:bg-pink-950/60 text-pink-700 dark:text-pink-300 border-pink-200 dark:border-pink-800';
    } else if (mod === 'db') {
      label = 'БД MySQL';
      icon = <Database className="w-3 h-3" />;
      colorClass = 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800';
    }

    return (
      <span className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[10px] font-semibold ${colorClass}`}>
        {icon}
        {label}
      </span>
    );
  };

  return (
    <>
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-1.5 sm:p-4">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl w-full max-w-5xl min-w-0 overflow-hidden max-h-[95vh] sm:max-h-[94vh] flex flex-col animate-in fade-in zoom-in-95 duration-200">
        
        {/* Header Row: Title + Role Badge + Close Button */}
        <div className="flex items-center justify-between px-3 sm:px-6 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50/90 dark:bg-slate-850/90 gap-2 shrink-0">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-sky-500/10 border border-sky-500/30 text-sky-600 dark:text-sky-400 flex items-center justify-center shadow-sm shrink-0">
              <Shield className="w-4 h-4 sm:w-5 sm:h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="font-extrabold text-xs sm:text-sm text-slate-900 dark:text-slate-100 leading-tight flex items-center gap-2 flex-wrap">
                <span>{isModerator ? 'Панель управления' : 'Панель администратора'}</span>
                <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border shrink-0 ${
                  isModerator
                    ? 'bg-sky-100 dark:bg-sky-950/80 text-sky-700 dark:text-sky-300 border-sky-200 dark:border-sky-800'
                    : 'bg-purple-100 dark:bg-purple-950/80 text-purple-700 dark:text-purple-300 border-purple-200 dark:border-purple-800'
                }`}>
                  {isModerator ? 'Модератор' : 'Администратор'}
                </span>
              </h3>
              <p className="text-[10px] sm:text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 font-medium truncate">
                {isModerator
                  ? 'Управление диспетчерами, просмотр логов и посменных архивов'
                  : 'Управление пользователями, аудит системных событий и настройки'}
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="p-1.5 sm:p-2 rounded-xl text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-800 transition-colors shrink-0"
            title="Закрыть окно"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Dedicated Responsive Tab Bar */}
        <div className="px-2.5 sm:px-6 py-2 bg-slate-100/90 dark:bg-slate-900/90 border-b border-slate-200 dark:border-slate-800 flex flex-wrap sm:flex-nowrap items-center gap-1.5 sm:gap-2 sm:overflow-x-auto no-scrollbar shrink-0 shadow-inner">
          <button
            onClick={() => {
              setActiveTab('users');
              setErrorMsg('');
              setSuccessMsg('');
            }}
            className={`flex items-center gap-1.5 px-2.5 py-1.5 sm:px-4 sm:py-2 rounded-xl text-[11px] sm:text-xs font-bold transition-all whitespace-nowrap shrink-0 ${
              activeTab === 'users'
                ? 'bg-white dark:bg-slate-800 text-sky-600 dark:text-sky-400 shadow-sm border border-slate-200/80 dark:border-slate-700'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 hover:bg-white/50 dark:hover:bg-slate-800/50'
            }`}
          >
            <Users className="w-3.5 h-3.5" />
            <span>Пользователи</span>
            <span className="ml-0.5 px-1.5 py-0.2 rounded-full text-[10px] bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-300">
              {users.length}
            </span>
          </button>

          <button
            onClick={() => {
              setActiveTab('logs');
              setErrorMsg('');
              setSuccessMsg('');
            }}
            className={`flex items-center gap-1.5 px-2.5 py-1.5 sm:px-4 sm:py-2 rounded-xl text-[11px] sm:text-xs font-bold transition-all whitespace-nowrap shrink-0 ${
              activeTab === 'logs'
                ? 'bg-white dark:bg-slate-800 text-sky-600 dark:text-sky-400 shadow-sm border border-slate-200/80 dark:border-slate-700'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 hover:bg-white/50 dark:hover:bg-slate-800/50'
            }`}
          >
            <Activity className="w-3.5 h-3.5" />
            <span>Журнал событий</span>
            {logStats.error > 0 && (
              <span className="px-1.5 py-0.2 rounded-full text-[10px] font-black bg-rose-500 text-white animate-pulse">
                {logStats.error}
              </span>
            )}
          </button>

          <button
            onClick={() => {
              setActiveTab('archives');
              setErrorMsg('');
              setSuccessMsg('');
            }}
            className={`flex items-center gap-1.5 px-2.5 py-1.5 sm:px-4 sm:py-2 rounded-xl text-[11px] sm:text-xs font-bold transition-all whitespace-nowrap shrink-0 ${
              activeTab === 'archives'
                ? 'bg-white dark:bg-slate-800 text-sky-600 dark:text-sky-400 shadow-sm border border-slate-200/80 dark:border-slate-700'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 hover:bg-white/50 dark:hover:bg-slate-800/50'
            }`}
          >
            <Archive className="w-3.5 h-3.5" />
            <span>Архив смен</span>
            {(archivesTotal > 0 || archives.length > 0) && (
              <span className="ml-0.5 px-1.5 py-0.2 rounded-full text-[10px] bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-300">
                {archivesTotal || archives.length}
              </span>
            )}
          </button>

          <button
            onClick={() => {
              setActiveTab('telegram');
              setErrorMsg('');
              setSuccessMsg('');
            }}
            className={`flex items-center gap-1.5 px-2.5 py-1.5 sm:px-4 sm:py-2 rounded-xl text-[11px] sm:text-xs font-bold transition-all whitespace-nowrap shrink-0 ${
              activeTab === 'telegram'
                ? 'bg-white dark:bg-slate-800 text-sky-600 dark:text-sky-400 shadow-sm border border-slate-200/80 dark:border-slate-700'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 hover:bg-white/50 dark:hover:bg-slate-800/50'
            }`}
          >
            <Send className="w-3.5 h-3.5 text-sky-500" />
            <span>Telegram-бот</span>
            {tgChatId && (
              <span className="w-2 h-2 rounded-full bg-emerald-500 ring-2 ring-emerald-500/20" title="Настроен" />
            )}
          </button>

          <button
            onClick={() => {
              setActiveTab('aviabit');
              setErrorMsg('');
              setSuccessMsg('');
            }}
            className={`flex items-center gap-1.5 px-2.5 py-1.5 sm:px-4 sm:py-2 rounded-xl text-[11px] sm:text-xs font-bold transition-all whitespace-nowrap shrink-0 ${
              activeTab === 'aviabit'
                ? 'bg-white dark:bg-slate-800 text-sky-600 dark:text-sky-400 shadow-sm border border-slate-200/80 dark:border-slate-700'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 hover:bg-white/50 dark:hover:bg-slate-800/50'
            }`}
          >
            <KeyRound className="w-3.5 h-3.5 text-amber-500" />
            <span>Шлюз AviaBit</span>
          </button>

          <button
            onClick={() => {
              setActiveTab('fleet_wb');
              setErrorMsg('');
              setSuccessMsg('');
            }}
            className={`flex items-center gap-1.5 px-2.5 py-1.5 sm:px-4 sm:py-2 rounded-xl text-[11px] sm:text-xs font-bold transition-all whitespace-nowrap shrink-0 ${
              activeTab === 'fleet_wb'
                ? 'bg-white dark:bg-slate-800 text-sky-600 dark:text-sky-400 shadow-sm border border-slate-200/80 dark:border-slate-700'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 hover:bg-white/50 dark:hover:bg-slate-800/50'
            }`}
          >
            <Plane className="w-3.5 h-3.5 text-sky-500" />
            <span>Флот W&B</span>
            <span className="ml-0.5 px-1.5 py-0.2 rounded-full text-[10px] bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-300">
              40
            </span>
          </button>
        </div>

        {/* Уведомления */}
        <div className="px-3 sm:px-5 pt-2 sm:pt-3">
          {errorMsg && (
            <div className="flex items-center gap-2 p-2.5 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 rounded-xl text-rose-700 dark:text-rose-300 text-xs font-semibold animate-in fade-in">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {successMsg && (
            <div className="flex items-center gap-2 p-2.5 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 rounded-xl text-emerald-700 dark:text-emerald-300 text-xs font-semibold animate-in fade-in">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{successMsg}</span>
            </div>
          )}
        </div>

        {/* Body */}
        <div className="p-2.5 sm:p-5 overflow-y-auto overflow-x-hidden space-y-4 flex-1 min-w-0">
          
          {/* ========================================================== */}
          {/* ВКЛАДКА 1: ПОЛЬЗОВАТЕЛИ */}
          {/* ========================================================== */}
          {activeTab === 'users' && (
            <div className="space-y-4">

          {/* Action Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-2 sm:gap-3">
            <button
              onClick={() => {
                setShowAddForm(!showAddForm);
                setEditingUserId(null);
                setErrorMsg('');
                setSuccessMsg('');
              }}
              className="flex items-center gap-2 px-3.5 py-2 bg-sky-600 hover:bg-sky-500 active:bg-sky-700 text-white rounded-xl text-xs font-bold shadow-md shadow-sky-600/20 transition-all"
            >
              <UserPlus className="w-3.5 h-3.5" />
              <span>{showAddForm ? 'Скрыть форму' : '+ Добавить пользователя'}</span>
            </button>

            <button
              onClick={loadUsers}
              disabled={isLoading}
              className="flex items-center gap-1.5 px-3 py-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 rounded-xl text-xs font-semibold transition-colors disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
              <span>Обновить</span>
            </button>
          </div>

          {/* Form: Add User */}
          {showAddForm && (
            <form onSubmit={handleCreate} className="p-3 sm:p-4 bg-sky-50/50 dark:bg-sky-950/20 border border-sky-200 dark:border-sky-800/60 rounded-2xl space-y-3 animate-in fade-in">
              <h4 className="text-xs font-extrabold text-sky-900 dark:text-sky-300 flex items-center gap-1.5 uppercase tracking-wider">
                <UserPlus className="w-4 h-4" />
                Новая учётная запись
              </h4>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">
                    ФИО диспетчера *
                  </label>
                  <input
                    type="text"
                    value={newFullName}
                    onChange={(e) => setNewFullName(e.target.value)}
                    placeholder="Например: Иванов Иван Иванович"
                    className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100 font-medium focus:outline-none focus:ring-2 focus:ring-sky-500"
                    required
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">
                    Логин *
                  </label>
                  <input
                    type="text"
                    value={newUsername}
                    onChange={(e) => setNewUsername(e.target.value)}
                    placeholder="Например: ivanov"
                    className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100 font-medium focus:outline-none focus:ring-2 focus:ring-sky-500"
                    required
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">
                    Пароль *
                  </label>
                  <div className="relative flex items-center">
                    <input
                      type={showNewPassword ? "text" : "password"}
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder="••••••••"
                      className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl pl-3 pr-9 py-1.5 text-xs text-slate-900 dark:text-slate-100 font-medium focus:outline-none focus:ring-2 focus:ring-sky-500"
                      required
                    />
                    <button
                      type="button"
                      onClick={() => setShowNewPassword(!showNewPassword)}
                      className="absolute right-2.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                      title={showNewPassword ? "Скрыть пароль" : "Показать пароль"}
                    >
                      {showNewPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">
                    Роль
                  </label>
                  <select
                    value={newRole}
                    onChange={(e) => setNewRole(e.target.value)}
                    disabled={isModerator}
                    className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100 font-medium focus:outline-none focus:ring-2 focus:ring-sky-500 disabled:opacity-75 disabled:cursor-not-allowed"
                  >
                    <option value="dispatcher">Диспетчер по центровке</option>
                    {!isModerator && (
                      <>
                        <option value="moderator">Модератор смены</option>
                        <option value="admin">Администратор системы</option>
                      </>
                    )}
                  </select>
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowAddForm(false)}
                  className="px-3 py-1.5 bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 rounded-xl text-xs font-semibold hover:bg-slate-300 dark:hover:bg-slate-700 transition-colors"
                >
                  Отмена
                </button>
                <button
                  type="submit"
                  disabled={isLoading}
                  className="px-4 py-1.5 bg-sky-600 hover:bg-sky-500 text-white rounded-xl text-xs font-bold shadow-md shadow-sky-600/20 transition-all disabled:opacity-50"
                >
                  {isLoading ? 'Создание...' : 'Создать учётную запись'}
                </button>
              </div>
            </form>
          )}

          {/* Users Table */}
          <div className="border border-slate-200 dark:border-slate-800 rounded-2xl overflow-x-auto shadow-sm">
            <table className="w-full text-left text-xs min-w-[580px]">
              <thead className="bg-slate-100 dark:bg-slate-850 text-slate-600 dark:text-slate-300 font-extrabold uppercase text-[10px] tracking-wider border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="px-3 sm:px-4 py-2.5 sm:py-3">ФИО Диспетчера</th>
                  <th className="px-3 sm:px-4 py-2.5 sm:py-3">Логин</th>
                  <th className="px-4 py-3">Роль</th>
                  <th className="px-4 py-3">Статус</th>
                  <th className="px-4 py-3 text-right">Действия</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 bg-white dark:bg-slate-900">
                {users.map((u) => {
                  const isCurrent = currentUser && currentUser.id === u.id;
                  const isEditing = editingUserId === u.id;

                  if (isEditing) {
                    return (
                      <tr key={u.id} className="bg-amber-50/60 dark:bg-amber-950/20">
                        <td colSpan={5} className="p-4">
                          <div className="space-y-3">
                            <div className="flex items-center justify-between">
                              <span className="text-xs font-bold text-amber-900 dark:text-amber-300 flex items-center gap-1.5 uppercase tracking-wider">
                                <Edit3 className="w-3.5 h-3.5" />
                                Редактирование пользователя #{u.id}
                              </span>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3">
                              {/* ФИО */}
                              <div>
                                <label className="block text-[10px] font-bold text-slate-700 dark:text-slate-300 mb-1 whitespace-nowrap">
                                  ФИО диспетчера
                                </label>
                                <input
                                  type="text"
                                  value={editFullName}
                                  onChange={(e) => setEditFullName(e.target.value)}
                                  className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100 font-medium focus:ring-2 focus:ring-amber-500 focus:outline-none"
                                />
                              </div>

                              {/* Логин */}
                              <div>
                                <label className="block text-[10px] font-bold text-slate-700 dark:text-slate-300 mb-1 whitespace-nowrap">
                                  Логин
                                </label>
                                <input
                                  type="text"
                                  value={editUsername}
                                  onChange={(e) => setEditUsername(e.target.value)}
                                  className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100 font-medium focus:ring-2 focus:ring-amber-500 focus:outline-none"
                                />
                              </div>

                              {/* Новый пароль */}
                              <div>
                                <label className="block text-[10px] font-bold text-slate-700 dark:text-slate-300 mb-1 whitespace-nowrap">
                                  Новый пароль
                                </label>
                                <div className="relative flex items-center">
                                  <input
                                    type={showEditPassword ? 'text' : 'password'}
                                    value={editNewPassword}
                                    onChange={(e) => setEditNewPassword(e.target.value)}
                                    placeholder="Не менять (пусто)"
                                    className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl pl-2.5 pr-8 py-1.5 text-xs text-slate-900 dark:text-slate-100 font-medium focus:ring-2 focus:ring-amber-500 focus:outline-none"
                                  />
                                  <button
                                    type="button"
                                    onClick={() => setShowEditPassword(!showEditPassword)}
                                    className="absolute right-2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                                    tabIndex={-1}
                                  >
                                    {showEditPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                                  </button>
                                </div>
                              </div>

                              {/* Роль */}
                              <div>
                                <label className="block text-[10px] font-bold text-slate-700 dark:text-slate-300 mb-1 whitespace-nowrap">
                                  Роль
                                </label>
                                <select
                                  value={editRole}
                                  onChange={(e) => setEditRole(e.target.value)}
                                  disabled={isModerator}
                                  className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100 font-bold focus:ring-2 focus:ring-amber-500 focus:outline-none cursor-pointer disabled:opacity-75 disabled:cursor-not-allowed"
                                >
                                  <option value="dispatcher">Диспетчер</option>
                                  {!isModerator && (
                                    <>
                                      <option value="moderator">Модератор</option>
                                      <option value="admin">Администратор</option>
                                    </>
                                  )}
                                </select>
                              </div>
                            </div>

                            {/* Кнопки сохранения */}
                            <div className="flex items-center justify-end gap-2 pt-1">
                              <button
                                type="button"
                                onClick={cancelEditUser}
                                className="px-3 py-1 bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 rounded-xl text-xs font-semibold hover:bg-slate-300 dark:hover:bg-slate-700"
                              >
                                Отмена
                              </button>
                              <button
                                type="button"
                                onClick={() => handleSaveEditUser(u.id)}
                                disabled={isLoading}
                                className="flex items-center gap-1.5 px-4 py-1 bg-amber-600 hover:bg-amber-500 text-white rounded-xl text-xs font-bold shadow-md shadow-amber-600/20"
                              >
                                <Save className="w-3.5 h-3.5" />
                                <span>Сохранить</span>
                              </button>
                            </div>
                          </div>
                        </td>
                      </tr>
                    );
                  }

                  const canEdit = !isModerator || u.role === 'dispatcher' || isCurrent;
                  const canToggleStatus = !isCurrent && (!isModerator || u.role === 'dispatcher');

                  return (
                    <tr key={u.id} className="hover:bg-slate-50 dark:hover:bg-slate-850/50 transition-colors">
                      
                      {/* ФИО */}
                      <td className="px-4 py-3 font-bold text-slate-900 dark:text-slate-100">
                        {u.full_name}
                        {isCurrent && (
                          <span className="ml-2 text-[10px] px-1.5 py-0.5 bg-sky-100 dark:bg-sky-950 text-sky-700 dark:text-sky-300 rounded font-bold">
                            Вы
                          </span>
                        )}
                      </td>

                      {/* Логин */}
                      <td className="px-4 py-3 font-mono text-slate-600 dark:text-slate-400">
                        {u.username}
                      </td>

                      {/* Роль */}
                      <td className="px-4 py-3">
                        {u.role === 'admin' ? (
                          <span className="px-2 py-0.5 bg-purple-100 dark:bg-purple-950/60 border border-purple-200 dark:border-purple-800 text-purple-700 dark:text-purple-300 rounded-full text-[10px] font-extrabold">
                            Админ
                          </span>
                        ) : u.role === 'moderator' ? (
                          <span className="px-2 py-0.5 bg-sky-100 dark:bg-sky-950/60 border border-sky-200 dark:border-sky-800 text-sky-700 dark:text-sky-300 rounded-full text-[10px] font-bold">
                            Модератор
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 rounded-full text-[10px] font-semibold">
                            Диспетчер
                          </span>
                        )}
                      </td>

                      {/* Статус */}
                      <td className="px-4 py-3">
                        <button
                          onClick={() => canToggleStatus && handleToggleStatus(u)}
                          disabled={!canToggleStatus}
                          className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold transition-all ${
                            u.is_active
                              ? 'bg-emerald-100 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300'
                              : 'bg-rose-100 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300'
                          } ${canToggleStatus ? 'cursor-pointer hover:scale-105' : 'cursor-default opacity-70'}`}
                          title={
                            isCurrent
                              ? 'Нельзя отключить свой аккаунт'
                              : isModerator && u.role !== 'dispatcher'
                              ? 'Модератор не может отключать Администраторов и Модераторов'
                              : 'Нажмите для переключения'
                          }
                        >
                          {u.is_active ? 'Активен' : 'Отключен'}
                        </button>
                      </td>

                      {/* Действия */}
                      <td className="px-4 py-3 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          {/* Редактировать / Сменить пароль / Переименовать */}
                          <button
                            onClick={() => canEdit && startEditUser(u)}
                            disabled={!canEdit}
                            className={`p-1.5 rounded-lg transition-colors ${
                              canEdit
                                ? 'text-slate-500 hover:text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-950/50'
                                : 'text-slate-300 dark:text-slate-700 cursor-not-allowed opacity-40'
                            }`}
                            title={
                              canEdit
                                ? 'Редактировать ФИО, логин и пароль'
                                : 'Модератор не может редактировать учетные записи Администраторов и Модераторов'
                            }
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>

                          {/* Удалить (только Администратор) */}
                          {!isModerator && !isCurrent && (
                            <button
                              onClick={() => handleDelete(u.id, u.username)}
                              className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/50 rounded-lg transition-colors"
                              title="Удалить пользователя"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>

                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ========================================================== */}
      {/* ВКЛАДКА 2: ЖУРНАЛ СОБЫТИЙ И ОШИБОК */}
      {/* ========================================================== */}
      {activeTab === 'logs' && (
        <div className="space-y-4">
          
          {/* Сводные KPI карточки */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="p-3 bg-slate-50 dark:bg-slate-850/60 border border-slate-200 dark:border-slate-800 rounded-xl flex items-center justify-between">
              <div>
                <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Всего записей</p>
                <p className="text-lg font-black text-slate-900 dark:text-slate-100 mt-0.5">{logStats.total}</p>
              </div>
              <Terminal className="w-5 h-5 text-slate-400" />
            </div>

            <div className={`p-3 border rounded-xl flex items-center justify-between transition-colors ${
              logStats.error > 0 
                ? 'bg-rose-50/70 dark:bg-rose-950/30 border-rose-200 dark:border-rose-900/50 text-rose-800 dark:text-rose-200' 
                : 'bg-slate-50 dark:bg-slate-850/60 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300'
            }`}>
              <div>
                <p className="text-[11px] font-medium opacity-80">Ошибок (ERROR)</p>
                <p className="text-lg font-black mt-0.5">{logStats.error}</p>
              </div>
              <AlertCircle className={`w-5 h-5 ${logStats.error > 0 ? 'text-rose-500' : 'text-slate-400'}`} />
            </div>

            <div className="p-3 bg-amber-50/40 dark:bg-amber-950/20 border border-amber-200/70 dark:border-amber-900/40 rounded-xl flex items-center justify-between">
              <div>
                <p className="text-[11px] font-medium text-amber-700 dark:text-amber-300">Предупреждений</p>
                <p className="text-lg font-black text-amber-900 dark:text-amber-100 mt-0.5">{logStats.warn}</p>
              </div>
              <AlertTriangle className="w-5 h-5 text-amber-500" />
            </div>

            <div className="p-3 bg-sky-50/40 dark:bg-sky-950/20 border border-sky-200/70 dark:border-sky-900/40 rounded-xl flex items-center justify-between">
              <div>
                <p className="text-[11px] font-medium text-sky-700 dark:text-sky-300">Информационных</p>
                <p className="text-lg font-black text-sky-900 dark:text-sky-100 mt-0.5">{logStats.info}</p>
              </div>
              <Info className="w-5 h-5 text-sky-500" />
            </div>
          </div>

          {/* Панель фильтров и управления */}
          <div className="p-2.5 sm:p-3 bg-slate-50 dark:bg-slate-850/40 border border-slate-200 dark:border-slate-800 rounded-2xl space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2.5 sm:gap-3">
              
              {/* Фильтры: Уровень, Модуль, Поиск */}
              <div className="flex flex-wrap items-center gap-2 flex-1 min-w-0 w-full sm:min-w-[280px]">
                {/* Уровень */}
                <div className="flex items-center gap-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-2.5 py-1 text-xs max-w-full min-w-0">
                  <Filter className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  <select
                    value={logFilterLevel}
                    onChange={(e) => {
                      const val = e.target.value;
                      setLogFilterLevel(val);
                      loadLogs({ level: val !== 'ALL' ? val : undefined });
                    }}
                    className="bg-transparent text-slate-800 dark:text-slate-200 font-bold focus:outline-none cursor-pointer text-xs min-w-0 max-w-full"
                  >
                    <option value="ALL">Все уровни</option>
                    <option value="ERROR">🔴 Ошибки (ERROR)</option>
                    <option value="WARN">🟡 Предупреждения (WARN)</option>
                    <option value="INFO">🔵 Информация (INFO)</option>
                  </select>
                </div>

                {/* Модуль */}
                <div className="flex items-center gap-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-2.5 py-1 text-xs max-w-full min-w-0">
                  <Server className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  <select
                    value={logFilterModule}
                    onChange={(e) => {
                      const val = e.target.value;
                      setLogFilterModule(val);
                      loadLogs({ module: val !== 'all' ? val : undefined });
                    }}
                    className="bg-transparent text-slate-800 dark:text-slate-200 font-bold focus:outline-none cursor-pointer text-xs min-w-0 max-w-full"
                  >
                    <option value="all">Все модули</option>
                    <option value="aviabit">AviaBit (Парсер)</option>
                    <option value="auth">Авторизация (Auth)</option>
                    <option value="shift">Смена (Shift)</option>
                    <option value="client">Клиент (JS UI)</option>
                    <option value="system">Система (System)</option>
                    <option value="db">База данных (DB)</option>
                  </select>
                </div>

                {/* Поиск */}
                <div className="relative flex-1 min-w-[140px] w-full sm:w-auto">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={logSearch}
                    onChange={(e) => setLogSearch(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && loadLogs()}
                    placeholder="Поиск по тексту или логину..."
                    className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl pl-8 pr-3 py-1 text-xs text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-sky-500 font-medium"
                  />
                </div>
              </div>

              {/* Настройки срока хранения логов (3 / 7 / 14 / 30 дней) */}
              <div className="flex items-center justify-between sm:justify-start gap-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-1 text-xs w-full sm:w-auto">
                <div className="flex items-center gap-2">
                  <Clock className="w-3.5 h-3.5 text-sky-500 shrink-0" />
                  <span className="text-slate-500 dark:text-slate-400 text-[11px] font-medium whitespace-nowrap">
                    Хранить логи:
                  </span>
                </div>
                <select
                  value={retentionDays}
                  disabled={isChangingRetention || isModerator}
                  onChange={(e) => handleRetentionChange(Number(e.target.value))}
                  className="bg-transparent text-slate-900 dark:text-slate-100 font-extrabold focus:outline-none cursor-pointer text-xs disabled:opacity-75 disabled:cursor-not-allowed"
                  title={isModerator ? 'Срок хранения настраивается только Администратором' : 'Выбрать срок авторотации логов'}
                >
                  <option value={3}>3 дня</option>
                  <option value={7}>7 дней (стандарт)</option>
                  <option value={14}>14 дней</option>
                  <option value={30}>30 дней</option>
                </select>
              </div>

              {/* Кнопки действий */}
              <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
                <button
                  onClick={() => loadLogs()}
                  disabled={logsLoading}
                  className="p-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl text-xs font-semibold transition-colors disabled:opacity-50"
                  title="Обновить журнал логов"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${logsLoading ? 'animate-spin' : ''}`} />
                </button>

                <button
                  onClick={handleExportLogs}
                  disabled={logs.length === 0}
                  className="flex items-center gap-1.5 px-3 py-1.5 bg-sky-50 dark:bg-sky-950/60 border border-sky-200 dark:border-sky-800 text-sky-700 dark:text-sky-300 hover:bg-sky-100 dark:hover:bg-sky-900/60 rounded-xl text-xs font-bold transition-colors disabled:opacity-40"
                  title="Скачать логи в файл .txt"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Экспорт</span>
                </button>

                {!isModerator && (
                  <button
                    onClick={() => handleClearLogs(false)}
                    className="flex items-center gap-1.5 px-3 py-1.5 bg-slate-100 dark:bg-slate-800 hover:bg-rose-50 dark:hover:bg-rose-950/40 hover:text-rose-600 dark:hover:text-rose-300 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 rounded-xl text-xs font-semibold transition-colors"
                    title="Очистить устаревшие записи (только Администратор)"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Очистить старые</span>
                  </button>
                )}
              </div>

            </div>
          </div>

          {/* Таблица логов */}
          <div className="border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden shadow-sm bg-white dark:bg-slate-900">
            <div className="max-h-[460px] overflow-y-auto overflow-x-auto">
              <table className="w-full text-left text-xs min-w-[700px]">
                <thead className="sticky top-0 z-10 bg-slate-100 dark:bg-slate-850 text-slate-600 dark:text-slate-300 font-extrabold uppercase text-[10px] tracking-wider border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="px-3 py-2.5 w-[140px]">Время (МСК)</th>
                    <th className="px-3 py-2.5 w-[90px]">Уровень</th>
                    <th className="px-3 py-2.5 w-[110px]">Модуль</th>
                    <th className="px-3 py-2.5 w-[120px]">Пользователь / IP</th>
                    <th className="px-3 py-2.5">Сообщение события / Ошибка</th>
                    <th className="px-3 py-2.5 w-[80px] text-right">Детали</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {logs.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="text-center py-12 text-slate-400 font-medium">
                        {logsLoading ? (
                          <div className="flex flex-col items-center justify-center gap-2">
                            <RefreshCw className="w-6 h-6 animate-spin text-sky-500" />
                            <span>Загрузка журнала событий...</span>
                          </div>
                        ) : (
                          'Записи событий или ошибок за выбранный период не найдены'
                        )}
                      </td>
                    </tr>
                  ) : (
                    logs.map((log) => {
                      const hasDetails = Boolean(log.details);
                      const isError = (log.level || '').toUpperCase().includes('ERROR') || (log.level || '').toUpperCase().includes('CRIT');

                      return (
                        <tr 
                          key={log.id} 
                          className={`transition-colors ${
                            isError 
                              ? 'bg-rose-50/30 dark:bg-rose-950/10 hover:bg-rose-50/60 dark:hover:bg-rose-950/20' 
                              : 'hover:bg-slate-50 dark:hover:bg-slate-850/50'
                          }`}
                        >
                          {/* Время */}
                          <td className="px-3 py-2 font-mono text-[11px] text-slate-500 dark:text-slate-400 whitespace-nowrap">
                            {log.created_at ? log.created_at.replace('T', ' ').slice(0, 19) : '-'}
                          </td>

                          {/* Уровень */}
                          <td className="px-3 py-2 whitespace-nowrap">
                            {getLevelBadge(log.level)}
                          </td>

                          {/* Модуль */}
                          <td className="px-3 py-2 whitespace-nowrap">
                            {getModuleBadge(log.module)}
                          </td>

                          {/* Пользователь и IP */}
                          <td className="px-3 py-2">
                            <div className="font-bold text-slate-900 dark:text-slate-100 truncate max-w-[110px]" title={log.username || 'система'}>
                              {log.username || 'система'}
                            </div>
                            {log.ip_address && (
                              <div className="text-[10px] font-mono text-slate-400 truncate" title={log.ip_address}>
                                {log.ip_address}
                              </div>
                            )}
                          </td>

                          {/* Сообщение */}
                          <td className="px-3 py-2">
                            <div className={`font-semibold text-xs ${isError ? 'text-rose-900 dark:text-rose-200' : 'text-slate-800 dark:text-slate-200'}`}>
                              {log.message}
                            </div>
                          </td>

                          {/* Кнопка подробностей */}
                          <td className="px-3 py-2 text-right whitespace-nowrap">
                            {hasDetails ? (
                              <button
                                onClick={() => setSelectedLogDetail(log)}
                                className="px-2 py-1 bg-slate-100 dark:bg-slate-800 hover:bg-sky-100 dark:hover:bg-sky-950 text-slate-700 dark:text-slate-300 hover:text-sky-600 dark:hover:text-sky-400 rounded-lg text-[10px] font-bold transition-colors inline-flex items-center gap-1"
                                title="Просмотреть стектрейс или подробности"
                              >
                                <span>Стек</span>
                                <ChevronRight className="w-3 h-3" />
                              </button>
                            ) : (
                              <span className="text-[10px] text-slate-400">—</span>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>

        </div>
      )}

      {/* ========================================================== */}
      {/* ВКЛАДКА 3: ПОСМЕННЫЕ АРХИВЫ (РЕЗЕРВНЫЕ СНИМКИ) */}
      {/* ========================================================== */}
      {activeTab === 'archives' && (
        <div className="space-y-4">
          
          {/* Action Toolbar */}
          <div className="bg-slate-50 dark:bg-slate-850/60 p-3 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              {/* Поиск и диапазон дат */}
              <div className="flex flex-wrap items-center gap-2 flex-1 min-w-0">
                <div className="relative flex-1 min-w-[180px] max-w-xs">
                  <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    placeholder="Поиск по дате, смене или диспетчеру..."
                    value={archiveSearch}
                    onChange={(e) => setArchiveSearch(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && loadArchives({ append: false })}
                    className="w-full pl-9 pr-7 py-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-xs focus:ring-2 focus:ring-sky-500 focus:outline-none"
                  />
                  {archiveSearch && (
                    <button 
                      onClick={() => {
                        setArchiveSearch('');
                        loadArchives({ append: false, search: '' });
                      }}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-1.5 text-xs">
                  <span className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">с</span>
                  <input
                    type="date"
                    value={archiveDateFrom}
                    onChange={(e) => {
                      const val = e.target.value;
                      setArchiveDateFrom(val);
                      loadArchives({ append: false, dateFrom: val });
                    }}
                    className="px-2 py-1 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-xs font-mono text-slate-800 dark:text-slate-200 focus:ring-2 focus:ring-sky-500 focus:outline-none"
                  />
                  <span className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">по</span>
                  <input
                    type="date"
                    value={archiveDateTo}
                    onChange={(e) => {
                      const val = e.target.value;
                      setArchiveDateTo(val);
                      loadArchives({ append: false, dateTo: val });
                    }}
                    className="px-2 py-1 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-xs font-mono text-slate-800 dark:text-slate-200 focus:ring-2 focus:ring-sky-500 focus:outline-none"
                  />
                  {(archiveSearch || archiveDateFrom || archiveDateTo) && (
                    <button
                      type="button"
                      onClick={() => {
                        setArchiveSearch('');
                        setArchiveDateFrom('');
                        setArchiveDateTo('');
                        loadArchives({ append: false, search: '', dateFrom: '', dateTo: '' });
                      }}
                      className="px-2 py-1 text-[11px] font-bold text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg"
                      title="Сбросить фильтры"
                    >
                      Сброс
                    </button>
                  )}
                </div>
              </div>

              {/* Срок хранения, объём и действия */}
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center gap-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1 text-[11px]">
                  <Database className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                  <span className="text-slate-500 dark:text-slate-400">Снимков:</span>
                  <strong className="text-slate-900 dark:text-slate-100">{archivesTotal}</strong>
                  <span className="text-slate-300 dark:text-slate-700">|</span>
                  <strong className="font-mono text-sky-600 dark:text-sky-400">{formatBytes(archivesTotalSizeBytes)}</strong>
                </div>

                <div className="flex items-center gap-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1 text-xs">
                  <Clock className="w-3.5 h-3.5 text-sky-500 shrink-0" />
                  <span className="text-slate-500 dark:text-slate-400 text-[11px] font-medium whitespace-nowrap">
                    Хранить:
                  </span>
                  <select
                    value={archiveRetentionDays}
                    disabled={isChangingArchiveRetention || isModerator}
                    onChange={(e) => handleArchiveRetentionChange(e.target.value)}
                    className="bg-transparent text-slate-900 dark:text-slate-100 font-extrabold focus:outline-none cursor-pointer text-xs disabled:opacity-75 disabled:cursor-not-allowed"
                    title={isModerator ? 'Срок хранения настраивается только Администратором' : 'Выбрать срок хранения архивов смен'}
                  >
                    <option value={0}>Бессрочно</option>
                    <option value={30}>30 дней</option>
                    <option value={90}>3 месяца (90 дн.)</option>
                    <option value={180}>6 месяцев (180 дн.)</option>
                    <option value={365}>1 год (365 дн.)</option>
                  </select>
                </div>

                {archiveRetentionDays > 0 && !isModerator && (
                  <button
                    type="button"
                    onClick={handleCleanupOldArchives}
                    disabled={archivesLoading}
                    className="flex items-center gap-1 px-2.5 py-1.5 bg-white dark:bg-slate-900 hover:bg-rose-50 dark:hover:bg-rose-950/40 hover:text-rose-600 dark:hover:text-rose-300 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 rounded-lg text-xs font-semibold transition-colors"
                    title={`Удалить архивы старше ${archiveRetentionDays} дн.`}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Очистить старые</span>
                  </button>
                )}

                <button
                  onClick={() => loadArchives({ append: false })}
                  disabled={archivesLoading}
                  className="flex items-center gap-1.5 px-3 py-1.5 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 rounded-lg text-xs font-bold transition-all border border-slate-200 dark:border-slate-700"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${archivesLoading ? 'animate-spin' : ''}`} />
                  <span>Обновить</span>
                </button>
              </div>
            </div>
          </div>

          {/* Список архивных снимков */}
          <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden shadow-sm">
            <div className="overflow-x-auto max-h-[55vh]">
              <table className="w-full text-left border-collapse text-xs min-w-[700px]">
                <thead>
                  <tr className="bg-slate-50 dark:bg-slate-850/90 border-b border-slate-200 dark:border-slate-800 text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider sticky top-0 z-10">
                    <th className="px-3.5 py-2.5"># ID</th>
                    <th className="px-3.5 py-2.5">Интервал смены</th>
                    <th className="px-3.5 py-2.5">Диспетчер</th>
                    <th className="px-3.5 py-2.5">Причина снимка</th>
                    <th className="px-3.5 py-2.5 text-center">Рейсов / Объём</th>
                    <th className="px-3.5 py-2.5">Дата и время</th>
                    <th className="px-3.5 py-2.5 text-right">Действия</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60">
                  {archivesLoading ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-8 text-center text-slate-400">
                        <RefreshCw className="w-5 h-5 animate-spin mx-auto mb-2 text-sky-500" />
                        <span>Загрузка архивов смен...</span>
                      </td>
                    </tr>
                  ) : archives.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-8 text-center text-slate-400">
                        <Archive className="w-6 h-6 mx-auto mb-2 text-slate-300 dark:text-slate-600" />
                        <div className="font-bold text-sm text-slate-600 dark:text-slate-400">Архив пуст</div>
                        <div className="text-[11px] mt-1">Резервные снимки создаются автоматически при каждой передаче смены</div>
                      </td>
                    </tr>
                  ) : (
                    archives.map(a => (
                        <tr key={a.id} className="hover:bg-slate-50 dark:hover:bg-slate-850/50 transition-colors">
                          <td className="px-3.5 py-2.5 font-mono text-[11px] text-slate-400 font-bold">
                            #{a.id}
                          </td>
                          <td className="px-3.5 py-2.5 font-bold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                            <span className="inline-flex items-center gap-1.5">
                              <Calendar className="w-3.5 h-3.5 text-sky-500" />
                              {a.date_interval}
                            </span>
                          </td>
                          <td className="px-3.5 py-2.5 font-medium text-slate-700 dark:text-slate-300">
                            {a.dispatcher_name}
                          </td>
                          <td className="px-3.5 py-2.5 whitespace-nowrap">
                            {a.snapshot_reason === 'handover' ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-50 dark:bg-indigo-950/70 border border-indigo-200 dark:border-indigo-800 text-indigo-700 dark:text-indigo-300">
                                🔄 Сдача смены
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400">
                                💾 Ручной снимок
                              </span>
                            )}
                          </td>
                          <td className="px-3.5 py-2.5 text-center whitespace-nowrap">
                            <span className="inline-block px-2 py-0.5 rounded-full text-[11px] font-extrabold bg-sky-100 dark:bg-sky-950/70 text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-800">
                              {a.flights_count}
                            </span>
                            {a.size_bytes > 0 && (
                              <div className="text-[10px] font-mono text-slate-400 mt-0.5">
                                {formatBytes(a.size_bytes)}
                              </div>
                            )}
                          </td>
                          <td className="px-3.5 py-2.5 font-mono text-[11px] text-slate-500 dark:text-slate-400 whitespace-nowrap">
                            {a.created_at ? a.created_at.slice(0, 19) : '-'}
                          </td>
                          <td className="px-3.5 py-2.5 text-right whitespace-nowrap">
                            <div className="flex items-center justify-end gap-1.5">
                              <button
                                onClick={() => handleViewArchiveDetail(a.id)}
                                disabled={archiveDetailLoading}
                                className="px-2.5 py-1 bg-sky-50 dark:bg-sky-950/60 hover:bg-sky-100 dark:hover:bg-sky-900 border border-sky-200 dark:border-sky-800 text-sky-700 dark:text-sky-300 rounded-lg text-xs font-bold transition-all inline-flex items-center gap-1"
                                title="Просмотреть полный состав рейсов смены и историю правок"
                              >
                                <Eye className="w-3.5 h-3.5" />
                                <span>Состав</span>
                              </button>
                              {!isModerator && (
                                <button
                                  onClick={() => handleDeleteArchive(a.id, a.date_interval)}
                                  className="p-1.5 text-rose-500 hover:text-rose-700 hover:bg-rose-50 dark:hover:bg-rose-950/50 rounded-lg transition-colors"
                                  title="Удалить архивный снимок (только Администратор)"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))
                  )}
                </tbody>
              </table>
            </div>

            {archivesTotal > 0 && (
              <div className="px-4 py-2.5 bg-slate-50 dark:bg-slate-850/80 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                <span>
                  Показано <strong className="text-slate-900 dark:text-slate-100">{archives.length}</strong> из{' '}
                  <strong className="text-slate-900 dark:text-slate-100">{archivesTotal}</strong> снимков
                </span>
                {archives.length < archivesTotal && (
                  <button
                    type="button"
                    onClick={() => loadArchives({ append: true })}
                    disabled={archivesLoadingMore}
                    className="px-3 py-1 bg-sky-600 hover:bg-sky-500 text-white rounded-lg text-xs font-bold transition-colors disabled:opacity-50 inline-flex items-center gap-1.5"
                  >
                    {archivesLoadingMore && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
                    <span>{archivesLoadingMore ? 'Загрузка...' : 'Загрузить ещё'}</span>
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ========================================================== */}
      {/* ВКЛАДКА 4: TELEGRAM-ОПОВЕЩЕНИЯ */}
      {/* ========================================================== */}
      {activeTab === 'telegram' && (
        <div className="space-y-4">
          
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            
            {/* Левая колонка: Форма настроек */}
            <div className="lg:col-span-2 bg-white dark:bg-slate-900 p-3.5 sm:p-5 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm space-y-4 min-w-0">
              <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 rounded-lg bg-sky-500/10 border border-sky-500/30 text-sky-600 dark:text-sky-400 flex items-center justify-center">
                    <Send className="w-4 h-4" />
                  </div>
                  <div>
                    <h4 className="font-extrabold text-sm text-slate-900 dark:text-slate-100">Интеграция с Telegram-ботом</h4>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">Мгновенные оповещения в дежурный чат или канал</p>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={loadTelegramSettings}
                    disabled={tgLoading}
                    className="p-1.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors"
                    title="Обновить данные"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${tgLoading ? 'animate-spin' : ''}`} />
                  </button>
                </div>
              </div>

              {isModerator && (
                <div className="p-3 bg-sky-50 dark:bg-sky-950/40 border border-sky-200 dark:border-sky-800 rounded-xl text-xs text-sky-800 dark:text-sky-300 font-medium flex items-center gap-2">
                  <Info className="w-4 h-4 text-sky-500 shrink-0" />
                  <span>В режиме Модератора доступна проверка связи (отправка теста). Токен бота и Chat ID защищены и настраиваются только Администратором.</span>
                </div>
              )}

              <form onSubmit={handleSaveTelegram} className="space-y-4">
                {/* Bot Token */}
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                    Telegram Bot Token {!isModerator && <span className="text-rose-500">*</span>}
                  </label>
                  <div className="relative">
                    <input
                      type={showTgToken && !isModerator ? "text" : "password"}
                      value={isModerator ? "" : tgBotToken}
                      onChange={(e) => setTgBotToken(e.target.value)}
                      disabled={isModerator}
                      placeholder={isModerator ? "•••••••••••••••••••• (скрыто для безопасности)" : "Например: 1234567890:ABCdefGHIjklMNOpqrsTUVwxyz"}
                      className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-850 border border-slate-300 dark:border-slate-700 rounded-xl text-xs font-mono focus:ring-2 focus:ring-sky-500 focus:outline-none pr-10 disabled:opacity-75 disabled:cursor-not-allowed"
                    />
                    {!isModerator && (
                      <button
                        type="button"
                        onClick={() => setShowTgToken(!showTgToken)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                      >
                        {showTgToken ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-400 mt-1">
                    Токен выдается ботом <span className="font-semibold text-sky-600 dark:text-sky-400">@BotFather</span> при создании бота
                  </p>
                </div>

                {/* Chat ID */}
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                    Chat ID / ID группы / ID канала {!isModerator && <span className="text-rose-500">*</span>}
                  </label>
                  <input
                    type="text"
                    value={tgChatId}
                    onChange={(e) => setTgChatId(e.target.value)}
                    disabled={isModerator}
                    placeholder={isModerator ? "••••••••" : "Например: -1001987654321 или 123456789"}
                    className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-850 border border-slate-300 dark:border-slate-700 rounded-xl text-xs font-mono focus:ring-2 focus:ring-sky-500 focus:outline-none disabled:opacity-75 disabled:cursor-not-allowed"
                  />
                  <p className="text-[11px] text-slate-400 mt-1">
                    Для групп начинается с <code className="text-xs text-sky-600 dark:text-sky-400">-100...</code>. Узнать свой ID можно через <span className="font-semibold text-sky-600 dark:text-sky-400">@userinfobot</span>
                  </p>
                </div>

                {/* Категории уведомлений */}
                <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
                  <span className="block text-xs font-bold text-slate-800 dark:text-slate-200">
                    Категории отправляемых уведомлений:
                  </span>

                  <label className="flex items-center gap-3 p-2.5 bg-slate-50 dark:bg-slate-850/60 rounded-xl border border-slate-200 dark:border-slate-800 cursor-pointer hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors">
                    <input
                      type="checkbox"
                      checked={tgNotifyErrors}
                      onChange={(e) => setTgNotifyErrors(e.target.checked)}
                      disabled={isModerator}
                      className="w-4 h-4 rounded text-sky-600 focus:ring-sky-500 border-slate-300 disabled:cursor-not-allowed"
                    />
                    <div>
                      <div className="font-bold text-xs text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                        <AlertCircle className="w-3.5 h-3.5 text-rose-500" />
                        Критические ошибки и аварии
                      </div>
                      <div className="text-[11px] text-slate-400">
                        Оповещение о фатальных сбоях бэкенда и ошибках интерфейса диспетчеров
                      </div>
                    </div>
                  </label>

                  <label className="flex items-center gap-3 p-2.5 bg-slate-50 dark:bg-slate-850/60 rounded-xl border border-slate-200 dark:border-slate-800 cursor-pointer hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors">
                    <input
                      type="checkbox"
                      checked={tgNotifyHandover}
                      onChange={(e) => setTgNotifyHandover(e.target.checked)}
                      disabled={isModerator}
                      className="w-4 h-4 rounded text-sky-600 focus:ring-sky-500 border-slate-300 disabled:cursor-not-allowed"
                    />
                    <div>
                      <div className="font-bold text-xs text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                        <CheckCircle2 className="w-3.5 h-3.5 text-indigo-500" />
                        Сдача и приёмка смен
                      </div>
                      <div className="text-[11px] text-slate-400">
                        Сводка с именами диспетчеров, количеством активных рейсов и заметками смены
                      </div>
                    </div>
                  </label>

                  <label className="flex items-center gap-3 p-2.5 bg-slate-50 dark:bg-slate-850/60 rounded-xl border border-slate-200 dark:border-slate-800 cursor-pointer hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors">
                    <input
                      type="checkbox"
                      checked={tgNotifyAviabit}
                      onChange={(e) => setTgNotifyAviabit(e.target.checked)}
                      disabled={isModerator}
                      className="w-4 h-4 rounded text-sky-600 focus:ring-sky-500 border-slate-300 disabled:cursor-not-allowed"
                    />
                    <div>
                      <div className="font-bold text-xs text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                        <AlertTriangle className="w-3.5 h-3.5 text-amber-500" />
                        Сбои парсера AviaBit
                      </div>
                      <div className="text-[11px] text-slate-400">
                        Предупреждения о разрыве сессии, смене пароля или сетевых сбоях AviaBit
                      </div>
                    </div>
                  </label>
                </div>

                {/* Результат теста */}
                {tgTestResult && (
                  <div className={`p-3 rounded-xl border text-xs font-semibold flex items-center gap-2 animate-in fade-in ${
                    tgTestResult.success
                      ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300'
                      : 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300'
                  }`}>
                    {tgTestResult.success ? <Check className="w-4 h-4 text-emerald-500 shrink-0" /> : <AlertCircle className="w-4 h-4 text-rose-500 shrink-0" />}
                    <span>{tgTestResult.message}</span>
                  </div>
                )}

                {/* Кнопки действий */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={handleTestTelegram}
                    disabled={tgTesting || (!isModerator && (!tgBotToken.trim() || !tgChatId.trim()))}
                    className="flex items-center gap-1.5 px-3.5 py-2 bg-slate-100 dark:bg-slate-800 hover:bg-sky-50 dark:hover:bg-sky-950/50 text-slate-800 dark:text-slate-200 hover:text-sky-600 dark:hover:text-sky-400 border border-slate-300 dark:border-slate-700 rounded-xl text-xs font-bold transition-all disabled:opacity-50"
                  >
                    <Send className={`w-3.5 h-3.5 ${tgTesting ? 'animate-pulse' : ''}`} />
                    <span>{tgTesting ? 'Отправка теста...' : 'Проверить связь (Тест)'}</span>
                  </button>

                  {!isModerator && (
                    <button
                      type="submit"
                      disabled={tgSaving}
                      className="flex items-center gap-1.5 px-4 py-2 bg-sky-600 hover:bg-sky-500 active:bg-sky-700 text-white rounded-xl text-xs font-bold shadow-md shadow-sky-600/20 transition-all disabled:opacity-50"
                    >
                      <Save className="w-3.5 h-3.5" />
                      <span>{tgSaving ? 'Сохранение...' : 'Сохранить настройки'}</span>
                    </button>
                  )}
                </div>
              </form>
            </div>

            {/* Правая колонка: Инструкция по настройке */}
            <div className="bg-slate-50 dark:bg-slate-850/60 p-3.5 sm:p-5 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-3.5 text-xs text-slate-600 dark:text-slate-300 min-w-0">
              <h4 className="font-extrabold text-xs text-slate-900 dark:text-slate-100 uppercase tracking-wider flex items-center gap-1.5">
                <HelpCircle className="w-4 h-4 text-sky-500" />
                Инструкция по настройке
              </h4>

              <ol className="list-decimal pl-4 space-y-2 text-[11px] leading-relaxed">
                <li>
                  Откройте в Telegram бота <strong className="text-slate-900 dark:text-slate-100">@BotFather</strong> и отправьте команду <code className="px-1 py-0.5 bg-slate-200 dark:bg-slate-800 rounded font-mono">/newbot</code>.
                </li>
                <li>
                  Придумайте имя и юзернейм (например, <code className="px-1 py-0.5 bg-slate-200 dark:bg-slate-800 rounded font-mono">AeroPlanNotifier_bot</code>).
                </li>
                <li>
                  Скопируйте выданный <strong className="text-slate-900 dark:text-slate-100">HTTP API Token</strong> и вставьте в поле выше.
                </li>
                <li>
                  Добавьте созданного бота в ваш рабочий чат или канал диспетчеров (для канала назначьте бота администратором с правом публикации).
                </li>
                <li>
                  Узнайте ID чата через бота <strong className="text-slate-900 dark:text-slate-100">@userinfobot</strong> и вставьте в поле <em>Chat ID</em>.
                </li>
                <li>
                  Нажмите кнопку <strong className="text-sky-600 dark:text-sky-400">«Проверить связь»</strong> для отправки пробного уведомления.
                </li>
              </ol>

              <div className="p-3 bg-sky-50 dark:bg-sky-950/40 border border-sky-200 dark:border-sky-800 rounded-xl text-[11px] text-sky-800 dark:text-sky-300">
                <strong>Безопасность:</strong> Токен и Chat ID хранятся в защищенной базе данных на сервере и не попадают в исходный код программы.
              </div>
            </div>

          </div>

        </div>
      )}

      {/* ========================================================== */}
      {/* ВКЛАДКА 6: ШЛЮЗ И УЧЕТНЫЕ ЗАПИСИ AVIABIT (РАЗДЕЛЬНЫЕ)      */}
      {/* ========================================================== */}
      {activeTab === 'aviabit' && (
        <div className="space-y-4">
          {avbLoading ? (
            <div className="py-16 text-center text-slate-400 flex items-center justify-center gap-2 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800">
              <RefreshCw className="w-5 h-5 animate-spin text-sky-500" />
              <span className="text-sm font-medium">Загрузка настроек шлюзов AviaBit...</span>
            </div>
          ) : (
            <form onSubmit={handleSaveAviabit} className="space-y-4">
              {/* КАРТОЧКА 0: РОССИЙСКИЙ ОБЛАЧНЫЙ ШЛЮЗ (YANDEX CLOUD RELAY) */}
              <div className="bg-white dark:bg-slate-900 p-3.5 sm:p-5 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm space-y-3 min-w-0">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-slate-100 dark:border-slate-800">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-9 h-9 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                      <Server className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <h4 className="font-extrabold text-sm text-slate-900 dark:text-slate-100">Российский облачный шлюз (Yandex Cloud Relay)</h4>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">Обход блокировки IP хостинга Beget для всех ПК и телефонов (оставьте пустым для прямого подключения)</p>
                    </div>
                  </div>
                  <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-bold shrink-0 ${
                    avbRelayUrl.trim()
                      ? 'bg-emerald-100 dark:bg-emerald-950/80 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-500 border border-slate-200 dark:border-slate-700'
                  }`}>
                    <span className={`w-1.5 h-1.5 rounded-full ${avbRelayUrl.trim() ? 'bg-emerald-500 animate-pulse' : 'bg-slate-400'}`} />
                    {avbRelayUrl.trim() ? 'Шлюз активен (РФ)' : 'Прямое подключение'}
                  </span>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">
                      URL облачной функции (HTTPS)
                    </label>
                    <input
                      type="text"
                      value={avbRelayUrl}
                      onChange={(e) => setAvbRelayUrl(e.target.value)}
                      placeholder="https://functions.yandexcloud.net/d4e..."
                      className="w-full px-3 py-2 text-xs font-mono rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">
                      Секретный ключ (RELAY_SECRET)
                    </label>
                    <div className="relative">
                      <input
                        type={showAvbRelaySecret ? 'text' : 'password'}
                        value={avbRelaySecret}
                        onChange={(e) => setAvbRelaySecret(e.target.value)}
                        placeholder="Тот же ключ, что в переменных функции"
                        className="w-full px-3 py-2 pr-9 text-xs font-mono rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                      />
                      <button
                        type="button"
                        onClick={() => setShowAvbRelaySecret(!showAvbRelaySecret)}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                      >
                        {showAvbRelaySecret ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <button
                    type="button"
                    onClick={handleTestRelay}
                    disabled={avbRelayTesting || !avbRelayUrl.trim()}
                    className="flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-bold bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl shadow-sm transition-all disabled:opacity-50"
                  >
                    <Activity className={`w-3.5 h-3.5 ${avbRelayTesting ? 'animate-spin' : ''}`} />
                    <span>{avbRelayTesting ? 'Проверка шлюза...' : 'Проверить шлюз'}</span>
                  </button>

                  {avbRelayTestResult && (
                    <div className={`text-[11px] px-2.5 py-1.5 rounded-xl font-mono ${
                      avbRelayTestResult.ok
                        ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-200 border border-emerald-200 dark:border-emerald-800'
                        : 'bg-rose-50 text-rose-800 dark:bg-rose-950/50 dark:text-rose-200 border border-rose-200 dark:border-rose-800'
                    }`}>
                      {avbRelayTestResult.message}
                    </div>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                
                {/* КАРТОЧКА 1: NORDWIND AIRLINES */}
                <div className="bg-white dark:bg-slate-900 p-3.5 sm:p-5 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm space-y-4 min-w-0">
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-9 h-9 rounded-xl bg-sky-500/10 border border-sky-500/30 text-sky-600 dark:text-sky-400 flex items-center justify-center shrink-0">
                        <Plane className="w-5 h-5" />
                      </div>
                      <div className="min-w-0">
                        <h4 className="font-extrabold text-sm text-slate-900 dark:text-slate-100">Nordwind Airlines</h4>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">Шлюз суточного плана и центровки N4</p>
                      </div>
                    </div>

                    <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-bold shrink-0 ${
                      avbHasNwSession
                        ? 'bg-emerald-100 dark:bg-emerald-950/80 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-500 border border-slate-200 dark:border-slate-700'
                    }`}>
                      <span className={`w-1.5 h-1.5 rounded-full ${avbHasNwSession ? 'bg-emerald-500 animate-pulse' : 'bg-slate-400'}`} />
                      {avbHasNwSession ? 'Кука активна' : 'Нет сессии'}
                    </span>
                  </div>

                  <div className="space-y-3">
                    {/* Логин NW */}
                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">
                        Логин AviaBit (Nordwind)
                      </label>
                      <input
                        type="text"
                        value={avbNwUsername}
                        onChange={(e) => setAvbNwUsername(e.target.value)}
                        placeholder="a.zubkov"
                        className="w-full px-3 py-2 text-xs font-mono rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-500 font-bold"
                      />
                    </div>

                    {/* Пароль NW */}
                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">
                        Пароль учетной записи (Nordwind)
                      </label>
                      <div className="relative">
                        <input
                          type={showAvbNwPassword ? 'text' : 'password'}
                          value={avbNwPassword}
                          onChange={(e) => setAvbNwPassword(e.target.value)}
                          placeholder="Введите пароль"
                          className="w-full px-3 py-2 pr-9 text-xs font-mono rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-500 font-bold"
                        />
                        <button
                          type="button"
                          onClick={() => setShowAvbNwPassword(!showAvbNwPassword)}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                        >
                          {showAvbNwPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                    </div>

                    {/* URL NW */}
                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                        URL системы Nordwind
                      </label>
                      <input
                        type="text"
                        value={avbUrlNordwind}
                        onChange={(e) => setAvbUrlNordwind(e.target.value)}
                        placeholder="https://aviabit.nordwindairlines.ru"
                        className="w-full px-3 py-1.5 text-xs font-mono rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-500"
                      />
                    </div>
                  </div>

                  {/* Кнопка проверки Nordwind */}
                  <div className="pt-2 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 dark:border-slate-800">
                    <button
                      type="button"
                      onClick={handleTestNordwind}
                      disabled={avbNwTesting}
                      className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold bg-sky-600 hover:bg-sky-500 text-white rounded-xl shadow-sm transition-all disabled:opacity-50"
                    >
                      <Activity className={`w-3.5 h-3.5 ${avbNwTesting ? 'animate-spin' : ''}`} />
                      <span>{avbNwTesting ? 'Проверка связи...' : 'Проверить Nordwind'}</span>
                    </button>

                    {!(avbNwTestResult?.need_2fa || showManualNw2Fa) && (
                      <button
                        type="button"
                        onClick={() => setShowManualNw2Fa(true)}
                        className="text-[11px] font-medium text-amber-600 dark:text-amber-400 hover:underline flex items-center gap-1"
                      >
                        <KeyRound className="w-3 h-3" />
                        <span>Ввести 2FA код из почты</span>
                      </button>
                    )}
                  </div>

                  {/* Блок 2FA для Nordwind */}
                  {(avbNwTestResult?.need_2fa || showManualNw2Fa) && (
                    <div className="p-3 sm:p-3.5 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/80 rounded-xl space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-start gap-2 min-w-0">
                          <KeyRound className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                          <div className="text-[11px] text-amber-900 dark:text-amber-200 min-w-0">
                            <span className="font-bold">Подтверждение 2FA (Nordwind):</span>
                            <p className="text-[10px] text-amber-800/80 dark:text-amber-300/80">
                              {avbNwTestResult?.sending_info
                                ? `Код отправлен на почту ${avbNwTestResult.sending_info}. Введите его:`
                                : 'Введите 6-значный одноразовый пароль/код из почты:'}
                            </p>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => setShowManualNw2Fa(false)}
                          className="text-[10px] text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 px-1.5 py-0.5 rounded hover:bg-amber-100 dark:hover:bg-amber-900/40 shrink-0"
                        >
                          ✕
                        </button>
                      </div>
                      <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
                        <input
                          type="text"
                          value={avbNw2FaCode}
                          onChange={(e) => setAvbNw2FaCode(e.target.value)}
                          placeholder="6-значный код"
                          maxLength={10}
                          className="flex-1 min-w-0 px-3 py-1.5 text-xs font-mono font-bold tracking-widest text-center rounded-lg border border-amber-300 dark:border-amber-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-amber-500"
                        />
                        <button
                          type="button"
                          onClick={() => handleConfirm2FA('nordwind')}
                          disabled={avbNw2FaConfirming || !avbNw2FaCode.trim()}
                          className="w-full sm:w-auto px-3.5 py-1.5 text-xs font-bold bg-amber-600 hover:bg-amber-500 text-white rounded-lg shadow-sm transition-all disabled:opacity-50 shrink-0"
                        >
                          {avbNw2FaConfirming ? 'Проверка...' : 'Подтвердить'}
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Результат проверки Nordwind */}
                  {avbNwTestResult && !avbNwTestResult.need_2fa && (
                    <div className={`text-[11px] p-2.5 rounded-xl font-mono ${
                      avbNwTestResult.ok
                        ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-200 border border-emerald-200 dark:border-emerald-800'
                        : 'bg-rose-50 text-rose-800 dark:bg-rose-950/50 dark:text-rose-200 border border-rose-200 dark:border-rose-800'
                    }`}>
                      {avbNwTestResult.message} {avbNwTestResult.code ? `(HTTP ${avbNwTestResult.code})` : ''}
                    </div>
                  )}
                </div>

                {/* КАРТОЧКА 2: IKAR AIRLINES */}
                <div className="bg-white dark:bg-slate-900 p-3.5 sm:p-5 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm space-y-4 min-w-0">
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-9 h-9 rounded-xl bg-orange-500/10 border border-orange-500/30 text-orange-600 dark:text-orange-400 flex items-center justify-center shrink-0">
                        <Plane className="w-5 h-5" />
                      </div>
                      <div className="min-w-0">
                        <h4 className="font-extrabold text-sm text-slate-900 dark:text-slate-100">Ikar Airlines</h4>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">Шлюз суточного плана и центровки EO / KAR</p>
                      </div>
                    </div>

                    <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-bold shrink-0 ${
                      avbHasIkSession
                        ? 'bg-emerald-100 dark:bg-emerald-950/80 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-500 border border-slate-200 dark:border-slate-700'
                    }`}>
                      <span className={`w-1.5 h-1.5 rounded-full ${avbHasIkSession ? 'bg-emerald-500 animate-pulse' : 'bg-slate-400'}`} />
                      {avbHasIkSession ? 'Кука активна' : 'Нет сессии'}
                    </span>
                  </div>

                  <div className="space-y-3">
                    {/* Логин Ikar */}
                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">
                        Логин AviaBit (Ikar)
                      </label>
                      <input
                        type="text"
                        value={avbIkUsername}
                        onChange={(e) => setAvbIkUsername(e.target.value)}
                        placeholder="a.zubkov"
                        className="w-full px-3 py-2 text-xs font-mono rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-orange-500 font-bold"
                      />
                    </div>

                    {/* Пароль Ikar */}
                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">
                        Пароль учетной записи (Ikar)
                      </label>
                      <div className="relative">
                        <input
                          type={showAvbIkPassword ? 'text' : 'password'}
                          value={avbIkPassword}
                          onChange={(e) => setAvbIkPassword(e.target.value)}
                          placeholder="Введите пароль"
                          className="w-full px-3 py-2 pr-9 text-xs font-mono rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-orange-500 font-bold"
                        />
                        <button
                          type="button"
                          onClick={() => setShowAvbIkPassword(!showAvbIkPassword)}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                        >
                          {showAvbIkPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                    </div>

                    {/* URL Ikar */}
                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                        URL системы Ikar
                      </label>
                      <input
                        type="text"
                        value={avbUrlIkar}
                        onChange={(e) => setAvbUrlIkar(e.target.value)}
                        placeholder="https://aviabit.ikar.aero"
                        className="w-full px-3 py-1.5 text-xs font-mono rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-orange-500"
                      />
                    </div>
                  </div>

                  {/* Кнопка проверки Ikar */}
                  <div className="pt-2 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 dark:border-slate-800">
                    <button
                      type="button"
                      onClick={handleTestIkar}
                      disabled={avbIkTesting}
                      className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold bg-orange-600 hover:bg-orange-500 text-white rounded-xl shadow-sm transition-all disabled:opacity-50"
                    >
                      <Activity className={`w-3.5 h-3.5 ${avbIkTesting ? 'animate-spin' : ''}`} />
                      <span>{avbIkTesting ? 'Проверка связи...' : 'Проверить Ikar'}</span>
                    </button>

                    {!(avbIkTestResult?.need_2fa || showManualIk2Fa) && (
                      <button
                        type="button"
                        onClick={() => setShowManualIk2Fa(true)}
                        className="text-[11px] font-medium text-amber-600 dark:text-amber-400 hover:underline flex items-center gap-1"
                      >
                        <KeyRound className="w-3 h-3" />
                        <span>Ввести 2FA код из почты</span>
                      </button>
                    )}
                  </div>

                  {/* Блок 2FA для Ikar */}
                  {(avbIkTestResult?.need_2fa || showManualIk2Fa) && (
                    <div className="p-3 sm:p-3.5 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/80 rounded-xl space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-start gap-2 min-w-0">
                          <KeyRound className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                          <div className="text-[11px] text-amber-900 dark:text-amber-200 min-w-0">
                            <span className="font-bold">Подтверждение 2FA (Ikar):</span>
                            <p className="text-[10px] text-amber-800/80 dark:text-amber-300/80">
                              {avbIkTestResult?.sending_info
                                ? `Код отправлен на почту ${avbIkTestResult.sending_info}. Введите его:`
                                : 'Введите 6-значный одноразовый пароль/код из почты:'}
                            </p>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => setShowManualIk2Fa(false)}
                          className="text-[10px] text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 px-1.5 py-0.5 rounded hover:bg-amber-100 dark:hover:bg-amber-900/40 shrink-0"
                        >
                          ✕
                        </button>
                      </div>
                      <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
                        <input
                          type="text"
                          value={avbIk2FaCode}
                          onChange={(e) => setAvbIk2FaCode(e.target.value)}
                          placeholder="6-значный код"
                          maxLength={10}
                          className="flex-1 min-w-0 px-3 py-1.5 text-xs font-mono font-bold tracking-widest text-center rounded-lg border border-amber-300 dark:border-amber-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-amber-500"
                        />
                        <button
                          type="button"
                          onClick={() => handleConfirm2FA('ikar')}
                          disabled={avbIk2FaConfirming || !avbIk2FaCode.trim()}
                          className="w-full sm:w-auto px-3.5 py-1.5 text-xs font-bold bg-amber-600 hover:bg-amber-500 text-white rounded-lg shadow-sm transition-all disabled:opacity-50 shrink-0"
                        >
                          {avbIk2FaConfirming ? 'Проверка...' : 'Подтвердить'}
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Результат проверки Ikar */}
                  {avbIkTestResult && !avbIkTestResult.need_2fa && (
                    <div className={`text-[11px] p-2.5 rounded-xl font-mono ${
                      avbIkTestResult.ok
                        ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-200 border border-emerald-200 dark:border-emerald-800'
                        : 'bg-rose-50 text-rose-800 dark:bg-rose-950/50 dark:text-rose-200 border border-rose-200 dark:border-rose-800'
                    }`}>
                      {avbIkTestResult.message} {avbIkTestResult.code ? `(HTTP ${avbIkTestResult.code})` : ''}
                    </div>
                  )}
                </div>

              </div>

              {/* Общие действия внизу */}
              <div className="bg-white dark:bg-slate-900 p-3 sm:p-4 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm flex flex-wrap items-center justify-between gap-2.5 sm:gap-3">
                <button
                  type="submit"
                  disabled={avbSaving}
                  className="w-full sm:w-auto flex items-center justify-center gap-1.5 px-5 py-2.5 text-xs font-bold bg-sky-600 hover:bg-sky-500 text-white rounded-xl shadow-sm transition-all disabled:opacity-50"
                >
                  <Save className="w-4 h-4" />
                  <span>{avbSaving ? 'Сохранение...' : 'Сохранить все учётные записи'}</span>
                </button>

                <div className="flex flex-wrap items-center justify-between sm:justify-end gap-2 sm:gap-3 w-full sm:w-auto">
                  <div className="hidden sm:flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                    <Info className="w-3.5 h-3.5 text-sky-500 shrink-0" />
                    <span>Сессии сохраняются в зашифрованном виде в БД</span>
                  </div>

                  <button
                    type="button"
                    onClick={handleResetAviabitSession}
                    disabled={avbResetting}
                    className="w-full sm:w-auto flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-bold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-xl transition-all"
                    title="Сбросить сессионные куки и заставить парсер авторизоваться заново"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${avbResetting ? 'animate-spin' : ''}`} />
                    <span>Сбросить кэш сессий</span>
                  </button>
                </div>
              </div>
            </form>
          )}
        </div>
      )}

      {activeTab === 'fleet_wb' && (
        <FleetWbManager />
      )}

        </div>
      </div>
    </div>

    {/* Modal: Просмотр стектрейса / подробностей ошибки */}
    {selectedLogDetail && (
      <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/80 p-2 sm:p-4 animate-in fade-in duration-150">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl w-full max-w-3xl overflow-hidden max-h-[88vh] flex flex-col animate-in fade-in zoom-in-95">
          
          <div className="flex flex-wrap items-center justify-between gap-2 px-3 sm:px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-850">
            <div className="flex items-center gap-2 min-w-0">
              {getLevelBadge(selectedLogDetail.level)}
              <span className="font-extrabold text-xs text-slate-900 dark:text-slate-100">
                Подробности события #{selectedLogDetail.id}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={() => copyDetailToClipboard(selectedLogDetail.details || selectedLogDetail.message)}
                className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-bold bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-300 dark:hover:bg-slate-700 transition-colors"
              >
                {copiedSuccess ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedSuccess ? 'Скопировано!' : 'Копировать'}</span>
              </button>
              <button
                onClick={() => setSelectedLogDetail(null)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="p-3 sm:p-5 overflow-y-auto space-y-3 font-mono text-xs flex-1 min-w-0">
            <div>
              <span className="text-slate-400 text-[11px] block font-sans font-bold mb-0.5">Сообщение:</span>
              <div className="p-3 bg-slate-100 dark:bg-slate-800/60 rounded-xl font-bold text-slate-900 dark:text-slate-100 font-sans break-words">
                {selectedLogDetail.message}
              </div>
            </div>

            <div>
              <span className="text-slate-400 text-[11px] block font-sans font-bold mb-0.5">Стектрейс / Технические данные (Details):</span>
              <pre className="p-4 bg-slate-950 text-emerald-400 rounded-xl overflow-x-auto text-[11px] leading-relaxed whitespace-pre-wrap font-mono border border-slate-800">
                {selectedLogDetail.details || 'Нет дополнительных данных'}
              </pre>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2 text-[11px] font-sans">
              <div className="p-2 bg-slate-50 dark:bg-slate-850 rounded-lg">
                <span className="text-slate-400 block text-[10px]">Модуль</span>
                <span className="font-bold">{selectedLogDetail.module}</span>
              </div>
              <div className="p-2 bg-slate-50 dark:bg-slate-850 rounded-lg">
                <span className="text-slate-400 block text-[10px]">Пользователь</span>
                <span className="font-bold">{selectedLogDetail.username || 'система'}</span>
              </div>
              <div className="p-2 bg-slate-50 dark:bg-slate-850 rounded-lg">
                <span className="text-slate-400 block text-[10px]">IP адрес</span>
                <span className="font-bold">{selectedLogDetail.ip_address || '-'}</span>
              </div>
              <div className="p-2 bg-slate-50 dark:bg-slate-850 rounded-lg">
                <span className="text-slate-400 block text-[10px]">Время (МСК)</span>
                <span className="font-bold">{selectedLogDetail.created_at}</span>
              </div>
            </div>
          </div>

          <div className="p-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-850 flex justify-end">
            <button
              onClick={() => setSelectedLogDetail(null)}
              className="px-4 py-1.5 bg-slate-200 dark:bg-slate-800 hover:bg-slate-300 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 rounded-xl text-xs font-bold"
            >
              Закрыть
            </button>
          </div>

        </div>
      </div>
    )}

    {/* Modal: Просмотр детального состава архивного снимка */}
    {selectedArchiveDetail && (
      <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/80 p-2 sm:p-4 animate-in fade-in duration-150">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl w-full max-w-6xl overflow-hidden max-h-[92vh] flex flex-col animate-in fade-in zoom-in-95">
          
          {/* Header детального снимка */}
          <div className="flex flex-wrap items-center justify-between gap-2 px-3 sm:px-5 py-3 sm:py-3.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-850">
            <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-indigo-500/10 border border-indigo-500/30 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
                <Archive className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h4 className="font-extrabold text-xs sm:text-sm text-slate-900 dark:text-slate-100 flex items-center gap-2 flex-wrap">
                  <span>Архивный снимок смены #{selectedArchiveDetail.id}</span>
                  <span className="text-[11px] sm:text-xs font-bold px-2 py-0.5 rounded-full bg-sky-100 dark:bg-sky-950 text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-800">
                    {selectedArchiveDetail.date_interval}
                  </span>
                </h4>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 break-words">
                  Диспетчер: <strong>{selectedArchiveDetail.dispatcher_name}</strong> • Снимок от: {selectedArchiveDetail.created_at} • Рейсов: {selectedArchiveDetail.flights_count} • Правок: {Array.isArray(selectedArchiveDetail.audit_logs) ? selectedArchiveDetail.audit_logs.length : 0}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                onClick={() => handleExportArchiveJson(selectedArchiveDetail)}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 transition-colors"
                title="Экспортировать снимок в формате JSON"
              >
                <Download className="w-3.5 h-3.5" />
                <span>JSON</span>
              </button>
              <button
                onClick={() => {
                  setSelectedArchiveDetail(null);
                  setSelectedArchiveFlightHistory(null);
                }}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Фильтр по рейсам архива */}
          <div className="px-3 sm:px-5 py-2.5 bg-slate-50/50 dark:bg-slate-850/40 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 sm:gap-3">
            <div className="relative flex-1 min-w-[180px] sm:max-w-xs">
              <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                placeholder="Поиск по рейсу, ВС, маршруту..."
                value={archiveFlightSearch}
                onChange={(e) => setArchiveFlightSearch(e.target.value)}
                className="w-full pl-8 pr-3 py-1 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-xs focus:ring-1 focus:ring-sky-500 focus:outline-none"
              />
            </div>
            {selectedArchiveDetail.shift_metadata?.notes && (
              <div className="text-[11px] text-slate-500 dark:text-slate-400 break-words max-w-full sm:max-w-md sm:truncate">
                <strong>Заметки смены:</strong> {selectedArchiveDetail.shift_metadata.notes}
              </div>
            )}
          </div>

          {/* Таблица рейсов снимка */}
          <div className="p-2.5 sm:p-4 overflow-y-auto flex-1">
            <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden shadow-sm">
              <div className="overflow-x-auto max-h-[60vh]">
                <table className="w-full text-left border-collapse text-xs min-w-[920px]">
                  <thead>
                    <tr className="bg-slate-50 dark:bg-slate-850 border-b border-slate-200 dark:border-slate-800 text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider sticky top-0 z-10">
                      <th className="px-2.5 py-2">Рейс</th>
                      <th className="px-2.5 py-2">Дата</th>
                      <th className="px-2.5 py-2">Вылет</th>
                      <th className="px-2.5 py-2">Маршрут</th>
                      <th className="px-2.5 py-2">Борт / Тип</th>
                      <th className="px-2.5 py-2">Конфиг</th>
                      <th className="px-2.5 py-2">ПАКС</th>
                      <th className="px-2.5 py-2">Экипаж</th>
                      <th className="px-2.5 py-2">Топливо</th>
                      <th className="px-2.5 py-2">DOW/DOI</th>
                      <th className="px-2.5 py-2">Груз/Почта</th>
                      <th className="px-2.5 py-2">Чекбоксы</th>
                      <th className="px-2.5 py-2">Статус</th>
                      <th className="px-2.5 py-2">Заметки</th>
                      <th className="px-2.5 py-2 text-center">История</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60 font-mono text-[11px]">
                    {(!selectedArchiveDetail.flights_data || selectedArchiveDetail.flights_data.length === 0) ? (
                      <tr>
                        <td colSpan={15} className="px-4 py-8 text-center text-slate-400 font-sans">
                          Нет сохраненных рейсов в этом снимке
                        </td>
                      </tr>
                    ) : (
                      selectedArchiveDetail.flights_data
                        .filter(f => {
                          if (!archiveFlightSearch.trim()) return true;
                          const q = archiveFlightSearch.toLowerCase();
                          return (
                            (f.flight_number || f.flight || '').toLowerCase().includes(q) ||
                            (f.ac_num || '').toLowerCase().includes(q) ||
                            (f.route_airports || f.route_city || '').toLowerCase().includes(q)
                          );
                        })
                        .map((f, idx) => {
                          const flightAudit = getFlightAuditHistoryFromArchive(f);
                          const { ch: chVal, inf: infVal } = extractArchivePaxSubCounts(f);
                          const hasSubPax = Number(chVal) > 0 || Number(infVal) > 0;
                          return (
                          <tr key={f.id || idx} className="hover:bg-slate-50 dark:hover:bg-slate-850/50">
                            <td className="px-2.5 py-1.5 font-bold text-slate-900 dark:text-slate-100 font-sans whitespace-nowrap">
                              {f.flight_number || f.flight || '-'}
                            </td>
                            <td className="px-2.5 py-1.5 text-slate-500 whitespace-nowrap">
                              {f.flight_date || '-'}
                            </td>
                            <td className="px-2.5 py-1.5 font-bold text-sky-600 dark:text-sky-400 whitespace-nowrap">
                              {f.departure_time || f.time || '-'}
                            </td>
                            <td className="px-2.5 py-1.5 font-sans whitespace-nowrap">
                              <div className="font-bold text-slate-800 dark:text-slate-200">{f.route_city || '-'}</div>
                              <div className="text-[10px] text-slate-400">{f.route_airports || ''}</div>
                            </td>
                            <td className="px-2.5 py-1.5 whitespace-nowrap">
                              <div className="font-bold text-slate-900 dark:text-slate-100">{f.ac_num || '-'}</div>
                              <div className="text-[10px] text-slate-400">{f.ac_type || ''}</div>
                            </td>
                            <td className="px-2.5 py-1.5 whitespace-nowrap">{f.ac_config || '-'}</td>
                            <td className="px-2.5 py-1.5 whitespace-nowrap">
                              <div>{f.pax || '-'}</div>
                              <div
                                className={`text-[10px] font-bold ${hasSubPax ? 'text-sky-600 dark:text-sky-400' : 'text-slate-400'}`}
                                title={`Дети (РБ): ${chVal}, Младенцы (РМ): ${infVal}`}
                              >
                                {chVal}рб / {infVal}рм
                              </div>
                            </td>
                            <td className="px-2.5 py-1.5 whitespace-nowrap">{f.crew || '-'}</td>
                            <td className="px-2.5 py-1.5 whitespace-nowrap">
                              <div title="Block">{f.fuel_block || f.fuel || '-'}</div>
                              {(f.fuel_trip || f.fuel_taxi) && (
                                <div className="text-[10px] text-slate-400">T:{f.fuel_trip || '-'} X:{f.fuel_taxi || '-'}</div>
                              )}
                            </td>
                            <td className="px-2.5 py-1.5 whitespace-nowrap">
                              {f.dow || '-'}/{f.doi || '-'}
                            </td>
                            <td className="px-2.5 py-1.5 whitespace-nowrap">
                              <div>C: {f.cargo || '0'}</div>
                              <div className="text-[10px] text-slate-400">M: {f.mail || '0'}</div>
                            </td>
                            <td className="px-2.5 py-1.5 whitespace-nowrap font-sans text-[10px]">
                              <span className={f.lir_sent ? "text-emerald-600 font-bold" : "text-slate-300"}>LIR </span>
                              <span className={f.szv_sent ? "text-emerald-600 font-bold" : "text-slate-300"}>СЗВ </span>
                              <span className={f.ldm_sent ? "text-emerald-600 font-bold" : "text-slate-300"}>LDM</span>
                            </td>
                            <td className="px-2.5 py-1.5 font-sans whitespace-nowrap">
                              <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                                f.status === 'closed' ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300' :
                                f.status === 'in_progress' ? 'bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-300' :
                                'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
                              }`}>
                                {f.status || 'pending'}
                              </span>
                            </td>
                            <td className="px-2.5 py-1.5 font-sans text-[10px] text-slate-500 max-w-[150px] truncate" title={f.notes || ''}>
                              {f.notes || '—'}
                            </td>
                            <td className="px-2.5 py-1.5 text-center font-sans whitespace-nowrap">
                              <button
                                type="button"
                                onClick={() => setSelectedArchiveFlightHistory({ flight: f, history: flightAudit })}
                                className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-bold transition-colors border ${
                                  flightAudit.length > 0
                                    ? 'bg-sky-50 dark:bg-sky-950/60 hover:bg-sky-100 dark:hover:bg-sky-900 border-sky-200 dark:border-sky-800 text-sky-700 dark:text-sky-300'
                                    : 'bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400'
                                }`}
                                title={`Открыть историю изменений рейса (${flightAudit.length})`}
                              >
                                <History className="w-3 h-3" />
                                <span>{flightAudit.length}</span>
                              </button>
                            </td>
                          </tr>
                          );
                        })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          <div className="p-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-850 flex justify-end">
            <button
              onClick={() => {
                setSelectedArchiveDetail(null);
                setSelectedArchiveFlightHistory(null);
              }}
              className="px-4 py-1.5 bg-slate-200 dark:bg-slate-800 hover:bg-slate-300 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 rounded-xl text-xs font-bold"
            >
              Закрыть просмотр
            </button>
          </div>

          </div>
        </div>
      )}

    {/* Modal: История изменений рейса из архивного снимка */}
    <FlightHistoryModal
      isOpen={Boolean(selectedArchiveFlightHistory)}
      onClose={() => setSelectedArchiveFlightHistory(null)}
      flight={selectedArchiveFlightHistory?.flight}
      staticHistory={selectedArchiveFlightHistory?.history || []}
      archiveContext={selectedArchiveDetail ? {
        id: selectedArchiveDetail.id,
        dateInterval: selectedArchiveDetail.date_interval,
        createdAt: selectedArchiveDetail.created_at
      } : null}
      zIndexClass="z-[80]"
    />
    </>
  );
}
