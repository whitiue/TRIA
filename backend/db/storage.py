from __future__ import annotations

import logging
import shutil
import time
from pathlib import Path

import cv2
import numpy as np

from backend.config import StorageConfig, resolve_project_path

logger = logging.getLogger("tria.storage")


def should_save_snapshot(
    is_defect: bool,
    storage_cfg: StorageConfig,
    good_sequence_index: int,
) -> bool:
    policy = storage_cfg.image_policy
    if policy == "none":
        return False
    if policy == "all":
        return True
    if is_defect:
        return True
    if policy == "defects_and_sample":
        every_n = max(1, storage_cfg.good_sample_every_n)
        return good_sequence_index % every_n == 0
    return False


def save_bottle_snapshot(
    image: np.ndarray | None,
    bottle_id: str,
    is_defect: bool,
    storage_cfg: StorageConfig,
    good_sequence_index: int = 1,
    jpeg_quality: int = 85,
) -> str | None:
    """Guarda snapshot según `image_policy` y devuelve la ruta relativa dentro de snapshots_dir."""
    if image is None or image.size == 0:
        return None
    if not should_save_snapshot(is_defect, storage_cfg, good_sequence_index):
        return None

    snapshots_root = resolve_project_path(storage_cfg.snapshots_dir)
    snapshots_root.mkdir(parents=True, exist_ok=True)

    prefix = "defect" if is_defect else "good"
    filename = f"{prefix}_{bottle_id}.jpg"
    dest = snapshots_root / filename
    ok = cv2.imwrite(str(dest), image, [int(cv2.IMWRITE_JPEG_QUALITY), jpeg_quality])
    if not ok:
        logger.warning("No se pudo guardar snapshot en %s", dest)
        return None
    return filename


def cleanup_old_snapshots(
    snapshots_dir: str | Path,
    retention_days: int,
    now_ts: float | None = None,
) -> dict[str, int]:
    """Elimina snapshots con antigüedad mayor a `retention_days` días."""
    root = resolve_project_path(snapshots_dir)
    if not root.exists():
        return {"deleted": 0, "freed_bytes": 0}

    reference_now = time.time() if now_ts is None else now_ts
    cutoff_ts = reference_now - (max(1, retention_days) * 86400)
    deleted = 0
    freed_bytes = 0

    for item in root.iterdir():
        if not item.is_file():
            continue
        try:
            stat = item.stat()
            if stat.st_mtime < cutoff_ts:
                size = stat.st_size
                item.unlink()
                deleted += 1
                freed_bytes += size
        except OSError as exc:
            logger.warning("No se pudo eliminar snapshot antiguo %s: %s", item, exc)

    return {"deleted": deleted, "freed_bytes": freed_bytes}


def get_disk_space_status(
    target_path: str | Path,
    min_free_disk_mb: int,
) -> dict[str, int | float | bool]:
    resolved = resolve_project_path(target_path)
    check_path = resolved if resolved.exists() else resolved.parent
    check_path.mkdir(parents=True, exist_ok=True)

    usage = shutil.disk_usage(check_path)
    free_mb = round(usage.free / (1024 * 1024), 1)
    total_mb = round(usage.total / (1024 * 1024), 1)
    low_disk_space = free_mb < float(min_free_disk_mb)

    return {
        "free_mb": free_mb,
        "total_mb": total_mb,
        "min_free_disk_mb": min_free_disk_mb,
        "low_disk_space": low_disk_space,
    }
