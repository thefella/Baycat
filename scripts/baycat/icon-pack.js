// ==UserScript==
// @name           Baycat Icon Pack
// @description    Single source of truth for selectable workspace icons.
//                 v0.2.1: full 60-icon Tabler set, served from
//                 chrome://userChrome/content/baycat/icons/ (install
//                 script copies repo img/icons into the profile resources
//                 folder). Icons use context-stroke (rewritten by the
//                 installer) so they adapt to the theme. A workspace with
//                 no icon or an unknown id falls back to the default
//                 favicon.
// @author         Conor
// @license        MPL-2.0
// @include        main
// @version        0.2.1
// ==/UserScript==

(() => {
  "use strict";
  if (window.BaycatIconPack) return;

  const BASE = "chrome://userChrome/content/baycat/icons/";
  const url = file => BASE + file;

  const REGISTRY = [
    // Travel & transport
    { id: "travel-plane",    label: "Travel (flight)",  url: url("plane.svg") },
    { id: "travel-tilt",     label: "Travel (landing)", url: url("plane-tilt.svg") },
    { id: "travel-map",      label: "Travel (map)",     url: url("map.svg") },
    { id: "travel-pin",      label: "Travel (pin)",     url: url("map-pin.svg") },
    { id: "travel-world",    label: "Travel (world)",   url: url("world-map.svg") },
    { id: "travel-location", label: "Places",           url: url("location.svg") },
    { id: "travel-road",     label: "Road trips",       url: url("truck.svg") },
    { id: "travel-car",      label: "Driving",          url: url("car.svg") },
    { id: "travel-walk",     label: "Walking",          url: url("walk.svg") },
    { id: "travel-pack",     label: "Backpacking",      url: url("backpack.svg") },
    // Work & finance
    { id: "work-briefcase",  label: "Work",             url: url("briefcase-2.svg") },
    { id: "money-coin",      label: "Money",            url: url("cash-coin.svg") },
    { id: "money-bag",       label: "Cash",             url: url("moneybag.svg") },
    { id: "money-bank",      label: "Banking",          url: url("building-bank.svg") },
    { id: "money-report",    label: "Finance",          url: url("report-money.svg") },
    { id: "money-chart",     label: "Markets",          url: url("chart-bar.svg") },
    // Development & tech
    { id: "dev-code",        label: "Development",      url: url("code.svg") },
    { id: "dev-database",     label: "Data",             url: url("database.svg") },
    { id: "dev-server",      label: "Infrastructure",   url: url("server-2.svg") },
    { id: "dev-network",     label: "Networking",        url: url("network.svg") },
    { id: "dev-desktop",     label: "Computing",         url: url("device-desktop.svg") },
    { id: "dev-laptop",      label: "Laptop",            url: url("device-laptop.svg") },
    { id: "dev-workstation", label: "Workstation",       url: url("device-workstation.svg") },
    { id: "dev-mobile",      label: "Mobile",            url: url("device-mobile.svg") },
    { id: "dev-tv",          label: "TV",                url: url("device-tv.svg") },
    { id: "dev-security",    label: "Security",          url: url("shield-lock.svg") },
    { id: "dev-key",         label: "Keys",              url: url("key.svg") },
    // Communication
    { id: "comms-mail",      label: "Mail",              url: url("mail.svg") },
    { id: "comms-chat",      label: "Chat",              url: url("message-2.svg") },
    { id: "comms-bookmark",  label: "Bookmarks",         url: url("bookmark.svg") },
    // Media & creative
    { id: "media-music",     label: "Music",             url: url("music.svg") },
    { id: "media-video",     label: "Video",             url: url("video.svg") },
    { id: "media-movie",     label: "Film",              url: url("movie.svg") },
    { id: "media-photo",     label: "Photos",            url: url("photo.svg") },
    { id: "media-camera",    label: "Photography",       url: url("camera.svg") },
    { id: "media-aspect",    label: "Media",             url: url("aspect-ratio.svg") },
    { id: "media-pencil",    label: "Writing",           url: url("pencil.svg") },
    // Reading & research
    { id: "read-book",       label: "Reading",           url: url("book.svg") },
    { id: "read-books",      label: "Library",           url: url("books.svg") },
    { id: "read-article",    label: "Articles",          url: url("article.svg") },
    { id: "read-file",       label: "Documents",         url: url("file-text.svg") },
    { id: "read-notes",      label: "Notes",             url: url("notes.svg") },
    { id: "read-note",       label: "Journal",           url: url("note.svg") },
    { id: "read-clipboard",  label: "Research",          url: url("clipboard.svg") },
    { id: "read-stack",      label: "Stacks",            url: url("stack-2.svg") },
    // Shopping & household
    { id: "shop-bag",        label: "Shopping",          url: url("shopping-bag.svg") },
    { id: "shop-cart",       label: "Orders",            url: url("shopping-cart.svg") },
    { id: "shop-tag",        label: "Deals",             url: url("tag.svg") },
    { id: "home-sofa",       label: "Living",            url: url("sofa.svg") },
    { id: "home-kitchen",    label: "Cooking",           url: url("tools-kitchen-3.svg") },
    { id: "home-folders",    label: "Files",             url: url("folders.svg") },
    { id: "identity-badge",  label: "Identity",          url: url("badge.svg") },
    // Games & leisure
    { id: "game-pad",        label: "Gaming",            url: url("device-gamepad-2.svg") },
    { id: "leisure-mug",     label: "Coffee",            url: url("mug.svg") },
    // Nature & wellbeing
    { id: "nature-planet",   label: "Space",             url: url("planet.svg") },
    { id: "nature-cloud",    label: "Weather",           url: url("cloud.svg") },
    { id: "nature-heart",    label: "Wellbeing",         url: url("heart.svg") },
    { id: "nature-wheat",    label: "Farming",          url: url("wheat.svg") },
    { id: "nature-seed",     label: "Garden",            url: url("seedling.svg") },
    { id: "nature-dog",      label: "Pets",              url: url("dog.svg") },
  ];

  const DEFAULT_URL = "chrome://global/skin/icons/defaultFavicon.svg";

  const byId = id => REGISTRY.find(i => i.id === id) || null;

  window.BaycatIconPack = {
    all: () => REGISTRY.map(i => ({ ...i })),
    byId,
    urlFor(ws) {
      if (ws && ws.icon) {
        const hit = byId(ws.icon);
        if (hit) return hit.url;
      }
      return DEFAULT_URL;
    },
    DEFAULT_URL,
  };

  console.log("[Baycat][IconPack]",
    "Ready.", REGISTRY.length, "bundled icons.");
})();
