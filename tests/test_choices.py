"""Tests for alternative routes."""
from typing import Any

from backpack.model import (
    Document, MoveRoute, PickRoutes, RemoveRoute, SetAlternative,
)
from backpack.model.change import Change


def make_doc(*routes: str) -> Document:
    """A trip of routes given as "id", "id:choice" or "id:choice*" if picked."""
    items: list[dict[str, Any]] = []
    for text in routes:
        rid, _, choice = text.partition(":")
        items.append({"id": rid} if not choice else {
            "id": rid, "choice": choice.rstrip("*"),
            "picked": choice.endswith("*"),
        })
    return Document.from_dict({"routes": items})


def edit(doc: Document, change: Change) -> None:
    with doc.edit(None) as ed:
        ed.apply(change)


def order(doc: Document) -> str:
    return " ".join(doc.route_ids())


def picked(doc: Document) -> str:
    return " ".join(r.id for r in doc.routes() if r.picked)


def choices(doc: Document) -> list[list[str]]:
    groups: dict[str, list[str]] = {}
    for r in doc.routes():
        if r.choice is not None:
            groups.setdefault(r.choice, []).append(r.id)
    return list(groups.values())


def test_a_trip_without_choices_takes_every_route() -> None:
    doc = make_doc("a", "b")
    assert picked(doc) == "a b"
    assert choices(doc) == []


def test_choices_are_saved_with_the_trip() -> None:
    doc = make_doc("a", "b:x", "c:x*")
    again = Document.from_dict(doc.to_dict())
    assert again.routes() == doc.routes()
    assert picked(again) == "a c"


def test_a_file_with_broken_choices_is_repaired() -> None:
    doc = make_doc("a:x", "b:alone", "c:x", "d:y*", "e:y*")
    assert order(doc) == "a c b d e"
    assert choices(doc) == [["a", "c"], ["d", "e"]]
    assert picked(doc) == "a b d"


def test_an_alternative_moves_next_to_the_other_route() -> None:
    doc = make_doc("a", "b", "c")
    edit(doc, SetAlternative("a", "b"))
    assert order(doc) == "b a c"
    assert choices(doc) == [["b", "a"]]
    assert picked(doc) == "b c"

    edit(doc, SetAlternative("c", "b"))
    assert choices(doc) == [["b", "a", "c"]]
    assert picked(doc) == "b"


def test_joining_another_choice_leaves_the_old_one() -> None:
    doc = make_doc("a:x*", "b:x", "c:y*", "d:y")
    edit(doc, SetAlternative("a", "d"))
    assert order(doc) == "b c d a"
    assert choices(doc) == [["c", "d", "a"]]
    assert picked(doc) == "b c"


def test_joining_the_same_choice_or_itself_changes_nothing() -> None:
    doc = make_doc("a:x*", "b:x", "c")
    before = doc.routes()
    for route_id, other_id in (("a", "b"), ("c", "c"), ("c", "z"), ("z", "c")):
        edit(doc, SetAlternative(route_id, other_id))
        assert doc.routes() == before


def test_leaving_a_choice() -> None:
    doc = make_doc("a:x", "b:x*", "c:x")
    edit(doc, SetAlternative("b", None))
    assert order(doc) == "a c b"
    assert picked(doc) == "a b"
    edit(doc, SetAlternative("c", None))
    assert choices(doc) == []
    assert picked(doc) == "a c b"


def test_removing_the_picked_route_picks_another() -> None:
    doc = make_doc("a:x*", "b:x", "c:x")
    edit(doc, RemoveRoute("a"))
    assert picked(doc) == "b"
    edit(doc, RemoveRoute("b"))
    assert choices(doc) == []
    assert picked(doc) == "c"


def test_alternatives_move_together() -> None:
    doc = make_doc("a", "b:x*", "c:x", "d", "e:y*", "f:y")
    edit(doc, MoveRoute("c", None))
    assert order(doc) == "b c a d e f"
    edit(doc, MoveRoute("b", "e"))
    assert order(doc) == "a d e f b c"
    edit(doc, MoveRoute("b", "c"))
    assert order(doc) == "a d e f b c"


def test_picking_replaces_the_alternatives_only() -> None:
    doc = make_doc("a", "b:x*", "c:x", "d:y*", "e:y")
    edit(doc, PickRoutes(("c", "a", "z")))
    assert picked(doc) == "a c d"
