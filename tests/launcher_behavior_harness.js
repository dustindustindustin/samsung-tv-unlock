/* Headless behavior harness for apps/Launcher/main.js — TVR-01 / TVR-02
 * regressions.
 *
 * Runs the real main.js in a vm sandbox with stubbed DOM / Tizen / clock and
 * drives remote-control key sequences (Tizen keyCodes: 13 OK, 38 up, 39 right,
 * 40 down). Asserts only observable side effects: hidden flags, localStorage,
 * toast textContent writes, and the tizen call log. No network, no real
 * timers — the fake clock is advanced manually.
 *
 * Run:  node tests/launcher_behavior_harness.js
 * Prints exactly one line of JSON to stdout:
 *   { ok, scenarios: { A…V: { ok, failures } } }
 */
"use strict";

const fs = require("fs");
const path = require("path");
const vm = require("vm");

const SRC = fs.readFileSync(path.join(__dirname, "..", "apps", "Launcher", "main.js"), "utf8");

/* The 8 apps the TV reports for this install. All pass isConsumer(). On a
 * cold Tizen boot there is no demo adopt: the first adopt is this list, so
 * the dock is defaultDock(fixture) — see sanity() for the expectation. */
const FIXTURE_APPS = [
  { id: "9Ur5IzDKqV.TizenYouTube", name: "YouTube" },
  { id: "org.tizen.netflix-app", name: "Netflix" },
  { id: "org.tizen.primevideo", name: "Prime Video" },
  { id: "CXNLCPYe82.dstvnow", name: "DStv Stream" },
  { id: "rJeHak5zRg.Spotify", name: "Spotify" },
  { id: "kIciSQlYEM.plex", name: "Plex" },
  { id: "org.tizen.browser", name: "Internet" },
  { id: "com.samsung.tv.coba.livetv", name: "LiveTV" }
];

/* ---------------------------------------------------------------- fake clock */
function makeClock() {
  let now = 0, nextId = 1;
  const timers = new Map(); // id -> { expiry, period, fn }
  function schedule(delay, fn, period) {
    const id = nextId++;
    timers.set(id, { expiry: now + Math.max(0, delay | 0), period: period || 0, fn });
    return id;
  }
  function clear(id) { if (typeof id === "number") timers.delete(id); }
  function advance(ms) {
    const end = now + ms;
    for (;;) {
      let bestId = null, bestExp = Infinity;
      for (const [id, t] of timers) {
        if (t.expiry <= end && t.expiry < bestExp) { bestExp = t.expiry; bestId = id; }
      }
      if (bestId === null) break;
      now = bestExp;
      const t = timers.get(bestId);
      timers.delete(bestId);
      t.fn();
      if (t.period > 0) timers.set(bestId, { expiry: now + t.period, period: t.period, fn: t.fn });
    }
    now = end;
  }
  return {
    setTimeout(fn, d) { return schedule(d, fn, 0); },
    setInterval(fn, d) { return schedule(d, fn, d); },
    clearTimeout: clear,
    clearInterval: clear,
    requestAnimationFrame(fn) { return schedule(16, fn, 0); },
    cancelAnimationFrame: clear,
    advance
  };
}

/* -------------------------------------------------- mini selector engine */
function parseSimple(sel) {
  const m = sel.trim().match(/^([a-zA-Z][\w-]*)?((?:\.[\w-]+)*)(?:\[([\w-]+)\])?$/);
  if (!m) throw new Error("selector not supported by harness: " + sel);
  return {
    tag: m[1] ? m[1].toUpperCase() : null,
    cls: m[2] ? m[2].slice(1).split(".").filter(Boolean) : [],
    attr: m[3] || null
  };
}
function nodeMatches(node, sel) {
  const p = parseSimple(sel);
  if (p.tag && node.tagName !== p.tag) return false;
  if (p.attr && !(p.attr in node.attrs)) return false;
  const classes = String(node.className || "").split(/\s+/).filter(Boolean);
  for (const c of p.cls) if (!classes.includes(c)) return false;
  return true;
}
function queryAll(root, selector) {
  const parts = String(selector).split(",").map(s => s.trim()).filter(Boolean);
  const out = [];
  (function walk(n) {
    for (const child of n.children) {
      if (parts.some(p => nodeMatches(child, p))) out.push(child);
      walk(child);
    }
  })(root);
  return out;
}

/* --------------------------------------------------------------- DOM stub */
class Node {
  constructor(tag) {
    this.tagName = String(tag || "div").toUpperCase();
    this.children = [];
    this.parentNode = null;
    this.attrs = {};
    this.style = {};
    this.className = "";
    this.hidden = false;
    this.textContent = "";
    this.scrollTop = 0;
    this.offsetLeft = 0;
    this.offsetTop = 0;
    this.classList = {
      add: (...cs) => { const s = new Set(this._classes()); cs.forEach(c => s.add(c)); this.className = [...s].join(" "); },
      remove: (...cs) => { const s = new Set(this._classes()); cs.forEach(c => s.delete(c)); this.className = [...s].join(" "); },
      contains: (c) => this._classes().includes(c),
      toggle: (c) => { const s = new Set(this._classes()); if (s.has(c)) s.delete(c); else s.add(c); this.className = [...s].join(" "); }
    };
  }
  _classes() { return String(this.className || "").split(/\s+/).filter(Boolean); }
  appendChild(child) {
    if (child.parentNode) child.parentNode.removeChild(child);
    child.parentNode = this;
    this.children.push(child);
    return child;
  }
  removeChild(child) {
    const i = this.children.indexOf(child);
    if (i >= 0) this.children.splice(i, 1);
    child.parentNode = null;
    return child;
  }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
  removeAttribute(k) { delete this.attrs[k]; }
  querySelector(sel) { return queryAll(this, sel)[0] || null; }
  querySelectorAll(sel) { return queryAll(this, sel); }
  getBoundingClientRect() { return { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 }; }
  play() {}
  pause() {}
  load() {}
}
Object.defineProperty(Node.prototype, "innerHTML", {
  get() { return ""; },
  set(v) {
    if (v !== "") throw new Error("harness: innerHTML with content not supported (" + String(v).slice(0, 40) + ")");
    this.children.forEach(c => { c.parentNode = null; });
    this.children = [];
  }
});

function makeStorage() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { m.set(String(k), String(v)); },
    removeItem: (k) => { m.delete(String(k)); },
    clear: () => m.clear(),
    keys: () => [...m.keys()]
  };
}

function makeTvWindow(log, options) {
  options = options || {};
  return {
    setSource(source, ok, err, mode) {
      log.push({ api: "tvwindow.setSource", source: source, mode: mode || "" });
      if (options.setSourceError) { if (err) err(new Error("setSource failed")); return; }
      if (ok) ok();
    },
    show(ok, err) { log.push({ api: "tvwindow.show" }); if (ok) ok(); },
    hide(ok) { log.push({ api: "tvwindow.hide" }); if (ok) ok(); },
    getSource() { return options.current || null; }
  };
}

