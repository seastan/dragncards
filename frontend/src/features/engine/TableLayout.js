import React, { useCallback, useState } from "react";
import { Browse } from "./Browse";
import "../../css/custom-misc.css"; 
import { TableRegion } from "./TableRegion";
import { useLayout } from "./hooks/useLayout";
import { TableChat } from "./TableChat";
import { TableButton } from "./TableButton";
import { TextBox } from "./TextBox";
import { Prompts } from "./Prompts";
import { Alert } from "./Alert";
import { useFormatGroupId } from "./hooks/useFormatGroupId";
import { Status } from "./Status";
import { DesktopPilesDrawer2D } from "./DesktopHiddenPiles2D";
import { DrawerEdgeTab, useDrawerPiles } from "./DesktopHiddenPiles";
import { usePlayerN } from "./hooks/usePlayerN";
import { useMobileUIActive } from "./hooks/useMobileUI";

export const TableLayout = React.memo(({onDragEnd}) => {
  const layout = useLayout();

  const formatGroupId = useFormatGroupId();
  console.log("Rendering TableLayout", layout);
  // Hidden piles drawer (DesktopHiddenPiles2D), opened with the PILES tab.
  const playerN = usePlayerN();
  const mobileUIActive = useMobileUIActive();
  const drawerEnabled = !!playerN && !mobileUIActive;
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerShowAll, setDrawerShowAll] = useState(false);
  const [drawerCover, setDrawerCover] = useState(0);
  const onDrawerCover = useCallback((f) => setDrawerCover(f), []);
  const pilesWithCards = useDrawerPiles(false).length;

  if (!layout) return;

  return (
    <>
      <Browse onDragEnd={onDragEnd}/>
      {/* Table Regions */}
      {layout.regions &&
        Object.keys(layout?.regions).map((regionId, regionIndex) => {
          const region = layout.regions[regionId];
          const formattedGroupId = formatGroupId(region.groupId);
          // Regions under the open drawer take no drops: a card let go over
          // the drawer lands on its piles or nowhere.
          const toPct = (v) => typeof v === "number" ? v * 100 : String(v).endsWith("%") ? parseFloat(v)
            : String(v).includes("/") ? 100 * String(v).split("/")[0] / String(v).split("/")[1] : parseFloat(v);
          const underDrawer = drawerOpen && drawerCover > 0 &&
            toPct(region.left) + toPct(region.width) > 100 * (1 - drawerCover) + 0.5;
          const formattedRegion = {...region, id: regionId, groupId: formattedGroupId,
            ...(underDrawer ? { dropDisabled: true } : {})};
          if (formattedRegion?.visible === false) return;
          return(
            <TableRegion
              key={regionIndex}
              region={formattedRegion}
              onDragEnd={onDragEnd}
            />
          )
        })
      }
      {/* Table Buttons */}
      {layout.tableButtons &&
        Object.keys(layout?.tableButtons).map((tableButtonId, buttonIndex) => {
          const tableButton = layout.tableButtons[tableButtonId];
          if (tableButton.visible === false) return;
          return(
            <TableButton 
              key={buttonIndex}
              tableButton={tableButton}
            />
          )
        })
      }
      {/* Text Boxes */}
      {layout.textBoxes &&
        Object.keys(layout.textBoxes).map((textBoxId, _index) => {
          const textBoxLayoutInfo = layout.textBoxes[textBoxId];
          if (textBoxLayoutInfo.visible === false) return;
          return(
            <TextBox 
              key={textBoxId}
              textBoxLayoutInfo={textBoxLayoutInfo}
            />
          )
        })
      }
        
      {layout.chat && <TableChat region={layout.chat}/>}
      {drawerEnabled && <>
        <DesktopPilesDrawer2D
          open={drawerOpen}
          onClose={() => setDrawerOpen(false)}
          showAll={drawerShowAll}
          setShowAll={setDrawerShowAll}
          onDragEnd={onDragEnd}
          onCover={onDrawerCover}/>
        <DrawerEdgeTab count={pilesWithCards} open={drawerOpen} hoverOpens={false} onOpen={() => setDrawerOpen(true)}/>
      </>}
      <Prompts/>
      <Alert/>
      <Status/>

    </>
  )
})
