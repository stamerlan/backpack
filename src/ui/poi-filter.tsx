/* The map button that opens the list of what to show: the markers of the user
 * and the groups of points of interest. It is filled while any of the groups is
 * shown.
 *
 * Properties:
 *   - shown: Ids of the groups that are shown.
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

export function PoiFilter(props: {
  shown: string[];
  on_change: (shown: string[]) => void;
}) {
  const { t } = useTranslation();
  const { shown } = props;
  return (
    <Menu
      persistOnItemClick
      positioning={{ position: "before", align: "top" }}
      checkedValues={{ shown }}
      onCheckedValueChange={(_event, { checkedItems }) =>
        props.on_change(checkedItems)}
    >
      <MenuTrigger disableButtonEnhancement>
        <a
          href="#"
          role="button"
          className={mergeClasses(
            "route-map-btn",
            shown.some((id) => id !== MARKERS_GROUP) && "active",
          )}
          title={t("poi.filter")}
          aria-label={t("poi.filter")}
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
