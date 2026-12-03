#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Парсер расписания авиакомпании с портала AviaBit (https://aviabit.nordwindairlines.ru/plan-flight)
Выгрузка данных в структурированную таблицу Excel (.xlsx) с фильтрацией по датам и аэропортам вылета.
"""

import sys
import os
import re
import math
import argparse
import json
import xml.etree.ElementTree as ET
from datetime import datetime, timezone, timedelta
from concurrent.futures import ThreadPoolExecutor, as_completed
import gc
import requests
import openpyxl
from openpyxl.styles import Font, Alignment, PatternFill, Border, Side
from openpyxl.utils import get_column_letter

# Московское время (UTC+3)
MSK_TZ = timezone(timedelta(hours=3))

# Разрешенные аэропорты вылета (IATA)
ALLOWED_DEPARTURES = {
    "KQT", "VRA", "GOI", "GOX", "DYU", "ISB", "CCC", "CXR",
    "HOG", "REN", "OSS", "PMW", "ROV", "XIY", "AER", "SUI",
    "UUD", "UTP", "LBD", "HTA", "SSH", "SVO", "TAS", "NMA",
    "TJU", "SKD"
}

# Соответствие кодов аэропортов названиям городов (IATA -> Город)
IATA_CITIES = {
    # Базовые аэропорты
    "KQT": "Бохтар",
    "VRA": "Варадеро",
    "GOI": "Гоа",
    "GOX": "Гоа",
    "DYU": "Дущанбе",
    "ISB": "Исламобад",
    "CCC": "Кайококо",
    "CXR": "Камрань",
    "HOG": "Ольгин",
    "REN": "Оренбург",
    "OSS": "Ош",
    "PMW": "Парламар",
    "PMV": "Парламар",
    "ROV": "Ростов",
    "XIY": "Сиань Сяньян",
    "AER": "Сочи",
    "SUI": "Сухум",
    "UUD": "Улан-Удэ",
    "UTP": "Утапао",
    "LBD": "Худжант",
    "HTA": "Чита",
    "SSH": "Шарм Эль Шейх",
    "SVO": "Москва",
    "TAS": "Ташкент",
    "NMA": "Наманган",
    "TJU": "Куляб",
    "SKD": "Самарканд",

    # Города прилёта
    "KZN": "Казань",
    "BAX": "Барнаул",
    "SCW": "Сыктывкар",
    "LED": "Питер",
    "UFA": "Уфа",
    "KGD": "Калининград",
    "NBC": "Нижнекамск",
    "MQF": "Магнитогорск",
    "CEK": "Челябинск",
    "NOZ": "Новокузнецк",
    "GOJ": "Н.Новгород",
    "KUF": "Самара",
    "OMS": "Омск",
    "OVB": "Новосибирск",
    "SVX": "Екатеринбург",
    "IKT": "Иркутск",
    "KJA": "Красноярск",
    "VVO": "Владивосток",
    "KHV": "Хабаровск",
    "PEE": "Пермь",
    "TOF": "Томск",
    "TJM": "Тюмень",
    "MRV": "Мин.Воды",
    "MCX": "Махачкала",
    "GRV": "Грозный",
    "VOG": "Волгоград",
    "ASF": "Астрахань",
    "IJK": "Ижевск",
    "CSY": "Чебоксары",
    "KRR": "Краснодар",
    "AAQ": "Анапа",
    "AYT": "Анталья",
    "IST": "Стамбул",
    "DXB": "Дубай",
    "DWC": "Дубай",
    "HRG": "Хургада",
    "BHK": "Бухара",
    "FEG": "Фергана",
    "UGU": "Ургенч",
    "FRU": "Бишкек",
    "EVN": "Ереван",
    "GYD": "Баку",
    "TBS": "Тбилиси",
    "NJC": "Нижневартовск",
    "OSW": "Орск"
}
DEPARTURE_CITIES = IATA_CITIES

from urllib.parse import urlparse

def _load_env_file():
    """Загрузка переменных окружения из файла .env."""
    env_path = os.path.join(os.path.dirname(os.path.abspath(__file__)), ".env")
    if os.path.exists(env_path):
        try:
            with open(env_path, "r", encoding="utf-8") as f:
                for line in f:
                    line = line.strip()
                    if not line or line.startswith("#") or "=" not in line:
                        continue
                    k, v = line.split("=", 1)
                    k = k.strip()
                    v = v.strip().strip("'\"")
                    if k and k not in os.environ:
                        os.environ[k] = v
        except Exception:
            pass

_load_env_file()

DEFAULT_USERNAME = os.getenv("AVIABIT_USERNAME", "")
DEFAULT_PASSWORD = os.getenv("AVIABIT_PASSWORD", "")
DEFAULT_NW_USERNAME = os.getenv("AVIABIT_NW_USERNAME", DEFAULT_USERNAME)
DEFAULT_NW_PASSWORD = os.getenv("AVIABIT_NW_PASSWORD", DEFAULT_PASSWORD)
DEFAULT_IK_USERNAME = os.getenv("AVIABIT_IK_USERNAME", DEFAULT_USERNAME)
DEFAULT_IK_PASSWORD = os.getenv("AVIABIT_IK_PASSWORD", DEFAULT_PASSWORD)
BASE_URL_NORDWIND = os.getenv("AVIABIT_BASE_URL_NORDWIND", "https://aviabit.nordwindairlines.ru")
BASE_URL_IKAR = os.getenv("AVIABIT_BASE_URL_IKAR", "https://aviabit.ikar.aero")


class AviaBitClient:
    """Клиент для взаимодействия с API AviaBit с сохранением сессии и поддержкой 2FA."""

    def __init__(self, username=DEFAULT_USERNAME, password=DEFAULT_PASSWORD, base_url=BASE_URL_NORDWIND, session_filename=".session.json", name="Nordwind"):
        self.username = username
        self.password = password
        self.base_url = base_url.rstrip("/")
        self.name = name
        self.domain = urlparse(self.base_url).netloc
        self.session_file = os.path.join(os.path.dirname(os.path.abspath(__file__)), session_filename)
        self.session = requests.Session()
        self.headers = {
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
            "Content-Type": "application/json",
            "Origin": self.base_url,
            "Referer": f"{self.base_url}/plan-flight",
            "Accept": "application/json, text/plain, */*"
        }

    def _load_cached_session(self) -> bool:
        """Загрузка сохраненных cookie сессии."""
        if os.path.exists(self.session_file):
            try:
                with open(self.session_file, "r", encoding="utf-8") as f:
                    cookies = json.load(f)
                    for k, v in cookies.items():
                        self.session.cookies.set(k, v, domain=self.domain)
                # Проверка валидности сессии
                test_url = f"{self.base_url}/api/filter-template?code=1001"
                resp = self.session.get(test_url, headers=self.headers, timeout=10)
                if resp.status_code == 200 and isinstance(resp.json(), list):
                    print(f"[+] [{self.name}] Использована действующая сохраненная сессия.")
                    return True
            except Exception:
                pass
        return False

    def _save_session(self):
        """Сохранение cookie сессии на диск."""
        try:
            cookies_dict = self.session.cookies.get_dict()
            with open(self.session_file, "w", encoding="utf-8") as f:
                json.dump(cookies_dict, f)
        except Exception:
            pass

    def login(self, prompt_code_callback=None) -> bool:
        """
        Авторизация в системе с поддержкой 2FA-кода подтверждения из почты.
        """
        if self._load_cached_session():
            return True

        auth_payload = {
            "rememberMe": True,
            "version": {
                "date": "2026-08-06T08:00:00.000Z",
                "company": 'ООО "АвиаБит"',
                "number": "9.8.1"
            },
            "eng": False,
            "username": self.username,
            "password": self.password
        }
        
        url = f"{self.base_url}/api/auth"
        try:
            resp = self.session.post(url, json=auth_payload, headers=self.headers, timeout=20)
            if resp.status_code == 200:
                data = resp.json()
                user = data.get("user", {})
                print(f"[+] [{self.name}] Успешная авторизация: {user.get('name', self.username)} (ID: {user.get('userId')})")
                self._save_session()
                return True
            elif resp.status_code == 401:
                # Требуется 2FA подтверждение по почте
                err_data = {}
                try:
                    err_data = resp.json()
                except Exception:
                    pass

                if err_data.get("code") == "CHECK_AUTH_FAILED":
                    sending_info = err_data.get("info", {}).get("sendingInfo", "почту")
                    print(f"[*] [{self.name}] Требуется код подтверждения (отправлен на {sending_info})")
                    
                    code = None
                    if prompt_code_callback:
                        code = prompt_code_callback(self.name, sending_info)
                    elif sys.stdin and hasattr(sys.stdin, 'isatty') and sys.stdin.isatty():
                        try:
                            code = input(f"[{self.name}] Введите код подтверждения из письма ({sending_info}): ").strip()
                        except Exception:
                            code = None
                    else:
                        print(f"[-] [{self.name}] Фоновый режим: требуется ввод 2FA кода.")
                        return False

                    if not code:
                        print(f"[-] [{self.name}] Код подтверждения не введен.")
                        return False

                    auth_payload["confirmationCode"] = str(code).strip()
                    auth_payload["confirmationType"] = 2

                    resp2 = self.session.post(url, json=auth_payload, headers=self.headers, timeout=20)
                    if resp2.status_code == 200:
                        data2 = resp2.json()
                        user2 = data2.get("user", {})
                        print(f"[+] [{self.name}] Успешная авторизация 2FA: {user2.get('name', self.username)}")
                        self._save_session()
                        return True
                    else:
                        print(f"[-] [{self.name}] Ошибка проверки 2FA кода (код {resp2.status_code}): {resp2.text}")
                        return False
                else:
                    print(f"[-] [{self.name}] Ошибка авторизации 401: {resp.text}")
                    return False
            elif resp.status_code == 429:
                err_data = {}
                try:
                    err_data = resp.json()
                except Exception:
                    pass
                retry = err_data.get("info", {}).get("retryAfter", "несколько")
                print(f"[-] [{self.name}] Лимит попыток входа (429). Повторите через {retry} сек.")
                return False
            else:
                print(f"[-] [{self.name}] Ошибка авторизации (код {resp.status_code}): {resp.text}")
                return False
        except Exception as e:
            print(f"[-] [{self.name}] Исключение при авторизации: {e}")
            return False

    def get_template_id(self, template_name="WBGarantiya") -> int:
        """Получение ID фильтра по названию."""
        url = f"{self.base_url}/api/filter-template?code=1001"
        try:
            resp = self.session.get(url, headers=self.headers, timeout=15)
            if resp.status_code == 200:
                templates = resp.json()
                for item in templates:
                    if item.get("text", "").strip() == template_name:
                        return int(item.get("value"))
                for item in templates:
                    if template_name.lower() in item.get("text", "").lower():
                        return int(item.get("value"))
        except Exception as e:
            print(f"[!] [{self.name}] Не удалось загрузить шаблоны фильтров: {e}")
        
        return 1055

    def fetch_schedule(self, start_dt: datetime, end_dt: datetime, template_id: int = None) -> list:
        """
        Запрос расписания полетов за указанный диапазон дат (полный флот для отслеживания входящих плеч).
        """
        start_bound = datetime(start_dt.year, start_dt.month, start_dt.day, 0, 0, 0)
        end_bound = datetime(end_dt.year, end_dt.month, end_dt.day, 23, 59, 59, 999000)

        ts_start = int(start_bound.timestamp() * 1000)
        ts_end = int(end_bound.timestamp() * 1000)

        template_param = f"&template={template_id}" if template_id else ""
        url = (
            f"{self.base_url}/api/plan-flight?"
            f"dateBegin={ts_start}&dateEnd={ts_end}&eng=false&apCode=3&apId=0{template_param}&showCancel=false"
        )

        print(f"[*] [{self.name}] Запрос расписания с {start_bound.strftime('%d.%m.%Y')} по {end_bound.strftime('%d.%m.%Y')}...")
        try:
            resp = self.session.get(url, headers=self.headers, timeout=30)
            if resp.status_code == 200:
                flights = resp.json()
                print(f"[+] [{self.name}] Получено записей: {len(flights)}")
                return flights
            else:
                print(f"[-] [{self.name}] Ошибка получения расписания (код {resp.status_code}): {resp.text}")
                return []
        except Exception as e:
            print(f"[-] [{self.name}] Ошибка сетевого запроса: {e}")
            return []

    def fetch_flight_preliminary(self, pf_record_id: int) -> dict:
        """
        Запрос оперативной информации по рейсу (пассажиры, топливо, города).
        """
        if not pf_record_id:
            return {}
        url = f"{self.base_url}/api/preliminary-crew-load?planFlightId={pf_record_id}&eng=false"
        try:
            resp = self.session.get(url, headers=self.headers, timeout=5)
            if resp.status_code == 200:
                return resp.json()
        except Exception:
            pass
        return {}

    def fetch_flight_telex_list(self, pf_record_id: int) -> dict:
        """
        Запрос списка всех телеграмм по рейсу.
        """
        if not pf_record_id:
            return {}
        url = f"{self.base_url}/api/telex-list?planFlightId={pf_record_id}"
        try:
            resp = self.session.get(url, headers=self.headers, timeout=5)
            if resp.status_code == 200 and resp.text:
                return resp.json()
        except Exception:
            pass
        return {}

    def fetch_flight_telex_message(self, telex_id: int) -> dict:
        """
        Запрос конкретной телеграммы по её ID.
        """
        if not telex_id:
            return {}
        url = f"{self.base_url}/api/telex-message?id={telex_id}"
        try:
            resp = self.session.get(url, headers=self.headers, timeout=5)
            if resp.status_code == 200 and resp.text:
                return resp.json()
        except Exception:
            pass
        return {}

    def fetch_flight_telegrams(self, pf_record_id: int) -> dict:
        """
        Получает список телеграмм рейса и загружает:
        1. Грузовую телеграмму (FBL -> FFM -> UWS -> LDM) для Cargo и Mail
        2. CFP телеграмму (CFP / OFP) для Block, Trip, Taxi топлива
        """
        t_data = self.fetch_flight_telex_list(pf_record_id)
        if not t_data or not isinstance(t_data, dict):
            return {}

        all_telegrams = []
        for route, items in t_data.items():
            if isinstance(items, list):
                all_telegrams.extend(items)

        if not all_telegrams:
            return {}

        # 1. Поиск лучшей грузовой телеграммы (FBL -> FFM -> UWS -> LDM)
        best_load_t = None
        for target_name in ("FBL", "FFM", "UWS", "LDM"):
            for t in all_telegrams:
                t_name = (t.get("name") or t.get("telexCode") or "").upper()
                if t_name == target_name:
                    best_load_t = t
                    break
            if best_load_t:
                break

        # 2. Поиск CFP телеграммы для топлива
        best_cfp_t = None
        for t in reversed(all_telegrams):
            t_name = (t.get("name") or t.get("telexCode") or "").upper()
            if "CFP" in t_name or "OFP" in t_name:
                best_cfp_t = t
                break

        # 3. Проверка наличия обеих телеграмм LDM и CPM
        has_ldm = False
        has_cpm = False
        for t in all_telegrams:
            t_code = str(t.get("name") or t.get("telexCode") or t.get("code") or "").strip().upper()
            if not t_code:
                continue
            if re.search(r"(^|[^A-Z])LDM($|[^A-Z])", t_code):
                has_ldm = True
            if re.search(r"(^|[^A-Z])CPM($|[^A-Z])", t_code):
                has_cpm = True
            if has_ldm and has_cpm:
                break

        result = {
            "has_ldm": has_ldm,
            "has_cpm": has_cpm,
            "ldm_cpm_received": bool(has_ldm and has_cpm)
        }

        if best_load_t:
            t_id = best_load_t.get("id") or best_load_t.get("telexID")
            t_name = best_load_t.get("name") or best_load_t.get("telexCode")
            msg = self.fetch_flight_telex_message(t_id)
            if msg and isinstance(msg, dict):
                result["load_text"] = msg.get("text", "")
                result["load_code"] = t_name
                result["target_name"] = t_name
                result["text"] = msg.get("text", "")

        if best_cfp_t:
            cfp_id = best_cfp_t.get("id") or best_cfp_t.get("telexID")
            cfp_msg = self.fetch_flight_telex_message(cfp_id)
            if cfp_msg and isinstance(cfp_msg, dict):
                result["cfp_text"] = cfp_msg.get("text", "")

        return result

    def fetch_flight_best_telegram(self, pf_record_id: int) -> dict:
        """
        Запрос телеграмм по рейсу (грузовые и CFP).
        """
        return self.fetch_flight_telegrams(pf_record_id)

    def fetch_flight_telex(self, pf_record_id: int) -> dict:
        """
        Запрос телеграммы по рейсу.
        """
        return self.fetch_flight_telegrams(pf_record_id)


def parse_telegram_cfp(text: str) -> dict:
    """
    Парсинг телеграммы CFP (Computerized Flight Plan) для автоматического извлечения топлива:
    - TAXI / TAXI/APU   -> fuel_taxi (например 200)
    - TRIP FUEL         -> fuel_trip (например 9000)
    - TOTAL FUEL/BLOCK  -> fuel_block (например 12600)
    - PANTRY <код>      -> galley (например PANTRY F -> F, PANTRY D -> D)
    """
    res = {'fuel_taxi': '', 'fuel_trip': '', 'fuel_block': '', 'galley': ''}
    if not text:
        return res

    # 1. TAXI / TAXI/APU (берем последнее число на строке — вес топлива в кг)
    m_taxi = re.search(r'^\s*TAXI(?:/APU)?\s+(?:[\d.:]+\s+)?(\d+)', text, re.MULTILINE | re.IGNORECASE)
    if m_taxi:
        res['fuel_taxi'] = m_taxi.group(1)

    # 2. TRIP FUEL
    m_trip = re.search(r'^\s*TRIP(?:\s+FUEL)?\s+(?:[\d.:]+\s+)?(\d+)', text, re.MULTILINE | re.IGNORECASE)
    if m_trip:
        res['fuel_trip'] = m_trip.group(1)

    # 3. TOTAL FUEL / BLOCK FUEL
    m_block = re.search(r'^\s*(?:TOTAL|BLOCK)(?:\s+FUEL)?\s+(?:[\d.:]+\s+)?(\d+)', text, re.MULTILINE | re.IGNORECASE)
    if m_block:
        res['fuel_block'] = m_block.group(1)

    # 4. PANTRY (Кухня, например PANTRY F -> F, PANTRY D -> D)
    m_pantry = re.search(r'\bPANTRY\s+([A-Z0-9]+)\b', text, re.IGNORECASE)
    if m_pantry:
        res['galley'] = m_pantry.group(1).upper()

    return res


def parse_telegram_load(text: str, code: str = "") -> dict:
    """
    Парсинг телеграмм типа FFM (грузовые манифесты) и UWS (Unit Weight Signal)
    для автоматического извлечения груза (Cargo) и почты (Mail).
    Игнорирует PNL (пассажиры), CFP (нав. планы), ADL, ETL, MVT и другие сторонние телеграммы.

    1. Формат FBL (Freight Bill List) и FFM (Manifest):
       FBL/4
       1/N4491/29AUG/AER/RA73317
       KEJ
       216-77327434AERKEJ/T8K153.7MC1.03/FLOWERS
       /PEF
       LAST
       -> Результат: 8/154/PEF/FLOWERS (мест/вес_округленный/код_ИАТА/характер_груза)

    2. Формат UWS (Unit Weight Signal):
       UWS
       N4491/29.AER
       BULK
       -KEJ/154P/C
       -KEJ/20P/M
       -> Результат: cargo: "154", mail: "20"
    """
    if not text:
        return {'cargo': '', 'mail': '', 'baggage': ''}

    lines = [l.strip() for l in text.strip().splitlines() if l.strip()]
    if not lines:
        return {'cargo': '', 'mail': '', 'baggage': ''}

    code_upper = str(code).strip().upper() if code else ""
    first_line_upper = lines[0].upper()
    second_line_upper = lines[1].upper() if len(lines) > 1 else ""

    # 1. ПРОВЕРКА И ПАРСИНГ ТЕЛЕГРАММЫ FBL / FFM
    is_fbl_or_ffm = (
        code_upper in ("FBL", "FFM") or
        first_line_upper.startswith("FBL") or
        first_line_upper.startswith("FFM") or
        second_line_upper.startswith("FBL") or
        second_line_upper.startswith("FFM")
    )

    if is_fbl_or_ffm:
        item_pattern = re.compile(
            r'/T(\d+)K([\d.]+)(?:[A-Z0-9.]+)?/([A-Z0-9А-Яа-я\s_\-]+)',
            re.I
        )
        fbl_items = []
        i = 0
        while i < len(lines):
            line = lines[i]
            match = item_pattern.search(line)
            if match:
                pieces_str, weight_str, nature = match.groups()
                pieces = int(pieces_str)
                raw_weight = float(weight_str)
                weight_rounded = math.ceil(raw_weight)
                nature_clean = nature.strip().upper()

                # Проверяем следующую строку на наличие спецкода ИАТА (например /PEF, /PER, /VAL, /DGR, /HUM)
                iata_code = ""
                if i + 1 < len(lines):
                    next_line = lines[i + 1]
                    code_match = re.match(r'^/([A-Z]{3,4})(?:/[A-Z]{3,4})*$', next_line, re.I)
                    if code_match and next_line.upper() != "/LAST":
                        iata_code = next_line.lstrip("/").upper()
                        i += 1  # пропускаем строку кода

                if iata_code:
                    fbl_items.append(f"{pieces}/{weight_rounded}/{iata_code}/{nature_clean}")
                else:
                    fbl_items.append(f"{pieces}/{weight_rounded}/{nature_clean}")
            i += 1

        if fbl_items:
            cargo_formatted = ", ".join(fbl_items)
            return {'cargo': cargo_formatted, 'mail': '', 'baggage': ''}

    # 2. ПРОВЕРКА И ПАРСИНГ ТЕЛЕГРАММЫ UWS
    is_uws = (
        code_upper == "UWS" or
        first_line_upper.startswith("UWS") or
        second_line_upper.startswith("UWS")
    )

    if not is_uws:
        return {'cargo': '', 'mail': '', 'baggage': ''}

    cargo_total = 0
    mail_total = 0
    baggage_total = 0
    has_cargo = False
    has_mail = False
    has_baggage = False

    # В телеграмме UWS строки загрузки имеют формат:
    # -KEJ/154P/C или -KEJ/20P/M или /154P/C или KEJ/154/C
    uws_pattern = re.compile(r'(?:^|[-./\s])(?:[A-Z]{3}/)?(\d+)(?:P|K|KG|PC)?/([CMBE])(?:\b|[/\s]|$)', re.I)

    for line in lines:
        # Пропускаем заголовок "UWS" и строку с рейсом (например N4491/29.AER)
        if line.upper() == "UWS" or re.match(r'^[A-Z0-9]{2,6}/\d{1,2}\.[A-Z]{3}', line, re.I):
            continue

        for match in uws_pattern.finditer(line):
            weight_str, item_type = match.groups()
            weight = int(weight_str)
            t_type = item_type.upper()
            if t_type == 'C': # Cargo (Груз)
                cargo_total += weight
                has_cargo = True
            elif t_type == 'M': # Mail (Почта)
                mail_total += weight
                has_mail = True
            elif t_type in ('B', 'E'): # Baggage / Equipment
                baggage_total += weight
                has_baggage = True

    return {
        'cargo': str(cargo_total) if has_cargo and cargo_total > 0 else '',
        'mail': str(mail_total) if has_mail and mail_total > 0 else '',
        'baggage': str(baggage_total) if has_baggage and baggage_total > 0 else ''
    }


def parse_crew(crew_xml_str: str) -> tuple:
    """
    Парсинг структуры экипажа из XML строки.
    Возвращает кортеж (летный, салон, итс, пассажиры).
    """
    cockpit = 0
    cabin = 0
    its = 0
    pax = 0

    if not crew_xml_str or "<!DOCTYPE" in crew_xml_str.upper() or "<!ENTITY" in crew_xml_str.upper():
        return cockpit, cabin, its, pax

    try:
        root = ET.fromstring(crew_xml_str)
        for emp in root.findall("employee"):
            ctype = emp.get("crewType")
            if ctype == "0":
                cockpit += 1
            elif ctype == "1":
                cabin += 1
            elif ctype == "2":
                its += 1
            elif ctype == "4":
                pax += 1
            else:
                arm = emp.get("armChair", "")
                if arm in ("КС", "2П", "ПИ", "КСи", "КВС/Н"):
                    cockpit += 1
                elif arm in ("СБ", "БП", "БИ"):
                    cabin += 1
                elif arm in ("ИС", "ИТС"):
                    its += 1
                elif arm == "П":
                    pax += 1
    except Exception:
        pass

    return cockpit, cabin, its, pax


def parse_pax_count(pax_str: str, load_list: list = None) -> str:
    """
    Парсинг количества пассажиров (PAX, NOTES).
    Берется сумма первых двух чисел (взрослые + ребенок большой РБ),
    третья цифра (ребенок маленький РМ / инфант без места) не учитывается.
    """
    if load_list and isinstance(load_list, list) and len(load_list) > 0:
        leg0 = load_list[0]
        if isinstance(leg0, dict) and ("ADT" in leg0 or "CHD" in leg0):
            adt = int(leg0.get("ADT") or 0)
            chd = int(leg0.get("CHD") or 0)
            return str(adt + chd)

    if not pax_str:
        return ""
    parts = str(pax_str).strip().split("/")
    if len(parts) >= 2:
        try:
            adults = int(parts[0].strip())
            children = int(parts[1].strip())
            return str(adults + children)
        except ValueError:
            pass
    elif len(parts) == 1:
        try:
            return str(int(parts[0].strip()))
        except ValueError:
            return str(pax_str).strip()
    return str(pax_str).strip()


def parse_pax_details(pax_str: str, load_list: list = None) -> dict:
    """
    Детальный парсинг пассажиров:
    pax_m (мужчины), pax_f (женщины), pax_ch (дети), pax_inf (младенцы), pax_total (всего).
    """
    res = {
        "pax_m": "",
        "pax_f": "",
        "pax_ch": "",
        "pax_inf": "",
        "pax_total": ""
    }
    if load_list and isinstance(load_list, list) and len(load_list) > 0:
        leg0 = load_list[0]
        if isinstance(leg0, dict):
            m = leg0.get("M") or leg0.get("Male") or leg0.get("Man")
            w = leg0.get("W") or leg0.get("F") or leg0.get("Female") or leg0.get("Woman")
            ch = leg0.get("CHD") or leg0.get("CH") or leg0.get("C")
            inf = leg0.get("INF") or leg0.get("Inf") or leg0.get("I")
            adt = leg0.get("ADT") or leg0.get("Adult") or leg0.get("A")

            if m is not None or w is not None:
                res["pax_m"] = str(int(m or 0)) if m is not None else ""
                res["pax_f"] = str(int(w or 0)) if w is not None else ""
            elif adt is not None:
                adt_val = int(adt or 0)
                m_val = (adt_val + 1) // 2
                f_val = adt_val - m_val
                res["pax_m"] = str(m_val) if m_val > 0 else ""
                res["pax_f"] = str(f_val) if f_val > 0 else ""

            if ch is not None:
                res["pax_ch"] = str(int(ch or 0))
            if inf is not None:
                res["pax_inf"] = str(int(inf or 0))

            tot_adt = int(res["pax_m"] or 0) + int(res["pax_f"] or 0)
            tot_ch = int(res["pax_ch"] or 0)
            if tot_adt + tot_ch > 0:
                res["pax_total"] = str(tot_adt + tot_ch)
                return res

    if pax_str:
        parts = [p.strip() for p in str(pax_str).split('/') if p.strip()]
        if len(parts) >= 4:
            res["pax_m"] = parts[0]
            res["pax_f"] = parts[1]
            res["pax_ch"] = parts[2]
            res["pax_inf"] = parts[3]
            try:
                res["pax_total"] = str(int(parts[0]) + int(parts[1]) + int(parts[2]))
            except ValueError:
                pass
        elif len(parts) == 3:
            try:
                adt_val = int(parts[0])
                m_val = (adt_val + 1) // 2
                f_val = adt_val - m_val
                res["pax_m"] = str(m_val)
                res["pax_f"] = str(f_val)
                res["pax_ch"] = parts[1]
                res["pax_inf"] = parts[2]
                res["pax_total"] = str(adt_val + int(parts[1]))
            except ValueError:
                pass
        elif len(parts) == 2:
            try:
                adt_val = int(parts[0])
                m_val = (adt_val + 1) // 2
                f_val = adt_val - m_val
                res["pax_m"] = str(m_val)
                res["pax_f"] = str(f_val)
                res["pax_ch"] = parts[1]
                res["pax_total"] = str(adt_val + int(parts[1]))
            except ValueError:
                pass
        elif len(parts) == 1 and parts[0].isdigit():
            try:
                adt_val = int(parts[0])
                m_val = (adt_val + 1) // 2
                f_val = adt_val - m_val
                res["pax_m"] = str(m_val)
                res["pax_f"] = str(f_val)
                res["pax_total"] = str(adt_val)
            except ValueError:
                pass

    return res


FLEET_TAIL_TO_TYPE = {
    # Airbus A330-200
    "73270": "332",
    # Airbus A330-300
    "73849": "333",
    # Airbus A321
    "73273": "321",
    "73326": "321",
    # Boeing 777-200ER
    "73272": "772",
    "73347": "772",
    # Boeing 737-900ER (73J -> 739)
    "73343": "739",
    "73344": "739",
    # Embraer E190
    "02740": "190",
    "02741": "190",
    "02743": "190",
    # Boeing 737-800 (73H -> 738)
    "73269": "738",
    "73312": "738",
    "73313": "738",
    "73314": "738",
    "73315": "738",
    "73316": "738",
    "73317": "738",
    "73318": "738",
    "73319": "738",
    "73321": "738",
    "73325": "738",
}

LAYOUT_TO_TYPE = {
    "365": "332",  # A330-200
    "379": "333",  # A330-300
    "440": "772",  # B777-200
    "220": "321",  # A321
    "214": "321",  # A321
    "215": "739",  # B737-900
    "189": "738",  # B737-800
    "110": "190",  # E190
}


def normalize_plane_type(raw_type: str) -> str:
    """
    Нормализация типа ВС:
    73H (и русское 73Н) -> 738 (Boeing 737-800)
    73J (и русское 73Й) -> 739 (Boeing 737-900)
    E90 -> 190 (Embraer E190)
    """
    if not raw_type:
        return ""
    t = str(raw_type).strip().upper()
    if t in ("73H", "73Н"):
        return "738"
    if t in ("73J", "73Й"):
        return "739"
    if t == "E90":
        return "190"
    return t


def detect_plane_type(raw_type: str = None, tail: str = None, layout: str = None) -> str:
    """
    Интеллектуальное определение типа ВС:
    1. По переданному значению типа с нормализацией (73H->738, 73J->739, E90->190)
    2. По реестру флота авиакомпаний Nordwind / Ikar (хвостовой номер)
    3. По характерной пассажирской компоновке (например 365->332, 220->321, 189->738)
    """
    if raw_type:
        norm = normalize_plane_type(raw_type)
        if norm:
            return norm
    if tail:
        clean_tail = str(tail).upper().replace("RA-", "").replace("RA", "").replace("-", "").strip()
        clean_digits = re.sub(r"\D", "", clean_tail)
        if clean_digits in FLEET_TAIL_TO_TYPE:
            return FLEET_TAIL_TO_TYPE[clean_digits]
    if layout:
        clean_layout = str(layout).strip()
        if clean_layout in LAYOUT_TO_TYPE:
            return LAYOUT_TO_TYPE[clean_layout]
    return ""


def process_flights(
    candidate_flights: list,
    preliminaries: dict = None,
    start_dt_msk: datetime = None,
    end_dt_msk: datetime = None,
    allowed_departures: set = None
) -> list:
    """
    Обработка и форматирование данных рейсов под итоговую таблицу.
    Фильтрует по диапазону дат и времени (МСК), SVO (pax==0) и сортирует по времени вылета.
    """
    if preliminaries is None:
        preliminaries = {}

    active_departures = set(allowed_departures) if allowed_departures is not None else ALLOWED_DEPARTURES

    if start_dt_msk and start_dt_msk.tzinfo is None:
        start_dt_msk = start_dt_msk.replace(tzinfo=MSK_TZ)
    if end_dt_msk and end_dt_msk.tzinfo is None:
        end_dt_msk = end_dt_msk.replace(tzinfo=MSK_TZ)

    # Индексация всех рейсов по бортовым номерам для поиска входящих плеч
    flights_by_tail = {}
    for fl in candidate_flights:
        raw_t = (fl.get("pln") or "").strip()
        c_tail = raw_t.replace("RA-", "").replace("RA", "").replace("-", "").strip()
        if c_tail:
            if c_tail not in flights_by_tail:
                flights_by_tail[c_tail] = []
            flights_by_tail[c_tail].append(fl)

    # Дедупликация и фильтрация рейсов (исключаем резервы ~РЕЗ с красной буквой R)
    seen_keys = set()
    unique_candidates = []
    for fl in candidate_flights:
        flight_no = (fl.get("flight") or "").strip()
        dep = (fl.get("airPortTOCode") or "").strip().upper()
        arr = (fl.get("airPortLACode") or "").strip().upper()

        # Исключаем любые резервы (~РЕ307д, ~РЕЗ, РЕЗ, REZ, ~ и т.д.) и спецрейсы
        if not flight_no or flight_no.startswith("~") or "~" in flight_no:
            continue
        fl_upper = flight_no.upper()
        if "РЕЗ" in fl_upper or "REZ" in fl_upper:
            continue
        if fl_upper.startswith("РЕ") or fl_upper.startswith("RE"):
            continue
        if fl.get("isSpecialFlight") is True:
            continue

        # Фильтр по разрешенным аэропортам вылета
        if dep not in active_departures:
            continue

        fl_key = (
            flight_no.replace("-", "").replace(" ", "").upper(),
            fl.get("dateTakeoff"),
            dep,
            arr
        )
        if fl_key not in seen_keys:
            seen_keys.add(fl_key)
            unique_candidates.append(fl)

    # Параллельная дозагрузка preliminary (пассажиры/экипаж/города) и telegrams (UWS/LDM груз/почта)
    missing_pf_ids = [
        (fl.get("pfRecordId"), fl.get("_client"))
        for fl in unique_candidates
        if fl.get("pfRecordId") and fl.get("pfRecordId") not in preliminaries
    ]

    telegrams = {}
    if missing_pf_ids:
        print(f"[*] Загрузка оперативной информации (пассажиры, продажи, телеграммы UWS) для {len(missing_pf_ids)} рейсов...")
        # Ограничиваем нагрузку на слабый офисный процессор: максимум 2-3 потока
        # чтобы браузер, Excel и другие программы пользователя не зависали
        cpu_workers = max(1, min(3, os.cpu_count() or 2))
        with ThreadPoolExecutor(max_workers=cpu_workers) as executor:
            future_to_prelim = {}
            future_to_telex = {}
            for pf_id, client in missing_pf_ids:
                if client is not None:
                    future_to_prelim[executor.submit(client.fetch_flight_preliminary, pf_id)] = pf_id
                    future_to_telex[executor.submit(client.fetch_flight_telex, pf_id)] = pf_id
                    # Микро-квантование для освобождения CPU/IO другим приложениям Windows
                    import time
                    time.sleep(0.015)
            for future in as_completed(future_to_prelim):
                pf_id = future_to_prelim[future]
                try:
                    preliminaries[pf_id] = future.result()
                except Exception:
                    preliminaries[pf_id] = {}
            for future in as_completed(future_to_telex):
                pf_id = future_to_telex[future]
                try:
                    telegrams[pf_id] = future.result()
                except Exception:
                    telegrams[pf_id] = {}

    processed = []

    for fl in unique_candidates:
        flight_no = (fl.get("flight") or "").strip()
        dep = (fl.get("airPortTOCode") or "").strip().upper()
        arr = (fl.get("airPortLACode") or "").strip().upper()
        pf_id = fl.get("pfRecordId")

        # Номер рейса без дефисов (например N4-1442 -> N41442, EO-487 -> EO487)
        flight_clean = flight_no.replace("-", "").replace(" ", "")

        # Ожидаемое / расчетное время вылета (при переносе/задержке) или плановое по расписанию
        # Приоритет: 1. Расчетное/перенесенное (dateTakeoffCalculation) -> 2. Плановое (dateTakeoff) -> 3. Фактическое (dateTakeoffReal)
        # Обратите внимание: dateTakeoffReal не заменяет ожидаемое время вылета, а выводится отдельно в колонке "Маршрут" как реальный взлет!
        takeoff_raw = fl.get("dateTakeoffCalculation") or fl.get("dateTakeoff") or fl.get("dateTakeoffReal")
        time_str = ""
        sort_timestamp = 0
        dt_msk = None

        if takeoff_raw:
            try:
                dt_utc = datetime.fromisoformat(takeoff_raw.replace("Z", "+00:00"))
                # Перевод в Московское время (МСК = UTC+3)
                dt_msk = dt_utc.astimezone(MSK_TZ)
                # Формат H:MM (например 7:20, 1:35, 11:15)
                time_str = f"{dt_msk.hour}:{dt_msk.strftime('%M')}"
                sort_timestamp = int(dt_msk.timestamp())
            except Exception:
                pass

        # Фильтрация по точному диапазону времени в Московском часовом поясе
        if start_dt_msk and end_dt_msk and dt_msk:
            if dt_msk < start_dt_msk or dt_msk > end_dt_msk:
                continue
        # Номер ВС (очищенный от префикса RA)
        raw_tail = (fl.get("pln") or "").strip()
        tail_clean = raw_tail.replace("RA-", "").replace("RA", "").replace("-", "").strip()

        # Компановка
        layout = (fl.get("prePlaneComponovkaInfo") or "").strip()

        # Тип ВС (с нормализацией: 73H -> 738, 73J -> 739, авто-определением по борту/компоновке)
        raw_type = (fl.get("plnType") or fl.get("planeType") or "").strip()
        ac_type = detect_plane_type(raw_type=raw_type, tail=tail_clean, layout=layout)

        # Экипаж (4 разные цифры через слеш: Летный/Салон/ИТС/Пассажиры)
        cockpit, cabin, its, pax = parse_crew(fl.get("crew"))
        crew_str = f"{cockpit}/{cabin}/{its}/{pax}"

        # Оперативная информация (пассажиры/продажи)
        pax_raw = ""

        oper_data = preliminaries.get(pf_id, {})
        preliminary_list = oper_data.get("preliminary", [])
        load_list = oper_data.get("load", [])
        if preliminary_list and isinstance(preliminary_list, list):
            leg0 = preliminary_list[0]
            if isinstance(leg0, dict):
                pax_raw = (leg0.get("prePassengerInfo") or "").strip()
                # Если компоновка в основном списке была пустой, берем из preliminary
                if not layout:
                    layout = (leg0.get("prePlaneComponovkaInfo") or "").strip()

        if not ac_type and layout:
            ac_type = detect_plane_type(raw_type=raw_type, tail=tail_clean, layout=layout)

        pax_notes = parse_pax_count(pax_raw, load_list)
        pax_details = parse_pax_details(pax_raw, load_list)

        # Парсинг телеграмм (FBL / FFM / UWS) для извлечения Груза (Cargo) и Почты (Mail)
        telex_data = telegrams.get(pf_id, {})
        telex_text = (telex_data.get("load_text") or telex_data.get("text", "")) if isinstance(telex_data, dict) else ""
        telex_code = telex_data.get("load_code") or telex_data.get("target_name") or telex_data.get("code") or ""
        tlg_load = parse_telegram_load(telex_text, telex_code)

        cargo_val = tlg_load.get("cargo", "")
        mail_val = tlg_load.get("mail", "")

        # Парсинг телеграммы CFP для автоматического извлечения топлива (Block, Trip, Taxi)
        cfp_text = telex_data.get("cfp_text", "") if isinstance(telex_data, dict) else ""
        tlg_fuel = parse_telegram_cfp(cfp_text)
        fuel_block = tlg_fuel.get("fuel_block", "")
        fuel_trip = tlg_fuel.get("fuel_trip", "")
        fuel_taxi = tlg_fuel.get("fuel_taxi", "")
        galley_val = tlg_fuel.get("galley", "")

        # Если в телеграмме нет, проверяем блок load в preliminary
        if not cargo_val and load_list and isinstance(load_list, list) and len(load_list) > 0:
            leg_load = load_list[0]
            if isinstance(leg_load, dict):
                cg = leg_load.get("Cg", 0)
                if cg and int(cg) > 0:
                    cargo_val = str(cg)

        if not mail_val and load_list and isinstance(load_list, list) and len(load_list) > 0:
            leg_load = load_list[0]
            if isinstance(leg_load, dict):
                ml = leg_load.get("Ml", 0)
                if ml and int(ml) > 0:
                    mail_val = str(ml)

        # Условие для SVO: рейсы с вылетом из SVO включаются ТОЛЬКО если пассажиров 0 (и данные достоверно загружены)
        if dep == "SVO":
            if not pax_notes or not str(pax_notes).isdigit() or int(pax_notes) > 0:
                continue

        # Маршрут: город ПРИЛЁТА сверху, DEP-ARR снизу
        city_name = IATA_CITIES.get(arr) or ""
        if not city_name and preliminary_list and isinstance(preliminary_list, list):
            # Если аэропорта нет в словаре, парсим динамически из 2-го сегмента ответа сервера
            if len(preliminary_list) > 1 and isinstance(preliminary_list[1], dict):
                raw_name = (preliminary_list[1].get("airportName") or "").strip()
                if "(" in raw_name:
                    raw_name = raw_name.split("(")[0].strip()
                if raw_name:
                    city_name = raw_name

        if city_name:
            route_str = f"{city_name}\n{dep}-{arr}"
        else:
            route_str = f"{dep}-{arr}"

        # Вычисление параметров движения борта (В пути -> Сел -> Вылетел)
        def _parse_msk_hm(raw_iso):
            if not raw_iso:
                return ""
            try:
                d_utc = datetime.fromisoformat(str(raw_iso).replace("Z", "+00:00"))
                d_msk = d_utc.astimezone(MSK_TZ)
                return f"{d_msk.hour}:{d_msk.strftime('%M')}"
            except Exception:
                return ""

        outbound_takeoff_time = _parse_msk_hm(fl.get("dateTakeoffReal"))

        inbound_flight = ""
        inbound_dep = ""
        inbound_takeoff_time = ""
        inbound_landing_calc = ""
        inbound_landing_time = ""
        plane_status = ""

        tail_flights = flights_by_tail.get(tail_clean, [])
        best_inbound = None
        best_inbound_dep_ts = -1
        airborne_leg = None

        for c_in in tail_flights:
            # Проверяем, находится ли борт в воздухе на каком-либо рейсе прямо сейчас
            if c_in.get("dateTakeoffReal") and not c_in.get("dateLandingReal"):
                airborne_leg = c_in

            c_in_arr = (c_in.get("airPortLACode") or "").strip().upper()
            if c_in_arr != dep:
                continue
            if c_in.get("pfRecordId") and fl.get("pfRecordId") and c_in.get("pfRecordId") == fl.get("pfRecordId"):
                continue

            # Время вылета входящего рейса (расчетное/фактическое/плановое)
            in_dep_raw = c_in.get("dateTakeoffCalculation") or c_in.get("dateTakeoffReal") or c_in.get("dateTakeoff")
            if in_dep_raw:
                try:
                    in_dep_utc = datetime.fromisoformat(str(in_dep_raw).replace("Z", "+00:00"))
                    in_dep_ts = int(in_dep_utc.timestamp())
                    # Входящий рейс должен вылетать строго ДО нашего текущего вылета
                    if in_dep_ts > 0 and sort_timestamp > 0:
                        if in_dep_ts >= sort_timestamp:
                            continue
                        # Ищем самый последний/ближайший входящий рейс перед нашим вылетом
                        if in_dep_ts > best_inbound_dep_ts:
                            best_inbound_dep_ts = in_dep_ts
                            best_inbound = c_in
                except Exception:
                    pass

        if best_inbound:
            inbound_flight = (best_inbound.get("flight") or "").strip()
            inbound_dep = (best_inbound.get("airPortTOCode") or "").strip().upper()
            inbound_takeoff_time = _parse_msk_hm(best_inbound.get("dateTakeoffReal"))
            inbound_landing_time = _parse_msk_hm(best_inbound.get("dateLandingReal"))
            inbound_landing_calc = _parse_msk_hm(best_inbound.get("dateLandingCalculation") or best_inbound.get("dateLanding"))

        if outbound_takeoff_time:
            plane_status = "departed"
        elif inbound_landing_time:
            plane_status = "landed"
        elif inbound_takeoff_time:
            plane_status = "inbound_flying"
        elif airborne_leg:
            # Борт в воздухе, но выполняет другой рейс цепочки
            plane_status = "other_flying"
            inbound_flight = (airborne_leg.get("flight") or "").strip()
            inbound_dep = (airborne_leg.get("airPortLACode") or "").strip().upper()
            inbound_landing_calc = _parse_msk_hm(airborne_leg.get("dateLandingCalculation") or airborne_leg.get("dateLanding"))
        elif inbound_dep:
            plane_status = "scheduled"

        processed.append({
            "sort_ts": sort_timestamp,
            "flight_no": flight_clean,
            "flight_date": dt_msk.strftime("%d.%m") if dt_msk else "",
            "route": route_str,
            "std": time_str,
            "tail": tail_clean,
            "ac_type": ac_type,
            "layout": layout,
            "pax": pax_notes,
            "pax_notes": pax_notes,
            "pax_m": pax_details.get("pax_m", ""),
            "pax_f": pax_details.get("pax_f", ""),
            "pax_ch": pax_details.get("pax_ch", ""),
            "pax_inf": pax_details.get("pax_inf", ""),
            "crew": crew_str,
            "fuel": fuel_block,
            "fuel_block": fuel_block,
            "fuel_trip": fuel_trip,
            "fuel_taxi": fuel_taxi,
            "fuel_confirmed": False,
            "galley": galley_val or "D",
            "cargo": cargo_val,
            "mail": mail_val,
            "ldm_cpm_received": bool(telex_data.get("ldm_cpm_received", False)) if isinstance(telex_data, dict) else False,
            "dep": dep,
            "arr": arr,
            "inbound_flight": inbound_flight,
            "inbound_dep": inbound_dep,
            "inbound_takeoff_time": inbound_takeoff_time,
            "inbound_landing_calc": inbound_landing_calc,
            "inbound_landing_time": inbound_landing_time,
            "outbound_takeoff_time": outbound_takeoff_time,
            "plane_status": plane_status
        })

    # Хронологическая сортировка по времени вылета STD
    processed.sort(key=lambda x: (x["sort_ts"], x["dep"], x["flight_no"]))
    return processed


def export_to_excel(
    rows: list,
    output_filename: str,
    start_dt: any = None,
    end_dt: any = None
):
    """
    Экспорт данных в таблицу Excel по точному формату "Суточный план Диспетчера группы центровки".
    """
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Суточный план"

    # Форматирование диапазона дат и времени для заголовка
    if isinstance(start_dt, str) and not end_dt:
        date_header_str = start_dt
    elif isinstance(start_dt, datetime) and isinstance(end_dt, datetime):
        if start_dt.hour == 0 and start_dt.minute == 0 and end_dt.hour == 23 and end_dt.minute >= 59:
            start_fmt = start_dt.strftime("%d.%m.")
            end_fmt = end_dt.strftime("%d.%m.%y")
            date_header_str = f"{start_fmt}-{end_fmt}"
        else:
            start_fmt = start_dt.strftime("%d.%m.%y %H:%M")
            end_fmt = end_dt.strftime("%d.%m.%y %H:%M")
            date_header_str = f"{start_fmt} - {end_fmt}"
    elif isinstance(start_dt, str) and isinstance(end_dt, str):
        date_header_str = f"{start_dt} - {end_dt}"
    else:
        now_dt = datetime.now(MSK_TZ)
        date_header_str = now_dt.strftime("%d.%m.%Y")

    title_text = f"Суточный план Диспетчера группы центровки  {date_header_str}"

    # Строка 1: Главный заголовок
    ws.merge_cells("A1:O1")
    title_cell = ws["A1"]
    title_cell.value = title_text
    title_cell.font = Font(name="Calibri", size=12, bold=True, color="000000")
    title_cell.alignment = Alignment(horizontal="center", vertical="center")
    ws.row_dimensions[1].height = 26

    # Шапка таблицы (15 колонок)
    headers = [
        "№ рейса",      # A
        "Маршрут",      # B
        "Время",        # C
        "Номер\nВС",    # D
        "Компано\nвка", # E
        "PAX,\nNOTES",  # F
        "Экипаж\nЛ/Б/И/П", # G
        "Топливо",      # H
        "MTOW",         # I
        "LIR",          # J
        "Груз",         # K
        "Почта",        # L
        "Багаж",        # M
        "СЗВ",          # N
        "ЛДМ"           # O
    ]

    header_font = Font(name="Calibri", size=11, bold=True, color="000000")
    header_align = Alignment(horizontal="center", vertical="center", wrap_text=True)

    header_border = Border(
        left=Side(style="medium", color="000000"),
        right=Side(style="medium", color="000000"),
        top=Side(style="medium", color="000000"),
        bottom=Side(style="medium", color="000000")
    )

    thin_border = Border(
        left=Side(style="thin", color="000000"),
        right=Side(style="thin", color="000000"),
        top=Side(style="thin", color="000000"),
        bottom=Side(style="thin", color="000000")
    )

    ws.row_dimensions[2].height = 36
    for col_idx, h_text in enumerate(headers, start=1):
        cell = ws.cell(row=2, column=col_idx, value=h_text)
        cell.font = header_font
        if col_idx in (14, 15):
            # Вертикальная ориентация текста для колонок СЗВ и ЛДМ
            cell.alignment = Alignment(horizontal="center", vertical="center", text_rotation=90)
        else:
            cell.alignment = header_align
        cell.border = header_border

    # Стили строк данных (Calibri 11 для таблицы, Calibri 9 для маршрута с городами)
    data_font = Font(name="Calibri", size=11)
    bold_data_font = Font(name="Calibri", size=11, bold=True)
    route_data_font = Font(name="Calibri", size=9)
    align_center = Alignment(horizontal="center", vertical="center", wrap_text=True)

    for idx, r_data in enumerate(rows, start=1):
        row_num = idx + 2
        ws.row_dimensions[row_num].height = 36

        # Номер ВС и Тип ВС (в 2 строки)
        tail_raw = str(r_data.get("tail") or r_data.get("ac_num") or "").strip().replace("RA-", "").replace("RA", "")
        clean_tail = re.sub(r"\D", "", tail_raw) if tail_raw else ""
        tail_num = clean_tail if clean_tail else tail_raw
        ac_t = detect_plane_type(
            raw_type=r_data.get("ac_type"),
            tail=tail_raw,
            layout=r_data.get("layout") or r_data.get("ac_config")
        )
        if tail_num and ac_t:
            tail_val = f"{tail_num}\n{ac_t}"
        elif tail_num and str(tail_num).isdigit():
            tail_val = int(tail_num)
        elif ac_t:
            tail_val = ac_t
        else:
            tail_val = tail_num

        layout_val = int(r_data["layout"]) if str(r_data.get("layout", "")).isdigit() else r_data.get("layout", "")
        pax_val = int(r_data["pax_notes"]) if str(r_data.get("pax_notes", "")).isdigit() else r_data.get("pax_notes", "")
        mtow_val = int(r_data["mtow"]) if str(r_data.get("mtow", "")).isdigit() else r_data.get("mtow", "")

        fuel_val = r_data.get("fuel") or ""
        if not fuel_val:
            fuel_parts = []
            if r_data.get("fuel_block"): fuel_parts.append(f"B:{r_data['fuel_block']}")
            if r_data.get("fuel_trip"): fuel_parts.append(f"T:{r_data['fuel_trip']}")
            if r_data.get("fuel_taxi"): fuel_parts.append(f"Tx:{r_data['fuel_taxi']}")
            fuel_val = " ".join(fuel_parts)

        lir_val = "ДА" if r_data.get("lir") is True or str(r_data.get("lir", "")).upper() in ("ДА", "TRUE", "1") else (r_data.get("lir") or "")
        szv_val = "ДА" if r_data.get("szv") is True or str(r_data.get("szv", "")).upper() in ("ДА", "TRUE", "1") else (r_data.get("szv") or "")
        ldm_val = "ДА" if r_data.get("ldm") is True or str(r_data.get("ldm", "")).upper() in ("ДА", "TRUE", "1") else (r_data.get("ldm") or "")

        row_values = [
            r_data.get("flight_no") or r_data.get("flight") or "",   # A: № рейса
            r_data.get("route") or "",                               # B: Маршрут
            r_data.get("std") or r_data.get("time") or "",          # C: Время
            tail_val,                                                # D: Номер ВС (число)
            layout_val,                                              # E: Компановка (число)
            pax_val,                                                 # F: PAX, NOTES (число)
            r_data.get("crew") or "",                                # G: Экипаж
            fuel_val,                                                # H: Топливо
            mtow_val,                                                # I: MTOW
            lir_val,                                                 # J: LIR
            r_data.get("cargo") or "",                               # K: Груз
            r_data.get("mail") or "",                                # L: Почта
            r_data.get("baggage") or "",                             # M: Багаж
            szv_val,                                                 # N: СЗВ
            ldm_val                                                  # O: ЛДМ
        ]

        for col_idx, val in enumerate(row_values, start=1):
            cell = ws.cell(row=row_num, column=col_idx, value=val)
            # Шрифт ячейки: 9 для Маршрута (B), 11 Bold для PAX (F), 11 обычный для остальных (включая рейс)
            if col_idx == 2:
                cell.font = route_data_font
            elif col_idx == 6:
                cell.font = bold_data_font
            else:
                cell.font = data_font

            cell.alignment = align_center
            cell.border = thin_border

    # Настройка пропорциональных ширин колонок для максимального заполнения листа А4 Альбом
    col_widths = {
        "A": 12.0,  # № рейса
        "B": 16.0,  # Маршрут
        "C": 9.0,   # Время
        "D": 11.0,  # Номер ВС
        "E": 11.5,  # Компановка
        "F": 12.0,  # PAX, NOTES
        "G": 11.5,  # Экипаж
        "H": 15.0,  # Топливо
        "I": 9.5,   # MTOW
        "J": 6.0,   # LIR
        "K": 18.0,  # Груз
        "L": 9.5,   # Почта
        "M": 12.0,  # Багаж
        "N": 5.0,   # СЗВ (вертикально)
        "O": 5.0    # ЛДМ (вертикально)
    }

    for col_letter, width in col_widths.items():
        ws.column_dimensions[col_letter].width = width

    # Фиксация шапки таблицы
    ws.freeze_panes = "A3"

    # Параметры печати: Альбомная ориентация A4 с минимальными полями для максимального заполнения листа
    ws.page_setup.orientation = ws.ORIENTATION_LANDSCAPE
    ws.page_setup.paperSize = ws.PAPERSIZE_A4
    ws.sheet_properties.pageSetUpPr.fitToPage = True
    ws.page_setup.fitToWidth = 1
    ws.page_setup.fitToHeight = 0
    ws.page_margins.left = 0.15
    ws.page_margins.right = 0.15
    ws.page_margins.top = 0.2
    ws.page_margins.bottom = 0.2
    ws.page_margins.header = 0.0
    ws.page_margins.footer = 0.0
    ws.print_options.horizontalCentered = True
    ws.print_options.verticalCentered = False

    if hasattr(output_filename, "write"):
        wb.save(output_filename)
        return output_filename

    if output_filename is None:
        return wb

    # Сохранение файла с обработкой блокировки (если файл открыт в Excel)
    actual_path = output_filename
    try:
        wb.save(output_filename)
    except PermissionError:
        base, ext = os.path.splitext(output_filename)
        for i in range(1, 100):
            alt_path = f"{base}_({i}){ext}"
            try:
                wb.save(alt_path)
                actual_path = alt_path
                print(f"[!] Исходный файл открыт в Excel. Сохранено в: {actual_path}")
                break
            except PermissionError:
                continue

    print(f"[+] Файл успешно сохранен: {os.path.abspath(actual_path)}")
    # Принудительно освобождаем память от тяжелого объекта openpyxl
    try:
        del wb
        gc.collect()
    except Exception:
        pass
    return actual_path


def parse_time_arg(time_str: str, default_h: int = 0, default_m: int = 0) -> tuple[int, int]:
    """Парсинг строкового времени в формате ЧЧ:ММ."""
    if not time_str:
        return default_h, default_m
    time_str = time_str.strip().replace("-", ":").replace(".", ":")
    try:
        parts = time_str.split(":")
        if len(parts) == 1:
            h = int(parts[0])
            m = 0
        elif len(parts) >= 2:
            h = int(parts[0])
            m = int(parts[1])
        else:
            return default_h, default_m
        if 0 <= h <= 23 and 0 <= m <= 59:
            return h, m
    except Exception:
        pass
    return default_h, default_m


def parse_date_arg(date_str: str) -> datetime:
    """Парсинг строковой даты (поддерживает ДД.ММ.ГГГГ, ДД/ММ/ГГГГ и сплошной ввод ДДММГГГГ)."""
    date_str = date_str.strip()
    digits = "".join(c for c in date_str if c.isdigit())
    if len(digits) == 8:
        try:
            return datetime.strptime(digits, "%d%m%Y")
        except ValueError:
            pass
    elif len(digits) == 6:
        try:
            return datetime.strptime(digits, "%d%m%y")
        except ValueError:
            pass

    for fmt in ("%d.%m.%Y", "%d.%m.%y", "%Y-%m-%d", "%d/%m/%Y"):
        try:
            return datetime.strptime(date_str, fmt)
        except ValueError:
            pass
    try:
        cur_year = datetime.now().year
        return datetime.strptime(f"{date_str}.{cur_year}", "%d.%m.%Y")
    except ValueError:
        pass
    raise ValueError(f"Неверный формат даты: {date_str}. Используйте ДД.ММ.ГГГГ")


def run_parse(
    start_date: datetime,
    end_date: datetime,
    output_path: str = None,
    filter_name: str = "WBGarantiya",
    prompt_code_callback=None,
    start_time_str: str = "00:00",
    end_time_str: str = "23:59",
    allowed_departures: set = None
) -> tuple[bool, str, int, str]:
    """
    Основная программная функция выгрузки расписания с учетом диапазона дат и времени (МСК).
    Выгружает данные с Nordwind и Икар, объединяет и сортирует хронологически.
    Возвращает (успех, сообщение, количество_рейсов, путь_к_файлу).
    """
    s_h, s_m = parse_time_arg(start_time_str, 0, 0)
    e_h, e_m = parse_time_arg(end_time_str, 23, 59)

    start_dt_msk = datetime(start_date.year, start_date.month, start_date.day, s_h, s_m, 0, tzinfo=MSK_TZ)
    end_dt_msk = datetime(end_date.year, end_date.month, end_date.day, e_h, e_m, 59, tzinfo=MSK_TZ)

    start_str = start_dt_msk.strftime("%d.%m.%Y")
    end_str = end_dt_msk.strftime("%d.%m.%Y")

    if not output_path:
        if s_h == 0 and s_m == 0 and e_h == 23 and e_m == 59:
            output_path = f"План_{start_str}_{end_str}.xlsx"
        else:
            s_t = f"{s_h:02d}-{s_m:02d}"
            e_t = f"{e_h:02d}-{e_m:02d}"
            output_path = f"План_{start_str}_{s_t}_{end_str}_{e_t}.xlsx"

    client_nws = AviaBitClient(username=DEFAULT_NW_USERNAME, password=DEFAULT_NW_PASSWORD, base_url=BASE_URL_NORDWIND, session_filename=".session.json", name="Nordwind")
    client_ikar = AviaBitClient(username=DEFAULT_IK_USERNAME, password=DEFAULT_IK_PASSWORD, base_url=BASE_URL_IKAR, session_filename=".session_ikar.json", name="Икар")

    ok_nws = client_nws.login(prompt_code_callback=prompt_code_callback)
    ok_ikar = client_ikar.login(prompt_code_callback=prompt_code_callback)

    if not ok_nws and not ok_ikar:
        return False, "Не удалось авторизоваться ни на одном из порталов (Nordwind / Икар). Проверьте доступ и коды 2FA.", 0, ""

    all_flights = []

    if ok_nws:
        t_id_nws = client_nws.get_template_id(filter_name)
        fl_nws = client_nws.fetch_schedule(start_date, end_date, t_id_nws)
        for fl in fl_nws:
            fl["_client"] = client_nws
            all_flights.append(fl)

    if ok_ikar:
        t_id_ikar = client_ikar.get_template_id(filter_name)
        fl_ikar = client_ikar.fetch_schedule(start_date, end_date, t_id_ikar)
        for fl in fl_ikar:
            fl["_client"] = client_ikar
            all_flights.append(fl)

    if not all_flights:
        return False, f"Рейсы за период {start_str} - {end_str} не найдены ни на одном сервере.", 0, ""

    rows = process_flights(all_flights, start_dt_msk=start_dt_msk, end_dt_msk=end_dt_msk, allowed_departures=allowed_departures)
    if not rows:
        return False, "Нет рейсов, соответствующих указанным аэропортам вылета и интервалу времени.", 0, ""

    actual_saved_path = export_to_excel(rows, output_path, start_dt_msk, end_dt_msk)
    return True, f"Успешно выгружено {len(rows)} рейсов (Nordwind + Икар) в файл:\n{os.path.abspath(actual_saved_path)}", len(rows), actual_saved_path


def main():
    parser = argparse.ArgumentParser(description="Парсер расписания полетов AviaBit в Excel.")
    parser.add_argument("--start", "-s", type=str, help="Дата начала периода (ДД.ММ.ГГГГ)")
    parser.add_argument("--end", "-e", type=str, help="Дата окончания периода (ДД.ММ.ГГГГ)")
    parser.add_argument("--out", "-o", type=str, help="Путь к выходному файлу Excel (.xlsx)")
    parser.add_argument("--filter", "-f", type=str, default="WBGarantiya", help="Название фильтра (по умолчанию WBGarantiya)")
    args = parser.parse_args()

    print("=" * 65)
    print("        ПАРСЕР РАСПИСАНИЯ ПОЛЕТОВ AVIABIT -> EXCEL")
    print("=" * 65)

    start_date = None
    end_date = None

    if args.start:
        try:
            start_date = parse_date_arg(args.start)
        except ValueError as err:
            print(f"[-] {err}")
            sys.exit(1)
    else:
        while not start_date:
            def_start = datetime.now().strftime("%d.%m.%Y")
            val = input(f"Введите дату начала [ДД.ММ.ГГГГ] (по умолчанию {def_start}): ").strip()
            if not val:
                val = def_start
            try:
                start_date = parse_date_arg(val)
            except ValueError as err:
                print(f"[-] {err}")

    if args.end:
        try:
            end_date = parse_date_arg(args.end)
        except ValueError as err:
            print(f"[-] {err}")
            sys.exit(1)
    else:
        while not end_date:
            def_end = start_date.strftime("%d.%m.%Y")
            val = input(f"Введите дату окончания [ДД.ММ.ГГГГ] (по умолчанию {def_end}): ").strip()
            if not val:
                val = def_end
            try:
                end_date = parse_date_arg(val)
                if end_date < start_date:
                    print("[-] Дата окончания не может быть раньше даты начала!")
                    end_date = None
            except ValueError as err:
                print(f"[-] {err}")

    success, msg, count, saved_file = run_parse(start_date, end_date, args.out, args.filter)
    if success:
        print("=" * 65)
        print(msg)
        print("=" * 65)
    else:
        print(f"[-] {msg}")
        sys.exit(1)


if __name__ == "__main__":
    main()
