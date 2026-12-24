/* Whether the app is drawn in the dark theme, provided by the window shell.
 * Fluent tokens restyle CSS on their own; this is for components that copy
 * token values out of it, such as a canvas chart.
 */
import { createContext } from "react";

export const DarkTheme = createContext(false);
