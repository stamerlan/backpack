/* The panel along the left edge of the document, resized by dragging its right
 * edge or with the arrow keys. In a narrow or tall window it is a sheet
 * instead, which has its height set from outside.
 *
 * Properties:
 *   - open: Whether the panel is shown. Hidden, it keeps its content mounted,
 *     so the fold of the notes and the width are the same when it comes back.
 *   - sheet: Whether the panel is a sheet.
 *   - children: What the panel holds.
 *
 * State:
 *   - width: Panel width in pixels. It lives here rather than in the document
 *     so that a drag does not render every card on each move.
 *   - grab: Where a running drag started, null while there is none.
 */
import { useRef, useState, type ReactNode } from "react";
import { mergeClasses } from "@fluentui/react-components";
import { useTranslation } from "react-i18next";
import "./side-panel.css";

const MIN_WIDTH = 320;
const MAX_WIDTH = 800;
const DEFAULT_WIDTH = 380;
const KEY_STEP = 20;

export function SidePanel(props: {
  open: boolean;
  sheet: boolean;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const panel = useRef<HTMLElement>(null);
  const [width, set_width] = useState(DEFAULT_WIDTH);
  const [grab, set_grab] = useState<{ x: number; width: number } | null>(null);

  /* Callers start from offsetWidth and not from width, since a narrow window
   * can show the panel narrower than that.
   */
  const resize = (next: number): void =>
    set_width(Math.min(Math.max(next, MIN_WIDTH), MAX_WIDTH));

  return (
    <aside
      ref={panel}
      className="side-panel"
      style={props.sheet ? undefined : { width }}
      aria-label={t("side_panel.label")}
      hidden={!props.open}
    >
      <div className="side-panel-content">{props.children}</div>
      {!props.sheet && (
        <div
          className={mergeClasses(
            "resize-handle", "side-panel-handle", grab !== null && "active",
          )}
          role="separator"
          tabIndex={0}
          aria-orientation="vertical"
          aria-label={t("side_panel.resize")}
          aria-valuemin={MIN_WIDTH}
          aria-valuemax={MAX_WIDTH}
          aria-valuenow={width}
          title={t("side_panel.resize")}
          onPointerDown={(event) => {
            event.preventDefault();
            event.currentTarget.setPointerCapture(event.pointerId);
            set_grab({ x: event.clientX, width: panel.current!.offsetWidth });
          }}
          onPointerMove={(event) => {
            if (grab !== null)
              resize(grab.width + event.clientX - grab.x);
          }}
          onLostPointerCapture={() => set_grab(null)}
          onKeyDown={(event) => {
            if (event.key === "ArrowLeft")
              resize(panel.current!.offsetWidth - KEY_STEP);
            else if (event.key === "ArrowRight")
              resize(panel.current!.offsetWidth + KEY_STEP);
          }}
        />
      )}
    </aside>
  );
}
