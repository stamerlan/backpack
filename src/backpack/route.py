import math
from bisect import bisect_left
from dataclasses import dataclass
from typing import Iterable, Sequence

import gpxpy
import gpxpy.gpx
from geopy.distance import geodesic

from backpack import model
from backpack.app_info import APP_NAME
from backpack.poi_tiles import M_PER_DEG_LAT


# How far apart one route can end and the next one start. They may be recorded
# on different days, from a hut and from the parking lot below it.
JOIN_M = 500.0

# Shortest stretch to measure a slope over. Recorded elevation jitters by a
# meter or more, which over a few meters between points looks like a cliff.
SLOPE_WINDOW_M = 50.0

# How far from a route a marker still counts as on it. A camp is often a bit off
# the trail, and so is a place picked on a map that is zoomed out.
MARKER_NEAR_M = 100.0

# How far a route goes on before it passes a marker once more, such as on the
# way back. Closer than that it is only winding past it.
MARKER_AGAIN_M = 1000.0


@dataclass(frozen=True, slots=True)
class RouteStats:
    dist_m: float       # route length including elevation, meters
    dur_s: float        # estimated hiking time, seconds
    ascent_m: float     # cumulative climb, noise filtered, positive
    descent_m: float    # cumulative drop, noise filtered, positive
    vertical_m: float   # ascent + descent, single effort proxy
    elev_min_m: float
    elev_max_m: float
    elev_net_m: float   # end minus start, signed
    elev_mean_m: float  # averaged over distance, not over points

    @classmethod
    def from_track(
        cls, track: Iterable[model.TrackPoint], gain_threshold_m: float = 3.0
    ) -> "RouteStats":
        """Aggregate elevation and effort numbers for one track.

        :param track: Track points, as produced by make_track().
        :param float gain_threshold_m: Reversal in metres a run of the profile
            must show before it counts as a real climb or drop. Raise it for
            noisy barometric tracks, lower it for smooth DEM sampled ones.
            See _gain_loss() for why this exists.
        :returns: Totals for the whole track.
        :rtype: RouteStats
        :raises ValueError: If the track has no points.
        """
        track = list(track)
        if not track:
            raise ValueError("track is empty")

        elev = [p.elev_m for p in track]
        ascent_m, descent_m = _gain_loss(elev, gain_threshold_m)
        return cls(
            dist_m=track[-1].dist_m,
            dur_s=track[-1].dur_s,
            ascent_m=ascent_m,
            descent_m=descent_m,
            vertical_m=ascent_m + descent_m,
            elev_min_m=min(elev),
            elev_max_m=max(elev),
            elev_net_m=elev[-1] - elev[0],
            elev_mean_m=_mean_elev(track),
        )


@dataclass(frozen=True, slots=True)
class MarkerPass:
    """The place where a route passes a marker."""

    route_id: str
    dist_m: float   # distance from route start, meters
    off_m: float    # straight distance from the marker, meters
    elev_m: float


@dataclass(frozen=True, slots=True)
class GpxRoute:
    name: str
    description: str
    track: tuple[model.TrackPoint, ...]


def parse_gpx(text: str) -> GpxRoute:
    """Parse a GPX file into a GpxRoute.

    Reads the file's name and description and makes a track of all its track
    points. The name and description fall back to the first track's when the
    file carries no metadata level ones.

    :raises ValueError: If the file holds no track points.
    """
    gpx = gpxpy.parse(text)
    places = [
        (p.latitude, p.longitude, p.elevation or 0.0)
        for trk in gpx.tracks
        for seg in trk.segments
        for p in seg.points
    ]
    if not places:
        raise ValueError("No track points")

    name = gpx.name or gpx.tracks[0].name or ""
    description = gpx.description or gpx.tracks[0].description or ""
    return GpxRoute(name.strip(), description.strip(), make_track(places))


def make_gpx(r: model.RouteData) -> str:
    """Write a route as a GPX file that parse_gpx() reads back the same."""
    track = gpxpy.gpx.GPXTrack(r.title or None, r.notes or None)
    track.segments.append(gpxpy.gpx.GPXTrackSegment([
        gpxpy.gpx.GPXTrackPoint(p.lat, p.long, p.elev_m) for p in r.track
    ]))
    gpx = gpxpy.gpx.GPX()
    gpx.creator = APP_NAME
    gpx.tracks.append(track)
    return gpx.to_xml()