function makeTizen(log, apps, options) {
  options = options || {};
  var tizen = {
    application: {
      launch(id, ok, err) {
        log.push({ api: "launch", id });
        if (options.launchErrorIds && options.launchErrorIds[id] && err) {
          err(new Error("launch failed"));
        }
      }, // recorded; success callbacks are not needed by the harness
      getAppsInfo(ok, err) {
        log.push({ api: "getAppsInfo" });
        if (apps === "HANG") return;
        if (apps === "ERROR") { err(new Error("boom")); return; }
        ok((apps || FIXTURE_APPS).map(a => Object.assign({}, a)));
      },
      addAppInfoEventListener() {},
      removeAppInfoEventListener() {}
    },
    systeminfo: {
      getPropertyValue(name, ok, err) {
        log.push({ api: "property", name });
        if (name === "NETWORK") ok({ networkType: "Wired" });
        else if (name === "VIDEOSOURCE") {
          if (options.videoSourcesError) err(new Error("VIDEOSOURCE failed"));
          else ok(options.videoSources || { connected: [], disconnected: [] });
        }
        else err(new Error("no value for " + name)); // incl. WIFI_NETWORK -> no ssid
      }
    },
    tvwindow: options.tvwindow ? makeTvWindow(log, options.tvwindow) : undefined,
    ApplicationControlData: function (type, values) { this.type = type; this.values = values; },
    // Used by the Sources fallback path. `launchAppControl` is intentionally
    // absent so main.js takes its documented launch(SOURCE_APP) fallback.
    ApplicationControl: function (type, uri, a, b, data) {
      this.type = type; this.uri = uri; this.data = data;
    }
  };
  if (options.appContexts) {
    tizen.application.getAppsContext = function (ok, err) {
      log.push({ api: "getAppsContext" });
      ok(options.appContexts.map(id => ({ id: "ctx-" + id, appId: id })));
    };
  }
  if (options.appControl) {
    tizen.application.launchAppControl = function (control, id, ok, err) {
      log.push({ api: "launchAppControl", id, operation: control && control.type,
        data: control && control.data });
      if (options.appControlError) {
        if (err) err(new Error("app control failed"));
        return;
      }
      if (ok) ok();
    };
  }
  return tizen;
}

function makeKeyEvent(keyCode, repeat, omitRepeat) {
  var event = {
    keyCode, which: keyCode, key: String(keyCode), type: "keydown",
    preventDefault() {}, stopPropagation() {}
  };
  if (!omitRepeat) event.repeat = !!repeat;
  return event;
}

/* -------------------------------------------------------------- sandbox */
const IDS = ["stage", "wallpaper", "wallpaper-dim", "wallpaper-still", "wallpaper-still-next",
  "time", "date", "controls", "controls-list", "utils",
  "eyebrow-stack", "title-stack", "sub-stack", "dock", "dock-plate", "grid-head",
  "grid-head-title", "grid-head-sub", "grid-viewport",
  "grid-plate", "grid", "empty", "empty-text", "empty-hint", "toast", "wallpicker",
  "wallgrid", "greeting"];

function boot(options) {
  options = options || {};
  const clock = makeClock();
  const log = [];            // tizen call log
  const toastWrites = [];    // every textContent write to #toast
  const storage = makeStorage();

  const byId = new Map();
  const body = new Node("body");
  const stage = new Node("div");
  body.appendChild(stage);
  byId.set("stage", stage);
  for (const id of IDS.slice(1)) {
    const n = new Node("div");
    stage.appendChild(n);
    byId.set(id, n);
  }
  byId.get("grid-viewport").clientHeight = 720;
  byId.get("empty-hint").hidden = true;
  if (options.storage) {
    for (const [key, value] of Object.entries(options.storage)) storage.setItem(key, value);
  }
  if (options.store) storage.setItem("cleanhome.v2", options.store);
  let toastVal = "";
  Object.defineProperty(byId.get("toast"), "textContent", {
    get() { return toastVal; },
    set(v) { toastVal = String(v); toastWrites.push(toastVal); }
  });

  const winListeners = {};
  const windowStub = {
    innerWidth: 1920,
    innerHeight: 1080,
    addEventListener(t, f) { (winListeners[t] = winListeners[t] || []).push(f); },
    removeEventListener() {},
    setTimeout: clock.setTimeout,
    setInterval: clock.setInterval,
    clearTimeout: clock.clearTimeout,
    clearInterval: clock.clearInterval,
    requestAnimationFrame: clock.requestAnimationFrame,
    cancelAnimationFrame: clock.cancelAnimationFrame
  };
  windowStub.tizen = makeTizen(log, options.tizenApps, options);
  if (options.catalog) windowStub.CLEANHOME_WALLPAPERS = options.catalog;

  const docListeners = {};
  const documentStub = {
    body,
    documentElement: body,
    visibilityState: "visible",
    getElementById: (id) => byId.get(id) || null,
    createElement: (t) => {
      const n = new Node(t);
      if (String(t).toLowerCase() === "video") {
        let src = "";
        Object.defineProperty(n, "src", {
          get() { return src; },
          set(v) {
            src = String(v);
            clock.setTimeout(function () {
              if (/missing|broken/i.test(src)) { if (n.onerror) n.onerror(); }
              else if (n.onloadedmetadata) n.onloadedmetadata();
            }, 0);
          }
        });
      }
      return n;
    },
    querySelector: (sel) => queryAll(body, sel)[0] || null,
    querySelectorAll: (sel) => queryAll(body, sel),
    addEventListener(t, f) { (docListeners[t] = docListeners[t] || []).push(f); },
    removeEventListener() {}
  };

  function makeImage() {
    const n = new Node("img");
    let src = "";
    Object.defineProperty(n, "src", {
      get() { return src; },
      set(v) {
        src = String(v);
        clock.setTimeout(function () {
          if (/missing|broken/i.test(src)) { if (n.onerror) n.onerror(); }
          else if (n.onload) n.onload();
        }, 0);
      }
    });
    return n;
  }

  const sandbox = {
    window: windowStub,
    document: documentStub,
    localStorage: storage,
    tizen: windowStub.tizen, // main.js references bare `tizen` as well as window.tizen
    fetch: () => Promise.reject(new Error("offline")),
    Image: makeImage,
    setTimeout: clock.setTimeout,
    setInterval: clock.setInterval,
    clearTimeout: clock.clearTimeout,
    clearInterval: clock.clearInterval,
    requestAnimationFrame: clock.requestAnimationFrame,
    cancelAnimationFrame: clock.cancelAnimationFrame,
    console: { log() {}, warn() {}, error() {} }, // keep stdout pure JSON
    Object, Array, String, Number, Boolean, RegExp, Error, TypeError, RangeError,
    JSON, Math, Date, Map, Set, Promise, Symbol,
    parseInt, parseFloat, isNaN, encodeURIComponent, decodeURIComponent
  };

  vm.runInContext(SRC, vm.createContext(sandbox), { filename: "main.js" });
  (winListeners.load || []).forEach(fn => fn({ type: "load" }));
  clock.advance(500); // catalog(0) + double-rAF(16+16) + cold fetch idle(400) + readNetwork(250)

  return {
    clock, log, toastWrites, storage, byId, document: documentStub, window: windowStub,
    press(keyCode, repeat, omitRepeat) {
      const ev = makeKeyEvent(keyCode, !!repeat, !!omitRepeat);
      (docListeners.keydown || []).forEach(fn => fn(ev));
    },
    release(keyCode) {
      const ev = makeKeyEvent(keyCode, false);
      (docListeners.keyup || []).forEach(fn => fn(ev));
    },
    setVisibility(state) {
      documentStub.visibilityState = state;
      (docListeners.visibilitychange || []).forEach(fn => fn({ type: "visibilitychange" }));
    }
  };
}

