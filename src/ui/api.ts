/* Send backend calls through window.pywebview.api, serialized on action_chain
 * so one is in flight at a time and Python sees them in order. Dispatch is
 * fire-and-forget: no result comes back, so every method returns void. The
 * native hosts publish the bridge under that name, a shim over the message
 * channel of the web view.
 */
import type { Marker } from "./markers";
import type { Area, Coord } from "./route-map";

interface PyWebView {
  api: { dispatch(name: string, ...args: unknown[]): Promise<unknown> };
}

declare global {
  interface Window {
    pywebview?: PyWebView;
  }
}

let action_chain: Promise<unknown> = new Promise<void>((resolve) => {
  if (window.pywebview?.api?.dispatch !== undefined)
    resolve();
  else
    window.addEventListener("pywebviewready", () => resolve(), { once: true });
});

function api_call(name: string, ...args: unknown[]): void {
  action_chain = action_chain
    .then(() => {
      const api = window.pywebview?.api;
      if (api === undefined)
        throw new Error("pywebview.api is not available");
      return api.dispatch(name, ...args);
    })
    .catch((e) => console.error(`${name}() failed`, e));
}

/* Backend exposed methods */
interface Api {
  ui_ready(): void;
  new_doc(): void;
  open_doc(filename?: string): void;
  save_doc(filename?: string | null, save_as?: boolean): void;
  open_settings(): void;
  open_logs(): void;
  remove_recent(filename: string): void;
  set_theme(mode: string): void;
  set_locale(locale: string, units: string): void;
  undo(): void;
  redo(): void;
  end_step(): void;
  set_trip_info(card_id: string, title: string, notes: string): void;
  set_hidden_poi(groups: string[]): void;
  load_area_poi(area: Area | null): void;
  set_marker(marker: Marker): void;
  remove_marker(id: string): void;
  add_route(): void;
  import_routes(files: { name: string; text: string }[]): void;
  export_route(card_id: string): void;
  start_drawing(card_id: string | null): void;
  add_drawing_point(at: Coord, straight: boolean): void;
  retry_drawing(): void;
  cancel_drawing(): void;
  finish_drawing(): void;
  set_route_info(card_id: string, title: string, notes: string): void;
  set_route_hidden(card_id: string, hidden: boolean): void;
  set_route_color(card_id: string, color: string): void;
  remove_route(card_id: string): void;
  move_route(card_id: string, after_id: string | null): void;
  move_alternative(card_id: string, other_id: string): void;
  set_alternative(card_id: string, other_id: string | null): void;
  pick_route(card_id: string): void;
  set_choice_title(choice: string, title: string): void;
  add_chat(): void;
  del_chat(chat_id: string): void;
  ask_assist(chat_id: string, model_id: string, prompt: string): void;
  stop_assist(chat_id: string): void;
}

const api = new Proxy({} as Api, {
  get: (_t, name: string) => (...args: unknown[]) => api_call(name, ...args),
});

export default api;
