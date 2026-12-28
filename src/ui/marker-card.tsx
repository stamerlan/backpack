/* The details of a marker, shown where those of a point of interest are.
 *
 * Properties:
 *   - marker: The marker to describe.
 *   - place: Where it is along a route.
 *   - pass: Where that route passes it first, if any does.
 *   - on_close: Closes the card.
 */
import { useTranslation } from "react-i18next";
import { elev_str } from "./i18n";
import { kind_of, type MarkerPass, type MarkerView } from "./markers";
import { CardHead, CardPlace, ON_ROUTE_M } from "./poi-card";
import "./marker-card.css";

export function MarkerCard(props: {
  marker: MarkerView;
  place: string;
  pass: MarkerPass | undefined;
  on_close: () => void;
}) {
  const { t } = useTranslation();
  const { marker, pass } = props;
  const kind = kind_of(marker);
  const about = [t(`marker.kind.${kind.id}`)];
  /* Only the route knows how high it is, and a slope near it can be steep. */
  if (pass !== undefined && pass.off_m < ON_ROUTE_M)
    about.push(elev_str(pass.elev_m));

  return (
    <section className="poi-card" aria-label={t("marker.label")}>
      <CardHead
        icon={kind.icon}
        title={marker.title}
        about={about.join(", ")}
        on_close={props.on_close}
      />
      <CardPlace place={props.place} off_m={pass?.off_m ?? null} />
      {marker.notes.trim() !== "" && (
        <div className="marker-card-note">{marker.notes}</div>
      )}
    </section>
  );
}
