import React, { useEffect, useMemo, useRef, useState } from "react";
import { unstable_batchedUpdates } from "react-dom";
import { useDispatch, useSelector } from "react-redux";
import { setMobileBoardPlayerN } from "../store/playerUiSlice";
import { usePlayerIList } from "./hooks/usePlayerIList";
import { formatGroupId } from "../engine-dnc3d/adapters/regions";

// Switching between players' boards in the mobile UI, with a slide.
//
// A player's "board" is the layout's regions whose groupId contains playerN —
// not the shared regions, and not perspective:"self" ones (those are already
// resolved to your own seat).
//
// EVERY player's board is on the table all the time: the board regions are
// resolved once per player (player1Play1, player2Play1, ...) and the boards
// that aren't on screen are parked one table-width off to the left or right
// (Dnc3DTable's regionSlideX). Switching boards only slides them — the region
// set never changes, so the table is never rebuilt for it. That is what lets a
// card being dragged survive a switch, to be dropped on another player's board
// (hold it at the screen's edge: MobileTable's edge switch).
//
// The board on screen is playerUi.mobileBoardPlayerN (null: your own seat). It
// is NOT observingPlayerN, which stays your own seat: that decides what you see
// of cards (peeking, per-player rotation), and looking at another player's
// board mustn't show you their hand.
//
// What triggers a switch: swiping the top bar's player panel
// (MobileTable's PlayerCarousel), a two-finger swipe across the table (fingers
// moving left bring in the next player's board, right the previous one's), or
// a dragged card held at the table's edge.

const SLIDE_MS = 240;
const SETTLE_MS = 40;   // between parking the incoming board and sliding it in
const TWO_FINGER_MIN_PX = 50;

const neighbours = (list, obs) => {
  const i = Math.max(0, list.indexOf(obs));
  const n = list.length;
  return { next: list[(i + 1) % n], prev: list[(i - 1 + n) % n] };
};

export const isBoardRegion = (r) => typeof r?.groupId === "string" && /playerN/.test(r.groupId);

