/* The places the user marked on the map: what kinds there are, where the routes
 * pass them, and how the map draws them.
 */
import * as leaflet from "leaflet";
import type { TFunction } from "i18next";
import { dist_str } from "./i18n";
import { place_label, put_marker } from "./poi";
import type { Coord } from "./route-map";
import "./markers.css";

/* A marker as the backend stores it. */
export interface Marker extends Coord {
  id: string;
  kind: string;
  name: string;     /* may be empty, the kind is shown then */
  notes: string;
}

/* The place where a route passes a marker. */
export interface MarkerPass {
  route_id: string;
  dist_m: number;   /* distance from route start, meters */
  off_m: number;    /* distance from the marker, meters */
  elev_m: number;
}

/* A marker as the list and the map show it. */
export interface MarkerView extends Marker {
  title: string;
  place: string;    /* where it is along a route */
}

/* Each has a name in the catalog under marker.kind.<id>. The ids are saved in
 * trip files.
 */
export const MARKER_KINDS = [
  { id: "camp", icon: "poi-campsite" },
  { id: "food", icon: "marker-food" },
  { id: "water", icon: "poi-water" },
  { id: "meeting", icon: "marker-meeting" },
  { id: "warning", icon: "marker-warning" },
  { id: "other", icon: "marker-other" },
];

/* The entry of the map filter that shows the markers, next to the groups of
 * points of interest. Saved in trip files too.
 */
export const MARKERS_GROUP = "markers";

/* A file may come from a newer version with other kinds. */
export function kind_of(marker: Marker): (typeof MARKER_KINDS)[number] {
  return MARKER_KINDS.find(({ id }) => id === marker.kind)
    ?? MARKER_KINDS[MARKER_KINDS.length - 1]!;
}

export function marker_title(marker: Marker, t: TFunction): string {
  return marker.name.trim() || t(`marker.kind.${kind_of(marker).id}`);
}

/* The passes of the first of the routes that passes the marker at all. */
export function first_passes(
  passes: MarkerPass[], route_ids: string[],
): MarkerPass[] {
  const id = route_ids.find((route_id) =>
    passes.some((pass) => pass.route_id === route_id)
  );
  return passes.filter((pass) => pass.route_id === id);
}

/* How far into a route the marker is, once for each time it is passed. The
 * passes are all of the same route.
 */
export function place_str(
  passes: MarkerPass[],
  route_title: (id: string) => string,
  t: TFunction,
  lang: string,
): string {
  if (passes.length === 0)
    return t("marker.off_routes");
  const dist = new Intl.ListFormat(lang)
    .format(passes.map(({ dist_m }) => dist_str(dist_m)));
  return t("poi.along_route", {
    dist, route: route_title(passes[0]!.route_id),
  });
}

const PIN_WIDTH = 34;
export const PIN_HEIGHT = 42;
const PIN =
  "M17 41C17 41 2 27.5 2 17a15 15 0 0 1 30 0C32 27.5 17 41 17 41z";

/* Draws the markers in place of those in the layer, over all points of
 * interest. The one that can be moved is the opened one while on_move is set.
 * Without on_open they only show their names.
 */
export function draw_markers(
  layer: leaflet.LayerGroup,
  markers: MarkerView[],
  opened: string | null,
  on_open: ((key: string | null) => void) | null,
  on_move: ((at: Coord) => void) | null,
): void {
  layer.clearLayers();
  for (const view of markers) {
    const is_opened = view.id === opened;
    const marker = put_marker(layer, view, {
      className: is_opened ? "marker-mark opened" : "marker-mark",
      html:
        `<svg viewBox="0 0 ${PIN_WIDTH} ${PIN_HEIGHT}" aria-hidden="true">` +
        `<path d="${PIN}" /></svg>` +
        '<svg width="16" height="16" aria-hidden="true">' +
        `<use href="icons/${kind_of(view).icon}.svg#icon" /></svg>`,
      iconSize: [PIN_WIDTH, PIN_HEIGHT],
      iconAnchor: [PIN_WIDTH / 2, PIN_HEIGHT - 1],
    }, is_opened ? 4000 : 3000, view.title, on_open !== null);
    /* Without a listener a right click would offer to add a marker here. */
    marker.on("contextmenu", () => {});
    if (!is_opened || on_move === null) {
      if (on_open !== null)
        marker.on("click", () => on_open(is_opened ? null : view.id));
      if (!is_opened)
        marker.bindTooltip(() => place_label(view.title, view.place), {
          className: "poi-label", direction: "top", offset: [0, -PIN_HEIGHT],
          opacity: 1,
        });
      continue;
    }

    /* A click that did not become a drag must not close the form. */
    marker.on("preclick", leaflet.DomEvent.stopPropagation);
    marker.dragging!.enable();
    const box = marker.getElement()!.closest(".route-map")!;
    marker.on("dragstart", () => box.classList.add("moving-marker"));
    marker.on("dragend", () => {
      box.classList.remove("moving-marker");
      /* The move draws the markers again. The click that ends the drag comes
       * right after this and has to find the same marker, or it goes to the map
       * and closes the form.
       */
      const { lat, lng } = marker.getLatLng().wrap();
      setTimeout(() => on_move({ lat, long: lng }));
    });
  }
}
