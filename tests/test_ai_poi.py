"""Tests for the tools the assistant searches points of interest with."""
import re
from types import SimpleNamespace
from typing import Any, cast

from backpack import model
from backpack.ai.tools import find_poi, get_poi_details
from backpack.ai.tools.find_poi import KIND_KEYS, MAX_LISTED
from backpack.route_details import POI_FILTERS


def poi(osm_id: int, km: float, **tags: str) -> model.Poi:
    return model.Poi(
        osm_type="n", osm_id=osm_id, lat=41.9, long=12.5, osm_tags=tags,
        dist_m=km * 1000, off_m=20.4,
    )


def context(*pois: model.Poi) -> Any:
    """A run on a trip of two routes, of which only "r" has loaded POIs."""
    doc = model.Document()
    with doc.edit(None) as ed:
        ed.apply(model.AddRoute(model.RouteData(id="r")))
        ed.apply(model.AddRoute(model.RouteData(id="loading")))
    return SimpleNamespace(deps=SimpleNamespace(doc=doc, poi={"r": pois}))


def found_ids(found: dict[str, object] | str) -> list[str]:
    assert isinstance(found, dict)
    return [p["id"] for p in cast(list[dict[str, str]], found["pois"])]


TAP = poi(1, 0.5, amenity="drinking_water")
SPRING = poi(2, 7.04, natural="spring", name="Cold Spring", ele="1643")
CASTLE = poi(3, 12.0, historic="castle", tourism="attraction")


def test_find_poi_lists_what_a_place_is_and_where() -> None:
    assert find_poi(context(TAP, SPRING), "r") == {
        "total": 2,
        "kinds": {"amenity=drinking_water": 1, "natural=spring": 1},
        "pois": [
            {"id": "n1", "kinds": ["amenity=drinking_water"],
             "km": 0.5, "off_m": 20},
            {"id": "n2", "kinds": ["natural=spring"], "name": "Cold Spring",
             "km": 7.0, "off_m": 20},
        ],
    }


def test_find_poi_searches_by_tag_and_stretch() -> None:
    ctx = context(TAP, SPRING, CASTLE)
    water = ["amenity=drinking_water", "natural=spring"]

    assert found_ids(find_poi(ctx, "r", tags=water)) == ["n1", "n2"]
    assert found_ids(find_poi(ctx, "r", tags=["historic"])) == ["n3"]
    assert found_ids(find_poi(ctx, "r", tags=water, from_km=5)) == ["n2"]
    assert found_ids(find_poi(ctx, "r", to_km=7.5)) == ["n1", "n2"]
    assert found_ids(find_poi(ctx, "r", tags=["tourism=hotel"])) == []


def test_find_poi_only_counts_when_too_many_match() -> None:
    many = [poi(i, 1, historic="ruins") for i in range(MAX_LISTED)]

    assert len(found_ids(find_poi(context(*many), "r"))) == MAX_LISTED
    found = find_poi(context(*many, SPRING), "r")
    assert isinstance(found, dict)
    assert found["total"] == MAX_LISTED + 1
    assert found["kinds"] == {"historic=ruins": MAX_LISTED, "natural=spring": 1}
    assert isinstance(found["pois"], str)


def test_find_poi_tells_loading_from_an_unknown_route() -> None:
    assert "loading" in find_poi(context(), "loading")
    assert "No route" in find_poi(context(), "gone")


def test_find_poi_knows_the_kind_of_every_poi_fetched() -> None:
    fetched = {re.findall(r"\w+", f)[0] for f in POI_FILTERS}
    assert fetched == set(KIND_KEYS)


def test_get_poi_details_returns_all_tags_of_the_known_ids() -> None:
    assert get_poi_details(context(TAP, SPRING), ["n2", "n9"]) == [{
        "id": "n2", "lat": 41.9, "long": 12.5,
        "osm_tags": {"natural": "spring", "name": "Cold Spring", "ele": "1643"},
    }]
