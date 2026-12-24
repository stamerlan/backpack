/* The trip document: a side panel with the trip card and one card per route,
 * next to one map that shows every route. While mounted the view publishes
 * itself as window.doc, the surface the backend pushes every change through, so
 * the methods below mirror the backend's UI class.
 *
 * Properties:
 *   - on_title_change: Reports the trip title so the app bar can show it.
 *
 * State:
 *   - cards: The trip card and the route cards, in display order.
 *   - tracks: Color and sampled points per route id, held apart from the
 *     cards so typing in a card does not repaint the map.
 *   - selected: Id of the route the user picked last, in a card or on the
 *     map, or null.
 *   - map: Handle of the map, for echoing the point under a profile cursor.
 *
 * Reordering runs through dnd-kit: a DndContext with pointer, touch and
 * keyboard sensors wraps a vertical SortableContext of the route cards, so a
 * drag started from a card's grip works the same on a mouse or a finger and
 * auto-scrolls the panel when it reaches an edge.
 */
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ButtonHTMLAttributes,
} from "react";
import {
  Button,
  makeStyles,
  mergeClasses,
} from "@fluentui/react-components";
import { useTranslation } from "react-i18next";
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  pointerWithin,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  arrayMove,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import api from "./api";
import { RouteCard, type RouteStats } from "./route-card";
import {
  ROUTE_COLORS,
  RouteMap,
  type Coord,
  type RouteMapApi,
  type RouteTrack,
  type RouteTracks,
  type TrackPoint,
} from "./route-map";
import { TripCard } from "./trip-card";
import "./doc.css";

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
}

type CardView = TripCardView | RouteCardView;

/* Everything the backend may call on window.doc. */
export interface DocApi {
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
  ): void;
  /* Toggle the route header spinner. The backend turns it on while it loads
   * route details in the background (points of interest) and off once
   * loading finishes.
   */
  set_route_loading(id: string, loading: boolean): void;
  remove_card(id: string): void;
  /* Reorder a route card to sit just after after_id, or at the front of the
   * route list when after_id is null. The trip card always leads, so a front
   * drop lands right below it. Non-route ids and unknown targets are ignored,
   * mirroring the model, so a stale drop cannot scramble the list.
   */
  move_card(id: string, after_id: string | null): void;
}

const useStyles = makeStyles({
  /* Centered under the cards rather than stretched across the column. */
  add_route: {
    alignSelf: "center",
  },
});

/* The color for a new route: the first of those the fewest routes have. It is
 * picked once and kept, so reordering or deleting routes recolors nothing.
 */
function pick_color(tracks: RouteTracks): string {
  const used = Object.values(tracks).map((track) => track.color);
  const count = (color: string): number =>
    used.filter((other) => other === color).length;
  return ROUTE_COLORS.reduce((best, color) =>
    count(color) < count(best) ? color : best
  );
}

/* Reorder the moment the pointer moves into a neighbour card, instead of
 * waiting for the lifted card's centre to pass theirs, so a tall expanded
 * card no longer needs a long drag to trade places with a folded one.
 * closestCenter is the fallback for the gaps and the instants the pointer
 * sits over no card, so the drop target never goes blank mid-drag.
 */
const track_pointer: CollisionDetection = (args) => {
  const hits = pointerWithin(args);
  return hits.length > 0 ? hits : closestCenter(args);
};

/* One route card as a sortable item. useSortable must run in a component of
 * its own since it is a hook, so this holds the drag wiring the document map
 * cannot: the grip becomes the drag activator, and the wrapper carries the
 * transform dnd-kit uses to slide siblings apart while a card is in flight.
 */
function SortableRoute(props: {
  card: RouteCardView;
  track: RouteTrack;
  selected: boolean;
  on_select: (id: string) => void;
  on_hover: (point: Coord | null) => void;
  on_change: (title: string, notes: string) => void;
  on_remove: (id: string) => void;
}) {
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: props.card.id });
  /* Translate only, never the scaleX/scaleY dnd-kit also packs into the
   * transform: with folded and expanded cards differing in height, scaling
   * would squash the lifted card to the size of whichever card it hovers.
   * Vertical only, so a drag cannot scroll the panel sideways.
   */
  const style = {
    transform: CSS.Translate.toString(transform && { ...transform, x: 0 }),
    transition,
  };
  return (
    <div
      ref={setNodeRef}
      id={props.card.id}
      style={style}
      className={mergeClasses("doc-route", isDragging && "dragging")}
      onClick={() => props.on_select(props.card.id)}
      onFocus={() => props.on_select(props.card.id)}
    >
      <RouteCard
        id={props.card.id}
        title={props.card.title}
        notes={props.card.notes}
        stats={props.card.stats}
        track={props.track.points}
        color={props.track.color}
        selected={props.selected}
        route_loading={props.card.route_loading}
        on_change={props.on_change}
        on_remove={props.on_remove}
        on_hover={props.on_hover}
        grip_ref={setActivatorNodeRef}
        grip_props={{ ...attributes, ...listeners } as
          ButtonHTMLAttributes<HTMLButtonElement>}
      />
    </div>
  );
}