export const useBoardSwipe = ({ tableRef, layoutRegions, tableWidth }) => {
  const dispatch = useDispatch();
  const playerIList = usePlayerIList();
  const numPlayers = playerIList.length;
  const playerN = useSelector(state => state?.playerUi?.playerN);
  const observingPlayerN = useSelector(state => state?.playerUi?.observingPlayerN);
  const boardPlayerN = useSelector(state => state?.playerUi?.mobileBoardPlayerN);
  const ownSeat = playerN || observingPlayerN || playerIList[0];
  const viewed = (boardPlayerN && playerIList.includes(boardPlayerN)) ? boardPlayerN : ownSeat;

  // The board regions, once per player, keyed apart and with concrete groupIds.
  const boardEntries = useMemo(
    () => Object.entries(layoutRegions || {}).filter(([, r]) => isBoardRegion(r)),
    [layoutRegions]
  );
  const playersKey = playerIList.join(",");
  const groupIdsByPlayer = useMemo(() => {
    const out = {};
    playerIList.forEach(p => { out[p] = boardEntries.map(([, r]) => formatGroupId(r.groupId, p, numPlayers)); });
    return out;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [boardEntries, playersKey]);
  const boardRegions = useMemo(() => {
    const regions = {};
    playerIList.forEach(p => {
      boardEntries.forEach(([key, r]) => {
        regions[`_board_${p}_${key}`] = { ...r, groupId: formatGroupId(r.groupId, p, numPlayers) };
      });
    });
    return regions;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [boardEntries, playersKey]);

  const { next, prev } = numPlayers > 1 ? neighbours(playerIList, viewed) : {};
  const W = tableWidth || window.innerWidth;

  // Which side each parked board waits on (+1 right, -1 left). The board on
  // screen is at 0. During a switch, `trans` overrides the two boards moving.
  const sides = useRef({});
  const [trans, setTrans] = useState(null);   // { offsets: { player: px }, ms }
  const busy = useRef(false);

  // fromRight (optional): which side the board comes in from, when the gesture
  // says (a swipe's direction, the edge a card is held at).
  const goTo = (target, fromRightHint) => {
    if (busy.current || !target || target === viewed || !playerIList.includes(target)) return;
    // The next player's board comes in from the right (the boards move left),
    // the previous player's from the left. With two players the other board is
    // both; and for a player further round (4+ players), go by seat order.
    const fromRight = typeof fromRightHint === "boolean" ? fromRightHint
      : target === next && target !== prev ? true
      : target === prev && target !== next ? false
      : playerIList.indexOf(target) > playerIList.indexOf(viewed);
    const dir = fromRight ? 1 : -1;
    const from = viewed;
    busy.current = true;
    sides.current[target] = dir;
    // Park the incoming board on the side it comes from (no animation), then,
    // once that has been drawn, slide both boards over together.
    setTrans({ offsets: { [from]: 0, [target]: dir * W }, ms: 0 });
    setTimeout(() => {
      setTrans({ offsets: { [from]: -dir * W, [target]: 0 }, ms: SLIDE_MS });
      setTimeout(() => {
        sides.current[from] = -dir;
        unstable_batchedUpdates(() => {
          dispatch(setMobileBoardPlayerN(target === ownSeat ? null : target));
          setTrans(null);
        });
        busy.current = false;
      }, SLIDE_MS + 20);
    }, SETTLE_MS);
  };

  // Two-finger swipe. Tracked from the moment two fingers are down to the
  // first one lifting; the midpoint has to travel mostly sideways.
  const live = useRef({});
  live.current = { goTo, next, prev, numPlayers };
  useEffect(() => {
    const el = tableRef?.current;
    if (!el) return;
    let t = null;   // { x0, y0, x, y }
    const mid = (ts) => ({ x: (ts[0].clientX + ts[1].clientX) / 2, y: (ts[0].clientY + ts[1].clientY) / 2 });
    const onStart = (e) => {
      if (e.touches.length === 2) { const m = mid(e.touches); t = { x0: m.x, y0: m.y, x: m.x, y: m.y }; }
      else if (e.touches.length > 2) t = null;
    };
    const onMove = (e) => {
      if (t && e.touches.length === 2) { const m = mid(e.touches); t.x = m.x; t.y = m.y; }
    };
    const onEnd = () => {
      if (!t) return;
      const dx = t.x - t.x0, dy = t.y - t.y0;
      t = null;
      const { goTo: go, next: n, prev: pr, numPlayers: count } = live.current;
      if (count < 2 || Math.abs(dx) < TWO_FINGER_MIN_PX || Math.abs(dx) < 1.5 * Math.abs(dy)) return;
      // The fingers' release isn't a tap on the table (which would, among
      // other things, disarm a hotkey).
      const block = (ce) => { ce.stopPropagation(); window.removeEventListener("click", block, true); };
      window.addEventListener("click", block, true);
      setTimeout(() => window.removeEventListener("click", block, true), 400);
      go(dx < 0 ? n : pr, dx < 0);
    };
    el.addEventListener("touchstart", onStart, { passive: true });
    el.addEventListener("touchmove", onMove, { passive: true });
    el.addEventListener("touchend", onEnd);
    el.addEventListener("touchcancel", () => { t = null; });
    return () => {
      el.removeEventListener("touchstart", onStart);
      el.removeEventListener("touchmove", onMove);
      el.removeEventListener("touchend", onEnd);
    };
  }, [tableRef]);

  const slideMap = useMemo(() => {
    const map = {};
    playerIList.forEach(p => {
      const parked = (sides.current[p] || 1) * W;
      const px = trans ? (trans.offsets[p] ?? (p === viewed ? 0 : parked)) : (p === viewed ? 0 : parked);
      (groupIdsByPlayer[p] || []).forEach(groupId => { map[groupId] = px; });
    });
    return map;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [groupIdsByPlayer, viewed, trans, W, playersKey]);

  return { slideMap, slideMs: trans ? trans.ms : null, boardRegions, viewed, next, prev, goTo };
};

// ── Edge switch: a dragged card held at the table's edge ───────────────────
// While a card is being dragged (with more than one player), holding it within
// EDGE_PX of the table's left or right edge for DWELL_MS slides in the
// previous / next player's board, under the card, which can then be dropped
// there. Held longer, it keeps going round. A bar at each edge shows where to
// hold and whose board it brings, filling up while the card is held there.

const EDGE_PX = 20;     // the strip along each edge
const BULGE_PX = 26;    // how far its middle bulges out past the strip
const BULGE_H = 150;    // and over what height
const DWELL_MS = 600;

export const useDragEdgeSwitch = ({ tableRef, goTo, next, prev, numPlayers }) => {
  const [drag, setDrag] = useState(null);   // null, or { side: null | "prev" | "next", n }
  const timer = useRef(null);
  const sideRef = useRef(null);
  const dragging = useRef(false);
  const count = useRef(0);
  const live = useRef({});
  live.current = { goTo, next, prev };

  const arm = () => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      const side = sideRef.current;
      if (!side) return;
      const { goTo: go, next: n, prev: p } = live.current;
      go(side === "next" ? n : p, side === "next");
      // Still held there: the next board after another wait.
      count.current += 1;
      setDrag({ side, n: count.current });
      arm();
    }, DWELL_MS);
  };

  const onDragMove = (x, y) => {
    if (numPlayers < 2) return;
    const rect = tableRef?.current?.getBoundingClientRect();
    if (!rect) return;
    const side = inEdgeZone(x - rect.left, y, rect) ? "prev" : inEdgeZone(rect.right - x, y, rect) ? "next" : null;
    if (dragging.current && side === sideRef.current) return;
    dragging.current = true;
    sideRef.current = side;
    count.current += 1;
    setDrag({ side, n: count.current });
    if (side) arm(); else clearTimeout(timer.current);
  };
  const onDragEnd = () => {
    clearTimeout(timer.current);
    sideRef.current = null;
    dragging.current = false;
    setDrag(null);
  };
  useEffect(() => () => clearTimeout(timer.current), []);

  return { drag, onDragMove, onDragEnd };
};

