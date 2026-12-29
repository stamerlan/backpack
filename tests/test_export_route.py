"""Tests for saving a route as a GPX file."""
import asyncio
from concurrent.futures import Future
from pathlib import Path
from typing import Any
from unittest.mock import AsyncMock, patch

import pytest

from backpack.core import Backpack
from backpack.model import AddRoute, RouteData
from backpack.route import make_gpx, make_track, parse_gpx
from backpack.storage import Storage

from .test_import_routes import Host

TRACK = make_track([
    (47.123456789012, -11.1, 1500.25), (47.1235, -11.101, 1510.0),
    (47.124, -11.1025, 0.0), (47.125, -11.103, -2.5),
])


class SaveHost(Host):
    """Picks this path in the save dialog, None to cancel it."""

    picked: str | None = None
    offered: str = ""

    def show_save_dialog(
        self, *, filename: str = "", filters: tuple[tuple[str, str], ...] = ()
    ) -> Future[Any]:
        self.offered = filename
        fut = Future[Any]()
        fut.set_result(self.picked)
        return fut


def export(path: Path, title: str, picked: str | None) -> SaveHost:
    host = SaveHost(path)
    host.picked = picked
    app = Backpack(host, Storage(path, path))

    async def run() -> None:
        app.doc.subscribe(app.on_change)
        with patch.object(app, "load_route_details", AsyncMock()):
            with app.doc.edit(None) as ed:
                ed.apply(AddRoute(RouteData("r", title, track=TRACK)))
            await app.dispatch("export_route", ("r",))
            await app.dispatch("export_route", ("gone",))

    try:
        asyncio.run(run())
    finally:
        app.teardown()
    return host


def test_a_route_is_the_same_after_export_and_import() -> None:
    title = "Ridge <1> & \"lake\""
    notes = "# Hut\n\n- **bed** & \u0447\u0430\u0439"
    r = RouteData(title=title, notes=notes, track=TRACK)
    again = parse_gpx(make_gpx(r))
    assert (again.name, again.description) == (title, notes)
    assert again.track == TRACK


@pytest.mark.parametrize("title, filename", [
    ("Day 1", "Day 1.gpx"),
    ("Pass/lake: why?", "Pass_lake_ why_.gpx"),
    ("  ", "route.gpx"),
    ("...", "route.gpx"),
    ("\u041e\u0437\u0435\u0440\u043e", "\u041e\u0437\u0435\u0440\u043e.gpx"),
    ("x" * 300, "x" * 100 + ".gpx"),
])
def test_the_dialog_offers_the_title(
    tmp_path: Path, title: str, filename: str
) -> None:
    path = tmp_path / "out.gpx"
    assert export(tmp_path, title, str(path)).offered == filename
    assert parse_gpx(path.read_text(encoding="utf-8")).track == TRACK


def test_a_canceled_dialog_writes_nothing(tmp_path: Path) -> None:
    host = export(tmp_path, "Day 1", None)
    assert list(tmp_path.glob("*.gpx")) == []
    assert not any(func == "notify" for func, _ in host.calls)


def test_a_file_that_cannot_be_written_is_reported(tmp_path: Path) -> None:
    host = export(tmp_path, "Day 1", str(tmp_path / "gone" / "out.gpx"))
    [args] = [args for func, args in host.calls if func == "notify"]
    assert args[1:3] == ("error", "Could not export route")
