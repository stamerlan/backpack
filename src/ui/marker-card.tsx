/* The details of a marker over the map, next to it.
 *
 * Properties:
 *   - marker: The marker to describe.
 *   - place: Where it is along a route.
 *   - pass: Where that route passes it first, if any does.
 *   - on_edit: Shows the panel, where the marker can be changed. Null while it
 *     is shown.
 *   - on_close: Closes the card.
 */
import { Button } from "@fluentui/react-components";
import { useTranslation } from "react-i18next";
import { icon } from "./icon";
import {
  kind_of,
  kind_str,
  type MarkerPass,
  type MarkerView,
} from "./markers";
import { CardHead, CardPlace } from "./poi-card";
import "./marker-card.css";

export function MarkerCard(props: {
  marker: MarkerView;
  place: string;
  pass: MarkerPass | undefined;
  on_edit: (() => void) | null;
  on_close: () => void;
}) {
  const { t } = useTranslation();
  const { marker, pass } = props;

  return (
    <section className="poi-card" aria-label={t("marker.label")}>
      <CardHead
        icon={kind_of(marker).icon}
        title={marker.title}
        about={kind_str(marker, pass, t)}
        on_close={props.on_close}
      />
      <CardPlace place={props.place} off_m={pass?.off_m ?? null} />
      {marker.notes.trim() !== "" && (
        <div className="marker-card-note">{marker.notes}</div>
      )}
      {props.on_edit !== null && (
        <div className="poi-card-actions">
          <Button
            appearance="subtle"
            size="small"
            icon={icon("edit", 16)}
            onClick={props.on_edit}
          >
            {t("marker.edit")}
          </Button>
        </div>
      )}
    </section>
  );
}
