/* The route being drawn as the panel shows it, in place of its row or after
 * the others: the color, title and stats, and the elevation profile so far.
 *
 * Properties:
 *   - title: Title of the route being extended, empty for a new one.
 *   - color: The color the map draws it in.
 *   - drawing: The route being drawn.
 *   - on_hover: Reports the point under the profile cursor, null once the
 *     cursor has left.
 *   - children: The controls, if they go here.
 */
import { useEffect, useRef, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { Drawing } from "./draw-bar";
import type { Coord } from "./route-map";
import { RouteProfile, type ProfileFlag } from "./route-profile";
import { RouteText } from "./route-row";
import "./draw-row.css";

/* The profile draws them again for a new list. */
const NO_FLAGS: ProfileFlag[] = [];

export function DrawRow(props: {
  title: string;
  color: string;
  drawing: Drawing;
  on_hover: (point: Coord | null) => void;
  children?: ReactNode;
}) {
  const { t } = useTranslation();
  const { track, stats, route_id } = props.drawing;
  const row = useRef<HTMLElement>(null);

  /* Newer browsers return a promise here, which is no cleanup. */
  useEffect(() => {
    void row.current!.scrollIntoView({ block: "nearest" });
  }, []);

  return (
    <section
      ref={row}
      className="route-row draw-row selected"
      aria-label={t("draw.label")}
    >
      <div className="draw-row-head">
        <span
          className="route-row-swatch"
          style={{ backgroundColor: props.color }}
        />
        <RouteText
          title={route_id === null ? t("draw.new_route") : props.title}
          stats={stats}
          editable={false}
          on_change={() => {}}
        />
      </div>
      {/* Over the profile, to be in view in a low sheet too. */}
      {props.children}
      {track.length > 0 ? (
        <RouteProfile
          track={track}
          flags={NO_FLAGS}
          on_hover={props.on_hover}
          on_leave={() => props.on_hover(null)}
        />
      ) : (
        <div className="draw-row-empty">{t("draw.profile_later")}</div>
      )}
    </section>
  );
}