export function Doc(props: {
  on_title_change: (title: string) => void;
}) {
  const { t } = useTranslation();
  const styles = useStyles();
  const [cards, set_cards] = useState<CardView[]>([]);
  const [tracks, set_tracks] = useState<RouteTracks>({});
  const [selected, set_selected] = useState<string | null>(null);
  const map = useRef<RouteMapApi>(null);

  /* A small distance gate lets a plain tap on the grip fall through as a
   * click, so a drag only starts once the pointer or finger actually moves.
   * The keyboard sensor makes the grip reorder with the arrow keys too.
   */
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    }),
  );

  /* Built once: the state setters it closes over never change identity, so
   * the backend always reaches the live document through the same object.
   */
  const doc = useMemo<DocApi>(() => ({
    clear() {
      set_cards([]);
      set_tracks({});
      set_selected(null);
      map.current?.set_hover(null);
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
    add_route_card(id, title, notes, track, stats) {
      set_cards((all) => [
        ...all,
        { id, kind: "route", title, notes, stats, route_loading: false },
      ]);
      set_tracks((all) => ({
        ...all, [id]: { color: pick_color(all), points: track },
      }));
    },
    set_route_loading(id, loading) {
      set_cards((all) => all.map((card) =>
        card.id === id && card.kind === "route"
          ? { ...card, route_loading: loading }
          : card
      ));
    },
    remove_card(id) {
      set_cards((all) => all.filter((card) => card.id !== id));
      set_tracks((all) => {
        const { [id]: _removed, ...rest } = all;
        return rest;
      });
      /* A chart removed under the cursor never reports it leaving. */
      map.current?.set_hover(null);
    },
    move_card(id, after_id) {
      set_cards((all) => {
        const moving = all.find((card) => card.id === id);
        if (moving === undefined || moving.kind !== "route")
          return all;
        const rest = all.filter((card) => card.id !== id);
        if (after_id === null) {
          const at = rest.findIndex((card) => card.kind === "route");
          const cut = at === -1 ? rest.length : at;
          return [...rest.slice(0, cut), moving, ...rest.slice(cut)];
        }
        const at = rest.findIndex((card) => card.id === after_id);
        if (at === -1)
          return all;
        return [...rest.slice(0, at + 1), moving, ...rest.slice(at + 1)];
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

  /* Kept stable, because the map repaints when it changes. */
  const select_on_map = useCallback((id: string): void => {
    set_selected(id);
    document.getElementById(id)?.scrollIntoView({ block: "nearest" });
  }, []);

  const route_ids = cards
    .filter((card) => card.kind === "route")
    .map((card) => card.id);

  /* Reorder on drop, then translate the sortable's new neighbour list back
   * into the backend's after_id contract: the id the card now trails, or
   * null when it leads the routes.
   */
  function on_drag_end(event: DragEndEvent): void {
    const { active, over } = event;
    if (over === null || active.id === over.id)
      return;
    const from = route_ids.indexOf(String(active.id));
    const to = route_ids.indexOf(String(over.id));
    if (from === -1 || to === -1)
      return;
    const ordered = arrayMove(route_ids, from, to);
    const at = ordered.indexOf(String(active.id));
    const after_id = at === 0 ? null : ordered[at - 1]!;
    doc.move_card(String(active.id), after_id);
    void api.move_route(String(active.id), after_id);
  }

  return (
    <main className="doc-content">
      <div className="doc-panel">
        <DndContext
          sensors={sensors}
          collisionDetection={track_pointer}
          onDragEnd={on_drag_end}
        >
          <div className="doc-stack">
            <SortableContext
              items={route_ids}
              strategy={verticalListSortingStrategy}
            >
              {cards.map((card) => {
                switch (card.kind) {
                  case "trip":
                    return (
                      <TripCard
                        key={card.id}
                        id={card.id}
                        title={card.title}
                        notes={card.notes}
                        on_change={(title, notes) =>
                          doc.set_trip_card(title, notes)}
                      />
                    );
                  case "route":
                    return (
                      <SortableRoute
                        key={card.id}
                        card={card}
                        track={tracks[card.id]!}
                        selected={card.id === selected}
                        on_select={set_selected}
                        on_hover={(point) => map.current?.set_hover(point)}
                        on_change={(title, notes) =>
                          doc.set_route_card(card.id, title, notes)}
                        on_remove={(id) => doc.remove_card(id)}
                      />
                    );
                  default:
                    return null;
                }
              })}
            </SortableContext>
            <Button
              className={styles.add_route}
              onClick={() => { void api.add_route(); }}
            >
              + {t("doc.add_route")}
            </Button>
          </div>
        </DndContext>
      </div>
      <RouteMap
        tracks={tracks}
        selected={selected}
        ref={map}
        on_select={select_on_map}
      />
    </main>
  );
}
