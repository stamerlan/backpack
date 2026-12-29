"""Tests for drawing a route: the line, its queue and what becomes of it.

A fake stands in for the routing server. Its trails run straight, and there are
none north of the 50th parallel.
"""
import asyncio
import threading
from collections.abc import Awaitable, Callable, Iterator, Sequence
from pathlib import Path
from typing import Any
from unittest.mock import AsyncMock, patch

import pytest

from backpack.core import Backpack
from backpack.drawing import STEP_M, DrawingState
from backpack.model import (
    AddRoute, Marker, RemoveRoute, RouteData, SetMarker
)
from backpack.route import make_track
from backpack.storage import Storage
from backpack.valhalla import Coord, Valhalla

from .test_import_routes import GPX, Host

DrawApp = tuple[Backpack, "FakeServer", "DialogHost"]


class FakeServer(Valhalla):
    def __init__(self) -> None:
        super().__init__()
        self.online = True
        self.gate = threading.Event()   # requests wait while it is clear
        self.gate.set()

    def _answer(self, *places: Coord) -> None:
        self.gate.wait(5)
        if not self.online:
            raise OSError("offline")
        if any(lat > 50 for lat, _ in places):
            raise self.NoTrail()

    def snap(self, at: Coord) -> Coord:
        self._answer(at)
        return at

    def follow(self, start: Coord, end: Coord) -> list[Coord]:
        self._answer(start, end)
        return [start, end]

    def elevations(self, places: Sequence[Coord]) -> list[float]:
        self._answer()
        return [1000 + lat for lat, _ in places]


class DialogHost(Host):
    """Answers dialogs, and keeps the last drawing the frontend got."""

    answer: Any = None

    def exec_script(self, func: str, args: tuple[Any, ...]) -> Any:
        fut = super().exec_script(func, args)
        if func == "show_dialog":
            fut.set_result(self.answer)
        return fut

    @property
    def drawing(self) -> DrawingState | None:
        found: DrawingState | None = self.last("doc.set_drawing")[0]
        return found

    def last(self, name: str) -> tuple[Any, ...]:
        return [args for func, args in self.calls if func == name][-1]

    def count(self, name: str) -> int:
        return sum(func == name for func, _ in self.calls)


@pytest.fixture
def draw_app(tmp_path: Path) -> Iterator[DrawApp]:
    host = DialogHost(tmp_path)
    app = Backpack(host, Storage(tmp_path, tmp_path))
    server = FakeServer()
    app.__dict__["_valhalla"] = server
    app.doc.subscribe(app.on_change)
    yield app, server, host
    app.teardown()


def play(app: Backpack, steps: Callable[[], Awaitable[None]]) -> None:
    async def run() -> None:
        with patch.object(app, "load_route_details", AsyncMock()):
            await steps()

    asyncio.run(run())


async def settle(app: Backpack) -> None:
    while app._tasks:
        await asyncio.sleep(0.001)


async def add(app: Backpack, *places: Coord, straight: bool = False) -> None:
    for lat, long in places:
        await app.dispatch(
            "add_drawing_point", ({"lat": lat, "long": long}, straight)
        )


def ends(state: DrawingState | None) -> list[Coord]:
    assert state is not None
    return [(at.lat, at.long) for at in state.points]


def test_a_drawn_route_joins_the_trip(draw_app: DrawApp) -> None:
    app, _, host = draw_app

    async def steps() -> None:
        await app.dispatch("import_routes", (
            [{"name": "a.gpx", "text": GPX.format(name="")}],
        ))
        await app.dispatch("start_drawing", (None,))
        await add(app, (48, 24))
        await settle(app)
        assert host.drawing is not None and host.drawing.track == ()
        assert not host.drawing.can_finish
        await app.dispatch("finish_drawing", ())
        assert len(app.doc.routes()) == 1
        await add(app, (48, 24.001), (48.001, 24.001))
        await settle(app)
        assert ends(host.drawing) == [
            (48, 24), (48, 24.001), (48.001, 24.001),
        ]
        assert host.drawing is not None and host.drawing.stats is not None
        assert host.drawing.stats.dist_m == pytest.approx(186, abs=1)
        await app.dispatch("finish_drawing", ())

    play(app, steps)
    drawn = app.doc.routes()[-1]
    places = [(p.lat, p.long) for p in drawn.track]
    assert places[0] == (48, 24) and places[-1] == (48.001, 24.001)
    assert len(set(places)) == len(places)
    for a, b in zip(drawn.track, drawn.track[1:]):
        assert b.dist_m - a.dist_m <= STEP_M + 0.01
    assert host.drawing is None
    assert host.last("doc.open_route") == (drawn.id, True)


