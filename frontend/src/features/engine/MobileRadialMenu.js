import React, { useEffect, useRef, useState } from "react";
import { hotkeyId, RADIAL_USES_KEY, useHotkeyTabs, useFavoriteHotkeys, useRunHotkey, useHotkeyLabel, useHotkeyToTouchAction, HotkeyLabel } from "./MobileHotkeys";
import { useSetTouchAction } from "./hooks/useSetTouchAction";
import { useGameDefinition } from "./hooks/useGameDefinition";
import { Z_INDEX } from "./functions/common";

// Press on empty table (mobile UI): the favourite hotkeys open in a ring
// around the finger, straight away. Drag toward one to highlight it, release
// to run it (token / card hotkeys arm, as from the favourites bar); drag and
// come back to the middle to cancel. A press released without moving is an
// ordinary tap on the table (it clears the selection, disarms a hotkey, ...);
// the ring fades in after a moment (MobileRadialMenu CSS), so a tap barely
// shows it. Switching boards is the top bar's player panel's job, so nothing
// here competes for the drag.

const SLOP_PX = 8;           // moving further than this makes it a menu gesture, not a tap
const DEAD_ZONE = 45;        // within this of where the press started, nothing is picked
const ITEM = 58;             // item bubble size
const DESKTOP_SCALE = 1.5;   // the desktop ring: bigger bubbles (and ring) for a mouse at arm's length

// Favourites beyond what one ring holds: each ring has PER_WHEEL bubbles, and
// when more favourites follow, its bottom bubble is "…" instead. Releasing on
// "…" swaps in the next ring (favourites 8–15, then 15–22, ...), which stays
// up so a hotkey on it can be tapped; a tap off its bubbles closes it.
const PER_WHEEL = 8;
const MORE = { kind: "more" };
export const isMore = (slot) => slot === MORE;
// The bubbles of ring `page` (0 = the first), clockwise from the top.
export const wheelSlots = (all, page = 0) => {
  const rest = all.slice(page * (PER_WHEEL - 1));
  if (rest.length <= PER_WHEEL) return rest;
  const shown = rest.slice(0, PER_WHEEL - 1);
  const bottom = PER_WHEEL / 2;  // with PER_WHEEL bubbles from the top, this one is at the bottom
  return [...shown.slice(0, bottom), MORE, ...shown.slice(bottom)];
};

// Presses that belong to something else: cards, the drawer, buttons.
const IGNORE = ".dnc3d-card-lift, .dnc3d-tilt-overlay, .dnc3d-scroll-arrow, button, [role=menuitem]";

// Whether a press at (x, y) on `target` is on empty table: on the 3D table's
// surface (not the HUD, text boxes or prompts laid over it), and with no card
// under it. A card in a row or fan can sit behind the row's scroll container,
// which then receives the press itself, so the target alone doesn't tell.
const onEmptyTable = (target, x, y) => {
  if (!target?.closest?.(".dnc3d-tilt") || target.closest(IGNORE)) return false;
  return !document.elementsFromPoint(x, y).some(el => el.closest?.(".dnc3d-card-lift"));
};

const useFavoriteItems = () => {
  const { token, card, game, dragn } = useHotkeyTabs();
  const { favs } = useFavoriteHotkeys();
  const byId = Object.fromEntries([...token, ...card, ...game, ...dragn].map(item => [hotkeyId(item), item]));
  return favs.map(id => byId[id]).filter(Boolean);
};

