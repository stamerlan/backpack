"""Tests for the color a user picks for a route."""
import asyncio
import json
from pathlib import Path
from unittest.mock import AsyncMock, patch

from backpack.core import Backpack
from backpack.model import AddRoute, Document, RouteData
from backpack.storage import Storage

from .test_import_routes import Host


def test_a_picked_color_is_saved_and_can_be_undone(tmp_path: Path) -> None:
    doc = Document()
    with doc.edit(None) as ed:
        ed.apply(AddRoute(RouteData("a")))
        ed.apply(AddRoute(RouteData("b")))
    path = tmp_path / "trip.json"
    path.write_text(json.dumps(doc.to_dict()), encoding="utf-8")
    host = Host(tmp_path)
    app = Backpack(host, Storage(tmp_path, tmp_path))

    async def run() -> None:
        app.doc.subscribe(app.on_change)
        await app.dispatch("open_doc", (str(path),))
        await app.dispatch("set_route_color", ("b", "#b3261e"))
        await app.dispatch("save_doc", ())
        await app.dispatch("undo", ())
        assert ("doc.set_route_color", ("b", None)) in host.calls
        await app.dispatch("redo", ())
        assert host.calls[-1][0] != "doc.add_route_card"
        assert ("doc.set_route_color", ("b", "#b3261e")) in host.calls
        await app.dispatch("save_doc", ())
        host.calls.clear()
        await app.dispatch("open_doc", (str(path),))

    try:
        with patch.object(app, "load_route_details", AsyncMock()):
            asyncio.run(run())
    finally:
        app.teardown()
    cards = [args for func, args in host.calls if func == "doc.add_route_card"]
    assert [(args[0], args[-1]) for args in cards] == [
        ("a", None), ("b", "#b3261e"),
    ]


def test_a_trip_from_before_colors_opens_without_them() -> None:
    doc = Document.from_dict({"routes": [{"id": "a"}]})
    assert [r.color for r in doc.routes()] == [None]
