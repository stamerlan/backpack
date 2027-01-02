/* The trip document: a panel with the trip header and the lists of routes and
 * markers, and one map that shows them all. The panel is beside the map, or a
 * sheet over its lower part. While mounted the view publishes itself as
 * window.doc, the surface the backend pushes every change through, so the
 * methods below mirror the backend's UI class.
 *
 * Properties:
 *   - layout: Where the panel is and where the selected route's details are.
 *   - panel_open: Whether the panel is shown.
 *   - on_title_change: Reports the trip title so the app bar can show it.
 *   - on_show_panel: Asks for the panel, to show details that go in there.
 *
 * State:
 *   - cards: The trip card and the routes, in display order. Alternatives are
 *     next to each other and carry the id of their choice.
 *   - choice_titles: What the user called a choice, by its id. One without a
 *     title is shown with a hint instead.
 *   - tracks: Color, sampled points, visibility and points of interest per
 *     route id, and whether the route is picked. They are held apart from the
 *     cards so typing in one does not repaint the map.
 *   - selected: Id of the route the user picked, in the list or on the map,
 *     or null. The list shows its details.
 *   - markers: The places the user marked on the map.
 *   - passes: Where the routes pass each marker, by its id. The backend works
 *     it out.
 *   - area_pois: All points of interest where the map is, empty while it is too
 *     far out or shows none. The map stays where it is in another trip, and so
 *     do they.
 *   - area_failed: Whether they could not be loaded.
 *   - shown_poi: Groups of points of interest the map shows, and the one of
 *     the markers if it shows them. Saved in the trip file.
 *   - details: The point of interest or the marker whose details are open, or
 *     null. In the single layout they are only in the sheet.
 *   - drawing: The route being drawn, null while there is none. The rest of the
 *     list is out of reach until it is done.
 *   - straight: Whether its next points are connected by straight lines.
 *   - placing: Whether the next click on the map adds a marker there.
 *   - renaming: Id of a route or marker whose title is to get the focus.
 *   - before: The opened marker as it was when it was opened.
 *   - map: Handle of the map, for echoing the point under a profile cursor.
 *   - profile: Handle of the selected route's elevation profile, for echoing
 *     the point under the mouse on the map. Null while the profile is closed.
 *
 * Reordering runs through dnd-kit: a DndContext with pointer, touch and
 * keyboard sensors wraps a vertical SortableContext of the routes, so a drag
 * started from a route's grip works the same on a mouse or a finger and
 * auto-scrolls the panel when it reaches an edge. The rest of the row's heading
 * starts a drag too, at once with a mouse or a pen and after a short hold with
 * a finger. Alternatives are dragged together, by the grip of their choice, or
 * among each other by their own rows.
 */
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent,
  type ReactNode,
} from "react";
import {
  Button,
  Radio,
  makeStyles,
  mergeClasses,
} from "@fluentui/react-components";
import { useTranslation } from "react-i18next";
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  closestCenter,
  pointerWithin,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DraggableSyntheticListeners,
  type KeyboardCoordinateGetter,
  type PointerSensorOptions,
} from "@dnd-kit/core";
import {
  SortableContext,
  arrayMove,
  useSortable,
  verticalListSortingStrategy,
  type SortableData,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { AlternativeMenu } from "./alternative-menu";
import api from "./api";
import { ColorMenu } from "./color-menu";
import { DrawBar, type Drawing } from "./draw-bar";
import { DrawRow } from "./draw-row";
import { EmptyTrip } from "./empty-trip";
import { GpxDrop } from "./gpx-drop";
import { dist_str } from "./i18n";
import { icon } from "./icon";
import { MarkerCard } from "./marker-card";
import { MarkerActions } from "./marker-details";
import { MarkerList } from "./marker-list";
import { MarkerPane } from "./marker-pane";
import {
  MARKERS_GROUP,
  first_passes,
  kind_of,
  marker_title,
  place_str,
  type Marker,
  type MarkerPass,
} from "./markers";
import { list_pois, poi_name, type Poi, type RoutePoi } from "./poi";
import { PoiCard } from "./poi-card";
import { PoiFilter } from "./poi-filter";
import {
  ROUTE_COLORS,
  RouteMap,
  type Area,
  type Coord,
  type RouteMapApi,
  type RouteTracks,
  type TrackPoint,
} from "./route-map";
import { RoutePane } from "./route-pane";
import type { RouteProfileApi } from "./route-profile";
import { Grip, RouteRow, TitleField, type RouteStats } from "./route-row";
import { SidePanel } from "./side-panel";
import { TripHeader } from "./trip-header";
import "./doc.css";

/* side: the panel is beside the map, and the details open in the list.
 * columns: the panel is a sheet, with the details next to the list.
 * single: the panel is a sheet, with the details in place of the list, also
 *   those of a point of interest or a marker.
 */
export type Layout = "side" | "columns" | "single";

interface TripCardView {
  id: string;
  kind: "trip";
  title: string;
  notes: string;
}

interface RouteCardView {
  id: string;
  kind: "route";
  title: string;
  notes: string;
  stats: RouteStats | null;
  route_loading: boolean;
  choice: string | null;    /* the same for routes that are alternatives */
}

type CardView = TripCardView | RouteCardView;

/* Everything the backend may call on window.doc. */
export interface DocApi {
  /* Get ready for another trip. What the map shows stays until the trip sets
   * it, or the points of the area would load anew for each trip.
   */
  clear(): void;
  add_trip_card(id: string, title: string, notes: string): void;
  set_trip_card(title: string, notes: string): void;
  set_route_card(id: string, title: string, notes: string): void;
  add_route_card(
    id: string,
    title: string,
    notes: string,
    track: TrackPoint[],
    stats: RouteStats | null,
    hidden?: boolean,
    color?: string | null,
  ): void;
  set_route_hidden(id: string, hidden: boolean): void;
  /* Draw a route in a color, null for the one it had at first. */
  set_route_color(id: string, color: string | null): void;
  /* Replace the line of a route, which keeps its color. */
  set_route_track(
    id: string, track: TrackPoint[], stats: RouteStats | null,
  ): void;
  /* Select a route, with its title ready to type if rename is set. */
  open_route(id: string, rename: boolean): void;
  /* Show the route being drawn, null once that is over. */
  set_drawing(drawing: Drawing | null): void;
  /* Toggle the route's spinner. The backend turns it on while it loads
   * route details in the background (points of interest) and off once
   * loading finishes.
   */
  set_route_loading(id: string, loading: boolean): void;
  /* Set the points of interest near the route. They arrive some time after the
   * route, which may be gone by then.
   */
  set_route_poi(id: string, pois: RoutePoi[]): void;
  /* Set all points of interest where the map is. */
  set_area_poi(pois: Poi[]): void;
  /* Tell that they could not be loaded, or that this is over. */
  set_area_failed(failed: boolean): void;
  /* Set which groups of points of interest the map shows. */
  set_shown_poi(groups: string[]): void;
  set_markers(markers: Marker[]): void;
  /* Set where the routes pass a marker, which may be gone by then. */
  set_marker_passes(id: string, passes: MarkerPass[]): void;
  remove_card(id: string): void;
  /* Reorder a route card to sit just after after_id, or at the front of the
   * route list when after_id is null. The trip card always leads, so a front
   * drop lands right below it. Alternatives move together. Non-route ids and
   * unknown targets are ignored, mirroring the model, so a stale drop cannot
   * scramble the list.
   */
  move_card(id: string, after_id: string | null): void;
  /* Set which routes are alternatives to each other and which are picked. It
   * lists every route in trip order, since one that becomes an alternative
   * moves next to the others. The titles are by the id of the choice, for
   * those that have one.
   */
  set_choices(
    routes: { id: string; choice: string | null; picked: boolean }[],
    titles: Record<string, string>,
  ): void;
}

/* What details are open. Those of a marker are in the panel, where it can be
 * changed, and over the map.
 */
interface Details {
  key: string;    /* of the point of interest, or the id of the marker */
  from_profile: boolean;
  added: boolean;    /* whether it is a marker that was just added */
}

/* What the list shows and drags as one item: a route, or all routes of a
 * choice.
 */
interface RouteBlock {
  id: string;
  routes: RouteCardView[];
}

function to_blocks(routes: RouteCardView[]): RouteBlock[] {
  const blocks = new Map<string, RouteBlock>();
  for (const card of routes) {
    const id = card.choice ?? card.id;
    const block = blocks.get(id);
    if (block === undefined)
      blocks.set(id, { id, routes: [card] });
    else
      block.routes.push(card);
  }
  return [...blocks.values()];
}

const useStyles = makeStyles({
  /* Centered under the routes rather than stretched across the column. */
  add_route: {
    alignSelf: "center",
    display: "flex",
    flexWrap: "wrap",
    justifyContent: "center",
    gap: "8px",
  },
});

/* The color for a new route: the first of those the fewest routes have. It is
 * picked once and kept, so reordering or deleting routes recolors nothing.
 */
function pick_color(tracks: RouteTracks): string {
  const used = Object.values(tracks).map((track) => track.color);
  const count = (color: string): number =>
    used.filter((other) => other === color).length;
  return Object.values(ROUTE_COLORS).reduce((best, color) =>
    count(color) < count(best) ? color : best
  );
}

/* An arrow key moves the lifted route by one place. dnd-kit's own getter goes
 * by the distance between rows and skips or repeats places when the lifted
 * route is much taller than the others.
 */
const step_by_key: KeyboardCoordinateGetter = (event, { context }) => {
  const { active, over, collisionRect, droppableRects } = context;
  const step = { ArrowUp: -1, ArrowDown: 1 }[event.code];
  if (step === undefined || active === null || collisionRect === null)
    return undefined;
  event.preventDefault();
  const ids = (active.data.current as SortableData).sortable.items;
  const from = ids.indexOf(active.id);
  const to = ids.indexOf(over?.id ?? active.id) + step;
  const rect = droppableRects.get(ids[to] ?? "");
  if (rect === undefined)
    return undefined;
  return {
    x: collisionRect.left,
    y: to > from ? rect.bottom - collisionRect.height : rect.top,
  };
};

/* The drop target of a keyboard drag: the place the lifted route was lined up
 * with, by the bottom edge below its own place and by the top edge above it.
 */
const lined_up: CollisionDetection = (args) => {
  const { active, collisionRect, droppableContainers, droppableRects } = args;
  const own = droppableRects.get(active.id);
  return droppableContainers.flatMap(({ id }) => {
    const rect = droppableRects.get(id);
    if (rect === undefined || own === undefined)
      return [];
    const value = Math.abs(rect.top > own.top
      ? rect.bottom - collisionRect.bottom
      : rect.top - collisionRect.top
    );
    return [{ id, data: { value } }];
  }).sort((a, b) => a.data.value - b.data.value);
};

/* Reorder the moment the pointer moves into a neighbour, instead of waiting
 * for the lifted route's centre to pass theirs, so the tall selected route
 * does not need a long drag to trade places with the others. closestCenter
 * is the fallback for the gaps and the instants the pointer sits over no
 * route, so the drop target never goes blank mid-drag.
 */
const find_target: CollisionDetection = (args) => {
  if (args.pointerCoordinates === null)
    return lined_up(args);
  const hits = pointerWithin(args);
  return hits.length > 0 ? hits : closestCenter(args);
};

/* A finger on a heading may be about to scroll the list, so it drags at once
 * only by the grip. The touch sensor takes the rest.
 */
class HeadingSensor extends PointerSensor {
  static override activators = [{
    eventName: "onPointerDown" as const,
    handler(event: PointerEvent, options: PointerSensorOptions): boolean {
      if (
        event.pointerType === "touch"
          && (event.target as Element).closest(".route-row-grip") === null
      )
        return false;
      return PointerSensor.activators[0]!.handler(event, options);
    },
  }];
}

/* A route or a choice as a sortable list item. useSortable must run in a
 * component of its own since it is a hook, so this holds the drag wiring the
 * document map cannot, and the wrapper carries the transform dnd-kit uses to
 * slide siblings apart while an item is in flight. The listeners go on the
 * heading with the grip in it. The grip is what the keyboard drags by.
 */
function SortableItem(props: {
  id: string;
  children: (
    grip: ReactNode, listeners: DraggableSyntheticListeners,
  ) => ReactNode;
}) {
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: props.id });
  /* Translate only, never the scaleX/scaleY dnd-kit also packs into the
   * transform: the selected route is taller than the others, so scaling
   * would squash the lifted one to the size of whichever it hovers.
   * Vertical only, so a drag cannot scroll the panel sideways.
   */
  const style = {
    transform: CSS.Translate.toString(transform && { ...transform, x: 0 }),
    transition,
  };
  return (
    <li
      ref={setNodeRef}
      id={props.id}
      style={style}
      className={mergeClasses("doc-route", isDragging && "dragging")}
    >
      {props.children(
        <Grip ref={setActivatorNodeRef} {...attributes} />, listeners,
      )}
    </li>
  );
}

