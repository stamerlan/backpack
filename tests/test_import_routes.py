"""Tests for adding routes from files dropped on the window.

The app runs against a recording host, so every frontend call can be checked.
"""
import asyncio
from concurrent.futures import Future
from pathlib import Path
from typing import Any
from unittest.mock import AsyncMock, patch

from backpack.core import Backpack
from backpack.storage import Storage

GPX = """<gpx version="1.1" creator="test"
  xmlns="http://www.topografix.com/GPX/1/1">
  <trk>{name}<trkseg>
    <trkpt lat="48.0" lon="24.0"><ele>100</ele></trkpt>
    <trkpt lat="48.0" lon="24.1"><ele>200</ele></trkpt>
  </trkseg></trk>
</gpx>"""


class Host:
    def __init__(self, path: Path) -> None:
        self.appdata = self.appcache = self.applogs = path
        self.calls: list[tuple[str, tuple[Any, ...]]] = []

    def quit(self) -> None: ...
    def set_title(self, title: str) -> None: ...
    def set_theme(self, mode: str) -> None: ...

    def exec_script(self, func: str, args: tuple[Any, ...]) -> Future[Any]:
        self.calls.append((func, args))
        return Future()

    def get_event(self) -> Future[Any]:
        return Future()

    def show_open_dialog(
        self, *, multiple: bool = False,
        filters: tuple[tuple[str, str], ...] = ()
    ) -> Future[Any]:
        return Future()

    def show_save_dialog(
        self, *, filename: str = "", filters: tuple[tuple[str, str], ...] = ()
    ) -> Future[Any]:
        return Future()


def import_routes(path: Path, files: list[dict[str, str]]) -> tuple[
    Backpack, Host
]:
    host = Host(path)
    app = Backpack(host, Storage(path, path))

    async def run() -> None:
        app.doc.subscribe(app.on_change)
        with patch.object(app, "load_route_details", AsyncMock()):
            await app.dispatch("import_routes", (files,))

    try:
        asyncio.run(run())
    finally:
        app.teardown()
    return app, host


def test_adds_routes_in_the_order_they_were_dropped(tmp_path: Path) -> None:
    app, _ = import_routes(tmp_path, [
        {"name": "b.gpx", "text": GPX.format(name="<name>Ridge</name>")},
        {"name": "day 1.gpx", "text": GPX.format(name="")},
    ])
    assert [r.title for r in app.doc.routes()] == ["Ridge", "day 1"]
    assert all(len(r.track) == 2 for r in app.doc.routes())


def test_the_frontend_gets_the_choices_after_a_pick(tmp_path: Path) -> None:
    app, host = import_routes(tmp_path, [
        {"name": f"{name}.gpx", "text": GPX.format(name="")}
        for name in ("one", "two")
    ])
    one, two = app.doc.route_ids()

    async def run() -> None:
        await app.dispatch("set_alternative", (two, one))
        choice = app.doc.routes()[0].choice
        await app.dispatch("set_choice_title", (choice, "Pass"))
        await app.dispatch("pick_route", (two,))
        await app.dispatch("pick_route", ("gone",))
        await app.dispatch("move_alternative", (two, one))
        assert app.doc.route_ids() == (two, one)
        await app.dispatch("remove_route", (two,))

    asyncio.run(run())
    calls = [args for func, args in host.calls if func == "doc.set_choices"]
    pushed = [routes for routes, _ in calls]
    assert [list(titles.values()) for _, titles in calls] == [[], ["Pass"], []]
    assert [[r["picked"] for r in routes] for routes in pushed] == [
        [True, False], [False, True], [True],
    ]
    assert pushed[1][0]["choice"] == pushed[1][1]["choice"] is not None
    assert pushed[2] == [{"id": one, "choice": None, "picked": True}]


def test_reports_a_broken_file_and_adds_the_rest(tmp_path: Path) -> None:
    app, host = import_routes(tmp_path, [
        {"name": "broken.gpx", "text": "not a gpx"},
        {"name": "good.gpx", "text": GPX.format(name="")},
    ])
    assert [r.title for r in app.doc.routes()] == ["good"]
    errors = [args for func, args in host.calls if func == "notify"]
    assert len(errors) == 1
    assert errors[0][0].startswith("broken.gpx: ")
    busy = [args[0] for func, args in host.calls if func == "set_busy"]
    assert busy == [True, False]
