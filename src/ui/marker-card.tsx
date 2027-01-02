/* The details of a marker over the map, next to it.
 *
 * Properties:
 *   - marker: The marker to describe.
 *   - place: Where it is along a route.
 *   - pass: Where that route passes it first, if any does.
 *   - actions: The buttons that close it.
 *   - on_edit: Shows the panel, where the marker can be changed. Null while it
 *     is shown.
 */
import { Button } from "@fluentui/react-components";
import type { ReactNode } from "react";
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
  actions: ReactNode;
  on_edit: (() => void) | null;
}) {
  const { t } = useTranslation();
  const { marker, pass } = props;

  return (
    <section className="poi-card" aria-label={t("marker.label")}>
      <CardHead
        icon={kind_of(marker).icon}
        title={marker.title}
        about={kind_str(marker, pass, t)}
      />
      <CardPlace place={props.place} off_m={pass?.off_m ?? null} />
      {marker.notes.trim() !== "" && (
        <div className="marker-card-note">{marker.notes}</div>
      )}
      <div className="marker-hint">{t("marker.move_hint")}</div>
      <div className="poi-card-actions">
        {props.on_edit !== null && (
          <Button
            appearance="subtle"
            size="small"
            icon={icon("edit", 16)}
            onClick={props.on_edit}
          >
            {t("marker.edit")}
          </Button>
        )}
        {props.actions}
      </div>
    </section>
  );
}
