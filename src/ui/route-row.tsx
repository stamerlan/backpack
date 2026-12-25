/* One route in the side panel's list: its color, title and stats, with the
 * elevation profile, the notes and the delete action under them while the
 * route is selected. Edits are reported upwards and sent to the backend on
 * every keystroke, so the backend knows about unsaved changes even if the
 * window closes mid-edit.
 *
 * Properties:
 *   - id: Model id of the route, quoted back on every edit.
 *   - title: Route title, owned by the document view.
 *   - notes: Route notes as markdown, owned by the document view.
 *   - stats: Distance, duration and elevation totals, null while unknown.
 *   - track: The route as the map draws it: its color, sampled points and
 *     whether it is hidden.
 *   - selected: Shows the details and makes the title editable.
 *   - route_loading: Shows a spinner while details load.
 *   - on_select: Selects the route, or closes it when it is selected already.
 *   - on_hide: Hides the route from the map and the trip total, or shows it
 *     again.
 *   - on_change: Reports the edited title and notes on every keystroke.
 *   - on_remove: Drops the route once the backend has been told.
 *   - on_hover: Reports the point under the profile cursor, null once the
 *     cursor has left.
 *   - grip_ref: Registers the grip as the drag activator for the sortable.
 *   - grip_props: dnd-kit attributes and listeners spread onto the grip so
 *     pointer, touch and keyboard all start a drag from the handle.
 */
import type { ButtonHTMLAttributes } from "react";
import {
  Button,
  Input,
  makeStyles,
  mergeClasses,
  Spinner,
  tokens,
} from "@fluentui/react-components";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { dist_str, elev_str } from "./i18n";
import api from "./api";
import { confirm_delete } from "./dialog-host";
import { icon } from "./icon";
import { MdInput } from "./md-input";
import type { Coord, RouteTrack } from "./route-map";
import { RouteProfile } from "./route-profile";
import "./route-row.css";

/* Styling Fluent components through makeStyles keeps the overrides in Griffel's
 * atomic layer, so they win over the component's own styles without leaning on
 * the internal fui-* class names for specificity.
 */
const useStyles = makeStyles({
  title: {
    display: "flex",
    minHeight: "24px",
    height: "24px",
    border: "none",
    borderRadius: tokens.borderRadiusSmall,
    paddingLeft: 0,
    paddingRight: 0,
    backgroundColor: "transparent",
    boxShadow: "inset 0 -1px 0 transparent",
    "::before": { display: "none" },
    "::after": { display: "none" },
    ":hover": {
      backgroundColor: `color-mix(in srgb, ${
        tokens.colorNeutralForeground1
      } 4%, transparent)`,
    },
    ":focus-within": {
      boxShadow: `inset 0 -1px 0 ${tokens.colorNeutralForeground1}`,
    },
  },
  titleInput: {
    paddingLeft: 0,
    paddingRight: 0,
    fontFamily: tokens.fontFamilyBase,
    fontSize: tokens.fontSizeBase300,
    fontWeight: tokens.fontWeightSemibold,
    textOverflow: "ellipsis",
  },
  remove: {
    alignSelf: "flex-end",
    color: tokens.colorPaletteRedForeground1,
  },
});

export interface RouteStats {
  dist_m: number;
  dur_s: number;
  ascent_m: number;
  descent_m: number;
  vertical_m: number;
  elev_min_m: number;
  elev_max_m: number;
  elev_net_m: number;
  elev_mean_m: number;
}

function fmt_hm(seconds: number): string {
  const total = Math.round(seconds / 60);
  const h = Math.floor(total / 60);
  const m = total % 60;
  return `${h}:${String(m).padStart(2, "0")}`;
}

function elev_title(t: TFunction, stats: RouteStats): string {
  /* The row only has room for the two totals, so the rest of the elevation
   * numbers ride along in their tooltip. Each value carries its own unit so
   * the whole tooltip follows the active system.
   */
  const net = stats.elev_net_m;
  return t("route_row.elevation_hint", {
    net: (net > 0 ? "+" : "") + elev_str(net),
    vertical: elev_str(stats.vertical_m),
    min: elev_str(stats.elev_min_m),
    max: elev_str(stats.elev_max_m),
    mean: elev_str(stats.elev_mean_m),
  });
}