// dx: distance in from the edge. The strip, or the half-ellipse bulging out
// of its middle.
const inEdgeZone = (dx, y, rect) => {
  if (dx < 0) return false;
  if (dx < EDGE_PX) return true;
  const ex = (dx - EDGE_PX) / BULGE_PX;
  const ey = (y - (rect.top + rect.height / 2)) / (BULGE_H / 2);
  return ex * ex + ey * ey <= 1;
};

const playerName = (playerInfo, p) => playerInfo?.[p]?.alias || `Player ${String(p).replace("player", "")}`;

export const DragEdgeOverlay = ({ drag, next, prev }) => {
  const playerInfo = useSelector(state => state?.gameUi?.playerInfo);
  // DEBUG (for now): the zones show all the time, bright red, so it's clear
  // where to hold a card; brighter while a card is dragged, solid while held.
  if (!next) return null;
  const bar = (side, player) => {
    const active = !!drag && drag.side === side;
    const edge = side === "prev" ? "left" : "right";
    return (
      <React.Fragment key={side}>
        {/* The shape: a strip and an ellipse centred on its inner edge, both
            solid, faded together (no darker overlap). */}
        <div style={{ position: "absolute", top: 0, bottom: 0, [edge]: 0, width: EDGE_PX + BULGE_PX,
          opacity: active ? 1 : drag ? 0.6 : 0.3 }}>
          <div style={{ position: "absolute", top: 0, bottom: 0, [edge]: 0, width: EDGE_PX, background: "rgb(255,0,0)", overflow: "hidden" }}>
            {active &&
              <div key={drag.n} style={{
                position: "absolute", left: 0, right: 0, bottom: 0,
                background: "rgba(255,255,255,0.6)",
                animation: `mobile-edge-fill ${DWELL_MS}ms linear forwards`,
              }}/>}
          </div>
          <div style={{ position: "absolute", top: "50%", [edge]: EDGE_PX - BULGE_PX, width: 2 * BULGE_PX, height: BULGE_H,
            marginTop: -BULGE_H / 2, borderRadius: "50%", background: "rgb(255,0,0)" }}/>
        </div>
        <span style={{
          position: "absolute",
          top: "50%",
          [edge]: 0,
          width: EDGE_PX + BULGE_PX,
          maxHeight: BULGE_H - 16,
          transform: `translateY(-50%)${side === "prev" ? " rotate(180deg)" : ""}`,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          writingMode: "vertical-rl",
          overflow: "hidden",
          textOverflow: "ellipsis",
          fontSize: 11,
          fontWeight: 600,
          color: "white",
          whiteSpace: "nowrap",
          textShadow: "0 1px 2px rgba(0,0,0,0.8)",
        }}>
          {side === "prev" ? "\u2190 " : ""}{playerName(playerInfo, player)}{side === "next" ? " \u2192" : ""}
        </span>
      </React.Fragment>
    );
  };
  return (
    <div style={{ position: "absolute", inset: 0, pointerEvents: "none", zIndex: 4500 }}>
      <style>{"@keyframes mobile-edge-fill { from { height: 0; } to { height: 100%; } }"}</style>
      {bar("prev", prev)}
      {bar("next", next)}
    </div>
  );
};
