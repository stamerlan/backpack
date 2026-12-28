/* The details of a marker, shown where those of a point of interest are.
 *
 * Properties:
 *   - marker: The marker to describe.
 *   - place: Where it is along a route.
 *   - pass: Where that route passes it first, if any does.
 *   - on_edit: Opens the form.
 *   - on_remove: Deletes the marker, once the user has confirmed it.
 *   - on_close: Closes the card.
 */
import { Button, makeStyles, tokens } from "@fluentui/react-components";
import { useTranslation } from "react-i18next";
import { confirm_delete } from "./dialog-host";
import { elev_str } from "./i18n";
import { icon } from "./icon";
import { kind_of, type MarkerPass, type MarkerView } from "./markers";
import { CardHead, CardPlace, ON_ROUTE_M } from "./poi-card";
import "./marker-card.css";

const useStyles = makeStyles({
  remove: {
    color: tokens.colorPaletteRedForeground1,
  },
});

export function MarkerCard(props: {
  marker: MarkerView;
  place: string;
  pass: MarkerPass | undefined;
  on_edit: () => void;
  on_remove: () => void;
  on_close: () => void;
}) {
  const { t } = useTranslation();
  const styles = useStyles();
  const { marker, pass } = props;
  const kind = kind_of(marker);
  const about = [t(`marker.kind.${kind.id}`)];
  /* Only the route knows how high it is, and a slope near it can be steep. */
  if (pass !== undefined && pass.off_m < ON_ROUTE_M)
    about.push(elev_str(pass.elev_m));

  const remove = async (): Promise<void> => {
    const confirmed = await confirm_delete(
      t,
      t("marker.delete_confirm_title"),
      t("marker.delete_confirm_text"),
    );
    if (confirmed)
      props.on_remove();
  };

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
      <div className="poi-card-actions">
        <Button
          appearance="subtle"
          size="small"
          icon={icon("edit", 16)}
          onClick={props.on_edit}
        >
          {t("marker.edit")}
        </Button>
        <Button
          className={styles.remove}
          appearance="subtle"
          size="small"
          icon={icon("trash", 16)}
          onClick={() => void remove()}
        >
          {t("marker.delete")}
        </Button>
      </div>
    </section>
  );
}