/* The visible label of a tile is its .name child (the mark/brand children
 * carry decorative letters and would pollute a full-text read). */
function tileNames(root) {
  const names = [];
  for (const c of root.children) {
    if (c.className.indexOf("tile") < 0) continue;
    let label = "";
    for (const child of c.children) {
      if (child.className === "name") { label = String(child.textContent || ""); break; }
    }
    names.push(label.trim().replace(/\s+/g, " ") || "[icon-only]");
  }
  return names;
}

function assertDockInGrid(env, assert, label) {
  const dock = tileNames(env.byId.get("dock"));
  const grid = new Set(tileNames(env.byId.get("grid")));
  const missing = dock.filter(name => !grid.has(name));
  assert(missing.length === 0,
    label + ": dock tiles missing from Edit Home/All apps [" + missing.join(", ") + "]");
}

function controlSub(env, label) {
  for (const row of env.byId.get("controls-list").children) {
    const spans = row.children.filter(c => c.tagName === "SPAN");
    const name = spans.find(s => s.textContent === label);
    if (!name) continue;
    const sub = spans.find(s => s.className === "sub");
    return sub ? String(sub.textContent) : "";
  }
  return "";
}

function focusedIndex(container) {
  for (const c of container.children) {
    if (c.className.indexOf("tile") < 0) continue;
    if (c.className.split(/\s+/).indexOf("focus") >= 0) {
      return Number(c.getAttribute("data-index"));
    }
  }
  return -1;
}

function storedDock(env) {
  try {
    const parsed = JSON.parse(env.storage.getItem("cleanhome.v2") || "{}");
    return (parsed.dock || []).join(",");
  } catch (e) {
    return "";
  }
}

function tileFor(root, label) {
  for (const c of root.children) {
    if (c.className.indexOf("tile") < 0) continue;
    const name = c.children.find(ch => ch.className === "name");
    if (name && String(name.textContent) === label) return c;
  }
  return null;
}

function appIconSrc(tile) {
  if (!tile) return null;
  const img = tile.children.find(ch => ch.className.indexOf("appicon") >= 0);
  return img ? String(img.src || "") : "";
}

function wallTileNames(env) {
  const names = [];
  for (const c of env.byId.get("wallgrid").children) {
    if (c.className.indexOf("wp-tile") < 0) continue;
    const label = c.children.find(ch => ch.className === "wp-name");
    names.push(label ? String(label.textContent) : "[unnamed]");
  }
  return names;
}

/* Apps whose iconPath exercises each branch of safeIconPath(). */
const PATH_APPS = [
  { id: "com.example.safe", name: "Safe App", iconPath: "icons/apps/safe.png" },
  { id: "com.example.root", name: "Root App", iconPath: "/opt/usr/apps/root/res/icon.png" },
  { id: "com.example.owner", name: "Owner App", iconPath: "/opt/usr/home/owner/apps_rw/com.example.owner/res/icon.png" },
  { id: "com.example.shelf", name: "Shelf App", iconPath: "/opt/share/webappservice/apps_icon/all/123/icon.png" },
  { id: "com.example.file", name: "File App", iconPath: "file:///opt/usr/home/owner/apps_rw/file/res/icon.png" },
  { id: "com.example.trav", name: "Trav App", iconPath: "../secret.png" },
  { id: "com.example.abs", name: "Abs App", iconPath: "/etc/passwd" },
  { id: "com.example.remote", name: "Remote App", iconPath: "https://evil.test/x.png" }
];

/* Catalog with allowed, traversal, absolute, remote, and missing entries. */
const BAD_GOOD_CATALOG = [
  { id: "safe", name: "Safe Wall", file: "wallpapers/safe.mp4", thumb: "wallpapers/thumbs/safe.jpg" },
  { id: "still", name: "Still Wall", file: "wallpapers/still.png", still: true },
  { id: "traversal", name: "Traversal Wall", file: "../secret.png", still: true },
  { id: "remote", name: "Remote Wall", file: "https://evil.test/x.png", still: true },
  { id: "absolute", name: "Absolute Wall", file: "/etc/passwd", still: true },
  { id: "missing", name: "Missing Wall", file: "wallpapers/missing.png", still: true }
];

/* Two family stills for carousel restore/stop coverage. */
const FAMILY_CATALOG = [
  { id: "family-one", name: "Family One", category: "family", still: true,
    file: "wallpapers/family/one.png", thumb: "wallpapers/thumbs/family/one.jpg" },
  { id: "family-two", name: "Family Two", category: "family", still: true,
    file: "wallpapers/family/two.png", thumb: "wallpapers/thumbs/family/two.jpg" }
];

/* The real TV reports both the YouTube TV package and a Samsung Cobalt
 * wrapper named "YoutubeTV". They open the same service; only the real package
 * should survive curation. */
const YOUTUBE_TV_DUPLICATE_APPS = [
  { id: "9Ur5IzDKqV.TizenYouTube", name: "YouTube" },
  { id: "com.samsung.tv.cobalt-yt", name: "YouTube" },
  { id: "PvWgqxV3Xa.YouTubeTV", name: "YouTube TV",
    iconPath: "/opt/usr/apps/PvWgqxV3Xa/shared/res/PvWgqxV3Xa.YouTubeTV.png" },
  { id: "com.samsung.tv.cobalt-yttv", name: "YoutubeTV" },
  { id: "com.samsung.tv.cobalt-ytkids", name: "YoutubeKids" },
  { id: "com.samsung.tv.cobalt-app-1566", name: "YouTubeTestSuite" }
];

