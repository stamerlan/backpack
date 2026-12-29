/* Drawing a route: how it starts, its controls and what comes after it. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { FluentProvider, webLightTheme } from "@fluentui/react-components";
import { Doc, type Layout } from "../../src/ui/doc";
import type { Drawing } from "../../src/ui/draw-bar";
import { dist_str } from "../../src/ui/i18n";
import type { TrackPoint } from "../../src/ui/route-map";
import type { RouteStats } from "../../src/ui/route-row";
import { act_bridge, t } from "./test-utils";

vi.hoisted(() => {
  Object.assign(SVGSVGElement.prototype, { createSVGRect: () => {} });
});

/* jsdom has no canvas to draw it on. */
vi.mock("../../src/ui/route-profile", () => ({ RouteProfile: () => null }));

const track: TrackPoint[] = [53, 53.1].map((lat) => ({
  lat, long: 18, elev_m: 0, slope: 0, dist_m: 0, dur_s: 0,
}));
const stats: RouteStats = {
  dist_m: 7700, dur_s: 3600, ascent_m: 10, descent_m: 10, vertical_m: 20,
  elev_min_m: 0, elev_max_m: 10, elev_net_m: 0, elev_mean_m: 5,
};
const start: Drawing = {
  route_id: null, track: [], stats: null, points: [], pending: [],
  rejected: null, failed: false, can_finish: false,
};
const line: Drawing = {
  ...start, track, stats, points: track, can_finish: true,
};

describe("drawing a route", () => {
  const dispatch = vi.spyOn(window.pywebview!.api, "dispatch");
  const on_show_panel = vi.fn();
  let lay_out: () => void = () => {};
  const button = (key: string): HTMLElement =>
    screen.getByRole("button", { name: t(key) });

  beforeEach(() => {
    dispatch.mockClear();
    on_show_panel.mockClear();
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

  function mount(layout: Layout = "side", panel_open = true) {
    const view = render(
      <FluentProvider theme={webLightTheme}>
        <Doc
          layout={layout}
          panel_open={panel_open}
          on_title_change={() => {}}
          on_show_panel={on_show_panel}
        />
      </FluentProvider>,
    );
    act(() => lay_out());
    return view;
  }

  function add_route(id: string, title: string): void {
    act_bridge(() => window.doc!.add_route_card(id, title, "", track, stats));
  }

  function draw(drawing: Drawing | null): void {
    act_bridge(() => window.doc!.set_drawing(drawing));
  }

  it("starts from an empty trip and from the list", async () => {
    const user = userEvent.setup();
    mount("single");
    await user.click(button("draw.start"));
    expect(dispatch).toHaveBeenLastCalledWith("start_drawing", null);
    expect(on_show_panel).toHaveBeenCalled();
    add_route("r1", "Day 1");
    await user.click(button("draw.start"));
    expect(dispatch).toHaveBeenCalledTimes(2);
  });

  it("extends and exports the selected route", async () => {
    const user = userEvent.setup();
    mount();
    add_route("r1", "Day 1");
    await user.click(screen.getByRole("button", { name: "Day 1" }));
    await user.click(button("route_row.export"));
    expect(dispatch).toHaveBeenLastCalledWith("export_route", "r1");
    await user.click(button("route_row.extend"));
    expect(dispatch).toHaveBeenLastCalledWith("start_drawing", "r1");

    draw({ ...line, route_id: "r1", points: track.slice(1) });
    /* Its row shows the drawing, with nothing to take back yet. */
    const row = screen.getByRole("region", { name: t("draw.label") });
    expect(within(row).getByText("Day 1")).toBeInTheDocument();
    expect(button("draw.undo")).toBeDisabled();
    expect(screen.queryByDisplayValue("Day 1")).not.toBeInTheDocument();
  });

  it("offers neither for a route without a line", async () => {
    const user = userEvent.setup();
    mount();
    act_bridge(() => window.doc!.add_route_card("r1", "Day", "", [], null));
    await user.click(screen.getByRole("button", { name: "Day" }));
    expect(screen.queryByText(t("route_row.extend"))).not.toBeInTheDocument();
    expect(screen.queryByText(t("route_row.export"))).not.toBeInTheDocument();
  });

  it("shows how far the line is and what comes next", async () => {
    const user = userEvent.setup();
    mount();
    draw(start);
    expect(screen.getByText(t("draw.pick_start"))).toBeInTheDocument();
    expect(screen.getByText(t("draw.profile_later"))).toBeInTheDocument();
    expect(button("draw.undo")).toBeDisabled();
    expect(button("draw.done")).toBeDisabled();
    draw(line);
    expect(screen.getByText(t("draw.pick_next"))).toBeInTheDocument();
    expect(screen.getByText(dist_str(stats.dist_m))).toBeInTheDocument();
    await user.click(button("draw.undo"));
    await user.click(button("draw.done"));
    await user.click(button("dialog.cancel"));
    expect(dispatch.mock.calls.map(([name]) => name))
      .toEqual(["undo", "finish_drawing", "cancel_drawing"]);
  });

  it("offers a way on when a point has no trail or did not load", async () => {
    const user = userEvent.setup();
    mount();
    const rejected = { lat: 1, long: 2 };
    draw({ ...line, rejected });
    expect(screen.getByRole("alert")).toHaveTextContent(t("draw.no_trail"));
    await user.click(button("draw.go_straight"));
    expect(dispatch).toHaveBeenLastCalledWith(
      "add_drawing_point", rejected, true,
    );
    draw({ ...line, pending: [rejected], failed: true, can_finish: false });
    expect(screen.getByRole("alert")).toHaveTextContent(t("draw.failed"));
    await user.click(button("draw.retry"));
    expect(dispatch).toHaveBeenLastCalledWith("retry_drawing");
  });

  it("keeps the other routes out of reach until it is over", () => {
    mount();
    add_route("r1", "Day 1");
    draw(start);
    const other = screen.getByText("Day 1");
    expect(other.closest("[inert]")).not.toBeNull();
    expect(screen.queryByText(`+ ${t("doc.add_route")}`))
      .not.toBeInTheDocument();
    draw(null);
    expect(other.closest("[inert]")).toBeNull();
  });

  it("listens to Enter and Escape unless a control has them", async () => {
    mount();
    fireEvent.keyDown(document.body, { key: "Escape" });
    draw(line);
    fireEvent.keyDown(button("draw.undo"), { key: "Enter" });
    fireEvent.keyDown(screen.getAllByRole("radio")[0]!, { key: "Enter" });
    fireEvent.keyDown(document.body, { key: "Escape" });
    await vi.waitFor(() =>
      expect(dispatch.mock.calls.map(([name]) => name))
        .toEqual(["finish_drawing", "cancel_drawing"]));
  });

  it("opens the new route with its title ready to type", () => {
    mount();
    draw(line);
    add_route("r1", "");
    act_bridge(() => window.doc!.open_route("r1", true));
    draw(null);
    expect(screen.getByPlaceholderText(t("route_row.untitled"))).toHaveFocus();
  });

  it("has its controls in the sheet, or over the map without one", () => {
    const view = mount("single");
    draw(line);
    const bar = (): HTMLElement =>
      screen.getByRole("group", { name: t("draw.label") });
    expect(bar().closest(".side-panel")).not.toBeNull();
    view.unmount();
    mount("single", false);
    draw(line);
    expect(bar().closest(".route-map")).not.toBeNull();
  });
});