// openOnDrag (desktop): the ring opens once the pressed mouse has moved, so a
// plain click on the table stays a click. Without it (mobile) it opens on the
// press itself.
export const useRadialMenu = ({ tableRef, enabled, openOnDrag = false }) => {
  const items = useFavoriteItems();
  const runHotkey = useRunHotkey();
  const toTouchAction = useHotkeyToTouchAction();
  const setTouchAction = useSetTouchAction();
  const [menu, setMenu] = useState(null);     // { cx, cy, radius, selected, page, sticky }
  const openRef = useRef(false);              // true while the ring is up
  const live = useRef({});
  const run = (item) => {
    if (item.armable) setTouchAction(toTouchAction(item));
    else runHotkey(item);
    try {
      const uses = Number(window.localStorage.getItem(RADIAL_USES_KEY)) || 0;
      window.localStorage.setItem(RADIAL_USES_KEY, String(uses + 1));
    } catch (e) { /* fine */ }
  };
  live.current = { enabled, openOnDrag, slots: (page) => wheelSlots(items, page), run };

  useEffect(() => {
    const el = tableRef.current;
    if (!el) return;
    let g = null;   // { id, x0, y0, timer, menu }

    const layout = (x, y, n) => {
      const scale = live.current.openOnDrag ? DESKTOP_SCALE : 1;
      const radius = (n > 8 ? 118 : 96) * scale;
      const margin = radius + (ITEM * scale) / 2 + 6;
      return {
        cx: Math.min(Math.max(x, margin), window.innerWidth - margin),
        cy: Math.min(Math.max(y, margin), window.innerHeight - margin),
        radius,
        scale,
      };
    };
    // The item the finger is heading for: the one whose direction from where
    // the press started is closest to the direction the finger has moved.
    // Measured from the press, not the ring's centre — near a screen edge the
    // ring is shifted inward to fit, and the finger then starts off-centre.
    const pick = (m, x, y, n) => {
      const dx = x - m.x0, dy = y - m.y0;
      if (n === 0 || Math.hypot(dx, dy) < DEAD_ZONE) return -1;
      const heading = Math.atan2(dy, dx);
      let best = -1, bestDiff = Infinity;
      for (let i = 0; i < n; i++) {
        // Items go clockwise from the top.
        const a = -Math.PI / 2 + (i * 2 * Math.PI) / n;
        const ix = m.cx + m.radius * Math.cos(a) - m.x0, iy = m.cy + m.radius * Math.sin(a) - m.y0;
        let diff = Math.abs(Math.atan2(iy, ix) - heading);
        if (diff > Math.PI) diff = 2 * Math.PI - diff;
        if (diff < bestDiff) { bestDiff = diff; best = i; }
      }
      return best;
    };
    const close = () => {
      if (g?.timer) clearTimeout(g.timer);
      g = null;
      openRef.current = false;
      setMenu(null);
    };

    const onDown = (e) => {
      // A second finger: that's a two-finger swipe (MobileBoardSwipe), not a
      // pick from the ring.
      if (g && e.pointerId !== g.id) { close(); return; }
      if (!live.current.enabled || g || (e.button !== undefined && e.button !== 0)) return;
      const x = e.clientX, y = e.clientY;
      if (!onEmptyTable(e.target, x, y)) return;
      const m = { ...layout(x, y, live.current.slots(0).length), x0: x, y0: y, selected: -1, page: 0 };
      if (live.current.openOnDrag) {
        // Not yet: a drag opens it (onMove). No text selection meanwhile.
        e.preventDefault();
        g = { id: e.pointerId, x0: x, y0: y, menu: null, pending: m, moved: false };
        return;
      }
      g = { id: e.pointerId, x0: x, y0: y, menu: m, moved: false };
      openRef.current = true;
      setMenu(m);
    };
    const onMove = (e) => {
      if (!g || e.pointerId !== g.id) return;
      if (!g.moved && Math.hypot(e.clientX - g.x0, e.clientY - g.y0) > SLOP_PX) g.moved = true;
      if (!g.menu) {
        if (!g.moved) return;
        g.menu = g.pending;
        openRef.current = true;
        setMenu(g.menu);
      }
      const selected = pick(g.menu, e.clientX, e.clientY, live.current.slots(g.menu.page).length);
      if (selected !== g.menu.selected) {
        g.menu = { ...g.menu, selected };
        setMenu(g.menu);
      }
    };
    const onUp = (e) => {
      if (!g || e.pointerId !== g.id) return;
      const m = g.menu;
      const moved = g.moved;
      // A press released without moving is a tap on the table, never a pick.
      const slots = m ? live.current.slots(m.page) : [];
      const item = m && moved && e.type === "pointerup" ? slots[pick(m, e.clientX, e.clientY, slots.length)] : null;
      close();
      // Released where it was pressed: a tap on the table; let its click through.
      if (!m || (!moved && !item)) return;
      // Otherwise the click that follows isn't a tap on the table (which would,
      // among other things, disarm the hotkey just armed).
      const block = (ce) => { ce.stopPropagation(); window.removeEventListener("click", block, true); };
      window.addEventListener("click", block, true);
      setTimeout(() => window.removeEventListener("click", block, true), 400);
      // "…": the next ring, which stays up to be tapped (onPick).
      if (isMore(item)) setMenu({ ...m, page: m.page + 1, selected: -1, sticky: true });
      else if (item) live.current.run(item);
    };
    // Once the menu is open the finger's moves are ours: keep the browser from
    // turning them into a pan (which would cancel the pointer).
    const onTouchMove = (e) => { if (openRef.current) e.preventDefault(); };
    const onContextMenu = (e) => { if (g) e.preventDefault(); };

    el.addEventListener("pointerdown", onDown);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    el.addEventListener("touchmove", onTouchMove, { passive: false });
    el.addEventListener("contextmenu", onContextMenu);
    return () => {
      el.removeEventListener("pointerdown", onDown);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      el.removeEventListener("touchmove", onTouchMove);
      el.removeEventListener("contextmenu", onContextMenu);
      if (g?.timer) clearTimeout(g.timer);
    };
  }, [tableRef]);

  // Taps on a ring left up after "…" (RadialMenuOverlay): a bubble, or off them.
  const onPick = (i) => {
    const slot = menu && wheelSlots(items, menu.page)[i];
    if (isMore(slot)) { setMenu({ ...menu, page: menu.page + 1, selected: -1 }); return; }
    setMenu(null);
    if (slot) run(slot);
  };
  const onClose = () => setMenu(null);

  return { menu, items: wheelSlots(items, menu?.page || 0), openRef, onPick, onClose };
};

