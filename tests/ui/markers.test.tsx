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
import { flushSync } from "react-dom";
import userEvent from "@testing-library/user-event";
import { FluentProvider, webLightTheme } from "@fluentui/react-components";
import * as leaflet from "leaflet";
import { DialogHost } from "../../src/ui/dialog-host";
import { Doc, type Layout } from "../../src/ui/doc";
import type { Marker, MarkerPass } from "../../src/ui/markers";
import type { TrackPoint } from "../../src/ui/route-map";
import { act_bridge, t } from "./test-utils";

vi.hoisted(() => {
  Object.assign(SVGSVGElement.prototype, { createSVGRect: () => {} });
});

/* jsdom has no canvas to draw it on. */
vi.mock("../../src/ui/route-profile", () => ({ RouteProfile: () => null }));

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
    const view = render(
      <FluentProvider theme={webLightTheme}>
        <Doc
          layout={layout}
          panel_open
          on_title_change={() => {}}
          on_show_panel={() => {}}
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
    return screen.getByRole("form", { name: t("marker.new_title") });
  }

  async function edit_lunch() {
    fireEvent.click(on_map("Lunch")!);
    await userEvent.click(
      screen.getByRole("button", { name: t("marker.edit") }),
    );
    return screen.getByRole("form", { name: t("marker.edit_title") });
  }

  it("adds one where the map was right-clicked", async () => {
    mount();
    const form = await add_here();
    const name = within(form).getByLabelText(t("marker.name"));
    await userEvent.type(name, "Tarn");
    await userEvent.click(within(form).getByLabelText(t("marker.kind.camp")));
    await userEvent.type(name, "{Enter}");

    expect(form).not.toBeInTheDocument();
    expect(on_map("Tarn")).toBeInTheDocument();
    await waitFor(() => expect(calls().at(-1)).toEqual(["set_marker", {
      id: expect.any(String), lat: expect.closeTo(53.05, 1),
      long: expect.closeTo(18.05, 1), kind: "camp", name: "Tarn", notes: "",
    }]));
    expect(new Set(calls().map(([, marker]) => (marker as Marker).id)).size)
      .toBe(1);
  });

  it("takes a new one back on cancel", async () => {
    mount();
    const form = await add_here();
    await userEvent.type(within(form).getByLabelText(t("marker.name")), "Tarn");
    await userEvent.click(
      within(form).getByRole("button", { name: t("dialog.cancel") }),
    );
    expect(form).not.toBeInTheDocument();
    expect(rows()).toEqual([]);
    expect(on_map("Tarn")).toBeNull();
    const { id } = calls()[0]![1] as Marker;
    await waitFor(() =>
      expect(calls().at(-1)).toEqual(["remove_marker", id]));
  });

  it("restores what it was before the edit on cancel", async () => {
    mount("side", lunch);
    const form = await edit_lunch();
    await userEvent.type(within(form).getByLabelText(t("marker.name")), "!");
    await userEvent.type(within(form).getByLabelText(t("marker.note")), "?");
    await userEvent.click(within(form).getByLabelText(t("marker.kind.water")));
    expect(on_map("Lunch!")).toBeInTheDocument();
    await waitFor(() => expect(calls().at(-1)).toEqual(["set_marker", {
      ...lunch, name: "Lunch!", notes: "Flat rocks?", kind: "water",
    }]));

    await userEvent.click(
      within(form).getByRole("button", { name: t("dialog.cancel") }),
    );
    expect(screen.getByRole("region", { name: t("marker.label") }))
      .toHaveTextContent("Flat rocks");
    expect(on_map("Lunch")).toBeInTheDocument();
    await waitFor(() =>
      expect(calls().at(-1)).toEqual(["set_marker", lunch]));
  });

  /* A browser lets React update before the click has bubbled up to the map,
   * which then sees it come from a button that is no longer in the popup.
   */
  it("keeps the details open when a click there replaces them", () => {
    mount("side", lunch);
    fireEvent.click(on_map("Lunch")!);
    const click = (name: string): void => {
      const button = screen.getByRole("button", { name });
      button.closest(".leaflet-popup-content")!
        .addEventListener("click", () => flushSync(() => {}));
      fireEvent.click(button);
    };
    click(t("marker.edit"));
    expect(screen.getByRole("form", { name: t("marker.edit_title") }))
      .toBeInTheDocument();
    click(t("dialog.cancel"));
    expect(screen.getByRole("region", { name: t("marker.label") }))
      .toBeInTheDocument();
  });

  it("cancels only what was done since the form opened", async () => {
    mount("side", lunch);
    const form = await edit_lunch();
    await userEvent.type(within(form).getByLabelText(t("marker.name")), "!");
    await userEvent.click(
      within(form).getByRole("button", { name: t("marker.done") }),
    );
    await userEvent.click(
      screen.getByRole("button", { name: t("marker.edit") }),
    );
    await userEvent.click(
      screen.getByRole("button", { name: t("dialog.cancel") }),
    );
    expect(on_map("Lunch!")).toBeInTheDocument();
  });

  it("can be dragged only while its form is open", async () => {
    const enable = vi.spyOn(leaflet.Handler.prototype, "enable");
    const of_marker = (): number =>
      enable.mock.contexts
        .filter((handler) => "_marker" in (handler as object)).length;
    mount("side", lunch);
    fireEvent.click(on_map("Lunch")!);
    expect(of_marker()).toBe(0);
    await userEvent.click(
      screen.getByRole("button", { name: t("marker.edit") }),
    );
    expect(of_marker()).toBeGreaterThan(0);
    enable.mockRestore();
  });

  it("makes a step to undo of each edit in the form", async () => {
    const user = userEvent.setup();
    mount("side", lunch);
    await edit_lunch();
    await user.type(screen.getByLabelText(t("marker.name")), "!");
    await user.type(screen.getByLabelText(t("marker.note")), "?");
    await user.click(screen.getByText(t("marker.done")));
    expect(dispatch.mock.calls.map(([name]) => name))
      .toEqual(["end_step", "set_marker", "set_marker"]);
  });

  it("closes the form when an undo changes the markers", async () => {
    mount("side", lunch);
    await edit_lunch();
    act_bridge(() => window.doc!.set_markers([{ ...lunch, name: "Dinner" }]));
    expect(screen.queryByLabelText(t("marker.name"))).not.toBeInTheDocument();
    expect(screen.getByText(t("marker.edit"))).toBeInTheDocument();
  });

  it("deletes one only after a confirmation", async () => {
    mount("side", lunch);
    fireEvent.click(on_map("Lunch")!);
    const remove = screen.getByRole("button", { name: t("marker.delete") });
    /* The first dialog takes most of the default second to open. */
    const find_dialog = () =>
      screen.findByRole("dialog", {}, { timeout: 4000 });
    await userEvent.click(remove);
    let dialog = await find_dialog();
    await userEvent.click(
      within(dialog).getByRole("button", { name: t("dialog.cancel") }),
    );
    expect(on_map("Lunch")).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    await userEvent.click(remove);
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
      screen.getByRole("button", { name: t("marker.add") }),
    );
    await waitFor(() => expect(calls()).toEqual([["set_marker", {
      id: expect.any(String), lat: 53.02, long: 18.02, kind: "camp",
      name: "Heron Hut", notes: "",
    }]]));
    expect(screen.getByRole("form", { name: t("marker.new_title") }))
      .toBeInTheDocument();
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
    const card = screen.getByRole("region", { name: t("marker.label") });
    expect(card).toHaveTextContent(
      "Food, 2,059 m3.80 km into North PassOn the routeFlat rocks"
    );
    await userEvent.click(screen.getByRole("button", { name: "Grey Peak" }));
    expect(card).toHaveTextContent(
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
    act_bridge(() => window.doc!.set_route_hidden("r1", true));
    expect(zoom_to).toBeDisabled();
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
    await userEvent.click(within(
      screen.getByRole("region", { name: t("marker.list") }),
    ).getByRole("button", { name: /^Lunch/ }));
    expect(container.querySelector(".side-panel")).toContainElement(
      screen.getByRole("region", { name: t("marker.label") }),
    );
    expect(container.querySelector(".doc-stack")).not.toBeVisible();
    await userEvent.click(screen.getByLabelText(t("poi.close")));
    expect(container.querySelector(".doc-stack")).toBeVisible();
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
