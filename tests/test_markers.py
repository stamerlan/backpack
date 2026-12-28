"""Tests for markers in the trip file."""
import json

from backpack.model import (
    Document, Marker, RemoveMarker, RemoveRoute, SetMarker,
)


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
