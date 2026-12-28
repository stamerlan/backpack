/* The map button that opens the list of what to show: the markers of the user
 * and the groups of points of interest. It is filled while any is hidden, so
 * that missing markers do not look like missing data.
 *
 * Properties:
 *   - hidden: Ids of the groups that are not shown.
 *   - on_change: Receives the new ids when a group is shown or hidden.
 */
import {
  Menu,
  MenuDivider,
  MenuItemCheckbox,
  MenuList,
  MenuPopover,
  MenuTrigger,
  mergeClasses,
} from "@fluentui/react-components";
import { useTranslation } from "react-i18next";
import { icon } from "./icon";
import { MARKERS_GROUP } from "./markers";
import { POI_GROUPS } from "./poi";

const ALL_IDS = [MARKERS_GROUP, ...POI_GROUPS.map(({ id }) => id)];

export function PoiFilter(props: {
  hidden: string[];
  on_change: (hidden: string[]) => void;
}) {
  const { t } = useTranslation();
  const shown = ALL_IDS.filter((id) => !props.hidden.includes(id));
  const label = t(shown.length < ALL_IDS.length
    ? "poi.filter_active" : "poi.filter");
  return (
    <Menu
      persistOnItemClick
      positioning={{ position: "before", align: "top" }}
      checkedValues={{ shown }}
      onCheckedValueChange={(_event, { checkedItems }) => props.on_change(
        ALL_IDS.filter((id) => !checkedItems.includes(id))
      )}
    >
      <MenuTrigger disableButtonEnhancement>
        <a
          href="#"
          role="button"
          className={mergeClasses(
            "route-map-btn", shown.length < ALL_IDS.length && "active",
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
          <MenuItemCheckbox
            name="shown"
            value={MARKERS_GROUP}
            icon={icon("pin")}
          >
            {t("marker.filter")}
          </MenuItemCheckbox>
          <MenuDivider />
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
