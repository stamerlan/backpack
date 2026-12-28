"""Tests for hidden routes: the trip file, the frontend and the assistant."""
import asyncio
import json
from pathlib import Path
from types import SimpleNamespace
from typing import Any, cast
from unittest.mock import AsyncMock, patch

from backpack.ai.tools import get_trip_info
from backpack.core import Backpack
from backpack.model import (
    Document, PickRoutes, SetAlternative, SetRouteHidden, SetRouteInfo,
)
from backpack.storage import Storage

from .test_import_routes import Host


def make_doc(*route_ids: str) -> Document:
    return Document.from_dict({"routes": [{"id": rid} for rid in route_ids]})


def hidden(doc: Document) -> str:
    return " ".join(r.id for r in doc.routes() if r.hidden)


def test_every_route_is_shown_when_the_file_does_not_say() -> None:
    assert hidden(make_doc("a", "b")) == ""


def test_a_hidden_route_is_saved_with_the_trip() -> None:
    doc = make_doc("a", "b")
    assert not doc.has_edits
    with doc.edit(None) as ed:
        ed.apply(SetRouteHidden("b", True))
        ed.apply(SetRouteHidden("gone", True))
    assert doc.has_edits
    again = Document.from_dict(doc.to_dict())
    assert hidden(again) == "b"
    with again.edit(None) as ed:
        ed.apply(SetRouteHidden("b", False))
    assert hidden(again) == ""


def test_other_edits_keep_a_route_hidden() -> None:
    doc = make_doc("a", "b")
    with doc.edit(None) as ed:
        ed.apply(SetRouteHidden("b", True))
        ed.apply(SetRouteInfo("b", title="Lake"))
        ed.apply(SetAlternative("b", "a"))
        ed.apply(PickRoutes(("b",)))
        ed.apply(SetAlternative("b", None))
    assert hidden(doc) == "b"


def test_the_assistant_sees_which_routes_are_hidden() -> None:
    doc = make_doc("a", "b")
    with doc.edit(None) as ed:
        ed.apply(SetRouteHidden("b", True))
    ctx: Any = SimpleNamespace(deps=SimpleNamespace(doc=doc))
    routes = cast(list[dict[str, object]], get_trip_info(ctx)["routes"])
    assert [(r["id"], r["hidden"]) for r in routes] == [
        ("a", False), ("b", True),
    ]


def test_a_reopened_trip_hides_the_same_routes(tmp_path: Path) -> None:
    path = tmp_path / "trip.json"
    path.write_text(json.dumps(make_doc("a", "b").to_dict()), encoding="utf-8")
    host = Host(tmp_path)
    app = Backpack(host, Storage(tmp_path, tmp_path))

    async def run() -> None:
        await app.dispatch("open_doc", (str(path),))
        await app.dispatch("set_route_hidden", ("b", True))
        assert app.doc.has_edits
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
        ("a", False), ("b", True),
    ]
