import React, { useEffect, useRef, useState, useCallback } from "react";
import { useDispatch, useSelector } from 'react-redux';
import styled from "@emotion/styled";
import { Droppable } from "@seastan/react-beautiful-dnd";
//import { Droppable } from "seastan-react-beautiful-dnd";
import { PileImage } from "./PileImage";
import { useLayout } from "./hooks/useLayout";
import { setDroppableRefs } from "../store/playerUiSlice";
import { StackDraggable } from "./StackDraggable";
import { useGetRegionFromId } from "./hooks/useGetRegionFromId";

const Container = styled.div`
  background-color: ${props => props.isDraggingOver ? "rgba(100,100,100,0.3)" : ""};
  box-shadow: ${props => props.isDraggingOver ? "0 0 15px 12px rgba(100,100,100,0.3)" : ""};
  transition: all 0.2s;
  height: 100%;
  width: 100%;
  user-select: none;
  max-height: 100%;
  position: relative;
  overflow: visible;
`;

export const DropZone = styled.div`
  /* stop the list collapsing when empty */
  position: absolute;
  display: ${props => props.direction === "vertical" ? "" : "block"};
  overflow-x: ${props => props.type === "row" || (props.type === "fan" && props.direction === "horizontal") ? "auto" : props.type === "fan" ? "hidden" : "visible"};
  overflow-y: ${props => props.type === "fan" && props.direction === "vertical" ? "auto" : (props.type === "row" || props.type === "fan") ? "hidden" : "visible"};
  white-space: nowrap;
  width: calc(100% - ${props => props.margin}dvh);
  height: 100%;
  min-height: 100%;
  padding: 0.5dvh;
  margin: 0 0 0 ${props => props.margin}dvh;
  /* Firefox can render overlay scrollbars that auto-hide, leaving no visible
     scroll affordance. Force a thin, always-visible scrollbar in Firefox; the
     chevron buttons below still provide the primary affordance everywhere. */
  scrollbar-width: thin;
  scrollbar-color: rgba(255, 255, 255, 0.45) rgba(0, 0, 0, 0.35);
`;

const ScrollArrow = styled.button`
  position: absolute;
  top: 50%;
  transform: translateY(-50%);
  z-index: 30;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 3dvh;
  height: 6dvh;
  padding: 0;
  color: rgba(255, 255, 255, 0.95);
  background: rgba(0, 0, 0, 0.55);
  border: 1px solid rgba(255, 255, 255, 0.3);
  border-radius: 3px;
  cursor: pointer;
  pointer-events: auto;
  &:hover { background: rgba(255, 255, 255, 0.2); }
`;

const StacksListSorted = React.memo(({
  isDraggingFrom,
  groupId,
  region,
  stackIds,
  selectedStackIndices,
  onDragEnd
}) => {
  const isPile = region.type == "pile";
  const getRegionFromId = useGetRegionFromId();
  const isPileAndDragStackNotFromHere = useSelector((state) => {
    const draggingFromDroppableId = state?.playerUi?.dragging?.fromDroppableId;
    const draggingFromRegion = getRegionFromId(draggingFromDroppableId);
    const draggingFromGroupId = draggingFromRegion?.groupId;
    return isPile && draggingFromGroupId && draggingFromGroupId !== groupId;
  });
  // Truncate stacked piles
  console.log("Rendering StacksList", {groupId, region});
  var stackIdsToShow = stackIds;
  if (isPile && stackIds.length > 0) stackIdsToShow = [stackIds[0]];
  //if (isPileAndActiveNotFromHere) stackIdsToShow = [];


  //if (!stackIdsToShow) return null;
  return (
    <>
    {/* <BoundingBoxesSorted
      region={region}
      stackIdsToShow={stackIdsToShow}
    /> */}
    {stackIdsToShow?.map((stackId, stackIndex) => (
      (selectedStackIndices.includes(stackIndex)) ? (
        <StackDraggable
          key={stackId}
          region={region}
          stackIndex={stackIndex}
          stackId={stackId}
          numStacksVisible={selectedStackIndices.length}
          onDragEnd={onDragEnd}
          hideStack={isPileAndDragStackNotFromHere ? true : false}
        /> 
      ) : null 
    ))}
    </>
  ) 
});

