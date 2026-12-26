import store from "../../../store";
import { useBrowseRegion } from "../Browse";
import { useFormatGroupId } from "./useFormatGroupId";
import { useGameDefinition } from "./useGameDefinition";
import { selectLayout } from "../functions/mobileLayout";
import { DRAWER_2D_PREFIX, DRAWER_2D_LAYER } from "../DesktopHiddenPiles2D";

export const useGetRegionFromId = () => {
  const formatGroupId = useFormatGroupId();
  const browseRegion = useBrowseRegion();
  const gameDef = useGameDefinition();
  return (regionId) => {
    if (regionId === "browse") return browseRegion;
    // A pile in the 2D hidden piles drawer (DesktopHiddenPiles2D): not a layout
    // region; its id carries the (already resolved) groupId.
    if (typeof regionId === "string" && regionId.startsWith(DRAWER_2D_PREFIX)) {
      return { id: regionId, groupId: regionId.slice(DRAWER_2D_PREFIX.length), type: "pile", direction: "horizontal",
        hideTitle: true, layerIndex: DRAWER_2D_LAYER };
    }
    // Same layout the table is rendering (the mobile layout in mobile UI).
    const region = selectLayout(store.getState(), gameDef)?.regions?.[regionId];
    if (!region) return null;
    var formattedGroupId = formatGroupId(region.groupId);
    return {...region, id: regionId, groupId: formattedGroupId};
  }
}