def test_quick_clicks_are_added_in_order(draw_app: DrawApp) -> None:
    app, server, host = draw_app

    async def steps() -> None:
        await app.dispatch("start_drawing", (None,))
        server.gate.clear()
        await add(app, (48, 24), (48, 24.01), (48, 24.02), (48, 24.03))
        await asyncio.sleep(0.02)
        assert host.drawing is not None and len(host.drawing.pending) == 4
        assert not host.drawing.can_finish
        # Only the last one is taken back
        await app.dispatch("undo", ())
        server.gate.set()
        await settle(app)

    play(app, steps)
    assert ends(host.drawing) == [(48, 24), (48, 24.01), (48, 24.02)]
    assert host.drawing is not None and host.drawing.pending == ()


def test_a_point_taken_back_while_it_loads_stays_away(
    draw_app: DrawApp
) -> None:
    app, server, host = draw_app

    async def steps() -> None:
        await app.dispatch("start_drawing", (None,))
        await add(app, (48, 24))
        await settle(app)
        server.gate.clear()
        await add(app, (48, 24.01))
        await asyncio.sleep(0.02)
        await app.dispatch("undo", ())
        await add(app, (48.01, 24))
        server.gate.set()
        await settle(app)

    play(app, steps)
    assert ends(host.drawing) == [(48, 24), (48.01, 24)]


def test_a_place_without_a_trail_is_not_added(draw_app: DrawApp) -> None:
    app, _, host = draw_app

    async def steps() -> None:
        await app.dispatch("start_drawing", (None,))
        # The one after it was meant to go on from there
        await add(app, (48, 24), (51, 24), (48, 24.1))
        await settle(app)
        state = host.drawing
        assert ends(state) == [(48, 24)]
        assert state is not None and state.rejected is not None
        assert (state.rejected.lat, state.failed) == (51, False)
        await add(app, (51, 24), straight=True)
        await settle(app)

    play(app, steps)
    assert ends(host.drawing) == [(48, 24), (51, 24)]
    assert host.drawing is not None and host.drawing.rejected is None


@pytest.mark.parametrize("straight", [False, True])
def test_a_failed_stretch_waits_for_a_retry(
    draw_app: DrawApp, straight: bool
) -> None:
    app, server, host = draw_app

    async def steps() -> None:
        await app.dispatch("start_drawing", (None,))
        await add(app, (48, 24), (48, 24.01))
        await settle(app)
        server.online = False
        await add(app, (48, 24.02), straight=straight)
        await settle(app)
        state = host.drawing
        assert state is not None and state.failed and not state.can_finish
        assert ends(state) == [(48, 24), (48, 24.01)]
        assert len(state.pending) == 1
        server.online = True
        await app.dispatch("retry_drawing", ())
        await settle(app)

    play(app, steps)
    assert len(ends(host.drawing)) == 3
    assert host.drawing is not None and not host.drawing.failed


def test_undo_after_a_failure_leaves_the_line(draw_app: DrawApp) -> None:
    app, server, host = draw_app

    async def steps() -> None:
        await app.dispatch("start_drawing", (None,))
        await add(app, (48, 24), (48, 24.01))
        await settle(app)
        server.online = False
        await add(app, (48, 24.02))
        await settle(app)
        await app.dispatch("undo", ())

    play(app, steps)
    assert host.drawing is not None
    assert host.drawing.can_finish and not host.drawing.failed


