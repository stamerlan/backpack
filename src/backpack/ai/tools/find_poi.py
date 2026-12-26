import math
from collections import Counter

from pydantic_ai import RunContext

from backpack.ai.assist_run import AssistRun

# The OSM keys that say what kind of place a POI is
KIND_KEYS = ("natural", "tourism", "amenity", "historic", "mountain_pass")

# A dense city has over a thousand POIs near a route
MAX_LISTED = 100


def find_poi(
    ctx: RunContext[AssistRun],
    route_id: str,
    tags: list[str] | None = None,
    from_km: float = 0,
    to_km: float | None = None,
) -> dict[str, object] | str:
    """Find points of interest near one route: water, shelters, peaks, huts...

    Search for what you need, e.g. tags=["amenity=drinking_water",
    "natural=spring"] for water. Without tags it finds every kind.

    Returns a dict with keys, or a message when there is nothing to search:
        total: how many POIs match.
        kinds: how many of them have each OSM tag. A POI can have several.
        pois: the matching POIs in route order, each with id, kinds, name (if it
            has one), km (distance from the route start) and off_m (how far it
            is from the route, in metres). When too many match, this is a
            message instead: search again with fewer tags or a shorter stretch.

    Args:
        route_id: Id of the route, from get_trip_info.
        tags: OSM tags, as "key=value" or just "key" for any value. A POI
            matches if it has one of them. The keys are natural, tourism,
            amenity, historic and mountain_pass.
        from_km: Start of the stretch to search, from the route start.
        to_km: End of the stretch. Omit to search to the end of the route.
    """
    if ctx.deps.doc.route(route_id) is None:
        return f"No route has the id {route_id!r}."
    pois = ctx.deps.poi.get(route_id)
    if pois is None:
        return "The POIs of this route are still loading, tell the user."

    end_km = math.inf if to_km is None else to_km
    found = []
    for poi in pois:
        kinds = [f"{k}={poi.osm_tags[k]}" for k in KIND_KEYS
                 if k in poi.osm_tags]
        if not from_km <= poi.dist_m / 1000 <= end_km:
            continue
        if tags and not any(
            tag in kinds or tag in poi.osm_tags for tag in tags
        ):
            continue
        found.append((poi, kinds))

    return {
        "total": len(found),
        "kinds": dict(
            Counter(kind for _, kinds in found for kind in kinds).most_common()
        ),
        "pois": "Too many to list, narrow the search."
        if len(found) > MAX_LISTED else [
            {"id": poi.id, "kinds": kinds}
            | ({"name": poi.osm_tags["name"]} if "name" in poi.osm_tags else {})
            | {"km": round(poi.dist_m / 1000, 1), "off_m": round(poi.off_m)}
            for poi, kinds in found
        ],
    }
