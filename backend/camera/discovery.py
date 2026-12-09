from __future__ import annotations

import ipaddress
import socket
from concurrent.futures import ThreadPoolExecutor, as_completed
from typing import Any
from urllib.parse import urlparse

import requests


def normalize_camera_base_url(host_or_url: str | None) -> str:
    raw = (host_or_url or "").strip() or "192.168.4.1"
    if "://" not in raw:
        raw = f"http://{raw}"
    parsed = urlparse(raw)
    host = parsed.hostname or "192.168.4.1"
    return f"http://{host}"


def probe_tria_camera(host: str, timeout: float = 0.8) -> dict[str, Any] | None:
    base = normalize_camera_base_url(host)
    try:
        resp = requests.get(f"{base}/health", timeout=timeout)
        if resp.status_code != 200:
            return None
        data = resp.json()
        if not isinstance(data, dict):
            return None
        is_tria = (
            data.get("device") == "tria-cam"
            or "sensor_pid" in data
            or "stream_url" in data
        )
        if not is_tria:
            return None

        resolved_ip = str(data.get("ip") or host)
        return {
            "ip": resolved_ip,
            "host": host,
            "mode": str(data.get("mode") or "STA"),
            "ssid": str(data.get("ssid") or ""),
            "mdns": str(data.get("mdns") or "tria-cam.local"),
            "streamUrl": f"http://{resolved_ip}:81/stream",
            "healthUrl": f"http://{resolved_ip}/health",
            "ok": bool(data.get("ok", True)),
        }
    except Exception:  # noqa: BLE001
        return None


def _get_local_ipv4_addresses() -> set[str]:
    ips: set[str] = set()
    for target in ("8.8.8.8", "192.168.1.1", "10.0.0.1"):
        sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        try:
            sock.connect((target, 80))
            local_ip = sock.getsockname()[0]
            if local_ip and not local_ip.startswith("127."):
                ips.add(local_ip)
        except OSError:
            pass
        finally:
            sock.close()

    try:
        for addr in socket.gethostbyname_ex(socket.gethostname())[2]:
            if addr and not addr.startswith("127."):
                ips.add(addr)
    except OSError:
        pass
    return ips


def _build_candidate_hosts() -> list[str]:
    candidates: list[str] = ["tria-cam.local", "192.168.4.1"]
    seen = set(candidates)

    for local_ip in _get_local_ipv4_addresses():
        try:
            network = ipaddress.ip_network(f"{local_ip}/24", strict=False)
        except ValueError:
            continue
        for host_ip in network.hosts():
            ip_str = str(host_ip)
            if ip_str == local_ip or ip_str in seen:
                continue
            seen.add(ip_str)
            candidates.append(ip_str)
    return candidates


def discover_tria_cameras(timeout: float = 0.75) -> list[dict[str, Any]]:
    candidates = _build_candidate_hosts()
    found_by_ip: dict[str, dict[str, Any]] = {}

    with ThreadPoolExecutor(max_workers=32) as pool:
        future_map = {
            pool.submit(probe_tria_camera, host, timeout): host for host in candidates
        }
        for future in as_completed(future_map):
            item = future.result()
            if item is not None:
                found_by_ip[item["ip"]] = item

    return sorted(found_by_ip.values(), key=lambda c: (c["mode"] != "STA", c["ip"]))


def scan_camera_wifi(host: str = "192.168.4.1", timeout: float = 8.0) -> list[dict[str, Any]]:
    base = normalize_camera_base_url(host)
    resp = requests.get(f"{base}/wifi/scan", timeout=timeout)
    resp.raise_for_status()
    data = resp.json()
    networks = data.get("networks", []) if isinstance(data, dict) else []
    return sorted(networks, key=lambda item: int(item.get("rssi", -100)), reverse=True)


def provision_camera_wifi(
    ssid: str,
    password: str,
    host: str = "192.168.4.1",
    timeout: float = 16.0,
) -> dict[str, Any]:
    base = normalize_camera_base_url(host)
    resp = requests.post(
        f"{base}/wifi/connect",
        json={"ssid": ssid, "password": password},
        timeout=timeout,
    )
    data = resp.json() if resp.content else {}
    if resp.status_code >= 400 or not data.get("ok"):
        detail = data.get("error") or f"La cámara respondió HTTP {resp.status_code}"
        raise RuntimeError(detail)
    return data


def reset_camera_wifi(host: str = "192.168.4.1", timeout: float = 6.0) -> dict[str, Any]:
    base = normalize_camera_base_url(host)
    resp = requests.post(f"{base}/wifi/reset", timeout=timeout)
    resp.raise_for_status()
    return resp.json()
