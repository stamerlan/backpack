"""The change protocol and the concrete edits to a document.

A Change is both command and event: apply(state) performs the mutation, and the
same object is delivered to subscribers as the description of what happened.
Changes are frozen and build replacement values, so they never mutate a value
object in place. Adding a new kind of edit means adding a dataclass here and a
handler in the views that render it - Document and Editor are untouched, because
Document._apply just calls change.apply.
"""

from dataclasses import dataclass, replace
from typing import Protocol
from uuid import uuid4
from .data import ChatData, ChatTurn, Marker, RouteData, TrackPoint
from .store import State, Trip


class Change(Protocol):
    """A single, self-applying edit to the document state."""

    def apply(self, state: State) -> None: ...


@dataclass(frozen=True, slots=True)
class RestoreTrip:
    """Go to another state of the trip, which is how an edit is undone."""

    before: Trip
    after: Trip

    def apply(self, state: State) -> None:
        state.set_trip(self.after)


@dataclass(frozen=True, slots=True)
class SetDocInfo:
    title: str | None = None
    notes: str | None = None

    def apply(self, state: State) -> None:
        if self.title is not None:
            state.title = self.title
        if self.notes is not None:
            state.notes = self.notes


@dataclass(frozen=True, slots=True)
class SetHiddenPoi:
    groups: tuple[str, ...]

    def apply(self, state: State) -> None:
        state.hidden_poi = self.groups


@dataclass(frozen=True, slots=True)
class SetMarker:
    """Add a marker, or replace the one with the same id."""

    marker: Marker

    def apply(self, state: State) -> None:
        state.put_marker(self.marker)


@dataclass(frozen=True, slots=True)
class RemoveMarker:
    marker_id: str

    def apply(self, state: State) -> None:
        state.del_marker(self.marker_id)


@dataclass(frozen=True, slots=True)
class AddRoute:
    route: RouteData

    def apply(self, state: State) -> None:
        state.put_route(self.route)


@dataclass(frozen=True, slots=True)
class RemoveRoute:
    route_id: str

    def apply(self, state: State) -> None:
        state.del_route(self.route_id)
        state.tidy_choices()


@dataclass(frozen=True, slots=True)
class MoveRoute:
    route_id: str
    after_id: str | None

    def apply(self, state: State) -> None:
        state.move_route(self.route_id, self.after_id)


@dataclass(frozen=True, slots=True)
class MoveAlternative:
    """Move a route to the place of another one in the same choice."""

    route_id: str
    other_id: str

    def apply(self, state: State) -> None:
        state.move_alternative(self.route_id, self.other_id)


@dataclass(frozen=True, slots=True)
class SetRouteInfo:
    route_id: str
    title: str | None = None
    notes: str | None = None

    def apply(self, state: State) -> None:
        r = state.route(self.route_id)
        if r is None:
            return
        state.put_route(replace(r,
            title=r.title if self.title is None else self.title,
            notes=r.notes if self.notes is None else self.notes,
        ))


@dataclass(frozen=True, slots=True)
class SetRouteTrack:
    route_id: str
    track: tuple[TrackPoint, ...]

    def apply(self, state: State) -> None:
        r = state.route(self.route_id)
        if r is not None:
            state.put_route(replace(r, track=self.track))


@dataclass(frozen=True, slots=True)
class SetRouteHidden:
    route_id: str
    hidden: bool

    def apply(self, state: State) -> None:
        r = state.route(self.route_id)
        if r is not None:
            state.put_route(replace(r, hidden=self.hidden))


@dataclass(frozen=True, slots=True)
class SetRouteColor:
    route_id: str
    color: str

    def apply(self, state: State) -> None:
        r = state.route(self.route_id)
        if r is not None:
            state.put_route(replace(r, color=self.color))


@dataclass(frozen=True, slots=True)
class SetAlternative:
    """Make a route an alternative to another one, or to none with None.

    It joins the choice the other route is in, if any, as its last route. The
    pick stays as it is.
    """

    route_id: str
    other_id: str | None

    def apply(self, state: State) -> None:
        r = state.route(self.route_id)
        if r is None:
            return
        if self.other_id is None:
            state.put_route(replace(r, choice=None, picked=True))
            state.tidy_choices()
            return
        other = state.route(self.other_id)
        if other is None or other.id == r.id or (
            r.choice is not None and r.choice == other.choice
        ):
            return
        # Leave the old choice first, or its other routes would move along
        state.put_route(replace(r, choice=None))
        state.tidy_choices()
        state.move_route(r.id, other.id)
        choice = other.choice or f"choice-{uuid4().hex}"
        state.put_route(replace(other, choice=choice))
        state.put_route(replace(r, choice=choice, picked=False))


@dataclass(frozen=True, slots=True)
class PickRoutes:
    """Pick these routes, each instead of its alternatives."""

    route_ids: tuple[str, ...]

    def apply(self, state: State) -> None:
        for route_id in self.route_ids:
            picked = state.route(route_id)
            if picked is None or picked.choice is None:
                continue
            for r in state.routes():
                if r.choice == picked.choice:
                    state.put_route(replace(r, picked=r.id == route_id))


@dataclass(frozen=True, slots=True)
class SetChoiceTitle:
    choice: str
    title: str

    def apply(self, state: State) -> None:
        state.choice_titles = {**state.choice_titles, self.choice: self.title}
        state.tidy_choices()


@dataclass(frozen=True, slots=True)
class AddChat:
    chat: ChatData

    def apply(self, state: State) -> None:
        state.put_chat(self.chat)


@dataclass(frozen=True, slots=True)
class RemoveChat:
    chat_id: str

    def apply(self, state: State) -> None:
        state.del_chat(self.chat_id)


@dataclass(frozen=True, slots=True)
class SetChatTitle:
    chat_id: str
    title: str

    def apply(self, state: State) -> None:
        c = state.chat(self.chat_id)
        if c is not None:
            state.put_chat(replace(c, title=self.title))


@dataclass(frozen=True, slots=True)
class AppendChatTurn:
    chat_id: str
    turn: ChatTurn

    def apply(self, state: State) -> None:
        c = state.chat(self.chat_id)
        if c is not None:
            state.put_chat(replace(c, turns=c.turns + (self.turn,)))


@dataclass(frozen=True, slots=True)
class RemoveChatTurn:
    """Drop the turn with the given id from a chat.

    Used to retry a turn: the failed turn is removed and a fresh run
    appends a new turn on top of the remaining history.
    """

    chat_id: str
    turn_id: str

    def apply(self, state: State) -> None:
        c = state.chat(self.chat_id)
        if c is None:
            return
        turns = tuple(t for t in c.turns if t.id != self.turn_id)
        if len(turns) != len(c.turns):
            state.put_chat(replace(c, turns=turns))
