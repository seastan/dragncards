import React, { useRef, useState } from "react";
import Draggable from "react-draggable";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faTimes, faGripVertical } from "@fortawesome/free-solid-svg-icons";
import {
  hotkeyId, useHotkeyTabs, useFavoriteHotkeys, useRunHotkey, useHotkeyLabel, useHotkeyToTouchAction,
  HotkeyLabel, MobileHotkeyList,
} from "./MobileHotkeys";
import { useTouchAction } from "./hooks/useTouchAction";
import { useSetTouchAction } from "./hooks/useSetTouchAction";
import { Z_INDEX } from "./functions/common";

// Favourite hotkeys on the regular (desktop) table, the same favourites as the
// mobile UI's bar and radial menu (MobileHotkeys.useFavoriteHotkeys; plugin
// defaults from gameDef.defaultFavorites):
//   - FavoritesPanel: a draggable window (View > Favorite hotkeys). Click a
//     game or engine hotkey to run it; click a token or card hotkey to switch
//     it on — it then applies to every card clicked until the table is clicked.
//     Edit shows the favourites in order (drag a row to reorder, × to remove)
//     above every hotkey with a star.
//   - ArmedHotkeyPill: says what's switched on, wherever it was switched on
//     from (the panel or the radial menu opened by dragging on the table).

const TABS = [["token", "Token"], ["card", "Card"], ["game", "Game"], ["dragn", "Dragn"]];

const KeyHint = ({ keys }) => (
  <span className="flex-shrink-0 rounded border border-gray-600 px-1.5 text-xs text-gray-400" style={{ fontFamily: "monospace" }}>
    {keys}
  </span>
);

// Runs a game / engine hotkey, or switches a token / card hotkey on (or off,
// if it's the one already on).
export const useFavoriteAction = () => {
  const runHotkey = useRunHotkey();
  const toTouchAction = useHotkeyToTouchAction();
  const touchAction = useTouchAction();
  const setTouchAction = useSetTouchAction();
  const isOn = (item) => item.armable && touchAction?.id === toTouchAction(item).id;
  const act = (item) => {
    if (!item.armable) return runHotkey(item);
    setTouchAction(isOn(item) ? null : toTouchAction(item));
  };
  return { act, isOn };
};

