"""Tests for undo and redo: the steps, and what the frontend gets."""
import asyncio
from collections.abc import Awaitable, Callable
from pathlib import Path
from typing import Any
from unittest.mock import AsyncMock, patch

import pytest

from backpack.core import Backpack
from backpack.model import (
    AddChat, AddRoute, ChatData, Document, Marker, MoveRoute, PickRoutes,
    RemoveMarker, RemoveRoute, RouteData, SetAlternative, SetChoiceTitle,
    SetDocInfo, SetHiddenPoi, SetMarker, SetRouteColor, SetRouteHidden,
    SetRouteInfo, SetRouteTrack, TrackPoint,
)
from backpack.model.change import Change
from backpack.storage import Storage

from .test_import_routes import GPX, Host


def make_doc() -> Document:
    """A trip with the choice b or c between two routes, and a marker."""
    doc = Document.from_dict({
        "title": "Alps",
        "routes": [
            {"id": "a"}, {"id": "b", "choice": "x", "picked": False},
            {"id": "c", "choice": "x"}, {"id": "d", "hidden": True},
        ],
        "choice_titles": {"x": "Pass"},
        "markers": [{"id": "m", "lat": 1, "long": 2}],
    })
    assert not doc.can_undo and not doc.can_redo
    return doc


def edit(doc: Document, *changes: Change, step: str | None = None) -> None:
    with doc.edit(None, step=step) as ed:
        for change in changes:
            ed.apply(change)


@pytest.mark.parametrize("change", [
    SetDocInfo(title="Tatras", notes="Tent"),
    AddRoute(RouteData("e")),
    RemoveRoute("a"),
    RemoveRoute("b"),
    MoveRoute("a", "d"),
    SetRouteInfo("a", title="Lake"),
    SetRouteTrack("a", (TrackPoint(1, 2, 3, 0, 0, 0),)),
    SetRouteHidden("d", False),
    SetRouteColor("a", "#b3261e"),
    SetAlternative("a", "d"),
    SetAlternative("b", None),
    PickRoutes(("b",)),
    SetChoiceTitle("x", "Ridge"),
    SetMarker(Marker("m", 5, 6, "camp")),
    RemoveMarker("m"),
], ids=repr)
def test_every_edit_can_be_undone_and_redone(change: Change) -> None:
    doc = make_doc()
    before = doc.to_dict()
    edit(doc, change)
    after = doc.to_dict()
    assert after != before
    doc.undo(None)
    assert doc.to_dict() == before
    assert (doc.can_undo, doc.can_redo) == (False, True)
    doc.redo(None)
    assert doc.to_dict() == after
    assert (doc.can_undo, doc.can_redo) == (True, False)


def test_one_block_is_one_step() -> None:
    doc = make_doc()
    edit(doc, SetRouteInfo("a", title="One"), RemoveMarker("m"))
    edit(doc, SetRouteInfo("a", title="Two"))
    doc.undo(None)
    assert doc.routes()[0].title == "One" and doc.markers() == ()
    doc.undo(None)
    assert doc.routes()[0].title == "" and len(doc.markers()) == 1
    doc.undo(None)      # nothing left, so nothing happens


def test_a_new_edit_drops_what_could_be_redone() -> None:
    doc = make_doc()
    edit(doc, SetDocInfo(title="One"))
    doc.undo(None)
    edit(doc, SetDocInfo(notes="Two"))
    assert not doc.can_redo
    doc.redo(None)
    assert (doc.title, doc.notes) == ("Alps", "Two")


def test_typing_is_one_step_until_it_ends() -> None:
    doc = make_doc()
    for title in ("L", "La", "Lake"):
        edit(doc, SetRouteInfo("a", title=title), step="a")
    doc.end_step()
    for title in ("Lake 2", "Lake 23"):
        edit(doc, SetRouteInfo("a", title=title), step="a")
    # Chats come in at any time and are no part of the history
    edit(doc, AddChat(ChatData()), SetHiddenPoi(("water",)))
    edit(doc, SetRouteInfo("a", title="Lake 234"), step="a")
    edit(doc, SetRouteInfo("b", title="Hut"), step="b")
    titles = list[str]()
    while doc.can_undo:
        doc.undo(None)
        titles.append(doc.routes()[0].title)
    assert titles == ["Lake 234", "Lake", ""]
    assert len(doc.chats()) == 1 and doc.hidden_poi == ("water",)


def test_an_edit_after_an_undo_does_not_join_the_step_before() -> None:
    doc = make_doc()
    edit(doc, SetDocInfo(title="A"), step="t")
    doc.end_step()
    edit(doc, SetDocInfo(title="AB"), step="t")
    doc.undo(None)
    edit(doc, SetDocInfo(title="AC"), step="t")
    doc.undo(None)
    assert doc.title == "A"


def test_a_marker_canceled_before_it_was_done_leaves_no_step() -> None:
    doc = make_doc()
    edit(doc, SetMarker(Marker("n", 1, 1)), step="n")
    edit(doc, SetMarker(Marker("n", 1, 1, name="Camp")), step="n")
    edit(doc, RemoveMarker("n"), step="n")
    assert not doc.can_undo


