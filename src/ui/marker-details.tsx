/* A marker as the panel shows it while it is open there, in its row of the list
 * or in place of the list. Every change is kept as it is made.
 *
 * Properties:
 *   - marker: The marker to show.
 *   - editable: Whether the title is a field.
 *   - on_zoom: Shows the marker on the map close up.
 *   - on_change: Reports the marker with every change.
 *   - on_remove: Deletes the marker, once the user has confirmed it.
 */
import {
  Button,
  Textarea,
  makeStyles,
  mergeClasses,
  tokens,
} from "@fluentui/react-components";
import { useTranslation } from "react-i18next";
import { confirm_delete } from "./dialog-host";
import { icon } from "./icon";
import {
  MARKER_KINDS,
  kind_of,
  kind_str,
  type Marker,
  type MarkerView,
} from "./markers";
import { off_str } from "./poi-card";
import { TitleField } from "./route-row";
import "./marker-details.css";

const useStyles = makeStyles({
  remove: {
    marginLeft: "auto",
    color: tokens.colorPaletteRedForeground1,
  },
});

/* The picture and the title over the place, with the title as a field while it
 * is editable.
 */
export function MarkerText(props: {
  marker: MarkerView;
  editable: boolean;
  on_change: (marker: Marker) => void;
}) {
  const { t } = useTranslation();
  const { marker } = props;
  const kind = kind_of(marker);
  return (
    <>
      <span className="marker-dot">{icon(kind.icon, 15)}</span>
      <div className="route-row-text">
        {props.editable ? (
          <TitleField
            title={marker.name}
            placeholder={t(`marker.kind.${kind.id}`)}
            on_change={(name) => props.on_change({ ...marker, name })}
          />
        ) : (
          <div className="route-row-title" title={marker.title}>
            {marker.title}
          </div>
        )}
        <div className="marker-place" title={marker.place}>{marker.place}</div>
      </div>
    </>
  );
}

/* What there is to a marker besides the text above. */
export function MarkerDetails(props: {
  marker: MarkerView;
  on_zoom: () => void;
  on_change: (marker: Marker) => void;
  on_remove: () => void;
}) {
  const { t } = useTranslation();
  const styles = useStyles();
  const { marker } = props;
  const kind = kind_of(marker).id;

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
    <div className="marker-details">
      <div>
        <div
          className="marker-kinds"
          role="radiogroup"
          aria-label={t("marker.kinds")}
        >
          {MARKER_KINDS.map(({ id, icon: picture }) => (
            <label
              key={id}
              className={mergeClasses(id === kind && "checked")}
              title={t(`marker.kind.${id}`)}
            >
              <input
                type="radio"
                name="marker-kind"
                checked={id === kind}
                aria-label={t(`marker.kind.${id}`)}
                onChange={() => props.on_change({ ...marker, kind: id })}
              />
              {icon(picture, 18)}
            </label>
          ))}
        </div>
        <div className="marker-hint">{kind_str(marker, marker.pass, t)}</div>
        {marker.pass && (
          <div className="marker-hint">{off_str(marker.pass.off_m, t)}</div>
        )}
      </div>
      <Textarea
        aria-label={t("marker.note")}
        placeholder={t("marker.note")}
        value={marker.notes}
        onChange={(_event, { value }) =>
          props.on_change({ ...marker, notes: value })}
      />
      <div className="marker-hint">{t("marker.move_hint")}</div>
      <div className="route-row-actions">
        <Button
          appearance="subtle"
          size="small"
          icon={icon("fit", 16)}
          onClick={props.on_zoom}
        >
          {t("doc.zoom_to")}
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
    </div>
  );
}
