"""The mutable container behind the document and its access contract.

State is the narrow surface a Change is allowed to touch, so changes stay
decoupled from how the data is actually stored (and can be tested against a
fake). Store is the concrete implementation: an ordered map of routes, maps of
markers and chats and the document level title, notes, map filter and titles of
choices. It holds immutable value objects and is only ever mutated by the
document, under the lock, via changes.
"""
from dataclasses import dataclass, replace
from typing import Iterable, Mapping, Protocol
from uuid import uuid4
from .data import ChatData, Marker, RouteData


@dataclass(frozen=True, slots=True)
class Trip:
    """What the user can undo edits of: all of a document but its chats and the
    map filter.
    """

    title: str
    notes: str
    choice_titles: Mapping[str, str]
    routes: tuple[RouteData, ...]   # in trip order
    markers: tuple[Marker, ...]


class State(Protocol):
    """Mutation and lookup surface a Change may use."""

    doc_id: str
    title: str
    notes: str
    hidden_poi: tuple[str, ...]
    choice_titles: Mapping[str, str]

    def set_trip(self, trip: Trip) -> None: ...

    def route(self, route_id: str) -> RouteData | None: ...
    def routes(self) -> Iterable[RouteData]: ...
    def put_route(self, route: RouteData) -> None: ...
    def del_route(self, route_id: str) -> None: ...
    def move_route(self, route_id: str, after_id: str | None) -> None: ...
    def move_alternative(self, route_id: str, other_id: str) -> None: ...
    def tidy_choices(self) -> None: ...

    def put_marker(self, marker: Marker) -> None: ...
    def del_marker(self, marker_id: str) -> None: ...

    def chat(self, chat_id: str) -> ChatData | None: ...
    def chats(self) -> Iterable[ChatData]: ...
    def put_chat(self, chat: ChatData) -> None: ...
    def del_chat(self, chat_id: str) -> None: ...


class Store:
    """In-memory State backed by insertion-ordered dicts."""

    def __init__(self) -> None:
        self.doc_id = f"doc-{uuid4().hex}"
        self.title = ""
        self.notes = ""
        # Groups of points of interest the map does not show, and "markers" if
        # it does not show those of the user
        self.hidden_poi: tuple[str, ...] = ()
        # What the user called a choice, by its id. Replaced, never mutated
        self.choice_titles: Mapping[str, str] = {}
        self._routes: dict[str, RouteData] = {}
        self._markers: dict[str, Marker] = {}
        self._chats: dict[str, ChatData] = {}

    def trip(self) -> Trip:
        return Trip(
            self.title, self.notes, self.choice_titles,
            tuple(self._routes.values()), tuple(self._markers.values()),
        )

    def set_trip(self, trip: Trip) -> None:
        self.title = trip.title
        self.notes = trip.notes
        self.choice_titles = trip.choice_titles
        self._routes = {r.id: r for r in trip.routes}
        self._markers = {m.id: m for m in trip.markers}

    def route(self, route_id: str) -> RouteData | None:
        return self._routes.get(route_id)

    def routes(self) -> Iterable[RouteData]:
        return tuple(self._routes.values())

    def put_route(self, route: RouteData) -> None:
        """Insert or replace a route.

        Replacing an existing id keeps its position; a new id is appended. This
        is what lets a field edit leave route order untouched.
        """
        self._routes[route.id] = route

    def del_route(self, route_id: str) -> None:
        self._routes.pop(route_id, None)

    def move_route(self, route_id: str, after_id: str | None) -> None:
        """Reorder route_id to sit just after after_id.

        after_id None moves it to the front. Alternatives stay together: they
        all move with route_id, and nothing lands between those of after_id.
        Unknown ids or a no-op move are ignored rather than raising, so a stale
        drag cannot abort a transaction mid-commit.
        """
        if route_id not in self._routes:
            return
        if after_id is not None and after_id not in self._routes:
            return
        moving = self._alternatives(route_id)
        if after_id in moving:
            return
        rest = [rid for rid in self._routes if rid not in moving]
        at = 0
        if after_id is not None:
            at = rest.index(self._alternatives(after_id)[-1]) + 1
        self._routes = {
            rid: self._routes[rid] for rid in rest[:at] + moving + rest[at:]
        }

    def move_alternative(self, route_id: str, other_id: str) -> None:
        """Reorder route_id to the place of other_id in the same choice.

        The alternatives between the two places shift by one. Ignored if the
        routes are not alternatives to each other, as a stale drag may ask.
        """
        if route_id not in self._routes:
            return
        if other_id not in self._alternatives(route_id):
            return
        ids = list(self._routes)
        to = ids.index(other_id)
        ids.remove(route_id)
        ids.insert(to, route_id)
        self._routes = {rid: self._routes[rid] for rid in ids}

    def _alternatives(self, route_id: str) -> list[str]:
        """The ids of the routes in the same choice, or just route_id."""
        choice = self._routes[route_id].choice
        if choice is None:
            return [route_id]
        return [r.id for r in self._routes.values() if r.choice == choice]

    def tidy_choices(self) -> None:
        """Restore what RouteData promises about choices.

        The alternatives go where the first of them is. A choice left with a
        single route is dissolved, and one with no route picked gets its first.
        Titles are kept only for the choices that remain.
        """
        new: dict[str, RouteData] = {}
        for rid in self._routes:
            if rid in new:
                continue
            group = [self._routes[i] for i in self._alternatives(rid)]
            if len(group) == 1:
                new[rid] = replace(group[0], choice=None, picked=True)
                continue
            picked = next((r for r in group if r.picked), group[0])
            for r in group:
                new[r.id] = replace(r, picked=r is picked)
        self._routes = new
        choices = {r.choice for r in new.values()}
        self.choice_titles = {
            choice: title for choice, title in self.choice_titles.items()
            if title and choice in choices
        }

    def markers(self) -> Iterable[Marker]:
        return tuple(self._markers.values())

    def put_marker(self, marker: Marker) -> None:
        self._markers[marker.id] = marker

    def del_marker(self, marker_id: str) -> None:
        self._markers.pop(marker_id, None)

    def chat(self, chat_id: str) -> ChatData | None:
        return self._chats.get(chat_id)

    def chats(self) -> Iterable[ChatData]:
        return tuple(self._chats.values())

    def put_chat(self, chat: ChatData) -> None:
        self._chats[chat.id] = chat

    def del_chat(self, chat_id: str) -> None:
        self._chats.pop(chat_id, None)
