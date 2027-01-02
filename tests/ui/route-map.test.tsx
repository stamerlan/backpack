import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import * as leaflet from "leaflet";
import {
  RouteMap,
  type RouteTracks,
  type TrackPoint,
} from "../../src/ui/route-map";
import type { Drawing } from "../../src/ui/draw-bar";
import {
  POI_GROUPS, list_pois, type Poi, type RoutePoi,
} from "../../src/ui/poi";
import { reset_locale, set_locale, t } from "./test-utils";

/* Leaflet looks for this method, which jsdom lacks, when it is imported and
 * falls back to a canvas without it. The canvas leaves nothing to query.
 */
vi.hoisted(() => {
  Object.assign(SVGSVGElement.prototype, { createSVGRect: () => {} });
});

function point(lat: number, long: number): TrackPoint {
  return { lat, long, elev_m: 0, slope: 0, dist_m: 0, dur_s: 0 };
}

const tracks: RouteTracks = {
  "route-1": {
    color: "#111111",
    auto_color: "#111111",
    points: [point(53, 18), point(53.1, 18.1)],
    hidden: false,
    picked: true,
    pois: [],
  },
  "route-2": {
    color: "#222222",
    auto_color: "#222222",
    points: [point(53.1, 18.1), point(53.2, 18)],
    hidden: false,
    picked: true,
    pois: [],
  },
};

const drawing: Drawing = {
  route_id: null,
  track: [point(53, 18), point(53.05, 18.05)],
  stats: null,
  points: [{ lat: 53, long: 18 }, { lat: 53.05, long: 18.05 }],
  pending: [{ lat: 53.1, long: 18.1 }],
  rejected: null,
  failed: false,
  can_finish: false,
};

function map_view(
  props: {
    tracks: RouteTracks; selected?: string; opened?: string;
    drawing?: Drawing; area?: Poi[]; pois_shown?: boolean;
    pois_failed?: boolean;
  },
) {
  const pois = list_pois(
    props.tracks, props.selected ?? null, POI_GROUPS.map(({ id }) => id),
    props.area ?? [],
  );
  return (
    <RouteMap
      tracks={props.tracks}
      selected={props.selected ?? null}
      pois={pois}
      pois_shown={props.pois_shown ?? true}
      pois_failed={props.pois_failed ?? false}
      markers={[]}
      opened={pois.find((poi) => poi.key === props.opened)}
      drawing={props.drawing ?? null}
      drawing_color="#00ff00"
      on_start={() => {}}
      on_pick={props.drawing ? on_pick : null}
      on_view={on_view}
      on_select={on_select}
      on_hover={on_hover}
      on_open={on_open}
      on_add={() => {}}
      on_move={() => {}}
    />
  );
}

const on_select = vi.fn();
const on_hover = vi.fn();
const on_open = vi.fn();
const on_pick = vi.fn();
const on_view = vi.fn();

/* What the browser calls once the map has been laid out. */
let lay_out: () => void = () => {};

function mount_map(props: Parameters<typeof map_view>[0]) {
  const view = render(map_view(props));
  act(() => lay_out());
  return view;
}

