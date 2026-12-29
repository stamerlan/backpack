/* What the side panel shows in place of the list while the trip has no routes:
 * where routes come from and how to add them.
 *
 * Properties:
 *   - on_draw: Starts drawing a route.
 *
 * State:
 *   - (none)
 */
import { Button } from "@fluentui/react-components";
import { useTranslation } from "react-i18next";
import api from "./api";
import { icon } from "./icon";
import "./empty-trip.css";

export function EmptyTrip(props: { on_draw: () => void }) {
  const { t } = useTranslation();

  return (
    <section className="empty-trip">
      <span className="empty-trip-icon">{icon("doc-import", 36)}</span>
      <h2>{t("empty_trip.title")}</h2>
      <p>{t("empty_trip.text")}</p>
      <Button
        appearance="primary"
        size="large"
        onClick={() => api.add_route()}
      >
        + {t("doc.add_route")}
      </Button>
      <Button
        className="empty-trip-draw"
        appearance="subtle"
        icon={icon("draw")}
        onClick={props.on_draw}
      >
        {t("draw.start")}
      </Button>
    </section>
  );
}