def test_extending_goes_on_from_the_end(draw_app: DrawApp) -> None:
    app, _, host = draw_app
    old = make_track([(47, 11, 1500.0), (47.001, 11, 1510.0)])

    async def steps() -> None:
        with app.doc.edit(None) as ed:
            ed.apply(AddRoute(RouteData(id="r", title="Day 1", track=old)))
            ed.apply(SetMarker(Marker("m", 47.002, 11)))
        await app.dispatch("start_drawing", ("r",))
        assert ends(host.drawing) == [(47.001, 11)]
        # There is nothing to take back but the new points
        await app.dispatch("undo", ())
        assert ends(host.drawing) == [(47.001, 11)]
        assert host.drawing is not None and not host.drawing.can_finish
        await add(app, (47.002, 11))
        await settle(app)
        await app.dispatch("finish_drawing", ())

    play(app, steps)
    [r] = app.doc.routes()
    assert (r.id, r.title) == ("r", "Day 1")
    assert [(p.lat, p.long, p.elev_m) for p in r.track[:2]] == [
        (47, 11, 1500.0), (47.001, 11, 1510.0),
    ]
    assert r.track[-1].lat == 47.002
    assert host.last("doc.set_route_track")[:2] == ("r", list(r.track))
    [marker_pass] = host.last("doc.set_marker_passes")[1]
    assert marker_pass.dist_m == pytest.approx(r.track[-1].dist_m)
    assert host.last("doc.open_route") == ("r", False)


def test_the_line_outlives_the_route_it_extends(draw_app: DrawApp) -> None:
    app, _, host = draw_app
    old = make_track([(47, 11, 1500.0), (47.001, 11, 1510.0)])

    async def steps() -> None:
        with app.doc.edit(None) as ed:
            ed.apply(AddRoute(RouteData(id="r", track=old)))
        await app.dispatch("start_drawing", ("r",))
        await add(app, (47.002, 11))
        await settle(app)
        with app.doc.edit(None) as ed:
            ed.apply(RemoveRoute("r"))
        await app.dispatch("finish_drawing", ())

    play(app, steps)
    [r] = app.doc.routes()
    assert r.id != "r" and r.track[-1].lat == 47.002
    assert host.last("doc.open_route") == (r.id, True)


def test_canceling_asks_only_if_there_is_a_line(draw_app: DrawApp) -> None:
    app, _, host = draw_app

    async def steps() -> None:
        await app.dispatch("start_drawing", (None,))
        await add(app, (48, 24))
        await settle(app)
        await app.dispatch("cancel_drawing", ())
        assert host.drawing is None and host.count("show_dialog") == 0

        await app.dispatch("start_drawing", (None,))
        await add(app, (48, 24), (48, 24.01))
        await settle(app)
        # Closed with Escape, and then kept with the button
        for answer in (None, False):
            host.answer = answer
            await app.dispatch("cancel_drawing", ())
            assert host.drawing is not None
        assert not await app.close()
        host.answer = True
        await app.dispatch("cancel_drawing", ())

    play(app, steps)
    assert host.drawing is None
    assert app.doc.routes() == ()


def test_a_new_trip_drops_the_line_once_confirmed(draw_app: DrawApp) -> None:
    app, _, host = draw_app

    async def steps() -> None:
        await app.dispatch("start_drawing", (None,))
        await add(app, (48, 24), (48, 24.01))
        await settle(app)
        doc = app.doc
        host.answer = False
        await app.dispatch("new_doc", ())
        assert app.doc is doc and app.drawing is not None
        host.answer = True
        await app.dispatch("new_doc", ())
        assert app.doc is not doc

    play(app, steps)
    assert app.drawing is None


def test_undo_takes_back_points_and_then_the_route(draw_app: DrawApp) -> None:
    app, _, host = draw_app

    def undo_state() -> tuple[bool, bool]:
        _, _, can_undo, can_redo = host.last("set_doc_state")
        return can_undo, can_redo

    async def steps() -> None:
        await app.dispatch("set_trip_info", ("trip", "Alps", ""))
        await app.dispatch("start_drawing", (None,))
        assert undo_state() == (False, False)
        await add(app, (48, 24), (48, 24.01))
        await settle(app)
        assert undo_state() == (True, False)
        await app.dispatch("undo", ())
        await app.dispatch("redo", ())
        assert app.doc.title == "Alps"
        await add(app, (48, 24.01))
        await settle(app)
        await app.dispatch("finish_drawing", ())
        await app.dispatch("undo", ())
        assert app.doc.routes() == () and app.doc.title == "Alps"
        assert undo_state() == (True, True)

    play(app, steps)