export function RouteRow(props: {
  id: string;
  title: string;
  notes: string;
  stats: RouteStats | null;
  track: RouteTrack;
  selected: boolean;
  route_loading: boolean;
  on_select: () => void;
  on_hide: () => void;
  on_change: (title: string, notes: string) => void;
  on_remove: () => void;
  on_hover: (point: Coord | null) => void;
  grip_ref: (node: HTMLButtonElement | null) => void;
  grip_props: ButtonHTMLAttributes<HTMLButtonElement>;
}) {
  const { t } = useTranslation();
  const styles = useStyles();
  const { stats, track, selected } = props;
  const label = props.title.trim() || t("route_row.untitled");
  const hide_label = t(track.hidden ? "route_row.show" : "route_row.hide");

  const change = (title: string, notes: string): void => {
    props.on_change(title, notes);
    api.set_route_info(props.id, title, notes);
  };

  /* Deleting a route is destructive, so ask before telling the backend. */
  const remove = async (): Promise<void> => {
    const confirmed = await confirm_delete(
      t,
      t("route_row.delete_confirm_title"),
      t("route_row.delete_confirm_text"),
    );
    if (!confirmed)
      return;
    void api.remove_route(props.id);
    props.on_remove();
  };

  return (
    <div className={mergeClasses("route-row", selected && "selected")}>
      <div className="route-row-head">
        <button
          type="button"
          ref={props.grip_ref}
          className="icon-btn route-row-grip"
          title={t("route_row.reorder")}
          aria-label={t("route_row.reorder")}
          {...props.grip_props}
        >
          {icon("grip", 12)}
        </button>
        {/* Clicks on the button and on the text over it both end up here. */}
        <div
          className={mergeClasses(
            "route-row-main", track.hidden && "hidden-route",
          )}
          onClick={props.on_select}
        >
          <button
            type="button"
            className="route-row-select"
            aria-label={label}
            aria-expanded={selected}
          />
          <span
            className="route-row-swatch"
            style={{ backgroundColor: track.color }}
          />
          <div className="route-row-text">
            {selected ? (
              <Input
                className={styles.title}
                input={{ className: styles.titleInput }}
                appearance="underline"
                placeholder={t("route_row.untitled")}
                value={props.title}
                onChange={(_event, data) => change(data.value, props.notes)}
                onClick={(event) => event.stopPropagation()}
                onKeyDown={(event) => {
                  /* Enter finishes the edit by leaving the field. */
                  if (event.key === "Enter")
                    event.currentTarget.blur();
                }}
              />
            ) : (
              <div className="route-row-title" title={label}>{label}</div>
            )}
            {stats && (
              <div className="route-row-stats">
                <span title={t("route_row.distance_hint")}>
                  {dist_str(stats.dist_m)}
                </span>
                <span title={t("route_row.duration_hint")}>
                  {`${fmt_hm(stats.dur_s)} ${t("units.h")}`}
                </span>
                <span title={elev_title(t, stats)}>
                  {`\u2197 ${elev_str(stats.ascent_m)}`}
                </span>
                <span title={elev_title(t, stats)}>
                  {`\u2198 ${elev_str(stats.descent_m)}`}
                </span>
              </div>
            )}
          </div>
        </div>
        {props.route_loading && (
          <Spinner size="tiny"
            title={t("route_row.loading")}
            aria-label={t("route_row.loading")}
          />
        )}
        <Button
          appearance="subtle"
          title={hide_label}
          aria-label={hide_label}
          icon={icon(track.hidden ? "eye-off" : "eye", 16)}
          onClick={props.on_hide}
        />
      </div>
      {selected && (
        <div className="route-row-details">
          {track.points.length > 0 && (
            <RouteProfile
              track={track.points}
              on_hover={props.on_hover}
              on_leave={() => props.on_hover(null)}
            />
          )}
          <MdInput
            placeholder={t("route_row.notes_placeholder")}
            value={props.notes}
            min_height={60}
            on_change={(value) => change(props.title, value)}
          />
          <Button
            className={styles.remove}
            appearance="subtle"
            size="small"
            icon={icon("trash", 16)}
            onClick={() => void remove()}
          >
            {t("route_row.delete")}
          </Button>
        </div>
      )}
    </div>
  );
}
