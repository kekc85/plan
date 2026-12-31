# -*- coding: utf-8 -*-
"""
Облачный HTTP-шлюз (ретранслятор) для Yandex Cloud Functions (Python 3.12).
Точка входа: index.handler
Переменная окружения: RELAY_SECRET (произвольная секретная строка).
Внешние зависимости не требуются (только стандартная библиотека Python).
"""

import base64
import gzip
import hmac
import json
import os
import re
import ssl
import time
import urllib.error
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor, as_completed

# Белый список допустимых хостов и маршрутов AviaBit
ALLOWED_HOSTS = {
    "aviabit.nordwindairlines.ru",
    "aviabit.ikar.aero",
}

ALLOWED_PATHS = {
    "/api/auth",
    "/api/plan-flight",
    "/api/preliminary-crew-load",
    "/api/telex-list",
    "/api/telex-message",
}

ALLOWED_METHODS = {"GET", "POST"}
MAX_BATCH_SIZE = 60
DEFAULT_MAX_WORKERS = 3
COOKIE_SID_RE = re.compile(r"connect\.sid=([^;]+)", re.IGNORECASE)


class NoRedirectHandler(urllib.request.HTTPRedirectHandler):
    """Запрещает автоматические редиректы, чтобы 302 на /login возвращался как статус 302."""

    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


_OPENER = urllib.request.build_opener(
    NoRedirectHandler(),
    urllib.request.HTTPSHandler(context=ssl.create_default_context()),
)


def _json_response(status_code, data):
    """Формирует HTTP-ответ в формате Yandex Cloud Functions."""
    return {
        "statusCode": status_code,
        "headers": {
            "Content-Type": "application/json; charset=utf-8",
            "Cache-Control": "no-store",
        },
        "body": json.dumps(data, ensure_ascii=False),
    }


def _get_header_ci(headers, target_name):
    """Ищет HTTP-заголовок без учёта регистра."""
    if not isinstance(headers, dict):
        return ""
    target_lower = target_name.lower()
    for key, value in headers.items():
        if str(key).lower() == target_lower:
            return str(value) if value is not None else ""
    return ""


def _validate_url(url):
    """Проверяет, что URL ведёт строго на разрешённый HTTPS-эндпоинт AviaBit."""
    if not isinstance(url, str) or not url:
        return False, "Пустой URL"
    parsed = urllib.parse.urlparse(url)
    if parsed.scheme.lower() != "https":
        return False, "Разрешён только протокол HTTPS"
    hostname = (parsed.hostname or "").lower()
    if hostname not in ALLOWED_HOSTS:
        return False, f"Запрещённый хост: {hostname}"
    if parsed.path not in ALLOWED_PATHS:
        return False, f"Запрещённый путь: {parsed.path}"
    return True, ""


def _decode_body_bytes(raw_bytes, content_encoding):
    """Распаковывает gzip при необходимости и декодирует тело ответа в строку."""
    if not raw_bytes:
        return ""
    enc = (content_encoding or "").lower()
    if "gzip" in enc:
        try:
            raw_bytes = gzip.decompress(raw_bytes)
        except Exception:
            pass
    return raw_bytes.decode("utf-8", errors="replace")


def _extract_connect_sid(headers):
    """Извлекает значение куки connect.sid из всех заголовков Set-Cookie."""
    if not headers:
        return ""
    cookies = []
    if hasattr(headers, "get_all"):
        cookies = headers.get_all("Set-Cookie") or []
    else:
        val = headers.get("Set-Cookie")
        if val:
            cookies = [val]
    for cookie_line in cookies:
        match = COOKIE_SID_RE.search(str(cookie_line))
        if match:
            return match.group(1).strip()
    return ""


def _clamp_int(value, default, min_val, max_val):
    """Ограничивает целочисленный параметр заданным диапазоном."""
    try:
        num = int(value)
    except (TypeError, ValueError):
        return default
    return max(min_val, min(max_val, num))


def _sanitize_headers(raw_headers):
    """Фильтрует пользовательские заголовки перед отправкой в AviaBit."""
    clean = {}
    if isinstance(raw_headers, dict):
        for k, v in raw_headers.items():
            key = str(k).strip()
            if not key or key.lower() in {"host", "content-length", "connection"}:
                continue
            clean[key] = str(v) if v is not None else ""
    return clean


