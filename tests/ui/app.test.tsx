import { beforeEach, describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { App } from "../../src/ui/app";
import { act_bridge, t } from "./test-utils";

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