def make_track(
    places: Sequence[tuple[float, float, float]]
) -> tuple[model.TrackPoint, ...]:
    """Make a track of places given as latitude, longitude and elevation.

    Computes cumulative distance, estimated arrival time and per segment slope
    along the way. Distance and time are based on that slope, so elevation noise
    inflates neither; elev_m stays as given.
    """
    elev_m = [elev for _, _, elev in places]
    run_m = [0.0]   # horizontal distance from the start
    for a, b in zip(places, places[1:]):
        run_m.append(run_m[-1] + geodesic(a[:2], b[:2]).meters)

    track = list[model.TrackPoint]()
    total_dist_m, total_dur_s = 0.0, 0.0
    for i, (lat, long, elev) in enumerate(places):
        slope = 0.0
        if i > 0:
            slope = _segment_slope(run_m, elev_m, i)
            d_m = run_m[i] - run_m[i - 1]
            total_dist_m += math.hypot(d_m, slope * d_m)
            total_dur_s  += hike_time(d_m, slope * d_m)

        track.append(model.TrackPoint(
            lat=lat,
            long=long,
            elev_m=elev,
            slope=slope * 100,
            dist_m=total_dist_m,
            dur_s=total_dur_s
        ))
    return tuple(track)


def fill_gaps(
    line: Sequence[tuple[float, float]], step_m: float, max_steps: int
) -> list[tuple[float, float]]:
    """Add points to a line so that they are no more than step_m apart.

    All the given (lat, long) points stay. A segment gets no more than max_steps
    steps, so the points of a very long one are farther apart.
    """
    points = list(line[:1])
    for a, b in zip(line, line[1:]):
        steps = math.ceil(geodesic(a, b).meters / step_m)
        steps = min(max(steps, 1), max_steps)
        points += [(
            a[0] + (b[0] - a[0]) * i / steps, a[1] + (b[1] - a[1]) * i / steps
        ) for i in range(1, steps)]
        points.append(b)
    return points


def follow_pick(
    routes: Sequence[model.RouteData], route_id: str
) -> tuple[str, ...]:
    """The routes to pick so that the trip goes on from where route_id ends.

    Walks the trip from there: in each later choice the route to take is one
    that starts where the one before ended. The picked route stays if it does,
    or else it is the first that does. Stops at a choice with no such route,
    which is left alone. A route that is no alternative is passed over if it is
    hidden or starts elsewhere, such as a side trip from a place the trip no
    longer visits.

    :param routes: All routes in trip order.
    :param route_id: The route the user picks.
    :returns: Ids of the routes to pick, route_id first. Those in between that
        are picked already are left out.
    """
    at = next(i for i, r in enumerate(routes) if r.id == route_id)
    chosen = routes[at]
    picks = [route_id]
    if not chosen.track:
        return tuple(picks)

    end = chosen.track[-1]
    seen = {chosen.choice}
    for r in routes[at + 1:]:
        if r.choice is None:
            options = [] if r.hidden else [r]
        elif r.choice in seen:
            continue
        else:
            seen.add(r.choice)
            options = [o for o in routes if o.choice == r.choice]
        fitting = [
            o for o in options if o.track and geodesic(
                (end.lat, end.long), (o.track[0].lat, o.track[0].long)
            ).meters <= JOIN_M
        ]
        if not fitting:
            if r.choice is None:
                continue
            break
        taken = next((o for o in fitting if o.picked), fitting[0])
        if not taken.picked:
            picks.append(taken.id)
        end = taken.track[-1]
    return tuple(picks)


def marker_passes(
    routes: Iterable[model.RouteData], marker: model.Marker
) -> tuple[MarkerPass, ...]:
    """Where the routes pass a marker, no farther than MARKER_NEAR_M from it.

    A route that goes out and back passes it twice. Distances are measured to
    the line between the track points, which can be far apart, on a flat earth.
    """
    passes = list[MarkerPass]()
    north = marker.lat + MARKER_NEAR_M / M_PER_DEG_LAT
    south = marker.lat - MARKER_NEAR_M / M_PER_DEG_LAT
    k = math.cos(math.radians(marker.lat))
    for r in routes:
        last_m: float | None = None     # where the route was near it last
        for a, b in zip(r.track, r.track[1:]):
            # Skips most of the track at once
            if a.lat > north < b.lat or a.lat < south > b.lat:
                continue
            ay, by = a.lat - marker.lat, b.lat - marker.lat
            ax = ((a.long - marker.long + 180) % 360 - 180) * k
            bx = ((b.long - marker.long + 180) % 360 - 180) * k
            dx, dy = bx - ax, by - ay
            sq = dx * dx + dy * dy
            t = 0.0 if sq == 0 else min(max(-(ax * dx + ay * dy) / sq, 0), 1)
            off_m = math.hypot(ax + dx * t, ay + dy * t) * M_PER_DEG_LAT
            if off_m > MARKER_NEAR_M:
                continue
            dist_m = a.dist_m + (b.dist_m - a.dist_m) * t
            here = MarkerPass(
                r.id, dist_m, off_m, a.elev_m + (b.elev_m - a.elev_m) * t
            )
            if last_m is None or dist_m - last_m > MARKER_AGAIN_M:
                passes.append(here)
            elif off_m < passes[-1].off_m:
                passes[-1] = here
            last_m = dist_m
    return tuple(passes)


