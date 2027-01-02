/* The trip map: a Leaflet map showing the routes of the trip, each in its own
 * color. Leaflet owns everything inside the host element, so the map is built
 * once the host has been laid out and driven imperatively after that.
 *
 * Properties:
 *   - tracks: The routes to draw, by route id.
 *   - selected: Id of the route to draw thicker and on top, or null.
 *   - pois: The points of interest to draw.
 *   - pois_shown: Whether any points of interest are to show. While none are,
 *     there is no area to report.
 *   - pois_failed: Whether those of the area the map is at could not be loaded.
 *   - markers: The markers of the user to draw.
 *   - opened: The point or marker whose details are open, if any. Its marker is
 *     filled.
 *   - drawing: The route being drawn, null while there is none. Until it is
 *     done every click adds a point to it.
 *   - drawing_color: The color to draw it in.
 *   - toolbar: What to show over the map at its top edge, if anything.
 *   - filter: The button that filters the points, shown with the others.
 *   - children: The details to show next to that marker, if they go there.
 *   - ref: Receives the handle that moves the hover dot and the view.
 *   - on_select: Reports the route whose line was clicked.
 *   - on_hover: Reports the index of the selected route's point nearest to the
 *     mouse while it is on that route's line, null once it has left.
 *   - on_open: Reports the key of the point or marker that was clicked, null to
 *     close the details.
 *   - on_add: Reports the place where the user wants a new marker.
 *   - on_start: Reports the place where the user wants to start a new route.
 *   - on_pick: Reports the place of a click anywhere on the map, where markers
 *     and points only show their names then. Null while clicks are for them.
 *   - on_view: Reports the area to show all points of interest of, each time
 *     the map has moved. Null once it is too far out for that or none are to
 *     show. Retry is set if the user asks for them again after they could not
 *     be loaded.
 *   - on_move: Reports the place the opened marker was dragged to.
 *
 * State:
 *   - ctl: The Leaflet handles, null until the host has a size.
 *   - card: The element Leaflet places on the map, which the details are
 *     rendered into.
 *   - pointer: Where the mouse was last over the map while drawing.
 *   - has_area: Whether the last report was of an area, not of none.
 *   - drew: Whether a route was being drawn at the last paint. A route that is
 *     added then is the one that was drawn, which is in view already.
 *   - tiles_failed: Whether the message about missing tiles is shown.
 *   - menu: The place the user right-clicked or held a finger on, null while
 *     its menu is closed.
 */
import {
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type Ref,
} from "react";
import { createPortal } from "react-dom";
import {
  Button,
  Menu,
  MenuItem,
  MenuList,
  MenuPopover,
  MessageBar,
  MessageBarActions,
  MessageBarBody,
} from "@fluentui/react-components";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import * as leaflet from "leaflet";
import "leaflet/dist/leaflet.css";
import type { Drawing } from "./draw-bar";
import { scale_of } from "./i18n";
import { icon } from "./icon";
import { PIN_HEIGHT, draw_markers, type MarkerView } from "./markers";
import { draw_pois, type MapPoi, type RoutePoi } from "./poi";
import "./route-map.css";

/* Base maps for the layer switcher; the first entry is the default. Every
 * layer shares MAX_ZOOM and declares its own native zoom, so Leaflet upscale
 * instead of blanking out when a provider runs out of levels. The switcher
 * name and attribution live in the catalog under route_map.layer.<id> and
 * route_map.attribution.<id>, so both follow a language switch.
 */
const MAP_LAYERS = [
  {
    id: "opentopo",
    url: "https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png",
    native_zoom: 17,
  },
  {
    id: "osm",
    url: "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
    native_zoom: 19,
  },
  {
    id: "cyclosm",
    url:
      "https://{s}.tile-cyclosm.openstreetmap.fr/cyclosm/" +
      "{z}/{x}/{y}.png",
    native_zoom: 20,
  },
  {
    id: "satellite",
    url:
      "https://server.arcgisonline.com/ArcGIS/rest/services/" +
      "World_Imagery/MapServer/tile/{z}/{y}/{x}",
    native_zoom: 19,
  },
];
/* Close enough to tell apart places a few meters from each other. */
const MAX_ZOOM = 21;
/* Close enough to see what is around a place. */
const PLACE_ZOOM = 16;
/* The farthest out all points of interest show, not only those near a route.
 * Farther out they would cover the trails, and each level is four times as much
 * to load.
 */
