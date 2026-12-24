"""Tests for GPX parsing: slope, distance and walking time along a track."""
import random
from typing import Iterable

import pytest

from backpack import route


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
