"""Immutable value objects that make up a document.

These carry state only, never behavior. They are frozen so that once the
document hands one out it cannot be mutated behind the model's back; a change is
made by building a new value with dataclasses.replace and committing it through
an editor. Being immutable, they are also safe to share from getters without
defensive copies.
"""
from dataclasses import dataclass, field
from typing import Literal
from uuid import uuid4


@dataclass(frozen=True, slots=True)
class Coord:
    """A place on the map."""

    lat: float
    long: float


@dataclass(frozen=True, slots=True)
class TrackPoint:
    """A single sampled point along a route track."""

    lat: float
    long: float
    elev_m: float
    slope: float
    dist_m: float   # distance from route start including elevation, meters
    dur_s: float    # estimated time arrival, seconds


@dataclass(frozen=True, slots=True)
class Poi:
    """A point of interest found near the track.

    osm_tags holds the raw OSM tags. The dataclass is frozen but the
    dict is not; treat osm_tags as read only.
    """

    # OSM element identity:
    # - Nodes are simple points (peaks, springs);
    # - Ways are linear or area features (buildings, lakes);
    # - Relations group several elements (multi-polygon boundaries,
    #   long-distance routes).
    osm_type: Literal["n", "w", "r"]
    osm_id: int
    lat: float
    long: float
    osm_tags: dict[str, str]    # raw OSM tags; treat as read-only
    dist_m: float   # distance from route start to the nearest track point
    off_m: float    # straight distance from that track point, meters

    @property
    def id(self) -> str:
        return f"{self.osm_type}{self.osm_id}"


@dataclass(frozen=True, slots=True)
class RouteData:
    """One route: its description and its sampled track.

    POIs are derived from the track and are not persisted on the route; the
    controller keeps them in a transient map keyed by route id (Backpack.poi).

    Routes with the same choice are alternatives to each other: they are next to
    each other in the trip, and exactly one of them is picked. A route that is
    no alternative has no choice and is always picked.

    A hidden route is one the user is not taking, such as an optional side trip.
    The map and the trip total leave it out, whether it is picked or not.

    A route with no color is drawn in one the frontend finds for it.
    """

    @staticmethod
    def unique_id() -> str: return f"route-{uuid4().hex}"

    id: str = field(default_factory=unique_id)
    title: str = ""
    notes: str = ""
    track: tuple[TrackPoint, ...] = ()
    choice: str | None = None
    picked: bool = True
    hidden: bool = False
    color: str | None = None    # "#rrggbb", if the user chose one


@dataclass(frozen=True, slots=True)
class Marker:
    """A place the user marked on the map, such as a camp or a lunch stop.

    It belongs to the trip and not to a route, so it stays when a route is
    deleted or another alternative is picked.
    """

    id: str
    lat: float
    long: float
    kind: str = "other"     # camp, food, water, meeting, warning or other
    name: str = ""
    notes: str = ""


@dataclass(frozen=True, slots=True)
class ChatCardAction:
    """A button rendered inside a ChatCard."""

    id: str
    label: str
    appearance: Literal[
        "primary", "secondary", "subtle"
    ] = "secondary"


@dataclass(frozen=True, slots=True)
class ChatThinking:
    """A thinking stream block produced by the model."""

    text: str
    kind: Literal["thinking"] = "thinking"


@dataclass(frozen=True, slots=True)
class ChatReply:
    """A reply stream block produced by the model."""

    text: str
    kind: Literal["reply"] = "reply"


@dataclass(frozen=True, slots=True)
class ChatCard:
    """Structured block: error, message, suggestion or input."""

    card_kind: Literal["error", "message", "suggest", "input"]
    title: str = ""
    text: str = ""
    actions: tuple[ChatCardAction, ...] = ()
    kind: Literal["card"] = "card"


ChatItem = ChatThinking | ChatReply | ChatCard


@dataclass(frozen=True, slots=True)
class ChatTurn:
    """One exchange: the user prompt and the items it produced.

    A turn always begins with a prompt, so the prompt is a plain field
    rather than an item. items holds only what the model produced in
    response - thinking, reply and card blocks, in order.
    """

    @staticmethod
    def unique_id() -> str:  return f"turn-{uuid4().hex}"

    id: str = field(default_factory=unique_id)
    prompt: str = ""
    items: tuple[ChatItem, ...] = ()


@dataclass(frozen=True, slots=True)
class ChatData:
    """An assistant conversation: a title and its ordered turns."""

    @staticmethod
    def unique_id() -> str:  return f"chat-{uuid4().hex}"

    id: str = field(default_factory=unique_id)
    title: str = ""
    turns: tuple[ChatTurn, ...] = ()