const AREA_ZOOM = 14;

/* Route colors by name, in the order routes get them. The base maps look the
 * same in both themes, so what is drawn over them does not follow the theme
 * either.
 */
export const ROUTE_COLORS = {
  blue: "#0b5cad",
  red: "#b3261e",
  purple: "#6b3fa0",
  brown: "#9a5b00",
  teal: "#00696b",
  gray: "#3f3f3f",
  pink: "#c2186b",
  green: "#2f7d32",
  orange: "#d9480f",
  sky: "#0082c4",
};

const LINE_WEIGHT = 4;
const SELECTED_WEIGHT = 7;
const CASING_WEIGHT = 4;    /* added to the weight of the line it outlines */
const HOVER_WEIGHT = 28;    /* how wide the selected line is to the mouse */
const NOT_PICKED_DASH = "8 10";
const END_RADIUS = 4;
const HOVER_RADIUS = 6;
const MARKER_WEIGHT = 2;
const DRAWING_DASH = "2 9"; /* from the line to where it goes next */
const SCALE_WIDTH = 120;    /* the longest the scale bar gets */

export interface Coord {
  lat: number;
  long: number;
}

export interface Area {
  south: number;
  west: number;
  north: number;
  east: number;
}

export interface TrackPoint extends Coord {
  elev_m: number;
  slope: number;
  dist_m: number;   /* distance from route start, meters */
  dur_s: number;    /* estimated time from route start, seconds */
}

/* What the map opens the details of: a point of interest or a marker. */
export interface MapPlace extends Coord {
  key: string;
}

/* One route as the map draws it. */
export interface RouteTrack {
  color: string;
  auto_color: string;   /* what it is drawn in unless the user picks another */
  points: TrackPoint[];
  hidden: boolean;  /* left out of the map and of the trip total */
  picked: boolean;  /* false for an alternative the user does not take */
  pois: RoutePoi[]; /* points of interest near it, empty until loaded */
}

export type RouteTracks = Record<string, RouteTrack>;

export interface RouteMapApi {
  /* Move the dot that marks a spot on the selected route, null to hide it. It
   * is a call rather than a property because the cursor moves many times a
   * second, and a render of the document each time makes the dot lag behind.
   */
  set_hover(point: Coord | null): void;
  /* Show a route as large as it fits, or a single place close up. */
  zoom_to(points: Coord[]): void;
}

/* One base map: its spec, the Leaflet layer, the attribution currently
 * registered on the map, kept so a language switch can swap it out, and the
 * call that requests its missing tiles again.
 */
interface MapTile {
  spec: (typeof MAP_LAYERS)[number];
  layer: leaflet.TileLayer;
  attribution: string;
  load_missing: () => void;
}

/* The live map, built together on mount and torn down together. */
interface MapCtl {
  map: leaflet.Map;
  routes: leaflet.FeatureGroup;   /* the trip's lines and end dots */
  known: Set<string>;             /* ids of the routes shown so far */
  pois: leaflet.LayerGroup;       /* the points of interest */
  markers: leaflet.LayerGroup;    /* the markers of the user */
  drawing: leaflet.LayerGroup;    /* the route being drawn */
  hover: leaflet.LayerGroup;      /* the dot at the hovered spot */
  layers: leaflet.Control.Layers; /* the base-map switcher */
  filter: HTMLElement;            /* the box for the filter button */
  fit: HTMLAnchorElement;         /* the button showing the whole trip */
  scale: HTMLElement;             /* the scale bar, labeled with its length */
  message: HTMLElement;           /* the box for a message over the map */
  tiles: MapTile[];
}

function to_coords(point: Coord): leaflet.LatLngTuple {
  return [point.lat, point.long];
}

function fit_bounds(
  map: leaflet.Map, bounds: leaflet.LatLngBounds, maxZoom = MAX_ZOOM,
): void {
  if (bounds.isValid())
    map.fitBounds(bounds, { animate: false, padding: [40, 40], maxZoom });
}

