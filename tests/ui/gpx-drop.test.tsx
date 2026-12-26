import { beforeEach, describe, expect, it, vi } from "vitest";
import { createEvent, fireEvent, screen, waitFor }
  from "@testing-library/react";
import { GpxDrop } from "../../src/ui/gpx-drop";
import { render_ui, t } from "./test-utils";

function file(name: string, content: string | number[] = ""): File {
  const bytes = typeof content === "string"
    ? new TextEncoder().encode(content) : new Uint8Array(content);
  const result = new File([bytes], name);
  /* jsdom has no Blob.arrayBuffer(). */
  result.arrayBuffer = () => Promise.resolve(bytes.buffer);
  return result;
}

function drag_data(files: File[], types = ["Files"]) {
  return { dataTransfer: { files, types, dropEffect: "none" } };
}

describe("GPX drop target", () => {
  const dispatch = vi.spyOn(window.pywebview!.api, "dispatch");
  const notify = vi.fn(() => Promise.resolve(null));

  beforeEach(() => {
    dispatch.mockClear();
    notify.mockClear();
    window.notify = notify;
    render_ui(
      <>
        <GpxDrop className="area"><p>inside</p></GpxDrop>
        <p>outside</p>
      </>,
    );
  });

  it("sends the text of dropped GPX files to the backend", async () => {
    fireEvent.drop(screen.getByText("inside"), drag_data([
      file("day 1.gpx", "<gpx>1</gpx>"), file("DAY2.GPX", "<gpx>2</gpx>"),
    ]));
    await waitFor(() => expect(dispatch).toHaveBeenCalledWith(
      "import_routes",
      [
        { name: "day 1.gpx", text: "<gpx>1</gpx>" },
        { name: "DAY2.GPX", text: "<gpx>2</gpx>" },
      ],
    ));
    expect(notify).not.toHaveBeenCalled();
  });

  it("names the dropped files that are not GPX", async () => {
    fireEvent.drop(screen.getByText("inside"), drag_data([
      file("photo.jpg"), file("day.gpx", "<gpx/>"),
    ]));
    expect(notify).toHaveBeenCalledWith(
      "photo.jpg", "warning", t("gpx_drop.not_gpx"),
    );
    await waitFor(() => expect(dispatch).toHaveBeenCalledWith(
      "import_routes", [{ name: "day.gpx", text: "<gpx/>" }],
    ));
  });

  it("reports a file it cannot read", async () => {
    const broken = file("day.gpx");
    broken.arrayBuffer = () => Promise.reject(new Error("gone"));
    fireEvent.drop(screen.getByText("inside"), drag_data([broken]));
    await waitFor(() => expect(notify).toHaveBeenCalledWith(
      "day.gpx: Error: gone", "error", t("gpx_drop.read_failed"),
    ));
    expect(dispatch).not.toHaveBeenCalled();
  });

  it("refuses a file that is not UTF-8 and adds the others", async () => {
    fireEvent.drop(screen.getByText("inside"), drag_data([
      file("cp1251.gpx", [0xcf, 0xe8, 0xea]), file("day.gpx", "<gpx/>"),
    ]));
    await waitFor(() => expect(dispatch).toHaveBeenCalledWith(
      "import_routes", [{ name: "day.gpx", text: "<gpx/>" }],
    ));
    expect(notify).toHaveBeenCalledTimes(1);
    expect(notify).toHaveBeenCalledWith(
      expect.stringContaining("cp1251.gpx: "),
      "error",
      t("gpx_drop.read_failed"),
    );
  });

  it("shows a hint while files are dragged over it", () => {
    const inside = screen.getByText("inside");
    const area = inside.parentElement!;
    fireEvent.dragOver(inside, drag_data([]));
    expect(screen.getByText(t("gpx_drop.hint"))).toBeInTheDocument();

    /* jsdom has no DragEvent, so relatedTarget is set by hand. */
    const leave = (to: Element | null): void => {
      const event = createEvent.dragLeave(inside);
      Object.defineProperty(event, "relatedTarget", { value: to });
      fireEvent(inside, event);
    };
    leave(area);
    expect(screen.getByText(t("gpx_drop.hint"))).toBeInTheDocument();
    leave(null);
    expect(screen.queryByText(t("gpx_drop.hint"))).not.toBeInTheDocument();
  });

  it("refuses files outside of it", () => {
    const data = drag_data([]);
    data.dataTransfer.dropEffect = "copy";
    const event = createEvent.dragOver(screen.getByText("outside"), data);
    fireEvent(screen.getByText("outside"), event);
    expect(event.defaultPrevented).toBe(true);
    expect((event as DragEvent).dataTransfer!.dropEffect).toBe("none");
    expect(screen.queryByText(t("gpx_drop.hint"))).not.toBeInTheDocument();
  });

  it("leaves dragged text alone", () => {
    for (const where of ["inside", "outside"])
      expect(fireEvent.dragOver(
        screen.getByText(where), drag_data([], ["text/plain"]),
      )).toBe(true);
    expect(screen.queryByText(t("gpx_drop.hint"))).not.toBeInTheDocument();
  });
});
