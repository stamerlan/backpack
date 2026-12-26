/* The main area of the window as a drop target: GPX files dropped anywhere on
 * it are added to the trip as routes. The web view gives a page the content of
 * a dropped file but not its path, so the text itself goes to the backend.
 *
 * Properties:
 *   - className: Class of the area.
 *   - children: What the area holds.
 *
 * State:
 *   - over: Whether files are being dragged over the area.
 */
import { useEffect, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import api from "./api";
import "./gpx-drop.css";

export function GpxDrop(props: { className: string; children: ReactNode }) {
  const { t } = useTranslation();
  const [over, set_over] = useState(false);

  /* The web view opens a file dropped where nothing takes it, in place of the
   * app, so refuse files everywhere else in the window.
   */
  useEffect(() => {
    const refuse = (event: DragEvent): void => {
      const data = event.dataTransfer;
      if (event.defaultPrevented || !data?.types.includes("Files"))
        return;
      event.preventDefault();
      data.dropEffect = "none";
    };
    window.addEventListener("dragover", refuse);
    return () => window.removeEventListener("dragover", refuse);
  }, []);

  async function add_files(files: File[]): Promise<void> {
    const gpx = files.filter((file) => /\.gpx$/i.test(file.name));
    const skipped = files.filter((file) => !gpx.includes(file));
    if (skipped.length > 0)
      void window.notify(
        skipped.map((file) => file.name).join(", "),
        "warning",
        t("gpx_drop.not_gpx"),
      );
    /* file.text() would replace what is not UTF-8 instead of failing. */
    const utf8 = new TextDecoder("utf-8", { fatal: true });
    const routes: { name: string; text: string }[] = [];
    for (const file of gpx) {
      try {
        const text = utf8.decode(await file.arrayBuffer());
        routes.push({ name: file.name, text });
      } catch (e) {
        void window.notify(
          `${file.name}: ${e}`, "error", t("gpx_drop.read_failed"),
        );
      }
    }
    if (routes.length > 0)
      api.import_routes(routes);
  }

  return (
    <main
      className={props.className}
      onDragOver={(event) => {
        if (!event.dataTransfer.types.includes("Files"))
          return;
        event.preventDefault();
        event.dataTransfer.dropEffect = "copy";
        set_over(true);
      }}
      onDragLeave={(event) => {
        /* Moving on to an element inside the area leaves the one before. */
        if (!event.currentTarget.contains(event.relatedTarget as Node | null))
          set_over(false);
      }}
      onDrop={(event) => {
        if (!event.dataTransfer.types.includes("Files"))
          return;
        event.preventDefault();
        set_over(false);
        void add_files(Array.from(event.dataTransfer.files));
      }}
    >
      {props.children}
      {over && <div className="gpx-drop-hint">{t("gpx_drop.hint")}</div>}
    </main>
  );
}
