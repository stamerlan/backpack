/* The head of the side panel: the trip title, a line that sums up the routes
 * and the trip notes, folded away until asked for. Edits are reported upwards
 * and sent to the backend on every keystroke, so the backend knows about
 * unsaved changes even if the window closes mid-edit.
 *
 * Properties:
 *   - id: Model id of the trip card, quoted back on every edit.
 *   - title: Trip title, owned by the document view.
 *   - notes: Trip notes as markdown, owned by the document view.
 *   - summary: What the routes add up to, empty while there are none.
 *   - on_change: Reports the edited title and notes on every keystroke.
 *
 * State:
 *   - folded: Whether the notes are folded away. Not saved, and every opened
 *     trip gets a header of its own, so its notes start out folded.
 */
import { useState } from "react";
import {
  Button,
  makeStyles,
  mergeClasses,
  tokens,
} from "@fluentui/react-components";
import { useTranslation } from "react-i18next";
import api from "./api";
import { icon } from "./icon";
import { MdInput } from "./md-input";
import "./trip-header.css";

const useStyles = makeStyles({
  fold: {
    flexShrink: 0,
    minWidth: "auto",
    color: tokens.colorBrandForegroundLink,
  },
});

export function TripHeader(props: {
  id: string;
  title: string;
  notes: string;
  summary: string;
  on_change: (title: string, notes: string) => void;
}) {
  const { t } = useTranslation();
  const styles = useStyles();
  const [folded, set_folded] = useState(true);
  const change = (title: string, notes: string): void => {
    props.on_change(title, notes);
    api.set_trip_info(props.id, title, notes);
  };

  return (
    <header className="trip-header">
      <div className="trip-header-top">
        <div
          className="trip-title"
          data-text={props.title || t("common.untitled_trip")}
        >
          <textarea
            rows={1}
            placeholder={t("common.untitled_trip")}
            value={props.title}
            /* A long title wraps, but it stays a single line of text. */
            onChange={(event) =>
              change(event.target.value.replace(/\n+/g, " "), props.notes)}
            onKeyDown={(event) => {
              /* Enter finishes the edit by leaving the field. */
              if (event.key === "Enter") {
                event.preventDefault();
                event.currentTarget.blur();
              }
            }}
          />
        </div>
        <Button
          className={styles.fold}
          appearance="subtle"
          size="small"
          iconPosition="after"
          icon={
            <span className={mergeClasses("chevron", folded && "folded")}>
              {icon("chevron", 12)}
            </span>
          }
          aria-expanded={!folded}
          onClick={() => set_folded((f) => !f)}
        >
          {t("trip_header.notes")}
        </Button>
      </div>
      {props.summary && <div className="trip-summary">{props.summary}</div>}
      {!folded && (
        <MdInput
          className="trip-notes"
          placeholder={t("trip_header.notes_placeholder")}
          value={props.notes}
          min_height={60}
          on_change={(value) => change(props.title, value)}
        />
      )}
    </header>
  );
}
