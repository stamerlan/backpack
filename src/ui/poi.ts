/* Points of interest: what kind of place each one is, and how the map draws
 * them. Names and other tags come from OpenStreetMap, where anyone can edit
 * them, so they are only ever inserted as text.
 */
import * as leaflet from "leaflet";
import type { TFunction } from "i18next";
import { dist_str, elev_str } from "./i18n";
import type { Coord, RouteTracks } from "./route-map";
import "./poi.css";

/* A point of interest as the backend sends it. */
export interface Poi extends Coord {
  osm_type: "n" | "w" | "r";
  osm_id: number;
  osm_tags: Record<string, string>;
}

/* One that is near a route. */
export interface RoutePoi extends Poi {
  dist_m: number;   /* distance from route start to the nearest point, meters */
  off_m: number;    /* distance from that point, meters */
}

/* What the user can show or hide on the map. Each has a name in the catalog
 * under poi.groups.<id>. The ids are saved in trip files.
 */
export const POI_GROUPS = [
  { id: "water", icon: "poi-water" },
  { id: "sleep", icon: "poi-hut" },
  { id: "nature", icon: "poi-peak" },
  { id: "sights", icon: "poi-historic" },
  { id: "services", icon: "poi-toilets" },
  { id: "parking", icon: "poi-parking" },
  { id: "other", icon: "poi-dot" },
] as const;

/* The kinds of places, from the first to the last to try: a hut that also has
 * drinking water is a hut. Each has a name in the catalog under poi.kind.<id>.
 */
const POI_KINDS = [
  { id: "hut", group: "sleep", icon: "poi-hut",
    test: ({ tourism }) =>
      tourism === "alpine_hut" || tourism === "wilderness_hut" },
  { id: "shelter", group: "sleep", icon: "poi-shelter",
    test: ({ amenity }) => amenity === "shelter" },
  { id: "campsite", group: "sleep", icon: "poi-campsite",
    test: ({ tourism }) => tourism === "camp_site" },
  { id: "spring", group: "water", icon: "poi-water",
    test: ({ natural }) => natural === "spring" },
  { id: "tap", group: "water", icon: "poi-water",
    test: ({ amenity }) => amenity === "drinking_water" },
  { id: "pass", group: "nature", icon: "poi-pass",
    test: ({ mountain_pass, natural }) =>
      mountain_pass === "yes" || natural === "saddle" },
  { id: "peak", group: "nature", icon: "poi-peak",
    test: ({ natural }) => natural === "peak" },
  { id: "viewpoint", group: "nature", icon: "poi-viewpoint",
    test: ({ tourism }) => tourism === "viewpoint" },
  { id: "historic", group: "sights", icon: "poi-historic",
    test: ({ historic }) => historic !== undefined },
  { id: "picnic", group: "services", icon: "poi-picnic",
    test: ({ tourism }) => tourism === "picnic_site" },
  { id: "toilets", group: "services", icon: "poi-toilets",
    test: ({ amenity }) => amenity === "toilets" },
  { id: "parking", group: "parking", icon: "poi-parking",
    test: ({ amenity }) => amenity === "parking" },
  { id: "cave", group: "nature", icon: "poi-dot",
    test: ({ natural }) => natural === "cave_entrance" },
  { id: "shower", group: "services", icon: "poi-dot",
    test: ({ amenity }) => amenity === "shower" },
  { id: "attraction", group: "sights", icon: "poi-dot",
    test: ({ tourism }) => tourism === "attraction" },
  { id: "other", group: "other", icon: "poi-dot", test: () => true },
] satisfies {
  id: string;
  group: (typeof POI_GROUPS)[number]["id"];
  icon: string;
  test: (tags: Poi["osm_tags"]) => boolean;
}[];

type PoiKind = (typeof POI_KINDS)[number];

/* A point of interest on the map, with the route its distances are for if it is
 * near one.
 */
export type MapPoi =
  { key: string; kind: PoiKind }
    & ((RoutePoi & { route_id: string }) | (Poi & { route_id: null }));

/* What the map shows: the points near the visible routes and then the others in
 * the area it is at, each of them once. Those near an alternative that is not
 * picked show as near it while it is selected. One near several routes belongs
 * to the selected route if that is among them, or else to the first. Lakes and
 * ponds are left out, since the base map draws them already, and so are the
 * points of the groups that are not shown.
 */
export function list_pois(
  tracks: RouteTracks, selected: string | null, shown: string[], area: Poi[],
): MapPoi[] {
  const pois = new Map<string, MapPoi>();
  const near = Object.entries(tracks)
    .filter(([route_id, { hidden, picked }]) =>
      !hidden && (picked || route_id === selected))
    .flatMap(([route_id, track]) =>
      track.pois.map((poi) => ({ ...poi, route_id })));
  const others = area.map((poi) => ({ ...poi, route_id: null }));
  for (const poi of [...near, ...others]) {
    const key = `${poi.osm_type}${poi.osm_id}`;
    if (poi.osm_tags.natural === "water"
      || (pois.has(key)
        && (poi.route_id === null || poi.route_id !== selected)))
      continue;
    const kind = POI_KINDS.find(({ test }) => test(poi.osm_tags))!;
    if (shown.includes(kind.group))
      pois.set(key, { ...poi, key, kind });
  }
  return [...pois.values()];
}

export function poi_name(poi: MapPoi, t: TFunction): string {
  return poi.osm_tags.name ?? t(`poi.kind.${poi.kind.id}`);
}

/* The elevation as text, or null where OpenStreetMap has no plain number. */
export function poi_elev(poi: MapPoi): string | null {
  const match = /^(-?\d+(?:\.\d+)?) ?m?$/.exec(poi.osm_tags.ele ?? "");
  return match === null ? null : elev_str(Number(match[1]));
}

