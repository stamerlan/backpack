import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { App } from "../../src/ui/app";
import { act_bridge, t } from "./test-utils";

describe("side panel and assistant in a narrow window", () => {
  beforeEach(() => {
    const match_media = window.matchMedia;
    vi.spyOn(window, "matchMedia").mockImplementation((query) => ({
      ...match_media(query), matches: query === "(max-width: 1399.98px)",
    }));
    render(<App />);
    act_bridge(() => window.set_ready());
  });

  afterEach(() => { vi.restoreAllMocks(); });

  it("shows one at a time", async () => {
    const user = userEvent.setup();
    const toggle = screen.getByRole("button", { name: t("side_panel.label") });
    const panel = document.querySelector(".side-panel");

    await user.click(screen.getByLabelText(t("app_bar.show_assistant")));
    expect(toggle).toHaveAttribute("aria-pressed", "false");
    expect(panel).not.toBeVisible();

    await user.click(toggle);
    expect(toggle).toHaveAttribute("aria-pressed", "true");
    expect(panel).toBeVisible();
    expect(screen.getByLabelText(t("app_bar.show_assistant")))
      .toBeInTheDocument();
  });

  it("restores the side panel when the assistant closes", async () => {
    const user = userEvent.setup();
    await user.click(screen.getByLabelText(t("app_bar.show_assistant")));
    await user.click(screen.getByLabelText(t("app_bar.hide_assistant")));
    expect(document.querySelector(".side-panel")).toBeVisible();
  });
});

describe("sheet in a small window", () => {
  beforeEach(() => {
    const match_media = window.matchMedia;
    vi.spyOn(window, "matchMedia").mockImplementation((query) => ({
      ...match_media(query), matches: query.includes("max-width"),
    }));
    render(<App />);
    act_bridge(() => window.set_ready());
  });

  afterEach(() => { vi.restoreAllMocks(); });

  it("goes away with the panel it holds", async () => {
    const user = userEvent.setup();
    const toggle = screen.getByRole("button", { name: t("side_panel.label") });
    expect(screen.getByLabelText(t("sheet.resize"))).toBeInTheDocument();
    await user.click(toggle);
    expect(screen.queryByLabelText(t("sheet.resize"))).not.toBeInTheDocument();
  });

  it("rises from its lowest height to show the assistant", async () => {
    const user = userEvent.setup();
    const area = document.querySelector<HTMLElement>(".app-body")!;
    const handle = screen.getByLabelText(t("sheet.resize"));
    await user.click(handle);
    await user.click(handle);
    expect(area.style.getPropertyValue("--sheet-height")).toBe(
      "calc(0% + 132px)",
    );
    await user.click(screen.getByLabelText(t("app_bar.show_assistant")));
    expect(area.style.getPropertyValue("--sheet-height")).toBe(
      "calc(50% + 0px)",
    );
    expect(document.querySelector(".side-panel")).not.toBeVisible();
  });
});

describe("side panel toggle", () => {
  beforeEach(() => {
    render(<App />);
    act_bridge(() => {
      window.set_ready();
      window.doc!.add_route_card("route-1", "Day 1", "A to B", [], null);
    });
  });

  it("hides the side panel and brings it back as it was", async () => {
    const user = userEvent.setup();
    const toggle = screen.getByRole("button", { name: t("side_panel.label") });
    expect(toggle).toHaveAttribute("aria-pressed", "true");
    await user.click(screen.getByRole("button", { name: "Day 1" }));
    const title = screen.getByDisplayValue("Day 1");

    await user.click(toggle);
    expect(toggle).toHaveAttribute("aria-pressed", "false");
    expect(title).not.toBeVisible();

    await user.click(toggle);
    expect(title).toBeVisible();
    expect(screen.getByDisplayValue("A to B")).toBeInTheDocument();
  });
});

describe("undo and redo", () => {
  let dispatch = vi.spyOn(window.pywebview!.api, "dispatch");
  const sent = (): unknown[] => dispatch.mock.calls
    .map(([name]) => name)
    .filter((name) => name === "undo" || name === "redo");

  beforeEach(() => {
    render(<App />);
    act_bridge(() => window.set_ready());
    /* The other suites here restore every mock. */
    dispatch = vi.spyOn(window.pywebview!.api, "dispatch");
    dispatch.mockClear();
  });

  it("can be used when there is something to undo", async () => {
    const user = userEvent.setup();
    const undo = screen.getByLabelText(t("app_bar.undo"));
    const redo = screen.getByLabelText(t("app_bar.redo"));
    expect(undo).toBeDisabled();
    expect(redo).toBeDisabled();
    act_bridge(() => window.set_doc_state(null, true, true, false));
    expect(redo).toBeDisabled();
    await user.click(undo);
    act_bridge(() => window.set_doc_state(null, true, false, true));
    expect(undo).toBeDisabled();
    await user.click(redo);
    expect(sent()).toEqual(["undo", "redo"]);
  });

  it("has the usual keys, also on a keyboard of another alphabet", async () => {
    for (const init of [
      { key: "z", code: "KeyZ", ctrlKey: true },
      { key: "z", code: "KeyZ", metaKey: true },
      { key: "\u044f", code: "KeyZ", ctrlKey: true },
      { key: "Z", code: "KeyZ", ctrlKey: true, shiftKey: true },
      { key: "y", code: "KeyY", ctrlKey: true },
      /* On a German keyboard the two trade places. */
      { key: "z", code: "KeyY", ctrlKey: true },
      { key: "z", code: "KeyZ" },
    ])
      fireEvent.keyDown(document.body, init);
    await vi.waitFor(() => expect(sent()).toEqual(
      ["undo", "undo", "undo", "redo", "redo", "undo"],
    ));
  });

  it("leaves the keys to a text field", async () => {
    act_bridge(() => window.doc!.add_trip_card("trip", "Alps", ""));
    const title = screen.getByDisplayValue("Alps");
    expect(fireEvent.keyDown(title, { key: "z", ctrlKey: true })).toBe(true);
    fireEvent.keyDown(document.body, { key: "y", ctrlKey: true });
    await vi.waitFor(() => expect(sent()).toEqual(["redo"]));
  });
});
