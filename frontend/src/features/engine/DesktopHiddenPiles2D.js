import React, { useEffect, useRef } from "react";
import { useDispatch, useSelector } from "react-redux";
import { faBars, faEye, faTimes } from "@fortawesome/free-solid-svg-icons";
import { TableRegion } from "./TableRegion";
import { useGameDefinition } from "./hooks/useGameDefinition";
import { useGameL10n } from "./hooks/useGameL10n";
import { useBrowseTopN } from "./hooks/useBrowseTopN";
import { useCardScaleFactor } from "./hooks/useCardScaleFactor";
import { setDropdownMenu, setMouseXY, setActiveCardId } from "../store/playerUiSlice";
import { useDrawerPiles, DrawerIconButton } from "./DesktopHiddenPiles";

// The hidden piles drawer on the 2D table (DesktopHiddenPiles.js is the 3D
// one): the same piles, order and Show all, as a panel on the right edge that
// the PILES tab opens and a click on the table closes. Each pile is a real 2D table region, so
// cards drag onto and off it; the eye opens the pile in Browse (closing the
// drawer, which would cover Browse's controls), the bars its
// menu. No hover or mid-drag behaviour: the 2D drag library measures its drop
// targets when a drag starts, and doesn't do wrapping grids.

const INFO_W = 128;
const BG = "rgb(24,24,30)";
export const DRAWER_2D_LAYER = 3;   // above the table's own regions
export const DRAWER_2D_PREFIX = "_drawer2d_";

