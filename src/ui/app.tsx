/* The window shell: the app bar over the notification strip, the document
 * with the assistant beside it, and the menu, dialogs, busy overlay and launch
 * splash that lie on top. It owns the theme and the locale every one of them is
 * drawn in.
 *
 * Properties:
 *   - (none): index.tsx mounts it.
 *
 * State:
 *   - menu_open: Whether the slide-out menu is showing.
 *   - title: Trip title for the app bar, as the document reports it.
 *   - filename: Base name of the open file, or null for a trip not saved to
 *     a file yet. The backend pushes it through the bridge.
 *   - dirty: Whether the document has unsaved changes, pushed by the backend.
 *   - can_undo, can_redo: Whether there is something to undo and to do again,
 *     pushed by the backend.
 *   - panel_open: Whether the user wants the side panel shown. In a narrow
 *     window the open assistant takes its place until it is closed.
 *   - assist_open: Whether the assistant panel is slid out.
 *   - sheet_size: Height of the sheet that holds the open panel in a narrow or
 *     tall window.
 *   - theme_mode: The theme the user picked, which the backend sets through
 *     the bridge: system, light or dark.
 *   - sys_theme_dark: Whether the OS asks for a dark theme, tracked so
 *     "system" follows it without a restart.
 *   - narrow: Whether the window is too narrow for the side panel and the
 *     assistant at once.
 *   - sheet: Whether the window is too narrow or too tall for a panel beside
 *     the map, so that the open one is a sheet over its lower part.
 *   - wide_sheet: Whether the window fits two columns in the sheet.
 *   - tall: Whether the window fits a tall sheet and a usable map above it.
 *   - locale: The last set_locale push (tag and resolved units). Holding it
 *     forces a tree re-render after i18n swaps elev_str and dist_str, so every
 *     number is redrawn in the new system.
 */
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import {
  FluentProvider,
  mergeClasses,
  webDarkTheme,
  webLightTheme,
} from "@fluentui/react-components";
import api from "./api";
import { AppBar } from "./app-bar";
import { Assist } from "./assist";
import { Busy } from "./busy";
import { Doc, type Layout } from "./doc";
import { DialogHost } from "./dialog-host";
import { Menu } from "./menu";
import { NotifyHost } from "./notify";
import { SettingsDialog } from "./settings";
import { SheetArea, type SheetSize } from "./sheet";
import { Splash } from "./splash";
import { DarkTheme } from "./theme";
import type { LocaleDetail } from "./i18n";
import "./app.css";

type ThemeMode = "system" | "light" | "dark";

interface Locale {
  tag: string;
  units: string;
}

/* Whether a media query matches, kept up to date while mounted. */
function useMediaQuery(query: string): boolean {
  const subscribe = useCallback((on_change: () => void) => {
    const list = window.matchMedia(query);
    list.addEventListener("change", on_change);
    return () => list.removeEventListener("change", on_change);
  }, [query]);
  return useSyncExternalStore(
    subscribe, () => window.matchMedia(query).matches,
  );
}

