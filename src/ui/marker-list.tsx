/* The markers of the trip, in the order the routes pass them. Those on no route
 * are the last.
 *
 * Properties:
 *   - markers: The markers to list, sorted.
 *   - hidden: Whether the map does not show them.
 *   - opened: Id of the marker whose details are open, or null.
 *   - on_open: Opens the details of a marker, or closes them with null.
 *   - on_hide: Hides all markers from the map, or shows them again.
 */
import { Button, mergeClasses } from "@fluentui/react-components";
import { useTranslation } from "react-i18next";
import { icon } from "./icon";
import { kind_of, type MarkerView } from "./markers";
import "./marker-list.css";

export function MarkerList(props: {
  markers: MarkerView[];
  hidden: boolean;
  opened: string | null;
  on_open: (id: string | null) => void;
  on_hide: () => void;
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
            <li key={marker.id}>
              <button
                type="button"
                className={mergeClasses("marker-row", opened && "opened")}
                aria-expanded={opened}
                onClick={() => props.on_open(opened ? null : marker.id)}
              >
                <span className="marker-dot">
                  {icon(kind_of(marker).icon, 15)}
                </span>
                <span className="marker-row-text">
                  <strong title={marker.title}>{marker.title}</strong>
                  <span title={marker.place}>{marker.place}</span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