/* Whether any part of a line shows, also one between two of its points. */
function in_view(map: leaflet.Map, points: Coord[]): boolean {
  const bounds = map.getPixelBounds();
  const line = points.map((point) => map.project(to_coords(point)));
  return line.some((end, i) =>
    leaflet.LineUtil.clipSegment(line[i - 1] ?? end, end, bounds) !== false
  );
}

/* Reports whether tiles of a base map are missing. One missing tile does not
 * count, since servers have gaps. Returns the call that requests the missing
 * tiles again, which Leaflet never does while they stay in view.
 */
function watch_tiles(
  layer: leaflet.TileLayer, on_failed: (failed: boolean) => void,
): () => void {
  const pending = new Set<HTMLImageElement>();
  const missing = new Set<HTMLImageElement>();
  let any_error = false;    /* since the last time nothing was pending */

  function load_missing(): void {
    const tiles = [...missing];
    missing.clear();
    for (const tile of tiles) {
      pending.add(tile);
      tile.src = tile.src;  /* makes the browser request it again */
    }
  }

  /* Failures show at once, but only a finished load takes the message down. */
  function update(): void {
    if (missing.size > 1)
      on_failed(true);
    else if (pending.size === 0)
      on_failed(false);
    if (pending.size === 0)
      any_error = false;
  }

  function forget({ tile }: leaflet.TileEvent): void {
    pending.delete(tile);
    missing.delete(tile);
    update();
  }

  layer.on("tileloadstart", ({ tile }) => { pending.add(tile); });
  layer.on("tileerror", ({ tile }) => {
    pending.delete(tile);
    missing.add(tile);
    any_error = true;
    update();
  });
  layer.on("tileload", ({ tile }) => {
    pending.delete(tile);
    /* The server works again, so fill the gaps from when it did not. */
    if (pending.size === 0 && !any_error)
      load_missing();
    update();
  });
  layer.on("tileunload", forget);
  layer.on("tileabort", forget);
  return load_missing;
}

function create_map(
  host: HTMLDivElement, on_tiles_failed: (failed: boolean) => void,
): MapCtl {
  const map = leaflet.map(host, {
    zoomControl: false,
    doubleClickZoom: false,
    keyboard: false,
  });
  map.setView([20, 0], 2);
  /* Over the routes, which fade while another one is drawn. */
  map.createPane("drawing").style.zIndex = "450";

  /* Names and attributions come from the catalog, so build the tiles bare
   * here and let apply_locale fill the switcher and attribution control.
   */
  const tiles: MapTile[] = MAP_LAYERS.map((spec, index) => {
    const layer = leaflet.tileLayer(spec.url, {
      maxZoom: MAX_ZOOM,
      maxNativeZoom: spec.native_zoom,
    });
    const load_missing = watch_tiles(layer, on_tiles_failed);
    if (index === 0)
      layer.addTo(map);
    return { spec, layer, attribution: "", load_missing };
  });
  const routes = leaflet.featureGroup().addTo(map);
  const layers = leaflet.control.layers().addTo(map);

  const filter = leaflet.DomUtil.create("div", "leaflet-bar");
  leaflet.DomEvent.disableClickPropagation(filter);
  const filter_control = new leaflet.Control({ position: "topright" });
  filter_control.onAdd = () => filter;
  filter_control.addTo(map);

  const fit_bar = leaflet.DomUtil.create("div", "leaflet-bar");
  const fit = leaflet.DomUtil.create("a", "route-map-btn", fit_bar);
  fit.href = "#";
  fit.setAttribute("role", "button");
  fit.innerHTML =
    '<svg width="18" height="18" aria-hidden="true">' +
    '<use href="icons/fit.svg#icon" /></svg>';
  leaflet.DomEvent.disableClickPropagation(fit_bar);
  leaflet.DomEvent.on(fit, "click", (event) => {
    leaflet.DomEvent.preventDefault(event);
    fit_bounds(map, routes.getBounds());
  });
  const fit_control = new leaflet.Control({ position: "topright" });
  fit_control.onAdd = () => fit_bar;
  fit_control.addTo(map);

  leaflet.control.zoom({ position: "topright" }).addTo(map);
  map.attributionControl.setPrefix(false);

  /* Stacked on the attribution, which takes the whole width of a small map. */
  const scale_box = leaflet.DomUtil.create("div", "route-map-scale");
  const scale = leaflet.DomUtil.create("div", "", scale_box);
  const scale_control = new leaflet.Control({ position: "bottomright" });
  scale_control.onAdd = () => scale_box;
  scale_control.addTo(map);

  const message = leaflet.DomUtil.create("div", "route-map-message", host);
  leaflet.DomEvent.disableClickPropagation(message);
  /* A button that takes its message away is not found in it any more, and
   * Leaflet would take the click for one on the map.
   */
  leaflet.DomEvent.on(message, "click", leaflet.DomEvent.stopPropagation);

  /* Keep the map and its controls out of the Tab order. */
  map.getContainer()
    .querySelectorAll("a, input")
    .forEach((node) => { (node as HTMLElement).tabIndex = -1; });

  return {
    map,
    routes,
    known: new Set(),
    pois: leaflet.layerGroup().addTo(map),
    markers: leaflet.layerGroup().addTo(map),
    drawing: leaflet.layerGroup().addTo(map),
    hover: leaflet.layerGroup().addTo(map),
    layers,
    filter,
    fit,
    scale,
    message,
    tiles,
  };
}

