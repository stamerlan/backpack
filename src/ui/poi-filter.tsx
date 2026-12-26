/* The map button that opens the list of groups of points of interest to show.
 * It is filled while any group is hidden, so that missing markers do not look
 * like missing data.
 *
 * Properties:
 *   - hidden: Ids of the groups that are not shown.
 *   - on_change: Receives the new ids when a group is shown or hidden.
 */
import {
  Menu,
  MenuItemCheckbox,
  MenuList,
  MenuPopover,
  MenuTrigger,
  mergeClasses,
} from "@fluentui/react-components";
import { useTranslation } from "react-i18next";
import { icon } from "./icon";
import { POI_GROUPS } from "./poi";

export function PoiFilter(props: {
  hidden: string[];
  on_change: (hidden: string[]) => void;
}) {
  const { t } = useTranslation();
  const shown = POI_GROUPS.map(({ id }) => id)
    .filter((id) => !props.hidden.includes(id));
  const label = t(shown.length < POI_GROUPS.length
    ? "poi.filter_active" : "poi.filter");
  return (
    <Menu
      persistOnItemClick
      positioning={{ position: "before", align: "top" }}
      checkedValues={{ shown }}
      onCheckedValueChange={(_event, { checkedItems }) => props.on_change(
        POI_GROUPS.map(({ id }) => id)
          .filter((id) => !checkedItems.includes(id))
      )}
    >
      <MenuTrigger disableButtonEnhancement>
        <a
          href="#"
          role="button"
          className={mergeClasses(
            "route-map-btn", shown.length < POI_GROUPS.length && "active",
          )}
          title={label}
          aria-label={label}
          tabIndex={-1}   /* the whole map is out of the Tab order */
          onClick={(event) => event.preventDefault()}
        >
          {icon("filter", 18)}
        </a>
      </MenuTrigger>
      <MenuPopover>
        <MenuList>
          {POI_GROUPS.map((group) => (
            <MenuItemCheckbox
              key={group.id}
              name="shown"
              value={group.id}
              icon={icon(group.icon)}
            >
              {t(`poi.groups.${group.id}`)}
            </MenuItemCheckbox>
          ))}
        </MenuList>
      </MenuPopover>
    </Menu>
  );
}
