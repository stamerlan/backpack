/* The selected route as the sheet shows it, next to the list of routes or in
 * place of it: the title and stats over the same details a row of the side
 * panel opens.
 *
 * Properties:
 *   - id: Model id of the route.
 *   - title: Route title, owned by the document view.
 *   - notes: Route notes as markdown, owned by the document view.
 *   - stats: Distance, duration and elevation totals, null while unknown.
 *   - track: The route as the map draws it.
 *   - flags: The markers to show on the elevation profile.
 *   - actions: Buttons to show next to the delete action.
 *   - on_back: Returns to the list, null while the list is shown too.
 *   - on_change: Reports the edited title and notes on every keystroke.
 *   - on_remove: Drops the route once the backend has been told.
 *   - on_hover: Reports the point under the profile cursor, null once the
 *     cursor has left.
 *   - profile_ref: Receives the handle of the elevation profile.
 */
import type { ReactNode, Ref } from "react";
import { Button } from "@fluentui/react-components";
import { useTranslation } from "react-i18next";
import { icon } from "./icon";
import type { Coord, RouteTrack } from "./route-map";
import type { ProfileFlag, RouteProfileApi } from "./route-profile";
import { RouteDetails, RouteText, type RouteStats } from "./route-row";
import "./route-pane.css";

export function RoutePane(props: {
  id: string;
  title: string;
  notes: string;
  stats: RouteStats | null;
  track: RouteTrack;
  flags: ProfileFlag[];
  actions: ReactNode;
  on_back: (() => void) | null;
  on_change: (title: string, notes: string) => void;
  on_remove: () => void;
  on_hover: (point: Coord | null) => void;
  profile_ref: Ref<RouteProfileApi>;
}) {
  const { t } = useTranslation();

  return (
    <section className="route-pane" aria-label={t("route_pane.label")}>
      <div className="route-pane-head">
        {props.on_back && (
          <Button
            className="route-pane-back"
            appearance="subtle"
            title={t("route_pane.back")}
            aria-label={t("route_pane.back")}
            icon={icon("chevron", 16)}
            onClick={props.on_back}
          />
        )}
        <span
          className="route-row-swatch"
          style={{ backgroundColor: props.track.color }}
        />
        <RouteText
          title={props.title}
          stats={props.stats}
          editable
          on_change={(title) => props.on_change(title, props.notes)}
        />
      </div>
      <RouteDetails
        id={props.id}
        notes={props.notes}
        track={props.track}
        flags={props.flags}
        actions={props.actions}
        on_change={(notes) => props.on_change(props.title, notes)}
        on_remove={props.on_remove}
        on_hover={props.on_hover}
        profile_ref={props.profile_ref}
      />
    </section>
  );
}
