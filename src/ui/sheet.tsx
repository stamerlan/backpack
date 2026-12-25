/* The work area under the app bar. Where the window is too narrow or too tall
 * for panels beside the map, the open panel is a sheet over the lower part of
 * the map, and this component holds its height and the handle that changes it:
 * dragged to follow the pointer, or tapped to step through the heights.
 *
 * Properties:
 *   - className: Classes of the area, which say how it is laid out.
 *   - open: Whether a sheet is shown.
 *   - size: The height the sheet rests at.
 *   - on_resize: Reports the height the user picked.
 *   - children: The document and the assistant.
 *
 * State:
 *   - grab: Where a running drag started, null while there is none.
 *   - height: Height of the sheet in pixels while it follows the pointer, null
 *     while it rests. It lives here rather than in the app so that a drag does
 *     not render the document on each move.
 */
import {
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { mergeClasses } from "@fluentui/react-components";
import { useTranslation } from "react-i18next";
import "./sheet.css";

export type SheetSize = "peek" | "half" | "full";

/* From the lowest to the highest. The lowest fits the handle and a title. */
const SIZES: SheetSize[] = ["peek", "half", "full"];
const HEIGHTS: Record<SheetSize, string> = {
  peek: "132px",
  half: "50%",
  full: "92%",
};

/* How far the pointer moves before a tap turns into a drag. */
const DRAG_SLOP = 5;

function to_px(size: SheetSize, total: number): number {
  const value = parseFloat(HEIGHTS[size]);
  return HEIGHTS[size].endsWith("%") ? total * value / 100 : value;
}

export function SheetArea(props: {
  className: string;
  open: boolean;
  size: SheetSize;
  on_resize: (size: SheetSize) => void;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const area = useRef<HTMLDivElement>(null);
  const dragged = useRef(false);
  const [grab, set_grab] = useState<{ y: number; height: number } | null>(null);
  const [height, set_height] = useState<number | null>(null);

  function release(): void {
    set_grab(null);
    if (height === null)
      return;
    const total = area.current!.clientHeight;
    const distance = (size: SheetSize): number =>
      Math.abs(to_px(size, total) - height);
    set_height(null);
    props.on_resize(SIZES.reduce((best, size) =>
      distance(size) < distance(best) ? size : best
    ));
  }

  const style = {
    "--sheet-height": height === null ? HEIGHTS[props.size] : `${height}px`,
  } as CSSProperties;

  return (
    <div
      ref={area}
      className={mergeClasses(
        props.className,
        props.open && "sheet-open",
        height !== null && "sheet-dragging",
      )}
      style={props.open ? style : undefined}
    >
      {props.open && (
        <button
          type="button"
          className="sheet-handle"
          title={t("sheet.resize")}
          aria-label={t("sheet.resize")}
          onPointerDown={(event) => {
            event.currentTarget.setPointerCapture(event.pointerId);
            dragged.current = false;
            set_grab({
              y: event.clientY,
              height: to_px(props.size, area.current!.clientHeight),
            });
          }}
          onPointerMove={(event) => {
            if (grab === null)
              return;
            const moved = grab.y - event.clientY;
            if (!dragged.current && Math.abs(moved) < DRAG_SLOP)
              return;
            dragged.current = true;
            const total = area.current!.clientHeight;
            set_height(Math.min(
              Math.max(grab.height + moved, to_px("peek", total)),
              to_px("full", total),
            ));
          }}
          onLostPointerCapture={release}
          onClick={(event) => {
            /* The click that ends a drag. One from the keyboard has no
             * detail.
             */
            if (dragged.current && event.detail !== 0)
              return;
            const next = SIZES.indexOf(props.size) + 1;
            props.on_resize(SIZES[next % SIZES.length]!);
          }}
        />
      )}
      {props.children}
    </div>
  );
}
