/* One route of the trip: a header with the title, the distance and elevation
 * badges under it, then the elevation profile and the route notes. Edits are
 * reported upwards and sent to the backend on every keystroke, so the backend
 * knows about unsaved changes even if the window closes mid-edit.
 *
 * Properties:
 *   - id: Model id of the route, quoted back on every edit.
 *   - title: Route title, owned by the document view.
 *   - notes: Route notes as markdown, owned by the document view.
 *   - stats: Distance, duration and elevation totals, null while unknown.
 *   - track: The route's own sampled points, drawn by the profile chart.
 *   - color: Color of the route on the map, repeated beside the title.
 *   - selected: Outlines the card of the route the map emphasizes.
 *   - route_loading: Shows the header spinner while details load.
 *   - on_change: Reports the edited title and notes on every keystroke.
 *   - on_remove: Drops the card once the backend has been told.
 *   - on_hover: Reports the point under the profile cursor, null once the
 *     cursor has left.
 *   - grip_ref: Registers the grip as the drag activator for the sortable.
 *   - grip_props: dnd-kit attributes and listeners spread onto the grip so
 *     pointer, touch and keyboard all start a drag from the handle.
 *
 * State:
 *   - folded: Hides the profile and notes, leaving the header and badges.
 */
import { useState, type ButtonHTMLAttributes } from "react";
import {
  Badge,
  Button,
  Card,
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
import type { Coord, TrackPoint } from "./route-map";
import { RouteProfile } from "./route-profile";

/* Styling Fluent components through makeStyles keeps the overrides in Griffel's
 * atomic layer, so they win over the component's own styles without leaning on
 * the internal fui-* class names for specificity.
 */
const useStyles = makeStyles({
  card: {
    display: "flex",
    flexDirection: "column",
    gap: "8px",
    padding: "8px 12px 12px",
  },
  selected: {
    outline: `2px solid ${tokens.colorBrandStroke1}`,
    outlineOffset: "-2px",
  },
  header: {
    display: "flex",
    alignItems: "center",
    gap: "8px",
  },
  body: {
    display: "flex",
    flexDirection: "column",
    gap: "8px",
    minWidth: 0,
  },
  /* Dimmer than a plain icon button until the pointer is on it, so it reads
   * as a handle beside the title rather than a third action. It keeps the
   * full icon-button footprint though, so touch has a large enough target to
   * grab, and turns off touch scrolling so a drag starts instead of a pan.
   */
  grip: {
    color: tokens.colorNeutralForeground4,
    cursor: "grab",
    touchAction: "none",
    ":active": { cursor: "grabbing" },
  },
  /* The outline keeps the darkest route color visible on a dark card. */
  swatch: {
    flex: "none",
    width: "5px",
    height: "24px",
    borderRadius: tokens.borderRadiusSmall,
    outline: `1px solid ${tokens.colorNeutralStroke1}`,
  },
  title: {
    flex: "1 1 auto",
    minWidth: 0,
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
    fontSize: "17px",
    lineHeight: "1.3",
    fontWeight: tokens.fontWeightSemibold,
  },
  summary: {
    display: "flex",
    flexWrap: "wrap",
    gap: "6px",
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
  /* The badge only has room for the two totals, so the rest of the elevation
   * numbers ride along in its tooltip. Each value carries its own unit so the
   * whole tooltip follows the active system.
   */
  const net = stats.elev_net_m;
  return t("route_card.elevation_hint", {
    net: (net > 0 ? "+" : "") + elev_str(net),
    vertical: elev_str(stats.vertical_m),
    min: elev_str(stats.elev_min_m),
    max: elev_str(stats.elev_max_m),
    mean: elev_str(stats.elev_mean_m),
  });
}

export function RouteCard(props: {
  id: string;
  title: string;
  notes: string;
  stats: RouteStats | null;
  track: TrackPoint[];
  color: string;
  selected: boolean;
  route_loading?: boolean;
  on_change: (title: string, notes: string) => void;
  on_remove: (id: string) => void;
  on_hover: (point: Coord | null) => void;
  grip_ref?: (node: HTMLButtonElement | null) => void;
  grip_props?: ButtonHTMLAttributes<HTMLButtonElement>;
}) {
  const { t } = useTranslation();
  const styles = useStyles();
  const [folded, set_folded] = useState(false);
  const stats = props.stats;

  const change = (title: string, notes: string): void => {
    props.on_change(title, notes);
    api.set_route_info(props.id, title, notes);
  };

  /* Deleting a route is destructive, so ask before telling the backend. */
  const remove = async (): Promise<void> => {
    const confirmed = await confirm_delete(
      t,
      t("route_card.delete_confirm_title"),
      t("route_card.delete_confirm_text"),
    );
    if (!confirmed)
      return;
    void api.remove_route(props.id);
    props.on_remove(props.id);
  };

  return (
    <Card
      className={mergeClasses(styles.card, props.selected && styles.selected)}
    >
      <div className={styles.header}>
        <button
          type="button"
          ref={props.grip_ref}
          className={mergeClasses("icon-btn", styles.grip)}
          title={t("route_card.reorder")}
          aria-label={t("route_card.reorder")}
          {...props.grip_props}
        >
          {icon("grip", 12)}
        </button>
        <Button
          appearance="subtle"
          size="small"
          title={folded ? t("route_card.unfold") : t("route_card.fold")}
          aria-label={folded ? t("route_card.unfold") : t("route_card.fold")}
          aria-expanded={!folded}
          icon={
            <span className={"chevron" + (folded ? " folded" : "")}>
              {icon("chevron", 12)}
            </span>
          }
          onClick={() => set_folded((f) => !f)}
        />
        <span
          className={styles.swatch}
          style={{ backgroundColor: props.color }}
        />
        <Input
          className={styles.title}
          input={{ className: styles.titleInput }}
          appearance="underline"
          placeholder={t("route_card.untitled")}
          value={props.title}
          onChange={(_event, data) => change(data.value, props.notes)}
          onKeyDown={(event) => {
            /* Enter finishes the edit by leaving the field. */
            if (event.key === "Enter")
              event.currentTarget.blur();
          }}
        />
        {props.route_loading && (
          <Spinner size="tiny"
            title={t("route_card.loading")}
            aria-label={t("route_card.loading")}
          />
        )}
        <Button
          appearance="subtle"
          title={t("route_card.delete")}
          aria-label={t("route_card.delete")}
          icon={icon("trash", 16)}
          onClick={() => void remove()}
        />
      </div>
      {stats && (
        <div className={styles.summary}>
          <Badge
            appearance="tint"
            color="informative"
            shape="rounded"
            title={t("route_card.distance_hint")}
          >
            {dist_str(stats.dist_m)}
          </Badge>
          <Badge
            appearance="tint"
            color="informative"
            shape="rounded"
            title={t("route_card.duration_hint")}
          >
            {fmt_hm(stats.dur_s)}
          </Badge>
          <Badge
            appearance="tint"
            color="informative"
            shape="rounded"
            title={elev_title(t, stats)}
          >
            {`\u2197${elev_str(stats.ascent_m, false)} ` +
              `\u2198${elev_str(stats.descent_m)}`}
          </Badge>
        </div>
      )}
      {!folded && (
        <div className={styles.body}>
          {props.track.length > 0 && (
            <RouteProfile
              track={props.track}
              on_hover={props.on_hover}
              on_leave={() => props.on_hover(null)}
            />
          )}
          <MdInput
            placeholder={t("route_card.notes_placeholder")}
            value={props.notes}
            min_height={120}
            on_change={(value) => change(props.title, value)}
          />
        </div>
      )}
    </Card>
  );
}