/* The routes or choices as a list to reorder. Each list is a drag area of its
 * own, so an item only trades places with the others in it.
 *
 * Properties:
 *   - ids: Ids of the items, in display order.
 *   - label: Name of the list.
 *   - on_move: Reports the places an item was dragged from and to.
 */
function SortableList(props: {
  ids: string[];
  label?: string;
  on_move: (from: number, to: number) => void;
  children: ReactNode;
}) {
  /* A small distance gate lets a plain tap on the heading fall through as a
   * click, so a drag only starts once the pointer or finger actually moves.
   * A finger outside the grip has to hold still first, or it scrolls the list.
   * The keyboard sensor makes the grip reorder with the arrow keys too.
   */
  const sensors = useSensors(
    useSensor(HeadingSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, {
      activationConstraint: { delay: 250, tolerance: 5 },
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: step_by_key,
    }),
  );
  return (
    <DndContext
      sensors={sensors}
      collisionDetection={find_target}
      onDragEnd={({ active, over }) => {
        const from = props.ids.indexOf(String(active.id));
        const to = props.ids.indexOf(String(over?.id));
        if (from !== -1 && to !== -1 && from !== to)
          props.on_move(from, to);
      }}
    >
      <SortableContext items={props.ids} strategy={verticalListSortingStrategy}>
        <ul className="doc-routes" aria-label={props.label}>
          {props.children}
        </ul>
      </SortableContext>
    </DndContext>
  );
}

