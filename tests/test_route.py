"""Tests for GPX parsing: slope, distance and walking time along a track."""
import random
from typing import Iterable

import pytest
from geopy.distance import geodesic

from backpack import model, route


def parse(profile: Iterable[tuple[float, float]]) -> route.GpxRoute:
    """Parse a northbound track of (distance, elevation) pairs in meters."""
    points = "".join(
        f'<trkpt lat="{54 + d / 111320:.7f}" lon="18">'
        f"<ele>{elev:.1f}</ele></trkpt>"
        for d, elev in profile
    )
    return route.parse_gpx(
        '<gpx version="1.1" xmlns="http://www.topografix.com/GPX/1/1">'
        f"<trk><trkseg>{points}</trkseg></trk></gpx>"
    )


@pytest.mark.parametrize("step_m", [1, 5])
@pytest.mark.parametrize("grade", [0.0, 0.1])
def test_elevation_noise_does_not_inflate_estimates(
    step_m: int, grade: float
) -> None:
    rng = random.Random(1)
    dist = range(0, 3000, step_m)
    clean = parse((d, 100 + d * grade) for d in dist).track
    noisy = parse(
        (d, 100 + d * grade + rng.uniform(-1, 1)) for d in dist
    ).track

    assert noisy[-1].dur_s == pytest.approx(clean[-1].dur_s, rel=0.03)
    assert noisy[-1].dist_m == pytest.approx(clean[-1].dist_m, rel=0.01)
    # the profile draws the same slope the time is computed from
    assert max(abs(p.slope - grade * 100) for p in noisy[1:]) < 10


def test_sparse_points_keep_their_own_slope() -> None:
    track = parse([(0, 100), (100, 120), (300, 120), (400, 90)]).track

    assert [p.slope for p in track] == pytest.approx([0, 20, 0, -30], abs=0.2)
    assert track[1].dur_s == pytest.approx(route.hike_time(100, 20), rel=0.01)


def test_dense_climb_keeps_its_slope_up_to_both_ends() -> None:
    track = parse((d, 100 + d * 0.2) for d in range(0, 500, 5)).track

    assert [p.slope for p in track[1:]] == pytest.approx([20] * 99, abs=0.5)


def test_repeated_points_add_no_distance_or_time() -> None:
    track = parse([(0, 100), (0, 103), (0, 101)]).track

    assert [(p.slope, p.dist_m, p.dur_s) for p in track] == [(0, 0, 0)] * 3
    assert [p.elev_m for p in track] == [100, 103, 101]


@pytest.mark.parametrize("lat, long", [
    (0.0, 12.0), (-41.9, 12.5), (70.0, 179.99), (70.0, -179.99),
])
def test_track_grid_finds_the_nearest_point_in_reach(
    lat: float, long: float
) -> None:
    rng = random.Random(1)

    def scatter(n: int) -> list[tuple[float, float]]:
        """Places up to about 2 km away, on both sides of the antimeridian."""
        return [(
            lat + rng.uniform(-0.02, 0.02),
            (long + rng.uniform(-0.05, 0.05) + 180) % 360 - 180,
        ) for _ in range(n)]

    track = [
        model.TrackPoint(a, b, elev_m=0, slope=0, dist_m=i, dur_s=0)
        for i, (a, b) in enumerate(scatter(40))
    ]
    grid = route.TrackGrid(track, 350)
    in_reach = 0
    for place in scatter(300):
        dist_m = min(geodesic(place, (p.lat, p.long)).meters for p in track)
        found = grid.nearest(*place)
        if dist_m > 354:
            assert found is None
        elif dist_m < 346:
            assert found is not None
            point, off_m = found
            assert off_m == pytest.approx(dist_m, rel=0.01)
            assert geodesic(place, (point.lat, point.long)).meters == (
                pytest.approx(dist_m, rel=0.01)
            )
            in_reach += 1
    assert 30 < in_reach < 270


def test_track_grid_of_an_empty_track_finds_nothing() -> None:
    assert route.TrackGrid([], 350).nearest(41.9, 12.5) is None
