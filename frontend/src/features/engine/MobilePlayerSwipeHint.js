import React, { useEffect, useRef, useState } from "react";
import { useSelector } from "react-redux";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faTimes } from "@fortawesome/free-solid-svg-icons";
import { usePlayerIList } from "./hooks/usePlayerIList";

// Mobile UI, games with more than one player: a callout under the top bar's
// player panel pointing out how to get to the other players — swipe the panel
// (their stats and hand; Look brings their board), or swipe two fingers across
// the table (their board).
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
  const playerN = useSelector(state => state?.playerUi?.playerN);
  const observingPlayerN = useSelector(state => state?.playerUi?.observingPlayerN);
  const panelPlayerN = useSelector(state => state?.playerUi?.mobilePanelPlayerN);
  const [done, setDone] = useState(readDone);
  const [visible, setVisible] = useState(false);

  const finish = () => { writeDone(); setDone(true); };

  // Done once the player has gone to another player, either way.
  const firstObserving = useRef(observingPlayerN);
  useEffect(() => {
    if (done) return;
    const own = firstObserving.current || playerN;
    const boardSwitched = observingPlayerN && firstObserving.current && observingPlayerN !== firstObserving.current;
    const panelSwiped = panelPlayerN && own && panelPlayerN !== (observingPlayerN || own);
    if (boardSwitched || panelSwiped) finish();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [observingPlayerN, panelPlayerN]);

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
      Swipe the player bar to see the other players (<b>Look</b> shows their board), or swipe two fingers across the table to switch boards.
      <FontAwesomeIcon icon={faTimes} style={{ position: "absolute", top: 10, right: 12, opacity: 0.8 }}/>
    </div>
  );
};
