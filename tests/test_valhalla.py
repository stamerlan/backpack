"""Tests for the Valhalla routing client.

A fake stands in for _request, so no request leaves the machine. The responses
have the format of the public server.
"""
import json
import urllib.error
from typing import Any

import pytest

from backpack.valhalla import Valhalla

# (47.421147, 10.985284), (47.420873, 10.985748) and (47.420708, 10.985866)
SHAPE = "uljmyAgsn}SbP_\\hIkF"


def make_valhalla(
    *results: object, interval_s: float = 0.0
) -> tuple[Valhalla, list[tuple[str, dict[str, Any]]]]:
    """A client with canned responses, and the requests it makes."""
    client = Valhalla()
    client.REQ_INTERVAL_S = interval_s
    calls = list[tuple[str, dict[str, Any]]]()

    def request(
        method: str, path: str, body: bytes, timeout_s: float
    ) -> str:
        calls.append((path, json.loads(body)))
        result = results[len(calls) - 1]
        if isinstance(result, Exception):
            raise result
        return json.dumps(result)

    client._request = request  # type: ignore[method-assign, assignment]
    return client, calls


def http_error(code: int, text: str) -> urllib.error.HTTPError:
    return urllib.error.HTTPError(
        "/route", code, text, None, None  # type: ignore[arg-type]
    )


def test_follow_returns_the_way_along_trails() -> None:
    client, calls = make_valhalla({"trip": {"legs": [{"shape": SHAPE}]}})
    line = client.follow((47.4211, 10.9853), (47.4207, 10.9859))
    assert line == [
        (47.421147, 10.985284), (47.420873, 10.985748), (47.420708, 10.985866),
    ]
    [(path, request)] = calls
    assert path == "/route"
    assert [(at["lat"], at["lon"]) for at in request["locations"]] == [
        (47.4211, 10.9853), (47.4207, 10.9859),
    ]
    # Mountain trails are not in the default
    walking = request["costing_options"]["pedestrian"]
    assert walking["max_hiking_difficulty"] == 6


def test_a_place_snaps_to_its_trail() -> None:
    client, _ = make_valhalla(
        [{"edges": [{"correlated_lat": 47.5, "correlated_lon": 11.5}]}],
        [{"edges": []}],
    )
    assert client.snap((47.501, 11.5)) == (47.5, 11.5)
    with pytest.raises(Valhalla.NoTrail):
        client.snap((44, 8.9))


@pytest.mark.parametrize("code", Valhalla.NO_TRAIL_CODES)
def test_no_trail_is_told_apart_from_a_failure(code: int) -> None:
    client, _ = make_valhalla(
        http_error(400, json.dumps({"error_code": code})),
        http_error(400, json.dumps({"error_code": 100})),
        http_error(502, "<html>Bad gateway</html>"),
    )
    with pytest.raises(Valhalla.NoTrail):
        client.follow((0, 0), (1, 1))
    for _ in range(2):
        with pytest.raises(urllib.error.HTTPError):
            client.follow((0, 0), (1, 1))


def test_the_app_identifies_itself() -> None:
    assert Valhalla.HEADERS == {"X-Client-Id": "backpack"}
    assert Valhalla.USER_AGENT.startswith("backpack/")
