/* The markers of the user on the map. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  act,
  render,
  within,
} from "@testing-library/react";
import { FluentProvider, webLightTheme } from "@fluentui/react-components";
import { Doc, type Layout } from "../../src/ui/doc";
import type { Marker } from "../../src/ui/markers";
import type { TrackPoint } from "../../src/ui/route-map";
import { act_bridge, t } from "./test-utils";

vi.hoisted(() => {
  Object.assign(SVGSVGElement.prototype, { createSVGRect: () => {} });
});

const lunch: Marker = {
  id: "m1", lat: 53, long: 18, kind: "food", name: "Lunch", notes: "Flat rocks",
};
const car: Marker = {
  id: "m2", lat: 53.05, long: 18.05, kind: "other", name: "", notes: "",
};

const track: TrackPoint[] = [[53, 18], [53.1, 18.1]].map(([lat, long]) => ({
  lat: lat!, long: long!, elev_m: 0, slope: 0, dist_m: 0, dur_s: 0,
}));

describe("markers", () => {
  let lay_out: () => void = () => {};

  beforeEach(() => {
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(800);
    vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(600);
    vi.stubGlobal("ResizeObserver", class {
      constructor(private readonly notify: () => void) {}
      observe(el: Element) {
        if (el.classList.contains("route-map"))
          lay_out = this.notify;
      }
      unobserve() {}
      disconnect() {}
    });
  });

  afterEach(() => { vi.unstubAllGlobals(); });

  function mount(layout: Layout = "side", ...markers: Marker[]) {
    const view = render(
      <FluentProvider theme={webLightTheme}>
        <Doc
          layout={layout}
          panel_open
          on_title_change={() => {}}
          on_show_panel={() => {}}
        />
      </FluentProvider>,
    );
    act(() => lay_out());
    act_bridge(() => {
      window.doc!.add_route_card("r1", "North Pass", "", track, null);
      window.doc!.add_route_card("r2", "Grey Peak", "", [], null);
      window.doc!.set_markers(markers);
    });
    return view;
  }

  function on_map(name: string): HTMLElement | null {
    return within(document.querySelector<HTMLElement>(".leaflet-marker-pane")!)
      .queryByRole("button", { name });
  }

  it("shows a kind of a newer version as other", () => {
    mount("side", { ...car, kind: "volcano" });
    expect(on_map(t("marker.kind.other"))).toBeInTheDocument();
  });

  it("goes away with the trip", () => {
    mount("side", lunch);
    act_bridge(() => window.doc!.clear());
    expect(on_map("Lunch")).toBeNull();
  });
});
