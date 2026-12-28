/* The button in the details of a route that makes it an alternative to another
 * one, or takes it out of the choice it is in.
 *
 * Properties:
 *   - targets: The routes to offer. A choice is offered as its picked route.
 *   - in_choice: Whether the route is an alternative already.
 *   - on_change: Receives the id of the other route, null to leave the choice.
 */
import {
  Menu,
  MenuButton,
  MenuDivider,
  MenuItem,
  MenuList,
  MenuPopover,
  MenuTrigger,
} from "@fluentui/react-components";
import { useTranslation } from "react-i18next";

export function AlternativeMenu(props: {
  targets: { id: string; title: string }[];
  in_choice: boolean;
  on_change: (other_id: string | null) => void;
}) {
  const { t } = useTranslation();
  if (props.targets.length === 0 && !props.in_choice)
    return null;
  return (
    <Menu>
      <MenuTrigger disableButtonEnhancement>
        <MenuButton appearance="subtle" size="small">
          {t("alternative.label")}
        </MenuButton>
      </MenuTrigger>
      <MenuPopover>
        <MenuList>
          {props.targets.map(({ id, title }) => (
            <MenuItem key={id} onClick={() => props.on_change(id)}>
              {title.trim() || t("route_row.untitled")}
            </MenuItem>
          ))}
          {props.in_choice && props.targets.length > 0 && <MenuDivider />}
          {props.in_choice && (
            <MenuItem onClick={() => props.on_change(null)}>
              {t("alternative.leave")}
            </MenuItem>
          )}
        </MenuList>
      </MenuPopover>
    </Menu>
  );
}
