import json
import logging
import threading
import time
import urllib.error
from collections.abc import Sequence
from typing import Any

from backpack.app_info import APP_NAME
from backpack.https_client import HttpsClient

logger = logging.getLogger(__name__)

Coord = tuple[float, float]     # latitude and longitude


class Valhalla(HttpsClient):
    """Valhalla API client: ways along trails, and elevations.

    The public server is free to use fairly, which it takes to be a request per
    second for each user, so requests wait for their turn. One instance is meant
    to be shared by all callers.
    """

    HOST = "valhalla1.openstreetmap.de"
    CONTENT_TYPE = "application/json"
    HEADERS = {"X-Client-Id": APP_NAME}
    REQ_INTERVAL_S = 1.0
    TIMEOUT_S = 20.0

    # How far from a place its trail can be. Wide enough for a click on a map
    # that shows a whole day of walking.
    SNAP_M = 300

    # By default the server leaves out mountain trails
    WALKING = {
        "costing": "pedestrian",
        "costing_options": {
            "pedestrian": {"max_hiking_difficulty": 6, "use_ferry": 0},
        },
    }

    # No trail near a place, no way between two of them, or one too long to look
    # for
    NO_TRAIL_CODES = (154, 170, 171, 442)

    class NoTrail(Exception):
        """No trail is near the place, or none leads there."""

    def __init__(self) -> None:
        super().__init__()
        self._turn = threading.Lock()   # guards _next_at
        self._next_at = 0.0             # when the next request may start

    def snap(self, at: Coord) -> Coord:
        """Return the place on a trail nearest to this one.

        :raises NoTrail: If there is none within SNAP_M.
        """
        [found] = self._post("/locate", {
            "locations": [self._location(at)], **self.WALKING,
        })
        if not found["edges"]:
            raise self.NoTrail()
        edge = found["edges"][0]
        return edge["correlated_lat"], edge["correlated_lon"]

    def follow(self, start: Coord, end: Coord) -> list[Coord]:
        """Return the way along trails between two places.

        It starts and ends on the trails nearest to them.

        :raises NoTrail: If either is farther than SNAP_M from any trail, or if
            no trails connect them.
        """
        trip = self._post("/route", {
            "locations": [self._location(start), self._location(end)],
            "directions_type": "none", **self.WALKING,
        })["trip"]
        return _decode_line(trip["legs"][0]["shape"])

    def elevations(self, places: Sequence[Coord]) -> list[float]:
        """Return the elevation of each place in meters.

        :raises ValueError: If the server does not know one of them.
        """
        found = self._post("/height", {
            "shape": [{"lat": lat, "lon": long} for lat, long in places],
            "height_precision": 1,
        })["height"]
        if len(found) != len(places) or None in found:
            raise ValueError("no elevation data")
        return [float(elev) for elev in found]

    def _location(self, at: Coord) -> dict[str, float]:
        return {"lat": at[0], "lon": at[1], "search_cutoff": self.SNAP_M}

    def _post(self, path: str, request: dict[str, Any]) -> Any:
        """Send a request once it has its turn. Return the parsed response."""
        with self._turn:
            wait_s = self._next_at - time.monotonic()
            if wait_s > 0 and self._cancel.wait(wait_s):
                raise self.Aborted()
            self._next_at = time.monotonic() + self.REQ_INTERVAL_S
        try:
            return json.loads(self._request(
                "POST", path, json.dumps(request).encode(), self.TIMEOUT_S
            ))
        except urllib.error.HTTPError as e:
            try:
                code = json.loads(e.msg)["error_code"]
            except (ValueError, KeyError, TypeError):
                raise e
            logger.debug(f"{path}: {e.msg}")
            if code in self.NO_TRAIL_CODES:
                raise self.NoTrail() from e
            raise


def _decode_line(text: str) -> list[Coord]:
    """Decode a line in the encoded polyline format with six digits.

    Each number is the difference from the one before, in chunks of five bits,
    the lowest first. The lowest bit of all is the sign.
    """
    numbers = list[int]()
    value = shift = 0
    for char in text:
        chunk = ord(char) - 63
        value |= (chunk & 0x1f) << shift
        shift += 5
        if chunk < 0x20:
            numbers.append(~(value >> 1) if value & 1 else value >> 1)
            value = shift = 0

    line = list[Coord]()
    lat = long = 0
    for d_lat, d_long in zip(numbers[::2], numbers[1::2]):
        lat, long = lat + d_lat, long + d_long
        line.append((lat / 1e6, long / 1e6))
    return line
