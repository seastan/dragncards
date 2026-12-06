import React, { useCallback, useState } from "react";
import { useVisibleFaceSrc } from "./hooks/useVisibleFaceSrc";
import { Z_INDEX } from "./functions/common";

// Mobile UI quickview: hold a finger still on a card and a large image of it
// (the face you can see, so a face-down card shows its back) fills the half of
// the screen away from the finger. Keep the finger down and slide it around:
// the image follows whatever card is under it, and goes away between cards and
// when the finger lifts. The gesture itself lives in the 3D engine
// (onCardQuickview); this is the picture.

// The host's state: pass onCardQuickview to Dnc3DTable, render <MobileQuickview
// view={view}/>. Only re-renders when the card or the half changes, not on every
// finger move.
export const useQuickview = () => {
  const [view, setView] = useState(null);   // { cardId, top } | null
  const onCardQuickview = useCallback((cardId, _x, y) => {
    setView(prev => {
      if (cardId == null) return null;
      const top = y > window.innerHeight / 2;  // finger low → picture high
      if (prev && prev.cardId === cardId && prev.top === top) return prev;
      return { cardId, top };
    });
  }, []);
  return { view, onCardQuickview };
};

export const MobileQuickview = ({ view }) => {
  const src = useVisibleFaceSrc(view?.cardId);
  if (!view || !src?.src) return null;
  return (
    <div
      style={{
        position: "fixed",
        left: 0,
        right: 0,
        top: view.top ? 0 : "50%",
        height: "50%",
        zIndex: Z_INDEX.GiantCard,
        pointerEvents: "none",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: view.top ? "calc(env(safe-area-inset-top) + 10px) 10px 10px" : "10px 10px calc(env(safe-area-inset-bottom) + 10px)",
        boxSizing: "border-box",
      }}>
      <img
        key={view.cardId}
        alt=""
        src={src.src}
        onError={(e) => { if (src.default && e.currentTarget.src !== src.default) e.currentTarget.src = src.default; }}
        style={{
          maxWidth: "100%",
          maxHeight: "100%",
          objectFit: "contain",
          borderRadius: 12,
          boxShadow: "0 8px 32px rgba(0,0,0,0.85)",
        }}
      />
    </div>
  );
};