function sanity(env, assert) {
  // Cold boot with hasTizen(): no demo adopt — the TV list arrives after a
  // double-rAF + 400ms idle delay, and that first adopt is cold, so the dock
  // is defaultDock(fixture): the Q1 preferred apps that are installed
  // (Gallery absent from the fixture) plus alphabetical curated fill.
  assert(env.storage.getItem("cleanhome.apps.v1") !== null,
    "boot: apps cache should be written by fetchApps");
  const dockNames = tileNames(env.byId.get("dock"));
  assert(dockNames.join(",") === "Netflix,Prime Video,YouTube,Plex,Spotify,DStv Stream,Internet,TV",
    "boot: unexpected dock tiles [" + dockNames.join(", ") + "]");
  const gridNames = tileNames(env.byId.get("grid"));
  assert(gridNames.length === 8,
    "boot: expected 8 grid tiles, got " + gridNames.length + " [" + gridNames.join(", ") + "]");
  assert(gridNames.indexOf("Internet") >= 0, "boot: Browser/Internet must be visible in All apps");
  assertDockInGrid(env, assert, "boot");
  assert(!env.toastWrites.some(t => /^Wallpaper:/.test(t)),
    "boot: restoring the wallpaper must not toast over the dock");
  const focused = queryAll(env.document.body, ".tile.focus, .util.focus");
  assert(focused.length === 1, "boot: expected exactly one focused element, got " + focused.length);
}

const flush = () => new Promise(r => setImmediate(r));

/* Sanitized 43-app fixture, checked in under tests/fixtures. Each app is a
 * block of `----field=value-----` lines; the tizen id line sits 5 lines below
 * the app_title line. The real capture in snapshots/ is gitignored, so the
 * harness must never depend on it. */
const SNAPSHOT_FILE = path.join(__dirname, "fixtures", "q70a-app-list.txt");
function snapshotField(line, name) {
  if (!new RegExp("^-+\\s*" + name + "\\s*=").test(line)) return null;
  return line.slice(line.indexOf("=") + 1).replace(/-+$/, "").trim();
}
function parseSnapshotApps() {
  if (!fs.existsSync(SNAPSHOT_FILE)) return null;
  const lines = fs.readFileSync(SNAPSHOT_FILE, "utf8").split(/\r?\n/);
  const apps = [];
  for (let i = 0; i < lines.length; i++) {
    if (!/^-*\s*app_tizen_id\s*=/.test(lines[i])) continue;
    let name = null;
    // Walk backwards so a compact fixture (title immediately above the id)
    // resolves to its own title, not the previous app's title.
    for (let j = i - 1; j >= Math.max(0, i - 5); j--) {
      name = snapshotField(lines[j], "app_title");
      if (name !== null) break;
    }
    apps.push({ id: snapshotField(lines[i], "app_tizen_id"), name: name || "?" });
  }
  return apps;
}
const SNAPSHOT_APPS = parseSnapshotApps();

/* ------------------------------------------------------------ scenarios */
function scenarioA(env, assert) {
  const el = env.byId;
  env.press(38); env.release(38); // dock -> utils(0)
  for (let i = 0; i < 4; i++) { env.press(39); env.release(39); } // -> utils idx 4 (wall)
  env.press(13); env.release(13); // fresh OK opens the wall picker
  assert(el.get("wallpicker").hidden === false, "A: wallpicker should be open");
  env.press(13); env.release(13); // fresh OK #2 activates wallpaper[0] = Off, closes picker
  assert(env.storage.getItem("tv-wallpaper") === "off",
    "A: tv-wallpaper should be 'off', got " + JSON.stringify(env.storage.getItem("tv-wallpaper")));
  assert(env.toastWrites.includes("Wallpaper: Off"),
    "A: expected toast 'Wallpaper: Off', got " + JSON.stringify(env.toastWrites));
  env.clock.advance(340); // closeWallPicker hide delay
  assert(el.get("wallpicker").hidden === true, "A: wallpicker should be hidden after close delay");
  const launches = env.log.filter(c => c.api === "launch");
  assert(launches.length === 0, "A: no launches expected, got " + JSON.stringify(launches));
}

function scenarioB(env, assert) {
  const el = env.byId;
  env.press(38); env.release(38);
  for (let i = 0; i < 5; i++) { env.press(39); env.release(39); } // -> utils idx 5 (controls)
  env.press(13); env.release(13); // open controls at index 0
  assert(el.get("controls").hidden === false, "B: controls should be open");
  for (let i = 0; i < 7; i++) { env.press(40); env.release(40); } // -> settings (idx 7)
  env.press(13); env.release(13); // activate settings
  const launches = env.log.filter(c => c.api === "launch");
  assert(launches.length === 1 && launches[0].id === "org.tizen.menu",
    "B: expected exactly one launch of org.tizen.menu, got " + JSON.stringify(launches));
  assert(el.get("controls").hidden === true, "B: controls should close immediately");
}

function scenarioC(env, assert) {
  const el = env.byId;
  env.press(38); env.release(38);
  for (let i = 0; i < 5; i++) { env.press(39); env.release(39); }
  env.press(13); env.release(13); // open controls at index 0
  for (let i = 0; i < 9; i++) { env.press(40); env.release(40); } // -> family-carousel (idx 9)
  const before = env.toastWrites.length;
  // A real physical hold: initial press + auto-repeats + a single release.
  env.press(13, false);
  env.press(13, true);
  env.press(13, true);
  env.release(13);
  const newToasts = env.toastWrites.slice(before);
  assert(newToasts.length === 1 && newToasts[0] === "No family photos installed",
    "C: expected exactly one 'No family photos installed' toast, got " + JSON.stringify(newToasts));
  assert(el.get("controls").hidden === false, "C: controls should stay open when no photos");
  const launches = env.log.filter(c => c.api === "launch");
  assert(launches.length === 0, "C: no launches expected, got " + JSON.stringify(launches));
  assert(env.storage.getItem("family-carousel") !== "1", "C: family carousel must not be enabled");
}

