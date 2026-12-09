from __future__ import annotations

from abc import ABC, abstractmethod
from typing import Any


class CloudSyncProvider(ABC):
    """Interfaz desacoplada para sincronizar registros locales (SQLite) hacia la nube."""

    @property
    @abstractmethod
    def provider_name(self) -> str:
        """Nombre del proveedor de sincronización configurado."""

    @abstractmethod
    def sync_bottles(self, bottles: list[dict[str, Any]]) -> list[str]:
        """Envía botellas pendientes (`synced == 0`) y devuelve los IDs sincronizados."""

    @abstractmethod
    def sync_alerts(self, alerts: list[dict[str, Any]]) -> list[str]:
        """Envía alertas pendientes (`synced == 0`) y devuelve los IDs sincronizados."""


class NoOpCloudSyncProvider(CloudSyncProvider):
    """Implementación local por defecto mientras no hay servidor en la nube activo."""

    @property
    def provider_name(self) -> str:
        return "none"

    def sync_bottles(self, bottles: list[dict[str, Any]]) -> list[str]:
        return []

    def sync_alerts(self, alerts: list[dict[str, Any]]) -> list[str]:
        return []