const RadialItem = ({ item, x, y, selected, scale = 1, onTap = null }) => {
  const gameDef = useGameDefinition();
  const labelOf = useHotkeyLabel();
  const more = isMore(item);
  const tokenImage = item.kind === "token" ? gameDef?.tokens?.[item.tokenType]?.imageUrl : null;
  const size = (selected ? ITEM + 12 : ITEM) * scale;
  return (
    <div
      onClick={onTap ? (e) => { e.stopPropagation(); onTap(); } : undefined}
      style={{
      cursor: onTap ? "pointer" : undefined,
      touchAction: "manipulation",
      position: "fixed",
      left: x - size / 2,
      top: y - size / 2,
      width: size,
      height: size,
      borderRadius: size / 2,
      boxSizing: "border-box",
      padding: 5 * scale,
      background: more ? (selected ? "#4f46e5" : "rgba(55,48,163,0.95)") : selected ? "#4b5563" : "rgba(31,41,55,0.95)",
      border: `2px solid ${selected ? "#e5e7eb" : more ? "#818cf8" : "#4b5563"}`,
      boxShadow: "0 4px 12px rgba(0,0,0,0.6)",
      color: "#e5e7eb",
      fontSize: 9.5 * scale,
      lineHeight: 1.1,
      display: "flex",
      alignItems: "center",
      justifyContent: "center",
      textAlign: "center",
      overflow: "hidden",
      transition: "all 80ms ease-out",
    }}>
      {more
        ? <span style={{ fontSize: 26 * scale, fontWeight: 700, lineHeight: 1, marginTop: -8 * scale }}>…</span>
        : tokenImage
        ? <img alt="" src={tokenImage} style={{ width: "78%", height: "78%", objectFit: "contain" }}/>
        : <span style={{ overflow: "hidden", display: "-webkit-box", WebkitLineClamp: 3, WebkitBoxOrient: "vertical" }}>
            <HotkeyLabel text={labelOf(item)} iconSize={16 * scale}/>
          </span>}
    </div>
  );
};

