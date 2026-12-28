from pydantic_ai import RunContext

from backpack import route
from backpack.ai.assist_run import AssistRun


def get_trip_info(ctx: RunContext[AssistRun]) -> dict[str, object]:
    """Return the whole trip: title, notes, every route and marker.

    Call this first to learn what the trip contains and which routes exist.
    Never invent route ids - take them from each route's "id".

    Returns a dict with keys:
        title: trip title (may be empty).
        notes: trip markdown notes (may be empty).
        choice_titles: titles the user gave to choices, by choice id. A choice
            without a title is left out.
        routes: list of route dicts in trip order, each with:
            id: route id string for set_route_info and find_poi.
            title: route title.
            notes: route notes markdown.
            choice: the same id on routes that are alternatives to each other,
                None on a route that is no alternative.
            picked: whether the user prefers this route to its alternatives.
                Exactly one route of each choice is picked, and so is every
                route that is no alternative.
            hidden: whether the user switched the route off, such as a side trip
                they skip. The trip is made of the routes that are picked and
                not hidden.
            start, end: first/last TrackPoint dict (lat, long, elev_m, slope,
                dist_m, dur_s).
            stats: route totals:
                dist_m: length in metres, elevation included.
                dur_s: estimated hiking time in seconds.
                ascent_m, descent_m: cumulative climb and drop in metres.
                vertical_m: ascent_m + descent_m, an effort proxy.
                elev_min_m, elev_max_m: lowest and highest point.
                elev_net_m: end minus start elevation, signed.
                elev_mean_m: elevation averaged over distance.
        markers: list of the places the user marked on the map, each with:
            name: what the user called it (may be empty).
            kind: camp, food, water, meeting, warning or other.
            notes: the user's own text about it (may be empty).
            lat, long: where it is.
            passes: where routes pass within 100 m of it, each with route_id,
                dist_m from the start of that route, off_m from the marker and
                elev_m. Empty if no route does. A route that goes out and back
                can pass it twice.
    """
    with ctx.deps.doc.lock():
        return {
            "title": ctx.deps.doc.title,
            "notes": ctx.deps.doc.notes,
            "choice_titles": dict(ctx.deps.doc.choice_titles),
            "routes": [
                {
                    "id": r.id,
                    "title": r.title,
                    "notes": r.notes,
                    "choice": r.choice,
                    "picked": r.picked,
                    "hidden": r.hidden,
                    "start": (r.track[0] if r.track else None),
                    "end": (r.track[-1] if r.track else None),
                    "stats": (
                        route.RouteStats.from_track(r.track)
                        if r.track else None
                    ),
                }
                for r in ctx.deps.doc.routes()
            ],
            "markers": [
                {
                    "name": m.name,
                    "kind": m.kind,
                    "notes": m.notes,
                    "lat": m.lat,
                    "long": m.long,
                    "passes": route.marker_passes(ctx.deps.doc.routes(), m),
                }
                for m in ctx.deps.doc.markers()
            ],
        }
