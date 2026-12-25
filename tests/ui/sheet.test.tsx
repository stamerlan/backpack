import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { SheetArea, type SheetSize } from "../../src/ui/sheet";
import { t } from "./test-utils";

function Host() {
  const [size, set_size] = useState<SheetSize>("half");
  return (
    <SheetArea className="area" open size={size} on_resize={set_size}>
      content
    </SheetArea>
  );
}

describe("sheet", () => {
  let handle: HTMLElement;

  beforeEach(() => {
    /* jsdom has no layout. */
    vi.spyOn(HTMLElement.prototype, "clientHeight", "get")
      .mockReturnValue(1000);
    render(<Host />);
    handle = screen.getByLabelText(t("sheet.resize"));
  });

  function height(): string {
    return document.querySelector<HTMLElement>(".area")!
      .style.getPropertyValue("--sheet-height");
  }

  it("steps through its heights on a tap", async () => {
    const user = userEvent.setup();
    const seen = [height()];
    for (let i = 0; i < 3; i++) {
      await user.click(handle);
      seen.push(height());
    }
    expect(seen).toEqual(["50%", "92%", "132px", "50%"]);
  });

  it("follows the pointer and settles at the nearest height", () => {
    fireEvent.pointerDown(handle, { clientY: 500 });
    fireEvent.pointerMove(handle, { clientY: 250 });
    expect(height()).toBe("750px");
    fireEvent.pointerMove(handle, { clientY: 0 });
    expect(height()).toBe("920px");
    fireEvent.pointerMove(handle, { clientY: 990 });
    expect(height()).toBe("132px");
    fireEvent.pointerMove(handle, { clientY: 750 });
    fireEvent.lostPointerCapture(handle);
    fireEvent.click(handle, { detail: 1 });
    expect(height()).toBe("132px");
  });

  it("takes a tap that moves a little for a tap", () => {
    fireEvent.pointerDown(handle, { clientY: 500 });
    fireEvent.pointerMove(handle, { clientY: 497 });
    expect(height()).toBe("50%");
    fireEvent.lostPointerCapture(handle);
    fireEvent.click(handle, { detail: 1 });
    expect(height()).toBe("92%");
  });
});
