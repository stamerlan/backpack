"""Tests for markers: the trip file, where routes pass them and the assistant."""
import json
from types import SimpleNamespace
from typing import Any

import pytest

from backpack.ai.tools import get_trip_info
from backpack.model import (
    Document, Marker, RemoveMarker, RemoveRoute, RouteData, SetMarker,
    TrackPoint,
)
from backpack.poi_tiles import M_PER_DEG_LAT
from backpack.route import marker_passes


def track(*places: tuple[float, float]) -> tuple[TrackPoint, ...]:
    """A track on the equator through places given as meters east and north."""
    points, dist_m = list[TrackPoint](), 0.0
    for i, (x, y) in enumerate(places):
        if i > 0:
            px, py = places[i - 1]
            dist_m += abs(complex(x - px, y - py))
        points.append(TrackPoint(
            lat=y / M_PER_DEG_LAT, long=x / M_PER_DEG_LAT, elev_m=x / 10,
            slope=0, dist_m=dist_m, dur_s=0,
        ))
    return tuple(points)


def marker(x: float, y: float, **fields: str) -> Marker:
    return Marker("m", y / M_PER_DEG_LAT, x / M_PER_DEG_LAT, **fields)


def passes(places: list[tuple[float, float]], at: Marker) -> list[
    tuple[int, int, int]
]:
    route = RouteData(id="r", track=track(*places))
    return [
        (round(p.dist_m), round(p.off_m), round(p.elev_m))
        for p in marker_passes([route], at)
    ]


def test_markers_are_saved_with_the_trip() -> None:
    assert Document.from_dict({"title": "Rome"}).markers() == ()
    doc = Document()
    lunch = Marker("m1", 47.5, 11.25, "food", "Lunch", "Flat rocks")
    with doc.edit(None) as ed:
        ed.apply(SetMarker(Marker("m1", 47, 11)))
        ed.apply(SetMarker(Marker("m2", 48, 12)))
        ed.apply(SetMarker(lunch))
        ed.apply(RemoveMarker("m2"))
        ed.apply(RemoveMarker("gone"))
    assert doc.has_edits
    again = Document.from_dict(json.loads(json.dumps(doc.to_dict())))
    assert again.markers() == (lunch,)


def test_a_marker_outlives_its_route() -> None:
    doc = Document.from_dict({
        "routes": [{"id": "r"}], "markers": [{"id": "m", "lat": 1, "long": 2}],
    })
    with doc.edit(None) as ed:
        ed.apply(RemoveRoute("r"))
    assert [m.id for m in doc.markers()] == ["m"]


def test_a_marker_between_distant_track_points_is_on_the_route() -> None:
    line = [(0.0, 0.0), (4000.0, 0.0)]
    assert passes(line, marker(1500, 60)) == [(1500, 60, 150)]
    assert passes(line, marker(1500, -101)) == []
    assert passes(line, marker(4080, 0)) == [(4000, 80, 400)]
    assert passes(line, marker(4120, 0)) == []


def test_a_route_out_and_back_passes_a_marker_twice() -> None:
    there_and_back = [(0.0, 0.0), (3000.0, 0.0), (0.0, 0.0)]
    assert [p[0] for p in passes(there_and_back, marker(1000, 20))] == [
        1000, 5000,
    ]
    # Too close to where the route turns around
    assert len(passes(there_and_back, marker(2700, 20))) == 1


def test_switchbacks_pass_a_marker_once_at_the_nearest_place() -> None:
    zigzag = [
        (0.0, 0.0), (400.0, 40.0), (0.0, 80.0), (400.0, 120.0), (0.0, 160.0),
        (400.0, 200.0),
    ]
    [(dist_m, off_m, _)] = passes(zigzag, marker(200, 100))
    assert off_m == 0
    assert dist_m == pytest.approx(1005, abs=1)


def test_a_marker_can_be_on_several_routes() -> None:
    routes = [
        RouteData(id="a", track=track((0, 0), (500, 0))),
        RouteData(id="empty"),
        RouteData(id="b", track=track((500, 0), (900, 0))),
    ]
    assert [p.route_id for p in marker_passes(routes, marker(500, 0))] == [
        "a", "b",
    ]


def test_a_route_across_the_antimeridian_passes_a_marker() -> None:
    a, b = track((0, 0), (1000, 0))
    route = RouteData(id="r", track=(
        TrackPoint(0, 179.999, 0, 0, 0, 0),
        TrackPoint(0, -179.999, 0, 0, b.dist_m, 0),
    ))
    [found] = marker_passes([route], Marker("m", 0, 180))
    assert found.dist_m == pytest.approx(500)


def test_the_assistant_sees_the_markers_and_where_they_are() -> None:
    doc = Document()
    with doc.edit(None) as ed:
        ed.apply(SetMarker(marker(0, 0, kind="food", name="Lunch")))
    ctx: Any = SimpleNamespace(deps=SimpleNamespace(doc=doc))
    assert get_trip_info(ctx)["markers"] == [{
        "name": "Lunch", "kind": "food", "notes": "", "lat": 0, "long": 0,
        "passes": (),
    }]
