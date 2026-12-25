/* Points of interest near the routes: what kind of place each one is, and how
 * the map draws them. Names and other tags come from OpenStreetMap, where
 * anyone can edit them, so they are only ever inserted as text.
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
  dist_m: number;   /* distance from route start to the nearest point, meters */
  off_m: number;    /* distance from that point, meters */
}

/* The kinds of places, from the first to the last to try: a hut that also has
 * drinking water is a hut. Each has a name in the catalog under poi.kind.<id>.
 */
const POI_KINDS = [
  { id: "hut", icon: "poi-hut",
    test: ({ tourism }) =>
      tourism === "alpine_hut" || tourism === "wilderness_hut" },
  { id: "shelter", icon: "poi-shelter",
    test: ({ amenity }) => amenity === "shelter" },
  { id: "campsite", icon: "poi-campsite",
    test: ({ tourism }) => tourism === "camp_site" },
  { id: "spring", icon: "poi-water",
    test: ({ natural }) => natural === "spring" },
  { id: "tap", icon: "poi-water",
    test: ({ amenity }) => amenity === "drinking_water" },
  { id: "pass", icon: "poi-pass",
    test: ({ mountain_pass, natural }) =>
      mountain_pass === "yes" || natural === "saddle" },
  { id: "peak", icon: "poi-peak",
    test: ({ natural }) => natural === "peak" },
  { id: "viewpoint", icon: "poi-viewpoint",
    test: ({ tourism }) => tourism === "viewpoint" },
  { id: "historic", icon: "poi-historic",
    test: ({ historic }) => historic !== undefined },
  { id: "picnic", icon: "poi-picnic",
    test: ({ tourism }) => tourism === "picnic_site" },
  { id: "toilets", icon: "poi-toilets",
    test: ({ amenity }) => amenity === "toilets" },
  { id: "parking", icon: "poi-parking",
    test: ({ amenity }) => amenity === "parking" },
  { id: "cave", icon: "poi-dot",
    test: ({ natural }) => natural === "cave_entrance" },
  { id: "shower", icon: "poi-dot",
    test: ({ amenity }) => amenity === "shower" },
  { id: "attraction", icon: "poi-dot",
    test: ({ tourism }) => tourism === "attraction" },
  { id: "other", icon: "poi-dot", test: () => true },
] satisfies {
  id: string;
  icon: string;
  test: (tags: Poi["osm_tags"]) => boolean;
}[];

type PoiKind = (typeof POI_KINDS)[number];

/* A point of interest on the map, with the route its distances are for. */
export interface MapPoi extends Poi {
  key: string;
  kind: PoiKind;
  route_id: string;
}

/* What the map shows: the points near the visible routes, each of them once.
 * One near several routes belongs to the selected route if that is among them,
 * or else to the first. Lakes and ponds are left out, since the base map draws
 * them already.
 */
export function list_pois(
  tracks: RouteTracks, selected: string | null,
): MapPoi[] {
  const pois = new Map<string, MapPoi>();
  for (const [route_id, track] of Object.entries(tracks)) {
    if (track.hidden)
      continue;
    for (const poi of track.pois) {
      const key = `${poi.osm_type}${poi.osm_id}`;
      if (poi.osm_tags.natural === "water"
        || (pois.has(key) && route_id !== selected))
        continue;
      const kind = POI_KINDS.find(({ test }) => test(poi.osm_tags))!;
      pois.set(key, { ...poi, key, kind, route_id });
    }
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

/* Draws the markers in place of those in the layer. */
export function draw_pois(
  layer: leaflet.LayerGroup,
  pois: MapPoi[],
  selected: string | null,
  opened: string | null,
  on_open: (key: string | null) => void,
  t: TFunction,
): void {
  layer.clearLayers();
  for (const poi of pois) {
    const is_opened = poi.key === opened;
    const on_route = poi.route_id === selected;
    const size = is_opened ? 36 : on_route ? 30 : 26;
    const marker = leaflet.marker([poi.lat, poi.long], {
      icon: leaflet.divIcon({
        className: `poi-marker ${is_opened ? "opened" : ""}`,
        html:
          '<svg width="16" height="16" aria-hidden="true">' +
          `<use href="icons/${poi.kind.icon}.svg#icon" /></svg>`,
        iconSize: [size, size],
      }),
      keyboard: false,    /* the whole map is out of the Tab order */
      zIndexOffset: is_opened ? 2000 : on_route ? 1000 : 0,
    }).on("click", () => on_open(is_opened ? null : poi.key)).addTo(layer);
    const el = marker.getElement()!;
    el.setAttribute("role", "button");
    el.setAttribute("aria-label", poi_name(poi, t));
    if (is_opened)
      continue;
    marker.bindTooltip(() => {
      const label = document.createElement("div");
      const name = document.createElement("strong");
      name.textContent = poi_name(poi, t);
      const place = document.createElement("div");
      place.textContent = [
        poi_elev(poi), t("poi.along", { dist: dist_str(poi.dist_m) }),
      ].filter((part) => part !== null).join(", ");
      label.append(name, place);
      return label;
    }, { className: "poi-label", direction: "top", offset: [0, -14],
      opacity: 1 });
  }
}