const PileRow = ({ pile, cellW, cellH, scale, onDragEnd, onClose }) => {
  const topCardFace = useSelector(state => {
    const game = state?.gameUi?.game;
    const stackId = game?.groupById?.[pile.groupId]?.stackIds?.[0];
    const cardId = game?.stackById?.[stackId]?.cardIds?.[0];
    const card = game?.cardById?.[cardId];
    const face = card?.sides?.[card?.currentSide];
    return face?.width ? { width: face.width } : null;
  }, (a, b) => a?.width === b?.width);
  const dispatch = useDispatch();
  const gameL10n = useGameL10n();
  const browseTopN = useBrowseTopN();
  const playerN = useSelector(state => state?.playerUi?.playerN);
  const group = useSelector(state => state?.gameUi?.game?.groupById?.[pile.groupId]);
  if (!group) return null;
  const label = gameL10n(group.label);
  // The slot is as wide as the top card: a landscape card (a quest card, say)
  // is wider than the portrait default and would cover the name and buttons.
  const topCard = topCardFace;
  const width = topCard ? `calc(${topCard.width * scale + 2.7}dvh)` : cellW;
  const region = {
    id: `${DRAWER_2D_PREFIX}${pile.groupId}`,
    groupId: pile.groupId,
    type: "pile",
    direction: "horizontal",
    left: "0%", top: "0%", width: "100%", height: "100%",
    hideTitle: true,
    layerIndex: DRAWER_2D_LAYER,
  };
  return (
    <div style={{ display: "flex", borderBottom: "1px solid rgba(255,255,255,0.06)", padding: "4px 0" }}>
      <div style={{ position: "relative", width, height: cellH, flexShrink: 0 }}>
        <TableRegion region={region} onDragEnd={onDragEnd}/>
      </div>
      <div style={{ position: "relative", zIndex: 1000, width: INFO_W, flexShrink: 0, padding: "4px 8px 4px 6px", display: "flex", flexDirection: "column", gap: 6 }}>
        <div>
          <div style={{ fontSize: 12, lineHeight: 1.2, overflow: "hidden", display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical" }}>
            {label}
          </div>
          <div style={{ fontSize: 11, opacity: 0.65, marginTop: 2 }}>{pile.count} {pile.count === 1 ? "card" : "cards"}</div>
        </div>
        {playerN &&
          <div style={{ display: "flex", gap: 4 }}>
            <DrawerIconButton icon={faEye} title="Open in Browse" onClick={() => { browseTopN(pile.groupId, "All"); onClose(); }}/>
            <DrawerIconButton icon={faBars} title="Menu" onClick={(e) => {
              dispatch(setMouseXY({ x: e.clientX, y: e.clientY }));
              dispatch(setDropdownMenu({ type: "group", group, title: label }));
            }}/>
          </div>}
      </div>
    </div>
  );
};

// onCover(fraction): how much of the table's width (from the right) the open
// drawer covers, so the table can switch off drops into regions behind it.
export const DesktopPilesDrawer2D = ({ open, onClose, showAll, setShowAll, onDragEnd, onCover }) => {
  const dispatch = useDispatch();
  const ref = useRef(null);
  const gameDef = useGameDefinition();
  const scale = useCardScaleFactor();
  const piles = useDrawerPiles(showAll);
  const totalAll = useDrawerPiles(true).length;
  const back = Object.values(gameDef?.cardBacks || {})[0];
  const cardH = (back?.height ?? 1) * scale;     // dvh
  const cardW = (back?.width ?? 0.72) * scale;
  const cellH = `${cardH + 1}dvh`;
  const cellW = `calc(${cardW + 2.7}dvh)`;      // the pile's own 1.7dvh margin, plus room

  useEffect(() => {
    const el = ref.current;
    if (!el || !onCover) return;
    const report = () => {
      const parent = el.offsetParent;
      onCover(open && parent ? el.offsetWidth / parent.clientWidth : 0);
    };
    report();
    const ro = new ResizeObserver(report);
    ro.observe(el);
    return () => ro.disconnect();
  }, [open, onCover]);

  // A click on the table closes the drawer. (Clicks in the drawer, and on the
  // PILES tab, stop before reaching the window; menus aren't in the table.)
  const live = useRef({});
  live.current = { onClose };
  // Only a real click counts: a drag (say a hand card dropped onto a drawer
  // pile) also ends in a click on the table, which mustn't close the drawer.
  useEffect(() => {
    if (!open) return;
    let down = null;
    const onDown = (e) => { down = { x: e.clientX, y: e.clientY }; };
    const onWindowClick = (e) => {
      const moved = !down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 5;
      down = null;
      if (moved) return;
      const table = ref.current?.offsetParent;
      if (table && table.contains(e.target) && !ref.current.contains(e.target)) live.current.onClose();
    };
    window.addEventListener("pointerdown", onDown, true);
    window.addEventListener("click", onWindowClick);
    return () => {
      window.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("click", onWindowClick);
    };
  }, [open]);

  const hidden = totalAll - piles.length;
  return (
    <div
      ref={ref}
onClick={(e) => {
        // Clicks don't reach the table (whose click closes menus), so close an
        // open card / pile menu here. The drawer's own buttons and cards stop
        // their clicks before this, so opening a menu still works.
        e.stopPropagation();
        dispatch(setDropdownMenu(null));
        dispatch(setActiveCardId(null));
      }}
      style={{
        position: "absolute", right: 0, top: 0, bottom: 0,
        // No transform while open: a transformed ancestor becomes the containing
        // block of the dragged card (which the drag library positions as fixed),
        // and drags out of the drawer fail.
        transform: open ? "none" : "translateX(105%)",
        visibility: open ? "visible" : "hidden",
        transition: "transform 200ms ease-out, visibility 200ms",
        zIndex: 400,   // above table regions and their labels (z 100+), below menus
        display: "flex", flexDirection: "column",
        background: BG, color: "white",
        borderRadius: "12px 0 0 12px",
        boxShadow: "-6px 0 20px rgba(0,0,0,0.6)",
      }}>
      <div style={{
        flexShrink: 0, height: 40, display: "flex", alignItems: "center", gap: 6,
        padding: "0 6px 0 12px", borderBottom: "1px solid rgba(255,255,255,0.08)",
      }}>
        <span style={{ flex: 1, fontSize: 12, fontWeight: 700, letterSpacing: "0.05em", opacity: 0.8 }}>HIDDEN PILES</span>
        {(hidden > 0 || showAll) &&
          <button
            type="button"
            onClick={() => setShowAll(!showAll)}
            style={{ border: "none", borderRadius: 6, padding: "3px 8px", fontSize: 11, cursor: "pointer",
              background: "rgba(255,255,255,0.1)", color: "rgba(255,255,255,0.85)" }}>
            {showAll ? "Hide empty" : `Show all (${totalAll})`}
          </button>}
        <DrawerIconButton icon={faTimes} title="Close" onClick={onClose}/>
      </div>
      <div style={{ flex: 1, minHeight: 0, overflowY: "auto", overflowX: "hidden" }}>
        {piles.length === 0
          ? <div style={{ padding: 12, fontSize: 12, opacity: 0.6, width: 220 }}>Every pile with cards is on the table.</div>
          : piles.map(pile => <PileRow key={pile.groupId} pile={pile} cellW={cellW} cellH={cellH} scale={scale} onDragEnd={onDragEnd} onClose={onClose}/>)}
      </div>
    </div>
  );
};