// Edit mode's "Your favourites": the favourites in order. Press anywhere on a
// row (but its ×) and drag: the row lifts and follows the pointer, the others
// slide aside, and the new order is saved on release. Pointer events rather
// than the browser's drag-and-drop, which drags a faint copy and leaves the
// row behind.
const DRAG_START_PX = 4;
const FavoriteOrderList = ({ items, onReorder, onRemove, labelOf }) => {
  const [drag, setDrag] = useState(null);   // { from, to, dy, rowH }
  const dragRef = useRef(null);

  const onPointerDown = (e, index) => {
    if (e.button !== 0) return;
    const row = e.currentTarget;
    dragRef.current = { from: index, to: index, startY: e.clientY, rowH: row.offsetHeight, started: false, pointerId: e.pointerId, row };
  };
  const onPointerMove = (e) => {
    const d = dragRef.current;
    if (!d || e.pointerId !== d.pointerId) return;
    const dy = e.clientY - d.startY;
    if (!d.started) {
      if (Math.abs(dy) < DRAG_START_PX) return;
      d.started = true;
      try { d.row.setPointerCapture(e.pointerId); } catch (err) { /* fine */ }
    }
    const to = Math.max(0, Math.min(items.length - 1, d.from + Math.round(dy / d.rowH)));
    d.to = to;
    setDrag({ from: d.from, to, dy, rowH: d.rowH });
  };
  const onPointerUp = (e) => {
    const d = dragRef.current;
    dragRef.current = null;
    setDrag(null);
    if (!d || !d.started || e.type === "pointercancel" || d.to === d.from) return;
    const ids = items.map(hotkeyId);
    const [moved] = ids.splice(d.from, 1);
    ids.splice(d.to, 0, moved);
    onReorder(ids);
  };

  // Where each row sits while one is dragged.
  const shiftOf = (i) => {
    if (!drag) return 0;
    if (i === drag.from) return drag.dy;
    if (drag.from < drag.to && i > drag.from && i <= drag.to) return -drag.rowH;
    if (drag.from > drag.to && i >= drag.to && i < drag.from) return drag.rowH;
    return 0;
  };

  if (items.length === 0)
    return <div className="px-3 py-2 text-xs text-gray-400">None yet: star hotkeys below.</div>;
  return (
    <div className="relative px-1">
      {items.map((item, i) => {
        const dragging = drag && i === drag.from;
        return (
          <div
            key={hotkeyId(item)}
            data-fav-row={hotkeyId(item)}
            onPointerDown={(e) => onPointerDown(e, i)}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            className={"relative flex select-none items-center gap-2 rounded-md px-1 py-1.5 text-sm " +
              (dragging ? "cursor-grabbing bg-gray-600 shadow-lg" : "cursor-grab text-gray-200 hover:bg-gray-700")}
            style={{
              transform: `translateY(${shiftOf(i)}px)`,
              transition: dragging ? "none" : "transform 150ms ease-out",
              zIndex: dragging ? 2 : 1,
              touchAction: "none",
            }}>
            <FontAwesomeIcon icon={faGripVertical} className="w-4 flex-shrink-0 text-gray-500"/>
            <span className="min-w-0 flex-1"><HotkeyLabel text={labelOf(item)} iconSize={18}/></span>
            <KeyHint keys={item.key}/>
            <button
              type="button"
              aria-label="Remove from favourites"
              title="Remove from favourites"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => onRemove(item)}
              className="flex h-6 w-6 flex-shrink-0 items-center justify-center rounded text-gray-500 hover:bg-gray-600 hover:text-white">
              <FontAwesomeIcon icon={faTimes}/>
            </button>
          </div>
        );
      })}
    </div>
  );
};

