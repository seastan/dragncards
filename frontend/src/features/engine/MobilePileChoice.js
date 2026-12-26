import React from "react";
import { useDispatch, useSelector } from "react-redux";
import { setActiveCardId, setDropdownMenu } from "../store/playerUiSlice";
import { useBrowseTopN } from "./hooks/useBrowseTopN";
import { useGameDefinition } from "./hooks/useGameDefinition";
import { Z_INDEX } from "./functions/common";

// Mobile UI: what a tap on a pile (deck, discard, a hidden pile) opens — a
// small popup by the finger with the three things a tap there can mean:
// view the whole pile, open the pile's menu, or pick its top card (the card
// sheet). Opened as dropdownMenu { type: "pileChoice", group, title }; tapping
// outside closes it.

const WIDTH = 220;

const Choice = ({ onClick, children }) => (
  <button
    type="button"
    onClick={onClick}
    style={{
      display: "block",
      width: "100%",
      height: 46,
      padding: "0 16px",
      textAlign: "left",
      fontSize: 16,
      color: "white",
      borderTop: "1px solid rgba(255,255,255,0.1)",
      touchAction: "manipulation",
      WebkitTapHighlightColor: "transparent",
    }}>
    {children}
  </button>
);

export const MobilePileChoice = React.memo(({ dropdownMenu }) => {
  const dispatch = useDispatch();
  const browseTopN = useBrowseTopN();
  const gameDef = useGameDefinition();
  const mouseXY = useSelector(state => state?.playerUi?.mouseXY);
  const groupId = dropdownMenu.group?.id;
  const topCardId = useSelector(state => {
    const stackId = state?.gameUi?.game?.groupById?.[groupId]?.stackIds?.[0];
    return stackId ? state?.gameUi?.game?.stackById?.[stackId]?.cardIds?.[0] : null;
  });
  const topCardTitle = useSelector(state => {
    const card = state?.gameUi?.game?.cardById?.[topCardId];
    return card?.sides?.[card?.currentSide]?.name || "";
  });

  const close = () => dispatch(setDropdownMenu(null));
  const viewPile = () => { browseTopN(groupId, "All"); close(); };
  const openMenu = () => dispatch(setDropdownMenu({ type: "group", group: dropdownMenu.group, title: dropdownMenu.title }));
  const selectTopCard = () => {
    dispatch(setActiveCardId(topCardId));
    dispatch(setDropdownMenu({ type: "card", cardId: topCardId, title: topCardTitle, visible: true }));
  };

  // By the finger: centred on it sideways, below it in the top half of the
  // screen and above it in the bottom half, kept on screen.
  const vw = window.innerWidth, vh = window.innerHeight;
  const x = mouseXY?.x ?? vw / 2, y = mouseXY?.y ?? vh / 2;
  const left = Math.max(8, Math.min(vw - WIDTH - 8, x - WIDTH / 2));
  const place = y < vh / 2 ? { top: Math.min(y + 16, vh - 200) } : { bottom: Math.min(vh - y + 16, vh - 200) };

  return (
    <div
      // A tap outside closes it, and reaches neither the table underneath nor
      // Table's handleTableClick.
      onClick={(e) => { e.stopPropagation(); close(); }}
      style={{ position: "fixed", inset: 0, zIndex: Z_INDEX.DropdownMenu, background: "rgba(0,0,0,0.35)" }}>
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          position: "absolute",
          left,
          ...place,
          width: WIDTH,
          overflow: "hidden",
          borderRadius: 12,
          background: "rgba(31,41,55,0.98)",
          border: "1px solid rgba(255,255,255,0.15)",
          boxShadow: "0 8px 24px rgba(0,0,0,0.6)",
          color: "white",
        }}>
        <div style={{ padding: "10px 16px", fontSize: 13, fontWeight: 600, color: "#9ca3af", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
          {dropdownMenu.title}
        </div>
        {!gameDef?.groupMenu?.suppress?.includes("Browse") && <Choice onClick={viewPile}>View Pile</Choice>}
        <Choice onClick={openMenu}>Open Menu</Choice>
        {topCardId && <Choice onClick={selectTopCard}>Select Top Card</Choice>}
      </div>
    </div>
  );
});
