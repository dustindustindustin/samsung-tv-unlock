"""Shared synthetic data for the Home-replacement tests.

The fixture is a fabricated schema based on the reference AU8000 report. It is
not device data and contains no real app ids or credentials.
"""
from __future__ import annotations

import shutil
import sqlite3
from pathlib import Path

from home import baseline as baseline_mod
from home import guards
from home.sdb import DB_PATH

MODEL = "QN85Q70AAFXZA"
FIRMWARE = "T-NKM2AKUC-2310.0"
DUID = "TESTDUID"
APP = "tvunlock02.Launcher"


def make_db(
    path: Path,
    *,
    home_target: str = "package:com.samsung.tv.csfs",
    home_args: str | None = "entry_point:smarthub_key",
    conditional_home: bool = False,
) -> Path:
    connection = sqlite3.connect(path)
    connection.executescript(
        """
        CREATE TABLE key_filter (
            appid TEXT NOT NULL,
            key TEXT NOT NULL,
            request TEXT,
            target_selector TEXT,
            args TEXT,
            on_selector TEXT,
            longpress TEXT
        );
        CREATE TABLE managed_app (
            appid TEXT NOT NULL,
            ui_type TEXT,
            source TEXT
        );
        CREATE TABLE other (
            id INTEGER PRIMARY KEY,
            value TEXT
        );
        """
    )
    connection.execute(
        "INSERT INTO key_filter "
        "(appid, key, request, target_selector, args, on_selector, longpress) "
        "VALUES (?, ?, ?, ?, ?, ?, ?)",
        (
            "com.samsung.tv.csfs",
            "XF86Home",
            "launch",
            home_target,
            home_args,
            "",
            None,
        ),
    )
    if conditional_home:
        connection.execute(
            "INSERT INTO key_filter "
            "(appid, key, request, target_selector, args, on_selector, longpress) "
            "VALUES (?, ?, ?, ?, ?, ?, ?)",
            (
                "org.tizen.remote-management",
                "XF86Home",
                "launch",
                "package:org.tizen.remote-management",
                None,
                "~with-package:org.tizen.remote-management",
                "5300",
            ),
        )
    connection.execute(
        "INSERT INTO key_filter (appid, key, request, target_selector, args) "
        "VALUES (?, ?, ?, ?, ?)",
        ("com.samsung.tv.csfs", "XF86Back", "launch", "package:com.samsung.tv.csfs", None),
    )
    connection.execute(
        "INSERT INTO managed_app (appid, ui_type, source) VALUES (?, ?, ?)",
        ("com.samsung.tv.csfs", "partial", None),
    )
    connection.execute("INSERT INTO other (id, value) VALUES (1, 'keep me')")
    connection.commit()
    connection.close()
    return path


def make_baseline(database: Path) -> dict:
    facts = guards.DeviceFacts(MODEL, FIRMWARE, duid=DUID)
    report = baseline_mod.baseline_from_db(database, facts)
    return baseline_mod.set_provenance(
        report, source="snapshot", verified=True
    )


class FakeAdapter:
    def __init__(
        self,
        database: Path,
        *,
        firmware: str = FIRMWARE,
        vconf: dict[str, str] | None = None,
        model: str = MODEL,
        vconf_unavailable: bool = False,
    ):
        self.database = Path(database)
        self.firmware_value = firmware
        self.model = model
        self.vconf_unavailable = vconf_unavailable
        self.vconf = {
            "db/appfw/home_appid": "org.tizen.tv-viewer",
            "db/appfw/booting_appid_backup": "org.tizen.tv-viewer",
            "db/first_screen/type": "com.samsung.tv.csfs",
            "db/appfw/startup_appid": "",
            "db/menu/smart_hub/ontvsetting/auto_start": "",
        }
        if vconf:
            self.vconf.update(vconf)
        self.pulled: list[str] = []
        self.sidecars_pulled: list[str] = []

    def api_v2(self) -> dict:
        return {
            "device": {
                "modelName": self.model,
                "firmwareVersion": self.firmware_value,
                "developerMode": "1",
            }
        }

    def sdb_version(self) -> str:
        return "4.2.36"

    def capability(self) -> str:
        return "secure_protocol: true"

    def firmware(self) -> str:
        return self.firmware_value

    def tizen_release(self) -> str:
        return "Tizen 6.0"

    def duid(self) -> str:
        return DUID

    def vconf_get(self, key: str) -> str:
        if self.vconf_unavailable:
            raise RuntimeError("sdb shell channel is closed")
        if key not in self.vconf:
            raise FileNotFoundError(key)
        return self.vconf[key]

    def pull(self, remote: str, local: Path) -> None:
        self.pulled.append(remote)
        if remote == DB_PATH:
            local.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(self.database, local)
            return
        if remote.startswith(DB_PATH + "-"):
            self.sidecars_pulled.append(remote)
            raise FileNotFoundError(remote)
        raise FileNotFoundError(remote)

    def app_list(self) -> str:
        return "AprZAARz4r.Jellyfin\nmadebypatk.vlcweb"
