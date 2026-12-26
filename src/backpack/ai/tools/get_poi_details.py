from pydantic_ai import RunContext

from backpack.ai.assist_run import AssistRun


def get_poi_details(
    ctx: RunContext[AssistRun], ids: list[str]
) -> list[dict[str, object]]:
    """Return everything OpenStreetMap has on a few points of interest.

    Use for opening hours, capacity, contacts and access. Also check water with
    it before telling the user to rely on it: a spring can be seasonal
    (intermittent=yes, seasonal=yes) or not for drinking (drinking_water=no).

    Returns a list of dicts with id, lat, long and osm_tags (all raw OSM tags).
    Unknown ids are left out.

    Args:
        ids: Ids of the points, from find_poi.
    """
    pois = {p.id: p for found in ctx.deps.poi.values() for p in found}
    return [
        {"id": p.id, "lat": p.lat, "long": p.long, "osm_tags": p.osm_tags}
        for p in map(pois.get, ids) if p is not None
    ]