def sample(
    track: Iterable[model.TrackPoint], step_m: float
) -> tuple[tuple[float, float], ...]:
    """Points spaced <= step_m along the track: dense parts are thinned, sparse
    parts are densified by interpolation, resulting points are no more than
    step_m meters away.
    """
    track = list(track)
    if not track or step_m <= 0:
        return tuple()
    if len(track) == 1:
        return ((track[0].lat, track[0].long),)

    total = track[-1].dist_m
    points: list[tuple[float, float]] = []
    j, d = 0, 0.0
    while d <= total:
        while j + 1 < len(track) and track[j + 1].dist_m < d:
            j += 1

        a, b = track[j], track[min(j + 1, len(track) - 1)]
        span = b.dist_m - a.dist_m
        t = 0.0 if span <= 0 else (d - a.dist_m) / span
        points.append(
            (a.lat + (b.lat - a.lat) * t, a.long + (b.long - a.long) * t)
        )
        d += step_m
    tail = (track[-1].lat, track[-1].long)
    if points[-1] != tail:
        points.append(tail)
    return tuple(points)


class TrackGrid:
    """Finds the track point nearest to a place, no farther than radius_m.

    The points are kept in a grid of cells at least radius_m wide, so only the
    cell of the place and the eight around it have to be searched. Distances
    are flat-earth, which is much faster than geodesic and less than 1% off.
    """

    def __init__(
        self, track: Iterable[model.TrackPoint], radius_m: float
    ) -> None:
        track = tuple(track)
        self._radius_m = radius_m
        self._cell_lat = radius_m / M_PER_DEG_LAT
        # Degrees of longitude are shortest farthest from the equator, so that
        # is where a column needs the most of them. The columns divide the full
        # circle evenly, so the search can cross the antimeridian.
        max_lat = max((abs(p.lat) for p in track), default=0.0)
        k = math.cos(math.radians(max_lat + self._cell_lat))
        self._cols = max(1, int(360 * k / self._cell_lat))

        self._cells: dict[tuple[int, int], list[model.TrackPoint]] = {}
        for p in track:
            self._cells.setdefault(self._cell(p.lat, p.long), []).append(p)

    def nearest(
        self, lat: float, long: float
    ) -> tuple[model.TrackPoint, float] | None:
        """Return the nearest point and the distance to it in meters.

        None if the whole track is farther than the radius.
        """
        row, col = self._cell(lat, long)
        k = math.cos(math.radians(lat))
        nearest, min_sq = None, math.inf    # in degrees of latitude, squared
        for y in (row - 1, row, row + 1):
            for x in (col - 1, col, col + 1):
                for p in self._cells.get((y, x % self._cols), ()):
                    dx = ((p.long - long + 180) % 360 - 180) * k
                    dy = p.lat - lat
                    sq = dx * dx + dy * dy
                    if sq < min_sq:
                        nearest, min_sq = p, sq

        dist_m = math.sqrt(min_sq) * M_PER_DEG_LAT
        if nearest is None or dist_m > self._radius_m:
            return None
        return nearest, dist_m

    def _cell(self, lat: float, long: float) -> tuple[int, int]:
        return (
            math.floor(lat / self._cell_lat),
            math.floor((long + 180) / 360 * self._cols) % self._cols,
        )


