/* The markers of the trip, in the order the routes pass them. Those on no route
 * are the last.
 *
 * Properties:
 *   - markers: The markers to list, sorted.
 *   - opened: Id of the marker whose details are open, or null.
 *   - on_open: Opens the details of a marker, or closes them with null.
 */
import { mergeClasses } from "@fluentui/react-components";
import { useTranslation } from "react-i18next";
import { icon } from "./icon";
import { kind_of, type MarkerView } from "./markers";
import "./marker-list.css";

export function MarkerList(props: {
  markers: MarkerView[];
  opened: string | null;
  on_open: (id: string | null) => void;
}) {
  const { t } = useTranslation();
  return (
    <section className="marker-list" aria-label={t("marker.list")}>
      <h2>{t("marker.list")}</h2>
      <ul>
        {props.markers.map((marker) => {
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
