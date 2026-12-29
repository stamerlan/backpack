/* Slim toolbar spanning the window above the work area. It is the home for
 * window-level chrome: the menu button, the side panel toggle, undo and redo,
 * the open document title and the assistant toggle, so nothing floats over the
 * content any more.
 *
 * Properties:
 *   - title: The open trip's title, empty for one not named yet.
 *   - filename: The open file's base name, or null for a trip not saved to a
 *     file yet. Shown under the title so the source is always visible.
 *   - dirty: Whether the trip has unsaved changes, shown as a dot by the title.
 *   - can_undo: Whether there is an edit to undo.
 *   - can_redo: Whether there is an undone edit to do again.
 *   - panel_open: Whether the side panel is shown, which its toggle shows as
 *     its pressed state.
 *   - assist_open: Whether the assistant panel is out, which the toggle
 *     shows as its pressed state.
 *   - on_menu_click: Opens the slide-out menu.
 *   - on_panel_toggle: Shows or hides the side panel.
 *   - on_assist_toggle: Shows or hides the assistant panel.
 */
import {
  mergeClasses,
  Toolbar,
  ToolbarButton,
  ToolbarGroup,
  ToolbarToggleButton,
} from "@fluentui/react-components";
import { useTranslation } from "react-i18next";
import api from "./api";
import { icon } from "./icon";
import "./app-bar.css";

export function AppBar(props: {
  title: string;
  filename: string | null;
  dirty: boolean;
  can_undo: boolean;
  can_redo: boolean;
  panel_open: boolean;
  assist_open: boolean;
  on_menu_click: () => void;
  on_panel_toggle: () => void;
  on_assist_toggle: () => void;
}) {
  const { t } = useTranslation();
  const has_title = props.title.trim().length > 0;
  const assist_label = props.assist_open
    ? t("app_bar.hide_assistant")
    : t("app_bar.show_assistant");

  return (
    <header className="app-bar">
      <Toolbar
        className="app-bar-toolbar"
        aria-label={t("app_bar.label")}
        checkedValues={{
          panel: props.panel_open ? ["trip"] : [],
          assist: props.assist_open ? ["on"] : [],
        }}
        onCheckedValueChange={(_event, { name }) => {
          if (name === "panel")
            props.on_panel_toggle();
          else
            props.on_assist_toggle();
        }}
      >
        <ToolbarGroup className="app-bar-start">
          <ToolbarButton
            appearance="subtle"
            title={t("app_bar.open_menu")}
            aria-label={t("app_bar.open_menu")}
            icon={icon("menu")}
            onClick={props.on_menu_click}
          />
          <ToolbarToggleButton appearance="subtle" name="panel" value="trip">
            {t("side_panel.label")}
          </ToolbarToggleButton>
          <ToolbarButton
            appearance="subtle"
            title={t("app_bar.undo")}
            aria-label={t("app_bar.undo")}
            icon={icon("undo")}
            disabled={!props.can_undo}
            onClick={() => api.undo()}
          />
          <ToolbarButton
            appearance="subtle"
            title={t("app_bar.redo")}
            aria-label={t("app_bar.redo")}
            icon={icon("redo")}
            disabled={!props.can_redo}
            onClick={() => api.redo()}
          />
        </ToolbarGroup>
        <div className="app-bar-heading">
          <span className="app-bar-titleline">
            <span
              className={mergeClasses("app-bar-title", !has_title && "untitled")}
            >
              {has_title ? props.title : t("common.untitled_trip")}
            </span>
            {props.dirty && (
              <span
                className="app-bar-dirty"
                role="img"
                aria-label={t("app_bar.unsaved")}
                title={t("app_bar.unsaved")}
              />
            )}
          </span>
          {props.filename && (
            <span className="app-bar-filename" title={props.filename}>
              {props.filename}
            </span>
          )}
        </div>
        <ToolbarToggleButton
          className="app-bar-end"
          appearance="subtle"
          name="assist"
          value="on"
          title={assist_label}
          aria-label={assist_label}
          icon={icon("panel")}
        />
      </Toolbar>
    </header>
  );
}
