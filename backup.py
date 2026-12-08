"""Local, no-op stand-in for the optional Hugging Face backup module.

The original OpenChat deployment backed ``chat.db`` up to a private Hugging Face
repository through a module called ``backup``. That module is not part of the
supplied files, so this shim keeps every call site working while storing nothing
off the machine. All data still lives in ``chat.db`` next to this file.

If you later add the real ``backup.py``, delete this file (or replace it) and the
app will pick it up automatically.
"""

from __future__ import annotations

import os
from typing import Any

# ------------------------------------------------------------------ lifecycle

def start(db_path: str) -> None:
    """Called on startup. There is nothing to start in local mode."""
    return None


def stop(db_path: str) -> None:
    """Called on shutdown. There is nothing to stop in local mode."""
    return None


def restore(db_path: str) -> None:
    """Called before the database opens. Local mode has no remote copy."""
    return None


# ------------------------------------------------------------------ change queue

def request() -> None:
    """Ask for a snapshot after a change. Local mode ignores this."""
    return None


def upload_file(path: str, name: str) -> None:
    """Queue a video/attachment for off-site backup. Local mode ignores this."""
    return None


def fetch_file(name: str, path: str) -> bool:
    """Try to restore a file that is not on disk. Local mode has no copy."""
    return False


def delete_file(name: str) -> None:
    """Remove an off-site copy of a deleted file. Local mode ignores this."""
    return None


def reconcile_videos(video_dir: str, keep: set[str] | list[str]) -> None:
    """Match the local video folder with the off-site copy. Local mode ignores this."""
    return None


# ------------------------------------------------------------------ status

def last_error() -> str | None:
    return None


def pending() -> bool:
    return False


def upload_progress() -> dict[str, Any] | None:
    return None


def cooldown_remaining() -> float:
    return 0.0


def storage_full_remaining() -> float:
    return 0.0


def busy_with() -> str | None:
    return None


def backup_now(db_path: str, force: bool = False) -> str:
    """The admin panel's "snapshot now" button. Backups are off in local mode."""
    return "off"


def clean_old_lfs_files() -> dict[str, Any]:
    """The admin panel's "clean old LFS files" button. Nothing to clean locally."""
    return {"state": "off", "deleted": 0, "bytes": 0, "kept": 0}


# A couple of deployments import these names directly.
def enabled() -> bool:
    return False


def mode() -> str:
    return "local"


def database_path() -> str | None:
    return os.environ.get("DB_PATH")
