import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { SidePanel } from "../../src/ui/side-panel";
import { t } from "./test-utils";

describe("side panel", () => {
  beforeEach(() => {
    /* jsdom has neither pointer capture nor layout. */
    HTMLElement.prototype.setPointerCapture = () => {};
    vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(380);
  });

  function mount_panel(): { panel: HTMLElement; handle: HTMLElement } {
    render(<SidePanel open>content</SidePanel>);
    return {
      panel: screen.getByLabelText(t("side_panel.label")),
      handle: screen.getByRole("separator"),
    };
  }

  it("follows the pointer between its narrowest and widest", () => {
    const { panel, handle } = mount_panel();
    fireEvent.pointerDown(handle, { clientX: 380 });
    fireEvent.pointerMove(handle, { clientX: 450 });
    expect(panel).toHaveStyle({ width: "450px" });
    fireEvent.pointerMove(handle, { clientX: 900 });
    expect(panel).toHaveStyle({ width: "560px" });
    fireEvent.pointerMove(handle, { clientX: 10 });
    expect(panel).toHaveStyle({ width: "320px" });
  });

  it("stops following once the pointer is released", () => {
    const { panel, handle } = mount_panel();
    fireEvent.pointerDown(handle, { clientX: 380 });
    fireEvent.lostPointerCapture(handle);
    fireEvent.pointerMove(handle, { clientX: 450 });
    expect(panel).toHaveStyle({ width: "380px" });
  });

  it("resizes with the arrow keys", async () => {
    const user = userEvent.setup();
    const { panel, handle } = mount_panel();
    handle.focus();
    await user.keyboard("{ArrowRight}{ArrowRight}{ArrowLeft}");
    expect(panel).toHaveStyle({ width: "400px" });
    expect(handle).toHaveAttribute("aria-valuenow", "400");
  });
});
