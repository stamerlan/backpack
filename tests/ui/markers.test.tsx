/* The markers of the user, on the map and in the list. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { FluentProvider, webLightTheme } from "@fluentui/react-components";
import * as leaflet from "leaflet";
import { DialogHost } from "../../src/ui/dialog-host";
import { Doc, type Layout } from "../../src/ui/doc";
import type { Marker, MarkerPass } from "../../src/ui/markers";
import type { TrackPoint } from "../../src/ui/route-map";
import type { ProfileFlag } from "../../src/ui/route-profile";
import { act_bridge, t } from "./test-utils";

vi.hoisted(() => {
  Object.assign(SVGSVGElement.prototype, { createSVGRect: () => {} });
});

/* jsdom has no canvas to draw it on. */
vi.mock("../../src/ui/route-profile", () => ({
  RouteProfile: ({ flags }: { flags: ProfileFlag[] }) =>
    flags.map(({ label, on_click }) => (
      <button key={label} onClick={on_click}>{`Flag ${label}`}</button>
    )),
}));

const lunch: Marker = {
  id: "m1", lat: 53, long: 18, kind: "food", name: "Lunch", notes: "Flat rocks",
};
const car: Marker = {
  id: "m2", lat: 53.05, long: 18.05, kind: "other", name: "", notes: "",
};

function pass(route_id: string, km: number, off_m = 0): MarkerPass {
  return { route_id, dist_m: km * 1000, off_m, elev_m: 2059 };
}

const track: TrackPoint[] = [[53, 18], [53.1, 18.1]].map(([lat, long]) => ({
  lat: lat!, long: long!, elev_m: 0, slope: 0, dist_m: 0, dur_s: 0,
}));

