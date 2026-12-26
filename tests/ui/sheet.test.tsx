import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  fireEvent,
  render,
  screen,
  type RenderResult,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { SheetArea, type SheetSize } from "../../src/ui/sheet";
import { t } from "./test-utils";

function Host(props: { keep_map: boolean; tall: boolean }) {
  const [size, set_size] = useState<SheetSize>("half");
  return (
    <SheetArea
      className="area"
      open
      size={size}
      keep_map={props.keep_map}
      tall={props.tall}
      on_resize={set_size}
    >
      content
    </SheetArea>
  );
}

describe("sheet", () => {
  let handle: HTMLElement;
  let view: RenderResult;

  beforeEach(() => {
    /* jsdom has no layout. */
    vi.spyOn(HTMLElement.prototype, "clientHeight", "get")
      .mockReturnValue(1000);
    view = render(<Host keep_map={false} tall />);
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
    expect(seen).toEqual([
      "calc(50% + 0px)", "calc(92% + 0px)", "calc(0% + 132px)",
      "calc(50% + 0px)",
    ]);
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
    expect(height()).toBe("calc(0% + 132px)");
  });

  it("leaves the map room for its controls where there is enough", () => {
    view.rerender(<Host keep_map tall />);
    fireEvent.pointerDown(handle, { clientY: 500 });
    fireEvent.pointerMove(handle, { clientY: 0 });
    expect(height()).toBe("580px");
    fireEvent.lostPointerCapture(handle);
    expect(height()).toBe("calc(100% + -420px)");
  });

  it("stops at half where a higher one would cover the map", () => {
    fireEvent.click(handle);
    expect(height()).toBe("calc(92% + 0px)");
    view.rerender(<Host keep_map tall={false} />);
    expect(height()).toBe("calc(50% + 0px)");
    fireEvent.pointerDown(handle, { clientY: 500 });
    fireEvent.pointerMove(handle, { clientY: 0 });
    expect(height()).toBe("500px");
    fireEvent.lostPointerCapture(handle);
    fireEvent.click(handle);
    expect(height()).toBe("calc(0% + 132px)");
  });

  it("takes a tap that moves a little for a tap", () => {
    fireEvent.pointerDown(handle, { clientY: 500 });
    fireEvent.pointerMove(handle, { clientY: 497 });
    expect(height()).toBe("calc(50% + 0px)");
    fireEvent.lostPointerCapture(handle);
    fireEvent.click(handle, { detail: 1 });
    expect(height()).toBe("calc(92% + 0px)");
  });
});