describe("route map", () => {
  const fit = vi.spyOn(leaflet.Map.prototype, "fitBounds");

  beforeEach(() => {
    fit.mockClear();
    on_select.mockClear();
    on_hover.mockClear();
    on_open.mockClear();
    on_pick.mockClear();
    on_view.mockClear();
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(800);
    vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(600);
    vi.stubGlobal("ResizeObserver", class {
      constructor(private readonly notify: () => void) {}
      observe() { lay_out = this.notify; }
      disconnect() {}
    });
  });

  afterEach(() => { vi.unstubAllGlobals(); });

  function line(container: HTMLElement, id: string): SVGPathElement {
    return container.querySelector<SVGPathElement>(
      `path[stroke="${tracks[id]!.color}"]`
    )!;
  }

  it("draws every route in its own color", () => {
    const { container } = mount_map({ tracks });
    expect(line(container, "route-1")).toBeInTheDocument();
    expect(line(container, "route-2")).toBeInTheDocument();
  });

  it("draws the selected route thicker and above the others", () => {
    const { container } = mount_map({ tracks, selected: "route-1" });
    const selected = line(container, "route-1");
    const other = line(container, "route-2");
    expect(Number(selected.getAttribute("stroke-width")))
      .toBeGreaterThan(Number(other.getAttribute("stroke-width")));
    expect(
      other.compareDocumentPosition(selected)
        & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
  });

  it("reports the route whose line is clicked", () => {
    const { container } = mount_map({ tracks });
    fireEvent.click(line(container, "route-2"));
    expect(on_select).toHaveBeenCalledWith("route-2");
  });

  describe("hovering a line", () => {
    /* One long segment, then two short ones. */
    const bent: RouteTracks = {
      ...tracks,
      "route-1": {
        ...tracks["route-1"]!,
        points: [
          point(53, 18), point(53, 18.2), point(53.02, 18.2),
          point(53.02, 18.1),
        ],
      },
    };

    /* Where the points of a line are on the screen. */
    function corners(path: SVGPathElement): { x: number; y: number }[] {
      return [...path.getAttribute("d")!.matchAll(/(-?\d+) (-?\d+)/g)]
        .map(([, x, y]) => ({ x: Number(x), y: Number(y) }));
    }

    function dot(container: HTMLElement): Element | null {
      return container.querySelector('path[fill="#ff8c00"]');
    }

    it("marks the nearest point of the selected route", () => {
      const { container } = mount_map({ tracks: bent, selected: "route-1" });
      const path = line(container, "route-1");
      const [, corner] = corners(path);
      fireEvent.mouseMove(path, {
        clientX: corner!.x - 5, clientY: corner!.y + 3,
      });
      expect(on_hover).toHaveBeenLastCalledWith(1);
      expect(dot(container)).toBeInTheDocument();

      fireEvent.mouseOut(path);
      expect(on_hover).toHaveBeenLastCalledWith(null);
      expect(dot(container)).not.toBeInTheDocument();
    });

    it("keeps to the part of the route under the mouse", () => {
      const { container } = mount_map({ tracks: bent, selected: "route-1" });
      const path = line(container, "route-1");
      const [start, , , end] = corners(path);
      /* On the first segment, right below the last point of the route. */
      fireEvent.mouseMove(path, { clientX: end!.x + 5, clientY: start!.y });
      expect(on_hover).toHaveBeenLastCalledWith(1);
    });

    it("reacts next to the line, under the lines of other routes", () => {
      const { container } = mount_map({ tracks, selected: "route-1" });
      const wide = container.querySelector('path[stroke-opacity="0"]')!;
      expect(Number(wide.getAttribute("stroke-width"))).toBeGreaterThan(
        Number(line(container, "route-1").getAttribute("stroke-width")),
      );
      expect(
        wide.compareDocumentPosition(line(container, "route-2"))
          & Node.DOCUMENT_POSITION_FOLLOWING
      ).toBeTruthy();
      fireEvent.mouseMove(wide);
      expect(on_hover).toHaveBeenCalledTimes(1);
    });

    it("ignores the routes that are not selected", () => {
      const { container } = mount_map({ tracks, selected: "route-1" });
      fireEvent.mouseMove(line(container, "route-2"));
      expect(on_hover).not.toHaveBeenCalled();
      expect(dot(container)).not.toBeInTheDocument();
    });
  });

  it("moves the view only when a route is added", () => {
    const { "route-1": first } = tracks;
    const view = mount_map({ tracks: { "route-1": first! } });
    expect(fit).toHaveBeenCalledTimes(1);
    view.rerender(map_view({ tracks }));
    expect(fit).toHaveBeenCalledTimes(2);
    view.rerender(map_view({ tracks, selected: "route-2" }));
    view.rerender(map_view({ tracks: { "route-1": first! } }));
    expect(fit).toHaveBeenCalledTimes(2);
  });

  it("shows the selected route only when it is out of view", () => {
    const { "route-1": first } = tracks;
    const far = { ...first!, points: [point(60, 18), point(60.1, 18.1)] };
    const all = { "route-1": first!, far, hidden: { ...far, hidden: true } };
    const view = mount_map({ tracks: all });
    const map = fit.mock.contexts[0] as leaflet.Map;
    /* Between the ends of the first route, close enough to see neither. */
    act(() => { map.setView([53.05, 18.05], 16); });
    fit.mockClear();
    view.rerender(map_view({ tracks: all, selected: "route-1" }));
    view.rerender(map_view({ tracks: all, selected: "hidden" }));
    expect(fit).not.toHaveBeenCalled();
    view.rerender(map_view({ tracks: all, selected: "far" }));
    expect(map.getBounds().contains([60.05, 18.05])).toBe(true);
  });

  it("stays where it is when a removed or a drawn route appears", () => {
    const { "route-1": first } = tracks;
    const view = mount_map({ tracks });
    view.rerender(map_view({ tracks: { "route-1": first! } }));
    view.rerender(map_view({ tracks }));
    expect(fit).toHaveBeenCalledTimes(1);
    view.rerender(map_view({ tracks, drawing }));
    /* Both arrive at once if the backend is quick. */
    view.rerender(map_view({ tracks: { ...tracks, "route-3": first! } }));
    expect(fit).toHaveBeenCalledTimes(1);
    view.rerender(map_view({ tracks: { ...tracks, "route-4": first! } }));
    expect(fit).toHaveBeenCalledTimes(2);
  });

  it("adds a point wherever the map is clicked while drawing", () => {
    const { container, rerender } = mount_map({ tracks });
    const map = container.querySelector(".route-map")!;
    fireEvent.click(map, { clientX: 400, clientY: 300 });
    expect(on_pick).not.toHaveBeenCalled();
    rerender(map_view({ tracks, drawing }));
    expect(map).toHaveClass("drawing", "picking");
    fireEvent.click(map, { clientX: 400, clientY: 300, detail: 1 });
    fireEvent.click(map, { clientX: 400, clientY: 300, detail: 2 });
    expect(on_pick).toHaveBeenCalledTimes(1);
    expect(on_pick.mock.calls[0]![0].lat).toBeCloseTo(53.1, 1);
    /* No menu to add a marker with either */
    fireEvent.contextMenu(map, { clientX: 400, clientY: 300 });
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    rerender(map_view({ tracks }));
    expect(map).not.toHaveClass("drawing");
  });

  it("draws the line, its points and those that are not loaded yet", () => {
    const { container } = mount_map({ tracks, drawing });
    const pane = container.querySelector(".leaflet-drawing-pane")!;
    expect(pane.querySelectorAll('path[stroke="#00ff00"][stroke-width="7"]'))
      .toHaveLength(1);
    expect(pane.querySelectorAll('path[fill="#00ff00"]')).toHaveLength(1);
    expect(pane.querySelectorAll(".drawing-pending")).toHaveLength(1);
  });

  it("hides a route and shows it again without moving the view", () => {
    const view = mount_map({ tracks });
    fit.mockClear();
    view.rerender(map_view({
      tracks: { ...tracks, "route-1": { ...tracks["route-1"]!, hidden: true } },
      selected: "route-1",
    }));
    expect(line(view.container, "route-1")).not.toBeInTheDocument();
    expect(line(view.container, "route-2")).toBeInTheDocument();
    view.rerender(map_view({ tracks, selected: "route-1" }));
    expect(line(view.container, "route-1")).toBeInTheDocument();
    expect(fit).not.toHaveBeenCalled();
  });

  it("dashes a route that is not picked", () => {
    const { container } = mount_map({
      tracks: {
        ...tracks, "route-2": { ...tracks["route-2"]!, picked: false },
      },
    });
    expect(line(container, "route-1"))
      .not.toHaveAttribute("stroke-dasharray");
    expect(line(container, "route-2")).toHaveAttribute("stroke-dasharray");
  });

  it("frames the whole trip again on request", () => {
    mount_map({ tracks });
    fit.mockClear();
    fireEvent.click(screen.getByLabelText(t("route_map.fit")));
    expect(fit).toHaveBeenCalledTimes(1);
  });

  describe("scale bar", () => {
    afterEach(() => reset_locale());

    function bar(container: HTMLElement): HTMLElement {
      return container.querySelector<HTMLElement>(".route-map-scale > div")!;
    }

    it("follows the zoom", () => {
      const { container } = mount_map({ tracks });
      expect(bar(container)).toHaveTextContent(/^\d+ km$/);
      const before = parseInt(bar(container).textContent!);
      const zoom_out = container.querySelector(".leaflet-control-zoom-out")!;
      fireEvent.click(zoom_out);
      expect(parseInt(bar(container).textContent!)).toBeGreaterThan(before);
    });

    it("follows the units and the language", async () => {
      const view = mount_map({ tracks });
      await set_locale("en", "imperial");
      view.rerender(map_view({ tracks }));
      expect(bar(view.container)).toHaveTextContent(/^\d+ mi$/);
      await set_locale("ru", "metric");
      view.rerender(map_view({ tracks }));
      expect(bar(view.container).textContent).toMatch(
        new RegExp(`^\\d+ ${t("units.km")}$`),
      );
    });
  });

  describe("missing tiles", () => {
    function tiles(container: HTMLElement): HTMLImageElement[] {
      return [...container.querySelectorAll<HTMLImageElement>(
        "img.leaflet-tile"
      )];
    }

    function message(): HTMLElement | null {
      return screen.queryByText(t("route_map.tiles_failed"));
    }

    /* Counts the requests for a tile from now on. */
    function watch_src(tile: HTMLImageElement) {
      return vi.spyOn(tile, "src", "set");
    }

    it("shows one message and keeps the routes usable", () => {
      const { container } = mount_map({ tracks });
      expect(message()).not.toBeInTheDocument();
      tiles(container).forEach((tile) => fireEvent.error(tile));
      /* getBy fails on more than one. */
      screen.getByText(t("route_map.tiles_failed"));
      fireEvent.click(line(container, "route-2"));
      expect(on_select).toHaveBeenCalledWith("route-2");
    });

    it("ignores a single missing tile", () => {
      const { container } = mount_map({ tracks });
      const [first, ...rest] = tiles(container);
      fireEvent.error(first!);
      rest.forEach((tile) => fireEvent.load(tile));
      expect(message()).not.toBeInTheDocument();
    });

    it("loads only the missing tiles again on request", () => {
      const { container } = mount_map({ tracks });
      const [loaded, ...missing] = tiles(container);
      fireEvent.load(loaded!);
      missing.forEach((tile) => fireEvent.error(tile));
      const kept = watch_src(loaded!);
      const requests = missing.map(watch_src);
      const retry = { name: t("route_map.retry") };
      fireEvent.click(screen.getByRole("button", retry));
      expect(message()).not.toBeInTheDocument();
      expect(kept).not.toHaveBeenCalled();
      requests.forEach((set) => expect(set).toHaveBeenCalledTimes(1));

      missing.forEach((tile) => fireEvent.error(tile));
      expect(message()).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", retry));
      missing.forEach((tile) => fireEvent.load(tile));
      expect(message()).not.toBeInTheDocument();
    });

    /* A browser takes the button out before the map would get the click. */
    it("keeps a click on its button from the map", () => {
      const { container } = mount_map({ tracks });
      const on_click = vi.fn();
      container.querySelector(".route-map")!
        .addEventListener("click", on_click);
      tiles(container).forEach((tile) => fireEvent.error(tile));
      fireEvent.click(screen.getByRole("button", {
        name: t("route_map.retry"),
      }));
      expect(message()).not.toBeInTheDocument();
      expect(on_click).not.toHaveBeenCalled();
    });

    it("fills the gaps and goes away once new tiles load", () => {
      const { container } = mount_map({ tracks });
      const resize = lay_out;   /* the message bar observes its size too */
      const missing = tiles(container);
      missing.forEach((tile) => fireEvent.error(tile));
      const requests = missing.map(watch_src);

      /* A larger map needs more tiles and keeps the ones it has. */
      vi.spyOn(HTMLElement.prototype, "clientWidth", "get")
        .mockReturnValue(1600);
      act(() => resize());
      const added = tiles(container).filter((tile) => !missing.includes(tile));
      expect(added).not.toHaveLength(0);
      added.forEach((tile) => fireEvent.load(tile));
      requests.forEach((set) => expect(set).toHaveBeenCalledTimes(1));
      missing.forEach((tile) => fireEvent.load(tile));
      expect(message()).not.toBeInTheDocument();
    });

    it("goes away with the base map that failed", () => {
      const { container } = mount_map({ tracks });
      tiles(container).forEach((tile) => fireEvent.error(tile));
      expect(message()).toBeInTheDocument();
      fireEvent.click(screen.getByLabelText(t("route_map.layer.osm")));
      expect(message()).not.toBeInTheDocument();
      tiles(container).forEach((tile) => fireEvent.load(tile));
      expect(message()).not.toBeInTheDocument();
    });
  });

  describe("points of interest", () => {
    function spring(osm_id: number, long: number, name: string): RoutePoi {
      return {
        osm_type: "n", osm_id, lat: 53.05, long,
        osm_tags: { natural: "spring", name, ele: "1643" },
        dist_m: 7000, off_m: 70,
      };
    }

    function with_pois(...pois: RoutePoi[]): RouteTracks {
      return { ...tracks, "route-1": { ...tracks["route-1"]!, pois } };
    }

    it("reports the clicked marker, and null for the opened one", () => {
      const props = { tracks: with_pois(spring(1, 18, "Cold Spring")) };
      const view = mount_map(props);
      fireEvent.click(screen.getByLabelText("Cold Spring"));
      expect(on_open).toHaveBeenLastCalledWith("n1");
      view.rerender(map_view({ ...props, opened: "n1" }));
      const marker = screen.getByLabelText("Cold Spring");
      expect(marker).toHaveClass("opened");
      fireEvent.click(marker);
      expect(on_open).toHaveBeenLastCalledWith(null);
    });

    it.each(["opentopo", "osm", "cyclosm", "satellite"])(
      "credits OpenStreetMap on the %s layer", (layer) => {
        mount_map({ tracks });
        fireEvent.click(screen.getByLabelText(t(`route_map.layer.${layer}`)));
        expect(screen.getByRole("link", { name: "OpenStreetMap" }))
          .toHaveAttribute("href", "https://www.openstreetmap.org/copyright");
        expect(screen.getByRole("link", { name: "Fix the map" }))
          .toHaveAttribute("href", "https://www.openstreetmap.org/fixthemap");
      },
    );

    it("keeps the opened marker clear of the attribution", () => {
      const { container } = mount_map({
        tracks: with_pois(spring(1, 18, "Cold Spring")), opened: "n1",
      });
      const map = fit.mock.contexts[0] as leaflet.Map;
      const place: leaflet.LatLngTuple = [53.05, 18];
      const y = map.latLngToContainerPoint(place).y;
      map.panBy([0, y - 400], { animate: false });

      vi.spyOn(HTMLElement.prototype, "clientHeight", "get")
        .mockReturnValue(300);
      vi.spyOn(
        container.querySelector(".route-map")!, "getBoundingClientRect",
      ).mockReturnValue({ bottom: 300 } as DOMRect);
      vi.spyOn(
        container.querySelector(".leaflet-control-attribution")!,
        "getBoundingClientRect",
      ).mockReturnValue({ top: 250 } as DOMRect);
      act(() => lay_out());
      expect(map.latLngToContainerPoint(place).y).toBeLessThanOrEqual(220);
    });

    it("labels a marker on hover without reading names as HTML", () => {
      mount_map({ tracks: with_pois(spring(1, 18, "<b>Cold</b>")) });
      fireEvent.mouseOver(screen.getByLabelText("<b>Cold</b>"));
      expect(document.querySelector(".poi-label")).toHaveTextContent(
        "<b>Cold</b>1,643 m, 7.00 km into the route"
      );
    });

    it("merges close markers and takes them apart when clicked", () => {
      mount_map({ tracks: with_pois(
        spring(1, 18, "One"), spring(2, 18.0001, "Two"), spring(3, 18.1, "Far"),
      ) });
      expect(screen.queryByLabelText("One")).not.toBeInTheDocument();
      expect(screen.getByLabelText("Far")).toBeInTheDocument();
      const group = screen.getByLabelText(t("poi.group", { n: 2 }));
      expect(group).toHaveTextContent("2");
      fireEvent.click(group);
      expect(screen.getByLabelText("One")).toBeInTheDocument();
      expect(screen.getByLabelText("Two")).toBeInTheDocument();
    });

    it("draws only the markers in view as the map moves", () => {
      mount_map({ tracks: with_pois(
        spring(1, 18, "Near"), spring(2, 18.1, "Between"), spring(3, 25, "Far"),
      ) });
      const map = fit.mock.contexts[0] as leaflet.Map;
      const between = screen.getByLabelText("Between");
      expect(screen.getByLabelText("Near")).toBeInTheDocument();
      expect(screen.queryByLabelText("Far")).not.toBeInTheDocument();

      map.panBy([50, 0], { animate: false });
      expect(screen.getByLabelText("Between")).toBe(between);

      map.setView([53.05, 25], map.getZoom(), { animate: false });
      expect(screen.getByLabelText("Far")).toBeInTheDocument();
      expect(screen.queryByLabelText("Near")).not.toBeInTheDocument();
      expect(between).not.toBeInTheDocument();
    });

    it("reports the area in view unless it is too far out", () => {
      mount_map({ tracks });
      const map = fit.mock.contexts[0] as leaflet.Map;
      expect(on_view).not.toHaveBeenCalled();
      map.setView([53, 18], 14, { animate: false });
      expect(on_view).toHaveBeenCalledTimes(1);
      const [area, retry] = on_view.mock.lastCall!;
      expect(area.south).toBeLessThan(53);
      expect(area.north).toBeGreaterThan(53);
      expect(area.west).toBeLessThan(18);
      expect(area.east).toBeGreaterThan(18);
      expect(retry).toBe(false);

      map.panBy([50, 0], { animate: false });
      expect(on_view.mock.lastCall![0].west).toBeGreaterThan(area.west);
      /* The next turn of the world is the same place. */
      map.setView([53, 378], 14, { animate: false });
      expect(on_view.mock.lastCall![0].west).toBeCloseTo(area.west);

      on_view.mockClear();
      map.setZoom(13, { animate: false });
      map.setZoom(12, { animate: false });
      expect(on_view.mock.calls).toEqual([[null, false]]);
    });

    it("reports an area only while any points are to show", () => {
      const { rerender } = mount_map({ tracks, pois_shown: false });
      const map = fit.mock.contexts[0] as leaflet.Map;
      map.setView([53, 18], 14, { animate: false });
      expect(on_view).not.toHaveBeenCalled();
      rerender(map_view({ tracks }));
      expect(on_view.mock.calls).toEqual([[expect.anything(), false]]);
      on_view.mockClear();
      rerender(map_view({ tracks, pois_shown: false }));
      map.panBy([50, 0], { animate: false });
      expect(on_view.mock.calls).toEqual([[null, false]]);
    });

    it("asks for the area again when it could not be loaded", () => {
      mount_map({ tracks, pois_failed: true });
      const map = fit.mock.contexts[0] as leaflet.Map;
      map.setView([53, 18], 14, { animate: false });
      const [area] = on_view.mock.lastCall!;
      expect(screen.getByText(t("route_map.pois_failed"))).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", {
        name: t("route_map.retry"),
      }));
      expect(on_view).toHaveBeenLastCalledWith(area, true);
    });

    it("tells only the name of a point that is not near a route", () => {
      const far = { ...spring(1, 18, "Cold Spring"), osm_tags: {
        natural: "spring", name: "Cold Spring",
      } };
      mount_map({ tracks, area: [far] });
      fireEvent.mouseOver(screen.getByLabelText("Cold Spring"));
      expect(document.querySelector(".poi-label")!.textContent)
        .toBe("Cold Spring");
    });

    it("draws the route to a point that is clicked", () => {
      mount_map({ tracks, drawing, area: [spring(1, 18, "Cold Spring")] });
      const marker = screen.getByLabelText("Cold Spring");
      fireEvent.mouseOver(marker);
      expect(document.querySelector(".poi-label")).toBeInTheDocument();
      fireEvent.click(marker, { clientX: 5, clientY: 5, detail: 1 });
      expect(on_pick.mock.calls).toEqual([[{ lat: 53.05, long: 18 }]]);
      expect(on_open).not.toHaveBeenCalled();
    });

    it("draws two points at one spot apart at the closest zoom", () => {
      mount_map({ tracks: with_pois(
        spring(1, 18, "One"), spring(2, 18, "Two"),
      ) });
      fireEvent.click(screen.getByLabelText(t("poi.group", { n: 2 })));
      expect(screen.getByLabelText("One")).toBeInTheDocument();
      expect(screen.getByLabelText("Two")).toBeInTheDocument();
    });
  });
});