/* Names the fit button, the switcher entries and their attributions. The
 * switcher is rebuilt in order so a language switch keeps the layers stable,
 * and the visible layer's attribution is swapped in place; Leaflet handles
 * the rest as the user toggles layers, reading the updated layer options.
 *
 * Every layer credits OpenStreetMap, even one without its data: the trails and
 * the points of interest over it come from there. The servers of both ask for
 * the link to report errors in the map.
 */
function apply_locale(ctl: MapCtl, t: TFunction): void {
  ctl.fit.title = t("route_map.fit");
  ctl.fit.setAttribute("aria-label", ctl.fit.title);
  const osm_link = (page: string, label: string) =>
    `<a href="https://www.openstreetmap.org/${page}" target="_blank" ` +
    `rel="noreferrer">${label}</a>`;
  const osm = osm_link("copyright", "OpenStreetMap");
  const fix = osm_link("fixthemap", t("route_map.attribution.fix"));
  for (const tile of ctl.tiles)
    ctl.layers.removeLayer(tile.layer);
  for (const tile of ctl.tiles) {
    const label = t(`route_map.layer.${tile.spec.id}`);
    const credits = t(`route_map.attribution.${tile.spec.id}`, { osm });
    const attribution = `${credits} | ${fix}`;
    ctl.layers.addBaseLayer(tile.layer, label);
    if (ctl.map.hasLayer(tile.layer)) {
      if (tile.attribution !== "")
        ctl.map.attributionControl.removeAttribution(tile.attribution);
      ctl.map.attributionControl.addAttribution(attribution);
    }
    tile.layer.options.attribution = attribution;
    tile.attribution = attribution;
  }
}

/* Fits the scale bar to the middle of the map. The scale differs from north to
 * south, so it changes as the map moves, not only with the zoom.
 */
function draw_scale({ map, scale }: MapCtl): void {
  const y = map.getSize().y / 2;
  const { label, part } = scale_of(map.distance(
    map.containerPointToLatLng([0, y]),
    map.containerPointToLatLng([SCALE_WIDTH, y]),
  ));
  scale.textContent = label;
  scale.style.width = `${Math.round(SCALE_WIDTH * part)}px`;
}

/* The index of the track point nearest to a place on the line. It is an end of
 * the nearest segment, since around a long segment the nearest of all points
 * can belong to another part of the route.
 */
function nearest_point(line: leaflet.Point[], at: leaflet.Point): number {
  let end = 1;
  let min = Infinity;
  for (let i = 1; i < line.length; i++) {
    const dist =
      leaflet.LineUtil.pointToSegmentDistance(at, line[i - 1]!, line[i]!);
    if (dist < min) {
      min = dist;
      end = i;
    }
  }
  return at.distanceTo(line[end - 1]!) < at.distanceTo(line[end]!)
    ? end - 1
    : end;
}

/* Draws the routes, the selected one last so it lies on top, and the
 * alternatives that are not picked first and dashed. The view only
 * moves when a route is added: hiding or removing one must not throw away the
 * user's pan and zoom, and neither must getting back one that was removed.
 * With keep_view it does not move at all.
 */
