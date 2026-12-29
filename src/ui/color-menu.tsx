/* The button in the details of a route that changes the color it is drawn in.
 *
 * Properties:
 *   - color: The color the route has now.
 *   - on_change: Receives the color the user picks.
 *
 * State:
 *   - open: Whether the colors to pick from are shown.
 */
import { useState } from "react";
import {
  Button,
  ColorSwatch,
  makeStyles,
  Popover,
  PopoverSurface,
  PopoverTrigger,
  SwatchPicker,
} from "@fluentui/react-components";
import { useTranslation } from "react-i18next";
import { ROUTE_COLORS } from "./route-map";

const useStyles = makeStyles({
  /* Two rows fit the narrowest window. */
  colors: {
    display: "grid",
    gridTemplateColumns: "repeat(5, auto)",
    gap: "8px",
  },
});

export function ColorMenu(props: {
  color: string;
  on_change: (color: string) => void;
}) {
  const { t } = useTranslation();
  const styles = useStyles();
  const [open, set_open] = useState(false);
  return (
    <Popover
      open={open}
      onOpenChange={(_event, data) => set_open(data.open)}
      trapFocus
    >
      <PopoverTrigger disableButtonEnhancement>
        <Button
          appearance="subtle"
          size="small"
          icon={
            <span
              className="color-menu-current"
              style={{ backgroundColor: props.color }}
            />
          }
        >
          {t("color.label")}
        </Button>
      </PopoverTrigger>
      <PopoverSurface>
        <SwatchPicker
          className={styles.colors}
          size="large"
          shape="rounded"
          aria-label={t("color.label")}
          selectedValue={props.color}
          onSelectionChange={(_event, data) => {
            props.on_change(data.selectedValue);
            set_open(false);
          }}
        >
          {Object.entries(ROUTE_COLORS).map(([name, color]) => (
            <ColorSwatch
              key={name}
              color={color}
              value={color}
              title={t(`color.${name}`)}
              aria-label={t(`color.${name}`)}
            />
          ))}
        </SwatchPicker>
      </PopoverSurface>
    </Popover>
  );
}
