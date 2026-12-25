import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import * as leaflet from "leaflet";
import {
  RouteMap,
  type RouteTracks,
  type TrackPoint,
} from "../../src/ui/route-map";
import { list_pois, type Poi } from "../../src/ui/poi";
import { t } from "./test-utils";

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
    points: [point(53, 18), point(53.1, 18.1)],
    hidden: false,
    pois: [],
  },
  "route-2": {
    color: "#222222",
    points: [point(53.1, 18.1), point(53.2, 18)],
    hidden: false,
    pois: [],
  },
};

function map_view(
  props: { tracks: RouteTracks; selected?: string; opened?: string },
) {
  const pois = list_pois(props.tracks, props.selected ?? null);
  return (
    <RouteMap
      tracks={props.tracks}
      selected={props.selected ?? null}
      pois={pois}
      opened={pois.find((poi) => poi.key === props.opened)}
      on_select={on_select}
      on_open={on_open}
    />
  );
}

const on_select = vi.fn();
const on_open = vi.fn();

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
    on_open.mockClear();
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

  it("frames the whole trip again on request", () => {
    mount_map({ tracks });
    fit.mockClear();
    fireEvent.click(screen.getByLabelText(t("route_map.fit")));
    expect(fit).toHaveBeenCalledTimes(1);
  });

  describe("points of interest", () => {
    function spring(osm_id: number, long: number, name: string): Poi {
      return {
        osm_type: "n", osm_id, lat: 53.05, long,
        osm_tags: { natural: "spring", name, ele: "1643" },
        dist_m: 7000, off_m: 70,
      };
    }

    function with_pois(...pois: Poi[]): RouteTracks {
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
