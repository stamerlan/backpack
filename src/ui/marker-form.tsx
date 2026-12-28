/* The form of a marker, shown in place of its details while the user adds or
 * edits it. Every change is kept as it is made, so the form can also be left by
 * a click elsewhere. Cancel takes all of them back.
 *
 * Properties:
 *   - marker: The marker to edit.
 *   - is_new: Whether the marker was just added.
 *   - on_change: Reports the marker with every change.
 *   - on_done: Closes the form.
 *   - on_cancel: Closes the form and undoes what was done since it opened.
 */
import { useEffect, useRef } from "react";
import {
  Button,
  Input,
  Textarea,
  mergeClasses,
} from "@fluentui/react-components";
import { useTranslation } from "react-i18next";
import { icon } from "./icon";
import { MARKER_KINDS, kind_of, type Marker } from "./markers";
import "./marker-form.css";

export function MarkerForm(props: {
  marker: Marker;
  is_new: boolean;
  on_change: (marker: Marker) => void;
  on_done: () => void;
  on_cancel: () => void;
}) {
  const { t } = useTranslation();
  const { marker } = props;
  const name = useRef<HTMLInputElement>(null);
  const kind = kind_of(marker).id;

  /* The map takes the form in only after this effect. Scrolling to the field
   * would move the map under its markers.
   */
  useEffect(() => {
    const frame = requestAnimationFrame(
      () => name.current?.focus({ preventScroll: true })
    );
    return () => cancelAnimationFrame(frame);
  }, []);

  return (
    <form
      className="marker-form"
      aria-label={t(props.is_new ? "marker.new_title" : "marker.edit_title")}
      onSubmit={(event) => {
        event.preventDefault();
        props.on_done();
      }}
    >
      <h2>{t(props.is_new ? "marker.new_title" : "marker.edit_title")}</h2>
      <Input
        ref={name}
        aria-label={t("marker.name")}
        placeholder={t(`marker.kind.${kind}`)}
        value={marker.name}
        onChange={(_event, { value }) =>
          props.on_change({ ...marker, name: value })}
      />
      <div>
        <div
          className="marker-form-kinds"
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
        <div className="marker-form-hint">{t(`marker.kind.${kind}`)}</div>
      </div>
      <Textarea
        aria-label={t("marker.note")}
        placeholder={t("marker.note")}
        value={marker.notes}
        onChange={(_event, { value }) =>
          props.on_change({ ...marker, notes: value })}
      />
      <div className="marker-form-hint">{t("marker.move_hint")}</div>
      <div className="marker-form-actions">
        <Button onClick={props.on_cancel}>{t("dialog.cancel")}</Button>
        <Button type="submit" appearance="primary">{t("marker.done")}</Button>
      </div>
    </form>
  );
}
