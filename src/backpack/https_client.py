import http.client
import logging
import threading
import urllib.error
from collections.abc import Mapping

from backpack.app_info import APP_NAME, APP_VERSION

logger = logging.getLogger(__name__)


class HttpsClient:
    """Base for the clients of public servers: requests that can be canceled.

    A request blocks its thread, and the app waits for its threads when it
    closes, so cancel() ends the ones in flight. Thread safe.
    """

    HOST: str
    USER_AGENT = f"{APP_NAME}/{APP_VERSION} (trip planner)"
    CONTENT_TYPE: str   # of the request bodies
    HEADERS: Mapping[str, str] = {}

    class Aborted(Exception):
        """Raised from a request when cancel() was called, e.g. during
        shutdown. Not an error condition - a control signal.
        """

    def __init__(self) -> None:
        self._cancel = threading.Event()
        self._conn_lock = threading.Lock()
        self._conns: set[http.client.HTTPSConnection] = set()

    def cancel(self) -> None:
        """Abort any pending or in-flight request. After this call every new
        one raises Aborted. Safe to call from another thread.
        """
        self._cancel.set()
        with self._conn_lock:
            for conn in self._conns:
                try:
                    conn.close()
                except OSError:
                    pass
            self._conns.clear()

    def _request(
        self, method: str, path: str, body: bytes | None = None,
        timeout_s: float = 30,
    ) -> str:
        """Perform one cancelable HTTPS request. Return the response body.
        Raise Aborted if canceled while pending or in flight, or HTTPError on a
        4xx/5xx response, with the response body as its message."""
        if self._cancel.is_set():
            raise self.Aborted(f"{self.HOST}: {method} {path}")

        headers = {"User-Agent": self.USER_AGENT, **self.HEADERS}
        if body is not None:
            headers["Content-Type"] = self.CONTENT_TYPE

        logger.debug(f"{self.HOST}: {method} {path}")

        conn = http.client.HTTPSConnection(self.HOST, timeout=timeout_s)
        with self._conn_lock:
            if self._cancel.is_set():
                conn.close()
                raise self.Aborted(f"{self.HOST}: {method} {path}")
            self._conns.add(conn)

        try:
            conn.request(method, path, body=body, headers=headers)
            resp = conn.getresponse()
            status = resp.status
            text = resp.read().decode("utf-8")
        except OSError:
            if self._cancel.is_set():
                raise self.Aborted(f"{self.HOST}: {method} {path}")
            raise
        finally:
            with self._conn_lock:
                self._conns.discard(conn)
            conn.close()

        logger.debug(f"{self.HOST}: {method} {path} status:{status}")
        # Raised outside the try above so it is not caught by except OSError
        # (HTTPError is an OSError subclass).
        if status >= 400:
            raise urllib.error.HTTPError(
                path, status, text, None, None  # type: ignore[arg-type]
            )
        return text
