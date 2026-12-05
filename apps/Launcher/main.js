/* Clean Home - a Tizen TV launcher.
 *
 * Public APIs only: getAppsInfo to list, tizen.application.launch to open, and
 * the native Settings / Samsung Home apps for hand-off. No vconf, no Home
 * reassignment, no root.
 *
 * The dock is chosen by the viewer (Edit Home in the top-right controls), not
 * guessed from a hard-coded list. Known brands use bundled marks because the
 * iconPath from the TV is not always the icon the TV itself shows.
 */
(function () {
  "use strict";

  var SELF = "tvunlock02.Launcher";
  var SETTINGS_APP = "com.samsung.tv.coba.setting";
  var SAMSUNG_HOME = "com.samsung.tv.csfs";
  var NETWORK_SETTINGS = "org.tizen.NetworkSetting-Tizen";
  var SOURCE_APP = "com.samsung.tv.coba.source";
  var LIVETV_APP = "com.samsung.tv.coba.livetv";
  var VIEWER_APP = "org.tizen.tv-viewer";
  var STORE_KEY = "cleanhome.v2";
  var MAX_DOCK = 9;
  var ROW_H = 158;
  var GRID_PAD_TOP = 14;
  var NETWORK_POLL_MS = 15000;
  var FETCH_TIMEOUT_MS = 15000;
  var VIDEO_SOURCE_TIMEOUT_MS = 5000;

  var INTERNAL_IDS = [
    "adplatform.ADPlayer", "WykOS4t4F0.cmsWebApp", "25emanual3.emanual",
    "ZODRT12q2l.WebAccountExtension", "ByJlgt0XeD.CastSettingsApp",
    "tv6pbVMQFF.PrivacyChoices", "com.samsung.tv.cobalt-yt"
  ];

  var DEMO_APPS = [
    { id: "org.tizen.netflix-app", name: "Netflix", iconPath: "icons/apps/netflix.png" },
    { id: "org.tizen.primevideo", name: "Prime Video" },
    { id: "9Ur5IzDKqV.TizenYouTube", name: "YouTube" },
    { id: "kIciSQlYEM.plex", name: "Plex", iconPath: "icons/apps/plex.png" },
    { id: "rJeHak5zRg.Spotify", name: "Spotify", iconPath: "icons/apps/spotify.png" },
    { id: "com.samsung.tv.aria-video", name: "Apple TV" },
    { id: "CXNLCPYe82.dstvnow", name: "DStv Stream", iconPath: "icons/apps/dstv.png" },
    { id: "org.tizen.browser", name: "Internet", iconPath: "icons/apps/internet.png" },
    { id: "com.samsung.tv.coba.livetv", name: "LiveTV" }
  ];

  /* The dock the viewer asked for. Ids first, names as a fallback. */
  var DEFAULT_IDS = [
    "org.tizen.netflix-app", "org.tizen.primevideo", "9Ur5IzDKqV.TizenYouTube",
    "kIciSQlYEM.plex", "com.samsung.tv.gallery", "rJeHak5zRg.Spotify"
  ];
  var DEFAULT_NAMES = [
    "Netflix", "Prime Video", "YouTube", "Plex", "Gallery", "Spotify"
  ];

  var BRANDS = [
    { match: "netflix", icon: "icons/netflix.svg", color: "#E50914" },
    { match: "youtube", icon: "icons/youtube-card.svg", color: "#FF0000", card: true },
    { match: "spotify", icon: "icons/spotify.svg", color: "#1DB954" },
    { match: "plex", icon: "icons/plex.svg", color: "#E5A00D" },
    { match: "apple tv", icon: "icons/appletv.svg", color: "#FFFFFF", dark: true },
    { match: "prime video", icon: "icons/primevideo-card.svg", color: "#00A8E1", card: true },
    { match: "dstv", icon: "icons/dstv.png", color: "#00A8E1" },
    { match: "disney", letter: "D+", color: "#6C8CFF" }
  ];

  /* Theme presets, after cleanyourtv's theme folders. */
  var THEMES = [
    { id: "obsidian", name: "Obsidian", aurora: false, columns: 5 },
    { id: "aurora", name: "Aurora", aurora: true, columns: 5 },
    { id: "six", name: "Six columns", aurora: false, columns: 6 }
  ];

  var state = {
    view: "home",
    editing: false,
    titleKey: "",
    titleIndex: -1,
    focusedTile: null,
    wallOpen: false,
    wallIndex: 1,
    controlsOpen: false,
    controlsIndex: 0,
    familyCarousel: false,
    reordering: false,
    reorderOriginal: null,
    holdTimer: null,
    holdFired: false,
    suppressActivate: false,
    okDown: false,
    modalAction: null,
    columns: 5,
    zone: "dock",
    dockIndex: 0,
    utilIndex: 0,
    network: "",
    wifiSsid: "",
    wifiStatus: "",
    videoSources: null,
    videoSourcesState: "idle",
    gridIndex: 0,
    apps: [],
    dock: [],
    grid: [],
    fetching: false,
    loading: false
  };

  var el = {
    stage: document.getElementById("stage"),
    wallpaper: document.getElementById("wallpaper"),
    wallpaperDim: document.getElementById("wallpaper-dim"),
    wallpaperStill: document.getElementById("wallpaper-still"),
    wallpaperStillNext: document.getElementById("wallpaper-still-next"),
    time: document.getElementById("time"),
    date: document.getElementById("date"),
    controls: document.getElementById("controls"),
    controlsList: document.getElementById("controls-list"),
    utils: document.getElementById("utils"),
    eyebrowStack: document.getElementById("eyebrow-stack"),
    titleStack: document.getElementById("title-stack"),
    subStack: document.getElementById("sub-stack"),
    dock: document.getElementById("dock"),
    dockPlate: document.getElementById("dock-plate"),
    gridPlate: document.getElementById("grid-plate"),
    gridViewport: document.getElementById("grid-viewport"),
    grid: document.getElementById("grid"),
    gridHead: document.getElementById("grid-head"),
    gridHeadTitle: document.getElementById("grid-head-title"),
    gridHeadSub: document.getElementById("grid-head-sub"),
    empty: document.getElementById("empty"),
    emptyText: document.getElementById("empty-text"),
    emptyHint: document.getElementById("empty-hint"),
    toast: document.getElementById("toast"),
    wallpicker: document.getElementById("wallpicker"),
    wallgrid: document.getElementById("wallgrid"),
    greeting: document.getElementById("greeting")
  };

  // Wallpapers come from wallpapers.json, which the build generates from the
  // files actually present. The source tree ships no third-party art.
  var WALLPAPERS = [{ id: "off", name: "Off" }];
  var wallpaperIndex = 0;
  var stillActive = 0;
  var stillLoadToken = 0;
  var familyCarouselTimer = null;
  var FAMILY_CAROUSEL_MS = 45000;
  function isStillWallpaper(wp) {
    return !!(wp && (wp.still || /\.(?:jpe?g|png)$/i.test(wp.file || "")));
  }
  function isFamilyWallpaper(wp) {
    return !!(wp && (wp.category === "family" || /^family-/.test(wp.id || "")));
  }
  function familyWallpaperIndexes() {
    var indexes = [];
    for (var i = 0; i < WALLPAPERS.length; i++) {
      if (isFamilyWallpaper(WALLPAPERS[i])) indexes.push(i);
    }
    return indexes;
  }
  function stopFamilyCarousel() {
    if (familyCarouselTimer) { clearTimeout(familyCarouselTimer); familyCarouselTimer = null; }
    state.familyCarousel = false;
    try { localStorage.setItem("family-carousel", "0"); } catch (e) {}
  }
  function scheduleFamilyCarousel() {
    if (familyCarouselTimer) clearTimeout(familyCarouselTimer);
    if (!state.familyCarousel) return;
    familyCarouselTimer = setTimeout(function () {
      familyCarouselTimer = null;
      advanceFamilyCarousel();
    }, FAMILY_CAROUSEL_MS);
  }
  function advanceFamilyCarousel() {
    var indexes = familyWallpaperIndexes();
    if (!state.familyCarousel || !indexes.length) return;
    var p = indexes.indexOf(wallpaperIndex);
    var next = indexes[(p < 0 ? 0 : p + 1) % indexes.length];
    setWallpaper(next, { fromCarousel: true, silent: true });
    scheduleFamilyCarousel();
  }
  function showStill(src, transition) {
    if (!el.wallpaperStill || !el.wallpaperStillNext) return;
    var current = stillActive ? el.wallpaperStillNext : el.wallpaperStill;
    var incoming = stillActive ? el.wallpaperStill : el.wallpaperStillNext;
    var token = ++stillLoadToken;
    incoming.onerror = function () {
      if (token === stillLoadToken) incoming.classList.remove("on");
    };
    incoming.onload = function () {
      if (token !== stillLoadToken) return;
      if (!transition || !current.classList.contains("on")) {
        current.classList.remove("on");
        stillActive = stillActive ? 0 : 1;
        return;
      }
      setTimeout(function () {
        if (token === stillLoadToken) {
          current.classList.remove("on");
          stillActive = stillActive ? 0 : 1;
        }
      }, 1900);
    };
    incoming.src = src;
    if (!transition || !current.classList.contains("on")) incoming.classList.add("on");
  }
  function playWallpaper() {
    try {
      var p = el.wallpaper.play();
      if (p && p.catch) p.catch(function () {});
    } catch (e) { /* older Tizen engines may return undefined */ }
  }

  function setWallpaper(i, options) {
    options = options || {};
    wallpaperIndex = (i + WALLPAPERS.length) % WALLPAPERS.length;
    var wp = WALLPAPERS[wallpaperIndex];
    var still = isStillWallpaper(wp);
    // Only an explicit viewer choice clears the carousel preference. Silent
    // restores at boot must not erase it before restoreFamilyCarousel() runs.
    if (!isFamilyWallpaper(wp) && !options.fromCarousel && !options.silent) {
      stopFamilyCarousel();
    }
    if (el.wallpaperStill) {
      if (still) {
        showStill(wp.file || wp.thumb, !!options.fromCarousel || isFamilyWallpaper(wp));
      } else {
        el.wallpaperStill.removeAttribute("src");
        el.wallpaperStillNext.removeAttribute("src");
        el.wallpaperStill.classList.remove("on");
        el.wallpaperStillNext.classList.remove("on");
      }
    }
    if (wp.file && !still) {
      var poster = safeLocalAsset(wp.thumb);
      if (poster) el.wallpaper.setAttribute("poster", poster);
      else el.wallpaper.removeAttribute("poster");
      // If a probed file disappears before playback, show its poster instead
      // of leaving a black or half-loaded video element.
      el.wallpaper.onerror = function () {
        var fallback = safeLocalAsset(wp.thumb);
        if (fallback) showStill(fallback, false);
      };
      el.wallpaper.src = wp.file;
      el.wallpaper.classList.add("on");
      el.wallpaperDim.classList.add("on");
      playWallpaper();
    } else {
      el.wallpaper.onerror = null;
      el.wallpaper.removeAttribute("poster");
      el.wallpaper.classList.remove("on");
      if (!still) el.wallpaperDim.classList.remove("on");
      el.wallpaper.pause();
      el.wallpaper.removeAttribute("src");
      // Detaching the source is enough for a still wallpaper. A synchronous
      // video.load() here stalls the TV's main thread during OK/selection.
      if (!still) setTimeout(function () { try { el.wallpaper.load(); } catch (e) {} }, 0);
    }
    try { localStorage.setItem("tv-wallpaper", wp.id); } catch (e) {}
    if (isFamilyWallpaper(wp) && state.familyCarousel && !options.fromCarousel) scheduleFamilyCarousel();
    renderControls();
    if (!options.silent) toast("Wallpaper: " + wp.name);
  }
  function cycleWallpaper(dir) { setWallpaper(wallpaperIndex + (dir || 1)); }
  function applySavedWallpaper() {
    var id = "";
    try { id = localStorage.getItem("tv-wallpaper") || ""; } catch (e) {}
    if (!id) return false;
    for (var i = 0; i < WALLPAPERS.length; i++) {
      if (WALLPAPERS[i].id === id) { setWallpaper(i, { silent: true }); return true; }
    }
    return false;
  }
  function restoreFamilyCarousel() {
    var indexes = familyWallpaperIndexes();
    var enabled = false;
    try { enabled = localStorage.getItem("family-carousel") === "1"; } catch (e) {}
    if (!enabled || !indexes.length) return;
    state.familyCarousel = true;
    if (!isFamilyWallpaper(WALLPAPERS[wallpaperIndex])) {
      setWallpaper(indexes[0], { fromCarousel: true, silent: true });
    } else {
      scheduleFamilyCarousel();
    }
  }
  function probeImage(src) {
    return new Promise(function (resolve) {
      var img = new Image();
      img.onload = function () { resolve(true); };
      img.onerror = function () { resolve(false); };
      img.src = src;
    });
  }
  function probeVideo(src) {
    return new Promise(function (resolve) {
      var video = null;
      var done = false;
      function finish(ok) {
        if (done) return;
        done = true;
        if (video) {
          video.onloadedmetadata = null;
          video.onerror = null;
          try { video.removeAttribute("src"); video.load(); } catch (e) {}
        }
        resolve(ok);
      }
      try { video = document.createElement("video"); } catch (e) { resolve(true); return; }
      video.preload = "metadata";
      video.onloadedmetadata = function () { finish(true); };
      video.onerror = function () { finish(false); };
      // A slow or hung metadata read must not leave the picker empty forever.
      setTimeout(function () { finish(true); }, 4000);
      video.src = src;
    });
  }
  /* Probe the actual media file, not just a thumbnail, so a catalog entry
   * whose video/image is missing cannot render as a selectable black tile. */
  function availableWallpapers(list, done) {
    var checks = list.map(function (wp) {
      if (!wp.file) return Promise.resolve(true);
      var media = safeLocalAsset(wp.file);
      if (!media) return Promise.resolve(false);
      return isStillWallpaper(wp) ? probeImage(media) : probeVideo(media);
    });
    Promise.all(checks).then(function (flags) {
      done(list.filter(function (_, i) { return flags[i]; }));
    }).catch(function () { done(list); });
  }

  function mergeCatalog(list) {
    if (!Array.isArray(list) || !list.length) return WALLPAPERS;
    var off = WALLPAPERS.filter(function (w) { return !w.file; });
    var known = {}; WALLPAPERS.forEach(function (w) { known[w.id] = true; });
    var extra = list.filter(function (w) {
      return w && w.id && safeLocalAsset(w.file) && !known[w.id];
    }).map(function (w) {
      return {
        id: String(w.id),
        name: String(w.name || w.id),
        file: safeLocalAsset(w.file),
        thumb: safeLocalAsset(w.thumb),
        category: w.category,
        still: !!w.still
      };
    });
    if (!extra.length) return WALLPAPERS;
    return off.concat(WALLPAPERS.filter(function (w) { return w.file; }), extra);
  }

  function applyCatalog(list, done) {
    availableWallpapers(mergeCatalog(list), function (filtered) {
      WALLPAPERS = filtered.length
        ? filtered
        : WALLPAPERS.filter(function (w) { return !w.file; });
      if (state.wallOpen) renderWallPicker();
      done();
    });
  }

  function loadWallpaperCatalog() {
    var settled = false;
    function settle() {
      if (settled) return;
      settled = true;
      // Apply the saved still/video first, then restore the carousel. Doing it
      // the other way round let the carousel overwrite tv-wallpaper with its
      // first family photo before the saved choice was read.
      if (!applySavedWallpaper()) {
        if (hasTizen()) {
          setWallpaper(0, { silent: true });
        } else {
          // Browser preview: start on one of the bundled wallpapers, not black.
          var pick = 1;
          for (var i = 0; i < WALLPAPERS.length; i++) {
            if (WALLPAPERS[i].id === "crimson-bonsai-minimalist") { pick = i; break; }
          }
          setWallpaper(pick, { silent: true });
        }
      }
      restoreFamilyCarousel();
    }
    // The build writes wallpapers.js beside wallpapers.json. Loading the
    // catalog as a script works under file:// (where fetch is not available);
    // the fetch path is only a browser-preview fallback.
    var inline = typeof window !== "undefined" ? window.CLEANHOME_WALLPAPERS : null;
    if (Array.isArray(inline) && inline.length) {
      applyCatalog(inline, settle);
      return;
    }
    if (typeof fetch !== "function") { settle(); return; }
    fetch("wallpapers.json", { cache: "no-store" }).then(function (r) { return r.json(); }).then(function (list) {
      if (!Array.isArray(list) || !list.length) { settle(); return; }
      applyCatalog(list, settle);
    }).catch(settle);
  }
  function wallpaperFocus() {
    var nodes = el.wallgrid.querySelectorAll(".wp-tile");
    for (var i = 0; i < nodes.length; i++) {
      nodes[i].className = nodes[i].className.replace(/\s*focus/g, "") + (i === state.wallIndex ? " focus" : "");
    }
    var node = nodes[state.wallIndex];
    if (node) {
      var g = el.wallgrid.getBoundingClientRect();
      var n = node.getBoundingClientRect();
      if (n.top < g.top) el.wallgrid.scrollTop += (n.top - g.top);
      else if (n.bottom > g.bottom) el.wallgrid.scrollTop += (n.bottom - g.bottom);
    }
  }
  function loadVisibleWallThumbs() {
    if (!el.wallgrid) return;
    var box = el.wallgrid.getBoundingClientRect();
    var imgs = el.wallgrid.querySelectorAll("img[data-src]");
    for (var i = 0; i < imgs.length; i++) {
      var rect = imgs[i].parentNode.getBoundingClientRect();
      if (rect.bottom >= box.top - 240 && rect.top <= box.bottom + 240) {
        imgs[i].src = imgs[i].getAttribute("data-src");
        imgs[i].removeAttribute("data-src");
      }
    }
  }
  function renderWallPicker() {
    el.wallgrid.innerHTML = "";
    WALLPAPERS.forEach(function (wp, i) {
      var t = document.createElement("div");
      t.className = "wp-tile" + (i === wallpaperIndex ? " sel" : "") + (wp.file ? "" : " off");
      var thumb = safeLocalAsset(wp.thumb);
      if (thumb) {
        var img = document.createElement("img");
        img.alt = "";
        img.setAttribute("data-src", thumb);
        img.setAttribute("loading", "lazy");
        img.setAttribute("decoding", "async");
        img.onerror = function () {
          img.removeAttribute("src");
          img.removeAttribute("data-src");
        };
        t.appendChild(img);
      } else if (!wp.file) {
        t.textContent = "Off";
      }
      var nm = document.createElement("div");
      nm.className = "wp-name";
      nm.textContent = wp.name;
      t.appendChild(nm);
      el.wallgrid.appendChild(t);
    });
    wallpaperFocus();
    setTimeout(loadVisibleWallThumbs, 0);
  }
  function openWallPicker() {
    state.wallOpen = true;
    state.modalAction = null;
    state.wallIndex = wallpaperIndex;
    el.wallpicker.hidden = false;
    el.wallgrid.onscroll = loadVisibleWallThumbs;
    requestAnimationFrame(function () { el.wallpicker.classList.add("open"); });
    renderWallPicker();
  }
  function closeWallPicker() {
    state.wallOpen = false;
    state.modalAction = null;
    el.wallpicker.classList.remove("open");
    setTimeout(function () { if (!state.wallOpen) el.wallpicker.hidden = true; }, 340);
  }
  function wallMove(d) {
    state.wallIndex = Math.max(0, Math.min(WALLPAPERS.length - 1, state.wallIndex + d));
    wallpaperFocus();
  }
  function wallActivate() {
    setWallpaper(state.wallIndex);
    closeWallPicker();
  }

  var utils = [
    { key: "all", label: "All apps" },
    { key: "refresh", label: "Refresh" },
    { key: "edit", label: "Edit Home" },
    { key: "store", label: "App Store" },
    { key: "wall", label: "Wallpaper" },
    { key: "controls", label: "Settings" }
  ];

  var CONTROLS = [
    { key: "tv", label: "TV", sub: "Tuner", icon: "icons/tv.svg" },
    { key: "hdmi1", label: "HDMI 1", icon: "icons/hdmi.svg" },
    { key: "hdmi2", label: "HDMI 2", icon: "icons/hdmi.svg" },
    { key: "hdmi3", label: "HDMI 3", icon: "icons/hdmi.svg" },
    { key: "hdmi4", label: "HDMI 4", icon: "icons/hdmi.svg" },
    { key: "ambient", label: "Ambient", icon: "icons/ambient.svg" },
    { key: "wifi", label: "Wi-Fi", icon: "icons/wifi-on.svg" },
    { key: "settings", label: "TV settings", icon: "icons/gear.svg" },
    { key: "theme", label: "Theme", icon: "icons/theme.svg" },
    { key: "family-carousel", label: "Family carousel", icon: "icons/theme.svg" },
    { key: "home", label: "Samsung Home", icon: "icons/home.svg" }
  ];
  function videoSourceLists() {
    return state.videoSources || { connected: [], disconnected: [] };
  }
  function hdmiEntry(port) {
    var lists = videoSourceLists();
    var wanted = String(port);
    var i;
    for (i = 0; i < (lists.connected || []).length; i++) {
      var on = lists.connected[i] || {};
      if (String(on.type || "").toUpperCase() === "HDMI" &&
          String(on.number) === wanted) return { source: on, connected: true };
    }
    for (i = 0; i < (lists.disconnected || []).length; i++) {
      var off = lists.disconnected[i] || {};
      if (String(off.type || "").toUpperCase() === "HDMI" &&
          String(off.number) === wanted) return { source: off, connected: false };
    }
    return null;
  }
  function hdmiConnected(port) {
    var entry = hdmiEntry(port);
    return !!(entry && entry.connected);
  }
  function hdmiStatus(port) {
    if (state.videoSourcesState === "error") return "Unavailable";
    if (state.videoSourcesState !== "ready") return "Checking…";
    var entry = hdmiEntry(port);
    if (!entry) return "Unknown";
    return entry.connected ? "✓ Connected" : "Not connected";
  }
  function controlConnected(item) {
    if (item.key === "wifi") return state.network === "WIFI" && state.wifiStatus !== "OFF";
    if (item.key.indexOf("hdmi") === 0) return hdmiConnected(item.key.slice(4));
    return false;
  }
  function renderControls() {
    el.controlsList.innerHTML = "";
    CONTROLS.forEach(function (item, i) {
      var row = document.createElement("div");
      row.className = "ctrl-item" + (i === state.controlsIndex ? " focus" : "") +
        (controlConnected(item) ? " connected" : "");
      if (item.icon) {
        var ic = document.createElement("img");
        ic.className = "ctrl-icon";
        ic.alt = "";
        ic.src = item.icon;
        row.appendChild(ic);
      }
      var label = document.createElement("span");
      label.textContent = item.label;
      row.appendChild(label);
      var subText = item.sub || "";
      if (item.key.indexOf("hdmi") === 0) {
        subText = hdmiStatus(item.key.slice(4));
      } else if (item.key === "wifi") {
        subText = state.network === "WIFI" && state.wifiStatus !== "OFF" ? "✓ " + (state.wifiSsid || "Connected") :
          (state.network === "ETHERNET" ? "Ethernet" : "Not connected");
      }
      if (subText) {
        var sub = document.createElement("span");
        sub.className = "sub";
        sub.textContent = subText;
        row.appendChild(sub);
      }
      if (item.key === "family-carousel") {
        var status = document.createElement("span");
        status.className = "sub";
        status.textContent = state.familyCarousel ? "✓ On · 45 sec" : "Off";
        row.appendChild(status);
      }
      el.controlsList.appendChild(row);
    });
  }
  function openControls() {
    state.controlsOpen = true;
    state.modalAction = null;
    state.controlsIndex = 0;
    el.controls.hidden = false;
    readNetwork();
    renderControls();
  }
  function closeControls() {
    state.controlsOpen = false;
    state.modalAction = null;
    el.controls.hidden = true;
  }
  function controlsMove(d) {
    state.controlsIndex = Math.max(0, Math.min(CONTROLS.length - 1, state.controlsIndex + d));
    renderControls();
  }
  function controlsActivate() {
    var item = CONTROLS[state.controlsIndex];
    if (!item) return;
    if (item.key !== "family-carousel") closeControls();
    if (item.key === "tv") { launch({ id: LIVETV_APP, name: "TV" }); return; }
    if (item.key.indexOf("hdmi") === 0) { switchSource("HDMI" + item.key.slice(4)); return; }
    if (item.key === "ambient") { launch({ id: "org.tizen.ambientapp", name: "Ambient" }); return; }
    if (item.key === "wifi") { launch({ id: NETWORK_SETTINGS, name: "Wi-Fi" }); return; }
    if (item.key === "settings") { launch({ id: SETTINGS_APP, name: "TV settings" }); return; }
    if (item.key === "theme") { cycleTheme(); return; }
    if (item.key === "family-carousel") {
      var indexes = familyWallpaperIndexes();
      if (!indexes.length) { toast("No family photos installed"); return; }
      if (state.familyCarousel) {
        stopFamilyCarousel();
        renderControls();
        toast("Family carousel: off");
      } else {
        state.familyCarousel = true;
        try { localStorage.setItem("family-carousel", "1"); } catch (e) {}
        if (!isFamilyWallpaper(WALLPAPERS[wallpaperIndex])) setWallpaper(indexes[0], { fromCarousel: true, silent: true });
        scheduleFamilyCarousel();
        renderControls();
        toast("Family carousel: on · 45 sec");
      }
      return;
    }
    if (item.key === "home") { launch({ id: SAMSUNG_HOME, name: "Samsung Home" }); return; }
  }

  var store = loadStore();

  // ---------------------------------------------------------------- storage
  function loadStore() {
    try {
      var raw = localStorage.getItem(STORE_KEY);
      if (!raw) {
        return { dock: [], seeded: false, theme: "obsidian",
                 dockOrder: false, liveTvInDock: false };
      }
      var parsed = JSON.parse(raw);
      return {
        dock: Array.isArray(parsed.dock) ? parsed.dock : [],
        seeded: !!parsed.seeded || (Array.isArray(parsed.dock) && parsed.dock.length > 0),
        theme: typeof parsed.theme === "string" ? parsed.theme : "obsidian",
        dockOrder: !!parsed.dockOrder,
        liveTvInDock: !!parsed.liveTvInDock
      };
    } catch (e) {
      return { dock: [], seeded: false, theme: "obsidian",
               dockOrder: false, liveTvInDock: false };
    }
  }

  function saveStore() {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(store));
    } catch (e) { /* storage may be unavailable; the launcher still works */ }
  }

  // ---------------------------------------------------------------- helpers
  function hasTizen() {
    return !!(window.tizen && window.tizen.application);
  }

  /* Color keys are not delivered automatically on Tizen. Register the two we
   * use, and fail quietly on firmware that does not expose the API. */
  function registerKeys() {
    var api = window.tizen && window.tizen.tvinputdevice;
    if (!api) return;
    var wanted = ["ColorF0Red", "ColorF1Green"];
    try {
      var supported = null;
      if (api.getSupportedKeys) supported = api.getSupportedKeys();
      var keys = supported ? wanted.filter(function (name) {
        return supported.indexOf(name) >= 0;
      }) : wanted;
      if (!keys.length) return;
      if (api.registerKeyBatch) {
        api.registerKeyBatch(keys, function () {}, function () {});
      } else if (api.registerKey) {
        keys.forEach(function (name) {
          try { api.registerKey(name, function () {}, function () {}); } catch (e) {}
        });
      }
    } catch (e) { /* older firmware */ }
  }

  function two(n) { return n < 10 ? "0" + n : String(n); }

  function toast(message) {
    el.toast.textContent = message;
    el.toast.className = "toast show";
    clearTimeout(toast.timer);
    toast.timer = setTimeout(function () { el.toast.className = "toast"; }, 2200);
  }

  function labelFor(app) {
    if (app && app.id === LIVETV_APP) return "TV";
    return (app && app.name) || "";
  }

  function initial(name) {
    var cleaned = String(name || "?").replace(/^samsung\s+/i, "").trim();
    return cleaned.charAt(0).toUpperCase() || "?";
  }

  function brandFor(name) {
    var value = String(name || "").toLowerCase();
    for (var i = 0; i < BRANDS.length; i++) {
      if (value.indexOf(BRANDS[i].match) >= 0) return BRANDS[i];
    }
    return null;
  }

  function themeFor(id) {
    for (var i = 0; i < THEMES.length; i++) {
      if (THEMES[i].id === id) return THEMES[i];
    }
    return THEMES[0];
  }

  function applyTheme() {
    var theme = themeFor(store.theme);
    state.columns = theme.columns;
    el.stage.className = "stage" + (theme.aurora ? " aurora" : "");
    el.grid.style.gridTemplateColumns = "repeat(" + theme.columns + ", 190px)";
    // Columns changed: the sticky plates must be allowed to re-measure.
    if (el.dockPlate) el.dockPlate._tile = null;
    if (el.gridPlate) el.gridPlate._tile = null;
    saveStore();
  }

  function cycleTheme() {
    var index = 0;
    for (var i = 0; i < THEMES.length; i++) {
      if (THEMES[i].id === store.theme) index = i;
    }
    store.theme = THEMES[(index + 1) % THEMES.length].id;
    applyTheme();
    paintFocus();
    toast("Theme: " + themeFor(store.theme).name);
  }

  function greetingFor(hour) {
    if (hour < 12) return "Good morning";
    if (hour < 18) return "Good afternoon";
    return "Good evening";
  }

  // ---------------------------------------------------------------- data
  /* Names that must survive whatever their package id looks like. Samsung mixes
   * 10-character ids (9Ur5IzDKqV.TizenYouTube) with dotted ones
   * (org.tizen.netflix-app), so an id-shape rule alone silently drops Netflix. */
  var KNOWN_NAMES = [
    "netflix", "youtube", "prime video", "spotify", "disney", "apple tv",
    "plex", "hulu", "max", "twitch", "paramount", "britbox", "hayu",
    "showmax", "viu", "hotstar", "now", "sky"
  ];

  function isKnownBrand(name) {
    var value = String(name || "").toLowerCase();
    for (var i = 0; i < KNOWN_NAMES.length; i++) {
      if (value.indexOf(KNOWN_NAMES[i]) >= 0) return true;
    }
    return false;
  }

  function isConsumer(app) {
    if (!app || !app.id || !app.name) return false;
    if (app.id === SELF) return false;
    if (INTERNAL_IDS.indexOf(app.id) >= 0) return false;
    if (/-dummy$/.test(app.id)) return false;

    // The TV's own "show in the app list" flag is the best first filter.
    if (app.show === false || app.show === "false") return false;

    // Known brands always pass, whatever shape their id has.
    if (isKnownBrand(app.name)) return true;

    // Everything else needs a dotted id. Any segment length: org.tizen.foo and
    // com.samsung.tv.foo are real consumer apps too.
    if (!/^[A-Za-z0-9_]+(\.[A-Za-z0-9_-]+)+$/.test(app.id)) return false;
    if (/(?:service|worker|plugin|preview|promotion|launcher|test|sdk|daemon|factory|sample)/i
        .test(app.name)) return false;
    return true;
  }

  function findByExactName(apps, name) {
    var wanted = name.toLowerCase();
    for (var i = 0; i < apps.length; i++) {
      if (apps[i].name.toLowerCase() === wanted) return apps[i];
    }
    for (var j = 0; j < apps.length; j++) {
      if (apps[j].name.toLowerCase().indexOf(wanted) === 0) return apps[j];
    }
    return null;
  }

  /* Never on the dock, whatever the saved config says. e-Manual is the one that
   * keeps surfacing on this TV; add to this list rather than editing the dock. */
  var HOME_BLOCKLIST = ["emanual", "e-manual", "e manual"];

  function blockedOnHome(app) {
    var value = (String(app.name || "") + " " + String(app.id || "")).toLowerCase();
    for (var i = 0; i < HOME_BLOCKLIST.length; i++) {
      if (value.indexOf(HOME_BLOCKLIST[i]) >= 0) return true;
    }
    return false;
  }

  function resolveDock(apps, ids) {
    var byId = {};
    var visible = {};
    curatedApps(apps).forEach(function (app) {
      byId[app.id] = app;
      visible[app.id] = true;
    });
    var picked = [];
    (ids || []).forEach(function (id) {
      if (byId[id] && visible[id] && picked.indexOf(byId[id]) < 0 &&
          !blockedOnHome(byId[id])) picked.push(byId[id]);
    });
    return picked.slice(0, MAX_DOCK);
  }

  function findById(apps, id) {
    for (var i = 0; i < apps.length; i++) {
      if (apps[i].id === id) return apps[i];
    }
    return null;
  }

  function defaultDock(apps) {
    var visible = curatedApps(apps);
    var chosen = [];
    DEFAULT_IDS.forEach(function (id, index) {
      var hit = findById(visible, id) || findByExactName(visible, DEFAULT_NAMES[index]);
      if (hit && chosen.indexOf(hit) < 0) chosen.push(hit);
    });

    // Fill remaining slots only from the same curated set that Edit Home
    // shows. This keeps every dock tile removable. The gear is not a dock tile.
    visible.forEach(function (app) {
      if (chosen.length < MAX_DOCK && chosen.indexOf(app) < 0 &&
          app.id !== SETTINGS_APP && !blockedOnHome(app)) chosen.push(app);
    });
    return chosen.slice(0, MAX_DOCK);
  }

  // ---------------------------------------------------------------- render
  /* App metadata comes from the TV, so treat iconPath as untrusted. Only local
   * package-relative paths and the known Tizen app roots are allowed; a remote
   * URL, a traversal, or any other absolute path is dropped. */
  function hasTraversal(path) {
    return /(?:^|\/)\.\.(?:\/|$)/.test(path) || /%2e%2e/i.test(path);
  }
  var ICON_ROOTS = [
    "/opt/usr/apps/",
    "/opt/usr/home/owner/apps_rw/",
    "/opt/usr/share/",
    "/opt/share/webappservice/apps_icon/",
    "/home/owner/apps_rw/"
  ];
  function underIconRoot(path) {
    var local = path.replace(/^file:\/\//i, "");
    for (var i = 0; i < ICON_ROOTS.length; i++) {
      if (local.indexOf(ICON_ROOTS[i]) === 0) return true;
    }
    return false;
  }
  function safeIconPath(value) {
    var path = String(value || "").trim();
    if (!path || path.length > 512) return "";
    if (/[\u0000-\u001f\\]/.test(path)) return "";
    if (/^(?:https?|data|javascript|blob|ftp):/i.test(path)) return "";
    if (path.indexOf("//") === 0) return "";
    if (hasTraversal(path)) return "";
    if (path.charAt(0) === "/" || /^file:\/\//i.test(path)) {
      return underIconRoot(path) ? path : "";
    }
    if (/^[a-z0-9._-]+(?:\/[a-z0-9._-]+)*$/i.test(path)) return path;
    return "";
  }

  /* Wallpaper entries are local package assets; reject any scheme, absolute
   * path, or traversal so an edited catalog cannot reach outside the package. */
  function safeLocalAsset(value) {
    var path = String(value || "").trim();
    if (!path || path.length > 512) return "";
    if (/[\u0000-\u001f\\]/.test(path)) return "";
    if (/^[a-z][a-z0-9+.-]*:/i.test(path)) return "";
    if (path.indexOf("//") === 0) return "";
    if (path.charAt(0) === "/") return "";
    if (hasTraversal(path)) return "";
    return path;
  }

  function tile(app, index) {
    var node = document.createElement("div");
    node.className = "tile";
    node.setAttribute("data-index", index);

    var brand = brandFor(app.name);
    var iconSrc = safeIconPath(app.iconPath);
    if (brand && brand.dark) node.className += " dark";

    if (app.id === LIVETV_APP) {
      node.className += " dark";
      var tv = document.createElement("img");
      tv.className = "brand";
      tv.alt = "";
      tv.src = "icons/tv.svg";
      node.appendChild(tv);
    } else if (app.id === SETTINGS_APP) {
      node.className += " dark";
      var gear = document.createElement("img");
      gear.className = "brand";
      gear.alt = "";
      gear.src = "icons/gear.svg";
      node.appendChild(gear);
    } else if (brand && brand.card) {
      // A brand whose TV icon is a generic placeholder (YouTube on this firmware).
      var card = document.createElement("img");
      card.className = "brandcard";
      card.alt = "";
      card.src = brand.icon;
      node.appendChild(card);
    } else if (iconSrc) {
      // The TV's own app card (Netflix wordmark, Prime blue card…)
      var img = document.createElement("img");
      img.className = "appicon";
      img.alt = "";
      img.onerror = function () {
        if (img.parentNode === node) node.removeChild(img);
        if (brand && brand.icon) {
          var logo = document.createElement("img");
          logo.className = "brand";
          logo.alt = "";
          logo.src = brand.icon;
          node.appendChild(logo);
        } else {
          var mark = document.createElement("div");
          mark.className = "mark";
          mark.textContent = initial(app.name);
          node.appendChild(mark);
        }
      };
      img.src = iconSrc;
      node.appendChild(img);
    } else if (brand && brand.icon) {
      var logo = document.createElement("img");
      logo.className = "brand";
      logo.alt = "";
      logo.src = brand.icon;
      node.appendChild(logo);
    } else if (brand && brand.letter) {
      var colored = document.createElement("div");
      colored.className = "mark";
      colored.style.color = brand.color;
      colored.textContent = brand.letter;
      node.appendChild(colored);
    } else {
      var mark = document.createElement("div");
      mark.className = "mark";
      mark.textContent = initial(app.name);
      node.appendChild(mark);
    }

    var label = document.createElement("div");
    label.className = "name";
    label.textContent = labelFor(app);
    node.appendChild(label);

    if (store.dock.indexOf(app.id) >= 0) node.className += " on-home";
    return node;
  }

  function renderUtils() {
    el.utils.innerHTML = "";
    el.utils._chipIndex = -1;
    utils.forEach(function (util, index) {
      var node = document.createElement("div");
      node.className = "util";
      node.setAttribute("data-index", index);
      var chip = document.createElement("span");
      chip.className = "chip";
      node.appendChild(chip);
      if (util.key === "controls") {
        var gear = document.createElement("img");
        gear.className = "util-gear";
        gear.alt = "";
        gear.src = "icons/gear.svg";
        node.appendChild(gear);
      } else {
        var label = document.createElement("span");
        label.textContent = util.label;
        node.appendChild(label);
      }
      el.utils.appendChild(node);
    });
  }

  function readNetwork() {
    if (document.visibilityState && document.visibilityState !== "visible") return;
    if (!(window.tizen && window.tizen.systeminfo)) return;
    try {
      window.tizen.systeminfo.getPropertyValue("NETWORK", function (net) {
        state.network = (net && net.networkType) || "";
        if (state.controlsOpen) renderControls();
      }, function () { /* read-only probe; ignore */ });
      window.tizen.systeminfo.getPropertyValue("WIFI_NETWORK", function (wifi) {
        state.wifiStatus = (wifi && wifi.status) || "";
        state.wifiSsid = (wifi && (wifi.ssid || wifi.networkName || wifi.name)) || "";
        if (state.controlsOpen) renderControls();
      }, function () { /* no ssid */ });
      readVideoSources();
    } catch (e) { /* older firmware */ }
  }

  var videoSourceToken = 0;
  var videoSourceWaiters = [];
  var videoSourceReading = false;
  function readVideoSources(done) {
    if (done) videoSourceWaiters.push(done);
    if (videoSourceReading) return; // one read at a time
    videoSourceReading = true;
    var token = ++videoSourceToken;
    var settled = false;
    var timer = null;
    function finish() {
      if (settled) return;
      settled = true;
      videoSourceReading = false;
      if (timer) clearTimeout(timer);
      var waiters = videoSourceWaiters;
      videoSourceWaiters = [];
      waiters.forEach(function (fn) { fn(); });
    }
    if (!(window.tizen && window.tizen.systeminfo)) {
      state.videoSources = null;
      state.videoSourcesState = "error";
      finish();
      return;
    }
    // Keep the last good status on screen while a background refresh is in
    // flight; only a first read shows "Checking…".
    if (!state.videoSources) {
      state.videoSourcesState = "checking";
      if (state.controlsOpen) renderControls();
    }
    // A TV that never answers must not leave "Checking…" on screen forever.
    timer = setTimeout(function () {
      if (token !== videoSourceToken) return;
      state.videoSources = null;
      state.videoSourcesState = "error";
      if (state.controlsOpen) renderControls();
      finish();
    }, VIDEO_SOURCE_TIMEOUT_MS);
    try {
      window.tizen.systeminfo.getPropertyValue("VIDEOSOURCE", function (info) {
        if (settled || token !== videoSourceToken) return;
        state.videoSources = {
          connected: (info && info.connected) || [],
          disconnected: (info && info.disconnected) || []
        };
        state.videoSourcesState = "ready";
        if (state.controlsOpen) renderControls();
        finish();
      }, function () {
        if (settled || token !== videoSourceToken) return;
        state.videoSources = null;
        state.videoSourcesState = "error";
        if (state.controlsOpen) renderControls();
        finish();
      });
    } catch (e) {
      state.videoSources = null;
      state.videoSourcesState = "error";
      if (state.controlsOpen) renderControls();
      finish();
    }
  }

  function renderDock() {
    el.dock.innerHTML = "";
    el.dock.hidden = state.view === "grid" || !state.dock.length;
    state.dock.forEach(function (app, index) {
      el.dock.appendChild(tile(app, index));
    });
    el.dockPlate = document.createElement("div");
    el.dockPlate.className = "plate";
    el.dock.appendChild(el.dockPlate);
  }

  function renderGrid() {
    el.grid.innerHTML = "";
    el.grid.hidden = state.view !== "grid";
    state.grid.forEach(function (app, index) {
      el.grid.appendChild(tile(app, index));
    });
    el.gridPlate = document.createElement("div");
    el.gridPlate.className = "plate";
    el.grid.appendChild(el.gridPlate);
  }

  function movePlate(plate, tile) {
    if (!plate || plate._tile === tile) return;
    plate._tile = tile;
    if (!tile) { plate.style.opacity = "0"; return; }
    // Follow the focused tile's 8px lift exactly. The plate is the same size as
    // the tile, so a card that fills the tile hides it completely.
    plate.style.transform = "translate(" + tile.offsetLeft + "px," + (tile.offsetTop - 8) + "px)";
    plate.style.opacity = "1";
  }

  function showTitle(key, labels, index) {
    if (!el.titleStack) return;
    // The key includes the label text so a changed set of labels (dock
    // reorder, app list update) rebuilds the stack instead of reusing
    // stale title items.
    var signature = key + ":" + (labels || []).join("|");
    if (state.titleKey !== signature) {
      state.titleKey = signature;
      state.titleIndex = -1;
      el.titleStack.innerHTML = "";
      labels.forEach(function (label) {
        var node = document.createElement("div");
        node.className = "title-item";
        node.textContent = label;
        el.titleStack.appendChild(node);
      });
    }
    if (state.titleIndex === index) return;
    var items = el.titleStack.children;
    if (items[state.titleIndex]) items[state.titleIndex].style.opacity = "0";
    if (items[index]) items[index].style.opacity = "1";
    state.titleIndex = index;
  }

  function setStack(stack, key) {
    if (!stack || stack._key === key) return;
    stack._key = key;
    var items = stack.children;
    for (var i = 0; i < items.length; i++) {
      items[i].style.opacity = items[i].getAttribute("data-k") === key ? "1" : "0";
    }
  }

  function setFocusedTile(node) {
    if (state.focusedTile === node) return;
    if (state.focusedTile) {
      state.focusedTile.className = state.focusedTile.className.replace(/\s*focus/g, "");
    }
    if (node) node.className += " focus";
    state.focusedTile = node;
  }

  function setChips(container, index) {
    if (!container || container._chipIndex === index) return;
    var previous = container._chipIndex;
    container._chipIndex = index;
    var nodes = container.children;
    if (nodes[previous]) {
      var old = nodes[previous].querySelector(".chip");
      if (old) old.style.opacity = "0";
    }
    if (nodes[index]) {
      var next = nodes[index].querySelector(".chip");
      if (next) next.style.opacity = "1";
    }
  }

  function paintFocus() {
    if (state.view === "grid") {
      var gridNodes = el.grid.querySelectorAll(".tile");
      setFocusedTile(gridNodes[state.gridIndex]);
      movePlate(el.gridPlate, gridNodes[state.gridIndex]);
      movePlate(el.dockPlate, null);
      setChips(el.utils, -1);
      setStack(el.eyebrowStack, state.editing ? "edit" : "apps");
      showTitle("grid", state.grid.map(function (a) { return labelFor(a); }),
        state.gridIndex);
      setStack(el.subStack, state.editing ? "edit" : "apps");
      scrollGrid();
      return;
    }

    if (state.zone === "utils") {
      setFocusedTile(null);
      movePlate(el.dockPlate, null);
      movePlate(el.gridPlate, null);
      setChips(el.utils, state.utilIndex);
      setStack(el.eyebrowStack, "controls");
      showTitle("utils", utils.map(function (u) { return u.label; }), state.utilIndex);
      setStack(el.subStack, "control");
      return;
    }

    var dockNodes = el.dock.querySelectorAll(".tile");
    setFocusedTile(dockNodes[state.dockIndex]);
    movePlate(el.dockPlate, dockNodes[state.dockIndex]);
    movePlate(el.gridPlate, null);
    setChips(el.utils, -1);
    setStack(el.eyebrowStack, state.reordering ? "reorder" : "apps");
    showTitle("dock", state.dock.length
      ? state.dock.map(function (a) { return labelFor(a); })
      : ["No apps on Home"], state.dock.length ? state.dockIndex : 0);
    setStack(el.subStack, state.reordering ? "reorder" : "apps");
  }

  function scrollGrid() {
    var row = Math.floor(state.gridIndex / state.columns);
    var offset = Math.max(0, (row - 2) * ROW_H);
    var rows = Math.ceil(state.grid.length / state.columns);
    var contentHeight = rows * ROW_H + GRID_PAD_TOP;
    var viewport = (el.gridViewport && el.gridViewport.clientHeight) || 720;
    var maxOffset = Math.max(0, contentHeight - viewport);
    offset = Math.min(offset, maxOffset);
    el.grid.style.transform = offset ? "translateY(-" + offset + "px)" : "";
  }

  // ---------------------------------------------------------------- actions
  function launch(app, onError) {
    if (!app) return;
    if (!hasTizen()) {
      toast("Preview: would open " + app.name);
      return;
    }
    // Settings is a partial component that paints nothing on a plain launch;
    // the remote's Menu key (org.tizen.menu) is the real settings UI.
    var id = app.id === SETTINGS_APP ? "org.tizen.menu" : app.id;
    try {
      window.tizen.application.launch(id, function () { /* opened */ },
        function (err) {
          if (onError) { onError(err); return; }
          toast("Could not open " + app.name + ": " + (err && err.message ? err.message : "refused"));
        });
    } catch (e) {
      if (onError) { onError(e); return; }
      toast("Could not open " + app.name);
    }
  }

  function launchStore() {
    // The store's own deep-link handler reads Sub_Menu=main. A direct launch
    // can succeed without foregrounding an existing single-instance store, so
    // deliver the main app-control first. Direct ids are the last fallback.
    var coldIds = ["org.volt.apps", "com.samsung.tv.coba.apps", "com.samsung.tv.store"];
    var runningIds = ["com.samsung.tv.store", "org.volt.apps", "com.samsung.tv.coba.apps"];
    if (!hasTizen()) { toast("Preview: would open the App Store"); return; }

    function attempt(ids, i) {
      if (i >= ids.length) { toast("Could not open the App Store"); return; }
      try {
        window.tizen.application.launch(ids[i], function () { /* opened */ },
          function () { attempt(ids, i + 1); });
      } catch (e) {
        attempt(ids, i + 1);
      }
    }

    function direct() {
      try {
        if (window.tizen.application.getAppsContext) {
          window.tizen.application.getAppsContext(function (contexts) {
            for (var i = 0; i < (contexts || []).length; i++) {
              var appId = contexts[i] && contexts[i].appId;
              if (appId === "com.samsung.tv.store" || appId === "org.volt.apps") {
                attempt(runningIds, 0);
                return;
              }
            }
            attempt(coldIds, 0);
          }, function () { attempt(coldIds, 0); });
          return;
        }
      } catch (e) { /* fall through */ }
      attempt(coldIds, 0);
    }

    function control(operation, next) {
      try {
        if (window.tizen.application.launchAppControl &&
            window.tizen.ApplicationControl &&
            window.tizen.ApplicationControlData) {
          var data = [new window.tizen.ApplicationControlData("Sub_Menu", ["main"])];
          var appControl = new window.tizen.ApplicationControl(operation, null, null, null, data);
          window.tizen.application.launchAppControl(appControl, "com.samsung.tv.store",
            function () { /* store handled the main control */ }, next);
          return;
        }
      } catch (e) { /* try the next shape */ }
      next();
    }

    control("http://tizen.org/appcontrol/operation/view", function () {
      control("http://tizen.org/appcontrol/operation/default", direct);
    });
  }

  function toggleHome(app) {
    if (!app) return;
    if (blockedOnHome(app)) { toast("Not available for Home"); return; }
    var ids = store.dock.slice();
    var at = ids.indexOf(app.id);
    if (at >= 0) {
      ids.splice(at, 1);
      toast("Removed from Home");
    } else {
      if (ids.length >= MAX_DOCK) {
        toast("Home holds " + MAX_DOCK + " apps");
        return;
      }
      ids.push(app.id);
      toast("Added to Home");
    }
    store.dock = ids;
    store.seeded = true;
    saveStore();
    state.dock = resolveDock(state.apps, ids);
    renderDock();
    renderGrid();
    paintFocus();
  }

  function hdmiSourceFor(name) {
    var port = String(name).replace(/\D/g, "");
    var lists = videoSourceLists();
    var all = (lists.connected || []).concat(lists.disconnected || []);
    for (var i = 0; i < all.length; i++) {
      var source = all[i] || {};
      if (String(source.type || "").toUpperCase() === "HDMI" &&
          String(source.number) === port) return source;
    }
    return null;
  }

  /* Fallback for firmware without tvwindow, or when the source object is not
   * reported. This opens Samsung's Sources picker rather than pretending a
   * direct switch succeeded. */
  function openSources(name) {
    try {
      var data = [
        new window.tizen.ApplicationControlData("source", [name]),
        new window.tizen.ApplicationControlData("input", [name])
      ];
      var control = new window.tizen.ApplicationControl(
        "http://tizen.org/appcontrol/operation/default", null, null, null, data);
      window.tizen.application.launchAppControl(control, SOURCE_APP,
        function () { toast("Choose " + name + " in Sources"); },
        function () { launch({ id: SOURCE_APP, name: "Sources" }); });
    } catch (e) {
      launch({ id: SOURCE_APP, name: "Sources" });
    }
  }

  function switchSource(name) {
    if (!hasTizen()) { toast("Preview: switch to " + name); return; }
    var tvwindow = window.tizen.tvwindow;

    function attempt() {
      var source = hdmiSourceFor(name);
      if (!tvwindow || !tvwindow.setSource || !source) {
        openSources(name);
        return;
      }
      try {
        // Tizen's TVWindow API selects the source; Samsung's viewer app then
        // brings that input to the foreground. Both steps are verified on the
        // device checklist, with the Sources picker as the safe fallback.
        tvwindow.setSource(source, function () {
          launch({ id: VIEWER_APP, name: name }, function () {
            toast("Selected " + name + "; press Home to check the input");
          });
        }, function () {
          toast("Could not switch to " + name + "; opening Sources");
          openSources(name);
        }, "MAIN");
      } catch (e) {
        openSources(name);
      }
    }

    if (state.videoSourcesState === "ready") {
      attempt();
      return;
    }
    toast("Checking " + name + "…");
    readVideoSources(attempt);
  }

  function activate() {
    if (state.loading) return;
    if (state.view === "grid") {
      var app = state.grid[state.gridIndex];
      if (!state.grid.length) { refreshApps(); return; }
      if (state.editing) { toggleHome(app); return; }
      launch(app);
      return;
    }

    if (state.zone === "utils") {
      var util = utils[state.utilIndex];
      if (util.key === "all" || util.key === "edit") {
        if (!state.apps.length) { refreshApps(); return; }
        showGrid(util.key === "edit");
        return;
      }
      if (util.key === "refresh") { refreshApps(); return; }
      if (util.key === "store") { launchStore(); return; }
      if (util.key === "wall") { openWallPicker(); return; }
      if (util.key === "controls") { openControls(); return; }
      return;
    }
    if (!state.apps.length) { refreshApps(); return; }
    launch(state.dock[state.dockIndex]);
  }

  function showGrid(editing) {
    clearHold();
    state.modalAction = null;
    state.reordering = false;
    state.view = "grid";
    state.editing = !!editing;
    state.grid = visibleApps();
    state.gridIndex = 0;
    el.dock.hidden = true;
    el.grid.hidden = false;
    el.grid.style.transform = "";
    if (el.gridHead) {
      el.gridHead.hidden = false;
      if (el.gridHeadTitle) el.gridHeadTitle.textContent = editing ? "Edit Home" : "All apps";
      if (el.gridHeadSub) el.gridHeadSub.textContent = editing ? "OK adds or removes" : "Press OK to open";
    }
    el.stage.classList.add("grid-view");
    renderGrid();
    paintFocus();
  }

  function showHome() {
    clearHold();
    state.modalAction = null;
    state.view = "home";
    state.editing = false;
    state.zone = "dock";
    state.dockIndex = Math.min(state.dockIndex, Math.max(0, state.dock.length - 1));
    el.grid.hidden = true;
    el.dock.hidden = !state.dock.length;
    el.grid.style.transform = "";
    if (el.gridHead) el.gridHead.hidden = true;
    el.stage.classList.remove("grid-view");
    paintFocus();
  }

  function back() {
    if (state.view === "grid") { showHome(); return; }
    if (state.zone === "utils") { state.zone = "dock"; paintFocus(); return; }
    toast("Press the TV's Home button for Smart Hub");
  }

  // ---------------------------------------------------------------- keys
  function move(key) {
    if (state.loading) return;
    if (state.reordering) {
      if (key === 37 && state.dockIndex > 0) {
        var left = state.dock[state.dockIndex - 1];
        state.dock[state.dockIndex - 1] = state.dock[state.dockIndex];
        state.dock[state.dockIndex] = left;
        state.dockIndex--;
      } else if (key === 39 && state.dockIndex < state.dock.length - 1) {
        var right = state.dock[state.dockIndex + 1];
        state.dock[state.dockIndex + 1] = state.dock[state.dockIndex];
        state.dock[state.dockIndex] = right;
        state.dockIndex++;
      } else {
        return;
      }
      // Only commit the order in lockReorder(). Persisting on every move made
      // Back/cancel leave the moved order in storage for the next launch.
      renderDock();
      paintFocus();
      return;
    }

    if (state.view === "grid") {
      var i = state.gridIndex;
      var column = i % state.columns;
      if (key === 37 && column > 0) i = i - 1;
      if (key === 39 && column < state.columns - 1 && i + 1 < state.grid.length) i = i + 1;
      if (key === 38 && i < state.columns) { showHome(); return; }
      if (key === 38) i = Math.max(0, i - state.columns);
      if (key === 40) i = Math.min(state.grid.length - 1, i + state.columns);
      state.gridIndex = i;
      paintFocus();
      return;
    }

    if (state.zone === "utils") {
      if (key === 37) state.utilIndex = Math.max(0, state.utilIndex - 1);
      if (key === 39) state.utilIndex = Math.min(utils.length - 1, state.utilIndex + 1);
      if (key === 40) {
        state.zone = "dock";
      }
      if (key === 38) state.zone = "utils";
      paintFocus();
      return;
    }

    if (key === 37) state.dockIndex = Math.max(0, state.dockIndex - 1);
    if (key === 39) state.dockIndex = Math.min(Math.max(0, state.dock.length - 1), state.dockIndex + 1);
    if (key === 38) {
      state.zone = "utils"; state.utilIndex = 0;
    }
    if (key === 40) return;
    paintFocus();
  }

  function enterReorder() {
    if (state.reordering) return;
    state.reordering = true;
    state.reorderOriginal = store.dock.slice();
    paintFocus();
  }

  function lockReorder() {
    state.reordering = false;
    store.dock = state.dock.map(function (a) { return a.id; });
    saveStore();
    toast("Dock order saved");
    paintFocus();
  }

  function cancelReorder() {
    if (!state.reordering) return;
    clearHold();
    state.reordering = false;
    if (state.reorderOriginal) {
      store.dock = state.reorderOriginal.slice();
      state.dock = resolveDock(state.apps, store.dock);
      renderDock();
    }
    paintFocus();
  }

  /* A transport-independent "OK is down" latch. keyCode 13 activation is owned
   * by keyup, so it does not matter whether Tizen sets KeyboardEvent.repeat. */
  function beginOk() {
    if (state.okDown) return false;
    state.okDown = true;
    return true;
  }

  function endOk() {
    state.okDown = false;
  }

  function clearHold() {
    clearTimeout(state.holdTimer);
    state.holdTimer = null;
    state.holdFired = false;
  }

  function onKeyDown(event) {
    var key = event.keyCode;
    if (state.loading) {
      if (key === 13) event.preventDefault();
      return;
    }

    if (state.wallOpen) {
      if (key === 37) { wallMove(-1); event.preventDefault(); return; }
      if (key === 39) { wallMove(1); event.preventDefault(); return; }
      if (key === 38) { wallMove(-6); event.preventDefault(); return; }
      if (key === 40) { wallMove(6); event.preventDefault(); return; }
      if (key === 13) {
        event.preventDefault();
        // Only the first keydown of a physical press records the action.
        // Repeated keydowns are ignored, and the matching keyup performs it.
        if (beginOk()) state.modalAction = "wall";
        return;
      }
      if (key === 10009 || key === 27) {
        if (state.okDown) state.suppressActivate = true;
        state.modalAction = null;
        endOk();
        closeWallPicker();
        event.preventDefault();
        return;
      }
      event.preventDefault(); return;
    }

    if (state.controlsOpen) {
      if (key === 38) { controlsMove(-1); event.preventDefault(); return; }
      if (key === 40) { controlsMove(1); event.preventDefault(); return; }
      if (key === 13) {
        event.preventDefault();
        if (beginOk()) state.modalAction = "controls";
        return;
      }
      if (key === 10009 || key === 27) {
        if (state.okDown) state.suppressActivate = true;
        state.modalAction = null;
        endOk();
        closeControls();
        event.preventDefault();
        return;
      }
      event.preventDefault(); return;
    }

    if (key === 13) {
      event.preventDefault();
      var fresh = beginOk();
      if (state.reordering) {
        if (!fresh) return;
        state.suppressActivate = true;
        lockReorder();
        return;
      }
      if (!fresh) {
        // A held OK on the dock is the reorder gesture; repeats never lock.
        if (state.view === "home" && state.zone === "dock") enterReorder();
        return;
      }
      state.suppressActivate = false;
      clearHold();
      state.holdTimer = setTimeout(function () {
        if (state.view === "home" && state.zone === "dock") {
          state.holdFired = true;
          enterReorder();
        }
      }, 600);
      return;
    }

    if (key === 10009) {
      event.preventDefault();
      if (state.okDown) state.suppressActivate = true;
      state.modalAction = null;
      endOk();
      clearHold();
      if (state.reordering) cancelReorder(); else back();
      return;
    }

    if (key >= 37 && key <= 40) { move(key); event.preventDefault(); }
  }

  function onKeyUp(event) {
    if (event.keyCode !== 13) return;
    clearTimeout(state.holdTimer);
    state.holdTimer = null;
    endOk();
    if (state.loading) {
      event.preventDefault();
      return;
    }
    if (state.modalAction) {
      var action = state.modalAction;
      state.modalAction = null;
      if (action === "wall" && state.wallOpen) wallActivate();
      else if (action === "controls" && state.controlsOpen) controlsActivate();
      event.preventDefault();
      return;
    }
    if (state.wallOpen || state.controlsOpen) {
      event.preventDefault();
      return;
    }
    if (state.suppressActivate) {
      state.suppressActivate = false;
      event.preventDefault();
      return;
    }
    if (state.holdFired) { state.holdFired = false; event.preventDefault(); return; }
    if (state.reordering) return;
    activate();
    event.preventDefault();
  }

  // ---------------------------------------------------------------- clock
  function tick() {
    var now = new Date();
    try {
      el.time.textContent = now.toLocaleTimeString(undefined, {
        hour: "2-digit", minute: "2-digit"
      });
    } catch (e) {
      el.time.textContent = two(now.getHours()) + ":" + two(now.getMinutes());
    }
    try {
      el.date.textContent = now.toLocaleDateString(undefined, {
        weekday: "long", day: "numeric", month: "long"
      });
    } catch (e) {
      el.date.textContent = now.toDateString();
    }
    if (el.greeting) el.greeting.textContent = greetingFor(now.getHours());
  }

  function startClock() {
    tick();
    var now = new Date();
    var untilMinute = 60000 - (now.getSeconds() * 1000 + now.getMilliseconds());
    setTimeout(function () {
      tick();
      setInterval(tick, 60000);
    }, Math.max(1000, untilMinute));
  }

  // ---------------------------------------------------------------- boot
  function fit() {
    var scale = Math.min(window.innerWidth / 1920, window.innerHeight / 1080);
    el.stage.style.transform = "scale(" + scale + ")";
    el.stage.style.left = ((window.innerWidth - 1920 * scale) / 2) + "px";
    el.stage.style.top = ((window.innerHeight - 1080 * scale) / 2) + "px";
  }


  /* Samsung apps worth keeping in All apps. Everything else Samsung ships is
   * hidden; there is no "Show all" escape hatch in the UI. Apple TV and Browser
   * are deliberately kept so a viewer can manage them in Edit Home. */
  var KEEP_IDS = [
    "com.samsung.tv.aria-video",  // Apple TV
    "org.tizen.browser",          // Browser
    "com.samsung.tv.gallery",
    "org.tizen.ambientapp",
    "com.samsung.tv.coba.livetv"
  ];

  /* Only these exact package ids are treated as duplicates. Do not infer this
   * from a name prefix: YouTube TV, YouTube Kids and the Cobalt shells are
   * different apps. */
  var DUPLICATE_IDS = {
    "com.samsung.tv.cobalt-yt": "9Ur5IzDKqV.TizenYouTube",
    // The TV also reports this Samsung Cobalt wrapper as "YoutubeTV"; it opens
    // the same YouTube TV service as the real PvWgqxV3Xa package.
    "com.samsung.tv.cobalt-yttv": "PvWgqxV3Xa.YouTubeTV"
  };

  /* Streaming brands that must survive a dotted-id filter. Other store apps
   * still pass the non-Samsung rule below, so a future install shows up. */
  var CURATED_BRAND_PREFIXES = [
    "netflix", "youtube", "prime video", "spotify", "plex", "dstv"
  ];

  /* Samsung components that use store-style package ids and must not be
   * mistaken for apps the viewer installed. */
  var HIDE_IDS = [
    "adplatform.ADPlayer",
    "aQjWjLsPaO.MultiScreenWebLauncher",
    "NRi6kdBYJ0.AirPlayWebApp",
    "XPkceUl3N4.UsbCamApp",
    "WykOS4t4F0.cmsWebApp",
    "jPPp4KCHp4.emanual",
    "oKZtnuTBW8.emanual",
    "Oxv5Tb6i2d.SmartTV",
    "tv6pbVMQFF.PrivacyChoices",
    "yL49PNFmjW.service",
    "yL49PNFmjW.PromotionApp",
    "J9fZJDMi1v.SecurityCenter",
    "ZODRT12q2l.WebAccountExtension",
    "org.volt.apps"
  ];

  function isCurated(app) {
    if (!app || !app.id) return false;
    if (app.id === SELF || app.id === "tvunlock01.Peregrine") return false;
    if (/-dummy$/.test(app.id)) return false;
    if (HIDE_IDS.indexOf(app.id) >= 0) return false;
    if (KEEP_IDS.indexOf(app.id) >= 0) return true;

    var name = String(app.name || "").toLowerCase();
    if (/(test|suite|sample|demo)/i.test(name)) return false;

    // Samsung components that do not use a com.samsung/org.tizen id.
    if (/(daemon|framework|protocol|manager|support|hotel|preview|continuewatching|ep-|ewbs|p2p-|csapi|ug-|tvs-lite|agent|provider|panel|service)/i
        .test(app.id + " " + name)) return false;

    for (var i = 0; i < CURATED_BRAND_PREFIXES.length; i++) {
      if (name.indexOf(CURATED_BRAND_PREFIXES[i]) === 0) return true;
    }

    // Everything not shipped by Samsung is an app the viewer installed.
    if (app.id.indexOf("com.samsung.") === 0) return false;
    if (app.id.indexOf("org.tizen.") === 0) return false;
    return true;
  }

  function dedupeBrands(list) {
    var available = {};
    list.forEach(function (app) { available[app.id] = true; });
    var out = [];
    list.forEach(function (app) {
      var preferred = DUPLICATE_IDS[app.id];
      if (preferred && available[preferred]) return;
      out.push(app);
    });
    return out;
  }

  function curatedApps(apps) {
    return dedupeBrands((apps || []).filter(isCurated));
  }

  function visibleApps() {
    return curatedApps(state.apps);
  }

  var APPS_CACHE = "cleanhome.apps.v1";
  var CACHE_MAX_AGE = 6 * 60 * 60 * 1000;
  // How soon a background->foreground return re-checks the app list. This is
  // deliberately much shorter than the cache TTL: an install/uninstall while
  // the launcher was hidden should be visible on the next focus.
  var VISIBLE_REFRESH_MS = 5 * 60 * 1000;

  function readAppsCache() {
    try {
      var raw = localStorage.getItem(APPS_CACHE);
      if (!raw) return null;
      var parsed = JSON.parse(raw);
      if (!parsed || typeof parsed.t !== "number" || !isFinite(parsed.t) ||
          !Array.isArray(parsed.apps)) return null;
      var apps = parsed.apps.filter(function (app) {
        return app && typeof app.id === "string" && typeof app.name === "string";
      });
      if (!apps.length) return null;
      return { t: parsed.t, apps: apps };
    } catch (e) { return null; }
  }

  function writeAppsCache(apps) {
    try { localStorage.setItem(APPS_CACHE, JSON.stringify({ t: Date.now(), apps: apps })); }
    catch (e) { /* quota; the launcher still works */ }
  }

  function prepareApps(raw) {
    var apps = [];
    (raw || []).forEach(function (app) {
      if (isConsumer(app)) apps.push({ id: app.id, name: app.name, iconPath: app.iconPath });
    });
    apps.sort(function (a, b) {
      return String(a.name || "").localeCompare(String(b.name || ""));
    });
    return apps;
  }

  function clampIndexes() {
    state.gridIndex = Math.min(state.gridIndex, Math.max(0, state.grid.length - 1));
    state.dockIndex = Math.min(state.dockIndex, Math.max(0, state.dock.length - 1));
    state.utilIndex = Math.min(state.utilIndex, Math.max(0, utils.length - 1));
  }

  function adopt(apps) {
    state.apps = apps;
    state.grid = visibleApps();

    if (!apps.length) {
      // A successful empty response must not seed the dock. If it was a
      // transient TV response, the next real list can still use defaultDock().
      state.dock = [];
      state.grid = [];
      state.gridIndex = 0;
      state.dockIndex = 0;
      el.empty.hidden = false;
      el.emptyText.textContent = "The TV returned an empty app list.";
      if (el.emptyHint) el.emptyHint.hidden = false;
      renderUtils();
      renderDock();
      renderGrid();
      paintFocus();
      return;
    }

    if (store.seeded && store.dockOrder) {
      state.dock = resolveDock(apps, store.dock);
      // Stale-seed recovery: a first-run seed can pin ids the real list
      // cannot resolve (e.g. demo apps adopted before the TV responded). Fall
      // back to the default dock when nothing survived, or when the dock is
      // nearly empty and at least one pinned id is gone.
      var stale = (store.dock || []).some(function (id) { return !findById(apps, id); });
      if (!state.dock.length || (state.dock.length < 2 && stale)) {
        state.dock = defaultDock(apps);
      }
      if (!store.liveTvInDock) {
        var live = findById(apps, "com.samsung.tv.coba.livetv");
        var gear = findById(apps, SETTINGS_APP);
        if (live && state.dock.indexOf(live) < 0 && state.dock.length < MAX_DOCK) {
          var at = state.dock.indexOf(gear);
          if (at >= 0) state.dock.splice(at, 0, live); else state.dock.push(live);
          store.dock = state.dock.map(function (a) { return a.id; });
        }
        store.liveTvInDock = true;
        saveStore();
      }
    } else {
      state.dock = defaultDock(apps);
      store.dock = state.dock.map(function (a) { return a.id; });
      store.seeded = true;
      store.dockOrder = true;
      saveStore();
    }

    state.dock = state.dock.filter(function (a) { return a.id !== SETTINGS_APP; });
    store.dock = state.dock.map(function (a) { return a.id; });
    saveStore();
    clampIndexes();

    el.empty.hidden = true;
    renderUtils();
    renderDock();
    renderGrid();
    paintFocus();
  }

  var appFetchToken = 0;
  function fetchApps() {
    if (state.fetching) return;
    state.fetching = true;
    var token = ++appFetchToken;
    var settled = false;
    var timer = setTimeout(function () {
      if (settled || token !== appFetchToken) return;
      settled = true;
      state.fetching = false;
      state.loading = false;
      if (state.apps.length) {
        toast("Could not refresh apps: timed out");
        return;
      }
      el.empty.hidden = false;
      if (el.emptyHint) el.emptyHint.hidden = false;
      el.emptyText.textContent = "Could not read the app list: timed out";
    }, FETCH_TIMEOUT_MS);

    function finish() {
      settled = true;
      clearTimeout(timer);
    }
    function fail(message) {
      if (settled || token !== appFetchToken) return;
      finish();
      state.fetching = false;
      state.loading = false;
      if (state.apps.length) {
        toast("Could not refresh apps: " + message);
        return;
      }
      el.empty.hidden = false;
      if (el.emptyHint) el.emptyHint.hidden = false;
      el.emptyText.textContent = "Could not read the app list: " + message;
    }

    try {
      window.tizen.application.getAppsInfo(function (list) {
        if (settled || token !== appFetchToken) return;
        finish();
        state.fetching = false;
        state.loading = false;
        var apps = prepareApps(list || []);
        // A transient empty response must not wipe a usable on-screen list or
        // overwrite its cache. A genuinely empty first boot still shows the
        // empty state and can be retried.
        if (!apps.length && state.apps.length) {
          toast("TV returned an empty app list; keeping cached apps");
          return;
        }
        if (apps.length) writeAppsCache(apps);
        adopt(apps);
      }, function (err) {
        fail(err && err.message ? err.message : "unknown error");
      });
    } catch (e) {
      fail("unknown error");
    }
  }

  function refreshApps() {
    if (!hasTizen()) { toast("Preview: refresh apps"); return; }
    if (state.fetching) { toast("Still loading apps…"); return; }
    toast("Refreshing apps…");
    setTimeout(fetchApps, 150);
  }

  function loadApps() {
    if (!hasTizen()) {
      adopt(DEMO_APPS.slice());
      return;
    }

    // Render from cache first: getAppsInfo blocks the main thread for ~4 s on
    // this set, so the UI must never wait for it.
    var cache = readAppsCache();
    if (cache) {
      adopt(prepareApps(cache.apps));
      if (Date.now() - cache.t < CACHE_MAX_AGE) return;
      setTimeout(fetchApps, 2000);
      return;
    }

    // Cold install on the TV: never seed the dock from demo apps — their ids
    // would be persisted and only partially resolve against the real list.
    // Show a loading state, let the first frames paint, then fetch; the TV's
    // app enumeration is slow and can monopolize the UI thread for seconds.
    state.loading = true;
    renderUtils();
    renderDock();
    el.empty.hidden = false;
    el.emptyText.textContent = "Loading apps…";
    if (el.emptyHint) el.emptyHint.hidden = true;
    requestAnimationFrame(function () {
      requestAnimationFrame(function () {
        setTimeout(fetchApps, 400);
      });
    });
  }

  window.addEventListener("load", function () {
    registerKeys();
    applyTheme();
    fit();
    startClock();
    loadApps();
    // Catalog and device status are local/async; let the first launcher frame
    // paint before doing any background work.
    setTimeout(loadWallpaperCatalog, 0);
    setTimeout(readNetwork, 250);
    // Device status is only visible in the Settings panel, so poll only while
    // that panel is open instead of every 10 s for the whole session.
    setInterval(function () { if (state.controlsOpen) readNetwork(); }, NETWORK_POLL_MS);
    // tizen.application.addAppInfoEventListener is not available on this TV's
    // profile (it throws), so installs/uninstalls are picked up by the
    // visibilitychange re-check and the explicit Refresh control instead.
    document.addEventListener("visibilitychange", function () {
      if (document.visibilityState !== "visible") return;
      // Timers can be throttled while hidden; refresh the clock immediately.
      tick();
      if (state.fetching) return;
      var c = readAppsCache();
      if (!c) {
        // A failed cold boot has no cache, so the old visibility policy never
        // retried. Try once when the viewer comes back.
        if (!state.apps.length) setTimeout(fetchApps, 1500);
      } else if (Date.now() - c.t > VISIBLE_REFRESH_MS) {
        setTimeout(fetchApps, 1500);
      }
      if (el.wallpaper && el.wallpaper.classList.contains("on")) playWallpaper();
    });
  });

  window.addEventListener("resize", fit);
  document.addEventListener("keydown", onKeyDown);
  document.addEventListener("keydown", function (e) {
    if (e.keyCode === 403) { cycleWallpaper(1); e.preventDefault(); }
    else if (e.keyCode === 404) { cycleWallpaper(-1); e.preventDefault(); }
    else if (e.keyCode === 87) { cycleWallpaper(1); }
  });
  document.addEventListener("keyup", onKeyUp);
})();