function paint(
  ctl: MapCtl,
  tracks: RouteTracks,
  selected: string | null,
  on_select: (id: string) => void,
  on_hover: (index: number | null) => void,
  keep_view: boolean,
): void {
  const all = Object.keys(tracks);
  const ids = all
    .filter((id) => !tracks[id]!.hidden)
    .sort((a, b) =>
      Number(a === selected) - Number(b === selected)
        || Number(tracks[a]!.picked) - Number(tracks[b]!.picked)
    );

  ctl.routes.clearLayers();
  for (const id of ids) {
    const { color, points, picked } = tracks[id]!;
    const weight = id === selected ? SELECTED_WEIGHT : LINE_WEIGHT;
    const line = points.map(to_coords);
    const drawn = leaflet.featureGroup([
      leaflet.polyline(line, {
        weight: weight + CASING_WEIGHT, color: "#fff", opacity: 1,
      }),
      leaflet.polyline(line, {
        weight, color, opacity: 1,
        dashArray: picked ? undefined : NOT_PICKED_DASH,
      }),
    ]).on("click", () => on_select(id)).addTo(ctl.routes);
    if (id !== selected)
      continue;

    /* An invisible wide line makes the route easy to hit. It lies under all
     * the others, so they can still be clicked where they come close.
     */
    leaflet.polyline(line, { weight: HOVER_WEIGHT, opacity: 0 })
      .addTo(drawn)
      .bringToBack();
    /* Projected once, at a fixed zoom, to keep up with the mouse. */
    const projected = line.map((coords) => ctl.map.project(coords, 0));
    /* The profile reports its own cursor back, or none if it is zoomed in
     * elsewhere, so the dot is placed after it.
     */
    drawn.on("mousemove", (event) => {
      const index = nearest_point(
        projected, ctl.map.project(event.latlng, 0),
      );
      on_hover(index);
      put_hover(ctl, points[index]!);
    }).on("mouseout", () => {
      on_hover(null);
      put_hover(ctl, null);
    });
  }

  /* The end dots go over every line, since routes tend to meet there. */
  for (const id of ids) {
    const { points } = tracks[id]!;
    for (const point of [points[0], points[points.length - 1]]) {
      if (point === undefined)
        continue;
      leaflet.circleMarker(to_coords(point), {
        radius: END_RADIUS, weight: MARKER_WEIGHT, color: "#242424",
        fillColor: "#fff", fillOpacity: 1, interactive: false,
      }).addTo(ctl.routes);
    }
  }

  const added = all.some((id) => !ctl.known.has(id));
  if (all.length === 0)
    ctl.known.clear();
  for (const id of all)
    ctl.known.add(id);
  if (added && !keep_view)
    fit_bounds(ctl.map, ctl.routes.getBounds());
}

/* Draws the route being drawn, its points, and a dotted line on to those it
 * does not go through yet. Returns the call that takes the dotted line to
 * where the next point would be, null to leave it out.
 */
function draw_drawing(
  ctl: MapCtl, drawing: Drawing, color: string,
): (at: Coord | null) => void {
  const { track, points, pending } = drawing;
  const add = (layer: leaflet.Path): void => { layer.addTo(ctl.drawing); };
  const base = { pane: "drawing", interactive: false };
  const dotted = { ...base, color, weight: 4, dashArray: DRAWING_DASH };
  ctl.drawing.clearLayers();

  const line = track.map(to_coords);
  add(leaflet.polyline(line, {
    ...base, weight: SELECTED_WEIGHT + CASING_WEIGHT, color: "#fff",
    opacity: 1,
  }));
  add(leaflet.polyline(line, {
    ...base, weight: SELECTED_WEIGHT, color, opacity: 1,
  }));
  const ends = [...points.slice(-1), ...pending].map(to_coords);
  add(leaflet.polyline(ends, dotted));
  const aim = leaflet.polyline([], { ...dotted, className: "drawing-aim" });
  add(aim);
  for (const point of points)
    add(leaflet.circleMarker(to_coords(point), {
      ...base, radius: HOVER_RADIUS, weight: 3, color,
      fillColor: point === points.at(-1) ? color : "#fff", fillOpacity: 1,
    }));
  for (const point of pending)
    add(leaflet.circleMarker(to_coords(point), {
      ...base, radius: HOVER_RADIUS, weight: 3, color,
      fillColor: "#fff", fillOpacity: 1,
      className: drawing.failed ? "drawing-failed" : "drawing-pending",
    }));

  const end = ends.at(-1);
  return (at) => {
    aim.setLatLngs(
      at === null || end === undefined ? [] : [end, to_coords(at)],
    );
  };
}