function scenarioD(env, assert) {
  const el = env.byId;
  const launches = () => env.log.filter(c => c.api === "launch");
  env.press(38); env.release(38);
  for (let i = 0; i < 4; i++) { env.press(39); env.release(39); } // -> utils idx 4 (wall)
  env.press(13); env.release(13);
  assert(el.get("wallpicker").hidden === false, "D: picker should be open");
  // A held OK inside the modal must act once, on release, and never activate
  // the screen behind it.
  env.press(13, false);
  env.press(13, true);
  env.press(13, true);
  env.release(13);
  assert(launches().length === 0, "D: no launches after modal hold, got " + JSON.stringify(launches()));
  env.clock.advance(340);
  assert(el.get("wallpicker").hidden === true, "D: picker hidden after close delay");

  // Back while OK is down closes the modal and must suppress the matching
  // keyup, not activate the utilities row.
  env.press(13); env.release(13); // reopen picker
  assert(el.get("wallpicker").hidden === false, "D: picker should reopen");
  env.press(13, false); // modal action armed
  env.press(10009); env.release(10009); // Back closes
  env.clock.advance(340);
  assert(el.get("wallpicker").hidden === true, "D: Back should close the picker");
  env.release(13); // matching keyup must be consumed
  assert(launches().length === 0, "D: Back+OK release must not activate behind the modal");

  env.press(40); env.release(40); // utils -> dock (idx 0 = Netflix)
  env.press(13); env.release(13);
  const ls = launches();
  assert(ls.length === 1 && ls[0].id === "org.tizen.netflix-app",
    "D: normal OK after the modal should launch dock[0] once, got " + JSON.stringify(ls));
}

/* Fresh install on the real TV's 43-app list — the report's one-tile-dock
 * regression (TVR-02). The dock must come out as the Q1 preferred apps that
 * are installed plus alphabetical curated fill, never a Browser-only seed.
 * Plex is not installed on this TV and must be skipped. */
function scenarioE(env, assert) {
  const dockNames = tileNames(env.byId.get("dock"));
  assert(dockNames.join(",") ===
      "Netflix,Prime Video,YouTube,Gallery,Spotify - Music and Podcasts," +
      "AMC,AMC+,Angel Studios,Apple TV",
    "E: unexpected snapshot dock tiles [" + dockNames.join(", ") + "]");
  const gridNames = tileNames(env.byId.get("grid"));
  assert(gridNames.length === 38,
    "E: expected 38 visible apps, got " + gridNames.length + " [" + gridNames.join(", ") + "]");
  ["Apple TV", "Browser", "YouTube TV"].forEach(name => {
    assert(gridNames.indexOf(name) >= 0, "E: expected " + name + " in All apps");
  });
  assert(gridNames.indexOf("e-Manual") < 0, "E: e-Manual must stay hidden");
  assertDockInGrid(env, assert, "E");
  const store = JSON.parse(env.storage.getItem("cleanhome.v2") || "{}");
  assert(Array.isArray(store.dock) && store.dock[0] === "org.tizen.netflix-app",
    "E: persisted dock should start with Netflix, got " + JSON.stringify(store.dock));
  assert((store.dock || []).indexOf("kIciSQlYEM.plex") < 0,
    "E: Plex is not installed on this TV and must not be in the dock");
}

function scenarioF(env, assert) {
  const el = env.byId;
  env.press(38); env.release(38);
  env.press(39); env.release(39);
  env.press(39); env.release(39); // util idx 2 = Edit Home
  env.press(13); env.release(13);
  assert(el.get("grid").hidden === false, "F: Edit Home grid should be visible");
  assert(el.get("dock").hidden === true, "F: dock should be hidden in Edit Home");
  env.press(13); env.release(13); // toggle the first app
  assert(el.get("dock").hidden === true, "F: toggling an app must not unhide the dock");
  assert(el.get("grid").hidden === false, "F: grid should stay visible after toggle");
}

function scenarioG(env, assert) {
  const dock = env.byId.get("dock");
  const before = tileNames(dock).join(",");
  const beforeStore = storedDock(env);
  env.press(13, false);          // fresh OK starts the hold
  env.clock.advance(500);
  env.press(13, true);
  env.press(13, true);
  env.press(13, true);           // repeats must not lock
  assert(!env.toastWrites.includes("Dock order saved"),
    "G: repeats must not lock reorder");
  env.release(13);
  env.press(39); env.release(39); // move right while reordering
  const moved = tileNames(dock).join(",");
  assert(moved !== before, "G: Right should move the dock tile while reordering");
  env.press(13); env.release(13); // fresh OK locks
  assert(env.toastWrites.includes("Dock order saved"),
    "G: a fresh OK should lock reorder");
  assert(storedDock(env) !== beforeStore,
    "G: locking reorder must persist the new order");
  assert(env.log.filter(c => c.api === "launch").length === 0,
    "G: reorder must not launch an app");
}

function scenarioH(env, assert) {
  const dock = env.byId.get("dock");
  env.press(13, false);
  env.clock.advance(500);
  env.press(13, true);
  env.press(13, true);
  const before = tileNames(dock).join(",");
  const beforeStore = storedDock(env);
  env.press(39); env.release(39); // move right while reordering
  assert(storedDock(env) === beforeStore,
    "H: reorder moves must not be persisted before lock");
  env.press(10009); env.release(10009); // Back cancels while OK is held
  env.clock.advance(200);              // pending hold timer must be gone
  env.release(13);
  assert(tileNames(dock).join(",") === before,
    "H: Back must cancel reorder and clear the hold timer");
  assert(storedDock(env) === beforeStore,
    "H: Back must leave the persisted dock order unchanged");
  env.press(37); env.release(37); // back to dock[0]
  env.press(13); env.release(13);
  const launches = env.log.filter(c => c.api === "launch");
  assert(launches.length === 1 && launches[0].id === "org.tizen.netflix-app",
    "H: a fresh OK after cancel should launch dock[0], got " + JSON.stringify(launches));
}

function scenarioI(env, assert) {
  const el = env.byId;
  assert(el.get("utils").children.length > 0,
    "I: utilities must render before the first fetch succeeds");
  assert(el.get("empty").hidden === false, "I: cold-boot failure should show the error state");
  assert(String(el.get("empty-text").textContent).indexOf("Could not read") >= 0,
    "I: error text should explain the failure");
  assert(el.get("empty-hint").hidden === false, "I: retry hint should be visible on error");
  assert(env.storage.getItem("cleanhome.apps.v1") === null, "I: no cache on a failed cold boot");
  const before = env.log.filter(c => c.api === "getAppsInfo").length;
  env.press(13); env.release(13); // OK retries
  env.clock.advance(200);
  assert(env.log.filter(c => c.api === "getAppsInfo").length > before,
    "I: OK on the error state should retry getAppsInfo");
}

function scenarioJ(env, assert) {
  const store = env.storage.getItem("cleanhome.v2");
  assert(!store || !JSON.parse(store).seeded,
    "J: an empty first response must not seed the dock");
  // Reboot with the real list and the storage left by the empty first boot.
  const second = boot({ tizenApps: SNAPSHOT_APPS, store: store || "{}" });
  const dockNames = tileNames(second.byId.get("dock"));
  assert(dockNames.length === 9,
    "J: a later real list should still get the default dock, got [" + dockNames.join(", ") + "]");
}