/* Markers closer than this merge into one, so that they never overlap. */
const MERGE_PX = 36;

/* How far past each edge of the map markers are drawn, as a part of its size.
 * Zooming out shows this area before the markers are drawn again.
 */
const VIEW_PAD = 0.25;

/* Groups the points whose markers would overlap at the current zoom. The first
 * point of a group is where its marker goes. The opened one stays on its own,
 * and at the closest zoom all do, since there is no way to zoom in on them.
 */
function group_pois(
  map: leaflet.Map, pois: MapPoi[], opened: string | null,
): MapPoi[][] {
  if (map.getZoom() >= map.getMaxZoom())
    return pois.map((poi) => [poi]);
  const groups: { at: leaflet.Point; pois: MapPoi[] }[] = [];
  const alone: MapPoi[][] = [];
  for (const poi of pois) {
    if (poi.key === opened) {
      alone.push([poi]);
      continue;
    }
    const at = map.project([poi.lat, poi.long]);
    const near = groups.find((g) => g.at.distanceTo(at) < MERGE_PX);
    if (near === undefined)
      groups.push({ at, pois: [poi] });
    else
      near.pois.push(poi);
  }
  return [...groups.map((group) => group.pois), ...alone];
}

/* Puts a marker on the map as a button with this label. One that is not
 * clickable passes clicks on to the map, at the very place it marks.
 */
export function put_marker(
  layer: leaflet.LayerGroup,
  at: Coord,
  icon: leaflet.DivIconOptions,
  z: number,
  label: string,
  clickable: boolean,
): leaflet.Marker {
  const marker = leaflet.marker([at.lat, at.long], {
    icon: leaflet.divIcon(icon),
    keyboard: false,    /* the whole map is out of the Tab order */
    zIndexOffset: z,
    bubblingMouseEvents: !clickable,
  }).addTo(layer);
  const el = marker.getElement()!;
  el.setAttribute("role", "button");
  el.setAttribute("aria-label", label);
  return marker;
}

/* What a marker shows under the mouse. The place may be empty. */
export function place_label(name: string, place: string): HTMLElement {
  const label = document.createElement("div");
  const title = document.createElement("strong");
  title.textContent = name;
  label.append(title);
  if (place !== "") {
    const line = document.createElement("div");
    line.textContent = place;
    label.append(line);
  }
  return label;
}

/* Draws the markers in place of those in the layer. A city has thousands, so
 * only those in view are there, and the rest follow as the map moves. Without
 * on_open they only show their names. Returns the call that stops following the
 * map.
 */
export function draw_pois(
  map: leaflet.Map,
  layer: leaflet.LayerGroup,
  pois: MapPoi[],
  selected: string | null,
  opened: string | null,
  on_open: ((key: string | null) => void) | null,
  t: TFunction,
): () => void {
  let zoom: number;
  let groups: MapPoi[][];
  const drawn = new Map<MapPoi[], leaflet.Marker>();

  function put_group(group: MapPoi[]): leaflet.Marker {
    const poi = group[0]!;
    if (group.length > 1) {
      return put_marker(layer, poi, {
        className: "poi-marker poi-group",
        html: String(group.length),
        iconSize: [34, 34],
      }, 0, t("poi.group", { n: group.length }), true).on("click", () => {
        const bounds = leaflet.latLngBounds(
          group.map(({ lat, long }) => [lat, long]),
        );
        const closer = Math.max(
          map.getBoundsZoom(bounds, false, leaflet.point(80, 80)),
          map.getZoom() + 1,
        );
        map.setView(bounds.getCenter(), Math.min(closer, map.getMaxZoom()));
      });
    }

    const is_opened = poi.key === opened;
    const on_route = poi.route_id !== null && poi.route_id === selected;
    const size = is_opened ? 36 : on_route ? 30 : 26;
    const marker = put_marker(layer, poi, {
      className: is_opened ? "poi-marker opened" : "poi-marker",
      html:
        '<svg width="16" height="16" aria-hidden="true">' +
        `<use href="icons/${poi.kind.icon}.svg#icon" /></svg>`,
      iconSize: [size, size],
    }, is_opened ? 2000 : on_route ? 1000 : 0, poi_name(poi, t),
      on_open !== null);
    if (on_open !== null)
      marker.on("click", () => on_open(is_opened ? null : poi.key));
    if (is_opened)
      return marker;
    return marker.bindTooltip(() => place_label(
      poi_name(poi, t),
      [
        poi_elev(poi),
        poi.route_id && t("poi.along", { dist: dist_str(poi.dist_m) }),
      ].filter((part) => part !== null).join(", "),
    ), { className: "poi-label", direction: "top", offset: [0, -14],
      opacity: 1 });
  }

  /* Markers that stay in view are left alone, so that moving the map does not
   * take one away from under the mouse.
   */
  function follow(): void {
    /* The groups are for another zoom until the zooming ends. */
    if (map.getZoom() !== zoom)
      return;
    const view = map.getBounds().pad(VIEW_PAD);
    for (const group of groups) {
      const marker = drawn.get(group);
      const in_view = view.contains([group[0]!.lat, group[0]!.long]);
      if (in_view && marker === undefined) {
        drawn.set(group, put_group(group));
      } else if (!in_view && marker !== undefined) {
        layer.removeLayer(marker);
        drawn.delete(group);
      }
    }
  }

  /* Which markers merge depends on the zoom. */
  function draw(): void {
    layer.clearLayers();
    drawn.clear();
    zoom = map.getZoom();
    groups = group_pois(map, pois, opened);
    follow();
  }

  draw();
  map.on("zoomend", draw).on("move", follow);
  return () => { map.off("zoomend", draw).off("move", follow); };
}
