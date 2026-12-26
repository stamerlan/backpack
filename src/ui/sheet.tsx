/* The work area under the app bar. Where the window is too narrow or too tall
 * for panels beside the map, the open panel is a sheet over the lower part of
 * the map, and this component holds its height and the handle that changes it:
 * dragged to follow the pointer, or tapped to step through the heights.
 *
 * Properties:
 *   - className: Classes of the area, which say how it is laid out.
 *   - open: Whether a sheet is shown.
 *   - size: The height the sheet rests at.
 *   - keep_map: Whether even the highest sheet leaves the map usable.
 *   - tall: Whether the window has room for a sheet over half its height and a
 *     usable map. If not, a sheet that keeps the map stops at half.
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

/* A part of the work area plus a number of pixels. */
interface Height {
  percent: number;
  px: number;
}

const HEIGHTS: Record<SheetSize, Height> = {
  peek: { percent: 0, px: 132 },
  half: { percent: 50, px: 0 },
  full: { percent: 92, px: 0 },
};

/* Leaves the map 420px, which fit its controls with the layer list open, at the
 * size they have on a touch screen.
 */
const FULL_KEEPING_MAP: Height = { percent: 100, px: -420 };

/* How far the pointer moves before a tap turns into a drag. */
const DRAG_SLOP = 5;

export function SheetArea(props: {
  className: string;
  open: boolean;
  size: SheetSize;
  keep_map: boolean;
  tall: boolean;
  on_resize: (size: SheetSize) => void;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const area = useRef<HTMLDivElement>(null);
  const dragged = useRef(false);
  const [grab, set_grab] = useState<{ y: number; height: number } | null>(null);
  const [height, set_height] = useState<number | null>(null);

  const heights = props.keep_map
    ? { ...HEIGHTS, full: FULL_KEEPING_MAP }
    : HEIGHTS;
  const sizes = props.keep_map && !props.tall
    ? SIZES.filter((size) => size !== "full")
    : SIZES;
  /* The window may have shrunk since the size was picked. */
  const current = sizes.includes(props.size) ? props.size : "half";

  function to_px(size: SheetSize): number {
    const { percent, px } = heights[size];
    return area.current!.clientHeight * percent / 100 + px;
  }

  function release(): void {
    set_grab(null);
    if (height === null)
      return;
    const distance = (size: SheetSize): number =>
      Math.abs(to_px(size) - height);
    set_height(null);
    props.on_resize(sizes.reduce((best, size) =>
      distance(size) < distance(best) ? size : best
    ));
  }

  const { percent, px } = heights[current];
  const style = {
    "--sheet-height": height === null
      ? `calc(${percent}% + ${px}px)`
      : `${height}px`,
  } as CSSProperties;

  return (
    <div
      ref={area}
      className={mergeClasses(
        props.className,
        props.open && "sheet-open",
        props.keep_map && "keep-map",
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
            set_grab({ y: event.clientY, height: to_px(current) });
          }}
          onPointerMove={(event) => {
            if (grab === null)
              return;
            const moved = grab.y - event.clientY;
            if (!dragged.current && Math.abs(moved) < DRAG_SLOP)
              return;
            dragged.current = true;
            set_height(Math.min(
              Math.max(grab.height + moved, to_px("peek")),
              to_px(sizes[sizes.length - 1]!),
            ));
          }}
          onLostPointerCapture={release}
          onClick={(event) => {
            /* The click that ends a drag. One from the keyboard has no
             * detail.
             */
            if (dragged.current && event.detail !== 0)
              return;
            const next = sizes.indexOf(current) + 1;
            props.on_resize(sizes[next % sizes.length]!);
          }}
        />
      )}
      {props.children}
    </div>
  );
}