def hike_time(d_m: float, dh_m: float, slowdown_factor: float = 1.33) -> float:
    """Tobler's Hiking Function.

    Developed by geographer Waldo Tobler in 1993, this formula takes a
    mathematical approach based on the physics of walking. Unlike Book Time and
    Naismith (which are empirical observations), Tobler's function models how
    slope angle affects walking speed.

    Tobler's function recognizes that:
      - Flat ground: You walk at a moderate pace (~5-6 km/h)
      - Gentle downhill (-5% grade): You walk fastest (~6 km/h)
      - Steep uphill: You slow down exponentially
      - Steep downhill: You also slow down (watching your footing)

    :param float d_m: Horizontal segment length in metres.
    :param float dh_m: Elevation delta over the segment in metres.
        Positive values mean ascent, negative values descent.
    :param float slowdown_factor: Multiplier applied to the computed time.
        Tobler's function models the maximum pace of a fit, unladen walker on
        open terrain, so it runs optimistic for real hiking. Use 1.0 for raw
        Tobler; values above 1.0 add time for pack weight, rests, trail surface
        and fatigue. The default is 1.33.
    :returns: Walking time across the segment in seconds.
    :rtype: float
    """
    if d_m == 0:
        return 0.0
    slope = dh_m / d_m
    speed_kmh = 6.0 * math.exp(-3.5 * abs(slope + 0.05))
    return d_m / (speed_kmh * 1000 / 3600) * slowdown_factor


def _segment_slope(run_m: list[float], elev_m: list[float], i: int) -> float:
    """Slope of the segment ending at point i, as rise over run.

    A segment shorter than SLOPE_WINDOW_M is widened to it around its middle,
    as far as the track goes. A longer one keeps its own slope.

    :param list[float] run_m: Horizontal distance from the start per point.
    :param list[float] elev_m: Elevation per point.
    :param int i: Index of the point the segment ends at, 1 or above.
    """
    middle = (run_m[i - 1] + run_m[i]) / 2
    half = max(run_m[i] - run_m[i - 1], SLOPE_WINDOW_M) / 2
    start = max(middle - half, 0.0)
    end = min(middle + half, run_m[-1])
    if start == end:
        return 0.0

    def elev_at(x: float) -> float:
        j = min(max(bisect_left(run_m, x), 1), len(run_m) - 1)
        span = run_m[j] - run_m[j - 1]
        t = (x - run_m[j - 1]) / span if span else 0.0
        return elev_m[j - 1] + (elev_m[j] - elev_m[j - 1]) * t

    return (elev_at(end) - elev_at(start)) / (end - start)


def _gain_loss(elev: list[float], threshold_m: float) -> tuple[float, float]:
    """Cumulative climb and drop with sub-threshold wiggle removed.

    Tracks the extreme reached since the last confirmed reversal and banks it
    only when the profile turns back by threshold_m, so a reversal has to be
    real to register. Banked runs chain end to end, which makes ascent minus
    descent equal the net elevation change exactly - a cheap invariant worth
    asserting in a test.

    :param list[float] elev: Elevation per track point in metres.
    :param float threshold_m: Reversal needed to bank a run.
    :returns: Ascent and descent totals in metres, both positive.
    :rtype: tuple[float, float]
    """
    ascent_m = descent_m = 0.0
    anchor = extreme = elev[0]
    up = True   # a wrong guess banks a zero run and self corrects
    for e in elev[1:]:
        if up:
            if e > extreme:
                extreme = e
            elif extreme - e >= threshold_m:
                ascent_m += extreme - anchor
                anchor, extreme, up = extreme, e, False
        else:
            if e < extreme:
                extreme = e
            elif e - extreme >= threshold_m:
                descent_m += anchor - extreme
                anchor, extreme, up = extreme, e, True

    leg = elev[-1] - anchor
    if leg > 0:
        ascent_m += leg
    else:
        descent_m -= leg
    return ascent_m, descent_m


def bbox(
    points: Iterable[tuple[float, float]],
) -> tuple[float, float, float, float]:
    """Bounding box of (lat, long) pairs.

    Returns (south, west, north, east).
    Raises ValueError if the iterable is empty.
    """
    it = iter(points)
    try:
        lat, lng = next(it)
    except StopIteration:
        raise ValueError("no points")
    south = north = lat
    west = east = lng
    for lat, lng in it:
        if lat < south:
            south = lat
        elif lat > north:
            north = lat
        if lng < west:
            west = lng
        elif lng > east:
            east = lng
    return south, west, north, east


def _mean_elev(track: list[model.TrackPoint]) -> float:
    """Elevation averaged over distance rather than over points.

    Point spacing varies by more than an order of magnitude, and the dense
    stretches are the steep ones, so a plain average over elev_m is biased.
    Integrating trapezoidally over the cumulative dist_m already on each point
    costs one pass and removes the bias.
    """
    total_m = track[-1].dist_m
    if total_m <= 0:
        return track[0].elev_m
    area = sum(
        (a.elev_m + b.elev_m) / 2 * (b.dist_m - a.dist_m)
        for a, b in zip(track, track[1:])
    )
    return area / total_m
