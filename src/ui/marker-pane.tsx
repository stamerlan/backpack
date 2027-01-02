/* The marker that is open in the panel as the sheet of a small window shows it,
 * in place of the list: the same as a row of the list opens.
 *
 * Properties:
 *   - marker: The marker to show.
 *   - actions: The buttons that close it.
 *   - on_back: Returns to the list.
 *   - on_zoom: Shows the marker on the map close up.
 *   - on_change: Reports the marker with every change.
 */
import { Button } from "@fluentui/react-components";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { icon } from "./icon";
import { MarkerDetails, MarkerText } from "./marker-details";
import type { Marker, MarkerView } from "./markers";
import "./route-pane.css";

export function MarkerPane(props: {
  marker: MarkerView;
  on_back: () => void;
  actions: ReactNode;
  on_zoom: () => void;
  on_change: (marker: Marker) => void;
}) {
  const { t } = useTranslation();
  return (
    <section
      className="route-pane marker-pane"
      aria-label={t("marker.selected")}
    >
      <div className="route-pane-head">
        <Button
          className="route-pane-back"
          appearance="subtle"
          title={t("poi.close")}
          aria-label={t("poi.close")}
          icon={icon("chevron", 16)}
          onClick={props.on_back}
        />
        <MarkerText
          marker={props.marker}
          editable
          on_change={props.on_change}
        />
      </div>
      <MarkerDetails
        marker={props.marker}
        actions={props.actions}
        on_zoom={props.on_zoom}
        on_change={props.on_change}
      />
      <div className="marker-hint marker-pane-hint">
        {t("marker.move_hint")}
      </div>
    </section>
  );
}
