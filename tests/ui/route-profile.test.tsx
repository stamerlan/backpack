/* The profile chart paints on a canvas, so it copies the theme colors and unit
 * labels when it is built and needs a new chart to change them. jsdom has no
 * canvas; a stub stands in for uPlot and records the options each chart was
 * built with.
 */
import { createRef } from "react";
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
import {
  RouteProfile,
  type ProfileFlag,
  type RouteProfileApi,
} from "../../src/ui/route-profile";
import { act_bridge, reset_locale, set_locale, t } from "./test-utils";

const { built, destroy, scale, set_cursor } = vi.hoisted(() => ({
  built: [] as uPlot.Options[],
  destroy: vi.fn(),
  scale: { min: 0, max: 1 },
  set_cursor: vi.fn(),
}));

vi.mock("uplot", () => ({
  default: class {
    destroy = destroy;
    setData() {}
    setSize() { this.run("draw"); }
    setCursor = set_cursor;
    scales = { x: scale };
    over = document.createElement("div");
    valToPos = (value: number) => value * 500;
    constructor(
      readonly options: uPlot.Options,
      readonly data: uPlot.AlignedData,
      host: HTMLElement,
    ) {
      built.push(options);
      host.append(this.over);
      this.run("init");
      this.run("draw");
    }
    run(hook: "init" | "draw") {
      for (const { hooks } of this.options.plugins!)
        (hooks[hook] as ((plot: unknown) => void) | undefined)?.(this);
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

beforeEach(() => {
  built.length = 0;
  destroy.mockClear();
  set_cursor.mockClear();
  /* jsdom lays nothing out, and the chart waits for a real size. */
  vi.spyOn(Element.prototype, "clientWidth", "get").mockReturnValue(600);
  vi.spyOn(Element.prototype, "clientHeight", "get").mockReturnValue(160);
});

describe("route profile cursor", () => {
  afterEach(() => { Object.assign(scale, { min: 0, max: 1 }); });

  async function mount_profile(): Promise<RouteProfileApi> {
    const ref = createRef<RouteProfileApi>();
    render(
      <RouteProfile
        track={track} flags={[]} on_hover={() => {}} on_leave={() => {}}
        ref={ref}
      />,
    );
    await waitFor(() => expect(built).toHaveLength(1));
    return ref.current!;
  }

  it("goes to the sample it is given and away again", async () => {
    const profile = await mount_profile();
    profile.set_cursor(1);
    expect(set_cursor).toHaveBeenLastCalledWith({ left: 500, top: 0 });
    profile.set_cursor(null);
    expect(set_cursor).toHaveBeenLastCalledWith({ left: -10, top: 0 });
  });

  it("hides for a sample outside the zoomed range", async () => {
    const profile = await mount_profile();
    scale.max = 0.5;
    profile.set_cursor(1);
    expect(set_cursor).toHaveBeenLastCalledWith({ left: -10, top: 0 });
  });
});

describe("route profile flags", () => {
  afterEach(() => { Object.assign(scale, { min: 0, max: 1 }); });

  const flag: ProfileFlag = {
    dist_m: 800, icon: "marker-food", label: "Lunch", opened: false,
    on_click: vi.fn(),
  };

  function profile(flags: ProfileFlag[]) {
    return (
      <RouteProfile
        track={track} flags={flags} on_hover={() => {}} on_leave={() => {}}
      />
    );
  }

  /* The space above the chart. */
  function top(): number {
    const padding = built[0]!.padding![0] as unknown as () => number;
    return padding();
  }

  it("stand where the route passes the markers", async () => {
    const view = render(profile([]));
    await waitFor(() => expect(built).toHaveLength(1));
    const plain = top();

    view.rerender(profile([flag]));
    const button = screen.getByRole("button", { name: "Lunch" });
    expect(button).toHaveStyle({ left: "400px" });
    expect(top()).toBeGreaterThan(plain);
    fireEvent.click(button);
    expect(flag.on_click).toHaveBeenCalledOnce();

    view.rerender(profile([]));
    expect(button).not.toBeInTheDocument();
  });

  it("leave when the chart is zoomed in elsewhere", async () => {
    scale.max = 0.5;
    render(profile([flag, { ...flag, dist_m: 300, label: "Water" }]));
    await waitFor(() => expect(built).toHaveLength(1));
    expect(screen.queryByLabelText("Lunch")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Water")).toBeInTheDocument();
  });
});

describe("route profile rebuild", () => {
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
