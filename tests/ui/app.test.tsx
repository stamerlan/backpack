import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { App } from "../../src/ui/app";
import { act_bridge, t } from "./test-utils";

describe("side panel and assistant in a narrow window", () => {
  beforeEach(() => {
    const match_media = window.matchMedia;
    vi.spyOn(window, "matchMedia").mockImplementation((query) => ({
      ...match_media(query), matches: query.includes("max-width"),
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
    const title = screen.getByDisplayValue("Day 1");
    expect(toggle).toHaveAttribute("aria-pressed", "true");
    await user.click(screen.getByLabelText(t("route_card.fold")));

    await user.click(toggle);
    expect(toggle).toHaveAttribute("aria-pressed", "false");
    expect(title).not.toBeVisible();

    await user.click(toggle);
    expect(title).toBeVisible();
    expect(screen.queryByDisplayValue("A to B")).not.toBeInTheDocument();
  });
});
