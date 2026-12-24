/* The profile chart paints on a canvas, so it copies the theme colors out of
 * CSS when it is built. jsdom has no canvas; a stub stands in for uPlot and
 * records the options each chart was built with.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, waitFor } from "@testing-library/react";
import { webDarkTheme, webLightTheme } from "@fluentui/react-components";
import type uPlot from "uplot";
import { App } from "../../src/ui/app";
import { act_bridge } from "./test-utils";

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

describe("route profile theme", () => {
  beforeEach(() => {
    built.length = 0;
    destroy.mockClear();
    /* jsdom lays nothing out, and the chart waits for a real size. */
    vi.spyOn(Element.prototype, "clientWidth", "get").mockReturnValue(600);
    vi.spyOn(Element.prototype, "clientHeight", "get").mockReturnValue(160);
  });
  afterEach(() => { vi.restoreAllMocks(); });

  it("rebuilds the chart in the new colors on a theme switch", async () => {
    render(<App />);
    act_bridge(() => {
      window.set_theme_mode("light");
      window.doc!.add_route_card("route-1", "Leg", "", track, null);
    });
    await waitFor(() => expect(built).toHaveLength(1));
    expect(built[0]!.axes![0]!.grid!.stroke)
      .toBe(webLightTheme.colorNeutralStroke2);

    act_bridge(() => window.set_theme_mode("dark"));
    await waitFor(() => expect(built).toHaveLength(2));
    expect(destroy).toHaveBeenCalledTimes(1);
    expect(built[1]!.axes![0]!.grid!.stroke)
      .toBe(webDarkTheme.colorNeutralStroke2);
  });
});
