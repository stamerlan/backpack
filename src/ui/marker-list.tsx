/* The markers of the trip, in the order the routes pass them. Those on no route
 * are the last. The details of one open under its row.
 *
 * Properties:
 *   - markers: The markers to list, sorted.
 *   - hidden: Whether the map does not show them.
 *   - opened: Id of the marker whose details are open, or null.
 *   - actions: The buttons that close the opened marker.
 *   - on_open: Opens the details of a marker, or closes them with null.
 *   - on_add: Lets the user pick the place of a new marker.
 *   - on_hide: Hides all markers from the map, or shows them again.
 *   - on_zoom: Shows the opened marker on the map close up.
 *   - on_change: Reports the opened marker with every change.
 */
import { Button, mergeClasses } from "@fluentui/react-components";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { icon } from "./icon";
import { MarkerDetails, MarkerText } from "./marker-details";
import type { Marker, MarkerView } from "./markers";
import "./marker-list.css";

export function MarkerList(props: {
  markers: MarkerView[];
  hidden: boolean;
  opened: string | null;
  on_open: (id: string | null) => void;
  on_add: () => void;
  on_hide: () => void;
  actions: ReactNode;
  on_zoom: () => void;
  on_change: (marker: Marker) => void;
}) {
  const { t } = useTranslation();
  const { markers, hidden } = props;
  const hide_label = t(hidden ? "marker.show" : "marker.hide");
  return (
    <section className="marker-list" aria-label={t("marker.list")}>
      <div className="marker-list-head">
        <h2>{t("marker.list")}</h2>
        {markers.length > 0 && (
          <Button
            appearance="subtle"
            title={hide_label}
            aria-label={hide_label}
            icon={icon(hidden ? "eye-off" : "eye", 16)}
            onClick={props.on_hide}
          />
        )}
      </div>
      {markers.length === 0 && <p>{t("marker.empty")}</p>}
      <ul className={mergeClasses(hidden && "hidden-markers")}>
        {markers.map((marker) => {
          const opened = marker.id === props.opened;
          return (
            <li
              key={marker.id}
              id={marker.id}
              className={mergeClasses("marker-row", opened && "opened")}
            >
              {/* Clicks on the button and on the text over it both end up
                * here.
                */}
              <div
                className="route-row-main"
                onClick={() => props.on_open(opened ? null : marker.id)}
              >
                <button
                  type="button"
                  className="route-row-select"
                  aria-label={marker.title}
                  aria-expanded={opened}
                />
                <MarkerText
                  marker={marker}
                  editable={opened}
                  on_change={props.on_change}
                />
              </div>
              {opened && (
                <MarkerDetails
                  marker={marker}
                  actions={props.actions}
                  on_zoom={props.on_zoom}
                  on_change={props.on_change}
                />
              )}
            </li>
          );
        })}
      </ul>
      <div className="marker-list-add">
        <Button icon={icon("pin")} onClick={props.on_add}>
          {t("marker.add")}
        </Button>
      </div>
    </section>
  );
}