export function App() {
  const [menu_open, set_menu_open] = useState(false);
  const [title, set_title] = useState("");
  const [filename, set_filename] = useState<string | null>(null);
  const [dirty, set_dirty] = useState(false);
  const [can_undo, set_can_undo] = useState(false);
  const [can_redo, set_can_redo] = useState(false);
  const [panel_open, set_panel_open] = useState(true);
  const [assist_open, set_assist_open] = useState(false);
  const [sheet_size, set_sheet_size] = useState<SheetSize>("half");
  const [theme_mode, set_theme_mode] = useState<ThemeMode>("system");
  const sys_theme_dark = useMediaQuery("(prefers-color-scheme: dark)");
  const narrow = useMediaQuery("(max-width: 1399.98px)");
  const sheet = useMediaQuery(
    "(max-width: 839.98px), " +
    "(orientation: portrait) and (max-width: 1099.98px)",
  );
  const wide_sheet = useMediaQuery("(min-width: 720px)");
  const tall = useMediaQuery("(min-height: 1000px)");
  const [locale, set_locale] = useState<Locale>({
    tag: "en",
    units: "metric",
  });

  useEffect(() => {
    window.set_theme_mode = (mode) =>
      set_theme_mode(mode === "system" || mode === "light" || mode === "dark"
        ? mode : "system"
      );
    return () => { window.set_theme_mode = () => {}; };
  }, []);

  useEffect(() => {
    window.set_doc_state = (name, is_dirty, undo, redo) => {
      set_filename(name);
      set_dirty(is_dirty);
      set_can_undo(undo);
      set_can_redo(redo);
    };
    return () => { window.set_doc_state = () => {}; };
  }, []);

  useEffect(() => {
    const on_keydown = (e: KeyboardEvent): void => {
      if (e.altKey || !(e.ctrlKey || e.metaKey)) return;
      /* Other alphabets go by the place of the key, as the OS does. */
      const key = /^[a-z]$/i.test(e.key)
        ? e.key.toLowerCase()
        : e.code.replace("Key", "").toLowerCase();
      /* Leave the focused field before the document is replaced, so keys
       * typed meanwhile do not end up in the next one.
       */
      const blur = (): void =>
        (document.activeElement as HTMLElement | null)?.blur();
      if (key === "n" && !e.shiftKey) {
        e.preventDefault();
        blur();
        api.new_doc();
      } else if (key === "o" && !e.shiftKey) {
        e.preventDefault();
        blur();
        api.open_doc();
      } else if (key === "s") {
        e.preventDefault();
        if (e.shiftKey) api.save_doc(null, true);
        else api.save_doc();
      } else if (key === "z" || (key === "y" && !e.shiftKey)) {
        /* A text field undoes what was typed in it. */
        const field = (e.target as Element).closest?.(
          "textarea, [contenteditable], input:not([type=radio], " +
          "[type=checkbox])",
        );
        if (field) return;
        e.preventDefault();
        if (key === "z" && !e.shiftKey) api.undo();
        else api.redo();
      }
    };
    window.addEventListener("keydown", on_keydown);
    return () => window.removeEventListener("keydown", on_keydown);
  }, []);

  useEffect(() => {
    const on_locale = (event: CustomEvent<LocaleDetail>): void => {
      const { tag, units } = event.detail;
      set_locale({ tag, units });
    };
    window.addEventListener("set_locale", on_locale);
    return () => window.removeEventListener("set_locale", on_locale);
  }, []);

  const panel_shown = panel_open && !(narrow && assist_open);
  const layout: Layout =
    !sheet ? "side" : wide_sheet ? "columns" : "single";

  /* The lowest sheet hardly shows what it was opened for. */
  const raise_sheet = useCallback((): void =>
    set_sheet_size((size) => size === "peek" ? "half" : size), []);

  /* Called where the panel and the assistant share one place. */
  const show_panel = useCallback((): void => {
    set_panel_open(true);
    set_assist_open(false);
    raise_sheet();
  }, [raise_sheet]);

  const is_dark_theme = (
    theme_mode === "dark" || (theme_mode === "system" && sys_theme_dark)
  );

  /* Native widgets such as scrollbars ignore the Fluent theme and draw from
   * the CSS color-scheme instead.
   */
  useEffect(() => {
    document.documentElement.style.colorScheme =
      is_dark_theme ? "dark" : "light";
  }, [is_dark_theme]);

  /* React runs child effects before the parent's, and a component's effects in
   * order, so by now every method the backend calls is initialized.
   */
  useEffect(() => api.ui_ready(), []);

  return (
    <FluentProvider
      theme={is_dark_theme ? webDarkTheme : webLightTheme}
      className="app"
      data-locale={locale.tag}
      data-units={locale.units}
    >
      <DarkTheme value={is_dark_theme}>
        <AppBar
          title={title}
          filename={filename}
          dirty={dirty}
          can_undo={can_undo}
          can_redo={can_redo}
          panel_open={panel_shown}
          assist_open={assist_open}
          on_menu_click={() => set_menu_open(true)}
          on_panel_toggle={() => {
            set_panel_open(!panel_shown);
            if (narrow)
              set_assist_open(false);
            raise_sheet();
          }}
          on_assist_toggle={() => {
            set_assist_open((o) => !o);
            raise_sheet();
          }}
        />
        <NotifyHost />
        <SheetArea
          className={mergeClasses(
            "app-body",
            narrow && "narrow",
            sheet && "sheet",
            layout === "single" && "single",
          )}
          open={sheet && (panel_shown || assist_open)}
          size={sheet_size}
          keep_map={wide_sheet}
          tall={tall}
          on_resize={set_sheet_size}
        >
          <Doc
            layout={layout}
            panel_open={panel_shown}
            on_title_change={set_title}
            on_show_panel={show_panel}
          />
          <Assist open={assist_open} sheet={sheet} />
        </SheetArea>
        <Menu open={menu_open} show_menu={set_menu_open} />
        <DialogHost />
        <SettingsDialog />
        <Busy />
        <Splash />
      </DarkTheme>
    </FluentProvider>
  );
}