def _perform_single_request(url, method="GET", headers=None, body=None, timeout=15):
    """Выполняет один HTTP-запрос к AviaBit без автоматического перехода по редиректам."""
    ok_url, err_url = _validate_url(url)
    if not ok_url:
        return {
            "ok": False,
            "status": 403,
            "set_cookie": "",
            "body": "",
            "error": err_url,
            "blocked": True,
        }

    method_upper = str(method or "GET").upper().strip()
    if method_upper not in ALLOWED_METHODS:
        return {
            "ok": False,
            "status": 405,
            "set_cookie": "",
            "body": "",
            "error": f"Недопустимый метод: {method_upper}",
            "blocked": True,
        }

    req_headers = _sanitize_headers(headers)
    data_bytes = None
    if body is not None and method_upper == "POST":
        if isinstance(body, (dict, list)):
            data_bytes = json.dumps(body, ensure_ascii=False).encode("utf-8")
            if not _get_header_ci(req_headers, "Content-Type"):
                req_headers["Content-Type"] = "application/json"
        else:
            data_bytes = str(body).encode("utf-8")

    request = urllib.request.Request(
        url=url,
        data=data_bytes,
        headers=req_headers,
        method=method_upper,
    )

    try:
        with _OPENER.open(request, timeout=timeout) as resp:
            raw_bytes = resp.read()
            status = int(resp.getcode())
            resp_headers = resp.headers
            set_cookie = _extract_connect_sid(resp_headers)
            body_text = _decode_body_bytes(raw_bytes, resp_headers.get("Content-Encoding", ""))
            return {
                "ok": True,
                "status": status,
                "set_cookie": set_cookie,
                "body": body_text,
                "error": "",
            }
    except urllib.error.HTTPError as exc:
        # 302 Found (редирект на /login), 401, 403 и т.п. возвращаем вызывающей стороне как обычный статус
        resp_headers = exc.headers
        set_cookie = _extract_connect_sid(resp_headers)
        try:
            raw_bytes = exc.read()
        except Exception:
            raw_bytes = b""
        enc = resp_headers.get("Content-Encoding", "") if resp_headers else ""
        body_text = _decode_body_bytes(raw_bytes, enc)
        return {
            "ok": False,
            "status": int(exc.code),
            "set_cookie": set_cookie,
            "body": body_text,
            "error": "",
        }
    except Exception as exc:
        return {
            "ok": False,
            "status": 0,
            "set_cookie": "",
            "body": "",
            "error": f"{type(exc).__name__}: {exc}",
        }


def handler(event, context):
    """Главная точка входа Yandex Cloud Function."""
    if not isinstance(event, dict):
        return _json_response(400, {"ok": False, "error": "Некорректный формат события"})

    # Проверка секретного ключа в заголовке X-Relay-Secret (защита от несанкционированного доступа)
    expected_secret = os.environ.get("RELAY_SECRET", "")
    provided_secret = _get_header_ci(event.get("headers") or {}, "X-Relay-Secret")
    if not expected_secret or not provided_secret or not hmac.compare_digest(expected_secret, provided_secret):
        return _json_response(403, {"ok": False, "error": "Unauthorized"})

    # Декодирование JSON-тела запроса
    raw_body = event.get("body") or ""
    if event.get("isBase64Encoded") and isinstance(raw_body, str):
        try:
            raw_body = base64.b64decode(raw_body).decode("utf-8", errors="replace")
        except Exception:
            return _json_response(400, {"ok": False, "error": "Ошибка декодирования Base64"})

    try:
        payload = json.loads(raw_body) if isinstance(raw_body, str) and raw_body.strip() else (
            raw_body if isinstance(raw_body, dict) else {}
        )
    except json.JSONDecodeError:
        return _json_response(400, {"ok": False, "error": "Некорректный JSON"})

    mode = str(payload.get("mode") or "").lower().strip()

    # Режим 1: проверка доступности и авторизации шлюза
    if mode == "ping":
        return _json_response(
            200,
            {
                "ok": True,
                "service": "aeroplan-aviabit-relay-yc",
                "region": "ru-central1",
            },
        )

    # Режим 2: одиночный запрос к AviaBit
    if mode == "single":
        url = payload.get("url", "")
        method = payload.get("method", "GET")
        headers = payload.get("headers") or {}
        body = payload.get("body")
        timeout = _clamp_int(payload.get("timeout"), 15, 1, 20)
        result = _perform_single_request(url, method=method, headers=headers, body=body, timeout=timeout)
        http_status = 403 if result.pop("blocked", False) else 200
        return _json_response(http_status, result)

    # Режим 3: пакетная загрузка GET-запросов (пассажиры, телеграммы) через пул потоков
    if mode == "batch":
        items = payload.get("requests")
        if not isinstance(items, list):
            return _json_response(400, {"ok": False, "error": "Поле requests должно быть массивом"})
        if len(items) > MAX_BATCH_SIZE:
            return _json_response(400, {"ok": False, "error": f"Превышен лимит пакета ({MAX_BATCH_SIZE})"})

        max_workers = _clamp_int(payload.get("max_workers"), DEFAULT_MAX_WORKERS, 1, 4)
        timeout = _clamp_int(payload.get("timeout"), 10, 1, 15)
        results = {}

        if items:
            def _worker(item):
                # Лёгкая пауза снижает пиковую нагрузку на периметр AviaBit
                time.sleep(0.05)
                key = str(item.get("key", ""))
                url = item.get("url", "")
                headers = item.get("headers") or {}
                res = _perform_single_request(url, method="GET", headers=headers, body=None, timeout=timeout)
                return key, {
                    "status": res["status"],
                    "body": res["body"],
                    "error": res["error"],
                }

            with ThreadPoolExecutor(max_workers=max_workers) as pool:
                futures = [pool.submit(_worker, item) for item in items if isinstance(item, dict)]
                for fut in as_completed(futures):
                    try:
                        k, r = fut.result()
                        if k:
                            results[k] = r
                    except Exception as exc:
                        results[f"_err_{id(fut)}"] = {"status": 0, "body": "", "error": str(exc)}

        return _json_response(200, {"ok": True, "results": results})

    return _json_response(400, {"ok": False, "error": f"Неизвестный режим: {mode}"})