describe("markers", () => {
  const dispatch = vi.spyOn(window.pywebview!.api, "dispatch");
  let lay_out: () => void = () => {};

  beforeEach(() => {
    dispatch.mockClear();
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
    return mount_with({ layout }, ...markers);
  }

  function mount_with(
    { layout = "side", panel_open = true, on_show_panel = () => {} }: {
      layout?: Layout; panel_open?: boolean; on_show_panel?: () => void;
    },
    ...markers: Marker[]
  ) {
    const view = render(
      <FluentProvider theme={webLightTheme}>
        <Doc
          layout={layout}
          panel_open={panel_open}
          on_title_change={() => {}}
          on_show_panel={on_show_panel}
        />
        <DialogHost />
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

  /* The list also has a button for each marker, so look on the map only. */
  function on_map(name: string): HTMLElement | null {
    return within(document.querySelector<HTMLElement>(".leaflet-marker-pane")!)
      .queryByRole("button", { name });
  }

  function rows(): string[] {
    return within(screen.getByRole("region", { name: t("marker.list") }))
      .queryAllByRole("listitem").map((row) => row.textContent!);
  }

  function calls(): unknown[][] {
    return dispatch.mock.calls.filter(([name]) => name.includes("marker"));
  }

  async function add_here() {
    fireEvent.contextMenu(document.querySelector(".route-map")!, {
      clientX: 400, clientY: 300,
    });
    await userEvent.click(
      await screen.findByRole("menuitem", { name: t("marker.add_here") }),
    );
  }

  /* The button of a marker in the list. */
  function row(name: string): HTMLElement {
    return within(screen.getByRole("region", { name: t("marker.list") }))
      .getByRole("button", { name });
  }

  /* The details over the map. */
  function card(): HTMLElement | null {
    return screen.queryByRole("region", { name: t("marker.label") });
  }

  function in_card(action: string): HTMLElement {
    return within(card()!).getByRole("button", { name: t(action) });
  }

  function in_row(action: string): HTMLElement {
    return within(document.querySelector<HTMLElement>(".marker-row.opened")!)
      .getByRole("button", { name: t(action) });
  }

  /* The title of the marker that is open in the panel, null if none is. */
  function title_field(kind: string): HTMLInputElement | null {
    return document.querySelector(".side-panel")!
      .querySelector(`input[placeholder="${t(`marker.kind.${kind}`)}"]`);
  }

  it("adds one where the map was right-clicked", async () => {
    mount();
    await add_here();
    expect(title_field("other")).toHaveFocus();
    await userEvent.keyboard("Tarn");
    await userEvent.click(screen.getByLabelText(t("marker.kind.camp")));
    expect(on_map("Tarn")).toBeInTheDocument();
    await waitFor(() => expect(calls().at(-1)).toEqual(["set_marker", {
      id: expect.any(String), lat: expect.closeTo(53.05, 1),
      long: expect.closeTo(18.05, 1), kind: "camp", name: "Tarn", notes: "",
    }]));
    expect(new Set(calls().map(([, marker]) => (marker as Marker).id)).size)
      .toBe(1);
  });

  it("adds one where the map is clicked after the button", async () => {
    mount("side", lunch);
    const add = screen.getByRole("button", { name: t("marker.add") });
    const bar = () =>
      screen.queryByRole("group", { name: t("marker.add") });
    const click_map = (): void => {
      fireEvent.click(document.querySelector(".route-map")!, {
        clientX: 400, clientY: 300, detail: 1,
      });
    };
    for (const cancel of [
      () => userEvent.click(
        within(bar()!).getByRole("button", { name: t("dialog.cancel") }),
      ),
      () => userEvent.keyboard("{Escape}"),
      () => userEvent.click(row("Lunch")),
    ]) {
      await userEvent.click(add);
      expect(bar()).toBeInTheDocument();
      await cancel();
      expect(bar()).not.toBeInTheDocument();
      click_map();
    }
    expect(calls()).toEqual([]);

    await userEvent.click(add);
    click_map();
    expect(bar()).not.toBeInTheDocument();
    expect(title_field("other")).toHaveFocus();
    click_map();
    await waitFor(() => expect(calls()).toHaveLength(1));
  });

  it("opens over the map and under its row from both", async () => {
    mount("side", lunch);
    for (const open of [
      () => userEvent.click(row("Lunch")),
      () => fireEvent.click(on_map("Lunch")!),
    ]) {
      await open();
      expect(card()).toHaveTextContent("Flat rocks");
      expect(row("Lunch")).toHaveAttribute("aria-expanded", "true");
      expect(title_field("food")).toHaveValue("Lunch");
      await userEvent.click(row("Lunch"));
      expect(card()).toBeNull();
      expect(title_field("food")).toBeNull();
    }
  });

  it("is edited under its row", async () => {
    mount("side", lunch);
    await userEvent.click(row("Lunch"));
    await userEvent.type(title_field("food")!, "!");
    await userEvent.type(screen.getByLabelText(t("marker.note")), "?");
    await userEvent.click(screen.getByLabelText(t("marker.kind.water")));
    expect(on_map("Lunch!")).toBeInTheDocument();
    expect(card()).toHaveTextContent(
      "Lunch!WaterNot on a routeFlat rocks?Drag",
    );
    await waitFor(() => expect(calls().at(-1)).toEqual(["set_marker", {
      ...lunch, name: "Lunch!", notes: "Flat rocks?", kind: "water",
    }]));
    await userEvent.click(row("Lunch!"));
    expect(title_field("water")).toBeNull();
  });

  it("leads from the map to a closed panel", async () => {
    const on_show_panel = vi.fn();
    mount_with({ on_show_panel, panel_open: false }, lunch);
    fireEvent.click(on_map("Lunch")!);
    expect(on_show_panel).not.toHaveBeenCalled();
    await userEvent.click(
      screen.getByRole("button", { name: t("marker.edit") }),
    );
    expect(on_show_panel).toHaveBeenCalled();
  });

  it("brings its row into view unless opened on the profile", async () => {
    mount("side", lunch);
    act_bridge(() => window.doc!.set_marker_passes("m1", [pass("r1", 3.8)]));
    await userEvent.click(screen.getByRole("button", { name: "North Pass" }));
    const scroll = vi.spyOn(Element.prototype, "scrollIntoView");
    const flag = screen.getByRole("button", { name: "Flag Lunch" });
    await userEvent.click(flag);
    expect(card()).toBeInTheDocument();
    expect(scroll).not.toHaveBeenCalled();
    await userEvent.click(flag);

    fireEvent.click(on_map("Lunch")!);
    expect(scroll.mock.contexts).toEqual([document.getElementById("m1")]);
    scroll.mockRestore();
  });

  it("can be dragged only while it is open", async () => {
    const enable = vi.spyOn(leaflet.Handler.prototype, "enable");
    const handlers = () => enable.mock.contexts
      .filter((handler) => "_marker" in (handler as object));
    mount("side", lunch);
    expect(handlers()).toEqual([]);
    fireEvent.click(on_map("Lunch")!);
    const { _marker: marker } =
      handlers().at(-1) as unknown as { _marker: leaflet.Marker };
    enable.mockRestore();

    act(() => { marker.setLatLng([53.03, 18.03]).fire("dragend"); });
    await waitFor(() => expect(calls()).toEqual([["set_marker", {
      ...lunch, lat: 53.03, long: expect.closeTo(18.03),
    }]]));
    expect(title_field("food")).toBeInTheDocument();
  });

  it("makes one step to undo of all changes while it is open", async () => {
    mount("side", lunch);
    for (const title of ["Lunch", "Lunch!"]) {
      await userEvent.click(row(title));
      await userEvent.type(title_field("food")!, "!");
      await userEvent.type(screen.getByLabelText(t("marker.note")), "?");
      await userEvent.click(in_card("marker.apply"));
      expect(card()).toBeNull();
      expect(title_field("food")).toBeNull();
    }
    expect(row("Lunch!!")).toBeInTheDocument();
    await waitFor(() => expect(dispatch.mock.calls.map(([name]) => name))
      .toEqual([
        "end_step", "set_marker", "set_marker",
        "end_step", "set_marker", "set_marker",
      ]));
  });

  it("takes the changes back from both places", async () => {
    mount("side", lunch);
    for (const cancel of [in_card, in_row]) {
      await userEvent.click(row("Lunch"));
      await userEvent.type(title_field("food")!, "!");
      await userEvent.click(screen.getByLabelText(t("marker.kind.water")));
      await userEvent.click(cancel("marker.cancel"));
      expect(card()).toBeNull();
      expect(row("Lunch")).toBeInTheDocument();
      await waitFor(() =>
        expect(calls().at(-1)).toEqual(["set_marker", lunch]));
    }
    /* All of it has to be one step, or something is left to undo. */
    expect(dispatch.mock.calls.filter(([name]) => name === "end_step"))
      .toHaveLength(2);

    dispatch.mockClear();
    await userEvent.click(row("Lunch"));
    await userEvent.click(in_row("marker.cancel"));
    await waitFor(() => expect(dispatch.mock.calls).toEqual([["end_step"]]));
  });

  it("drops a new one that is cancelled", async () => {
    mount();
    await add_here();
    await userEvent.keyboard("Tarn");
    await userEvent.click(in_card("marker.cancel"));
    expect(on_map("Tarn")).toBeNull();
    expect(rows()).toEqual([]);
    await waitFor(() => expect(calls().at(-1))
      .toEqual(["remove_marker", expect.any(String)]));
    expect(dispatch).not.toHaveBeenCalledWith("end_step");
  });

  it("stays open when an undo changes the markers", async () => {
    mount("side", lunch);
    await userEvent.click(row("Lunch"));
    act_bridge(() => window.doc!.set_markers([{ ...lunch, name: "Dinner" }]));
    expect(title_field("food")).toHaveValue("Dinner");
    act_bridge(() => window.doc!.set_markers([]));
    act_bridge(() => window.doc!.set_markers([lunch]));
    expect(title_field("food")).toBeNull();
  });

  it("deletes one only after a confirmation", async () => {
    mount("side", lunch);
    await userEvent.click(row("Lunch"));
    /* The first dialog takes most of the default second to open. */
    const find_dialog = () =>
      screen.findByRole("dialog", {}, { timeout: 4000 });
    await userEvent.click(in_row("marker.delete"));
    let dialog = await find_dialog();
    await userEvent.click(
      within(dialog).getByRole("button", { name: t("dialog.cancel") }),
    );
    expect(on_map("Lunch")).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    await userEvent.click(in_card("marker.delete"));
    dialog = await find_dialog();
    await userEvent.click(
      within(dialog).getByRole("button", { name: t("dialog.delete") }),
    );
    await waitFor(() => expect(on_map("Lunch")).toBeNull());
    await waitFor(() =>
      expect(calls()).toEqual([["remove_marker", "m1"]]));
  });

  it("copies a point of interest", async () => {
    mount();
    act_bridge(() => window.doc!.set_route_poi("r1", [{
      osm_type: "n", osm_id: 7, lat: 53.02, long: 18.02,
      osm_tags: { tourism: "alpine_hut", name: "Heron Hut" },
      dist_m: 7000, off_m: 70,
    }]));
    act_bridge(() => window.doc!.set_shown_poi(["sleep"]));
    fireEvent.click(on_map("Heron Hut")!);
    await userEvent.click(
      within(screen.getByRole("region", { name: t("poi.label") }))
        .getByRole("button", { name: t("marker.add") }),
    );
    await waitFor(() => expect(calls()).toEqual([["set_marker", {
      id: expect.any(String), lat: 53.02, long: 18.02, kind: "camp",
      name: "Heron Hut", notes: "",
    }]]));
    expect(title_field("camp")).toHaveValue("Heron Hut");
  });

  it("lists them along the routes, those on none at the end", () => {
    mount("side", car, lunch, { ...lunch, id: "m3", name: "Packs" });
    act_bridge(() => {
      window.doc!.set_marker_passes("m1", [pass("r1", 3.8), pass("r2", 1)]);
      window.doc!.set_marker_passes("m3", [pass("r2", 3.1), pass("r2", 9.7)]);
      window.doc!.set_marker_passes("m2", [pass("gone", 1)]);
    });
    expect(rows()).toEqual([
      "Lunch3.80 km into North Pass",
      "Packs3.10 km and 9.70 km into Grey Peak",
      `${t("marker.kind.other")}${t("marker.off_routes")}`,
    ]);
  });

  it("gives the place on the selected route in the details", async () => {
    mount("side", lunch);
    act_bridge(() => window.doc!.set_marker_passes(
      "m1", [pass("r1", 3.8), pass("r2", 1, 70)],
    ));
    fireEvent.click(on_map("Lunch")!);
    expect(card()).toHaveTextContent(
      "Food, 2,059 m3.80 km into North PassOn the routeFlat rocks"
    );
    await userEvent.click(screen.getByRole("button", { name: "Grey Peak" }));
    expect(card()).toHaveTextContent(
      "Food1.00 km into Grey Peak70 m off the route"
    );
  });

  it("zooms to a route unless it is hidden", async () => {
    mount();
    await userEvent.click(screen.getByRole("button", { name: "North Pass" }));
    const fit = vi.spyOn(leaflet.Map.prototype, "fitBounds");
    const zoom_to = screen.getByRole("button", { name: t("doc.zoom_to") });
    await userEvent.click(zoom_to);
    expect(fit).toHaveBeenCalledExactlyOnceWith(
      leaflet.latLngBounds([53, 18], [53.1, 18.1]), expect.anything(),
    );
    fit.mockRestore();
    act_bridge(() => window.doc!.set_route_hidden("r1", true));
    expect(zoom_to).toBeDisabled();
  });

  it("zooms to a marker but never out", async () => {
    mount("side", lunch);
    await userEvent.click(row("Lunch"));
    const fit = vi.spyOn(leaflet.Map.prototype, "fitBounds");
    const zoom_to = screen.getByRole("button", { name: t("doc.zoom_to") });
    await userEvent.click(zoom_to);
    const map = fit.mock.contexts[0] as leaflet.Map;
    expect(map.getZoom()).toBe(16);
    expect(map.getCenter().distanceTo([53, 18])).toBeLessThan(5);
    act(() => { map.setZoom(18, { animate: false }); });
    await userEvent.click(zoom_to);
    expect(map.getZoom()).toBe(18);
    fit.mockRestore();
  });

  it("hides them from the list and shows them again", async () => {
    mount("side", lunch);
    await userEvent.click(
      screen.getByRole("button", { name: t("marker.hide") }),
    );
    expect(on_map("Lunch")).toBeNull();
    await waitFor(() => expect(dispatch)
      .toHaveBeenLastCalledWith("set_shown_poi", []));
    await userEvent.click(
      screen.getByRole("button", { name: t("marker.show") }),
    );
    expect(on_map("Lunch")).toBeInTheDocument();
  });

  it("hides them with the filter and shows them from the list", async () => {
    mount("side", lunch);
    await userEvent.click(
      screen.getByRole("button", { name: t("poi.filter") }),
    );
    await userEvent.click(
      screen.getByRole("menuitemcheckbox", { name: t("marker.filter") }),
    );
    await userEvent.keyboard("{Escape}");
    expect(on_map("Lunch")).toBeNull();
    expect(rows()).toHaveLength(1);
    await waitFor(() => expect(dispatch)
      .toHaveBeenLastCalledWith("set_shown_poi", []));

    await userEvent.click(
      screen.getByRole("button", { name: t("marker.show") }),
    );
    expect(on_map("Lunch")).toBeInTheDocument();
    await waitFor(() => expect(dispatch)
      .toHaveBeenLastCalledWith("set_shown_poi", ["markers"]));
  });

  it("opens in the sheet of a small window", async () => {
    const { container } = mount("single", lunch);
    const list = container.querySelector(".doc-stack");
    await userEvent.click(row("Lunch"));
    const pane = screen.getByRole("region", { name: t("marker.selected") });
    expect(container.querySelector(".side-panel")).toContainElement(pane);
    expect(list).not.toBeVisible();
    await userEvent.type(title_field("food")!, "!");
    await userEvent.click(screen.getByLabelText(t("poi.close")));
    expect(list).toBeVisible();

    fireEvent.click(on_map("Lunch!")!);
    expect(title_field("food")).toHaveValue("Lunch!");
    expect(card()).toBeNull();
    expect(list).not.toBeVisible();
  });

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