function scenarioK(env, assert) {
  const el = env.byId;
  env.press(38); env.release(38); // utils
  env.press(13); env.release(13); // All apps
  assert(el.get("grid").hidden === false, "K: grid should open");
  for (let i = 0; i < 10; i++) { env.press(40); env.release(40); }
  assert(el.get("grid").style.transform === "translateY(-558px)",
    "K: scroll offset should clamp to the viewport, got " + el.get("grid").style.transform);
}

function scenarioR(env, assert) {
  // Same family-carousel hold as C, but with no `event.repeat` property at all.
  const el = env.byId;
  env.press(38); env.release(38);
  for (let i = 0; i < 5; i++) { env.press(39); env.release(39); }
  env.press(13); env.release(13); // open controls
  for (let i = 0; i < 9; i++) { env.press(40); env.release(40); }
  const before = env.toastWrites.length;
  env.press(13, false, true);
  env.press(13, true, true);
  env.press(13, true, true);
  env.release(13);
  const newToasts = env.toastWrites.slice(before);
  assert(newToasts.length === 1 && newToasts[0] === "No family photos installed",
    "R: repeat-less hold must act once, got " + JSON.stringify(newToasts));
  assert(el.get("controls").hidden === false, "R: controls should stay open when no photos");
}

/* safeIconPath: only package-relative paths and known Tizen app roots render. */
function scenarioL(env, assert) {
  const grid = env.byId.get("grid");
  const cases = [
    ["Safe App", "icons/apps/safe.png"],
    ["Root App", "/opt/usr/apps/root/res/icon.png"],
    ["Owner App", "/opt/usr/home/owner/apps_rw/com.example.owner/res/icon.png"],
    ["Shelf App", "/opt/share/webappservice/apps_icon/all/123/icon.png"],
    ["File App", "file:///opt/usr/home/owner/apps_rw/file/res/icon.png"]
  ];
  cases.forEach(([label, expected]) => {
    assert(appIconSrc(tileFor(grid, label)) === expected,
      "L: " + label + " should keep its local icon, got " + JSON.stringify(appIconSrc(tileFor(grid, label))));
  });
  ["Trav App", "Abs App", "Remote App"].forEach(label => {
    assert(!appIconSrc(tileFor(grid, label)),
      "L: " + label + " must fall back, got " + JSON.stringify(appIconSrc(tileFor(grid, label))));
  });
}

/* The inline catalog must drop traversal/absolute/remote/missing entries and
 * keep the allowlisted ones, without relying on fetch() under file://. */
function scenarioM(env, assert) {
  const el = env.byId;
  env.press(38); env.release(38);
  for (let i = 0; i < 4; i++) { env.press(39); env.release(39); } // utils -> Wallpaper
  env.press(13); env.release(13);
  assert(el.get("wallpicker").hidden === false, "M: picker should open");
  const names = wallTileNames(env);
  ["Off", "Safe Wall", "Still Wall"].forEach(name => {
    assert(names.includes(name), "M: expected " + name + ", got [" + names.join(", ") + "]");
  });
  ["Traversal Wall", "Remote Wall", "Absolute Wall", "Missing Wall"].forEach(name => {
    assert(!names.includes(name), "M: " + name + " must be dropped, got [" + names.join(", ") + "]");
  });
}

/* Device status is only read while the Settings panel is open. */
function scenarioN(env, assert) {
  env.log.length = 0;
  env.clock.advance(60000);
  const idle = env.log.filter(c => c.api === "property");
  assert(idle.length === 0,
    "N: no background device reads while Settings is closed, got " + JSON.stringify(idle));
  env.press(38); env.release(38);
  for (let i = 0; i < 5; i++) { env.press(39); env.release(39); }
  env.press(13); env.release(13);
  const opened = env.log.filter(c => c.api === "property");
  assert(opened.length > 0, "N: opening Settings should read device status");
}

function openControlsAt(env, index) {
  env.press(38); env.release(38);
  for (let i = 0; i < 5; i++) { env.press(39); env.release(39); }
  env.press(13); env.release(13);
  for (let i = 0; i < index; i++) { env.press(40); env.release(40); }
}

/* A failed VIDEOSOURCE read must show "Unavailable", not "Checking…" forever. */
function scenarioO(env, assert) {
  openControlsAt(env, 0);
  assert(env.byId.get("controls").hidden === false, "O: controls should open");
  assert(controlSub(env, "HDMI 1") === "Unavailable",
    "O: HDMI status should be Unavailable after an error, got " + JSON.stringify(controlSub(env, "HDMI 1")));
  assert(controlSub(env, "HDMI 2") === "Unavailable",
    "O: every HDMI row should report Unavailable");
}

/* Connected and disconnected ports are both read; selecting one uses
 * tvwindow.setSource and then opens Samsung's viewer. */
function scenarioP(env, assert) {
  openControlsAt(env, 0);
  assert(controlSub(env, "HDMI 1") === "Not connected",
    "P: HDMI 1 should be reported disconnected, got " + JSON.stringify(controlSub(env, "HDMI 1")));
  assert(controlSub(env, "HDMI 2") === "✓ Connected",
    "P: HDMI 2 should be reported connected, got " + JSON.stringify(controlSub(env, "HDMI 2")));
  env.press(40); env.release(40); // HDMI 1
  env.press(13); env.release(13);
  const setSource = env.log.filter(c => c.api === "tvwindow.setSource");
  assert(setSource.length === 1,
    "P: expected one tvwindow.setSource call, got " + JSON.stringify(setSource));
  assert(setSource[0].source && setSource[0].source.number === 1,
    "P: setSource should receive the HDMI 1 object");
  const launches = env.log.filter(c => c.api === "launch");
  assert(launches.length === 1 && launches[0].id === "org.tizen.tv-viewer",
    "P: expected the TV viewer to open, got " + JSON.stringify(launches));
}

/* If tvwindow.setSource fails, fall back to the stock Sources picker. */
function scenarioQ(env, assert) {
  openControlsAt(env, 1);
  env.press(13); env.release(13); // HDMI 1
  const launches = env.log.filter(c => c.api === "launch");
  assert(launches.length === 1 && launches[0].id === "com.samsung.tv.coba.source",
    "Q: setSource failure should fall back to Sources, got " + JSON.stringify(launches));
  assert(env.toastWrites.some(t => t.indexOf("Could not switch") === 0),
    "Q: the fallback should explain the switch failure, got " + JSON.stringify(env.toastWrites));
}

/* With no app list, Settings and Wallpaper must still be reachable; only the
 * list-dependent utilities should retry the fetch. */
