import React, { useState } from "react";
import ReactModal from "react-modal";
import Button from "../../components/basic/Button";
import Axios from "axios";
import { useAuthOptions } from "../../hooks/useAuthOptions";
import { PatreonModal } from "../store/support/PatreonModal";

ReactModal.setAppElement("#root");

// Bump this number each time you add a new release entry.
export const WHATS_NEW_VERSION = 3;

const releases = [
  {
    version: 3.1,
    whatsNewVersion: 3,
    date: "Dec 4, 2026",
    title: "Mobile Layout, Favorite Hotkeys & Hidden Piles",
    sections: [
      {
        heading: "📱 Mobile Layout",
        media: {
          src: "/videos/whats-new-mobile-layout.webm",
          type: "video/webm",
          mp4: "/videos/whats-new-mobile-layout.mp4",
          ariaLabel: "The mobile layout on a phone: tapping a card to see it, then using the favorites wheel to add damage to an enemy",
          portrait: true,
        },
        items: [
          "Games that support it (currently Lord of the Rings LCG) now have a layout built for phones: tall, one-handed, and arranged to fit a portrait screen.",
          "On a phone or tablet you will be offered it when you join a game, or turn it on any time in View > Preferences > This device. It only changes that device, so your desktop stays as it is, and other players in the room see no difference.",
          "Tap a card to see it full size with its menu underneath. Decks, discards and other piles are tucked into a Piles drawer you can drag cards in and out of.",
          "Hotkeys work without a keyboard: arm a token or card action from the Hotkeys menu and tap cards to apply it (with a token armed, swipe a card up or down to add or remove one), or press on the table for the favorites wheel.",
          "Swipe across the top bar to check each player's stats, and use Look to see their board. A Gesture Guide in the ☰ menu shows every gesture.",
          "Tip: add DragnCards to your home screen for a full-screen experience.",
        ],
      },
      {
        heading: "⭐ Favorite Hotkeys Wheel",
        media: {
          src: "/videos/whats-new-favorites-wheel.webm",
          type: "video/webm",
          mp4: "/videos/whats-new-favorites-wheel.mp4",
          ariaLabel: "Dragging on the table to open the favorite hotkeys wheel and pick a hotkey",
        },
        items: [
          "Pick the hotkeys you use most as favorites: open View > Favorite hotkeys, click Edit, and star them. Drag a row in the list to change their order.",
          "Click and drag on an empty part of the table and your favorites pop up in a wheel around the pointer. Drag toward one and let go to use it, or come back to the middle to cancel.",
          "Token and card hotkeys stay switched on after you pick them, so you can click card after card to apply them. Click the table to stop.",
          "Favorites are saved to your account for each game, so they follow you to any device. Games come with a starting set until you make your own.",
        ],
      },
      {
        heading: "🗂️ Hidden Piles Drawer",
        media: {
          src: "/videos/whats-new-hidden-piles.webm",
          type: "video/webm",
          mp4: "/videos/whats-new-hidden-piles.mp4",
          ariaLabel: "The hidden piles drawer sliding out from the right edge, a pile spreading out its cards, and a card dragged out of it and back in",
        },
        items: [
          "Piles that don't have a spot on the table (such as the quest deck, set aside, victory display and sideboard) now live in a Hidden Piles drawer on the right edge of the table.",
          "In 3D mode, move the pointer to the right edge, or drag a card there, and the drawer slides out. In 2D mode, click the PILES tab, and click the table to close it.",
          "Drag cards onto and off the piles in the drawer just as you would on the table. Each pile shows its name and card count, with buttons to browse it or open its menu.",
          "In 3D mode, rest the pointer on a pile for a second to spread all of its cards out over the table, then drag any of them where you need it.",
          "The drawer lists piles that have cards; click Show all to see every pile.",
        ],
      },
    ],
  },
  {
    version: 3.0,
    whatsNewVersion: 2,
    date: "Aug 11, 2026",
    title: "3D Mode",
    media: {
      src: "/videos/whats-new-3d-mode.webm",
      type: "video/webm",
      ariaLabel: "DragnCards 3D mode preview",
    },
    sections: [
      {
        heading: "⭐ New Table View",
        items: [
          "3D mode is now available, giving the table more depth while keeping the familiar card interactions.",
          "The 3D tilt angle is adjustable in View > Preferences.",
          "The classic 2D mode is still available in View > Preferences if you prefer the original table layout.",
        ],
      },
    ],
  },
  {
    version: 2.1,
    whatsNewVersion: 1,
    date: "Feb 11, 2026",
    title: "Favorites, Automation Toggles & More",
    sections: [
      {
        heading: "⭐ New Features",
        items: [
          "Favorite plugins — Click the star next to any plugin in the lobby to pin it to the top of your list.",
          "Automation toggles — Hosts can now enable or disable individual automation rules during a game via View > Preferences > Automation Preferences.",
          "Improved public custom-deck loading.",
          "You can now delete your account from the profile settings page.",
        ],
      },
      {
        heading: "🔒 New Subscriber-Only Features",
        subscriberOnly: true,
        items: [
          "Favorite prebuilt decks — Mark prebuilt decks as favorites so they appear at the top of the menu.",
          "Favorite URLs — In the 'Load prebuilt deck' menu, add URLs as favorites for quick access.",
          "Longer room idle timeout — Idle rooms will now stay open for 24 hours to 7 days depending on supporter level (up from 1 hour)",
        ],
      },
      {
        heading: "🐛 Bug Fixes",
        items: [
          "Fixed multiplayer game saves from getting out of sync.",
          "Various styling improvements.",
        ],
      },
    ],
  },
];

