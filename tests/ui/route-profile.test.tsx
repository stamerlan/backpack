/* The profile chart paints on a canvas, so it copies the theme colors and unit
 * labels when it is built and needs a new chart to change them. jsdom has no
 * canvas; a stub stands in for uPlot and records the options each chart was
 * built with.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { webDarkTheme, webLightTheme } from "@fluentui/react-components";
import type uPlot from "uplot";
import { App } from "../../src/ui/app";
import { act_bridge, reset_locale, set_locale, t } from "./test-utils";

const { built, destroy } = vi.hoisted(() => ({
  built: [] as uPlot.Options[],
  destroy: vi.fn(),
}));

vi.mock("uplot", () => ({
  default: class {
    destroy = destroy;
    setData() {}
    setSize() {}
    constructor(options: uPlot.Options) {
      built.push(options);
    }
  },
}));

const track = [
  { lat: 47, long: 11, dist_m: 0, dur_s: 0, elev_m: 900, slope: 0 },
  { lat: 47.01, long: 11, dist_m: 1000, dur_s: 900, elev_m: 950, slope: 5 },
];

function select_route(): void {
  fireEvent.click(screen.getByRole("button", { name: "Leg" }));
}

describe("route profile rebuild", () => {
  beforeEach(() => {
    built.length = 0;
    destroy.mockClear();
    /* jsdom lays nothing out, and the chart waits for a real size. */
    vi.spyOn(Element.prototype, "clientWidth", "get").mockReturnValue(600);
    vi.spyOn(Element.prototype, "clientHeight", "get").mockReturnValue(160);
  });
  afterEach(async () => {
    /* Unmount first, or the reset would rebuild this test's chart. */
    cleanup();
    vi.restoreAllMocks();
    await reset_locale();
  });

  it("rebuilds the chart in the new colors on a theme switch", async () => {
    render(<App />);
    act_bridge(() => {
      window.set_theme_mode("light");
      window.doc!.add_route_card("route-1", "Leg", "", track, null);
    });
    select_route();
    await waitFor(() => expect(built).toHaveLength(1));
    expect(built[0]!.axes![0]!.grid!.stroke)
      .toBe(webLightTheme.colorNeutralStroke2);

    act_bridge(() => window.set_theme_mode("dark"));
    await waitFor(() => expect(built).toHaveLength(2));
    expect(destroy).toHaveBeenCalledTimes(1);
    expect(built[1]!.axes![0]!.grid!.stroke)
      .toBe(webDarkTheme.colorNeutralStroke2);
  });

  it("relabels the axis when only the language changes", async () => {
    render(<App />);
    act_bridge(() =>
      window.doc!.add_route_card("route-1", "Leg", "", track, null));
    select_route();
    await waitFor(() => expect(built).toHaveLength(1));

    await set_locale("ru", "metric");
    await waitFor(() => expect(built).toHaveLength(2));
    const values = built[1]!.axes![0]!.values as unknown as
      (u: null, splits: number[]) => string[];
    expect(values(null, [0, 1])).toEqual([
      `0 ${t("units.m")}`, `1 ${t("units.km")}`,
    ]);
  });

  it("keeps the chart when an edit re-renders the card", async () => {
    render(<App />);
    act_bridge(() =>
      window.doc!.add_route_card("route-1", "Leg", "", track, null));
    select_route();
    await waitFor(() => expect(built).toHaveLength(1));
    act_bridge(() => window.doc!.set_route_card("route-1", "Renamed", ""));
    expect(destroy).not.toHaveBeenCalled();
  });
});
