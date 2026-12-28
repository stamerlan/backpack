"""Tests for alternative routes: the choices and the picks that follow."""
from dataclasses import replace
from typing import Any

from backpack.model import (
    Document, MoveAlternative, MoveRoute, PickRoutes, RemoveRoute, RouteData,
    SetAlternative, SetChoiceTitle, TrackPoint,
)
from backpack.model.change import Change
from backpack.route import follow_pick

# Places about 11 km from each other
START, A, B, C, END = 48.0, 48.1, 48.2, 48.3, 48.4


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


def test_an_alternative_takes_the_place_of_another() -> None:
    doc = make_doc("a", "b:x", "c:x*", "d:x", "e")
    edit(doc, MoveAlternative("b", "d"))
    assert order(doc) == "a c d b e"
    edit(doc, MoveAlternative("b", "c"))
    assert order(doc) == "a b c d e"
    edit(doc, MoveAlternative("d", "c"))
    assert order(doc) == "a b d c e"
    assert picked(doc) == "a c e"


def test_an_alternative_moves_only_within_its_choice() -> None:
    doc = make_doc("a", "b:x*", "c:x", "d:y*", "e:y")
    before = doc.routes()
    for route_id, other_id in (
        ("b", "a"), ("a", "b"), ("b", "d"), ("b", "b"), ("b", "z"), ("z", "b")
    ):
        edit(doc, MoveAlternative(route_id, other_id))
        assert doc.routes() == before


def test_a_choice_keeps_its_title_until_it_is_dissolved() -> None:
    doc = make_doc("a:x*", "b:x", "c:x", "d")
    edit(doc, SetChoiceTitle("x", "Over the pass"))
    edit(doc, SetChoiceTitle("gone", "Nothing"))
    edit(doc, SetAlternative("d", "a"))
    edit(doc, RemoveRoute("a"))
    assert doc.choice_titles == {"x": "Over the pass"}
    again = Document.from_dict(doc.to_dict())
    assert again.choice_titles == doc.choice_titles

    edit(doc, SetAlternative("b", None))
    edit(doc, SetAlternative("c", None))
    assert doc.choice_titles == {}


def test_an_empty_title_takes_the_title_off() -> None:
    doc = make_doc("a:x*", "b:x")
    edit(doc, SetChoiceTitle("x", "Over the pass"))
    edit(doc, SetChoiceTitle("x", ""))
    assert doc.choice_titles == {}


def test_picking_replaces_the_alternatives_only() -> None:
    doc = make_doc("a", "b:x*", "c:x", "d:y*", "e:y")
    edit(doc, PickRoutes(("c", "a", "z")))
    assert picked(doc) == "a c d"


def way(rid: str, start: float, end: float, choice: str = "") -> RouteData:
    """A route between two places. The choice ends with * if it is picked."""
    return RouteData(
        id=rid,
        track=tuple(
            TrackPoint(lat, 24.0, 0.0, 0.0, 0.0, 0.0) for lat in (start, end)
        ),
        choice=choice.rstrip("*") or None,
        picked=not choice or choice.endswith("*"),
    )


def test_the_next_day_starts_where_the_picked_route_ends() -> None:
    def trip(day1: str, day2: str) -> list[RouteData]:
        def star(rid: str) -> str:
            return "*" if rid in (day1, day2) else ""
        return [
            way("to-a", START, A, "1" + star("to-a")),
            way("to-a-via-b", START, A, "1" + star("to-a-via-b")),
            way("to-c", START, C, "1" + star("to-c")),
            way("from-a", A, END, "2" + star("from-a")),
            way("from-c", C, END, "2" + star("from-c")),
        ]

    assert follow_pick(trip("to-a", "from-a"), "to-a-via-b") == ("to-a-via-b",)
    assert follow_pick(trip("to-a", "from-a"), "to-c") == ("to-c", "from-c")
    assert follow_pick(trip("to-c", "from-c"), "to-a-via-b") == (
        "to-a-via-b", "from-a"
    )


def test_of_several_routes_from_the_same_place_the_picked_one_stays() -> None:
    routes = [
        way("to-a", START, A, "1*"), way("to-c", START, C, "1"),
        way("from-a", A, END, "2"), way("from-a-via-b", A, END, "2*"),
        way("from-c", C, END, "2"), way("from-c-via-b", C, END, "2"),
    ]
    assert follow_pick(routes, "to-a") == ("to-a",)
    assert follow_pick(routes, "to-c") == ("to-c", "from-c")


def test_a_pick_carries_on_through_the_whole_trip() -> None:
    routes = [
        way("to-a", START, A, "1*"), way("to-b", START, B, "1"),
        way("lake", A, A),      # a side trip the new pick does not pass
        way("from-a", A, A, "2*"), way("from-b", B, C, "2"),
        way("c-c", C, C),
        way("a-end", A, END, "3*"), way("c-end", C, END, "3"),
    ]
    assert follow_pick(routes, "to-b") == ("to-b", "from-b", "c-end")


def test_a_pick_does_not_carry_on_from_a_hidden_side_trip() -> None:
    side = way("side", C, B)
    routes = [
        way("to-a", START, A, "1*"), way("to-c", START, C, "1"), side,
        way("from-a", A, END, "2*"), way("from-b", B, END, "2"),
        way("from-c", C, END, "2"),
    ]
    assert follow_pick(routes, "to-c") == ("to-c", "from-b")
    routes[2] = replace(side, hidden=True)
    assert follow_pick(routes, "to-c") == ("to-c", "from-c")


def test_a_choice_that_does_not_fit_is_left_alone() -> None:
    routes = [
        way("to-a", START, A, "1*"), way("to-c", START, C, "1"),
        way("from-a", A, B, "2*"), way("from-b", B, B, "2"),
        way("b-end", B, END, "3*"), way("c-end", C, END, "3"),
    ]
    assert follow_pick(routes, "to-c") == ("to-c",)


def test_routes_join_within_a_short_distance() -> None:
    def picks(gap_deg: float) -> tuple[str, ...]:
        return follow_pick([
            way("to-a", START, A, "1*"), way("to-c", START, C, "1"),
            way("from-a", A, END, "2*"), way("from-c", C + gap_deg, END, "2"),
        ], "to-c")

    assert picks(0.003) == ("to-c", "from-c")   # about 330 m
    assert picks(0.006) == ("to-c",)            # about 670 m


def test_a_route_without_a_track_leads_nowhere() -> None:
    routes = [
        way("to-a", START, A, "1*"), RouteData("empty", choice="1",
                                               picked=False),
        way("from-a", A, END),
    ]
    assert follow_pick(routes, "empty") == ("empty",)
