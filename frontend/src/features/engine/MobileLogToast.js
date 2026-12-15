import React, { useEffect, useRef, useState } from "react";
import { useSelector } from "react-redux";
import styled, { keyframes } from "styled-components";
import { useMessageTextToHtml } from "../messages/MessageLine";

// Mobile UI: each new log entry fades in at the top of the table, stays about
// a second, and fades out. A newer entry replaces the one on screen.

const FADE_IN_MS = 250;
const HOLD_MS = 1000;
const FADE_OUT_MS = 400;
const TOTAL_MS = FADE_IN_MS + HOLD_MS + FADE_OUT_MS;
// An action can log several lines; more than this would cover the board.
const MAX_LINES = 3;

const fadeInHoldOut = keyframes`
  0%   { opacity: 0; transform: translateY(-6px); }
  ${(FADE_IN_MS / TOTAL_MS) * 100}% { opacity: 1; transform: translateY(0); }
  ${((FADE_IN_MS + HOLD_MS) / TOTAL_MS) * 100}% { opacity: 1; transform: translateY(0); }
  100% { opacity: 0; transform: translateY(0); }
`;

const Toast = styled.div`
  animation: ${fadeInHoldOut} ${TOTAL_MS}ms ease-in-out forwards;
`;

export const MobileLogToast = ({ hidden }) => {
  const deltas = useSelector(state => state?.gameUi?.deltas);
  const messageTextToHtml = useMessageTextToHtml();
  const [toast, setToast] = useState(null);

  // A new action shows up as a new last delta: appended normally, or put in
  // place of the undone ones when someone acts after an undo. Undo and redo
  // only move the replay step, so they show nothing. The deltas already there
  // when the table opens are history, not news.
  const lastSeen = useRef(undefined);
  const seq = useRef(0);
  useEffect(() => {
    const last = deltas?.length ? deltas[deltas.length - 1] : null;
    if (lastSeen.current === undefined) {
      lastSeen.current = last;
      return;
    }
    if (last === lastSeen.current) return;
    lastSeen.current = last;
    const lines = last?._delta_metadata?.log_messages || [];
    if (!lines.length) return;
    seq.current += 1;
    setToast({ id: seq.current, lines: lines.slice(-MAX_LINES) });
  }, [deltas]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), TOTAL_MS);
    return () => clearTimeout(t);
  }, [toast]);

  if (!toast || hidden) return null;

  return (
    <div
      style={{
        position: "absolute",
        top: 8,
        left: 0,
        right: 0,
        display: "flex",
        justifyContent: "center",
        pointerEvents: "none",
        // Over the table, under the sheets (chat, hotkeys, menu).
        zIndex: 5e3,
      }}>
      <Toast
        key={toast.id}
        style={{
          maxWidth: "92%",
          padding: "6px 12px",
          borderRadius: 10,
          background: "rgba(17,17,22,0.85)",
          border: "1px solid rgba(255,255,255,0.12)",
          boxShadow: "0 4px 14px rgba(0,0,0,0.5)",
          color: "white",
          fontSize: 13,
          lineHeight: 1.35,
          textAlign: "center",
        }}>
        {toast.lines.map((m, i) => <div key={i}>{messageTextToHtml(m)}</div>)}
      </Toast>
    </div>
  );
};
