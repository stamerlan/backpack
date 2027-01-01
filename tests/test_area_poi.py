"""Tests for showing all POIs of the area the map is at."""
import asyncio
from collections.abc import Awaitable, Callable, Iterator
from pathlib import Path
from typing import Any
from unittest.mock import patch

import pytest

from backpack.core import Backpack
from backpack.poi_tiles import PoiTile, tile_bbox
from backpack.storage import Storage
from backpack.storage.poi_cache import CachedPoi

from .test_import_routes import Host

AreaApp = tuple[Backpack, "FakeDetails", Host]


class FakeDetails:
    """Has one POI in every tile, numbered by the column of the tile."""

    def __init__(self) -> None:
        self.online = True
        self.asked: list[set[int]] = []

    async def load_tiles(
        self, tiles: frozenset[PoiTile]
    ) -> dict[PoiTile, list[CachedPoi]]:
        self.asked.append({tile.x for tile in tiles})
        await asyncio.sleep(0)
        if not self.online:
            raise OSError("offline")
        return {t: [CachedPoi("n", t.x, 0.0, 0.0, {})] for t in tiles}

    def cancel(self) -> None: ...


@pytest.fixture
def area_app(tmp_path: Path) -> Iterator[AreaApp]:
    host = Host(tmp_path)
    app = Backpack(host, Storage(tmp_path, tmp_path))
    details = FakeDetails()
    app.__dict__["_route_details"] = details
    with patch("backpack.core.AREA_DELAY_S", 0):
        yield app, details, host
    app.teardown()


def play(steps: Callable[[], Awaitable[None]]) -> None:
    async def run() -> None:
        await steps()

    asyncio.run(run())


async def look_at(app: Backpack, first: int, last: int) -> None:
    """Move the map to these columns of tiles in one row."""
    south, west, _, _ = tile_bbox(PoiTile(first, 2800))
    _, _, north, east = tile_bbox(PoiTile(last, 2800))
    d = 1e-6
    await app.dispatch("load_area_poi", ({
        "south": south + d, "west": west + d,
        "north": north - d, "east": east - d,
    },))


async def settle(app: Backpack) -> None:
    assert app._area_task is not None
    await app._area_task


def shown(host: Host) -> list[list[int]]:
    """The ids of each set of POIs the frontend got."""
    return [
        sorted(p.osm_id for p in args[0])
        for func, args in host.calls if func == "doc.set_area_poi"
    ]


def failed(host: Host) -> Any:
    return [a for func, a in host.calls if func == "doc.set_area_failed"][-1][0]


def test_only_new_tiles_are_loaded(area_app: AreaApp) -> None:
    app, details, host = area_app

    async def steps() -> None:
        await look_at(app, 10, 12)
        await settle(app)
        await look_at(app, 11, 12)
        await settle(app)
        await look_at(app, 12, 13)
        await settle(app)

    play(steps)
    assert details.asked == [{10, 11, 12}, {13}]
    assert shown(host) == [[10, 11, 12], [12, 13]]


def test_a_place_the_map_has_left_is_not_loaded(area_app: AreaApp) -> None:
    app, details, host = area_app

    async def steps() -> None:
        await look_at(app, 10, 10)
        await look_at(app, 20, 20)
        await settle(app)

    play(steps)
    assert details.asked == [{20}]
    assert shown(host) == [[20]]


def test_too_far_out_shows_none(area_app: AreaApp) -> None:
    app, _, host = area_app

    async def steps() -> None:
        await look_at(app, 10, 10)
        await settle(app)
        await look_at(app, 11, 11)
        await app.dispatch("load_area_poi", (None,))
        await asyncio.sleep(0.01)

    play(steps)
    assert shown(host) == [[10], []]


def test_failure_keeps_what_is_shown_and_can_be_retried(
    area_app: AreaApp
) -> None:
    app, details, host = area_app

    async def steps() -> None:
        await look_at(app, 10, 10)
        await settle(app)
        details.online = False
        await look_at(app, 10, 11)
        await settle(app)
        assert failed(host) is True
        assert shown(host) == [[10]]
        details.online = True
        await look_at(app, 10, 11)
        await settle(app)

    play(steps)
    assert failed(host) is False
    assert shown(host) == [[10], [10, 11]]


def test_another_trip_does_not_stop_the_load(area_app: AreaApp) -> None:
    app, _, host = area_app

    async def steps() -> None:
        await look_at(app, 10, 10)
        await app.new_doc()
        await settle(app)

    play(steps)
    assert shown(host) == [[10]]
