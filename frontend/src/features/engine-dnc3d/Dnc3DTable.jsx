import { useEffect, useRef, useCallback, useState, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { useSelector, useDispatch } from 'react-redux';
import { setActiveCardId, setDropdownMenu, setMouseTopBottom, setMouseXY, setScreenLeftRight, toggleMultiSelectCardId } from '../store/playerUiSlice';
import store from '../../store';
import { createDnc3DEngine } from './lib/engine';
import { playShuffleSound } from './lib/sound';
import { adaptRegions, gameL10n, formatGroupId } from './adapters/regions';
import { adaptGameState, resolveFaceImage } from './adapters/cards';
import { buildEngineCallbacks } from './adapters/actions';
import useProfile from '../../hooks/useProfile';
import { useBrowseTopN } from '../engine/hooks/useBrowseTopN';
import { useTouchAction } from '../engine/hooks/useTouchAction';
import { useHandleTouchAction } from '../engine/hooks/useHandleTouchAction';
import { useGetDefaultActionForCard } from '../engine/hooks/useGetDefaultAction';
import { DefaultActionLabel } from '../engine/DefaultActionLabel';
import { convertToPercentage, Z_INDEX } from '../engine/functions/common';
import { TableButton } from '../engine/TableButton';
import { Alert } from '../engine/Alert';
import { Prompts } from '../engine/Prompts';
import { Tokens } from '../engine/Tokens';
import { MultiSelectOverlay } from '../engine/MultiSelectOverlay';
import { Dnc3DHudChat } from './Dnc3DHudChat';
import { Dnc3DHudBrowse } from './Dnc3DHudBrowse';
import { Dnc3DTokenExtrudeFilter } from './Dnc3DTokenExtrudeFilter';
import { FadeTextCard } from '../engine/FadeTextCard';
import { FadeTextPlayer } from '../engine/FadeTextPlayer';
import { TOKEN_EXTRUDE, TOKEN_EXTRUDE_FILTER_ID } from './lib/config';
import { useLayout } from '../engine/hooks/useLayout';
import './Dnc3DTable.css';

// Mobile layouts measure cardSize in 1% of the table area's height (the stage,
// between the mobile top and bottom bars) rather than of the window's, so a
// card fits its row — also a fraction of that height — the same on any device,
// whatever its width. See engine _cardUnitPx.
const mobileCardUnitPx = (stageEl) => () => (stageEl?.clientHeight || window.innerHeight) / 100;

// CSS `filter` value handed to each token's <img> when the extrusion prototype
// is on; null when off so the shared Token component renders unchanged.
const TOKEN_EXTRUDE_CSS = TOKEN_EXTRUDE ? `url(#${TOKEN_EXTRUDE_FILTER_ID})` : null;

// Membership comparison for the card-set identity check below. Order is not
// significant: cardById arrives as JSON from the backend, whose key order is
// not guaranteed stable across updates.
function sameCardSet(prevSet, nextIds) {
  if (!prevSet || prevSet.size !== nextIds.length) return false;
  for (const id of nextIds) if (!prevSet.has(id)) return false;
  return true;
}

function CardTokens({ cardId, aspectRatio }) {
  const isActive = useSelector(s => s?.playerUi?.activeCardId === cardId);
  // The token host hangs off liftEl, which never carries the card's rotateZ
  // (layout rotation + exhaust live on cardEl). The engine spins this host's
  // DOM element to match the card's full visual rotation (applyTokenHostRotation),
  // so the +/- regions turn with the card instead of staying screen-top/bottom.
  // The per-token label/extrude counter-rotation (reading Redux game rotation)
  // cancels the game portion back to upright/screen-down.
  // pointer-events:none keeps card hover/click alive through the full-card layer.
  return (
    <>
      <div className="absolute" style={{ inset: 0, pointerEvents: 'none' }}>
        <Tokens cardId={cardId} isActive={isActive} aspectRatio={aspectRatio} extrudeFilter={TOKEN_EXTRUDE_CSS} />
      </div>
      {/* Touch mode's "tap again to <action>" hint. Renders null outside touch
          mode, so this costs nothing on desktop. The token host is the only
          per-card DOM the React tree owns in this renderer, which makes it the
          mounting point for anything that has to sit on a specific card. */}
      <DefaultActionLabel cardId={cardId} counterRotate />
      <FadeTextCard cardId={cardId} />
      <MultiSelectOverlay cardId={cardId} />
    </>
  );
}

// Wrapper component for the dnc3d engine.
//
// Sandbox mode (no game props): renders 20 demo cards in DEFAULT_REGIONS.
//
// Connected mode: pass game, layoutRegions, gameDef, language, doActionList.
// The engine is (re-)initialized whenever the card set changes (deck load).
// Incremental reconciliation for mid-game server updates is Phase 5.
export default function Dnc3DTable({
  tiltDeg      = 25,
  tableOpacity = 100,
  // Connected mode props — all optional; omitting them uses demo mode
  game,
  layoutRegions,
  layoutTextBoxes,
  layoutTableButtons,
  gameDef,
  language,
  doActionList,
  // React content drawn inside the table's 3D space (positioned in table px,
  // free to translateZ), so it shares the table's perspective and depth
  // ordering — e.g. the mobile hidden-piles drawer, which has to line up with
  // its elevated pile regions and sit under a card being dragged over it.
  tiltOverlay = null,
  // dropBlocked(clientX, clientY): screen areas (a panel drawn over the table)
  // where a dropped card lands nowhere rather than in a region behind.
  dropBlocked = null,
  // { groupId: px } — regions slid sideways with their cards (no re-init);
  // changes animate over regionSlideMs. Used by the mobile hidden-piles
  // drawer, whose piles slide in and out with the drawer panel.
  regionSlideX = null,
  regionSlideMs = 0,
  // While cardSwipe is true, a vertical swipe on a card calls
  // onCardSwipe(dcCardId, 'up' | 'down') instead of picking the card up.
  cardSwipe = false,
  onCardSwipe = null,
  // ...and a sideways drag calls onCardSlide(dcCardId, phase, dx, rect).
  onCardSlide = null,
  // Touch quickview: a finger held still on a card calls
  // onCardQuickview(dcCardIdOrNull, clientX, clientY) as it moves, then null on
  // release (see the engine's onCardQuickview). Only hosts that pass it get the
  // hold gesture; elsewhere a held finger behaves as before.
  onCardQuickview = null,
  // onDragMove(clientX, clientY) while a card is dragged; onDragEnd() on release.
  onDragMove = null,
  onDragEnd = null,
}) {
  const dispatch         = useDispatch();
  const browseTopN       = useBrowseTopN();
  const touchModeSetting = useSelector(s => !!s?.playerUi?.userSettings?.touchMode);
  const alwaysShowPileSizes    = useSelector(s => !!s?.playerUi?.userSettings?.alwaysShowPileSizes);
  const alwaysShowGroupButtons = useSelector(s => !!s?.playerUi?.userSettings?.alwaysShowGroupButtons);
  const touchAction      = useTouchAction();
  const handleTouchAction     = useHandleTouchAction();
  const getDefaultActionForCard = useGetDefaultActionForCard();
  const observingPlayerN = useSelector(s => s?.playerUi?.observingPlayerN);
  // The user's alt art choices for this plugin, keyed by databaseId + side (or by
  // card back name). The 2D renderer reads these in useVisibleFaceSrc.
  const userProfile      = useProfile();
  const pluginId         = useSelector(s => s?.gameUi?.game?.pluginId);
  const altArt           = userProfile?.plugin_settings?.[pluginId]?.altArt;
  const numPlayers       = useSelector(s => s?.gameUi?.game?.numPlayers);
  // The layout being rendered (the plugin's mobile layout in mobile UI), so
  // card size comes from the same place as the regions.
  const renderedLayout   = useLayout();
  const cardSize         = renderedLayout?.cardSize ?? null;
  const isMobileLayout   = !!renderedLayout?.isMobile;
  // The mobile UI is touch-first whatever the touch-mode setting says: tap
  // instead of hover, a wider drag deadzone, tap-to-act on cards.
  const touchMode        = touchModeSetting || isMobileLayout;
  const zoomFactor       = useSelector(s => (s?.playerUi?.userSettings?.zoomPercent ?? 100) / 100);
  const tableBackgroundUrl = useSelector(s => {
    const userBg = s?.playerUi?.userSettings?.backgroundUrl;
    if (userBg && userBg !== '') return userBg;
    return null;
  }) || gameDef?.backgroundUrl || null;

  const browseGroupId = useSelector(s => s?.gameUi?.game?.playerData?.[observingPlayerN]?.browseGroup?.id);
  const multiSelectEnabled = useSelector(s => s?.playerUi?.multiSelect?.enabled);
  // Set by the backend (via the SHUFFLE_GROUP gui_update broadcast) whenever a
  // group is shuffled. The nonce changes every shuffle so the effect refires.
  const dnc3dShuffle = useSelector(s => s?.playerUi?.dnc3dShuffle);
  // The hotkey overlay (held Tab) covers the table; while it's up the engine
  // should drop its hover glow rather than strand it on a card the cursor can no
  // longer reach.
  const hotkeyOverlayOpen = useSelector(s => !!s?.playerUi?.keypress?.Tab);

  const [tokenPortals, setTokenPortals] = useState([]);

  const tiltRef         = useRef(null);
  // Host for tiltOverlay. The engine empties tiltEl on every re-init, so this
  // element is ours (React's portal target stays valid) and is re-appended
  // after each init.
  const overlayHostRef  = useRef(null);
  if (!overlayHostRef.current && typeof document !== 'undefined') {
    const host = document.createElement('div');
    host.className = 'dnc3d-tilt-overlay';
    Object.assign(host.style, {
      position: 'absolute', left: '0', top: '0', width: '100%', height: '100%',
      pointerEvents: 'none', transformStyle: 'preserve-3d',
    });
    overlayHostRef.current = host;
  }
  const engineRef       = useRef(null);
  const idMapRef        = useRef(null);
  // Tracks dcCardIds seen on the previous init so we can detect newly-spawned
  // cards on subsequent re-inits and give them the spawn-drop animation.
  // null on first render so first-load cards don't all animate simultaneously.
  const prevCardIdsRef  = useRef(null);
  // Tracks the nonce of the most recently handled (or committed-to) shuffle signal
  // so stale dnc3dShuffle in Redux can't re-trigger the riffle on later re-inits.
  // Seeded from whatever is already in Redux: a shuffle that happened before
  // this component mounted is history, and replaying its animation and sound on
  // mount (e.g. after the table is remounted) is just noise.
  const lastShuffleNonceRef = useRef(store.getState().playerUi?.dnc3dShuffle?.nonce ?? null);
  const tiltDegRef = useRef(tiltDeg);
  tiltDegRef.current = tiltDeg;

  // Live refs — always hold the latest prop values so the engine-init effect
  // can read them without needing to be listed as deps (which would cause
  // re-initialization on every Redux tick).
  const gameRef            = useRef(game);
  const layoutRef          = useRef(layoutRegions);
  const gameDefRef         = useRef(gameDef);
  const languageRef        = useRef(language);
  const altArtRef          = useRef(altArt);
  const doActionListRef    = useRef(doActionList);
  const observingPlayerRef = useRef(observingPlayerN);
  const numPlayersRef      = useRef(numPlayers);
  const cardSizeRef           = useRef(cardSize);
  const isMobileLayoutRef     = useRef(isMobileLayout);
  const regionSlideXRef       = useRef(regionSlideX);
  const dropBlockedRef        = useRef(dropBlocked);
  dropBlockedRef.current      = dropBlocked;
  regionSlideXRef.current     = regionSlideX;
  const cardSwipeRef          = useRef(cardSwipe);
  cardSwipeRef.current        = cardSwipe;
  const onCardSwipeRef        = useRef(onCardSwipe);
  onCardSwipeRef.current      = onCardSwipe;
  const onCardSlideRef        = useRef(onCardSlide);
  onCardSlideRef.current      = onCardSlide;
  const onCardQuickviewRef    = useRef(onCardQuickview);
  onCardQuickviewRef.current  = onCardQuickview;
  const onDragMoveRef         = useRef(onDragMove);
  onDragMoveRef.current       = onDragMove;
  const onDragEndRef          = useRef(onDragEnd);
  onDragEndRef.current        = onDragEnd;
  const zoomFactorRef         = useRef(zoomFactor);
  const tableBackgroundUrlRef = useRef(tableBackgroundUrl);
  const browseGroupIdRef      = useRef(browseGroupId);
  const multiSelectEnabledRef = useRef(multiSelectEnabled);
  const touchModeRef          = useRef(touchMode);
  const alwaysShowPileSizesRef    = useRef(alwaysShowPileSizes);
  const alwaysShowGroupButtonsRef = useRef(alwaysShowGroupButtons);
  const touchActionRef        = useRef(touchAction);
  const handleTouchActionRef  = useRef(handleTouchAction);
  const getDefaultActionRef   = useRef(getDefaultActionForCard);
  const browseTopNRef         = useRef(browseTopN);
  gameRef.current            = game;
  layoutRef.current          = layoutRegions;
  gameDefRef.current         = gameDef;
  languageRef.current        = language;
  altArtRef.current          = altArt;
  doActionListRef.current    = doActionList;
  observingPlayerRef.current = observingPlayerN;
  numPlayersRef.current      = numPlayers;
  cardSizeRef.current           = cardSize;
  isMobileLayoutRef.current     = isMobileLayout;
  zoomFactorRef.current         = zoomFactor;
  tableBackgroundUrlRef.current = tableBackgroundUrl;
  browseGroupIdRef.current      = browseGroupId;
  multiSelectEnabledRef.current = multiSelectEnabled;
  touchModeRef.current          = touchMode;
  alwaysShowPileSizesRef.current    = alwaysShowPileSizes;
  alwaysShowGroupButtonsRef.current = alwaysShowGroupButtons;
  touchActionRef.current        = touchAction;
  handleTouchActionRef.current  = handleTouchAction;
  getDefaultActionRef.current   = getDefaultActionForCard;
  browseTopNRef.current         = browseTopN;

  // Re-initialize the engine whenever the card set changes.
  // This handles: switching to dnc3d after cards are loaded, and loading a
  // deck while already in dnc3d mode. cardSetVersion is a stable counter that
  // only changes on deck load — not on every card state update.
  //
  // It has to track the card *identity*, not just the count: "reset decks"
  // replaces every card with a freshly generated id while the count usually
  // stays identical, so a count-only dep left the engine holding an idMap
  // keyed by cards that no longer exist — reconcile matched nothing and the
  // table sat frozen until the browser was refreshed.
  const cardIds = Object.keys(game?.cardById || {});
  const cardSetRef = useRef({ ids: null, version: 0 });
  if (!sameCardSet(cardSetRef.current.ids, cardIds)) {
    cardSetRef.current = {
      ids: new Set(cardIds),
      version: cardSetRef.current.version + 1,
    };
  }
  const cardSetVersion = cardSetRef.current.version;

  // Re-initialize when the visible region set / geometry changes too. Toggling
  // an overlay region on doesn't change the card set (game.cardById holds every
  // card regardless of which regions are visible), and the engine only builds
  // DOM + cards for groups that have a visible region — so without this the
  // newly-toggled region (and its cards) would never appear. The key captures
  // each visible region's group, type, layer and geometry; the observing player
  // and player count affect groupId resolution, so they're folded in too.
  const regionsKey = useMemo(() => {
    const regions = layoutRegions || {};
    return Object.keys(regions)
      .map(k => {
        const r = regions[k];
        if (r?.visible === false || !r?.groupId) return null;
        // liveGeometry regions move / resize in place (effect below), so their
        // geometry isn't part of what forces a rebuild.
        if (r.liveGeometry) return `${r.groupId}|${r.layerIndex || 0}|live`;
        return `${r.groupId}|${r.type}|${r.layerIndex || 0}|${r.direction || ''}|${r.rotation || 0}|${r.left}|${r.top}|${r.width}|${r.height}`;
      })
      .filter(Boolean)
      .sort()
      .join(';') + `#${observingPlayerN}#${numPlayers}#${cardSize}#${isMobileLayout}`;
  }, [layoutRegions, observingPlayerN, numPlayers, cardSize, isMobileLayout]);

  useEffect(() => {
    const tiltEl = tiltRef.current;
    if (!tiltEl) return;

    const g  = gameRef.current;
    const lr = layoutRef.current;
    const connected = g && lr;

    let engineOptions = {};
    let initData      = {};

    let reverseIdMap = null;

    if (connected) {
      const playerN    = observingPlayerRef.current;
      const nPlayers   = numPlayersRef.current;
      const gd         = gameDefRef.current;
      const regions = adaptRegions(lr, playerN, nPlayers, g?.groupById || {}, gd, languageRef.current);
      const { cardDescriptors, assignments, idMap } = adaptGameState(
        g, lr, gd, languageRef.current, playerN, nPlayers, altArtRef.current
      );
      reverseIdMap = new Map([...idMap.entries()].map(([k, v]) => [v, k]));
      const callbacks    = buildEngineCallbacks(doActionListRef.current, reverseIdMap);
      // Derive default card dimensions from gameDef cardBacks (any back will do).
      const anyBack      = Object.values(gd?.cardBacks || {})[0];
      const cardDefaultH = anyBack?.height ?? 1.0;
      const cardDefaultW = anyBack?.width  ?? 0.72;
      // Activate a card and open its menu: the tail of a left click, and the
      // whole of a right click.
      const openCardMenu = (dcId, clientX, clientY) => {
        const card  = gameRef.current?.cardById?.[dcId];
        const title = card?.sides?.[card?.currentSide]?.name || '';
        dispatch(setMouseXY({ x: clientX, y: clientY }));
        dispatch(setActiveCardId(dcId));
        dispatch(setScreenLeftRight(clientX > window.innerWidth / 2 ? 'right' : 'left'));
        dispatch(setDropdownMenu({ type: 'card', cardId: dcId, title, visible: true }));
      };
      engineOptions = {
        regions, ...callbacks,
        playerN:            observingPlayerRef.current,
        cardSize:           cardSizeRef.current,
        zoomFactor:         zoomFactorRef.current,
        ...(isMobileLayoutRef.current ? { cardUnitPx: mobileCardUnitPx(tiltEl.parentElement), browseMidTable: true } : {}),
        regionSlideX: regionSlideXRef.current || {},
        dropBlocked: (x, y) => !!dropBlockedRef.current?.(x, y),
        cardSwipe: cardSwipeRef.current,
        onDragMove: (x, y) => onDragMoveRef.current?.(x, y),
        onDragEnd:  () => onDragEndRef.current?.(),
        ...(onCardQuickviewRef.current ? {
          onCardQuickview: (engineId, clientX, clientY) => {
            const dcId = engineId == null ? null : (reverseIdMap.get(engineId) ?? null);
            onCardQuickviewRef.current?.(dcId, clientX, clientY);
          },
        } : {}),
        onCardSwipe: (engineId, direction) => {
          const dcId = reverseIdMap.get(engineId);
          if (dcId != null && onCardSwipeRef.current) onCardSwipeRef.current(dcId, direction);
        },
        onCardSlide: (engineId, phase, dx, rect) => {
          const dcId = reverseIdMap.get(engineId);
          if (dcId != null && onCardSlideRef.current) onCardSlideRef.current(dcId, phase, dx, rect);
        },
        // gameDef.cardFling: a card released mid-swipe runs an action list
        // instead of dropping (see validate/getGameDefSchema.js for the options).
        ...(gd?.cardFling ? {
          flingMinSpeed: gd.cardFling.minSpeed,
          onCardFling: (engineId, direction, _speed, pointerType) => {
            const fling = gameDefRef.current?.cardFling;
            if (!fling) return false;
            if (fling.touchOnly !== false && pointerType !== 'touch') return false;
            const listOrId = fling[direction] ?? fling.actionList;
            if (!listOrId) return false;
            const list = Array.isArray(listOrId) ? listOrId : gameDefRef.current?.actionLists?.[listOrId];
            if (!list) return false;
            const dcId = reverseIdMap.get(engineId);
            if (dcId == null) return false;
            const card = gameRef.current?.cardById?.[dcId];
            const name = card?.sides?.[card?.currentSide]?.name || dcId;
            doActionListRef.current(
              [["DEFINE", "$ACTIVE_CARD_ID", dcId], ...list],
              `Fling ${direction} on ${name}`
            );
            return true;
          },
        } : {}),
        tableBackgroundUrl: tableBackgroundUrlRef.current,
        touchMode:          touchModeRef.current,
        alwaysShowPileCounts: alwaysShowPileSizesRef.current,
        alwaysShowGroupIcons: alwaysShowGroupButtonsRef.current,
        cardDefaultH,
        cardDefaultW,
        // Lets the engine repaint a card face when a card turns to a side it
        // wasn't created with — cards with more than two sides (A/B/C/...).
        resolveSideImage: (dcCard, sideName) =>
          resolveFaceImage(dcCard, sideName, gameDefRef.current, languageRef.current, altArtRef.current),
        onCardClick:    (engineId, clientX, clientY) => {
          const dcId = reverseIdMap.get(engineId);
          if (dcId == null) return;
          // Multi-select mode (e.g. a selectCards prompt): a click toggles the
          // card's membership in the selection instead of activating it / opening
          // the card menu — mirrors CardMouseRegion.handleClick in the 2D engine.
          if (multiSelectEnabledRef.current) {
            dispatch(toggleMultiSelectCardId(dcId));
            return;
          }
          const card = gameRef.current?.cardById?.[dcId];
          console.log('dnc3d card click', card);
          // Mobile UI: a tap on a pile (deck, discard, a hidden pile) opens a
          // small popup: view the pile, open its menu, or select its top card
          // (MobilePileChoice).
          // Not while the pile is open in Browse: its cards are laid out there
          // one by one, and a tap on one is for that card.
          const browsedGroupId = gameRef.current?.playerData?.[store.getState().playerUi?.playerN]?.browseGroup?.id;
          if (isMobileLayoutRef.current && card && !touchActionRef.current && card.groupId !== browsedGroupId) {
            const lr = layoutRef.current || {};
            const isPile = Object.values(lr).some(r => r?.type === 'pile' && r.visible !== false &&
              formatGroupId(r.groupId, observingPlayerRef.current, numPlayersRef.current) === card.groupId);
            const group = gameRef.current?.groupById?.[card.groupId];
            if (isPile && group) {
              dispatch(setMouseXY({ x: clientX, y: clientY }));
              dispatch(setDropdownMenu({ type: 'pileChoice', group, title: gameL10n(group.label, gameDefRef.current, languageRef.current) }));
              return;
            }
          }
          const title = card?.sides?.[card?.currentSide]?.name || '';
          // Touch mode: same three-way branch as CardMouseRegion.handleClick in
          // the 2D engine, so the touch bar and default actions behave
          // identically in both renderers.
          //   1. A touch-bar action is armed → apply it to the tapped card.
          //   2. The card is already active → run its default action.
          //   3. Otherwise → activate it and open its menu (the branch below).
          // The 2D engine's step 2 relies on hover having made the card active;
          // with no hover on a touchscreen, step 3's own dispatch is what arms it,
          // so the first tap selects and the second acts.
          // An armed token / card action (touch bar, favourites panel, radial
          // menu) applies to the clicked card in any mode.
          if (card && touchActionRef.current) {
            // Regular (mouse) table: a token goes on with a click on the card's
            // top half and comes off with its bottom half, like the token
            // hotkeys. Touch tables keep tap-to-add.
            const token = touchActionRef.current.actionType === 'token';
            handleTouchActionRef.current(card, token && !touchModeRef.current
              ? { increment: store.getState().playerUi?.mouseTopBottom === 'bottom' ? -1 : 1 }
              : {});
            return;
          }
          if (touchModeRef.current && card) {
            if (store.getState().playerUi?.activeCardId === dcId) {
              const defaultAction = getDefaultActionRef.current(card);
              if (defaultAction?.actionList) {
                doActionListRef.current(defaultAction.actionList, `Default action for ${title}`);
                return;
              }
            }
          }
          openCardMenu(dcId, clientX, clientY);
        },
        // Right-click — mirrors CardMouseRegion.handleContextMenu in the 2D
        // engine: it always activates the card and opens its menu, ignoring both
        // multi-select and any armed touch-bar action, so there is always one
        // gesture that reaches the menu no matter what mode the table is in.
        onCardContextMenu: (engineId, clientX, clientY) => {
          const dcId = reverseIdMap.get(engineId);
          if (dcId == null) return;
          openCardMenu(dcId, clientX, clientY);
        },
        onCardHover:    (engineId, clientX) => {
          const dcId = reverseIdMap.get(engineId);
          if (dcId == null) return;
          dispatch(setActiveCardId(dcId));
          dispatch(setScreenLeftRight(clientX < window.innerWidth / 2 ? 'left' : 'right'));
        },
        onCardHoverEnd: () => {
          if (!store.getState().playerUi?.dropdownMenu) dispatch(setActiveCardId(null));
        },
        onCardHoverTopBottom: (topBottom) => {
          dispatch(setMouseTopBottom(topBottom));
        },
        onDragStart: () => {
          dispatch(setActiveCardId(null));
        },
        getCardName: (engineId) => {
          const dcId = reverseIdMap.get(engineId);
          if (dcId == null) return '';
          const card = gameRef.current?.cardById?.[dcId];
          return card?.sides?.[card?.currentSide]?.name || '';
        },
        // Through the ref, not the closure: the engine only re-inits when the
        // card set or region set changes, so a hook value captured here outlives
        // a seat change (observingPlayerN moves optimistically on the click,
        // playerN only once the server confirms - no re-init in between).
        onGroupBrowse: (groupId) => browseTopNRef.current(groupId, 'All'),
        onGroupMenu:   (groupId, clientX, clientY) => {
          const group = gameRef.current?.groupById?.[groupId];
          if (!group) return;
          const title = gameL10n(group.label, gameDefRef.current, languageRef.current);
          dispatch(setMouseXY({ x: clientX, y: clientY }));
          dispatch(setDropdownMenu({ type: 'group', group, title }));
        },
      };
      initData      = { cards: cardDescriptors, assignments };
      idMapRef.current = idMap;
    } else {
      idMapRef.current = null;
    }

    // Detect cards that are new since the last init so we can spawn-animate them
    // after init. null prevCardIdsRef means this is the very first load — skip
    // animating to avoid all cards dropping in simultaneously on game start.
    const currCardIdSet = new Set(Object.keys(g?.cardById || {}));
    const newDcCardIds = prevCardIdsRef.current !== null
      ? [...currCardIdSet].filter(id => !prevCardIdsRef.current.has(id))
      : [];
    prevCardIdsRef.current = currCardIdSet;

    const engine = createDnc3DEngine(engineOptions);
    engineRef.current = engine;

    engine.applyTilt(tiltEl, tiltDegRef.current);
    const cleanup = engine.init(tiltEl, tiltDegRef.current, initData);
    if (overlayHostRef.current) tiltEl.appendChild(overlayHostRef.current);

    if (connected && reverseIdMap) {
      const portals = engine.getCardElements().flatMap(({ id, tokenHostEl, faceW, faceH }) => {
        const dcId = reverseIdMap.get(id);
        if (!dcId || !tokenHostEl) return [];
        const aspectRatio = (faceW && faceH) ? faceW / faceH : 0.72;
        return [{ dcId, tokenHostEl, aspectRatio }];
      });
      setTokenPortals(portals);

      // Re-open browse if it was open before this rebuild (e.g. the user toggled
      // an overlay region while browsing). The browse effect below only fires on
      // browseGroupId changes, so it won't re-open browse after a re-init on its
      // own — Redux still holds the same browseGroupId. Keep it open until the
      // user explicitly closes it.
      if (browseGroupIdRef.current && idMapRef.current && gameRef.current) {
        engine.openBrowse(browseGroupIdRef.current, gameRef.current, idMapRef.current);
      }

      // Seed the targeting/arrow overlay from current state. The reconcile effect
      // (dep: [game]) won't re-fire on a pure re-init since `game` is unchanged,
      // so without this an active target/arrow would vanish until the next tick.
      if (idMapRef.current && gameRef.current) {
        engine.syncOverlay(gameRef.current, idMapRef.current);
        // Likewise card state the build doesn't carry — rotation (exhausted
        // cards), mainly. A re-init without a game change (switching to
        // another player's board) otherwise drew exhausted cards upright.
        engine.reconcile(gameRef.current, idMapRef.current);
      }

      // Spawn-animate any cards that didn't exist on the previous init.
      if (newDcCardIds.length > 0 && idMapRef.current) {
        const newEngineIds = newDcCardIds
          .map(dcId => idMapRef.current.get(dcId))
          .filter(i => i !== undefined);
        if (newEngineIds.length > 0) {
          engine.spawnCards(newEngineIds);
          // If a dnc3dShuffle signal arrived before this re-init (gui_update_all
          // can beat state_update due to Phoenix's intercept queue), the shuffle
          // effect fired against the old engine (stackIds=0) and bailed without
          // committing to a nonce. Pick it up here and defer past spawn (~600ms).
          const ps = store.getState().playerUi?.dnc3dShuffle;
          if (ps?.groupId && ps.nonce !== lastShuffleNonceRef.current) {
            lastShuffleNonceRef.current = ps.nonce;
            const groupId = ps.groupId;
            setTimeout(() => {
              if (engineRef.current !== engine) return;
              engine.animatePileShuffle(groupId, () => playShuffleSound());
            }, 600);
          }
        }
      }
    } else {
      setTokenPortals([]);
    }

    function handleResize() {
      engine.applyTilt(tiltEl, tiltDegRef.current);
      engine.onTiltUpdated();
    }
    window.addEventListener('resize', handleResize);
    // The table's own area can change size without the window doing so (the
    // mobile favourites bar showing or hiding above the bottom bar): lay out
    // again then too. Skips the initial observation and same-size reports.
    let lastStageSize = null;
    const stageEl = tiltEl.parentElement;
    const resizeObserver = (typeof ResizeObserver !== 'undefined' && stageEl)
      ? new ResizeObserver(() => {
          const size = `${stageEl.clientWidth}x${stageEl.clientHeight}`;
          if (lastStageSize !== null && size !== lastStageSize) handleResize();
          lastStageSize = size;
        })
      : null;
    resizeObserver?.observe(stageEl);

    return () => {
      resizeObserver?.disconnect();
      // Despawn-animate cards that were removed from cardById before the engine
      // tears down. prevCardIdsRef still holds the old set (updated in the body
      // above, which hasn't run yet). gameRef.current is already the new state.
      const oldSet = prevCardIdsRef.current;
      if (oldSet && engineRef.current && idMapRef.current) {
        const newSet = new Set(Object.keys(gameRef.current?.cardById || {}));
        const removedDcIds = [...oldSet].filter(id => !newSet.has(id));
        if (removedDcIds.length > 0) {
          const removedEngineIds = removedDcIds
            .map(id => idMapRef.current.get(id))
            .filter(i => i !== undefined);
          if (removedEngineIds.length > 0) engineRef.current.despawnCards(removedEngineIds);
        }
      }
      setTokenPortals([]);
      cleanup();
      window.removeEventListener('resize', handleResize);
      engineRef.current = null;
    };
  }, [cardSetVersion, regionsKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Open / close browse region in the engine ───────────────────────────────
  // Declared BEFORE the reconcile effect so that on a tick where browse opens
  // (e.g. clicking the eye), the cards are moved into '_browse' before reconcile
  // processes the same tick. Otherwise a peeking-triggered flip would fire while
  // the cards are still in their home (pile) region and collide with the move —
  // the cards flip in place and openBrowse then skips them (they're animating).
  useEffect(() => {
    const engine = engineRef.current;
    const idMap  = idMapRef.current;
    if (!engine) return;
    if (browseGroupId && idMap && gameRef.current) {
      engine.openBrowse(browseGroupId, gameRef.current, idMap);
    } else {
      engine.closeBrowse(gameRef.current, idMap);
    }
  }, [browseGroupId]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Reconcile engine state with Redux on every game change ─────────────────
  // Handles rotation, flip, and position updates without a full re-init.
  // Card-set changes (deck load) are handled by the cardSetVersion effect above.
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine || !game || !idMapRef.current) return;
    engine.reconcile(game, idMapRef.current);
  }, [game]);

  // ── Play a shuffle riffle (+ sound) when a group is shuffled ────────────────
  // animatePileShuffle is a no-op for non-pile groups and returns whether it
  // actually ran a riffle, so the sound only plays when there's a visual.
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine || !dnc3dShuffle?.groupId) return;
    // Skip if we already committed to handling this exact shuffle (e.g. the
    // re-init effect already scheduled a post-spawn retry for the same nonce).
    if (dnc3dShuffle.nonce === lastShuffleNonceRef.current) return;
    const result = engine.animatePileShuffle(dnc3dShuffle.groupId, () => playShuffleSound());
    // 'deferred' means the engine scheduled a _spawning retry (with our onStart
    // callback), so sound will play automatically. true means it started now.
    // false means stackIds=0 (wrong engine) — leave nonce uncommitted so the
    // re-init effect can pick it up.
    if (result !== false) lastShuffleNonceRef.current = dnc3dShuffle.nonce;
  }, [dnc3dShuffle]);

  // ── Track the touchMode setting ────────────────────────────────────────────
  // Touch mode can be flipped mid-game from Settings (or from the first-run
  // prompt), so the engine is told about the change rather than only reading it
  // at init — the init effect only re-runs on deck/region changes.
  useEffect(() => {
    engineRef.current?.setTouchMode(touchMode);
  }, [touchMode]);

  // ── Track the "always show" settings ───────────────────────────────────────
  // Both pin open an affordance the engine otherwise reveals on hover, and both
  // are live toggles from Settings, so the engine is told on change rather than
  // only reading them at init.
  useEffect(() => {
    engineRef.current?.setAlwaysShowPileCounts(alwaysShowPileSizes);
  }, [alwaysShowPileSizes]);

  useEffect(() => {
    engineRef.current?.setAlwaysShowGroupIcons(alwaysShowGroupButtons);
  }, [alwaysShowGroupButtons]);

  // ── Track alt art ──────────────────────────────────────────────────────────
  // Setting alt art on a card updates the user's profile, not game state, so
  // reconcile can't see it — repaint the faces directly instead. The dependency
  // is the whole profile rather than altArt: setAltArt deep-updates the settings
  // object in place, so only the profile around it changes identity. Repainting
  // skips faces whose url is unchanged, so the other (rare) profile updates and
  // the 10-minute profile refetch cost nothing.
  useEffect(() => {
    engineRef.current?.repaintCardFaces(gameRef.current, idMapRef.current);
  }, [userProfile]);

  // ── Suppress hover glow while the hotkey overlay (Tab) is open ──────────────
  // On open the engine drops the glow + active card; on close it re-derives hover
  // from the cursor's current position, so the card under the pointer re-lights.
  useEffect(() => {
    engineRef.current?.setHoverSuppressed(hotkeyOverlayOpen);
  }, [hotkeyOverlayOpen]);

  // ── Respond to tilt angle changes ──────────────────────────────────────────
  useEffect(() => {
    const tiltEl = tiltRef.current;
    const engine = engineRef.current;
    if (!tiltEl || !engine) return;
    engine.setCurrentDeg(tiltDeg);
    engine.applyTilt(tiltEl, tiltDeg);
    engine.onTiltUpdated();
  }, [tiltDeg]);

  // ── liveGeometry regions: move / resize without a rebuild ──────────────────
  const liveGeometryKey = useMemo(() => JSON.stringify(Object.values(layoutRegions || {})
    .filter(r => r?.liveGeometry && r.visible !== false)
    .map(r => [r.groupId, r.type, !!r.grid, r.left, r.top, r.width, r.height])), [layoutRegions]);
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine?.setRegionGeometry) return;
    const live = Object.fromEntries(Object.entries(layoutRegions || {}).filter(([, r]) => r?.liveGeometry));
    const adapted = adaptRegions(live, observingPlayerN, numPlayers, game?.groupById || {}, gameDef, language);
    Object.entries(adapted).forEach(([id, r]) => engine.setRegionGeometry(id, r, 260));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [liveGeometryKey]);

  // ── Slide regions sideways (regionSlideX) ──────────────────────────────────
  // After the init effect above, so when a render both adds regions and moves
  // them, they're built at their starting offset and then animated.
  useEffect(() => { engineRef.current?.setCardSwipe(cardSwipe); }, [cardSwipe]);

  const regionSlideKey = JSON.stringify(regionSlideX || {});
  useEffect(() => {
    engineRef.current?.setRegionSlideX(regionSlideX || {}, regionSlideMs);
  }, [regionSlideKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Respond to table opacity changes ───────────────────────────────────────
  useEffect(() => {
    const tiltEl = tiltRef.current;
    const engine = engineRef.current;
    if (!tiltEl || !engine) return;
    engine.applyTableOpacity(tiltEl, tableOpacity / 100);
  }, [tableOpacity]);

  // ── Filter callback from the HUD browse panel ──────────────────────────────
  const handleBrowseFilterChange = useCallback((filteredIndices) => {
    engineRef.current?.updateBrowseFilter(filteredIndices);
  }, []);

  return (
    <div className={isMobileLayout ? "dnc3d-stage dnc3d-mobile" : "dnc3d-stage"}>
      {TOKEN_EXTRUDE && <Dnc3DTokenExtrudeFilter />}
      <div className="dnc3d-tilt" ref={tiltRef} />
      {game && <Dnc3DHudChat />}
      {game && <Dnc3DHudBrowse onFilterChange={handleBrowseFilterChange} />}
      {/* Player prompts — self-contained draggable overlay (reads visible prompts
          from Redux, renders null when there are none). Positioned relative to
          the stage, same as in the 2D TableLayout. */}
      {game && <Alert />}
      {game && <Prompts />}
      {game && <FadeTextPlayer />}
      {/* Hover TextBox overlays — screen-space, positioned relative to the stage.
          Like the other 3D engines (pixi/r3f), only hover textboxes are drawn:
          non-hover ones live on the tilted table surface, which this renderer
          doesn't place flat overlays onto. */}
      {layoutTextBoxes && Object.entries(layoutTextBoxes).map(([id, tb]) => {
        if (tb.visible === false || !tb.hover) return null;
        const customStyle = tb.style || {};
        return (
          <div
            key={id}
            className="absolute flex border border-gray-500 justify-center items-center text-gray-400 bg-gray-700 text-nowrap overflow-hidden"
            style={{
              left: convertToPercentage(tb.left),
              top: convertToPercentage(tb.top),
              width: convertToPercentage(tb.width),
              height: convertToPercentage(tb.height),
              pointerEvents: 'none',
              zIndex: Z_INDEX.TextBoxHover,
              ...customStyle,
            }}>
            {gameL10n(tb.label, gameDef, language)}
          </div>
        );
      })}
      {/* Table buttons — screen-space controls positioned relative to the stage.
          TableButton is self-contained (its own playerN / doActionList / l10n
          hooks), and at Z_INDEX.TableButton it floats above the tilted table
          layer so it stays clickable in 3D. */}
      {layoutTableButtons && Object.entries(layoutTableButtons).map(([id, tableButton]) => {
        if (tableButton.visible === false) return null;
        return <TableButton key={id} tableButton={tableButton} />;
      })}
      {tiltOverlay && overlayHostRef.current && createPortal(tiltOverlay, overlayHostRef.current)}
      {tokenPortals.map(({ dcId, tokenHostEl, aspectRatio }) =>
        createPortal(<CardTokens cardId={dcId} aspectRatio={aspectRatio} />, tokenHostEl, dcId)
      )}
    </div>
  );
}
