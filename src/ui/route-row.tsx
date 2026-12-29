/* One route in the list: its color, title and stats. In the side panel the
 * elevation profile, the notes and the delete action open under them while the
 * route is selected.
 *
 * Properties:
 *   - id: Model id of the route.
 *   - title: Route title, owned by the document view.
 *   - notes: Route notes as markdown, owned by the document view.
 *   - stats: Distance, duration and elevation totals, null while unknown.
 *   - track: The route as the map draws it: its color, sampled points and
 *     whether it is hidden.
 *   - selected: Marks the row as the selected one.
 *   - inline_details: Whether a selected row shows the details and makes the
 *     title editable. In a sheet they are shown apart from the list.
 *   - route_loading: Shows a spinner while details load.
 *   - lead: What the row starts with: the grip it is dragged by, and the radio
 *     button that picks it among its alternatives.
 *   - flags: The markers to show on the elevation profile.
 *   - drag_listeners: What starts a drag from the heading, the grip included.
 *   - actions: Buttons to show next to the delete action.
 *   - on_select: Selects the route, or closes it when it is selected already.
 *   - on_hide: Hides the route from the map and the trip total, or shows it
 *     again.
 *   - on_change: Reports the edited title and notes on every keystroke.
 *   - on_remove: Drops the route once the backend has been told.
 *   - on_hover: Reports the point under the profile cursor, null once the
 *     cursor has left.
 *   - profile_ref: Receives the handle of the elevation profile.
 */
import type { ComponentProps, ReactNode, Ref } from "react";
import {
  Button,
  Input,
  makeStyles,
  mergeClasses,
  Spinner,
  tokens,
} from "@fluentui/react-components";
import type { DraggableSyntheticListeners } from "@dnd-kit/core";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { dist_str, elev_str } from "./i18n";
import api from "./api";
import { confirm_delete } from "./dialog-host";
import { icon } from "./icon";
import { MdInput } from "./md-input";
import type { Coord, RouteTrack } from "./route-map";
import {
  RouteProfile,
  type ProfileFlag,
  type RouteProfileApi,
} from "./route-profile";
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
    marginLeft: "auto",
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

/* A title that turns into a field under the pointer or the focus. A drag from
 * it selects its text instead of moving the route.
 */
export function TitleField(props: {
  title: string;
  placeholder: string;
  on_change: (title: string) => void;
}) {
  const styles = useStyles();
  return (
    <Input
      className={mergeClasses("route-title-field", styles.title)}
      input={{ className: styles.titleInput }}
      appearance="underline"
      placeholder={props.placeholder}
      value={props.title}
      onChange={(_event, data) => props.on_change(data.value)}
      onClick={(event) => event.stopPropagation()}
      onPointerDown={(event) => event.stopPropagation()}
      onTouchStart={(event) => event.stopPropagation()}
      onKeyDown={(event) => {
        /* Enter finishes the edit by leaving the field. */
        if (event.key === "Enter")
          event.currentTarget.blur();
      }}
    />
  );
}

/* The title over the stats, with the title as a field while it is editable. */
export function RouteText(props: {
  title: string;
  stats: RouteStats | null;
  editable: boolean;
  on_change: (title: string) => void;
}) {
  const { t } = useTranslation();
  const { stats } = props;
  const label = props.title.trim() || t("route_row.untitled");

  return (
    <div className="route-row-text">
      {props.editable ? (
        <TitleField
          title={props.title}
          placeholder={t("route_row.untitled")}
          on_change={props.on_change}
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
  );
}

/* The handle a row or a whole choice is dragged by. It takes what dnd-kit
 * needs to start a drag from it with the keyboard.
 */
export function Grip(props: ComponentProps<"button">) {
  const { t } = useTranslation();
  return (
    <button
      type="button"
      className="icon-btn route-row-grip"
      title={t("route_row.reorder")}
      aria-label={t("route_row.reorder")}
      {...props}
    >
      {icon("grip", 12)}
    </button>
  );
}

/* What there is to a route besides the text above: the elevation profile, the
 * notes and what can be done with the route.
 */
export function RouteDetails(props: {
  id: string;
  notes: string;
  track: RouteTrack;
  flags: ProfileFlag[];
  actions: ReactNode;
  on_change: (notes: string) => void;
  on_remove: () => void;
  on_hover: (point: Coord | null) => void;
  profile_ref: Ref<RouteProfileApi>;
}) {
  const { t } = useTranslation();
  const styles = useStyles();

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
    <div className="route-row-details">
      {props.track.points.length > 0 && (
        <RouteProfile
          track={props.track.points}
          flags={props.flags}
          on_hover={props.on_hover}
          on_leave={() => props.on_hover(null)}
          ref={props.profile_ref}
        />
      )}
      <MdInput
        placeholder={t("route_row.notes_placeholder")}
        value={props.notes}
        min_height={60}
        on_change={props.on_change}
      />
      <div className="route-row-actions">
        {props.actions}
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
    </div>
  );
}

export function RouteRow(props: {
  id: string;
  title: string;
  notes: string;
  stats: RouteStats | null;
  track: RouteTrack;
  selected: boolean;
  inline_details: boolean;
  route_loading: boolean;
  lead: ReactNode;
  drag_listeners: DraggableSyntheticListeners;
  flags: ProfileFlag[];
  actions: ReactNode;
  on_select: () => void;
  on_hide: () => void;
  on_change: (title: string, notes: string) => void;
  on_remove: () => void;
  on_hover: (point: Coord | null) => void;
  profile_ref: Ref<RouteProfileApi>;
}) {
  const { t } = useTranslation();
  const { track, selected } = props;
  const expanded = selected && props.inline_details;
  const label = props.title.trim() || t("route_row.untitled");
  const hide_label = t(track.hidden ? "route_row.show" : "route_row.hide");

  return (
    <div className={mergeClasses("route-row", selected && "selected")}>
      <div className="route-row-head" {...props.drag_listeners}>
        {props.lead}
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
          <RouteText
            title={props.title}
            stats={props.stats}
            editable={expanded}
            on_change={(title) => props.on_change(title, props.notes)}
          />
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
      {expanded && (
        <RouteDetails
          id={props.id}
          notes={props.notes}
          track={track}
          flags={props.flags}
          actions={props.actions}
          on_change={(notes) => props.on_change(props.title, notes)}
          on_remove={props.on_remove}
          on_hover={props.on_hover}
          profile_ref={props.profile_ref}
        />
      )}
    </div>
  );
}
