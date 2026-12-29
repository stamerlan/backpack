/* The controls of a route being drawn, with a line under them that says what
 * to do next or what went wrong. They are over the map, or in the sheet.
 *
 * Properties:
 *   - drawing: The route being drawn.
 *   - straight: Whether the next points are connected by a straight line
 *     instead of trails.
 *   - on_mode: Reports the way to connect the next points.
 */
import { Button, mergeClasses } from "@fluentui/react-components";
import { useTranslation } from "react-i18next";
import api from "./api";
import { icon } from "./icon";
import type { Coord, TrackPoint } from "./route-map";
import type { RouteStats } from "./route-row";
import "./draw-bar.css";

/* A route while the user draws it. The backend keeps it and works out the line
 * between the points.
 */
export interface Drawing {
  route_id: string | null;  /* the route being extended, null for a new one */
  track: TrackPoint[];      /* the line so far, with that of the route */
  stats: RouteStats | null;
  points: Coord[];          /* where the line starts and what it goes through */
  pending: Coord[];         /* added, but the line does not go there yet */
  rejected: Coord | null;   /* not added, since no trail leads there */
  failed: boolean;          /* the way to the first pending point is missing */
  can_finish: boolean;
}

export function DrawBar(props: {
  drawing: Drawing;
  straight: boolean;
  on_mode: (straight: boolean) => void;
}) {
  const { t } = useTranslation();
  const { points, pending, rejected, failed, can_finish } = props.drawing;
  const own_points = points.length + pending.length
    - (props.drawing.route_id === null ? 0 : 1);

  function message() {
    if (rejected !== null)
      return (
        <div className="draw-bar-note warning" role="alert">
          <span>{t("draw.no_trail")}</span>
          <Button
            size="small"
            onClick={() => api.add_drawing_point(rejected, true)}
          >
            {t("draw.go_straight")}
          </Button>
        </div>
      );
    if (failed)
      return (
        <div className="draw-bar-note warning" role="alert">
          <span>{t("draw.failed")}</span>
          <Button size="small" onClick={() => api.retry_drawing()}>
            {t("draw.retry")}
          </Button>
        </div>
      );
    return (
      <div className="draw-bar-note">
        {t(own_points === 0 && props.drawing.route_id === null
          ? "draw.pick_start" : "draw.pick_next")}
      </div>
    );
  }

  return (
    <div className="draw-bar" role="group" aria-label={t("draw.label")}>
      <div className="draw-bar-controls">
        <div
          className="draw-bar-modes"
          role="radiogroup"
          aria-label={t("draw.mode")}
        >
          {([[false, "draw.trails"], [true, "draw.straight"]] as const).map(
            ([straight, label]) => (
              <label
                key={label}
                className={mergeClasses(
                  straight === props.straight && "checked",
                )}
              >
                <input
                  type="radio"
                  name="draw-mode"
                  checked={straight === props.straight}
                  onChange={() => props.on_mode(straight)}
                />
                {icon(straight ? "straight" : "trail", 16)}
                {t(label)}
              </label>
            )
          )}
        </div>
        <div className="draw-bar-actions">
          <Button
            appearance="subtle"
            icon={icon("undo", 16)}
            disabled={own_points === 0}
            title={t("draw.undo")}
            aria-label={t("draw.undo")}
            onClick={() => api.undo()}
          />
          <Button onClick={() => api.cancel_drawing()}>
            {t("dialog.cancel")}
          </Button>
          <Button
            appearance="primary"
            disabled={!can_finish}
            onClick={() => api.finish_drawing()}
          >
            {t("draw.done")}
          </Button>
        </div>
      </div>
      {message()}
    </div>
  );
}
