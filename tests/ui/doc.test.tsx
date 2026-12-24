import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { FluentProvider, webLightTheme } from "@fluentui/react-components";
import { Doc } from "../../src/ui/doc";
import { DialogHost } from "../../src/ui/dialog-host";
import type { RouteStats } from "../../src/ui/route-card";
import { dist_str, elev_str } from "../../src/ui/i18n";
import { act_bridge, t } from "./test-utils";

function mount_host(on_title_change: (title: string) => void = () => {}) {
  return render(
    <FluentProvider theme={webLightTheme}>
      <Doc panel_open on_title_change={on_title_change} />
      <DialogHost />
    </FluentProvider>,
  );
}

const sample_stats: RouteStats = {
  dist_m: 12340,
  dur_s: 3 * 3600 + 45 * 60,
  ascent_m: 512.4,
  descent_m: 488.1,
  vertical_m: 1000.5,
  elev_min_m: 100,
  elev_max_m: 400,
  elev_net_m: 24,
  elev_mean_m: 250,
};

describe("document view", () => {
  const dispatch = vi.spyOn(window.pywebview!.api, "dispatch");
  beforeEach(() => { dispatch.mockClear(); });

  it("adds a trip card with its title and notes", async () => {
    mount_host();
    act_bridge(() =>
      window.doc!.add_trip_card("trip-1", "Alps hike", "Three days out"),
    );
    expect(await screen.findByDisplayValue("Alps hike")).toBeInTheDocument();
    expect(screen.getByDisplayValue("Three days out")).toBeInTheDocument();
  });

  it("appends cards in the order they arrive", async () => {
    mount_host();
    act_bridge(() => {
      window.doc!.add_trip_card("trip-1", "First", "");
      window.doc!.add_trip_card("trip-2", "Second", "");
    });
    expect(await screen.findByDisplayValue("First")).toBeInTheDocument();
    expect(screen.getByDisplayValue("Second")).toBeInTheDocument();
  });

  it("clears every card", async () => {
    mount_host();
    act_bridge(() => window.doc!.add_trip_card("trip-1", "Doomed", ""));
    await screen.findByDisplayValue("Doomed");
    act_bridge(() => window.doc!.clear());
    await waitFor(() =>
      expect(screen.queryByDisplayValue("Doomed")).not.toBeInTheDocument()
    );
  });

  it("reports a new trip card title to the app bar", async () => {
    const on_title_change = vi.fn();
    mount_host(on_title_change);
    act_bridge(() =>
      window.doc!.add_trip_card("trip-1", "Alps hike", ""),
    );
    await screen.findByDisplayValue("Alps hike");
    await waitFor(() =>
      expect(on_title_change).toHaveBeenCalledWith("Alps hike")
    );
  });

  it("clears the app bar title when the document is cleared", async () => {
    const on_title_change = vi.fn();
    mount_host(on_title_change);
    act_bridge(() =>
      window.doc!.add_trip_card("trip-1", "Alps hike", ""),
    );
    await screen.findByDisplayValue("Alps hike");
    act_bridge(() => window.doc!.clear());
    await waitFor(() => expect(on_title_change).toHaveBeenLastCalledWith(""));
  });

  it("streams the app bar title as the trip title is edited", async () => {
    const user = userEvent.setup();
    const on_title_change = vi.fn();
    mount_host(on_title_change);
    act_bridge(() => window.doc!.add_trip_card("trip-1", "", ""));
    const field = await screen.findByPlaceholderText(t("common.untitled_trip"));
    await user.type(field, "Hi");
    expect(on_title_change).toHaveBeenLastCalledWith("Hi");
  });

  it("sends trip edits to the backend while the field has focus", async () => {
    const user = userEvent.setup();
    const { container } = mount_host();
    act_bridge(() => window.doc!.add_trip_card("trip-1", "Alps", "Hut"));
    const title = await screen.findByDisplayValue("Alps");
    await user.type(title, "!");
    expect(title).toHaveFocus();
    expect(dispatch).toHaveBeenLastCalledWith(
      "set_trip_info", "trip-1", "Alps!", "Hut",
    );
    await user.dblClick(container.querySelector(".md-preview")!);
    await user.keyboard("{End}s");
    expect(container.querySelector(".md-editor")).toHaveFocus();
    expect(dispatch).toHaveBeenLastCalledWith(
      "set_trip_info", "trip-1", "Alps!", "Huts",
    );
  });

  it("sends route edits to the backend while the field has focus", async () => {
    const user = userEvent.setup();
    const { container } = mount_host();
    act_bridge(() =>
      window.doc!.add_route_card("route-1", "Day", "Hut", [], null),
    );
    const title = await screen.findByDisplayValue("Day");
    await user.type(title, "!");
    expect(title).toHaveFocus();
    expect(dispatch).toHaveBeenLastCalledWith(
      "set_route_info", "route-1", "Day!", "Hut",
    );
    await user.dblClick(container.querySelector(".md-preview")!);
    await user.keyboard("{End}s");
    expect(container.querySelector(".md-editor")).toHaveFocus();
    expect(dispatch).toHaveBeenLastCalledWith(
      "set_route_info", "route-1", "Day!", "Huts",
    );
  });

  it("sends nothing when a field is left unedited", async () => {
    const user = userEvent.setup();
    mount_host();
    act_bridge(() => {
      window.doc!.add_trip_card("trip-1", "Alps", "");
      window.doc!.add_route_card("route-1", "Day", "", [], null);
    });
    await user.click(await screen.findByDisplayValue("Alps"));
    await user.click(screen.getByDisplayValue("Day"));
    await user.tab();
    expect(dispatch).not.toHaveBeenCalled();
  });

  it("adds a route card with its title and notes", async () => {
    mount_host();
    act_bridge(() =>
      window.doc!.add_route_card("route-1", "Day 1", "A to B", [], null),
    );
    expect(await screen.findByDisplayValue("Day 1")).toBeInTheDocument();
    expect(screen.getByDisplayValue("A to B")).toBeInTheDocument();
  });

  it("keeps the app bar title when a route card arrives", async () => {
    const on_title_change = vi.fn();
    mount_host(on_title_change);
    act_bridge(() =>
      window.doc!.add_route_card("route-1", "Day 1", "", [], null),
    );
    await screen.findByDisplayValue("Day 1");
    expect(on_title_change).toHaveBeenLastCalledWith("");
  });

  it("shows one map for all routes", async () => {
    const { container } = mount_host();
    act_bridge(() => {
      window.doc!.add_route_card("route-1", "Day 1", "", [], null);
      window.doc!.add_route_card("route-2", "Day 2", "", [], null);
    });
    await screen.findByDisplayValue("Day 2");
    expect(container.querySelectorAll(".route-map")).toHaveLength(1);
  });

  function route_color(id: string): string {
    return document.getElementById(id)!
      .querySelector<HTMLElement>("span[style]")!.style.backgroundColor;
  }

  it("keeps route colors when routes are moved or deleted", async () => {
    mount_host();
    act_bridge(() => {
      window.doc!.add_route_card("route-1", "R1", "", [], null);
      window.doc!.add_route_card("route-2", "R2", "", [], null);
      window.doc!.add_route_card("route-3", "R3", "", [], null);
    });
    await screen.findByDisplayValue("R3");
    const [first, second, third] =
      ["route-1", "route-2", "route-3"].map(route_color);
    expect(new Set([first, second, third]).size).toBe(3);

    act_bridge(() => window.doc!.move_card("route-3", null));
    act_bridge(() => window.doc!.remove_card("route-1"));
    expect(route_color("route-2")).toBe(second);
    expect(route_color("route-3")).toBe(third);

    /* The color the deleted route had is free again. */
    act_bridge(() =>
      window.doc!.add_route_card("route-4", "R4", "", [], null),
    );
    expect(route_color("route-4")).toBe(first);
  });

  it("adds a route card carrying its track from the backend", async () => {
    mount_host();
    act_bridge(() =>
      window.doc!.add_route_card("route-1", "Day 1", "", [
        { lat: 53.9, long: 18.0, elev_m: 132, slope: 0, dist_m: 0, dur_s: 0 },
        { lat: 53.8, long: 18.1, elev_m: 140, slope: 2, dist_m: 900,
          dur_s: 600 },
      ], sample_stats),
    );
    expect(await screen.findByDisplayValue("Day 1")).toBeInTheDocument();
  });

  it("shows route stats badges when stats are provided", async () => {
    mount_host();
    act_bridge(() =>
      window.doc!.add_route_card("route-1", "Day 1", "", [], sample_stats),
    );
    expect(await screen.findByText(dist_str(sample_stats.dist_m)))
      .toBeInTheDocument();
    expect(screen.getByText("3:45")).toBeInTheDocument();
    const ascent = elev_str(sample_stats.ascent_m, false);
    const descent = elev_str(sample_stats.descent_m);
    expect(screen.getByText(`\u2197${ascent} \u2198${descent}`))
      .toBeInTheDocument();
  });

  it("hides route stats badges when stats are null", async () => {
    mount_host();
    act_bridge(() =>
      window.doc!.add_route_card("route-1", "Day 1", "", [], null),
    );
    await screen.findByDisplayValue("Day 1");
    expect(screen.queryByText(/km$/)).not.toBeInTheDocument();
  });

  it("folds a route card away", async () => {
    const user = userEvent.setup();
    mount_host();
    act_bridge(() =>
      window.doc!.add_route_card("route-1", "Day 1", "A to B", [], null),
    );
    await screen.findByDisplayValue("Day 1");
    await user.click(screen.getByLabelText(t("route_card.fold")));
    expect(
      screen.queryByDisplayValue("A to B")
    ).not.toBeInTheDocument();
    await user.click(screen.getByLabelText(t("route_card.unfold")));
    expect(
      await screen.findByDisplayValue("A to B")
    ).toBeInTheDocument();
  });

  it("drops the route card the user deletes", async () => {
    const user = userEvent.setup();
    mount_host();
    act_bridge(() => {
      window.doc!.add_trip_card("trip-1", "Alps hike", "");
      window.doc!.add_route_card("route-1", "Day 1", "", [], null);
    });
    await screen.findByDisplayValue("Day 1");
    await user.click(screen.getByLabelText(t("route_card.delete")));
    await user.click(
      await screen.findByRole("button", {
        name: t("dialog.delete"),
      })
    );
    await waitFor(() =>
      expect(screen.queryByDisplayValue("Day 1")).not.toBeInTheDocument()
    );
    expect(screen.getByDisplayValue("Alps hike")).toBeInTheDocument();
  });

  it("keeps the route card when the delete is cancelled", async () => {
    const user = userEvent.setup();
    mount_host();
    act_bridge(() => {
      window.doc!.add_trip_card("trip-1", "Alps hike", "");
      window.doc!.add_route_card("route-1", "Day 1", "", [], null);
    });
    await screen.findByDisplayValue("Day 1");
    await user.click(screen.getByLabelText(t("route_card.delete")));
    await user.click(
      await screen.findByRole("button", {
        name: t("dialog.cancel"),
      })
    );
    await waitFor(() =>
      expect(
        screen.queryByRole("button", {
          name: t("dialog.cancel"),
        })
      ).not.toBeInTheDocument()
    );
    expect(screen.getByDisplayValue("Day 1")).toBeInTheDocument();
  });

  function route_order(): string[] {
    return screen
      .getAllByPlaceholderText(t("route_card.untitled"))
      .map((input) => (input as HTMLInputElement).value);
  }

  it("moves a route to the front when after_id is null", async () => {
    mount_host();
    act_bridge(() => {
      window.doc!.add_trip_card("trip-1", "Alps hike", "");
      window.doc!.add_route_card("route-1", "R1", "", [], null);
      window.doc!.add_route_card("route-2", "R2", "", [], null);
      window.doc!.add_route_card("route-3", "R3", "", [], null);
    });
    await screen.findByDisplayValue("R3");
    act_bridge(() => window.doc!.move_card("route-3", null));
    await waitFor(() => expect(route_order()).toEqual(["R3", "R1", "R2"]));
    expect(screen.getByDisplayValue("Alps hike")).toBeInTheDocument();
  });

  it("moves a route to sit just after another route", async () => {
    mount_host();
    act_bridge(() => {
      window.doc!.add_route_card("route-1", "R1", "", [], null);
      window.doc!.add_route_card("route-2", "R2", "", [], null);
      window.doc!.add_route_card("route-3", "R3", "", [], null);
    });
    await screen.findByDisplayValue("R3");
    act_bridge(() => window.doc!.move_card("route-1", "route-2"));
    await waitFor(() => expect(route_order()).toEqual(["R2", "R1", "R3"]));
  });

  it("moves a route to the end past the last route", async () => {
    mount_host();
    act_bridge(() => {
      window.doc!.add_route_card("route-1", "R1", "", [], null);
      window.doc!.add_route_card("route-2", "R2", "", [], null);
      window.doc!.add_route_card("route-3", "R3", "", [], null);
    });
    await screen.findByDisplayValue("R3");
    act_bridge(() => window.doc!.move_card("route-1", "route-3"));
    await waitFor(() => expect(route_order()).toEqual(["R2", "R3", "R1"]));
  });

  it("leaves the order untouched for an unknown target", async () => {
    mount_host();
    act_bridge(() => {
      window.doc!.add_route_card("route-1", "R1", "", [], null);
      window.doc!.add_route_card("route-2", "R2", "", [], null);
    });
    await screen.findByDisplayValue("R2");
    act_bridge(() => window.doc!.move_card("route-1", "route-nope"));
    await waitFor(() => expect(route_order()).toEqual(["R1", "R2"]));
  });

  it("drops the global handle once the view unmounts", () => {
    const view = mount_host();
    expect(window.doc).not.toBeNull();
    view.unmount();
    expect(window.doc).toBeNull();
  });
});
