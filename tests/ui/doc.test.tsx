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
import { Doc, type Layout } from "../../src/ui/doc";
import type { RoutePoi } from "../../src/ui/poi";
import { DialogHost } from "../../src/ui/dialog-host";
import type { RouteStats } from "../../src/ui/route-row";
import { dist_str, elev_str } from "../../src/ui/i18n";
import { ROUTE_COLORS } from "../../src/ui/route-map";
import { act_bridge, t } from "./test-utils";

function mount_host(
  on_title_change: (title: string) => void = () => {},
  layout: Layout = "side",
  on_show_panel: () => void = () => {},
) {
  return render(
    <FluentProvider theme={webLightTheme}>
      <Doc
        layout={layout}
        panel_open
        on_title_change={on_title_change}
        on_show_panel={on_show_panel}
      />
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

/* The button that selects a route is named after it. */
function route_button(title: string): Promise<HTMLElement> {
  return screen.findByRole("button", { name: title });
}

function notes_button(): HTMLElement {
  return screen.getByRole("button", { name: t("trip_header.notes") });
}

describe("document view", () => {
  const dispatch = vi.spyOn(window.pywebview!.api, "dispatch");
  beforeEach(() => { dispatch.mockClear(); });

  it("folds the trip notes until they are asked for", async () => {
    const user = userEvent.setup();
    mount_host();
    act_bridge(() =>
      window.doc!.add_trip_card("trip-1", "Alps hike", "Three days out"),
    );
    expect(await screen.findByDisplayValue("Alps hike")).toBeInTheDocument();
    const button = notes_button();
    expect(button).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByDisplayValue("Three days out"))
      .not.toBeInTheDocument();

    await user.click(button);
    expect(button).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByDisplayValue("Three days out")).toBeInTheDocument();

    await user.click(button);
    expect(screen.queryByDisplayValue("Three days out"))
      .not.toBeInTheDocument();
  });

  it("folds the notes again when another trip is opened", async () => {
    const user = userEvent.setup();
    mount_host();
    act_bridge(() => window.doc!.add_trip_card("trip-1", "Alps", "Hut"));
    await user.click(notes_button());
    act_bridge(() => {
      window.doc!.clear();
      window.doc!.add_trip_card("trip-2", "Tatras", "Tent");
    });
    expect(notes_button()).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByDisplayValue("Tent")).not.toBeInTheDocument();
  });

  it("keeps the trip title a single line of text", async () => {
    const user = userEvent.setup();
    mount_host();
    act_bridge(() => window.doc!.add_trip_card("trip-1", "", ""));
    const title = await screen.findByPlaceholderText(t("common.untitled_trip"));
    await user.click(title);
    await user.paste("Alps\nhike");
    expect(title).toHaveValue("Alps hike");
    await user.keyboard("{Enter}");
    expect(title).toHaveValue("Alps hike");
    expect(title).not.toHaveFocus();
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
    await user.click(notes_button());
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
    await user.click(await route_button("Day"));
    const title = screen.getByDisplayValue("Day");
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
    await user.click(await route_button("Day"));
    await user.click(screen.getByDisplayValue("Day"));
    await user.tab();
    expect(dispatch.mock.calls.filter(([name]) => name !== "end_step"))
      .toEqual([]);
  });

  it("shows the details of the selected route only", async () => {
    const user = userEvent.setup();
    mount_host();
    act_bridge(() => {
      window.doc!.add_route_card("route-1", "Day 1", "A to B", [], null);
      window.doc!.add_route_card("route-2", "Day 2", "B to C", [], null);
    });
    const first = await route_button("Day 1");
    const second = await route_button("Day 2");
    expect(screen.queryByDisplayValue("A to B")).not.toBeInTheDocument();

    await user.click(first);
    expect(first).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByDisplayValue("A to B")).toBeInTheDocument();

    await user.click(second);
    expect(first).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByDisplayValue("A to B")).not.toBeInTheDocument();
    expect(screen.getByDisplayValue("B to C")).toBeInTheDocument();

    await user.click(second);
    expect(screen.queryByDisplayValue("B to C")).not.toBeInTheDocument();
  });

  it("keeps the route selected while its title is edited", async () => {
    const user = userEvent.setup();
    mount_host();
    act_bridge(() =>
      window.doc!.add_route_card("route-1", "Day", "Hut", [], null),
    );
    await user.click(await route_button("Day"));
    await user.click(screen.getByDisplayValue("Day"));
    await user.keyboard(" 1{Enter}");
    expect(screen.getByDisplayValue("Day 1")).toBeInTheDocument();
    expect(screen.getByDisplayValue("Hut")).toBeInTheDocument();
  });

  it("leaves hidden routes out of the trip total", async () => {
    const user = userEvent.setup();
    mount_host();
    const summary = (shown: number, dist_m: number): string =>
      t("doc.summary", { shown, total: 2, dist: dist_str(dist_m) });
    const { dist_m } = sample_stats;
    act_bridge(() => {
      window.doc!.add_trip_card("trip-1", "Alps hike", "");
      window.doc!.add_route_card("route-1", "Day 1", "", [], sample_stats);
      window.doc!.add_route_card("route-2", "Day 2", "", [], sample_stats);
    });
    expect(await screen.findByText(summary(2, 2 * dist_m)))
      .toBeInTheDocument();

    await user.click(screen.getAllByLabelText(t("route_row.hide"))[0]!);
    expect(screen.getByText(summary(1, dist_m))).toBeInTheDocument();
    expect(dispatch).toHaveBeenLastCalledWith(
      "set_route_hidden", "route-1", true,
    );

    await user.click(screen.getByLabelText(t("route_row.show")));
    expect(screen.getByText(summary(2, 2 * dist_m))).toBeInTheDocument();
    expect(dispatch).toHaveBeenLastCalledWith(
      "set_route_hidden", "route-1", false,
    );
  });

  it("keeps a route hidden when the trip is opened again", () => {
    mount_host();
    const { dist_m } = sample_stats;
    act_bridge(() => {
      window.doc!.add_trip_card("trip-1", "Alps hike", "");
      window.doc!.add_route_card(
        "route-1", "Day 1", "", [], sample_stats, true,
      );
      window.doc!.add_route_card(
        "route-2", "Day 2", "", [], sample_stats, false,
      );
    });
    expect(screen.getAllByLabelText(t("route_row.show"))).toHaveLength(1);
    expect(screen.getByText(
      t("doc.summary", { shown: 1, total: 2, dist: dist_str(dist_m) }),
    )).toBeInTheDocument();
    expect(dispatch).not.toHaveBeenCalled();
  });

  it("keeps the app bar title when a route card arrives", async () => {
    const on_title_change = vi.fn();
    mount_host(on_title_change);
    act_bridge(() =>
      window.doc!.add_route_card("route-1", "Day 1", "", [], null),
    );
    await route_button("Day 1");
    expect(on_title_change).toHaveBeenLastCalledWith("");
  });

  it("shows one map for all routes", async () => {
    const { container } = mount_host();
    act_bridge(() => {
      window.doc!.add_route_card("route-1", "Day 1", "", [], null);
      window.doc!.add_route_card("route-2", "Day 2", "", [], null);
    });
    await route_button("Day 2");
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
    await route_button("R3");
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

  it("draws a route in the color the user picks", async () => {
    const user = userEvent.setup();
    mount_host();
    act_bridge(() => {
      window.doc!.add_route_card("route-1", "R1", "", [], null);
      window.doc!.add_route_card(
        "route-2", "R2", "", [], null, false, ROUTE_COLORS.pink,
      );
    });
    await user.click(await route_button("R1"));
    const [auto, saved] = ["route-1", "route-2"].map(route_color);
    expect(auto).not.toBe(saved);

    await user.click(screen.getByRole("button", { name: t("color.label") }));
    await user.click(screen.getByRole("radio", { name: t("color.pink") }));
    expect(route_color("route-1")).toBe(saved);
    expect(dispatch).toHaveBeenLastCalledWith(
      "set_route_color", "route-1", ROUTE_COLORS.pink,
    );
    expect(screen.queryByRole("radio", { name: t("color.pink") }))
      .not.toBeInTheDocument();

    /* Undo takes it back to the color it had without a choice. */
    act_bridge(() => window.doc!.set_route_color("route-1", null));
    expect(route_color("route-1")).toBe(auto);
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
    expect(await route_button("Day 1")).toBeInTheDocument();
  });

  it("shows route stats when they are provided", async () => {
    mount_host();
    act_bridge(() =>
      window.doc!.add_route_card("route-1", "Day 1", "", [], sample_stats),
    );
    expect(await screen.findByText(dist_str(sample_stats.dist_m)))
      .toBeInTheDocument();
    expect(screen.getByText(`3:45 ${t("units.h")}`)).toBeInTheDocument();
    expect(screen.getByText(`\u2197 ${elev_str(sample_stats.ascent_m)}`))
      .toBeInTheDocument();
    expect(screen.getByText(`\u2198 ${elev_str(sample_stats.descent_m)}`))
      .toBeInTheDocument();
  });

  it("shows no route stats when they are null", async () => {
    mount_host();
    act_bridge(() =>
      window.doc!.add_route_card("route-1", "Day 1", "", [], null),
    );
    const row = (await route_button("Day 1")).closest("li")!;
    expect(within(row).queryByText(/km$/)).not.toBeInTheDocument();
  });

  it("drops the route the user deletes", async () => {
    const user = userEvent.setup();
    mount_host();
    act_bridge(() => {
      window.doc!.add_trip_card("trip-1", "Alps hike", "");
      window.doc!.add_route_card("route-1", "Day 1", "", [], null);
    });
    await user.click(await route_button("Day 1"));
    await user.click(
      screen.getByRole("button", { name: t("route_row.delete") })
    );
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

  it("keeps the route when the delete is cancelled", async () => {
    const user = userEvent.setup();
    mount_host();
    act_bridge(() => {
      window.doc!.add_trip_card("trip-1", "Alps hike", "");
      window.doc!.add_route_card("route-1", "Day 1", "", [], null);
    });
    await user.click(await route_button("Day 1"));
    await user.click(
      screen.getByRole("button", { name: t("route_row.delete") })
    );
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
    return within(screen.getByRole("list", { name: t("doc.routes") }))
      .getAllByRole("listitem")
      .map((row) => row.querySelector(".route-row-title")!.textContent);
  }

  it("moves a route to the front when after_id is null", async () => {
    mount_host();
    act_bridge(() => {
      window.doc!.add_trip_card("trip-1", "Alps hike", "");
      window.doc!.add_route_card("route-1", "R1", "", [], null);
      window.doc!.add_route_card("route-2", "R2", "", [], null);
      window.doc!.add_route_card("route-3", "R3", "", [], null);
    });
    await route_button("R3");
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
    await route_button("R3");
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
    await route_button("R3");
    act_bridge(() => window.doc!.move_card("route-1", "route-3"));
    await waitFor(() => expect(route_order()).toEqual(["R2", "R3", "R1"]));
  });

  it("leaves the order untouched for an unknown target", async () => {
    mount_host();
    act_bridge(() => {
      window.doc!.add_route_card("route-1", "R1", "", [], null);
      window.doc!.add_route_card("route-2", "R2", "", [], null);
    });
    await route_button("R2");
    act_bridge(() => window.doc!.move_card("route-1", "route-nope"));
    await waitFor(() => expect(route_order()).toEqual(["R1", "R2"]));
  });

  describe("alternatives", () => {
    /* Day 1, then a choice of two routes, then the last day. */
    function mount_choice(layout: Layout = "side") {
      const view = mount_host(undefined, layout);
      act_bridge(() => {
        window.doc!.add_trip_card("trip-1", "Alps hike", "");
        for (const id of ["day-1", "ridge", "lake", "last"])
          window.doc!.add_route_card(id, id, "", [], sample_stats);
      });
      push_choice("ridge");
      return view;
    }

    function push_choice(picked: string, title?: string): void {
      act_bridge(() => window.doc!.set_choices([
        { id: "day-1", choice: null, picked: true },
        { id: "ridge", choice: "choice-1", picked: picked === "ridge" },
        { id: "lake", choice: "choice-1", picked: picked === "lake" },
        { id: "last", choice: null, picked: true },
      ], title === undefined ? {} : { "choice-1": title }));
    }

    function radio(title: string): HTMLElement {
      return screen.getByRole("radio", {
        name: `${t("route_row.pick")}: ${title}`,
      });
    }

    function summary(shown: number): string {
      return t("doc.summary", {
        shown, total: 3, dist: dist_str(shown * sample_stats.dist_m),
      });
    }

    it("shows them as one choice with the picked route", () => {
      mount_choice();
      const box = screen.getByRole("radiogroup", { name: t("doc.choice") });
      expect(within(box).getAllByRole("radio")).toHaveLength(2);
      expect(radio("ridge")).toBeChecked();
      expect(radio("lake")).not.toBeChecked();
      expect(screen.getAllByLabelText(t("route_row.reorder")))
        .toHaveLength(5);
    });

    it("names the choice after its title", async () => {
      const user = userEvent.setup();
      mount_choice();
      const field = screen.getByPlaceholderText(t("doc.choice"));
      await user.type(field, "Pass{Enter}");
      expect(field).not.toHaveFocus();
      expect(dispatch).toHaveBeenLastCalledWith(
        "set_choice_title", "choice-1", "Pass",
      );
      expect(screen.getByRole("radiogroup", { name: "Pass" }))
        .toBeInTheDocument();
      push_choice("lake", "Day 2");
      expect(field).toHaveValue("Day 2");
    });

    it("asks the backend for a pick and shows its answer", async () => {
      const user = userEvent.setup();
      mount_choice();
      await user.click(radio("lake"));
      expect(dispatch).toHaveBeenLastCalledWith("pick_route", "lake");
      push_choice("lake");
      expect(radio("lake")).toBeChecked();
      expect(radio("ridge")).not.toBeChecked();
    });

    it("counts only the picked routes that are not hidden", async () => {
      const user = userEvent.setup();
      mount_choice();
      expect(screen.getByText(summary(3))).toBeInTheDocument();
      const [, ridge] = screen.getAllByLabelText(t("route_row.hide"));
      const [, , lake] = screen.getAllByLabelText(t("route_row.hide"));
      await user.click(lake!);
      expect(screen.getByText(summary(3))).toBeInTheDocument();
      await user.click(ridge!);
      expect(screen.getByText(summary(2))).toBeInTheDocument();
    });

    it("moves them together", () => {
      mount_choice();
      act_bridge(() => window.doc!.move_card("lake", null));
      expect(route_order_of_all()).toEqual(["ridge", "lake", "day-1", "last"]);
      act_bridge(() => window.doc!.move_card("last", "ridge"));
      expect(route_order_of_all()).toEqual(["ridge", "lake", "last", "day-1"]);
      act_bridge(() => window.doc!.move_card("ridge", "lake"));
      expect(route_order_of_all()).toEqual(["ridge", "lake", "last", "day-1"]);
    });

    function pass(ms: number): Promise<void> {
      return act(() => new Promise<void>((done) => { setTimeout(done, ms); }));
    }

    /* Drag from the middle of one item to the middle of another. The rows are
     * 50 px tall and have no gaps, since jsdom has no layout.
     */
    async function drag(
      from: HTMLElement, id: string, to: string, pointerType = "mouse",
    ) {
      const tops: Record<string, [number, number]> = {
        "day-1": [0, 50], "choice-1": [50, 150], "last": [150, 200],
        "ridge": [50, 100], "lake": [100, 150],
      };
      const spy = vi.spyOn(Element.prototype, "getBoundingClientRect")
        .mockImplementation(function (this: Element) {
          const [top, bottom] = tops[this.id] ?? [0, 0];
          return new DOMRect(0, top, 300, bottom - top);
        });
      const at = (target: string) => ({
        clientX: 10,
        clientY: (tops[target]![0] + tops[target]![1]) / 2,
        isPrimary: true,
        pointerType,
        button: 0,
      });
      try {
        fireEvent.pointerDown(from, at(id));
        fireEvent.pointerMove(document, at(to));
        await act(async () => {});
        fireEvent.pointerMove(document, at(to));
        await act(async () => {});
        fireEvent.pointerUp(document, at(to));
        /* Clicks are ignored for 50 ms after a drop. */
        await pass(60);
      } finally {
        spy.mockRestore();
      }
    }

    function grip(id: string): HTMLElement {
      return within(document.getElementById(id)!)
        .getAllByLabelText(t("route_row.reorder"))[0]!;
    }

    it("reorders them by their own grips", async () => {
      mount_choice();
      await drag(grip("lake"), "lake", "ridge");
      expect(dispatch).toHaveBeenLastCalledWith(
        "move_alternative", "lake", "ridge",
      );
      expect(route_order_of_all()).toEqual(["day-1", "lake", "ridge", "last"]);
    });

    it("drags a route by its title with a mouse", async () => {
      mount_choice();
      await drag(screen.getByText("lake"), "lake", "ridge");
      await drag(screen.getByText("last"), "last", "day-1");
      expect(dispatch.mock.calls).toEqual([
        ["move_alternative", "lake", "ridge"], ["move_route", "last", null],
      ]);
    });

    it("drags at once with a finger by the grip only", async () => {
      mount_choice();
      await drag(screen.getByText("lake"), "lake", "ridge", "touch");
      expect(dispatch).not.toHaveBeenCalled();
      await drag(grip("lake"), "lake", "ridge", "touch");
      expect(dispatch).toHaveBeenCalledOnce();
    });

    it("lifts a route when a finger holds its heading", async () => {
      const user = userEvent.setup();
      mount_choice();
      await user.click(await route_button("last"));
      const hold = async (target: HTMLElement, moved: number) => {
        const at = (clientY: number) => (
          { touches: [{ clientX: 0, clientY }] }
        );
        fireEvent.touchStart(target, at(0));
        fireEvent.touchMove(target, at(moved));
        await pass(300);
        const lifted = [...document.querySelectorAll(".dragging")]
          .map((item) => item.id);
        fireEvent.touchEnd(target);
        await pass(60);
        return lifted;
      };
      /* A finger that moves away early is scrolling. */
      expect(await hold(screen.getByText("lake"), 20)).toEqual([]);
      expect(await hold(screen.getByDisplayValue("last"), 0)).toEqual([]);
      expect(await hold(screen.getByText("lake"), 0)).toEqual(["lake"]);
    });

    it("leaves a drag in the title field to its text", async () => {
      const user = userEvent.setup();
      mount_choice();
      await user.click(await route_button("lake"));
      await drag(screen.getByDisplayValue("lake"), "lake", "ridge");
      await drag(
        screen.getByPlaceholderText(t("doc.choice")), "choice-1", "day-1",
      );
      expect(dispatch).not.toHaveBeenCalled();
    });

    it("keeps an alternative in its choice after any drop", async () => {
      mount_choice();
      await drag(grip("ridge"), "ridge", "last");
      expect(dispatch).toHaveBeenCalledExactlyOnceWith(
        "move_alternative", "ridge", "lake",
      );
      expect(route_order_of_all()).toEqual(["day-1", "lake", "ridge", "last"]);
    });

    it("drags the whole choice by the grip in its heading", async () => {
      mount_choice();
      await drag(grip("choice-1"), "choice-1", "day-1");
      expect(dispatch).toHaveBeenCalledExactlyOnceWith(
        "move_route", "ridge", null,
      );
      expect(route_order_of_all()).toEqual(["ridge", "lake", "day-1", "last"]);
    });

    function route_order_of_all(): string[] {
      return [...document.querySelectorAll(".route-row-title")]
        .map((title) => title.textContent);
    }

    it("puts a new alternative where the backend says", () => {
      mount_choice();
      act_bridge(() => window.doc!.set_choices([
        { id: "ridge", choice: "choice-1", picked: true },
        { id: "lake", choice: "choice-1", picked: false },
        { id: "day-1", choice: "choice-1", picked: false },
        { id: "last", choice: null, picked: true },
        { id: "gone", choice: null, picked: true },
      ], {}));
      expect(route_order_of_all()).toEqual(["ridge", "lake", "day-1", "last"]);
      expect(screen.getAllByRole("radio")).toHaveLength(3);
      expect(screen.getByDisplayValue("Alps hike")).toBeInTheDocument();
    });

    it.each<Layout>(["side", "columns"])(
      "makes a route an alternative in the %s layout", async (layout) => {
        const user = userEvent.setup();
        mount_choice(layout);
        await user.click(await route_button("day-1"));
        await user.click(screen.getByRole("button", {
          name: t("alternative.label"),
        }));
        /* The choice is offered once, as the route picked in it. */
        expect(screen.getAllByRole("menuitem").map((el) => el.textContent))
          .toEqual(["ridge", "last"]);
        await user.click(screen.getByRole("menuitem", { name: "ridge" }));
        expect(dispatch).toHaveBeenLastCalledWith(
          "set_alternative", "day-1", "ridge",
        );
      },
    );

    it("takes a route out of its choice", async () => {
      const user = userEvent.setup();
      mount_choice();
      await user.click(await route_button("lake"));
      await user.click(screen.getByRole("button", {
        name: t("alternative.label"),
      }));
      await user.click(screen.getByRole("menuitem", {
        name: t("alternative.leave"),
      }));
      expect(dispatch).toHaveBeenLastCalledWith(
        "set_alternative", "lake", null,
      );
    });

    it("offers no alternatives to the only route", async () => {
      const user = userEvent.setup();
      mount_host();
      act_bridge(() =>
        window.doc!.add_route_card("route-1", "Day 1", "", [], null),
      );
      await user.click(await route_button("Day 1"));
      expect(screen.queryByRole("button", { name: t("alternative.label") }))
        .not.toBeInTheDocument();
    });
  });

  it("shows the selected route in place of the list", async () => {
    const user = userEvent.setup();
    mount_host(undefined, "single");
    act_bridge(() => {
      window.doc!.add_route_card("route-1", "Day 1", "A to B", [], null);
      window.doc!.add_route_card("route-2", "Day 2", "B to C", [], null);
    });
    const list = screen.getByRole("list", { name: t("doc.routes") });
    await user.click(await route_button("Day 2"));
    expect(list).not.toBeVisible();
    expect(screen.getByDisplayValue("Day 2")).toBeVisible();
    expect(screen.getByDisplayValue("B to C")).toBeInTheDocument();

    await user.click(screen.getByRole("button", {
      name: t("route_pane.back"),
    }));
    expect(list).toBeVisible();
    expect(screen.queryByDisplayValue("Day 2")).not.toBeInTheDocument();
  });

  it("shows the selected route next to the list", async () => {
    const user = userEvent.setup();
    mount_host(undefined, "columns");
    act_bridge(() => {
      window.doc!.add_route_card("route-1", "Day 1", "", [], null);
      window.doc!.add_route_card("route-2", "Day 2", "", [], null);
    });
    await user.click(await route_button("Day 1"));
    const pane = screen.getByRole("region", { name: t("route_pane.label") });
    await user.type(within(pane).getByDisplayValue("Day 1"), "!");
    expect(await route_button("Day 1!")).toBeVisible();
    expect(dispatch).toHaveBeenLastCalledWith(
      "set_route_info", "route-1", "Day 1!", "",
    );
    expect(within(pane).queryByRole("button", {
      name: t("route_pane.back"),
    })).not.toBeInTheDocument();
  });

  describe("points of interest", () => {
    const hut: RoutePoi = {
      osm_type: "n", osm_id: 7, lat: 53, long: 18,
      osm_tags: { tourism: "alpine_hut", name: "Heron Hut" },
      dist_m: 7000, off_m: 70,
    };

    /* What the browser calls once the map has been laid out. */
    let lay_out: () => void = () => {};

    const width = vi.spyOn(HTMLElement.prototype, "clientWidth", "get");
    const height = vi.spyOn(HTMLElement.prototype, "clientHeight", "get");

    beforeEach(() => {
      width.mockReturnValue(800);
      height.mockReturnValue(600);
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

    afterEach(() => {
      vi.unstubAllGlobals();
      width.mockReset();
      height.mockReset();
    });

    function mount_trip(layout: Layout, on_show_panel?: () => void) {
      const view = mount_host(undefined, layout, on_show_panel);
      act(() => lay_out());
      act_bridge(() => {
        window.doc!.add_route_card("route-1", "To the lake", "", [], null);
        window.doc!.set_route_poi("route-1", [hut]);
        window.doc!.set_shown_poi(["sleep"]);
      });
      return view;
    }

    it("opens the details over the map and closes them", async () => {
      const user = userEvent.setup();
      const { container } = mount_trip("side");
      fireEvent.click(screen.getByLabelText("Heron Hut"));
      const card = screen.getByLabelText(t("poi.label"));
      expect(container.querySelector(".route-map")).toContainElement(card);
      expect(card).toHaveTextContent("To the lake");
      await user.click(within(card).getByLabelText(t("poi.close")));
      expect(screen.queryByLabelText(t("poi.label"))).not.toBeInTheDocument();
    });

    it("opens the details in the sheet of a small window", async () => {
      const user = userEvent.setup();
      const on_show_panel = vi.fn();
      const { container } = mount_trip("single", on_show_panel);
      expect(on_show_panel).not.toHaveBeenCalled();
      fireEvent.click(screen.getByLabelText("Heron Hut"));
      const card = screen.getByLabelText(t("poi.label"));
      expect(container.querySelector(".side-panel")).toContainElement(card);
      expect(container.querySelector(".doc-stack")).not.toBeVisible();
      expect(on_show_panel).toHaveBeenCalledTimes(1);
      await user.click(within(card).getByLabelText(t("poi.close")));
      expect(container.querySelector(".doc-stack")).toBeVisible();
    });

    it("goes away with its route and stays closed", async () => {
      const user = userEvent.setup();
      mount_trip("side");
      fireEvent.click(screen.getByLabelText("Heron Hut"));
      expect(screen.getByLabelText(t("poi.label"))).toBeInTheDocument();
      await user.click(screen.getByLabelText(t("route_row.hide")));
      expect(screen.queryByLabelText("Heron Hut")).not.toBeInTheDocument();
      expect(screen.queryByLabelText(t("poi.label"))).not.toBeInTheDocument();
      await user.click(screen.getByLabelText(t("route_row.show")));
      expect(screen.getByLabelText("Heron Hut")).toBeInTheDocument();
      expect(screen.queryByLabelText(t("poi.label"))).not.toBeInTheDocument();
    });

    describe("filter", () => {
      function filter_button(): HTMLElement {
        return screen.getByRole("button", { name: t("poi.filter") });
      }

      it("hides and shows a group and reports it", async () => {
        const user = userEvent.setup();
        mount_trip("side");
        await user.click(filter_button());
        const group = screen.getByRole("menuitemcheckbox", {
          name: t("poi.groups.sleep"),
        });
        expect(group).toBeChecked();

        await user.click(group);
        expect(group).not.toBeChecked();
        expect(screen.queryByLabelText("Heron Hut")).not.toBeInTheDocument();
        expect(dispatch).toHaveBeenLastCalledWith("set_shown_poi", []);

        await user.click(group);
        expect(screen.getByLabelText("Heron Hut")).toBeInTheDocument();
        expect(dispatch).toHaveBeenLastCalledWith("set_shown_poi", ["sleep"]);
      });

      it("shows only the markers until the user picks more", () => {
        mount_trip("side");
        act_bridge(() => window.doc!.clear());
        act_bridge(() => {
          window.doc!.add_route_card("route-1", "To the lake", "", [], null);
          window.doc!.set_route_poi("route-1", [hut]);
        });
        expect(screen.queryByLabelText("Heron Hut")).not.toBeInTheDocument();
        expect(filter_button()).not.toHaveClass("active");
        act_bridge(() => window.doc!.set_shown_poi(["sleep"]));
        expect(screen.getByLabelText("Heron Hut")).toBeInTheDocument();
        expect(filter_button()).toHaveClass("active");
      });
    });

    it("shows the points where the map is without any route", () => {
      mount_trip("side");
      act_bridge(() => {
        window.doc!.clear();
        window.doc!.set_shown_poi(["sleep"]);
        window.doc!.set_area_poi([hut]);
      });
      fireEvent.click(screen.getByLabelText("Heron Hut"));
      const card = screen.getByLabelText(t("poi.label"));
      expect(card).not.toHaveTextContent("To the lake");
      act_bridge(() => window.doc!.set_area_poi([]));
      expect(screen.queryByLabelText("Heron Hut")).not.toBeInTheDocument();
    });

    it("loads the points again on request", async () => {
      const user = userEvent.setup();
      mount_trip("side");
      act_bridge(() => window.doc!.set_area_failed(true));
      await user.click(screen.getByRole("button", {
        name: t("route_map.retry"),
      }));
      expect(dispatch.mock.lastCall![0]).toBe("load_area_poi");
      expect(screen.queryByText(t("route_map.pois_failed")))
        .not.toBeInTheDocument();
    });

    it("ignores points of a route that is gone", () => {
      mount_trip("side");
      act_bridge(() => {
        window.doc!.clear();
        window.doc!.set_route_poi("route-1", [hut]);
      });
      expect(screen.queryByLabelText("Heron Hut")).not.toBeInTheDocument();
    });
  });

  it("tells how to add routes until there is one", async () => {
    const user = userEvent.setup();
    mount_host();
    act_bridge(() => window.doc!.add_trip_card("trip-1", "Alps", ""));
    expect(screen.getByText(t("empty_trip.text"))).toBeInTheDocument();
    await user.click(screen.getByRole("button", {
      name: `+ ${t("doc.add_route")}`,
    }));
    expect(dispatch).toHaveBeenLastCalledWith("add_route");

    act_bridge(() =>
      window.doc!.add_route_card("route-1", "Day 1", "", [], null),
    );
    expect(screen.queryByText(t("empty_trip.text"))).not.toBeInTheDocument();
    expect(screen.getByRole("button", {
      name: `+ ${t("doc.add_route")}`,
    })).toBeInTheDocument();
  });

  it("takes a new line, title and visibility for a route", async () => {
    mount_host();
    act_bridge(() => {
      window.doc!.add_route_card("route-1", "Day", "", [], sample_stats);
      window.doc!.set_route_track(
        "route-1", [], { ...sample_stats, dist_m: 50000 },
      );
      window.doc!.set_route_hidden("route-1", true);
      window.doc!.set_route_hidden("gone", true);
      window.doc!.set_route_track("gone", [], null);
    });
    expect(await screen.findByText(dist_str(50000))).toBeInTheDocument();
    expect(screen.getByLabelText(t("route_row.show"))).toBeInTheDocument();
  });

  it("drops the global handle once the view unmounts", () => {
    const view = mount_host();
    expect(window.doc).not.toBeNull();
    view.unmount();
    expect(window.doc).toBeNull();
  });
});