function scenarioS(env, assert) {
  const before = env.log.filter(c => c.api === "getAppsInfo").length;
  env.press(38); env.release(38);
  for (let i = 0; i < 5; i++) { env.press(39); env.release(39); }
  env.press(13); env.release(13);
  assert(env.byId.get("controls").hidden === false,
    "S: Settings should open even when the app list is empty");
  assert(env.log.filter(c => c.api === "getAppsInfo").length === before,
    "S: opening Settings must not retry the app list");
}

/* A cold failure has no cache; returning to the foreground should retry. */
function scenarioT(env, assert) {
  const before = env.log.filter(c => c.api === "getAppsInfo").length;
  env.setVisibility("hidden");
  env.setVisibility("visible");
  env.clock.advance(1700);
  const after = env.log.filter(c => c.api === "getAppsInfo").length;
  assert(after > before,
    "T: visibility should retry a cache-less cold failure, got " + before + " -> " + after);
}

/* A getAppsInfo that never calls back must time out and allow a retry. */
function scenarioU(env, assert) {
  env.clock.advance(16000);
  assert(String(env.byId.get("empty-text").textContent).indexOf("timed out") >= 0,
    "U: a hung fetch should show a timeout, got " + JSON.stringify(env.byId.get("empty-text").textContent));
  const before = env.log.filter(c => c.api === "getAppsInfo").length;
  env.press(13); env.release(13);
  env.clock.advance(200);
  assert(env.log.filter(c => c.api === "getAppsInfo").length > before,
    "U: OK after a timeout should retry getAppsInfo");
}

/* Left/Right must stay inside the row (design §3); the All apps header must be
 * visible and the Home caption hidden. */
function scenarioV(env, assert) {
  env.press(38); env.release(38);
  env.press(13); env.release(13); // All apps
  const grid = env.byId.get("grid");
  assert(env.byId.get("grid-head").hidden === false, "V: All apps header should be visible");
  assert(String(env.byId.get("grid-head-title").textContent) === "All apps",
    "V: All apps header should be labelled");
  for (let i = 0; i < 5; i++) { env.press(39); env.release(39); }
  assert(focusedIndex(grid) === 4,
    "V: Right at the end of the first row must stay on index 4, got " + focusedIndex(grid));
  env.press(40); env.release(40);
  assert(focusedIndex(grid) === 7,
    "V: Down should clamp to the last tile, got " + focusedIndex(grid));
  env.press(37); env.release(37);
  assert(focusedIndex(grid) === 6,
    "V: Left should move one column, got " + focusedIndex(grid));
  for (let i = 0; i < 3; i++) { env.press(37); env.release(37); }
  assert(focusedIndex(grid) === 5,
    "V: Left at the start of a row must not wrap to the previous row, got " + focusedIndex(grid));
}

/* Restoring a saved family photo must not be overwritten by the carousel's
 * first photo. After the interval the carousel advances to the next family
 * entry (wrapping past the saved "two" back to "one"). */
function scenarioW(env, assert) {
  assert(env.storage.getItem("tv-wallpaper") === "family-two",
    "W: boot should restore the saved family wallpaper, got " +
    JSON.stringify(env.storage.getItem("tv-wallpaper")));
  env.clock.advance(46000);
  assert(env.storage.getItem("tv-wallpaper") === "family-one",
    "W: the carousel should advance from the saved photo, got " +
    JSON.stringify(env.storage.getItem("tv-wallpaper")));
}

/* Choosing a non-family wallpaper is an explicit choice: it stops the
 * carousel and that stays true after the old interval. */
function scenarioX(env, assert) {
  env.press(38); env.release(38);
  for (let i = 0; i < 4; i++) { env.press(39); env.release(39); } // Wallpaper
  env.press(13); env.release(13);
  assert(env.byId.get("wallpicker").hidden === false, "X: picker should open");
  env.press(37); env.release(37); // saved family-one -> Off
  env.press(13); env.release(13);
  assert(env.storage.getItem("tv-wallpaper") === "off",
    "X: selecting Off should apply it, got " + JSON.stringify(env.storage.getItem("tv-wallpaper")));
  assert(env.storage.getItem("family-carousel") === "0",
    "X: selecting a non-family wallpaper should stop the carousel");
  env.clock.advance(50000);
  assert(env.storage.getItem("tv-wallpaper") === "off",
    "X: a stopped carousel must not change the wallpaper later");
}

/* A refresh that returns an empty list while cached apps are on screen must
 * not blank the launcher or overwrite the cache. */
function scenarioY(env, assert) {
  const dock = env.byId.get("dock");
  const beforeDock = tileNames(dock).join(",");
  const beforeCache = env.storage.getItem("cleanhome.apps.v1");
  env.press(38); env.release(38);
  env.press(39); env.release(39); // Refresh
  env.press(13); env.release(13);
  env.clock.advance(200);
  assert(tileNames(dock).join(",") === beforeDock,
    "Y: an empty refresh must keep the cached dock, got [" + tileNames(dock).join(", ") + "]");
  assert(tileNames(env.byId.get("grid")).length === 8,
    "Y: an empty refresh must keep the cached All apps list");
  assert(env.storage.getItem("cleanhome.apps.v1") === beforeCache,
    "Y: an empty refresh must not overwrite the app cache");
  assert(env.toastWrites.some(t => /keeping cached/i.test(t)),
    "Y: the empty refresh should explain that cached apps were kept, got " +
    JSON.stringify(env.toastWrites));
}

/* OK can be pressed while the cold-boot list is still loading. It must not
 * launch or trigger a duplicate fetch. */
function scenarioZ(env, assert) {
  const before = env.log.filter(c => c.api === "getAppsInfo").length;
  const beforeLaunches = env.log.filter(c => c.api === "launch").length;
  env.press(13); env.release(13);
  env.clock.advance(100);
  assert(env.log.filter(c => c.api === "getAppsInfo").length === before,
    "Z: OK while loading must not issue an extra app fetch");
  assert(env.log.filter(c => c.api === "launch").length === beforeLaunches,
    "Z: OK while loading must not launch an app");
}

/* The TV's getAppsInfo list contains both the real YouTube TV package and a
 * Samsung Cobalt wrapper with a similar name. Only the real package may remain
 * in All apps or the dock. */
function scenarioAA(env, assert) {
  const names = tileNames(env.byId.get("grid"));
  const youtubeTv = names.filter(name => /^youtube\s*tv$/i.test(name));
  assert(youtubeTv.length === 1,
    "AA: expected one YouTube TV entry, got [" + names.join(", ") + "]");
  assert(names.includes("YouTube TV"),
    "AA: the real YouTube TV package should remain visible");
  assert(!names.includes("YoutubeTV"),
    "AA: the Samsung Cobalt YoutubeTV wrapper must be deduped");
  assert(names.filter(name => /^youtube$/i.test(name)).length === 1,
    "AA: the Cobalt YouTube wrapper must not duplicate YouTube");
  assert(!names.includes("YouTubeTestSuite"),
    "AA: test-suite apps must stay hidden");
  const store = JSON.parse(env.storage.getItem("cleanhome.v2") || "{}");
  assert((store.dock || []).indexOf("com.samsung.tv.cobalt-yttv") < 0,
    "AA: the wrapper must not be persisted in the dock, got " +
    JSON.stringify(store.dock));
}

