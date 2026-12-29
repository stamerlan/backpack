"""A route while the user draws it on the map.

The user adds one place after another, and the line goes on to each: along
trails, or straight. Getting there takes requests to the routing server, so
places wait in a queue and the line grows as they load. Nothing of this is in
the document until the user is done, when the line becomes an ordinary track.
"""
import asyncio
import logging
from collections.abc import Callable
from dataclasses import dataclass
from typing import Literal

from backpack import model, route
from backpack.valhalla import Coord, Valhalla

logger = logging.getLogger(__name__)

# How far apart the points of a drawn line are at most, about as far as those of
# the elevation data. A straight line across a country gets fewer.
STEP_M = 30.0
MAX_STEPS = 2000


@dataclass(eq=False, slots=True)
class _Stretch:
    """A place the user added, and the line up to there once it is loaded."""

    at: Coord
    straight: bool
    loaded: bool = False
    places: tuple[tuple[float, float, float], ...] = ()
    track: tuple[model.TrackPoint, ...] = ()


@dataclass(frozen=True, slots=True)
class DrawingState:
    """What the frontend shows of a drawing."""

    route_id: str | None    # the route being extended, None for a new one
    track: tuple[model.TrackPoint, ...]
    stats: route.RouteStats | None
    points: tuple[model.Coord, ...]     # the ends of the stretches so far
    pending: tuple[model.Coord, ...]    # added, but not loaded yet
    rejected: model.Coord | None        # not added, since no trail leads there
    failed: bool            # the first of the pending points could not load
    can_finish: bool


class Drawing:
    """A line that starts anywhere, or at the end of the route it extends.

    Runs on the mainloop; only the loading of a stretch is off it.
    """

    def __init__(
        self,
        valhalla: Valhalla,
        base: model.RouteData | None,
        on_update: Callable[[], None],
    ) -> None:
        self.route_id = base.id if base else None
        self._valhalla = valhalla
        self._on_update = on_update
        self._loading = False
        self._failed = False
        self._rejected: Coord | None = None
        self._base: _Stretch | None = None
        if base is not None:
            end = base.track[-1]
            self._base = _Stretch(
                (end.lat, end.long), False, True,
                tuple((p.lat, p.long, p.elev_m) for p in base.track),
                base.track,
            )
        self._stretches = list[_Stretch]()

    @property
    def track(self) -> tuple[model.TrackPoint, ...]:
        """The line so far, with that of the extended route."""
        done = self._line()
        return done[-1].track if done else ()

    @property
    def has_points(self) -> bool:
        """Whether there is a point to take back."""
        return bool(self._stretches)

    @property
    def has_line(self) -> bool:
        """Whether something would be lost without this drawing."""
        return len(self._stretches) > (0 if self._base else 1)

    @property
    def can_finish(self) -> bool:
        return self.has_line and all(s.loaded for s in self._stretches)

    def state(self) -> DrawingState:
        track = self.track
        return DrawingState(
            route_id=self.route_id,
            track=track,
            stats=route.RouteStats.from_track(track) if track else None,
            points=tuple(model.Coord(*s.at) for s in self._line()),
            pending=tuple(
                model.Coord(*s.at) for s in self._stretches if not s.loaded
            ),
            rejected=model.Coord(*self._rejected) if self._rejected else None,
            failed=self._failed,
            can_finish=self.can_finish,
        )

    async def add(self, at: Coord, straight: bool) -> None:
        """Go on to this place, once the places before it are loaded."""
        self._stretches.append(_Stretch(at, straight))
        await self.load()

    def undo(self) -> None:
        """Take back the last place, whether it is loaded or not."""
        if self._stretches:
            self._stretches.pop()
        self._rejected = None
        self._failed = self._failed and not all(
            s.loaded for s in self._stretches
        )
        self._on_update()

    async def load(self) -> None:
        """Load the places that wait, again if that failed before.

        Stops at one that fails. If no trail leads to it, it is dropped and so
        are those after it, which were meant to go on from there.
        """
        self._failed = False
        self._rejected = None
        self._on_update()
        if self._loading:
            return
        self._loading = True
        try:
            while waiting := [s for s in self._stretches if not s.loaded]:
                stretch = waiting[0]
                done = self._line()
                try:
                    loaded = await asyncio.to_thread(
                        self._load, stretch, done[-1] if done else None
                    )
                except Valhalla.Aborted:
                    return
                except Valhalla.NoTrail:
                    if stretch in self._stretches:
                        at = self._stretches.index(stretch)
                        del self._stretches[at:]
                        self._rejected = stretch.at
                except Exception:
                    logger.exception("could not load a stretch")
                    self._failed = stretch in self._stretches
                else:
                    if stretch in self._stretches:
                        at = self._stretches.index(stretch)
                        self._stretches[at] = loaded
                self._on_update()
                if self._failed:
                    return
        finally:
            self._loading = False

    def _line(self) -> list[_Stretch]:
        """The loaded stretches, which are the first ones."""
        base = [self._base] if self._base else []
        return base + [s for s in self._stretches if s.loaded]

    def _load(self, stretch: _Stretch, before: _Stretch | None) -> _Stretch:
        """Return the stretch loaded. Runs on a worker thread."""
        if before is None:
            at = stretch.at
            if not stretch.straight:
                at = self._valhalla.snap(at)
            return _Stretch(at, stretch.straight, True)

        line = [before.at]
        if stretch.straight:
            line.append(stretch.at)
        else:
            # The way starts beside the line if that does not end on a trail
            way = self._valhalla.follow(before.at, stretch.at)
            line += way[1:] if way[0] == before.at else way
        line = route.fill_gaps(line, STEP_M, MAX_STEPS)
        elev_m = self._valhalla.elevations(line)
        places = [(*at, elev) for at, elev in zip(line, elev_m)]
        # The line has its own elevation where it goes on from
        places = [*before.places, *places[1:]] if before.places else places
        return _Stretch(
            line[-1], stretch.straight, True, tuple(places),
            route.make_track(places),
        )
