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
  var STORE_KEY = "cleanhome.v2";
  var MAX_DOCK = 9;
  var GRID_COLS = 5;
  var ROW_H = 158;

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
    columns: 5,
    zone: "dock",
    dockIndex: 0,
    utilIndex: 0,
    railIndex: 0,
    network: "",
    wifiSsid: "",
    wifiStatus: "",
    videoSources: null,
    gridIndex: 0,
    apps: [],
    dock: [],
    grid: []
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
    utilPlate: document.getElementById("util-plate"),
    railPlate: document.getElementById("rail-plate"),
    eyebrowStack: document.getElementById("eyebrow-stack"),
    titleStack: document.getElementById("title-stack"),
    subStack: document.getElementById("sub-stack"),
    dock: document.getElementById("dock"),
    dockPlate: document.getElementById("dock-plate"),
    gridPlate: document.getElementById("grid-plate"),
    rail: document.getElementById("rail"),
    grid: document.getElementById("grid"),
    empty: document.getElementById("empty"),
    emptyText: document.getElementById("empty-text"),
    toast: document.getElementById("toast"),
    wallpicker: document.getElementById("wallpicker"),
    wallgrid: document.getElementById("wallgrid"),
    glow: document.getElementById("glow"),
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
    setWallpaper(next, { fromCarousel: true });
    scheduleFamilyCarousel();
  }
  function showStill(src, transition) {
    if (!el.wallpaperStill || !el.wallpaperStillNext) return;
    var current = stillActive ? el.wallpaperStillNext : el.wallpaperStill;
    var incoming = stillActive ? el.wallpaperStill : el.wallpaperStillNext;
    var token = ++stillLoadToken;
    incoming.onload = function () {
      if (token !== stillLoadToken) return;
      incoming.classList.add("on");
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
  function setWallpaper(i, options) {
    options = options || {};
    wallpaperIndex = (i + WALLPAPERS.length) % WALLPAPERS.length;
    var wp = WALLPAPERS[wallpaperIndex];
    var still = isStillWallpaper(wp);
    if (!isFamilyWallpaper(wp) && !options.fromCarousel) stopFamilyCarousel();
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
      el.wallpaper.src = wp.file;
      el.wallpaper.classList.add("on");
      el.wallpaperDim.classList.add("on");
      var p = el.wallpaper.play();
      if (p && p.catch) p.catch(function () {});
    } else {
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
    toast("Wallpaper: " + wp.name);
  }
  function cycleWallpaper(dir) { setWallpaper(wallpaperIndex + (dir || 1)); }
  function applySavedWallpaper() {
    var id = "";
    try { id = localStorage.getItem("tv-wallpaper") || ""; } catch (e) {}
    if (!id) return false;
    for (var i = 0; i < WALLPAPERS.length; i++) {
      if (WALLPAPERS[i].id === id) { setWallpaper(i); return true; }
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
      setWallpaper(indexes[0], { fromCarousel: true });
    } else {
      scheduleFamilyCarousel();
    }
  }
  function availableWallpapers(list, done) {
    var checks = list.map(function (wp) {
      if (!wp.thumb) return Promise.resolve(true);
      return new Promise(function (resolve) {
        var img = new Image();
        img.onload = function () { resolve(true); };
        img.onerror = function () { resolve(false); };
        img.src = safeLocalAsset(wp.thumb);
      });
    });
    Promise.all(checks).then(function (flags) {
      done(list.filter(function (_, i) { return flags[i]; }));
    }).catch(function () { done(list); });
  }

  function loadWallpaperCatalog() {
    var settled = false;
    function settle() {
      if (settled) return;
      settled = true;
      if (applySavedWallpaper()) { restoreFamilyCarousel(); return; }
      if (hasTizen()) { setWallpaper(0); return; }
      // Browser preview: start on one of the bundled wallpapers, not black.
      var pick = 1;
      for (var i = 0; i < WALLPAPERS.length; i++) {
        if (WALLPAPERS[i].id === "crimson-bonsai-minimalist") { pick = i; break; }
      }
      setWallpaper(pick);
    }
    fetch("wallpapers.json", { cache: "no-store" }).then(function (r) { return r.json(); }).then(function (list) {
      if (!Array.isArray(list) || !list.length) { settle(); return; }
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
      var merged = extra.length
        ? off.concat(WALLPAPERS.filter(function (w) { return w.file; }), extra)
        : WALLPAPERS;
      availableWallpapers(merged, function (filtered) {
        WALLPAPERS = filtered.length ? filtered : off;
        if (state.wallOpen) renderWallPicker();
        restoreFamilyCarousel();
        settle();
      });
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
      if (wp.thumb) {
        var img = document.createElement("img");
        img.alt = "";
        img.setAttribute("data-src", wp.thumb);
        img.setAttribute("loading", "lazy");
        img.setAttribute("decoding", "async");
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
    state.wallIndex = wallpaperIndex;
    el.wallpicker.hidden = false;
    el.wallgrid.onscroll = loadVisibleWallThumbs;
    requestAnimationFrame(function () { el.wallpicker.classList.add("open"); });
    renderWallPicker();
  }
  function closeWallPicker() {
    state.wallOpen = false;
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
  function hdmiConnected(port) {
    for (var i = 0; state.videoSources && i < state.videoSources.length; i++) {
      var source = state.videoSources[i] || {};
      if (String(source.type || "").toUpperCase() === "HDMI" &&
          String(source.number || source.name || "").replace(/\D/g, "") === String(port)) return true;
    }
    return false;
  }
  function controlConnected(item) {
    if (item.key === "wifi") return state.network === "WIFI" && state.wifiStatus !== "OFF";
    if (item.key.indexOf("hdmi") === 0 && state.videoSources !== null) return hdmiConnected(item.key.slice(4));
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
        var port = item.key.slice(4);
        var connected = hdmiConnected(port);
        subText = state.videoSources === null ? "Checking…" : (connected ? "✓ Connected" : "Not connected");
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
    state.controlsIndex = 0;
    el.controls.hidden = false;
    renderControls();
  }
  function closeControls() {
    state.controlsOpen = false;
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
        if (!isFamilyWallpaper(WALLPAPERS[wallpaperIndex])) setWallpaper(indexes[0], { fromCarousel: true });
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
        return { dock: [], seeded: false, theme: "obsidian", showAll: false,
                 dockOrder: false, allReset: false, liveTvInDock: false };
      }
      var parsed = JSON.parse(raw);
      return {
        dock: Array.isArray(parsed.dock) ? parsed.dock : [],
        seeded: !!parsed.seeded || (Array.isArray(parsed.dock) && parsed.dock.length > 0),
        theme: typeof parsed.theme === "string" ? parsed.theme : "obsidian",
        showAll: !!parsed.showAll,
        dockOrder: !!parsed.dockOrder,
        allReset: !!parsed.allReset,
        liveTvInDock: !!parsed.liveTvInDock
      };
    } catch (e) {
      return { dock: [], seeded: false, theme: "obsidian", showAll: false,
               dockOrder: false, allReset: false, liveTvInDock: false };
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

  function hexToRgba(hex, alpha) {
    var value = String(hex || "#5A7CFF").replace("#", "");
    if (value.length === 3) value = value[0] + value[0] + value[1] + value[1] + value[2] + value[2];
    var n = parseInt(value, 16);
    if (isNaN(n)) return "rgba(90,124,255," + alpha + ")";
    return "rgba(" + ((n >> 16) & 255) + "," + ((n >> 8) & 255) + "," + (n & 255) + "," + alpha + ")";
  }

  function brandColor(name) {
    var brand = brandFor(name);
    if (brand && brand.color) return brand.color;
    return "#5A7CFF";
  }

  function setGlow(app) {
    // Static glow only: tinting it per app repaints a 900x340 layer on every
    // keypress, which cost ~15 fps on this set.
    if (true) return;
    if (!el.glow) return;
    var color = app ? brandColor(app.name) : "#5A7CFF";
    el.glow.style.background = "radial-gradient(ellipse at 50% 100%, " +
      hexToRgba(color, app ? 0.20 : 0.10) + ", transparent 66%)";
  }

  function applyTheme() {
    var theme = themeFor(store.theme);
    state.columns = theme.columns;
    el.stage.className = "stage" + (theme.aurora ? " aurora" : "");
    el.grid.style.gridTemplateColumns = "repeat(" + theme.columns + ", 190px)";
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
    apps.forEach(function (a) { byId[a.id] = a; });
    var picked = [];
    (ids || []).forEach(function (id) {
      if (byId[id] && picked.indexOf(byId[id]) < 0 && !blockedOnHome(byId[id])) picked.push(byId[id]);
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
    var chosen = [];
    DEFAULT_IDS.forEach(function (id, index) {
      var hit = findById(apps, id) || findByExactName(apps, DEFAULT_NAMES[index]);
      if (hit && chosen.indexOf(hit) < 0) chosen.push(hit);
    });

    // Fill any remaining slots with the top consumer apps (alphabetical:
    // apps arrive pre-sorted). The gear is not a dock tile.
    apps.forEach(function (app) {
      if (chosen.length < MAX_DOCK && chosen.indexOf(app) < 0 &&
          !blockedOnHome(app) && isConsumer(app)) chosen.push(app);
    });
    return chosen.slice(0, MAX_DOCK);
  }

  // ---------------------------------------------------------------- render
  /* App metadata comes from the TV, so treat iconPath as untrusted. Only local
   * relative paths and file:// URLs are allowed; a remote URL is dropped. */
  function safeIconPath(value) {
    var path = String(value || "").trim();
    if (!path || path.length > 512) return "";
    if (/[\u0000-\u001f\\]/.test(path)) return "";
    if (/^(?:https?|data|javascript|blob|ftp):/i.test(path)) return "";
    if (path.indexOf("//") === 0) return "";
    if (/^file:\/\//i.test(path)) return path;
    if (path.charAt(0) === "/") return path;
    if (/^[a-z0-9._-]+(?:\/[a-z0-9._-]+)*$/i.test(path)) return path;
    return "";
  }

  /* Wallpaper entries are local package assets; reject any scheme or
   * protocol-relative value so a edited catalog cannot trigger a request. */
  function safeLocalAsset(value) {
    var path = String(value || "").trim();
    if (!path || path.length > 512) return "";
    if (/[\u0000-\u001f\\]/.test(path)) return "";
    if (/^[a-z][a-z0-9+.-]*:/i.test(path)) return "";
    if (path.indexOf("//") === 0) return "";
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
    } else if (app.id === "__toggle") {
      var more = document.createElement("div");
      more.className = "mark";
      more.textContent = "⋯";
      node.appendChild(more);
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
    label.textContent = app.id === "__toggle" && app.count
      ? app.name + " (" + app.count + ")"
      : labelFor(app);
    node.appendChild(label);

    if (store.dock.indexOf(app.id) >= 0) node.className += " on-home";
    return node;
  }

  function renderUtils() {
    el.utils.innerHTML = "";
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

  function railItems() {
    function hdmiStatus(n) {
      if (state.videoSources === null) return "Checking…";
      for (var i = 0; i < state.videoSources.length; i++) {
        var source = state.videoSources[i] || {};
        if (String(source.type || "").toUpperCase() !== "HDMI") continue;
        var number = String(source.number || source.name || "").replace(/\D/g, "");
        if (number === String(n)) return "Connected";
      }
      return "Not connected";
    }
    return [
      { key: "wifi", label: "Wi-Fi", sub: state.network === "WIFI" && state.wifiStatus !== "OFF" ? (state.wifiSsid || "Connected") : (state.network === "ETHERNET" ? "Ethernet" : "No network"), up: (state.network === "WIFI" && state.wifiStatus !== "OFF") || state.network === "ETHERNET" },
      { key: "hdmi1", label: "HDMI 1", sub: hdmiStatus(1), up: hdmiStatus(1) === "Connected" },
      { key: "hdmi2", label: "HDMI 2", sub: hdmiStatus(2), up: hdmiStatus(2) === "Connected" },
      { key: "hdmi3", label: "HDMI 3", sub: hdmiStatus(3), up: hdmiStatus(3) === "Connected" },
      { key: "hdmi4", label: "HDMI 4", sub: hdmiStatus(4), up: hdmiStatus(4) === "Connected" },
      { key: "livetv", label: "TV", sub: "Tuner" },
      { key: "ambient", label: "Ambient", sub: "Art" }
    ];
  }

  function renderRail() {
    el.rail.innerHTML = "";
    railItems().forEach(function (item, index) {
      var node = document.createElement("div");
      node.className = "pill" + (item.up ? " connected" : "");
      node.setAttribute("data-index", index);

      var chip = document.createElement("span");
      chip.className = "chip";
      node.appendChild(chip);

      if (item.key === "wifi") {
        var ico = document.createElement("img");
        ico.className = "rail-ico" + (item.up ? "" : " off");
        ico.alt = "";
        ico.src = item.up ? "icons/wifi-on.svg" : "icons/wifi-off.svg";
        node.appendChild(ico);
      } else {
        var dot = document.createElement("span");
        dot.className = "dot" + (item.up ? "" : " off");
        node.appendChild(dot);
      }

      var text = document.createElement("span");
      text.textContent = item.sub ? item.label + " · " + item.sub : item.label;
      node.appendChild(text);

      el.rail.appendChild(node);
    });
  }

  function readNetwork() {
    if (!(window.tizen && window.tizen.systeminfo)) return;
    try {
      window.tizen.systeminfo.getPropertyValue("NETWORK", function (net) {
        state.network = (net && net.networkType) || "";
        renderRail();
        if (state.zone === "rail") paintFocus();
      }, function () { /* read-only probe; ignore */ });
      window.tizen.systeminfo.getPropertyValue("WIFI_NETWORK", function (wifi) {
        state.wifiStatus = (wifi && wifi.status) || "";
        state.wifiSsid = (wifi && (wifi.ssid || wifi.networkName || wifi.name)) || "";
        renderRail();
        if (state.zone === "rail") paintFocus();
        if (state.controlsOpen) renderControls();
      }, function () { /* no ssid */ });
      readVideoSources();
    } catch (e) { /* older firmware */ }
  }

  function readVideoSources() {
    if (!(window.tizen && window.tizen.systeminfo)) return;
    try {
      window.tizen.systeminfo.getPropertyValue("VIDEOSOURCE", function (info) {
        state.videoSources = (info && info.connected) || [];
        renderRail();
        if (state.zone === "rail") paintFocus();
        if (state.controlsOpen) renderControls();
      }, function () { state.videoSources = null; renderRail(); });
    } catch (e) { state.videoSources = null; }
  }

  function renderDock() {
    el.dock.innerHTML = "";
    el.dock.hidden = !state.dock.length;
    state.dock.forEach(function (app, index) {
      el.dock.appendChild(tile(app, index));
    });
    el.dockPlate = document.createElement("div");
    el.dockPlate.className = "plate";
    el.dock.appendChild(el.dockPlate);
  }

  function renderGrid() {
    el.grid.innerHTML = "";
    state.grid.forEach(function (app, index) {
      el.grid.appendChild(tile(app, index));
    });
    el.gridPlate = document.createElement("div");
    el.gridPlate.className = "plate";
    el.grid.appendChild(el.gridPlate);
  }

  function clearFocus() {
    var nodes = document.querySelectorAll(".tile.focus, .util.focus");
    for (var i = 0; i < nodes.length; i++) nodes[i].className = nodes[i].className.replace(/\s*focus/g, "");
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
    setGlow(null);

    if (state.view === "grid") {
      var gridNodes = el.grid.querySelectorAll(".tile");
      setFocusedTile(gridNodes[state.gridIndex]);
      movePlate(el.gridPlate, gridNodes[state.gridIndex]);
      movePlate(el.dockPlate, null);
      setChips(el.utils, -1);
      setChips(el.rail, -1);
      var app = state.grid[state.gridIndex];
      setStack(el.eyebrowStack, state.editing ? "edit" : "apps");
      showTitle("grid", state.grid.map(function (a) { return labelFor(a); }),
        state.gridIndex);
      setStack(el.subStack, state.editing ? "edit" : "apps");
      scrollGrid();
      return;
    }

    if (state.zone === "rail") {
      setFocusedTile(null);
      movePlate(el.dockPlate, null);
      movePlate(el.gridPlate, null);
      setChips(el.utils, -1);
      setChips(el.rail, -1);
      setChips(el.rail, state.railIndex);
      var item = railItems()[state.railIndex];
      setStack(el.eyebrowStack, "quick");
      showTitle("rail", railItems().map(function (r) { return r.label; }), state.railIndex);
      setStack(el.subStack, "quick");
      return;
    }

    if (state.zone === "utils") {
      setFocusedTile(null);
      movePlate(el.dockPlate, null);
      movePlate(el.gridPlate, null);
      setChips(el.rail, -1);
      setChips(el.utils, state.utilIndex);
      var util = utils[state.utilIndex];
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
    setChips(el.rail, -1);
    var current = state.dock[state.dockIndex];
    setGlow(current);
    setStack(el.eyebrowStack, state.reordering ? "reorder" : "apps");
    showTitle("dock", state.dock.length
      ? state.dock.map(function (a) { return labelFor(a); })
      : ["No apps on Home"], state.dock.length ? state.dockIndex : 0);
    setStack(el.subStack, state.reordering ? "reorder" : "apps");
  }

  function scrollGrid() {
    var row = Math.floor(state.gridIndex / state.columns);
    var offset = Math.max(0, (row - 2) * ROW_H);
    el.grid.style.transform = offset ? "translateY(-" + offset + "px)" : "";
  }

  // ---------------------------------------------------------------- actions
  function launch(app) {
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
          toast("Could not open " + app.name + ": " + (err && err.message ? err.message : "refused"));
        });
    } catch (e) {
      toast("Could not open " + app.name);
    }
  }

  function launchStore() {
    var ids = ["com.samsung.tv.store", "com.samsung.tv.coba.apps", "org.volt.apps"];
    if (!hasTizen()) { toast("Preview: would open the App Store"); return; }
    function attempt(i) {
      if (i >= ids.length) { toast("Could not open the App Store"); return; }
      try {
        window.tizen.application.launch(ids[i], function () { /* opened */ },
          function () { attempt(i + 1); });
      } catch (e) {
        attempt(i + 1);
      }
    }
    attempt(0);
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

  function switchSource(name) {
    if (!hasTizen()) { toast("Preview: switch to " + name); return; }
    try {
      var data = [
        new window.tizen.ApplicationControlData("source", [name]),
        new window.tizen.ApplicationControlData("input", [name])
      ];
      var control = new window.tizen.ApplicationControl(
        "http://tizen.org/appcontrol/operation/default", null, null, null, data);
      window.tizen.application.launchAppControl(control, SOURCE_APP,
        function () { toast("Switching to " + name); },
        function () { launch({ id: SOURCE_APP, name: "Sources" }); });
    } catch (e) {
      launch({ id: SOURCE_APP, name: "Sources" });
    }
  }

  function activate() {
    if (state.view === "grid") {
      var app = state.grid[state.gridIndex];
      if (!state.grid.length) { paintFocus(); return; }
      if (state.editing) { toggleHome(app); return; }
      launch(app);
      return;
    }
    if (state.zone === "rail") {
      var rail = railItems()[state.railIndex];
      if (rail.key === "wifi") { launch({ id: NETWORK_SETTINGS, name: "Wi-Fi" }); return; }
      if (rail.key === "ambient") { launch({ id: "org.tizen.ambientapp", name: "Ambient" }); return; }
      if (rail.key === "livetv") { launch({ id: LIVETV_APP, name: "TV" }); return; }
      if (rail.key.indexOf("hdmi") === 0) {
        switchSource("HDMI" + rail.key.slice(4));
        return;
      }
      launch({ id: SOURCE_APP, name: "Sources" });
      return;
    }

    if (state.zone === "utils") {
      var util = utils[state.utilIndex];
      if (util.key === "all") { showGrid(false); return; }
      if (util.key === "refresh") { refreshApps(); return; }
      if (util.key === "edit") { showGrid(true); return; }
      if (util.key === "store") { launchStore(); return; }
      if (util.key === "wall") { openWallPicker(); return; }
      if (util.key === "controls") { openControls(); return; }
      return;
    }
    launch(state.dock[state.dockIndex]);
  }

  function showGrid(editing) {
    state.reordering = false;
    state.view = "grid";
    state.editing = !!editing;
    state.grid = visibleApps();
    state.gridIndex = 0;
    el.dock.hidden = true;
    el.rail.hidden = true;
    el.grid.hidden = false;
    el.grid.style.transform = "";
    renderGrid();
    paintFocus();
  }

  function showHome() {
    state.view = "home";
    state.editing = false;
    state.zone = "dock";
    el.grid.hidden = true;
    el.dock.hidden = !state.dock.length;
    el.rail.hidden = true;
    el.grid.style.transform = "";
    paintFocus();
  }

  function back() {
    if (state.view === "grid") { showHome(); return; }
    if (state.zone === "utils") { state.zone = "dock"; paintFocus(); return; }
    toast("Press the TV's Home button for Smart Hub");
  }

  // ---------------------------------------------------------------- keys
  function move(key) {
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
      store.dock = state.dock.map(function (a) { return a.id; });
      saveStore();
      renderDock();
      paintFocus();
      return;
    }

    if (state.view === "grid") {
      var i = state.gridIndex;
      if (key === 37) i = Math.max(0, i - 1);
      if (key === 39) i = Math.min(state.grid.length - 1, i + 1);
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

    if (state.zone === "rail") {
      if (key === 37) state.railIndex = Math.max(0, state.railIndex - 1);
      if (key === 39) state.railIndex = Math.min(railItems().length - 1, state.railIndex + 1);
      if (key === 38) state.zone = "dock";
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
    state.reordering = false;
    if (state.reorderOriginal) {
      store.dock = state.reorderOriginal.slice();
      state.dock = resolveDock(state.apps, store.dock);
      renderDock();
    }
    paintFocus();
  }

  function onKeyDown(event) {
    var key = event.keyCode;

    if (state.wallOpen) {
      if (key === 37) { wallMove(-1); event.preventDefault(); return; }
      if (key === 39) { wallMove(1); event.preventDefault(); return; }
      if (key === 38) { wallMove(-6); event.preventDefault(); return; }
      if (key === 40) { wallMove(6); event.preventDefault(); return; }
      if (key === 13) {
        event.preventDefault();
        // A held OK sends repeat keydowns while the picker is still open, so
        // only a fresh press may activate. The flag keeps the matching keyup
        // from falling through to activate() behind the just-closed modal.
        if (!event.repeat) { state.suppressActivate = true; wallActivate(); }
        return;
      }
      if (key === 10009 || key === 27) { closeWallPicker(); event.preventDefault(); return; }
      event.preventDefault(); return;
    }

    if (state.controlsOpen) {
      if (key === 38) { controlsMove(-1); event.preventDefault(); return; }
      if (key === 40) { controlsMove(1); event.preventDefault(); return; }
      if (key === 13) {
        event.preventDefault();
        // Same guard as the wallpaper picker: a held OK sends repeats while
        // the popover is open (family-carousel keeps it open), so only a
        // fresh press may activate. The flag stops the matching keyup from
        // activating the screen behind the closing popover.
        if (!event.repeat) { state.suppressActivate = true; controlsActivate(); }
        return;
      }
      if (key === 10009 || key === 27) { closeControls(); event.preventDefault(); return; }
      event.preventDefault(); return;
    }

    if (key === 13) {
      event.preventDefault();
      // A fresh press clears a stale suppression flag (for example one left
      // behind by a dropped keyup). Repeats belong to the original press and
      // must not clear it, or a held OK started in a modal would leak through.
      if (!event.repeat) state.suppressActivate = false;
      if (state.reordering) {
        state.suppressActivate = true;
        lockReorder();
        return;
      }
      if (event.repeat) {
        if (state.view === "home" && state.zone === "dock") enterReorder();
        return;
      }
      state.holdFired = false;
      clearTimeout(state.holdTimer);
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
      if (state.reordering) cancelReorder(); else back();
      return;
    }

    if (key >= 37 && key <= 40) { move(key); event.preventDefault(); }
  }

  function onKeyUp(event) {
    if (event.keyCode !== 13) return;
    clearTimeout(state.holdTimer);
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
    el.time.textContent = two(now.getHours()) + ":" + two(now.getMinutes());
    el.date.textContent = now.toLocaleDateString(undefined, {
      weekday: "long", day: "numeric", month: "long"
    });
    if (el.greeting) el.greeting.textContent = greetingFor(now.getHours());
  }

  // ---------------------------------------------------------------- boot
  function fit() {
    var scale = Math.min(window.innerWidth / 1920, window.innerHeight / 1080);
    el.stage.style.transform = "scale(" + scale + ")";
    el.stage.style.left = ((window.innerWidth - 1920 * scale) / 2) + "px";
    el.stage.style.top = ((window.innerHeight - 1080 * scale) / 2) + "px";
  }


  /* What a person should see in All apps. Everything else stays installed and
   * reachable behind the "Show all" tile. */
  var USER_IDS = [
    "org.tizen.netflix-app", "org.tizen.primevideo", "9Ur5IzDKqV.TizenYouTube",
    "com.samsung.tv.cobalt-yt", "com.samsung.tv.cobalt-ytkids", "com.samsung.tv.cobalt-yttv",
    "rJeHak5zRg.Spotify", "kIciSQlYEM.plex", "CXNLCPYe82.dstvnow",
    "org.tizen.globoplayapp", "com.samsung.tv.cobalt-gpm",
    "org.tizen.browser", "com.samsung.tv.gallery", "org.volt.apps",
    "com.samsung.tv.coba.livetv", "com.samsung.tv.coba.source", "com.samsung.tv.ambientapp",
    "com.samsung.tv.music-flex", "com.samsung.tv.mycontents",
    "org.tizen.ScreenMirroring-app-tv", "org.tizen.remotepc"
  ];

  /* When a brand appears twice (Prime Video + its dummy, YouTube + the Cobalt
   * shell), keep the Tizen app id and drop the wrapper. */
  var PREFERRED_IDS = {
    "netflix": "org.tizen.netflix-app",
    "youtube": "9Ur5IzDKqV.TizenYouTube",
    "prime video": "org.tizen.primevideo",
    "spotify": "rJeHak5zRg.Spotify",
    "plex": "kIciSQlYEM.plex",
    "globoplay": "org.tizen.globoplayapp"
  };

  /* Only streaming brands get a name-based pass. Samsung's own apps are matched
   * by exact id, because names like "Apps" and "Ambient" also belong to a dozen
   * internal components. */
  /* Brands the viewer actually uses. Other store apps still pass the
   * non-Samsung rule below, so a future Disney+ install shows up anyway. */
  var BRAND_PREFIXES = [
    "netflix", "youtube", "prime video", "spotify", "plex", "dstv"
  ];

  /* Samsung apps worth keeping in All apps. Everything else Samsung ships is
   * hidden behind the "Show all apps" tile. */
  var SAMSUNG_KEEP = [
    "com.samsung.tv.gallery",
    "org.tizen.ambientapp",
    "com.samsung.tv.coba.livetv"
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
    if (SAMSUNG_KEEP.indexOf(app.id) >= 0) return true;

    var name = String(app.name || "").toLowerCase();
    if (/(test|suite|sample|demo)/i.test(name)) return false;

    // Samsung components that do not use a com.samsung/org.tizen id.
    if (/(daemon|framework|protocol|manager|support|hotel|preview|continuewatching|ep-|ewbs|p2p-|csapi|ug-|tvs-lite|agent|provider|panel|service)/i
        .test(app.id + " " + name)) return false;

    for (var i = 0; i < BRAND_PREFIXES.length; i++) {
      if (name.indexOf(BRAND_PREFIXES[i]) === 0) return true;
    }

    // Everything not shipped by Samsung is an app the viewer installed.
    if (app.id.indexOf("com.samsung.") === 0) return false;
    if (app.id.indexOf("org.tizen.") === 0) return false;
    return true;
  }

  function brandKey(name) {
    var value = String(name || "").toLowerCase();
    for (var i = 0; i < BRAND_PREFIXES.length; i++) {
      if (value.indexOf(BRAND_PREFIXES[i]) === 0) return BRAND_PREFIXES[i];
    }
    return null;
  }

  function dedupeBrands(list) {
    var available = {};
    list.forEach(function (app) { available[app.id] = true; });
    var chosen = {};
    var out = [];
    list.forEach(function (app) {
      var key = brandKey(app.name);
      if (!key) { out.push(app); return; }
      var preferred = PREFERRED_IDS[key];
      if (preferred && available[preferred]) {
        if (app.id === preferred) out.push(app);
        return;
      }
      if (chosen[key]) return;
      chosen[key] = true;
      out.push(app);
    });
    return out;
  }

  function visibleApps() {
    // Only curated, viewer-facing apps. Samsung's internals are never listed;
    // there is no "show all" escape hatch in the UI.
    return dedupeBrands(state.apps.filter(isCurated));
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
      if (!parsed || !Array.isArray(parsed.apps) || !parsed.apps.length) return null;
      return parsed;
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
      return a.name.toLowerCase() < b.name.toLowerCase() ? -1 : 1;
    });
    return apps;
  }

  function adopt(apps) {
    if (!store.allReset) {
      store.showAll = false;
      store.allReset = true;
      saveStore();
    }
    state.apps = apps;
    state.grid = visibleApps();

    if (store.seeded && store.dockOrder) {
      state.dock = resolveDock(apps, store.dock);
      // Stale-seed recovery: a first-run seed can pin ids the real list
      // cannot resolve (e.g. demo apps adopted before the TV responded). If
      // almost nothing resolved and any pinned id is gone, fall back to the
      // default dock. An intentional minimal dock of installed apps (every
      // id resolvable) is never touched.
      var stale = (store.dock || []).some(function (id) { return !findById(apps, id); });
      if (state.dock.length < 2 && stale) state.dock = defaultDock(apps);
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

    el.empty.hidden = apps.length > 0;
    if (!apps.length) el.emptyText.textContent = "The TV returned an empty app list.";

    renderUtils();
    renderDock();
    renderGrid();
    paintFocus();
  }

  function fetchApps() {
    window.tizen.application.getAppsInfo(function (list) {
      var apps = prepareApps(list || []);
      writeAppsCache(apps);
      adopt(apps);
    }, function (err) {
      el.empty.hidden = false;
      el.emptyText.textContent = "Could not read the app list: " +
        (err && err.message ? err.message : "unknown error");
    });
  }

  function refreshApps() {
    if (!hasTizen()) { toast("Preview: refresh apps"); return; }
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
    el.empty.hidden = false;
    el.emptyText.textContent = "Loading apps…";
    requestAnimationFrame(function () {
      requestAnimationFrame(function () {
        setTimeout(fetchApps, 400);
      });
    });
  }

  window.addEventListener("load", function () {
    applyTheme();
    fit();
    tick();
    setInterval(tick, 15000);
    renderRail();
    loadApps();
    // Catalog and device status are local/async; let the first launcher frame
    // paint before doing any background work.
    setTimeout(loadWallpaperCatalog, 0);
    setTimeout(readNetwork, 250);
    setInterval(readNetwork, 10000);
    // tizen.application.addAppInfoEventListener is not available on this TV's
    // profile (it throws), so installs/uninstalls are picked up by the
    // visibilitychange re-check and the explicit Refresh control instead.
    document.addEventListener("visibilitychange", function () {
      if (document.visibilityState !== "visible") return;
      var c = readAppsCache();
      if (c && Date.now() - c.t > VISIBLE_REFRESH_MS) setTimeout(fetchApps, 1500);
      if (el.wallpaper && el.wallpaper.classList.contains("on")) {
        el.wallpaper.play().catch(function () {});
      }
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
