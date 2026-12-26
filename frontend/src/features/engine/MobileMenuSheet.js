import React, { useEffect, useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import { DropdownMenuCommon } from "./DropdownMenuCommon";
import { MobileCardWithTokens } from "./MobileCardTokens";
import { MobileHotkeyList, useCardHotkeyItems, useFavoriteHotkeys, useRunHotkey, hotkeyId } from "./MobileHotkeys";
import { setActiveCardId, setDropdownMenu } from "../store/playerUiSlice";
import { Z_INDEX } from "./functions/common";

// Mobile UI's replacement for the floating card / group menu, which a phone
// screen clips. A full-screen sheet:
//   top half — the card and its token adjusters (MobileCardTokens), with "tap
//              the card to close" under it; a group menu shows its title.
//              Tapping the card (or the title) closes the sheet.
//   the rest — for a card, three tabs: its favourite card hotkeys, all its card
//              hotkeys, and its menu; for a group, its menu. Scrollable.
// The menu is the regular one (DropdownMenuCommon) in embedded mode, so
// everything a plugin adds to its card/group menus shows up here unchanged.

const CARD_TABS = [
  ["favorites", "Favorite hotkeys"],
  ["hotkeys", "All hotkeys"],
  ["menu", "Menu"],
];
// The tab last picked, for the next card this session (until one is picked:
// favourites if there are any, else the menu).
let lastCardTab = null;

const CloseCaption = ({ children }) => (
  <div style={{ fontSize: 12, color: "#9ca3af", textAlign: "center", paddingTop: 6 }}>{children}</div>
);

// The favourites that are card hotkeys (starred in the Hotkeys menu's Card
// tab, where they're kept as armable "arm:card:Q" ids), as this sheet's items.
const cardFavoriteId = (item) => `arm:${hotkeyId(item)}`;
const useFavoriteCardHotkeys = (cardHotkeys, favs) => {
  const byId = Object.fromEntries(cardHotkeys.map(item => [hotkeyId(item), item]));
  return favs.filter(id => id.startsWith("arm:")).map(id => byId[id.slice(4)]).filter(Boolean);
};

export const MobileMenuSheet = React.memo(() => {
  const dispatch = useDispatch();
  const dropdownMenu = useSelector(state => state?.playerUi?.dropdownMenu);
  const cardHotkeys = useCardHotkeyItems();
  const favorites = useFavoriteHotkeys();
  const favoriteHotkeys = useFavoriteCardHotkeys(cardHotkeys, favorites.favs);
  const runHotkey = useRunHotkey();
  const [tab, setTabState] = useState("menu");
  const setTab = (t) => { lastCardTab = t; setTabState(t); };
  // Each card's sheet opens on the last tab picked.
  const sheetKey = dropdownMenu ? `${dropdownMenu.type}:${dropdownMenu.cardId || dropdownMenu.group?.id}` : null;
  const hasFavorites = favoriteHotkeys.length > 0;
  useEffect(() => {
    setTabState(lastCardTab || (hasFavorites ? "favorites" : "menu"));
  }, [sheetKey]);  // eslint-disable-line react-hooks/exhaustive-deps
  if (!dropdownMenu) return null;

  const close = () => {
    dispatch(setDropdownMenu(null));
    dispatch(setActiveCardId(null));
  };
  const isCard = dropdownMenu.type === "card";
  const run = (item) => { runHotkey(item); close(); };

  return (
    <div
      // Taps inside must not reach Table's handleTableClick, which would close
      // the menu before an option's own click handler runs.
      onClick={(e) => e.stopPropagation()}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: Z_INDEX.DropdownMenu,
        display: "flex",
        flexDirection: "column",
        background: "rgba(10,10,14,0.94)",
        paddingTop: "env(safe-area-inset-top)",
        paddingBottom: "env(safe-area-inset-bottom)",
        color: "white",
      }}>
      <div
        onClick={isCard ? undefined : close}
        style={{ flex: "0 0 50%", minHeight: 0, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", padding: 12, boxSizing: "border-box" }}>
        {isCard
          ? <MobileCardWithTokens cardId={dropdownMenu.cardId} onImageTap={close} caption="Tap the card to close this menu"/>
          : <>
              <div style={{ fontSize: 22, fontWeight: 600, textAlign: "center" }}>{dropdownMenu.title}</div>
              <CloseCaption>Tap here to close this menu</CloseCaption>
            </>}
      </div>
      {isCard &&
        <div style={{ flex: "0 0 auto", display: "flex", borderTop: "1px solid rgba(255,255,255,0.1)", background: "#1f2937" }}>
          {CARD_TABS.map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              style={{
                flex: 1,
                height: 44,
                fontSize: 14,
                fontWeight: 600,
                color: tab === id ? "#ffffff" : "#9ca3af",
                borderBottom: `2px solid ${tab === id ? "#e5e7eb" : "transparent"}`,
                touchAction: "manipulation",
                WebkitTapHighlightColor: "transparent",
              }}>
              {label}
            </button>
          ))}
        </div>}
      <div
        style={{
          flex: "1 1 auto",
          minHeight: 0,
          overflowY: "auto",
          WebkitOverflowScrolling: "touch",
          borderTop: "1px solid rgba(255,255,255,0.1)",
          background: "#242526",
          fontSize: 16,
        }}>
        {!isCard || tab === "menu"
          ? <DropdownMenuCommon mouseX={0} mouseY={0} embedded/>
          : tab === "hotkeys"
            ? <MobileHotkeyList items={cardHotkeys} onRun={run} favorites={favorites} favoriteId={cardFavoriteId}/>
            : hasFavorites
              ? <MobileHotkeyList items={favoriteHotkeys} onRun={run} favorites={favorites} favoriteId={cardFavoriteId}/>
              : <div style={{ padding: "16px 14px", fontSize: 14, color: "#9ca3af", lineHeight: 1.4 }}>
                  No favourite card hotkeys yet. Star them in the <b>All hotkeys</b> tab
                  (or the <b>Hotkeys</b> menu's <b>Card</b> tab) and they'll be listed here.
                </div>}
      </div>
    </div>
  );
});