export const FavoritesPanel = ({ onClose }) => {
  const tabs = useHotkeyTabs();
  const favorites = useFavoriteHotkeys();
  const labelOf = useHotkeyLabel();
  const touchAction = useTouchAction();
  const { act, isOn } = useFavoriteAction();
  const [editing, setEditing] = useState(false);
  const [tab, setTab] = useState("token");

  const byId = Object.fromEntries([...tabs.token, ...tabs.card, ...tabs.game, ...tabs.dragn].map(item => [hotkeyId(item), item]));
  const items = favorites.favs.map(id => byId[id]).filter(Boolean);
  const reorder = (ids) => {
    // Favourites this game doesn't list (e.g. from another plugin version) keep their place at the end.
    const hidden = favorites.favs.filter(id => !byId[id]);
    favorites.reorder([...ids, ...hidden]);
  };

  return (
    <Draggable handle=".drag-handle">
      <div
        className="flex flex-col overflow-hidden rounded-xl border border-gray-700 bg-gray-800 text-white shadow-2xl outline-none"
        onClick={(e) => e.stopPropagation()}
        style={{ position: "absolute", zIndex: Z_INDEX.Hotkeys, right: 30, top: 120, width: 320, maxHeight: "80dvh" }}>
        <div className="drag-handle flex cursor-move items-center gap-2 border-b border-gray-700 bg-gray-900 bg-opacity-50 px-3 py-2">
          <h1 className="flex-1 select-none text-sm font-semibold tracking-wide">Favorite hotkeys</h1>
          <button
            type="button"
            onClick={() => setEditing(!editing)}
            className={"rounded-md px-2 py-0.5 text-xs " + (editing ? "bg-blue-700 text-white" : "bg-gray-700 text-gray-200 hover:bg-gray-600")}>
            {editing ? "Done" : "Edit"}
          </button>
          <button
            type="button"
            aria-label="Close"
            onClick={onClose}
            className="flex h-7 w-7 items-center justify-center rounded-md text-gray-400 hover:bg-gray-700 hover:text-white">
            <FontAwesomeIcon icon={faTimes}/>
          </button>
        </div>

        {editing ? (
          <div className="flex min-h-0 flex-1 flex-col">
            <div className="flex-shrink-0 overflow-y-auto border-b border-gray-700 pb-1" style={{ maxHeight: "40dvh" }}>
              <div className="px-3 pt-2 pb-1 text-xs font-semibold uppercase tracking-wide text-gray-400">
                Your favourites <span className="font-normal normal-case tracking-normal">· drag to reorder</span>
              </div>
              <FavoriteOrderList items={items} onReorder={reorder} onRemove={(item) => favorites.toggle(hotkeyId(item))} labelOf={labelOf}/>
            </div>
            <div className="px-3 pt-2 pb-1 text-xs font-semibold uppercase tracking-wide text-gray-400">Add more</div>
            <div className="flex flex-shrink-0 border-b border-gray-700">
              {TABS.map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setTab(id)}
                  className={"flex-1 py-1.5 text-xs font-semibold " + (tab === id ? "border-b-2 border-gray-200 text-white" : "text-gray-400 hover:text-gray-200")}>
                  {label}
                </button>
              ))}
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto px-1 py-1 text-sm">
              <MobileHotkeyList items={tabs[tab] || []} onRun={act} favorites={favorites}/>
            </div>
          </div>
        ) : (
          <div className="flex-1 overflow-y-auto p-1">
            {items.length === 0 &&
              <div className="px-3 py-4 text-sm text-gray-400">No favourites yet. Click <b>Edit</b> to star some hotkeys.</div>}
            {items.map((item) => (
              <button
                key={hotkeyId(item)}
                type="button"
                onClick={() => act(item)}
                className={"flex w-full min-w-0 items-center gap-2 rounded-md px-2 py-2 text-left text-sm " +
                  (isOn(item) ? "bg-blue-700 text-white" : "text-gray-200 hover:bg-gray-700")}>
                <span className="min-w-0 flex-1"><HotkeyLabel text={labelOf(item)} iconSize={20}/></span>
                <KeyHint keys={item.key}/>
              </button>
            ))}
          </div>
        )}

        <div className="border-t border-gray-700 px-3 py-2 text-xs text-gray-400">
          {touchAction
            ? (touchAction.actionType === "token"
                ? "Click a card's top half to add a token, its bottom half to remove one. Click the table to stop."
                : "Click cards to apply it. Click the table to stop.")
            : editing ? "Star hotkeys to add them; drag a favourite to change the order."
              : "Tip: drag on the table to pick a favourite from a ring."}
        </div>
      </div>
    </Draggable>
  );
};

export const ArmedHotkeyPill = ({ touchAction, onClear }) => (
  <div
    onClick={(e) => e.stopPropagation()}
    style={{
      position: "absolute",
      left: "50%",
      top: 8,
      transform: "translateX(-50%)",
      zIndex: Z_INDEX.Hotkeys - 1,
      display: "flex",
      alignItems: "center",
      gap: 10,
      padding: "6px 6px 6px 14px",
      borderRadius: 999,
      background: "rgba(29, 78, 216, 0.95)",
      boxShadow: "0 4px 14px rgba(0,0,0,0.5)",
      color: "white",
      fontSize: 14,
      whiteSpace: "nowrap",
    }}>
    <b><HotkeyLabel text={touchAction.label || touchAction.id} iconSize={20}/></b>
    <span style={{ opacity: 0.85 }}>
      {touchAction.actionType === "token"
        ? "Top half of a card adds · bottom half removes · click the table to stop"
        : "Click cards to apply · click the table to stop"}
    </span>
    <button
      type="button"
      aria-label="Stop"
      onClick={onClear}
      style={{ width: 26, height: 26, borderRadius: 13, border: "none", background: "rgba(255,255,255,0.2)", color: "white", cursor: "pointer" }}>
      <FontAwesomeIcon icon={faTimes}/>
    </button>
  </div>
);