function put_hover(ctl: MapCtl, point: Coord | null): void {
  ctl.hover.clearLayers();
  if (point === null)
    return;
  leaflet.circleMarker(to_coords(point), {
    radius: HOVER_RADIUS, weight: MARKER_WEIGHT, color: "#fff",
    fillColor: "#ff8c00", fillOpacity: 1, interactive: false,
    pane: "drawing",
  }).addTo(ctl.hover);
}

/* The area whose points of interest all show, null if it is too large. */
function view_area(map: leaflet.Map): Area | null {
  if (map.getZoom() < AREA_ZOOM)
    return null;
  const bounds = map.wrapLatLngBounds(map.getBounds());
  return {
    south: bounds.getSouth(), west: bounds.getWest(),
    north: bounds.getNorth(), east: bounds.getEast(),
  };
}

export function RouteMap(props: {
  tracks: RouteTracks;
  selected: string | null;
  pois: MapPoi[];
  pois_shown: boolean;
  pois_failed: boolean;
  markers: MarkerView[];
  opened: MapPlace | undefined;
  drawing: Drawing | null;
  drawing_color: string;
  toolbar?: ReactNode;
  on_select: (id: string) => void;
  on_hover: (index: number | null) => void;
  on_open: (key: string | null) => void;
  on_add: (at: Coord) => void;
  on_start: (at: Coord) => void;
  on_pick: ((at: Coord) => void) | null;
  on_view: (area: Area | null, retry: boolean) => void;
  on_move: (at: Coord) => void;
  filter?: ReactNode;
  children?: ReactNode;
  ref?: Ref<RouteMapApi>;
}) {
  const { t, i18n } = useTranslation();
  const { tracks, selected, pois, markers, opened, drawing } = props;
  const { drawing_color, pois_shown } = props;
  const { on_select, on_hover, on_open, on_move, on_pick, on_view } = props;
  const is_drawing = drawing !== null;
  const is_picking = on_pick !== null;
  const host = useRef<HTMLDivElement>(null);
  const opened_at = useRef<Coord | undefined>(undefined);
  const popup = useRef<leaflet.Popup | null>(null);
  const pointer = useRef<Coord | null>(null);
  const has_area = useRef(false);
  const drew = useRef(false);
  const [ctl, set_ctl] = useState<MapCtl | null>(null);
  const [card] = useState(() => document.createElement("div"));
  const [tiles_failed, set_tiles_failed] = useState(false);
  const [menu, set_menu] =
    useState<Coord & { x: number; y: number } | null>(null);

  /* Leaflet cannot frame anything in a host without a size, so the map waits
   * for the first layout. After that it follows the host, which changes size
   * with the window and the assistant panel. A sheet that opens with the
   * details of a point must not push its marker out of view or under the
   * attribution, which takes the whole width of a small map.
   */
  useEffect(() => {
    const el = host.current;
    if (el === null)
      return;
    let created: MapCtl | null = null;
    const observer = new ResizeObserver(() => {
      if (el.clientWidth === 0 || el.clientHeight === 0)
        return;
      if (created === null) {
        created = create_map(el, set_tiles_failed);
        set_ctl(created);
      } else {
        const { map } = created;
        const at = opened_at.current && to_coords(opened_at.current);
        const in_view = at !== undefined && map.getBounds().contains(at);
        map.invalidateSize(false);
        if (in_view) {
          const covered = el.getBoundingClientRect().bottom
            - map.attributionControl.getContainer()!
              .getBoundingClientRect().top;
          map.panInside(at, {
            paddingTopLeft: [30, 30],
            paddingBottomRight: [30, 30 + covered],
            animate: false,
          });
        }
      }
    });
    observer.observe(el);
    return () => {
      observer.disconnect();
      created?.map.remove();
      set_ctl(null);
    };
  }, []);

  useEffect(() => {
    if (ctl !== null)
      apply_locale(ctl, t);
  }, [ctl, i18n.language, t]);

  /* Every locale push brings a new scale_of. */
  useEffect(() => {
    if (ctl === null)
      return;
    const draw = (): void => draw_scale(ctl);
    draw();
    ctl.map.on("move", draw);
    return () => { ctl.map.off("move", draw); };
  }, [ctl, scale_of]);

  useEffect(() => {
    if (ctl !== null)
      paint(
        ctl, tracks, selected, on_select, on_hover, is_drawing || drew.current,
      );
  }, [ctl, tracks, selected, on_select, on_hover]);
  useEffect(() => { drew.current = is_drawing; }, [is_drawing]);

  /* A route selected in the list can be anywhere. */
  useEffect(() => {
    const track = tracks[selected ?? ""];
    if (ctl === null || track === undefined || track.hidden)
      return;
    if (!in_view(ctl.map, track.points))
      fit_bounds(ctl.map, leaflet.latLngBounds(track.points.map(to_coords)));
  }, [ctl, selected]);

  useEffect(() => {
    if (ctl === null)
      return;
    const report = (): void => {
      const area = pois_shown ? view_area(ctl.map) : null;
      if (area !== null || has_area.current)
        on_view(area, false);
      has_area.current = area !== null;
    };
    report();
    ctl.map.on("moveend", report);
    return () => { ctl.map.off("moveend", report); };
  }, [ctl, pois_shown, on_view]);

  useEffect(() => {
    if (ctl === null || drawing === null)
      return;
    const aim = draw_drawing(ctl, drawing, drawing_color);
    aim(pointer.current);
    const follow = ({ latlng }: leaflet.LeafletMouseEvent): void => {
      pointer.current = { lat: latlng.lat, long: latlng.lng };
      aim(pointer.current);
    };
    const leave = (): void => {
      pointer.current = null;
      aim(null);
    };
    ctl.map.on("mousemove", follow).on("mouseout", leave);
    return () => {
      ctl.map.off("mousemove", follow).off("mouseout", leave);
      ctl.drawing.clearLayers();
    };
  }, [ctl, drawing, drawing_color]);

  /* The style of this class lets clicks through to the map wherever they are.
   * The second click of a double click is not another point.
   */
  useEffect(() => {
    if (ctl === null || on_pick === null)
      return;
    const { map } = ctl;
    const pick = (event: leaflet.LeafletMouseEvent): void => {
      const { lat, lng } = event.latlng.wrap();
      if (event.originalEvent.detail < 2)
        on_pick({ lat, long: lng });
    };
    map.getContainer().classList.add("picking");
    map.on("click", pick);
    return () => {
      map.getContainer().classList.remove("picking");
      map.off("click", pick);
    };
  }, [ctl, on_pick]);

  useEffect(() => {
    ctl?.map.getContainer().classList.toggle("drawing", is_drawing);
  }, [ctl, is_drawing]);

  /* A route to extend may end out of view. */
  useEffect(() => {
    const end = drawing?.points.at(-1);
    if (ctl !== null && end && !ctl.map.getBounds().contains(to_coords(end)))
      ctl.map.panTo(to_coords(end));
  }, [ctl, is_drawing]);

  const opened_key = opened?.key ?? null;
  useEffect(() => {
    if (ctl === null)
      return;
    return draw_pois(
      ctl.map, ctl.pois, pois, selected, opened_key,
      is_picking ? null : on_open, t,
    );
  }, [ctl, pois, selected, opened_key, is_picking, on_open, t]);

  useEffect(() => {
    if (ctl !== null)
      draw_markers(
        ctl.markers, markers, opened_key, is_picking ? null : on_open, on_move,
      );
  }, [ctl, markers, opened_key, is_picking, on_open, on_move]);

  useEffect(() => {
    if (ctl === null || is_picking)
      return;
    const open_menu = (event: leaflet.LeafletMouseEvent): void => {
      const { lat, lng } = event.latlng.wrap();
      const { clientX: x, clientY: y } = event.originalEvent;
      set_menu({ lat, long: lng, x, y });
    };
    ctl.map.on("contextmenu", open_menu);
    return () => { ctl.map.off("contextmenu", open_menu); };
  }, [ctl, is_picking]);

  /* The place itself, since a finger covers it and the menu is beside it. */
  useEffect(() => {
    if (ctl === null || menu === null)
      return;
    const dot = leaflet.circleMarker(to_coords(menu), {
      radius: HOVER_RADIUS, weight: MARKER_WEIGHT, color: "#fff",
      fillColor: "#0f6cbd", fillOpacity: 1, interactive: false,
    }).addTo(ctl.map);
    return () => { dot.remove(); };
  }, [ctl, menu]);

  const menu_target = useMemo(() => menu && {
    getBoundingClientRect: () => new DOMRect(menu.x, menu.y, 0, 0),
  }, [menu]);

  const has_card = Boolean(props.children);
  const lat = opened?.lat;
  const long = opened?.long;
  const is_marker = markers.some(({ id }) => id === opened_key);
  useEffect(() => { opened_at.current = opened; }, [opened]);

  /* A marker opened in the list can be anywhere. The details over the map bring
   * it into view, those in the panel do not.
   */
  useEffect(() => {
    if (ctl === null || has_card || lat === undefined || long === undefined)
      return;
    if (!ctl.map.getBounds().contains([lat, long]))
      ctl.map.panTo([lat, long]);
  }, [ctl, has_card, opened_key]);

  useEffect(() => {
    if (ctl === null || !has_card || lat === undefined || long === undefined)
      return;
    /* Clear of the marker, and both of the map controls when it pans. */
    const above = is_marker ? PIN_HEIGHT : 14;
    const shown = leaflet.popup({
      className: "route-map-card",
      closeButton: false,
      minWidth: 264,
      maxWidth: 264,
      offset: [0, -above],
      autoPanPaddingTopLeft: [12, 12],
      autoPanPaddingBottomRight: [56, 48 + above],
    }).setLatLng([lat, long]).setContent(card).openOn(ctl.map);
    const close = (): void => on_open(null);
    shown.on("remove", close);
    popup.current = shown;
    return () => {
      popup.current = null;
      shown.off("remove", close);
      shown.remove();
    };
  }, [ctl, card, has_card, opened_key, is_marker, lat, long, on_open]);

  useImperativeHandle(props.ref, () => ({
    set_hover(point) {
      if (ctl !== null)
        put_hover(ctl, point);
    },
    zoom_to(points) {
      if (ctl !== null)
        fit_bounds(
          ctl.map, leaflet.latLngBounds(points.map(to_coords)),
          Math.max(PLACE_ZOOM, ctl.map.getZoom()),
        );
      /* A place in the middle of a low map leaves no room for its details. */
      if (points.length === 1)
        popup.current?.update();
    },
  }), [ctl]);

  function retry_tiles(): void {
    set_tiles_failed(false);
    for (const tile of ctl!.tiles)
      tile.load_missing();
  }

  return (
    <>
      <div ref={host} className="route-map" />
      {ctl !== null && createPortal(
        <>
          {props.toolbar}
          {tiles_failed && (
            <MessageBar intent="warning">
              <MessageBarBody>{t("route_map.tiles_failed")}</MessageBarBody>
              <MessageBarActions>
                <Button onClick={retry_tiles}>{t("route_map.retry")}</Button>
              </MessageBarActions>
            </MessageBar>
          )}
          {props.pois_failed && !tiles_failed && (
            <MessageBar intent="warning">
              <MessageBarBody>{t("route_map.pois_failed")}</MessageBarBody>
              <MessageBarActions>
                <Button onClick={() => on_view(view_area(ctl.map), true)}>
                  {t("route_map.retry")}
                </Button>
              </MessageBarActions>
            </MessageBar>
          )}
        </>,
        ctl.message,
      )}
      {ctl !== null && createPortal(props.filter, ctl.filter)}
      {createPortal(props.children, card)}
      {menu !== null && (
        <Menu
          open
          onOpenChange={(_event, { open }) => {
            if (!open)
              set_menu(null);
          }}
          positioning={{
            position: "below", align: "start", offset: 8, target: menu_target,
          }}
        >
          <MenuPopover>
            <MenuList>
              <MenuItem
                icon={icon("pin")}
                onClick={() => props.on_add({ lat: menu.lat, long: menu.long })}
              >
                {t("marker.add_here")}
              </MenuItem>
              <MenuItem
                icon={icon("draw")}
                onClick={() =>
                  props.on_start({ lat: menu.lat, long: menu.long })}
              >
                {t("draw.start_here")}
              </MenuItem>
            </MenuList>
          </MenuPopover>
        </Menu>
      )}
    </>
  );
}