const sectionStyle = {
  marginBottom: "16px",
};

const sectionHeadingStyle = {
  fontSize: "0.95rem",
  fontWeight: 600,
  color: "#e5e7eb",
  marginBottom: "8px",
  paddingBottom: "4px",
  borderBottom: "1px solid rgba(107, 114, 128, 0.4)",
};

const listStyle = {
  listStyle: "disc",
  paddingLeft: "20px",
  margin: 0,
};

const listItemStyle = {
  marginBottom: "6px",
  fontSize: "0.875rem",
  color: "#d1d5db",
  lineHeight: "1.5",
};

const mediaStyle = {
  display: "block",
  width: "100%",
  borderRadius: "6px",
  border: "1px solid rgba(107, 114, 128, 0.6)",
  marginBottom: "16px",
  backgroundColor: "#111827",
};

// A looping, silent clip, for a whole release (release.media) or one section
// (section.media). mp4: an H.264 copy, for browsers that can't play WebM
// (older iPhones). portrait: a phone-shaped clip, kept to a readable height and
// centred rather than stretched to the modal's width.
const portraitMediaStyle = {
  ...mediaStyle,
  width: "auto",
  maxWidth: "100%",
  maxHeight: "min(440px, 60vh)",
  marginLeft: "auto",
  marginRight: "auto",
};

const WhatsNewMedia = ({ media }) => (
  <video
    autoPlay
    loop
    muted
    playsInline
    aria-label={media.ariaLabel}
    style={media.portrait ? portraitMediaStyle : mediaStyle}
  >
    <source src={media.src} type={media.type} />
    {media.mp4 && <source src={media.mp4} type="video/mp4" />}
  </video>
);

const releaseStyle = {
  paddingBottom: "18px",
  marginBottom: "18px",
  borderBottom: "1px solid rgba(107, 114, 128, 0.35)",
};

export const WhatsNewModal = ({ isOpen, closeModal, user }) => {
  const authOptions = useAuthOptions();
  const [showPatreon, setShowPatreon] = useState(false);
  const isSupporter = user?.supporter_level;
  const dismissedVersion = user?.whats_new_dismissed || 0;
  const visibleReleases = releases.filter(
    (release) => release.whatsNewVersion > dismissedVersion
  );

  const handleDismiss = async () => {
    closeModal();
    if (user?.id) {
      await Axios.post(
        "/be/api/v1/profile/update_whats_new_dismissed",
        { version: WHATS_NEW_VERSION },
        authOptions
      );
      user.setData({
        user_profile: {
          ...user,
          whats_new_dismissed: WHATS_NEW_VERSION,
        },
      });
    }
  };

  return (
    <ReactModal
      closeTimeoutMS={200}
      isOpen={isOpen}
      onRequestClose={handleDismiss}
      contentLabel="What's New"
      overlayClassName="fixed inset-0 bg-black-50 z-50 overflow-y-scroll"
      className="insert-auto text-white bg-gray-700 border border-gray-600 mx-auto my-12 rounded-lg outline-none"
      style={{
        overlay: {},
        content: {
          width: "600px",
          maxWidth: "calc(100vw - 16px)",
        },
      }}
    >
      {/* Header */}
      <div style={{ padding: "20px 24px 12px 24px", borderBottom: "1px solid #374151" }}>
        <h1 style={{ margin: 0, fontSize: "1.25rem", fontWeight: 600, letterSpacing: "-0.01em" }}>
          What's New
        </h1>
      </div>

      {/* Body */}
      <div style={{ padding: "16px 24px 20px 24px" }}>
        {visibleReleases.map((release, ri) => (
          <div
            key={release.version}
            style={ri === visibleReleases.length - 1 ? undefined : releaseStyle}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: "12px", marginBottom: "16px" }}>
              <span style={{ fontSize: "1.05rem", fontWeight: 600 }}>{release.title}</span>
              <span style={{ fontSize: "0.75rem", color: "#9ca3af" }}>{release.date}</span>
            </div>

            {release.media && <WhatsNewMedia media={release.media}/>}

            {release.sections.map((section, si) => (
              <div key={si} style={sectionStyle}>
                <div style={sectionHeadingStyle}>
                  {section.heading}
                  {section.subscriberOnly && !isSupporter && (
                    <span
                      onClick={() => setShowPatreon(true)}
                      style={{ marginLeft: "8px", fontSize: "0.8rem", color: "#60a5fa", cursor: "pointer" }}
                    >
                      Support now
                    </span>
                  )}
                </div>
                {section.media && <WhatsNewMedia media={section.media}/>}
                <ul style={listStyle}>
                  {section.items.map((item, ii) => (
                    <li key={ii} style={listItemStyle}>{item}</li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        ))}

        <Button isPrimary onClick={handleDismiss} className="mt-2">
          Got it
        </Button>
      </div>
      <PatreonModal isOpen={showPatreon} closeModal={() => setShowPatreon(false)} />
    </ReactModal>
  );
};
