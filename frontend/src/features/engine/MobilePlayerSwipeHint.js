import React, { useEffect, useState } from "react";
import { useSelector } from "react-redux";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faTimes } from "@fortawesome/free-solid-svg-icons";
import { usePlayerIList } from "./hooks/usePlayerIList";

// Mobile UI, games with more than one player: a callout under the top bar's
// player panel pointing out how to get to the other players' boards — swipe
// the panel, or swipe two fingers across the table.
//
// It shows a moment after the table opens and goes away by itself after a
// while. Once the player has done it — swiped the panel to someone else, or
// switched boards — or closed it with ×, it doesn't come back on this device.

const DONE_KEY = "dragncards_mobile_player_swipe_hint_done";
const SHOW_AFTER_MS = 1200;
const HIDE_AFTER_MS = 12000;

const readDone = () => { try { return window.localStorage.getItem(DONE_KEY) === "true"; } catch (e) { return false; } };
const writeDone = () => { try { window.localStorage.setItem(DONE_KEY, "true"); } catch (e) { /* session only */ } };

export const MobilePlayerSwipeHint = () => {
  const numPlayers = usePlayerIList().length;
  const boardPlayerN = useSelector(state => state?.playerUi?.mobileBoardPlayerN);
  const [done, setDone] = useState(readDone);
  const [visible, setVisible] = useState(false);

  const finish = () => { writeDone(); setDone(true); };

  // Done once the player has brought in another player's board, any way
  // (mobileBoardPlayerN is null while their own board is on screen).
  useEffect(() => {
    if (!done && boardPlayerN) finish();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [boardPlayerN]);

  const eligible = numPlayers > 1 && !done;
  useEffect(() => {
    if (!eligible) { setVisible(false); return; }
    const show = setTimeout(() => setVisible(true), SHOW_AFTER_MS);
    const hide = setTimeout(() => setVisible(false), SHOW_AFTER_MS + HIDE_AFTER_MS);
    return () => { clearTimeout(show); clearTimeout(hide); };
  }, [eligible]);

  if (!eligible || !visible) return null;
  return (
    <div
      onClick={(e) => { e.stopPropagation(); finish(); }}
      style={{
        position: "absolute",
        top: "calc(100% + 10px)",
        right: 8,
        width: "min(260px, calc(100vw - 16px))",
        padding: "10px 32px 10px 12px",
        boxSizing: "border-box",
        borderRadius: 10,
        background: "#2563eb",
        color: "white",
        fontSize: 13,
        lineHeight: 1.35,
        boxShadow: "0 6px 18px rgba(0,0,0,0.5)",
        touchAction: "manipulation",
        WebkitTapHighlightColor: "transparent",
        animation: "mobile-hint-in 250ms ease-out",
      }}>
      <style>{"@keyframes mobile-hint-in { from { opacity: 0; transform: translateY(-6px); } to { opacity: 1; transform: none; } }"}</style>
      {/* Arrow up to the player panel. */}
      <div style={{ position: "absolute", top: -6, right: "25%", width: 12, height: 12, background: "#2563eb", transform: "rotate(45deg)" }}/>
      Swipe the player bar to switch to another player's board, or swipe two fingers across the table. To play a card onto another board, hold it at the screen's edge.
      <FontAwesomeIcon icon={faTimes} style={{ position: "absolute", top: 10, right: 12, opacity: 0.8 }}/>
    </div>
  );
};
