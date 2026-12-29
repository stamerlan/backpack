import logging
import re
import threading
import urllib.error
import urllib.parse

import overpy

from backpack.https_client import HttpsClient

logger = logging.getLogger(__name__)


class Overpass(HttpsClient):
    """Overpass API client that respects the public server's slot budget.

    The public interpreter grants only a couple of concurrent slots and hands
    out 429s to clients that ignore that, so every query reserves a slot first,
    polling /api/status when the cached count runs out. One instance is meant to
    be shared by all callers: the budget is per instance and the class is thread
    safe.

    Queries are plain Overpass QL strings and results come back as overpy
    objects (nodes, ways and relations with parsed tags and centers), so callers
    neither build request bodies nor parse JSON by hand.
    """

    HOST = "overpass-api.de"
    CONTENT_TYPE = "application/x-www-form-urlencoded"
    RETRY_DELAY_S = 1.0     # backoff before retrying a 5xx response

    def __init__(self) -> None:
        super().__init__()

        self._cond = threading.Condition()   # guards _free_slots/_polling
        self._free_slots = 2                 # cached server availability
        self._polling = False                # a thread is in status() now

        # Used only to turn a response body into overpy objects; it never
        # touches the network, the requests are our own.
        self._parser = overpy.Overpass()

    def cancel(self) -> None:
        super().cancel()
        with self._cond:
            self._cond.notify_all()      # release poller + waiters

    def query(
        self, ql: str, timeout_s: float = 90, retries: int = 3
    ) -> overpy.Result:
        """Run an Overpass QL query and return the parsed result.

        :param str ql: The Overpass QL to POST to /api/interpreter.
        :param float timeout_s: Socket timeout for the HTTP request.
        :param int retries: How many times to retry a 429 or a 5xx before
            giving up.
        :return: The parsed overpy result (nodes, ways, relations).
        :raises Overpass.Aborted: If cancel() was called.
        """
        body = urllib.parse.urlencode({"data": ql}).encode("utf-8")
        slot_acquired = False
        while True:
            try:
                if not slot_acquired:
                    self._get_slot()
                    slot_acquired = True
                text = self._request(
                    "POST", "/api/interpreter", body, timeout_s
                )
                return self._parser.parse_json(text)
            except urllib.error.HTTPError as e:
                if e.code not in (429, 502, 503, 504) or retries == 0:
                    raise
                retries -= 1
                if e.code == 429:
                    # cache was stale; re-poll
                    with self._cond:
                        self._free_slots = 0
                        slot_acquired = False
                else:
                    if self._cancel.wait(self.RETRY_DELAY_S):
                        raise Overpass.Aborted()

    def status(self, timeout_s: float = 30) -> tuple[int, float]:
        """Return (free_slots, seconds_until_next_slot). Raise
        Overpass.Aborted if the request was canceled."""
        text = self._request("GET", "/api/status", timeout_s=timeout_s)
        m = re.search(r"(\d+)\s+slots?\s+available\s+now", text)
        if m and int(m.group(1)) > 0:
            return int(m.group(1)), 0.0

        waits = [int(s) for s in re.findall(r"in\s+(\d+)\s+seconds", text)]
        if waits:
            return 0, float(max(0, min(waits)))
        logger.warning(f"Overpass status {text!r}")
        return 1, 0.0   # unknown format, treat as free

    def _get_slot(self) -> None:
        with self._cond:
            while True:
                if self._cancel.is_set():
                    raise Overpass.Aborted()
                if self._free_slots > 0:
                    self._free_slots -= 1
                    return                       # got a cached slot
                if not self._polling:
                    self._polling = True
                    break                        # this thread is status poller
                self._cond.wait()                # another thread polls

        # Poller path: status() + sleep WITHOUT holding the lock, so the
        # others can keep waiting on the condition.
        free = 0
        try:
            free, wait = 0, 0.0
            while free == 0:
                if self._cancel.is_set():
                    raise Overpass.Aborted()
                free, wait = self.status()
                logger.debug(f"{self.HOST}: free:{free} wait:{wait}")
                if free == 0:
                    if wait == 0:
                        wait = 0.1 # to stop spamming status() requests
                    if self._cancel.wait(wait):
                        raise Overpass.Aborted()
        finally:
            with self._cond:                     # release the poller role
                self._polling = False
                if free > 0:
                    self._free_slots += free - 1 # keep one for myself
                self._cond.notify_all()          # wake waiters for the rest
