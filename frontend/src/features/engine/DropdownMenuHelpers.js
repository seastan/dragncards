import React from "react";
import { faReply, faChevronRight } from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";

import "../../css/custom-dropdown.css";
import { useGameDefinition } from "./hooks/useGameDefinition";
import { useGameL10n } from "./hooks/useGameL10n";
import { useSiteL10n } from "../../hooks/useSiteL10n";

export const ALL_GROUPS_MENU = "allGroups";
const ALL_GROUPS_DEST_PREFIX = ALL_GROUPS_MENU + ":";

// The destination group chosen from the "List all groups" menu, or null if
// activeMenu is any other menu.
export const getAllGroupsDestId = (activeMenu) => (
  activeMenu?.startsWith(ALL_GROUPS_DEST_PREFIX) ? activeMenu.slice(ALL_GROUPS_DEST_PREFIX.length) : null
)

// Keep the tall group list on screen, wherever the menu was opened. It takes up
// about 52% of the window height: the 40dvh list plus title, back button, padding.
export const clampMenuTop = (top, activeMenu) => (
  activeMenu === ALL_GROUPS_MENU ? Math.max(8, Math.min(top, window.innerHeight * 0.46)) : top
)

// Mobile UI renders the menus inside its own sheet (MobileMenuSheet) rather
// than floating them at the pointer: undo .dropdown's absolute positioning,
// fixed width and animated height so the menu just fills its container.
export const EMBEDDED_MENU_STYLE = {
  position: "relative",
  width: "100%",
  height: "auto",
  top: "auto",
  left: "auto",
  overflow: "visible",
  border: "none",
  borderRadius: 0,
  background: "transparent",
  padding: "4px 8px",
};

export const calcHeightCommon = (el, setMenuHeight) => {
  const height = el.clientHeight+50;
  setMenuHeight(height);
}

export const GoBack = (props) => {
  return (
    <DropdownItem goToMenu={props.goToMenu} leftIcon={<FontAwesomeIcon icon={faReply}/>} clickCallback={props.clickCallback}>
      Go back
    </DropdownItem>
  )
}

export const DropdownItem = (props) => {
  const handleDropDownItemClick = (event) => {
    event.stopPropagation();
    props.clickCallback(props);
  }

  const handleRightIconClick = (event) => {
    event.stopPropagation(); // Prevents triggering the click event of the parent element
    if (props.rightIconClickCallback) {
      props.rightIconClickCallback(props);
    }
  }

  return (
    <a href="#" className={props.className ? `menu-item ${props.className}` : "menu-item"} onClick={(event) => handleDropDownItemClick(event)}>
      {props.leftIcon && <span className="icon-button">{props.leftIcon}</span>}
      {props.children}
      {props.rightIconClickCallback ? 
        <span className="icon-right icon-button hover:bg-red-700" onClick={handleRightIconClick}>{props.rightIcon}</span> :
        <span className="icon-right">{props.rightIcon}</span>
      }
    </a>
  );
}

export const ListAllGroupsItem = ({ clickCallback }) => {
  const siteL10n = useSiteL10n();
  return (
    <DropdownItem
      rightIcon={<FontAwesomeIcon icon={faChevronRight}/>}
      goToMenu={ALL_GROUPS_MENU}
      clickCallback={clickCallback}>
      {siteL10n("listAllGroups")}
    </DropdownItem>
  )
}

export const AllGroupsMenu = ({ clickCallback }) => {
  const gameDef = useGameDefinition();
  const gameL10n = useGameL10n();
  return (
    <div className="menu">
      <GoBack goToMenu="moveTo" clickCallback={clickCallback}/>
      {/* The table scrolls its regions from a window-level wheel listener that
          calls preventDefault, so wheel events must not reach it from here. */}
      <div className="menu-scroll" onWheel={(event) => event.stopPropagation()}>
        {Object.keys(gameDef?.groups || {}).sort().map((groupId) => (
          <DropdownItem
            key={groupId}
            rightIcon={<FontAwesomeIcon icon={faChevronRight}/>}
            goToMenu={ALL_GROUPS_DEST_PREFIX + groupId}
            clickCallback={clickCallback}>
            <span className="truncate">{gameL10n(gameDef.groups[groupId]?.label) || groupId}</span>
          </DropdownItem>
        ))}
      </div>
    </div>
  )
}
