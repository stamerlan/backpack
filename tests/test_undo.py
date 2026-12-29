"""Tests for undo and redo."""
import pytest

from backpack.model import (
    AddChat, AddRoute, ChatData, Document, Marker, MoveRoute, PickRoutes,
    RemoveMarker, RemoveRoute, RouteData, SetAlternative, SetChoiceTitle,
    SetDocInfo, SetHiddenPoi, SetMarker, SetRouteHidden, SetRouteInfo,
    SetRouteTrack, TrackPoint,
)
from backpack.model.change import Change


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