export const DroppableRegion = React.memo(({
  groupId,
  region,
  selectedStackIndices,
  onDragEnd
}) => {
  const showPileImage = true; //useSelector(state => state?.playerUi?.dragging?.stackId && region.type === "pile");
  const containerRef = useRef(null);
  const dropZoneRef  = useRef(null);
  const dispatch = useDispatch();
  console.log("Rendering Stacks for ",groupId, region);
  const layout = useLayout();
  const rowSpacing = layout?.rowSpacing;
  const group = useSelector(state => state?.gameUi?.game?.groupById?.[groupId]);
  const stackIds = group.stackIds;

  const scrollable = region.type === "row" || region.type === "fan";
  const isVertical  = region.direction === "vertical";
  const [canPrev, setCanPrev] = useState(false);
  const [canNext, setCanNext] = useState(false);

  const updateScrollArrows = useCallback(() => {
    const el = dropZoneRef.current;
    if (!el) return;
    const max = isVertical ? el.scrollHeight - el.clientHeight : el.scrollWidth - el.clientWidth;
    const off = isVertical ? el.scrollTop : el.scrollLeft;
    setCanPrev(off > 1);
    setCanNext(off < max - 1);
  }, [isVertical]);

  useEffect(() => {
    updateScrollArrows();
    window.addEventListener('resize', updateScrollArrows);
    return () => window.removeEventListener('resize', updateScrollArrows);
  }, [updateScrollArrows]);

  useEffect(updateScrollArrows, [stackIds, updateScrollArrows]);

  const scrollRegionBy = (dir) => {
    const el = dropZoneRef.current;
    if (!el) return;
    const amount = (isVertical ? el.clientHeight : el.clientWidth) * 0.6 * dir;
    el.scrollBy({ [isVertical ? 'top' : 'left']: amount, behavior: 'smooth' });
  };

  useEffect(() => {
    dispatch(setDroppableRefs({id: groupId, ref: containerRef.current}));
  }, [groupId]);


  //if (region.type === "free") return <FreeZone groupId={groupId} region={region} containerRef={containerRef}/>
  return(
    <Droppable
      droppableId={region.id}
      key={groupId}
      isDropDisabled={false}
      isCombineEnabled={false}
      layerIndex={region.layerIndex || 0}
      metadata={region}
      direction={region.direction}>
      {(dropProvided, dropSnapshot) => {
        const timestamp = new Date().getTime();
        console.log("Rendering DroppableRegion", {groupId, timestamp, region})
        return(
          <Container
            ref={containerRef}
            isDraggingOver={dropSnapshot.isDraggingOver}
            isDropDisabled={false}
            isDraggingFrom={Boolean(dropSnapshot.draggingFromThisWith)}
            {...dropProvided.droppableProps}
            direction={region.direction}
            >
              {showPileImage &&
                <PileImage 
                  region={region} 
                  stackIds={stackIds} 
                  isDraggingFrom={Boolean(dropSnapshot.draggingFromThisWith)}>
                </PileImage>
              }
              <DropZone 
                ref={(el) => { dropZoneRef.current = el; dropProvided.innerRef(el); }}
                onScroll={updateScrollArrows}
                direction={region.direction}
                type={region.type}
                margin={region.type === "row" ? rowSpacing/2 : 0}>
                  {region.type === "free" ? 
                    <StacksListFree
                      region={region} 
                      stackIds={stackIds}
                      onDragEnd={onDragEnd}
                    />
                    :
                    <StacksListSorted
                      isDraggingOver={dropSnapshot.isDraggingOver}
                      isDraggingFrom={Boolean(dropSnapshot.draggingFromThisWith)}
                      groupId={groupId}
                      region={region} 
                      stackIds={stackIds}
                      selectedStackIndices={(selectedStackIndices ? selectedStackIndices : [...Array(stackIds.length).keys()])}
                      onDragEnd={onDragEnd}
                    />
                  }
                {dropProvided.placeholder}
              </DropZone>
              {scrollable && canPrev &&
                <ScrollArrow
                  style={isVertical ? { top: "0.5dvh", left: "50%", transform: "translateX(-50%)" } : { left: "0.5dvh" }}
                  onClick={(e) => { e.stopPropagation(); scrollRegionBy(-1); }}
                >
                  <svg viewBox="0 0 24 24" width="60%" height="60%" style={{ fill: "none", stroke: "currentColor", strokeWidth: 3, strokeLinecap: "round", strokeLinejoin: "round", transform: isVertical ? "rotate(90deg)" : "" }}><path d="M15 18l-6-6 6-6"/></svg>
                </ScrollArrow>
              }
              {scrollable && canNext &&
                <ScrollArrow
                  style={isVertical ? { bottom: "0.5dvh", left: "50%", transform: "translateX(-50%)" } : { right: "0.5dvh" }}
                  onClick={(e) => { e.stopPropagation(); scrollRegionBy(1); }}
                >
                  <svg viewBox="0 0 24 24" width="60%" height="60%" style={{ fill: "none", stroke: "currentColor", strokeWidth: 3, strokeLinecap: "round", strokeLinejoin: "round", transform: isVertical ? "rotate(90deg)" : "" }}><path d="M9 18l6-6-6-6"/></svg>
                </ScrollArrow>
              }
          </Container>
        )
      }}
    </Droppable>
  )
})

const StacksListFree = React.memo(({
  region,
  stackIds,
  onDragEnd
}) => {
  console.log("Rendering StacksListFree", region.groupId);
  return (
    stackIds?.map((stackId, stackIndex) => (
      <StackDraggable
        key={stackId}
        region={region}
        stackIndex={stackIndex}
        stackId={stackId}
        numStacksVisible={stackIds.length}
        onDragEnd={onDragEnd}
      /> 
    ))
  ) 
});