// editNote: a line shown under (or over) the ring every time it opens, saying
// how to edit it (players coming back after a break forget).
// onPick(i) / onClose: taps on a ring left up after "…" (menu.sticky).
export const RadialMenuOverlay = ({ menu, items, editNote = null, onPick = null, onClose = null }) => {
  const labelOf = useHotkeyLabel();
  if (!menu) return null;
  const n = items.length;
  const selected = items[menu.selected];
  const sticky = !!menu.sticky;
  return (
    <div
      className={sticky ? undefined : "mobile-radial-in"}
      onClick={sticky ? (e) => { e.stopPropagation(); onClose?.(); } : undefined}
      style={{ position: "fixed", inset: 0, zIndex: Z_INDEX.DropdownMenu, pointerEvents: sticky ? "auto" : "none", background: "rgba(0,0,0,0.25)" }}>
      <div style={{
        position: "fixed",
        left: menu.cx - menu.radius,
        top: menu.cy - menu.radius,
        width: menu.radius * 2,
        height: menu.radius * 2,
        borderRadius: menu.radius,
        border: "1px dashed rgba(255,255,255,0.2)",
      }}/>
      {/* Centre: what a release would do. */}
      <div style={{
        position: "fixed",
        left: menu.cx - 45,
        top: menu.cy - 45,
        width: 90,
        height: 90,
        borderRadius: 45,
        background: "rgba(17,17,22,0.92)",
        border: "1px solid rgba(255,255,255,0.2)",
        color: "#9ca3af",
        fontSize: 12,
        lineHeight: 1.15,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        textAlign: "center",
        padding: 6,
        boxSizing: "border-box",
        overflow: "hidden",
      }}>
        {n === 0 ? "No favorites yet"
          : isMore(selected) ? "More favorites"
          : selected ? <HotkeyLabel text={labelOf(selected)} iconSize={20}/>
          : sticky ? "Tap a hotkey, or here to cancel"
          : "Cancel"}
      </div>
      {editNote && (() => {
        // Just past the ring's bubbles: below it, or above near the screen's bottom.
        const reach = menu.radius + (ITEM * (menu.scale || 1)) / 2 + 14;
        const below = menu.cy + reach + 40 < window.innerHeight;
        // Centred on the ring, kept on screen near an edge.
        const w = Math.min(360, window.innerWidth - 32);
        const left = Math.min(Math.max(menu.cx - w / 2, 16), window.innerWidth - 16 - w);
        return (
          <div style={{
            position: "fixed",
            left,
            width: w,
            ...(below ? { top: menu.cy + reach } : { bottom: window.innerHeight - (menu.cy - reach) }),
            textAlign: "center",
          }}>
            <span style={{
              display: "inline-block",
              padding: "5px 12px",
              borderRadius: 14,
              background: "rgba(17,17,22,0.85)",
              border: "1px solid rgba(255,255,255,0.12)",
              color: "#d1d5db",
              fontSize: 12,
              lineHeight: 1.3,
            }}>
              {editNote}
            </span>
          </div>
        );
      })()}
      {items.map((item, i) => {
        const a = -Math.PI / 2 + (i * 2 * Math.PI) / n;
        return (
          <RadialItem
            key={`${hotkeyId(item)}:${i}`}
            item={item}
            x={menu.cx + menu.radius * Math.cos(a)}
            y={menu.cy + menu.radius * Math.sin(a)}
            selected={i === menu.selected}
            scale={menu.scale || 1}
            onTap={sticky ? () => onPick?.(i) : null}/>
        );
      })}
    </div>
  );
};
