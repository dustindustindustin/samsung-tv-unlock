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
 *   { ok, scenarios: { A|B|C|D|E: { ok, failures } } }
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

function makeTizen(log, apps) {
  return {
    application: {
      launch(id, ok, err) { log.push({ api: "launch", id }); }, // recorded; callbacks never invoked
      getAppsInfo(ok, err) { ok((apps || FIXTURE_APPS).map(a => Object.assign({}, a))); },
      addAppInfoEventListener() {},
      removeAppInfoEventListener() {}
    },
    systeminfo: {
      getPropertyValue(name, ok, err) {
        if (name === "NETWORK") ok({ networkType: "Wired" });
        else if (name === "VIDEOSOURCE") ok({ connected: [] });
        else err(new Error("no value for " + name)); // incl. WIFI_NETWORK -> no ssid
      }
    },
    ApplicationControlData: function (type, values) { this.type = type; this.values = values; },
    ApplicationControl: function () {}
  };
}

function makeKeyEvent(keyCode, repeat) {
  return {
    keyCode, which: keyCode, key: String(keyCode), type: "keydown",
    repeat: !!repeat, preventDefault() {}, stopPropagation() {}
  };
}

/* -------------------------------------------------------------- sandbox */
const IDS = ["stage", "wallpaper", "wallpaper-dim", "wallpaper-still", "wallpaper-still-next",
  "time", "date", "controls", "controls-list", "utils", "util-plate", "rail-plate",
  "eyebrow-stack", "title-stack", "sub-stack", "dock", "dock-plate", "grid-plate",
  "rail", "grid", "empty", "empty-text", "toast", "wallpicker", "wallgrid", "glow", "greeting"];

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
  windowStub.tizen = makeTizen(log, options.tizenApps);

  const docListeners = {};
  const documentStub = {
    body,
    documentElement: body,
    visibilityState: "visible",
    getElementById: (id) => byId.get(id) || null,
    createElement: (t) => new Node(t),
    querySelector: (sel) => queryAll(body, sel)[0] || null,
    querySelectorAll: (sel) => queryAll(body, sel),
    addEventListener(t, f) { (docListeners[t] = docListeners[t] || []).push(f); },
    removeEventListener() {}
  };

  const sandbox = {
    window: windowStub,
    document: documentStub,
    localStorage: storage,
    tizen: windowStub.tizen, // main.js references bare `tizen` as well as window.tizen
    fetch: () => Promise.reject(new Error("offline")),
    Image: function (src) { const n = new Node("img"); n.src = src; return n; },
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
    press(keyCode, repeat) {
      const ev = makeKeyEvent(keyCode, !!repeat);
      (docListeners.keydown || []).forEach(fn => fn(ev));
    },
    release(keyCode) {
      const ev = makeKeyEvent(keyCode, false);
      (docListeners.keyup || []).forEach(fn => fn(ev));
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

function sanity(env, assert) {
  // Cold boot with hasTizen(): no demo adopt — the TV list arrives after a
  // double-rAF + 400ms idle delay, and that first adopt is cold, so the dock
  // is defaultDock(fixture): the Q1 preferred apps that are installed
  // (Gallery absent from the fixture) plus alphabetical consumer fill:
  // [Netflix, Prime Video, YouTube, Plex, Spotify, DStv Stream, Internet, TV]
  // (LiveTV's labelFor is "TV"). Grid = the 7 curated fixture apps (Internet
  // is not curated).
  assert(env.storage.getItem("cleanhome.apps.v1") !== null,
    "boot: apps cache should be written by fetchApps");
  const dockNames = tileNames(env.byId.get("dock"));
  assert(dockNames.join(",") === "Netflix,Prime Video,YouTube,Plex,Spotify,DStv Stream,Internet,TV",
    "boot: unexpected dock tiles [" + dockNames.join(", ") + "]");
  const gridNames = tileNames(env.byId.get("grid"));
  assert(gridNames.length === 7,
    "boot: expected 7 grid tiles, got " + gridNames.length + " [" + gridNames.join(", ") + "]");
  const focused = queryAll(env.document.body, ".tile.focus, .util.focus");
  assert(focused.length === 1, "boot: expected exactly one focused element, got " + focused.length);
}

const flush = () => new Promise(r => setImmediate(r));

/* The real TV's app list (fresh-install snapshot). Each app is a block of
 * `----field=value-----` lines; the tizen id line sits 5 lines below the
 * app_title line. */
const SNAPSHOT_FILE = path.join(__dirname, "..", "snapshots", "q70a-first", "tv", "app-list.txt");
function snapshotField(line, name) {
  if (!new RegExp("^-+\\s*" + name + "\\s*=").test(line)) return null;
  return line.slice(line.indexOf("=") + 1).replace(/-+$/, "").trim();
}
function parseSnapshotApps() {
  const lines = fs.readFileSync(SNAPSHOT_FILE, "utf8").split(/\r?\n/);
  const apps = [];
  for (let i = 0; i < lines.length; i++) {
    if (!/^-*\s*app_tizen_id\s*=/.test(lines[i])) continue;
    let name = null;
    for (let j = Math.max(0, i - 5); j < i; j++) {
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
  // Hold OK that closes the picker; repeats now land on the main path and must
  // not clear suppressActivate (only a fresh press may).
  env.press(13, false);
  env.press(13, true);
  env.press(13, true);
  env.release(13); // suppressed -> nothing behind activates
  assert(launches().length === 0, "D: no launches after suppressed hold, got " + JSON.stringify(launches()));
  env.clock.advance(340);
  assert(el.get("wallpicker").hidden === true, "D: picker hidden after close delay");
  // Self-heal: a dropped keyup leaves the flag stuck; a later fresh main-path
  // press must clear it and activate normally.
  env.press(13); env.release(13); // fresh OK on utils idx 4 reopens the picker
  assert(el.get("wallpicker").hidden === false, "D: picker should reopen");
  env.press(13, false); // modal close; its keyup is DROPPED (flag stuck true)
  env.clock.advance(340);
  assert(el.get("wallpicker").hidden === true, "D: picker hidden again");
  env.press(40); env.release(40); // utils -> dock (idx 0 = Netflix)
  env.press(13); env.release(13); // fresh press clears the stale flag; keyup activates
  const ls = launches();
  assert(ls.length === 1 && ls[0].id === "org.tizen.netflix-app",
    "D: self-heal should launch dock[0] exactly once, got " + JSON.stringify(ls));
}

/* Fresh install on the real TV's 43-app list — the report's one-tile-dock
 * regression (TVR-02). The dock must come out as the Q1 preferred apps that
 * are installed plus alphabetical consumer fill, never a Browser-only seed.
 * Plex is not installed on this TV and must be skipped. */
function scenarioE(env, assert) {
  const dockNames = tileNames(env.byId.get("dock"));
  assert(dockNames.join(",") ===
      "Netflix,Prime Video,YouTube,Gallery,Spotify - Music and Podcasts," +
      "AMC,AMC+,Angel Studios,Apple TV",
    "E: unexpected snapshot dock tiles [" + dockNames.join(", ") + "]");
  const store = JSON.parse(env.storage.getItem("cleanhome.v2") || "{}");
  assert(Array.isArray(store.dock) && store.dock[0] === "org.tizen.netflix-app",
    "E: persisted dock should start with Netflix, got " + JSON.stringify(store.dock));
  assert((store.dock || []).indexOf("kIciSQlYEM.plex") < 0,
    "E: Plex is not installed on this TV and must not be in the dock");
}

/* --------------------------------------------------------------- runner */
async function runScenario(name, drive, options) {
  options = options || {};
  const failures = [];
  const assert = (cond, msg) => { if (!cond) failures.push(msg); };
  const env = boot(options);
  if (!options.skipSanity) sanity(env, assert); // E boots the snapshot list instead
  await flush(); // let the rejected wallpapers.json fetch settle
  drive(env, assert);
  await flush();
  return { ok: failures.length === 0, failures };
}

async function main() {
  const scenarios = { A: scenarioA, B: scenarioB, C: scenarioC, D: scenarioD, E: scenarioE };
  const options = { E: { tizenApps: SNAPSHOT_APPS, skipSanity: true } };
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
