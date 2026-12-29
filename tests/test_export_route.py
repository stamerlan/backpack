"""Tests for saving a route as a GPX file."""
from backpack.model import RouteData
from backpack.route import make_gpx, make_track, parse_gpx

TRACK = make_track([
    (47.123456789012, -11.1, 1500.25), (47.1235, -11.101, 1510.0),
    (47.124, -11.1025, 0.0), (47.125, -11.103, -2.5),
])


def test_a_route_is_the_same_after_export_and_import() -> None:
    title = "Ridge <1> & \"lake\""
    notes = "# Hut\n\n- **bed** & \u0447\u0430\u0439"
    r = RouteData(title=title, notes=notes, track=TRACK)
    again = parse_gpx(make_gpx(r))
    assert (again.name, again.description) == (title, notes)
    assert again.track == TRACK