export function Doc(props: {
  layout: Layout;
  panel_open: boolean;
  on_title_change: (title: string) => void;
  on_show_panel: () => void;
}) {
  const { t, i18n } = useTranslation();
  const styles = useStyles();
  const [cards, set_cards] = useState<CardView[]>([]);
  const [choice_titles, set_choice_titles] =
    useState<Record<string, string>>({});
  const [tracks, set_tracks] = useState<RouteTracks>({});
  const [selected, set_selected] = useState<string | null>(null);
  const [area_pois, set_area_pois] = useState<Poi[]>([]);
  const [area_failed, set_area_failed] = useState(false);
  const [shown_poi, set_shown_poi] = useState<string[]>([MARKERS_GROUP]);
  const [markers, set_markers] = useState<Marker[]>([]);
  const [passes, set_passes] = useState<Record<string, MarkerPass[]>>({});
  const [details, set_details] = useState<Details | null>(null);
  const [drawing, set_drawing] = useState<Drawing | null>(null);
  const [straight, set_straight] = useState(false);
  const [placing, set_placing] = useState(false);
  const [renaming, set_renaming] = useState<string | null>(null);
  const before = useRef<Marker | null>(null);
  const map = useRef<RouteMapApi>(null);
  const profile = useRef<RouteProfileApi>(null);

  /* Built once: the state setters it closes over never change identity, so
   * the backend always reaches the live document through the same object.
   */
  const doc = useMemo<DocApi>(() => ({
    clear() {
      set_cards([]);
      set_choice_titles({});
      set_tracks({});
      set_selected(null);
      set_markers([]);
      set_passes({});
      set_details(null);
      set_drawing(null);
      set_placing(false);
      set_renaming(null);
    },
    add_trip_card(id, title, notes) {
      set_cards((all) => [...all, { id, kind: "trip", title, notes }]);
    },
    set_trip_card(title, notes) {
      set_cards((all) => all.map((card) =>
        card.kind === "trip" ? { ...card, title, notes } : card
      ));
    },
    set_route_card(id, title, notes) {
      set_cards((all) => all.map((card) =>
        card.id === id && card.kind === "route"
          ? { ...card, title, notes }
          : card
      ));
    },
    add_route_card(
      id, title, notes, track, stats, hidden = false, color = null,
    ) {
      set_cards((all) => [
        ...all,
        {
          id, kind: "route", title, notes, stats,
          route_loading: false, choice: null,
        },
      ]);
      set_tracks((all) => {
        const auto_color = pick_color(all);
        return {
          ...all,
          [id]: {
            color: color ?? auto_color, auto_color, points: track,
            hidden, picked: true, pois: [],
          },
        };
      });
    },
    set_route_hidden(id, hidden) {
      set_tracks((all) => {
        const track = all[id];
        return track === undefined
          ? all : { ...all, [id]: { ...track, hidden } };
      });
    },
    set_route_color(id, color) {
      set_tracks((all) => {
        const track = all[id];
        return track === undefined ? all : {
          ...all, [id]: { ...track, color: color ?? track.auto_color },
        };
      });
    },
    set_route_track(id, points, stats) {
      set_cards((all) => all.map((card) =>
        card.id === id && card.kind === "route" ? { ...card, stats } : card
      ));
      set_tracks((all) => {
        const track = all[id];
        return track === undefined
          ? all : { ...all, [id]: { ...track, points } };
      });
    },
    open_route(id, rename) {
      set_selected(id);
      set_renaming(rename ? id : null);
    },
    set_drawing,
    set_route_loading(id, loading) {
      set_cards((all) => all.map((card) =>
        card.id === id && card.kind === "route"
          ? { ...card, route_loading: loading }
          : card
      ));
    },
    set_route_poi(id, pois) {
      set_tracks((all) => {
        const track = all[id];
        return track === undefined ? all : { ...all, [id]: { ...track, pois } };
      });
    },
    set_area_poi: set_area_pois,
    set_area_failed,
    set_shown_poi,
    set_markers,
    set_marker_passes(id, places) {
      set_passes((all) => ({ ...all, [id]: places }));
    },
    remove_card(id) {
      set_cards((all) => all.filter((card) => card.id !== id));
      set_tracks((all) => {
        const { [id]: _removed, ...rest } = all;
        return rest;
      });
      set_selected((current) => current === id ? null : current);
    },
    move_card(id, after_id) {
      set_cards((all) => {
        const blocks = to_blocks(all.filter((card) => card.kind === "route"));
        const block_of = (route_id: string): RouteBlock | undefined =>
          blocks.find(({ routes }) =>
            routes.some((card) => card.id === route_id)
          );
        const moving = block_of(id);
        const after = after_id === null ? null : block_of(after_id);
        if (moving === undefined || after === undefined || after === moving)
          return all;
        const rest = blocks.filter((block) => block !== moving);
        rest.splice(after === null ? 0 : rest.indexOf(after) + 1, 0, moving);
        return [
          ...all.filter((card) => card.kind === "trip"),
          ...rest.flatMap(({ routes }) => routes),
        ];
      });
    },
    set_choices(routes, titles) {
      set_choice_titles(titles);
      set_cards((all) => [
        ...all.filter((card) => card.kind === "trip"),
        ...routes.flatMap(({ id, choice }) => {
          const card = all.find((other) => other.id === id);
          return card?.kind === "route" ? [{ ...card, choice }] : [];
        }),
      ]);
      set_tracks((all) => {
        const changed = routes.filter(({ id, picked }) =>
          all[id] !== undefined && all[id].picked !== picked
        );
        return changed.length === 0 ? all : {
          ...all,
          ...Object.fromEntries(changed.map(({ id, picked }) =>
            [id, { ...all[id]!, picked }]
          )),
        };
      });
    },
  }), []);

  useEffect(() => {
    window.doc = doc;
    return () => { window.doc = null; };
  }, [doc]);

  /* The app bar shows whatever the trip card holds, so read it back out of
   * the cards instead of announcing it from each mutator.
   */
  const { on_title_change } = props;
  const trip_title =
    cards.find((card) => card.kind === "trip")?.title ?? "";
  useEffect(() => {
    on_title_change(trip_title);
  }, [on_title_change, trip_title]);

  /* The details open under the selected route and close under the one before,
   * which can move the row out of view. The closed chart never reports the
   * cursor leaving it, so its dot is taken off the map here.
   */
  useEffect(() => {
    map.current?.set_hover(null);
    if (selected !== null)
      document.getElementById(selected)?.scrollIntoView({ block: "nearest" });
  }, [selected]);

  /* The field is there once the list is back from drawing. */
  useEffect(() => {
    if (renaming === null || drawing !== null)
      return;
    document.querySelector<HTMLInputElement>(
      `[id="${renaming}"] .route-title-field input, ` +
      ".route-pane .route-title-field input",
    )?.focus();
    set_renaming(null);
  }, [renaming, drawing]);

  /* As a route. The profile must not move away from under the mouse. */
  useEffect(() => {
    if (details !== null && !details.from_profile)
      document.getElementById(details.key)
        ?.scrollIntoView({ block: "nearest" });
  }, [details]);

  /* What is typed in a field until the user leaves it is one step to undo. The
   * changes to a marker are one from when it is opened.
   */
  useEffect(() => {
    const on_focus = ({ target }: FocusEvent): void => {
      if (target instanceof Element
        && target.matches(".side-panel :is(input, textarea)")
        && target.closest(".marker-row, .marker-pane") === null)
        api.end_step();
    };
    window.addEventListener("focusin", on_focus);
    return () => window.removeEventListener("focusin", on_focus);
  }, []);

  /* A key that closes a menu or a dialog is taken already, and Enter on a
   * button or in a field is for that.
   */
  const is_drawing = drawing !== null;
  useEffect(() => {
    if (!is_drawing && !placing)
      return;
    const on_keydown = (event: KeyboardEvent): void => {
      const target = event.target as Element;
      if (event.defaultPrevented
        || target.closest?.("[role=dialog], [role=menu]"))
        return;
      if (event.key === "Escape") {
        if (is_drawing)
          api.cancel_drawing();
        else
          set_placing(false);
      } else if (is_drawing && event.key === "Enter" && !target.closest?.(
        "button, a, textarea, input:not([type=radio])",
      )) {
        api.finish_drawing();
      }
    };
    window.addEventListener("keydown", on_keydown);
    return () => window.removeEventListener("keydown", on_keydown);
  }, [is_drawing, placing]);

  /* Also those of the marker that was just added. */
  useEffect(() => {
    if (details !== null)
      set_placing(false);
  }, [details]);

  /* The map keeps this between renders too. */
  const open_details = useCallback((key: string | null): void =>
    set_details(key === null ? null : {
      key, from_profile: false, added: false,
    }), []);

  /* Kept between renders, since the map redraws the routes for a new one. */
  const hover_profile = useCallback(
    (index: number | null) => profile.current?.set_cursor(index), [],
  );

  const routes = cards.filter((card) => card.kind === "route");
  const blocks = to_blocks(routes);
  const picked = routes.filter((card) => tracks[card.id]!.picked);
  const shown = picked.filter((card) => !tracks[card.id]!.hidden);
  const opened = props.layout === "side"
    ? undefined
    : routes.find((card) => card.id === selected);
  const pois = useMemo(
    () => list_pois(tracks, selected, shown_poi, area_pois),
    [tracks, selected, shown_poi, area_pois],
  );
  const opened_key = details?.key ?? null;
  const poi = pois.find(({ key }) => key === opened_key);

  function route_title(id: string): string {
    return routes.find((card) => card.id === id)!.title.trim()
      || t("route_row.untitled");
  }

  /* A marker near several routes is placed on the first of these: those on the
   * map go before the others.
   */
  const place_on = [...shown, ...routes].map((card) => card.id);

  /* The list does not follow the selected route, or the markers would trade
   * places on every click.
   */
  const marker_views = useMemo(() => markers.map((marker) => {
    const near = first_passes(passes[marker.id] ?? [], place_on);
    const at = routes.findIndex(({ id }) => id === near[0]?.route_id);
    return {
      ...marker,
      title: marker_title(marker, t),
      place: place_str(near, route_title, t, i18n.language),
      pass: near[0],
      route_index: at === -1 ? routes.length : at,
    };
  }).sort((a, b) =>
    a.route_index - b.route_index
      || (a.pass?.dist_m ?? 0) - (b.pass?.dist_m ?? 0)
  ), [markers, passes, cards, tracks, dist_str, t]);
  const markers_shown = shown_poi.includes(MARKERS_GROUP);
  const shown_markers = useMemo(
    () => markers_shown ? marker_views : [], [markers_shown, marker_views],
  );
  const marker = shown_markers.find(({ id }) => id === opened_key);
  const marker_place = useMemo(
    () => marker && { key: marker.id, lat: marker.lat, long: marker.long },
    [marker],
  );

  /* Details that went away with their marker stay closed when it is back. */
  const has_details = poi !== undefined || marker !== undefined;
  useEffect(() => {
    if (!has_details)
      open_details(null);
  }, [has_details]);

  /* Adding one starts a step by itself, which its first changes belong to. */
  const stored = markers.find(({ id }) => id === opened_key);
  useEffect(() => {
    if (stored === undefined || details!.added)
      return;
    before.current = stored;
    api.end_step();
  }, [details]);

  const flags = useMemo(() => shown_markers.flatMap((view) =>
    (passes[view.id] ?? [])
      .filter(({ route_id }) => route_id === selected)
      .map(({ dist_m }) => ({
        dist_m,
        icon: kind_of(view).icon,
        label: view.title,
        opened: view.id === opened_key,
        on_click: () => set_details(view.id === opened_key ? null : {
          key: view.id, from_profile: true, added: false,
        }),
      }))
  ), [shown_markers, passes, selected, opened_key]);

  /* The marker may come with what only the view needs, which is left out. */
  function set_marker({ id, lat, long, kind, name, notes }: Marker): void {
    const stored = { id, lat, long, kind, name, notes };
    set_markers((all) => all.some((other) => other.id === id)
      ? all.map((other) => other.id === id ? stored : other)
      : [...all, stored]);
    api.set_marker(stored);
  }

  function remove_marker(): void {
    set_markers((all) => all.filter(({ id }) => id !== opened_key));
    open_details(null);
    api.remove_marker(opened_key!);
  }

  /* This ends where the step began, so nothing is left of it to undo. Without
   * a change there is nothing to save either.
   */
  function cancel_marker(): void {
    if (details!.added)
      remove_marker();
    else if (stored !== before.current)
      set_marker(before.current!);
    open_details(null);
  }

  function change_shown(groups: string[]): void {
    set_shown_poi(groups);
    api.set_shown_poi(groups);
  }

  function show_markers(): void {
    if (!markers_shown)
      change_shown([...shown_poi, MARKERS_GROUP]);
  }

  function rename_marker(id: string): void {
    props.on_show_panel();
    set_renaming(id);
  }

  function add_marker(at: Coord, kind = "other", name = ""): void {
    const id = `marker-${crypto.randomUUID()}`;
    set_marker({ id, lat: at.lat, long: at.long, kind, name, notes: "" });
    show_markers();
    set_details({ key: id, from_profile: false, added: true });
    rename_marker(id);
  }

  function start_drawing(id: string | null): void {
    open_details(null);
    if (id === null)
      set_selected(null);
    set_placing(false);
    set_straight(false);
    if (props.layout !== "side")
      props.on_show_panel();
    api.start_drawing(id);
  }

  const add_point = useCallback(
    (at: Coord) => api.add_drawing_point(at, straight), [straight],
  );

  const load_area = useCallback((area: Area | null, retry: boolean): void => {
    if (retry)
      set_area_failed(false);
    api.load_area_poi(area);
  }, []);

  /* A new route gets this color once it is done, as no other is added while
   * it is drawn.
   */
  const drawing_color =
    tracks[drawing?.route_id ?? ""]?.color ?? pick_color(tracks);
  const draw_in_sheet =
    is_drawing && props.layout !== "side" && props.panel_open;
  const draw_bar = drawing && (
    <DrawBar drawing={drawing} straight={straight} on_mode={set_straight} />
  );

  function draw_row(): ReactNode {
    return (
      <DrawRow
        title={cards.find(({ id }) => id === drawing!.route_id)?.title ?? ""}
        color={drawing_color}
        drawing={drawing!}
        on_hover={(point) => map.current?.set_hover(point)}
      >
        {draw_in_sheet && draw_bar}
      </DrawRow>
    );
  }

  /* Kept between renders, since the map redraws the markers for a new one. */
  const on_move = useCallback(
    ({ lat, long }: Coord) => set_marker({ ...marker!, lat, long }), [marker],
  );

  const marker_actions = (
    <MarkerActions
      on_apply={() => open_details(null)}
      on_cancel={cancel_marker}
      on_remove={() => {
        api.end_step();
        remove_marker();
      }}
    />
  );

  function details_card(): ReactNode {
    if (poi !== undefined)
      return (
        <PoiCard
          poi={poi}
          route_title={poi.route_id === null ? "" : route_title(poi.route_id)}
          on_mark={() => add_marker(
            poi,
            { sleep: "camp", water: "water" }[poi.kind.group as string],
            poi_name(poi, t),
          )}
          on_close={() => open_details(null)}
        />
      );
    if (marker === undefined)
      return null;
    const near = first_passes(
      passes[marker.id] ?? [], [selected ?? "", ...place_on],
    );
    return (
      <MarkerCard
        marker={marker}
        place={place_str(near, route_title, t, i18n.language)}
        pass={near[0]}
        actions={marker_actions}
        on_edit={props.panel_open ? null : () => rename_marker(marker.id)}
      />
    );
  }

  const details_in_sheet = props.layout === "single" && has_details;
  const { on_show_panel } = props;
  useEffect(() => {
    if (details_in_sheet)
      on_show_panel();
  }, [details_in_sheet, opened_key, on_show_panel]);

  const total_m =
    shown.reduce((sum, card) => sum + (card.stats?.dist_m ?? 0), 0);
  const summary = routes.length === 0 ? "" : t("doc.summary", {
    shown: shown.length,
    total: picked.length,
    dist: dist_str(total_m),
  });

  /* Every keystroke goes to the backend, so it knows about unsaved changes even
   * if the window closes mid-edit.
   */
  function change_route(id: string, title: string, notes: string): void {
    doc.set_route_card(id, title, notes);
    api.set_route_info(id, title, notes);
  }

  function toggle_hidden(id: string): void {
    const hidden = !tracks[id]!.hidden;
    doc.set_route_hidden(id, hidden);
    api.set_route_hidden(id, hidden);
  }

  /* Reorder on drop, then translate the sortable's new neighbour list back
   * into the backend's after_id contract: the id the card now trails, or
   * null when it leads the routes. Any route of a choice stands for all.
   */
  function move_block(from: number, to: number): void {
    const id = blocks[from]!.routes[0]!.id;
    const ordered = arrayMove(blocks, from, to);
    const after_id = to === 0 ? null : ordered[to - 1]!.routes.at(-1)!.id;
    doc.move_card(id, after_id);
    void api.move_route(id, after_id);
  }

  /* Alternatives are next to each other, so their places in the whole list are
   * as far apart as those in the choice.
   */
  function move_alternative(id: string, other_id: string): void {
    set_cards((all) => arrayMove(
      all,
      all.findIndex((card) => card.id === id),
      all.findIndex((card) => card.id === other_id),
    ));
    api.move_alternative(id, other_id);
  }

  function alternative_menu(card: RouteCardView): ReactNode {
    const others = blocks.filter(({ routes }) => !routes.includes(card));
    return (
      <AlternativeMenu
        targets={others.map(({ routes }) =>
          routes.find(({ id }) => tracks[id]!.picked) ?? routes[0]!
        )}
        in_choice={card.choice !== null}
        on_change={(other_id) => api.set_alternative(card.id, other_id)}
      />
    );
  }

  function route_actions(card: RouteCardView): ReactNode {
    return (
      <>
        {tracks[card.id]!.points.length > 0 && (
          <Button
            appearance="subtle"
            size="small"
            icon={icon("fit", 16)}
            disabled={tracks[card.id]!.hidden}
            onClick={() => map.current?.zoom_to(tracks[card.id]!.points)}
          >
            {t("doc.zoom_to")}
          </Button>
        )}
        {alternative_menu(card)}
        <ColorMenu
          color={tracks[card.id]!.color}
          on_change={(color) => {
            doc.set_route_color(card.id, color);
            api.set_route_color(card.id, color);
          }}
        />
        {tracks[card.id]!.points.length > 0 && (
          <>
            <Button
              appearance="subtle"
              size="small"
              icon={icon("extend", 16)}
              onClick={() => start_drawing(card.id)}
            >
              {t("route_row.extend")}
            </Button>
            <Button
              appearance="subtle"
              size="small"
              icon={icon("export", 16)}
              onClick={() => api.export_route(card.id)}
            >
              {t("route_row.export")}
            </Button>
          </>
        )}
      </>
    );
  }

  function route_row(
    card: RouteCardView,
    lead: ReactNode,
    listeners: DraggableSyntheticListeners,
  ): ReactNode {
    if (drawing?.route_id === card.id && !draw_in_sheet)
      return draw_row();
    return (
      <div inert={is_drawing}>
        <RouteRow
          id={card.id}
          title={card.title}
          notes={card.notes}
          stats={card.stats}
          track={tracks[card.id]!}
          selected={card.id === selected}
          inline_details={props.layout === "side"}
          route_loading={card.route_loading}
          lead={lead}
          flags={flags}
          drag_listeners={listeners}
          actions={route_actions(card)}
          on_select={() => set_selected(card.id === selected ? null : card.id)}
          on_hide={() => toggle_hidden(card.id)}
          on_change={(title, notes) => change_route(card.id, title, notes)}
          on_remove={() => doc.remove_card(card.id)}
          on_hover={(point) => map.current?.set_hover(point)}
          profile_ref={profile}
        />
      </div>
    );
  }

  /* The backend answers a pick, since it can change the later choices too. */
  function choice_box(
    block: RouteBlock,
    grip: ReactNode,
    listeners: DraggableSyntheticListeners,
  ): ReactNode {
    const title = choice_titles[block.id] ?? "";
    return (
      <div
        className="doc-choice"
        role="radiogroup"
        aria-label={title.trim() || t("doc.choice")}
      >
        <div className="doc-choice-head" inert={is_drawing} {...listeners}>
          {grip}
          <TitleField
            title={title}
            placeholder={t("doc.choice")}
            on_change={(value) => {
              set_choice_titles((all) => ({ ...all, [block.id]: value }));
              api.set_choice_title(block.id, value);
            }}
          />
        </div>
        <SortableList
          ids={block.routes.map(({ id }) => id)}
          on_move={(from, to) =>
            move_alternative(block.routes[from]!.id, block.routes[to]!.id)}
        >
          {block.routes.map((card) => (
            <SortableItem key={card.id} id={card.id}>
              {(own_grip, own_listeners) => route_row(card, (
                <>
                  {own_grip}
                  <Radio
                    name={block.id}
                    checked={tracks[card.id]!.picked}
                    title={t("route_row.pick")}
                    aria-label={`${t("route_row.pick")}: ${
                      card.title.trim() || t("route_row.untitled")
                    }`}
                    onChange={() => api.pick_route(card.id)}
                  />
                </>
              ), own_listeners)}
            </SortableItem>
          ))}
        </SortableList>
      </div>
    );
  }

  return (
    <GpxDrop className="doc-content">
      <SidePanel open={props.panel_open} sheet={props.layout !== "side"}>
        <div
          className="doc-stack"
          hidden={
            details_in_sheet || draw_in_sheet
              || (props.layout === "single" && opened !== undefined)
          }
        >
          {cards.map((card) => card.kind === "trip" && (
            <TripHeader
              key={card.id}
              id={card.id}
              title={card.title}
              notes={card.notes}
              summary={summary}
              on_change={(title, notes) => doc.set_trip_card(title, notes)}
            />
          ))}
          <SortableList
            ids={blocks.map(({ id }) => id)}
            label={t("doc.routes")}
            on_move={move_block}
          >
            {blocks.map((block) => (
              <SortableItem key={block.id} id={block.id}>
                {(grip, listeners) => block.routes.length > 1
                  ? choice_box(block, grip, listeners)
                  : route_row(block.routes[0]!, grip, listeners)}
              </SortableItem>
            ))}
          </SortableList>
          {is_drawing ? (
            drawing.route_id === null && !draw_in_sheet && draw_row()
          ) : routes.length === 0 ? (
            <EmptyTrip on_draw={() => start_drawing(null)} />
          ) : (
            <div className={styles.add_route}>
              <Button onClick={() => { void api.add_route(); }}>
                + {t("doc.add_route")}
              </Button>
              <Button icon={icon("draw")} onClick={() => start_drawing(null)}>
                {t("draw.start")}
              </Button>
            </div>
          )}
          {(routes.length > 0 || markers.length > 0) && (
            <div inert={is_drawing}>
              <MarkerList
                markers={marker_views}
                hidden={!markers_shown}
                opened={props.layout === "single" ? null : opened_key}
                actions={marker_actions}
                on_open={(id) => {
                  show_markers();
                  open_details(id);
                }}
                on_add={() => {
                  open_details(null);
                  set_placing(true);
                }}
                on_hide={() => change_shown(markers_shown
                  ? shown_poi.filter((id) => id !== MARKERS_GROUP)
                  : [...shown_poi, MARKERS_GROUP])}
                on_zoom={() => map.current?.zoom_to([marker!])}
                on_change={set_marker}
              />
            </div>
          )}
        </div>
        {details_in_sheet && (marker !== undefined ? (
          <MarkerPane
            marker={marker}
            actions={marker_actions}
            on_back={() => open_details(null)}
            on_zoom={() => map.current?.zoom_to([marker])}
            on_change={set_marker}
          />
        ) : (
          <div className="doc-poi">{details_card()}</div>
        ))}
        {draw_in_sheet && draw_row()}
        {opened && !details_in_sheet && !draw_in_sheet && (
          <RoutePane
            key={opened.id}
            id={opened.id}
            title={opened.title}
            notes={opened.notes}
            stats={opened.stats}
            track={tracks[opened.id]!}
            flags={flags}
            actions={route_actions(opened)}
            on_back={props.layout === "single"
              ? () => set_selected(null)
              : null}
            on_change={(title, notes) =>
              change_route(opened.id, title, notes)}
            on_remove={() => doc.remove_card(opened.id)}
            on_hover={(point) => map.current?.set_hover(point)}
            profile_ref={profile}
          />
        )}
      </SidePanel>
      <RouteMap
        tracks={tracks}
        selected={selected}
        pois={pois}
        pois_shown={shown_poi.some((id) => id !== MARKERS_GROUP)}
        pois_failed={area_failed}
        markers={shown_markers}
        opened={poi ?? marker_place}
        drawing={drawing}
        drawing_color={drawing_color}
        toolbar={placing ? (
          <div className="draw-bar" role="group" aria-label={t("marker.add")}>
            <div className="draw-bar-note">
              <span>{t("marker.pick_place")}</span>
              <Button size="small" onClick={() => set_placing(false)}>
                {t("dialog.cancel")}
              </Button>
            </div>
          </div>
        ) : !draw_in_sheet && draw_bar}
        ref={map}
        on_select={set_selected}
        on_hover={hover_profile}
        on_open={open_details}
        on_add={add_marker}
        on_start={(at) => {
          start_drawing(null);
          api.add_drawing_point(at, false);
        }}
        on_pick={is_drawing ? add_point : placing ? add_marker : null}
        on_view={load_area}
        on_move={on_move}
        filter={<PoiFilter shown={shown_poi} on_change={change_shown} />}
      >
        {!details_in_sheet && details_card()}
      </RouteMap>
    </GpxDrop>
  );
}