def play(
    path: Path, steps: Callable[[Backpack, Host], Awaitable[None]],
) -> Any:
    """Run the steps, and return the mock that loads route details."""
    host = Host(path)
    app = Backpack(host, Storage(path, path))

    async def run() -> Any:
        app.doc.subscribe(app.on_change)
        with patch.object(app, "load_route_details", AsyncMock()) as load:
            await steps(app, host)
            return load

    try:
        return asyncio.run(run())
    finally:
        app.teardown()


def files(*names: str) -> tuple[list[dict[str, str]]]:
    return ([
        {"name": f"{name}.gpx", "text": GPX.format(name="")} for name in names
    ],)


def test_files_added_together_are_one_step(tmp_path: Path) -> None:
    async def steps(app: Backpack, host: Host) -> None:
        await app.dispatch("import_routes", files("one", "two"))
        await app.dispatch("import_routes", files("three"))
        await app.dispatch("undo", ())
        assert [r.title for r in app.doc.routes()] == ["one", "two"]
        await app.dispatch("undo", ())
        assert app.doc.routes() == ()

    play(tmp_path, steps)


def test_a_deleted_route_comes_back_to_its_place(tmp_path: Path) -> None:
    async def steps(app: Backpack, host: Host) -> None:
        await app.dispatch("import_routes", files("one", "two", "three"))
        one, two, three = app.doc.route_ids()
        await app.dispatch("set_alternative", (two, one))
        await app.dispatch("remove_route", (one,))
        host.calls.clear()
        await app.dispatch("undo", ())
        calls = dict(host.calls)
        assert calls["doc.add_route_card"][0] == one
        routes, _ = calls["doc.set_choices"]
        assert [r["id"] for r in routes] == [one, two, three]
        assert routes[0]["choice"] == routes[1]["choice"] is not None
        # Those that did not change are not sent again
        added = [f for f, _ in host.calls if f == "doc.add_route_card"]
        assert len(added) == 1 and "doc.set_route_track" not in calls
        assert app.doc.has_edits

    load = play(tmp_path, steps)
    assert load.call_count == 4     # its points of interest load again


def test_the_frontend_gets_what_an_undo_changes(tmp_path: Path) -> None:
    async def steps(app: Backpack, host: Host) -> None:
        await app.dispatch("import_routes", files("one"))
        [route] = app.doc.routes()
        with app.doc.edit(app) as ed:
            ed.apply(SetRouteTrack(route.id, route.track[:1]))
            ed.apply(SetRouteInfo(route.id, title="Lake"))
            ed.apply(SetRouteHidden(route.id, True))
            ed.apply(SetDocInfo(title="Alps"))
            ed.apply(SetMarker(Marker("m", 48, 24.05)))
        host.calls.clear()
        await app.dispatch("undo", ())
        calls = dict(host.calls)
        assert calls["doc.set_route_track"][:2] == (
            route.id, list(route.track)
        )
        assert calls["doc.set_route_card"] == (route.id, "one", "")
        assert calls["doc.set_route_hidden"] == (route.id, False)
        assert calls["doc.set_trip_card"] == ("", "")
        assert calls["doc.set_markers"] == ([],)
        await app.dispatch("undo", ())
        assert host.calls[-1][0] != "doc.add_route_card"
        assert ("doc.remove_card", (route.id,)) in host.calls
        await app.dispatch("redo", ())
        await app.dispatch("redo", ())
        assert dict(host.calls)["doc.set_marker_passes"][0] == "m"

    play(tmp_path, steps)


def test_late_points_of_interest_of_an_old_track_are_ignored(
    tmp_path: Path
) -> None:
    host = Host(tmp_path)
    app = Backpack(host, Storage(tmp_path, tmp_path))
    old, new = (TrackPoint(1, 1, 0, 0, 0, 0),), (TrackPoint(2, 2, 0, 0, 0, 0),)

    async def run() -> None:
        waiting = dict[Any, asyncio.Future[Any]]()

        async def load_poi(track: Any) -> Any:
            waiting[track] = asyncio.get_running_loop().create_future()
            return await waiting[track]

        app.doc.subscribe(app.on_change)
        with patch.object(app._route_details, "load_poi", load_poi):
            with app.doc.edit(app) as ed:
                ed.apply(AddRoute(RouteData("r", track=old)))
            await asyncio.sleep(0)
            with app.doc.edit(app) as ed:
                ed.apply(SetRouteTrack("r", new))
            await asyncio.sleep(0)
            waiting[new].set_result(("new",))
            await asyncio.sleep(0.01)
            waiting[old].set_result(("old",))
            await asyncio.sleep(0.01)

    try:
        asyncio.run(run())
    finally:
        app.teardown()
    pois: Any = app.poi
    assert pois == {"r": ("new",)}
    assert [a for f, a in host.calls if f == "doc.set_route_poi"] == [
        ("r", ["new"]),
    ]