/* The App Store must be launched through its main app-control first. A direct
 * launch can succeed without painting after the store UI was closed. */
function scenarioAB(env, assert) {
  env.press(38); env.release(38);
  for (let i = 0; i < 3; i++) { env.press(39); env.release(39); } // Store
  env.press(13); env.release(13);
  const controls = env.log.filter(c => c.api === "launchAppControl");
  assert(controls.length === 1 &&
      controls[0].id === "com.samsung.tv.store" &&
      controls[0].operation === "http://tizen.org/appcontrol/operation/view",
    "AB: expected the store view app-control, got " + JSON.stringify(controls));
  const data = (controls[0].data || []).map(d => [d.type, d.values]);
  assert(JSON.stringify(data) === JSON.stringify([["Sub_Menu", ["main"]]]),
    "AB: expected Sub_Menu=main, got " + JSON.stringify(data));
  assert(env.log.filter(c => c.api === "launch").length === 0,
    "AB: app control success should not also direct-launch the store");
}

/* If the store app-control is unavailable, direct launch falls back in order:
 * the UI app id first, then the component ids. */
function scenarioAC(env, assert) {
  env.press(38); env.release(38);
  for (let i = 0; i < 3; i++) { env.press(39); env.release(39); } // Store
  env.press(13); env.release(13);
  assert(env.log.filter(c => c.api === "launchAppControl").length === 2,
    "AC: both app-control shapes should be tried first");
  const launches = env.log.filter(c => c.api === "launch").map(c => c.id);
  assert(launches.length === 2 &&
      launches[0] === "org.volt.apps" &&
      launches[1] === "com.samsung.tv.coba.apps",
    "AC: expected the App Store fallback order, got " + JSON.stringify(launches));
}

/* If both app-control shapes fail, a store that is still in the running
 * context list is resumed through its package id. */
function scenarioAD(env, assert) {
  env.press(38); env.release(38);
  for (let i = 0; i < 3; i++) { env.press(39); env.release(39); } // Store
  env.press(13); env.release(13);
  assert(env.log.filter(c => c.api === "launchAppControl").length === 2,
    "AD: both app-control shapes should be tried first");
  assert(env.log.filter(c => c.api === "getAppsContext").length === 1,
    "AD: the direct fallback should inspect running contexts");
  const launches = env.log.filter(c => c.api === "launch").map(c => c.id);
  assert(launches.length === 1 && launches[0] === "com.samsung.tv.store",
    "AD: a running store should resume via com.samsung.tv.store, got " +
    JSON.stringify(launches));
}

/* --------------------------------------------------------------- runner */
async function runScenario(name, drive, options) {
  options = options || {};
  if (options.skip) return { ok: true, failures: [], skipped: true };
  const failures = [];
  const assert = (cond, msg) => { if (!cond) failures.push(msg); };
  const env = boot(options);
  if (!options.skipSanity) sanity(env, assert);
  await flush(); // let the rejected wallpapers.json fetch settle
  drive(env, assert);
  await flush();
  return { ok: failures.length === 0, failures };
}

async function main() {
  const scenarios = {
    A: scenarioA, B: scenarioB, C: scenarioC, D: scenarioD, E: scenarioE,
    F: scenarioF, G: scenarioG, H: scenarioH, I: scenarioI, J: scenarioJ,
    K: scenarioK, L: scenarioL, M: scenarioM, N: scenarioN, R: scenarioR,
    O: scenarioO, P: scenarioP, Q: scenarioQ, S: scenarioS, T: scenarioT,
    U: scenarioU, V: scenarioV, W: scenarioW, X: scenarioX, Y: scenarioY,
    Z: scenarioZ, AA: scenarioAA, AB: scenarioAB, AC: scenarioAC,
    AD: scenarioAD
  };
  const needsSnapshot = !SNAPSHOT_APPS;
  const freshAppsCache = JSON.stringify({ t: Date.now(), apps: FIXTURE_APPS });
  const options = {
    E: { tizenApps: SNAPSHOT_APPS, skipSanity: true, skip: needsSnapshot },
    I: { tizenApps: "ERROR", skipSanity: true },
    J: { tizenApps: [], skipSanity: true, skip: needsSnapshot },
    K: { tizenApps: SNAPSHOT_APPS, skipSanity: true, skip: needsSnapshot },
    L: { tizenApps: PATH_APPS, skipSanity: true },
    M: { catalog: BAD_GOOD_CATALOG, skipSanity: true },
    N: {},
    O: { videoSourcesError: true },
    P: {
      videoSources: {
        connected: [{ type: "HDMI", number: 2 }],
        disconnected: [{ type: "HDMI", number: 1 }]
      },
      tvwindow: {}
    },
    Q: {
      videoSources: {
        connected: [{ type: "HDMI", number: 1 }],
        disconnected: []
      },
      tvwindow: { setSourceError: true }
    },
    S: { tizenApps: "ERROR", skipSanity: true },
    T: { tizenApps: "ERROR", skipSanity: true },
    U: { tizenApps: "HANG", skipSanity: true },
    W: {
      catalog: FAMILY_CATALOG,
      storage: { "family-carousel": "1", "tv-wallpaper": "family-two" }
    },
    X: {
      catalog: FAMILY_CATALOG,
      storage: { "family-carousel": "1", "tv-wallpaper": "family-one" }
    },
    Y: { tizenApps: [], storage: { "cleanhome.apps.v1": freshAppsCache } },
    Z: { tizenApps: "HANG", skipSanity: true },
    AA: { tizenApps: YOUTUBE_TV_DUPLICATE_APPS, skipSanity: true },
    AB: { appControl: true, appContexts: [] },
    AC: { appControl: true, appControlError: true, appContexts: [],
          launchErrorIds: { "org.volt.apps": true } },
    AD: { appControl: true, appControlError: true,
          appContexts: ["com.samsung.tv.store"] }
  };
  const results = {};
  for (const name of Object.keys(scenarios)) {
    try {
      results[name] = await runScenario(name, scenarios[name], options[name]);
    } catch (e) {
      results[name] = { ok: false, failures: [String((e && e.stack) || e)] };
    }
  }
  const ok = Object.keys(results).every(n => results[n].ok);
  process.stdout.write(JSON.stringify({ ok, scenarios: results }) + "\n");
}

main();
