/* Conversion Battle - upgraded HTML5 version of Michael Rush's prototype.
   Self-contained, no build step. */
(() => {
  "use strict";

  // ---------------------------------------------------------------- constants
  const MAP = 72;
  const SECTORS = [
    { name: "Northgate", hue: 205 },
    { name: "Foundry",   hue: 22 },
    { name: "Market",    hue: 52 },
    { name: "Citadel",   hue: 282 },
    { name: "Outpost",   hue: 140 },
  ];
  const ORDERS = ["FOLLOW", "HUNT", "HOLD"];
  const ORDER_HINT = {
    FOLLOW: "Squad follows you in formation",
    HUNT: "Squad hunts civilians and enemy squads",
    HOLD: "Squad defends the nearest beacon",
  };
  const COL = {
    player: "#3fe3ff", follower: "#7dff5a", enemy: "#ff4d5e", commander: "#ff2a4a",
    civ: "#f4f6ff", redciv: "#ff9aa5",
  };
  const CAP_R = 6;          // beacon capture radius (tiles)
  const PRESENCE_WIN = 5;   // followers in a sector needed for presence capture

  // ---------------------------------------------------------------- dom
  const $ = (id) => document.getElementById(id);
  const canvas = $("game"), ctx = canvas.getContext("2d");
  const mm = $("minimap"), mctx = mm.getContext("2d");
  const ui = {
    hud: $("hud"), title: $("titleScreen"), end: $("endScreen"), loading: $("loading"),
    stage: $("stageLabel"), sectors: $("sectorLabel"), hpFill: $("hpFill"), hpText: $("hpText"),
    hpBar: document.querySelector(".bar.hp"), squad: $("squadCount"), civ: $("civCount"), enemy: $("enemyCount"),
    time: $("timeLabel"), order: $("orderLabel"), orderSub: $("orderSub"), toast: $("toast"), danger: $("danger"),
    mute: $("muteBtn"), btnOrder: $("btnOrder"), btnPulse: $("btnPulse"), btnDash: $("btnDash"),
    level: $("levelScreen"), boss: $("bossBar"), bossFill: $("bossFill"), xpFill: $("xpFill"), lvl: $("lvlLabel"), streak: $("streakBadge"), buffs: $("buffs"),
    endTitle: $("endTitle"), endReason: $("endReason"), endStats: $("endStats"),
    next: $("nextBtn"), again: $("againBtn"), retry: $("retryBtn"), mmWrap: $("minimapWrap"),
  };

  // ---------------------------------------------------------------- utils
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const dist = (ax, ay, bx, by) => Math.hypot(ax - bx, ay - by);
  const lerp = (a, b, t) => a + (b - a) * t;
  const rand = (a, b) => a + Math.random() * (b - a);
  const irand = (a, b) => Math.floor(rand(a, b + 1));
  const key = (x, y) => y * MAP + x;

  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // ---------------------------------------------------------------- audio
  const Sound = {
    ctx: null, muted: false, master: null,
    init() {
      try { this.muted = localStorage.getItem("cb_muted") === "1"; } catch (e) {}
      this.updateBtn();
    },
    unlock() {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      if (!this.ctx) {
        try {
          this.ctx = new AC();
          this.master = this.ctx.createGain();
          this.master.gain.value = this.muted ? 0 : 0.5;
          this.master.connect(this.ctx.destination);
        } catch (e) { this.ctx = null; }
      }
      if (this.ctx && this.ctx.state === "suspended") this.ctx.resume().catch(() => {});
    },
    toggleMute() {
      this.muted = !this.muted;
      try { localStorage.setItem("cb_muted", this.muted ? "1" : "0"); } catch (e) {}
      if (this.master) this.master.gain.value = this.muted ? 0 : 0.5;
      this.updateBtn();
    },
    updateBtn() { ui.mute.textContent = this.muted ? "🔇" : "🔊"; },
    tone(freq, dur, type = "sine", vol = 0.2, slide = 0, delay = 0) {
      if (!this.ctx || this.muted) return;
      const t = this.ctx.currentTime + delay;
      const o = this.ctx.createOscillator(), g = this.ctx.createGain();
      o.type = type;
      o.frequency.setValueAtTime(freq, t);
      if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t + dur);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g); g.connect(this.master);
      o.start(t); o.stop(t + dur + 0.02);
    },
    noise(dur, vol = 0.2, delay = 0) {
      if (!this.ctx || this.muted) return;
      const t = this.ctx.currentTime + delay;
      const n = Math.floor(this.ctx.sampleRate * dur);
      const buf = this.ctx.createBuffer(1, n, this.ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
      const src = this.ctx.createBufferSource(); src.buffer = buf;
      const f = this.ctx.createBiquadFilter(); f.type = "bandpass"; f.frequency.value = 1800;
      const g = this.ctx.createGain(); g.gain.value = vol;
      src.connect(f); f.connect(g); g.connect(this.master);
      src.start(t);
    },
    step() { this.tone(320, 0.04, "triangle", 0.05); },
    attack() { this.tone(900, 0.09, "square", 0.09, -600); this.noise(0.06, 0.08); },
    hit() { this.noise(0.07, 0.18); this.tone(220, 0.07, "square", 0.08, -120); },
    block() { this.tone(1400, 0.06, "square", 0.07, -400); },
    pickup() { [660, 880, 1320].forEach((f, i) => this.tone(f, 0.12, "triangle", 0.14, 0, i * 0.06)); },
    levelup() { [523, 659, 784, 1046, 1318].forEach((f, i) => this.tone(f, 0.18, "sine", 0.15, 0, i * 0.07)); },
    streak(n) { this.tone(500 + Math.min(n, 12) * 70, 0.12, "triangle", 0.14); },
    turret() { this.tone(700, 0.05, "sawtooth", 0.04, -300); },
    boom() { this.noise(0.4, 0.3); this.tone(90, 0.4, "sawtooth", 0.18, -50); },
    bossRoar() { this.tone(110, 0.7, "sawtooth", 0.2, -40); this.noise(0.5, 0.12); },
    bossDown() { [300, 400, 500, 700, 900, 1200].forEach((f, i) => this.tone(f, 0.25, "triangle", 0.16, 0, i * 0.08)); this.noise(0.6, 0.2); },
    convert() { this.tone(660, 0.12, "sine", 0.18); this.tone(990, 0.18, "sine", 0.16, 0, 0.08); this.tone(1320, 0.2, "triangle", 0.08, 0, 0.16); },
    enemyConvert() { this.tone(300, 0.18, "sawtooth", 0.08, -120); },
    pulse() { this.tone(180, 0.5, "sawtooth", 0.16, 700); this.tone(520, 0.45, "sine", 0.14, 900); this.noise(0.3, 0.08); },
    clash() { this.noise(0.08, 0.16); this.tone(140, 0.08, "square", 0.08, -60); },
    flip() { this.tone(440, 0.1, "triangle", 0.16, 300); this.tone(880, 0.16, "sine", 0.12, 200, 0.08); },
    fall() { this.tone(260, 0.25, "triangle", 0.12, -180); },
    hurt() { this.tone(120, 0.15, "square", 0.14, -40); },
    capture() { [523, 659, 784, 1046].forEach((f, i) => this.tone(f, 0.22, "triangle", 0.16, 0, i * 0.09)); },
    lost() { [400, 330, 260].forEach((f, i) => this.tone(f, 0.25, "sawtooth", 0.1, 0, i * 0.12)); },
    order() { this.tone(700, 0.07, "square", 0.08); },
    dash() { this.noise(0.22, 0.12); this.tone(300, 0.2, "sine", 0.08, 500); },
    recruit() { this.tone(780, 0.1, "sine", 0.1); this.tone(1170, 0.12, "sine", 0.08, 0, 0.07); },
    victory() { [523, 659, 784, 1046, 784, 1046, 1318].forEach((f, i) => this.tone(f, 0.28, "triangle", 0.18, 0, i * 0.13)); },
    defeat() { [392, 370, 330, 262].forEach((f, i) => this.tone(f, 0.4, "sawtooth", 0.12, -10, i * 0.22)); },
    click() { this.tone(520, 0.05, "sine", 0.08); },
  };

  // ---------------------------------------------------------------- sprites
  const Sprites = {
    image: null, loaded: false, failed: false, variants: {}, civTints: [],
    load() {
      return new Promise((resolve) => {
        const img = new Image();
        img.onload = () => {
          this.image = img; this.loaded = img.naturalWidth > 0;
          this.build(); resolve();
        };
        img.onerror = () => { this.failed = true; this.build(); resolve(); };
        img.src = "assets/character.png";
      });
    },
    fallbackBase() {
      // Procedural block person matching the placeholder silhouette.
      const c = document.createElement("canvas");
      c.width = 72; c.height = 88;
      const g = c.getContext("2d");
      g.fillStyle = "#fff";
      g.fillRect(20, 2, 32, 28);   // head
      g.fillRect(30, 28, 12, 6);   // neck
      g.fillRect(10, 34, 52, 26);  // torso + arms top
      g.fillRect(4, 36, 8, 28); g.fillRect(60, 36, 8, 28); // arms
      g.fillRect(16, 60, 14, 26); g.fillRect(42, 60, 14, 26); // legs
      return c;
    },
    build() {
      const base = this.loaded ? this.image : this.fallbackBase();
      const h = 96, w = Math.round(h * base.width / base.height);
      for (const [name, color] of Object.entries(COL)) this.variants[name] = this.tint(base, w, h, color);
      this.civTints = CIV_TINTS.map(c => this.tint(base, w, h, c));
    },
    tint(base, w, h, color) {
      const c = document.createElement("canvas");
      c.width = w + 8; c.height = h + 8;
      const g = c.getContext("2d");
      const tmp = document.createElement("canvas");
      tmp.width = w; tmp.height = h;
      const t = tmp.getContext("2d");
      t.imageSmoothingEnabled = true;
      t.drawImage(base, 0, 0, w, h);
      t.globalCompositeOperation = "source-in";
      t.fillStyle = color;
      t.fillRect(0, 0, w, h);
      // dark outline for readability on any floor
      g.shadowColor = "rgba(0,0,0,.9)"; g.shadowBlur = 4;
      g.drawImage(tmp, 4, 4);
      g.shadowBlur = 0;
      g.drawImage(tmp, 4, 4);
      return c;
    },
  };

  // ---------------------------------------------------------------- map generation
  let map = null; // { wall:Uint8Array, sector:Uint8Array, owner:Int8Array (0 neutral,1 player,2 enemy), beacons:[], floor }

  function isWall(x, y) {
    if (x < 0 || y < 0 || x >= MAP || y >= MAP) return true;
    return map.wall[key(x, y)] === 1;
  }
  function walkable(x, y) { return !isWall(x, y); }

  function floodFrom(sx, sy) {
    const seen = new Uint8Array(MAP * MAP);
    const stack = [key(sx, sy)];
    seen[key(sx, sy)] = 1;
    let count = 0;
    while (stack.length) {
      const k = stack.pop(); count++;
      const x = k % MAP, y = (k - x) / MAP;
      const nb = [[1, 0], [-1, 0], [0, 1], [0, -1]];
      for (const [dx, dy] of nb) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= MAP || ny >= MAP) continue;
        const nk = key(nx, ny);
        if (!seen[nk] && !map.wall[nk]) { seen[nk] = 1; stack.push(nk); }
      }
    }
    return { seen, count };
  }

  function generateMap(stage) {
    const rng = mulberry32((Math.random() * 1e9) | 0);
    map = {
      wall: new Uint8Array(MAP * MAP), sector: new Uint8Array(MAP * MAP), owner: new Int8Array(MAP * MAP),
      beacons: [], seeds: [],
    };
    // sector seeds (jittered)
    const base = [[MAP * 0.5, MAP * 0.14], [MAP * 0.14, MAP * 0.52], [MAP * 0.86, MAP * 0.5], [MAP * 0.5, MAP * 0.5], [MAP * 0.5, MAP * 0.86]];
    map.seeds = base.map(([x, y], i) => ({ x: x + (rng() - 0.5) * 5, y: y + (rng() - 0.5) * 5, i }));
    for (let y = 0; y < MAP; y++) for (let x = 0; x < MAP; x++) {
      let best = 0, bd = Infinity;
      map.seeds.forEach((s, i) => { const d = (x - s.x) ** 2 + (y - s.y) ** 2; if (d < bd) { bd = d; best = i; } });
      map.sector[key(x, y)] = best;
    }
    // walls: border + random blocks / short wall lines
    for (let i = 0; i < MAP; i++) {
      map.wall[key(i, 0)] = map.wall[key(i, MAP - 1)] = map.wall[key(0, i)] = map.wall[key(MAP - 1, i)] = 1;
    }
    const blocks = 70 + stage * 4;
    for (let b = 0; b < blocks; b++) {
      const x = irand(2, MAP - 4), y = irand(2, MAP - 4);
      const kind = rng();
      if (kind < 0.4) {
        const w = irand(1, 3), h = irand(1, 3);
        for (let yy = y; yy < y + h && yy < MAP - 1; yy++) for (let xx = x; xx < x + w && xx < MAP - 1; xx++) map.wall[key(xx, yy)] = 1;
      } else if (kind < 0.7) {
        const len = irand(3, 7);
        for (let i = 0; i < len && x + i < MAP - 1; i++) map.wall[key(x + i, y)] = 1;
      } else {
        const len = irand(3, 7);
        for (let i = 0; i < len && y + i < MAP - 1; i++) map.wall[key(x, y + i)] = 1;
      }
    }
    // clear around sector seeds so beacons have plazas
    for (const s of map.seeds) {
      const cx = Math.round(s.x), cy = Math.round(s.y);
      for (let yy = cy - 3; yy <= cy + 3; yy++) for (let xx = cx - 3; xx <= cx + 3; xx++) {
        if (xx > 0 && yy > 0 && xx < MAP - 1 && yy < MAP - 1 && dist(xx, yy, cx, cy) <= 3.2) map.wall[key(xx, yy)] = 0;
      }
    }
    // connectivity: keep the largest open region, fill pockets with walls
    let bestSeen = null, bestCount = -1;
    const visitedGlobal = new Uint8Array(MAP * MAP);
    for (let y = 1; y < MAP - 1; y++) for (let x = 1; x < MAP - 1; x++) {
      const k = key(x, y);
      if (map.wall[k] || visitedGlobal[k]) continue;
      const { seen, count } = floodFrom(x, y);
      for (let i = 0; i < seen.length; i++) if (seen[i]) visitedGlobal[i] = 1;
      if (count > bestCount) { bestCount = count; bestSeen = seen; }
    }
    for (let k = 0; k < MAP * MAP; k++) if (!map.wall[k] && !bestSeen[k]) map.wall[k] = 1;
    map.connected = bestSeen;

    // beacons: nearest connected open tile to each seed
    map.seeds.forEach((s, i) => {
      const t = nearestOpen(Math.round(s.x), Math.round(s.y));
      map.beacons.push({ x: t.x, y: t.y, sector: i, owner: 0, prog: 0, dir: 0, recruitT: 0, name: SECTORS[i].name });
    });
    buildFloor();
    mmDirty = true;
  }

  function nearestOpen(x, y, pred) {
    x = clamp(x, 0, MAP - 1); y = clamp(y, 0, MAP - 1);
    for (let r = 0; r < MAP; r++) {
      for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= MAP || ny >= MAP) continue;
        if (!map.wall[key(nx, ny)] && (!pred || pred(nx, ny))) return { x: nx, y: ny };
      }
    }
    return { x, y };
  }

  function randomOpenTile(pred) {
    for (let i = 0; i < 5000; i++) {
      const x = irand(1, MAP - 2), y = irand(1, MAP - 2);
      if (!map.wall[key(x, y)] && (!pred || pred(x, y))) return { x, y };
    }
    return nearestOpen(MAP >> 1, MAP >> 1, pred);
  }

  // Stage themes: rotate palettes while keeping each sector's hue readable.
  const THEMES = [
    { name: "Neon District",     floorSat: 32, floorLight: 0,  floorHueShift: 0,   wall: ["#3a4156", "#4d5670", "#6b7594", "#262b3b"], grid: "rgba(255,255,255,0.035)" },
    { name: "Industrial Foundry", floorSat: 26, floorLight: -2, floorHueShift: 12, wall: ["#4a3a30", "#5e4a3a", "#8a6a4a", "#2e221b"], grid: "rgba(255,190,120,0.05)" },
    { name: "Desert Outpost",    floorSat: 38, floorLight: 6,  floorHueShift: 20,  wall: ["#6b5436", "#826a45", "#b09060", "#473722"], grid: "rgba(255,230,170,0.06)" },
    { name: "Frozen Citadel",    floorSat: 24, floorLight: 8,  floorHueShift: -8,  wall: ["#4a5d78", "#62789a", "#a9c4e6", "#33425a"], grid: "rgba(200,230,255,0.08)" },
  ];
  function themeFor(stage) { return THEMES[(Math.max(1, stage) - 1) % THEMES.length]; }
  function themeIntensity(stage) { return Math.floor((Math.max(1, stage) - 1) / THEMES.length); }

  // Pre-render terrain (floor tints + walls with depth) once per map. Ownership tint is drawn live on top.
  let floorCanvas = null;
  function buildFloor() {
    const T = 32;
    floorCanvas = document.createElement("canvas");
    floorCanvas.width = MAP * T; floorCanvas.height = MAP * T;
    const g = floorCanvas.getContext("2d");
    const rng = mulberry32(12345);
    const TH = themeFor(G.stage || 1);
    const inten = themeIntensity(G.stage || 1);
    map.theme = TH.name;
    for (let y = 0; y < MAP; y++) for (let x = 0; x < MAP; x++) {
      const k = key(x, y);
      const s = map.sector[k];
      const hue = (SECTORS[s].hue + TH.floorHueShift + 360) % 360;
      if (map.wall[k]) {
        g.fillStyle = "hsl(" + hue + ",18%,9%)";
        g.fillRect(x * T, y * T, T, T);
        // wall block with depth
        g.fillStyle = TH.wall[0];
        g.fillRect(x * T + 1, y * T + 1, T - 2, T - 2);
        g.fillStyle = TH.wall[1];
        g.fillRect(x * T + 1, y * T + 1, T - 2, T * 0.55);
        g.fillStyle = TH.wall[2];
        g.fillRect(x * T + 2, y * T + 2, T - 4, 3);
        g.fillStyle = TH.wall[3];
        g.fillRect(x * T + 1, y * T + T - 6, T - 2, 5);
      } else {
        const shade = 15 + TH.floorLight + inten * 1.5 + ((x * 7 + y * 13) % 3) * 1.2 + rng() * 1.5;
        g.fillStyle = "hsl(" + hue + "," + Math.min(60, TH.floorSat + inten * 6) + "%," + shade + "%)";
        g.fillRect(x * T, y * T, T, T);
        g.strokeStyle = TH.grid;
        g.strokeRect(x * T + 0.5, y * T + 0.5, T - 1, T - 1);
        // sector border line
        const right = x + 1 < MAP ? map.sector[key(x + 1, y)] : s;
        const down = y + 1 < MAP ? map.sector[key(x, y + 1)] : s;
        g.fillStyle = "rgba(255,255,255,0.16)";
        if (right !== s) g.fillRect((x + 1) * T - 2, y * T, 3, T);
        if (down !== s) g.fillRect(x * T, (y + 1) * T - 2, T, 3);
        // shadow cast by wall above
        if (y > 0 && map.wall[key(x, y - 1)]) { g.fillStyle = "rgba(0,0,0,0.28)"; g.fillRect(x * T, y * T, T, 7); }
      }
    }
  }

  // ---------------------------------------------------------------- A* pathfinding
  const astarOpen = [];
  function heapPush(h, n) {
    h.push(n);
    let i = h.length - 1;
    while (i > 0) { const p = (i - 1) >> 1; if (h[p].f <= h[i].f) break; [h[p], h[i]] = [h[i], h[p]]; i = p; }
  }
  function heapPop(h) {
    const top = h[0], last = h.pop();
    if (h.length) {
      h[0] = last;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1, r = l + 1; let m = i;
        if (l < h.length && h[l].f < h[m].f) m = l;
        if (r < h.length && h[r].f < h[m].f) m = r;
        if (m === i) break;
        [h[m], h[i]] = [h[i], h[m]]; i = m;
      }
    }
    return top;
  }
  const gScore = new Float32Array(MAP * MAP);
  const came = new Int32Array(MAP * MAP);
  const seenStamp = new Int32Array(MAP * MAP);
  const closedStamp = new Int32Array(MAP * MAP);
  let stamp = 0;

  // returns array of {x,y} tile waypoints from start (exclusive) to goal, or []
  function findPath(sx, sy, gx, gy, maxNodes = 6000) {
    sx = clamp(Math.floor(sx), 0, MAP - 1); sy = clamp(Math.floor(sy), 0, MAP - 1);
    gx = clamp(Math.floor(gx), 0, MAP - 1); gy = clamp(Math.floor(gy), 0, MAP - 1);
    if (map.wall[key(gx, gy)]) { const t = nearestOpen(gx, gy); gx = t.x; gy = t.y; }
    if (map.wall[key(sx, sy)]) { const t = nearestOpen(sx, sy); sx = t.x; sy = t.y; }
    if (sx === gx && sy === gy) return [];
    stamp++;
    const heap = astarOpen; heap.length = 0;
    const start = key(sx, sy), goal = key(gx, gy);
    gScore[start] = 0; came[start] = -1; seenStamp[start] = stamp;
    heapPush(heap, { k: start, f: 0 });
    let nodes = 0;
    const D = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, 1.414], [1, -1, 1.414], [-1, 1, 1.414], [-1, -1, 1.414]];
    while (heap.length && nodes++ < maxNodes) {
      const cur = heapPop(heap).k;
      if (closedStamp[cur] === stamp) continue;
      closedStamp[cur] = stamp;
      if (cur === goal) {
        const path = [];
        let c = cur;
        while (c !== start && c !== -1) { const x = c % MAP; path.push({ x, y: (c - x) / MAP }); c = came[c]; }
        return path.reverse();
      }
      const cx = cur % MAP, cy = (cur - cx) / MAP;
      for (const [dx, dy, cost] of D) {
        const nx = cx + dx, ny = cy + dy;
        if (nx < 0 || ny < 0 || nx >= MAP || ny >= MAP) continue;
        const nk = key(nx, ny);
        if (map.wall[nk]) continue;
        if (dx && dy && (map.wall[key(cx + dx, cy)] || map.wall[key(cx, cy + dy)])) continue; // no corner cutting
        if (closedStamp[nk] === stamp) continue;
        const ng = gScore[cur] + cost;
        if (seenStamp[nk] !== stamp || ng < gScore[nk]) {
          seenStamp[nk] = stamp; gScore[nk] = ng; came[nk] = cur;
          heapPush(heap, { k: nk, f: ng + Math.hypot(gx - nx, gy - ny) });
        }
      }
    }
    return [];
  }

  // Move an entity along a path. Returns true when arrived / no path.
  function followPath(e, dt, speed) {
    if (!e.path || e.pathIdx >= e.path.length) return true;
    const wp = e.path[e.pathIdx];
    const tx = wp.x + 0.5, ty = wp.y + 0.5;
    const d = dist(e.x, e.y, tx, ty);
    const step = speed * dt;
    if (d <= step) { e.x = tx; e.y = ty; e.pathIdx++; }
    else { e.x += (tx - e.x) / d * step; e.y += (ty - e.y) / d * step; e.face = tx < e.x ? -1 : 1; }
    return e.pathIdx >= e.path.length;
  }
  function setPath(e, gx, gy) {
    e.path = findPath(e.x, e.y, gx, gy);
    e.pathIdx = 0;
  }

  // steering with wall avoidance (for short-range chasing)
  function steerTo(e, tx, ty, dt, speed) {
    const dx = tx - e.x, dy = ty - e.y, d = Math.hypot(dx, dy);
    if (d < 0.05) return;
    const step = Math.min(d, speed * dt);
    let nx = e.x + dx / d * step, ny = e.y + dy / d * step;
    if (!circleBlocked(nx, ny, e.r)) { e.x = nx; e.y = ny; }
    else if (!circleBlocked(nx, e.y, e.r)) { e.x = nx; }
    else if (!circleBlocked(e.x, ny, e.r)) { e.y = ny; }
    if (Math.abs(dx) > 0.05) e.face = dx < 0 ? -1 : 1;
    if (d > 0.05) { e.faceX = dx / d; e.faceY = dy / d; }
  }
  function circleBlocked(x, y, r) {
    const x0 = Math.floor(x - r), x1 = Math.floor(x + r), y0 = Math.floor(y - r), y1 = Math.floor(y + r);
    for (let yy = y0; yy <= y1; yy++) for (let xx = x0; xx <= x1; xx++) {
      if (isWall(xx, yy)) {
        const cx = clamp(x, xx, xx + 1), cy = clamp(y, yy, yy + 1);
        if ((cx - x) ** 2 + (cy - y) ** 2 < r * r) return true;
      }
    }
    return false;
  }

  // ---------------------------------------------------------------- game state
  const G = {
    state: "title", stage: 1, time: 0,
    player: null, followers: [], enemies: [], civs: [],
    order: "FOLLOW", path: [],
    particles: [], floats: [], rings: [], bolts: [], slashes: [], attackCd: 0, attackHeld: false,
    stats: null,
    cam: { x: 0, y: 0 }, shake: 0,
    pulseCd: 0, dashCd: 0, dashT: 0,
    civSpawnT: 0, toastT: 0,
    keys: {},
    stick: { active: false, id: null, x: 0, y: 0 },
    crates: [], buffs: { over: 0, magnet: 0 }, boss: null, pendingLevels: 0, streak: 0, streakT: 0,
    run: { level: 1, xp: 0, xpNext: 30, up: { twin: 0, rapid: 0, pulse: 0, haste: 0, iron: 0, vamp: 0, drop: 0 }, score: 0 },
    view: { w: 0, h: 0, tile: 40, dpr: 1 },
  };

  function newStats() { return { converted: 0, flipped: 0, peakSquad: 0, sectors: 0, lost: 0, pulses: 0, attacks: 0 }; }

  // Character classes built on Michael's sprite. spd/hp are multipliers & base morale.
  const CLASSES = {
    trooper:   { name: "Trooper",   spd: 1.0,  hp: 3, scale: 1.0,  weight: 1.0 },
    scout:     { name: "Scout",     spd: 1.38, hp: 2, scale: 0.8,  weight: 0.8 },
    brute:     { name: "Brute",     spd: 0.76, hp: 7, scale: 1.24, weight: 1.8 },
    blaster:   { name: "Blaster",   spd: 0.95, hp: 2.5, scale: 0.95, weight: 0.9 },
    recruiter: { name: "Recruiter", spd: 1.0,  hp: 3, scale: 0.95, weight: 0.9 },
    bomber:    { name: "Bomber",    spd: 1.3,  hp: 2, scale: 0.9,  weight: 0.7 },
    shield:    { name: "Shieldbearer", spd: 0.8, hp: 6, scale: 1.1, weight: 2.2 },
  };
  const CLASS_KEYS = Object.keys(CLASSES);
  const CIV_LOOKS = ["none", "hat", "pack", "scarf", "cap"];
  const CIV_TINTS = ["#f4f6ff", "#ffe9a8", "#cfe8ff", "#ffd6ec", "#d9ffd0"];

  function rollClass(allowRecruiter = true) {
    const r = Math.random();
    if (r < 0.40) return "trooper";
    if (r < 0.60) return "scout";
    if (r < 0.75) return "brute";
    if (r < 0.90 || !allowRecruiter) return "blaster";
    return "recruiter";
  }

  function applyClass(u, cls) {
    u.cls = cls || "trooper";
    const C = CLASSES[u.cls];
    const wasFull = u.hp >= u.maxHp;
    u.maxHp = C.hp; if (wasFull || u.hp > u.maxHp) u.hp = u.maxHp;
    u.fireT = rand(0.3, 1.2);
    return u;
  }

  function makeUnit(kind, x, y) {
    return {
      kind, x: x + 0.5, y: y + 0.5, r: 0.3, face: 1,
      hp: 3, maxHp: 3, path: null, pathIdx: 0, repathT: rand(0, 0.5),
      wanderT: 0, tx: x + 0.5, ty: y + 0.5,
      convP: 0, convE: 0, fightT: 0, stun: 0, hit: 0, kx: 0, ky: 0,
      bob: rand(0, 6.28), slot: 0, dead: false, cmd: false, target: null,
      cls: "trooper", look: "none", tint: 0,
      // walk animation
      lx: x + 0.5, ly: y + 0.5, phase: rand(0, 6.28), moveAmt: 0, hop: 0, tilt: 0, faceX: 1, faceY: 0,
    };
  }

  function startStage(stage) {
    G.stage = stage;
    generateMap(stage);
    G.followers = []; G.enemies = []; G.civs = []; G.particles = []; G.floats = []; G.rings = []; G.bolts = []; G.slashes = [];
    G.order = "FOLLOW"; G.path = []; G.time = 0; G.pulseCd = 0; G.dashCd = 0; G.dashT = 0;
    G.stats = newStats(); G.civSpawnT = 8;
    if (stage === 1 || !G.run) resetRun();
    G.crates = []; G.crateT = 9; G.pendingLevels = 0; G.upgradeChoices = null;
    G.streak = 0; G.streakT = 0; G.bestStreak = G.bestStreak || 0;
    G.boss = null; G.bossSpawned = false; G.bossShots = [];
    G.buffs = { over: 0, magnet: 0 };
    G.turretShots = 0; G.theme = themeFor(stage).name;
    G.attackHeld = false; resetStickSafe();
    ui.level.classList.add("hidden"); ui.boss.classList.add("hidden");

    // player spawns on open tile in Outpost-ish lower area, far from beacons of others
    const ps = randomOpenTile((x, y) => map.sector[key(x, y)] === 4 && map.beacons.every(b => dist(x, y, b.x, b.y) > 5));
    G.player = { x: ps.x + 0.5, y: ps.y + 0.5, r: 0.32, face: 1, hp: 100, maxHp: 100, lastHit: -99, moving: false, stepT: 0, convTarget: null, invuln: 0,
      lx: ps.x + 0.5, ly: ps.y + 0.5, phase: 0, moveAmt: 0, hop: 0, tilt: 0, faceX: 1, faceY: 0, recoil: 0 };
    G.bolts = []; G.attackCd = 0; G.slashes = [];
    G.cam.x = G.player.x; G.cam.y = G.player.y;

    // civilians
    const civN = 26;
    for (let i = 0; i < civN; i++) {
      const t = randomOpenTile((x, y) => dist(x + 0.5, y + 0.5, G.player.x, G.player.y) > 4);
      const c = makeUnit("civ", t.x, t.y);
      c.cls = rollClass(); c.look = CIV_LOOKS[irand(0, CIV_LOOKS.length - 1)]; c.tint = irand(0, CIV_TINTS.length - 1);
      G.civs.push(c);
    }
    // enemy squads
    const squads = 2 + Math.min(stage, 4);
    const per = 3 + Math.min(Math.floor(stage / 2), 2);
    const commanders = stage >= 2 ? Math.min(1 + Math.floor((stage - 2) / 2), 3) : 0;
    const enemySectors = [0, 1, 2, 3].sort(() => Math.random() - 0.5);
    for (let s = 0; s < squads; s++) {
      const sec = enemySectors[s % 4];
      const b = map.beacons[sec];
      for (let i = 0; i < per; i++) {
        const t = randomOpenTile((x, y) => dist(x, y, b.x, b.y) < 7 && dist(x + 0.5, y + 0.5, G.player.x, G.player.y) > 16);
        const e = makeUnit("enemy", t.x, t.y);
        // guarantee variety: cycle through classes within each squad
        const cycle = ["trooper", "scout", s === 0 ? "blaster" : "brute", s % 2 ? "shield" : "bomber", s === 0 ? "brute" : "blaster"];
        applyClass(e, i < cycle.length ? cycle[i] : rollClass(false));
        e.squad = s; e.home = { x: b.x, y: b.y };
        G.enemies.push(e);
      }
      if (s < commanders) {
        const t = randomOpenTile((x, y) => dist(x, y, b.x, b.y) < 5 && dist(x + 0.5, y + 0.5, G.player.x, G.player.y) > 16);
        const c = makeUnit("enemy", t.x, t.y);
        c.cmd = true; c.cls = "brute"; c.hp = c.maxHp = 9 + stage; c.r = 0.4; c.squad = s; c.home = { x: b.x, y: b.y };
        G.enemies.push(c);
      }
    }
    // start with two loyal followers
    addFollower(G.player.x - 1, G.player.y + 1, true, "trooper");
    addFollower(G.player.x + 1, G.player.y + 1, true, "scout");

    G.state = "playing";
    ui.title.classList.add("hidden"); ui.end.classList.add("hidden"); ui.hud.classList.remove("hidden");
    showToast("Stage " + stage + ": " + themeFor(stage).name + " — capture all 5 sectors!", 3.5);
    if (stage >= 2) spawnWarlord();
    updateHud();
  }

  function addFollower(x, y, silent, cls) {
    const t = nearestOpen(Math.floor(x), Math.floor(y));
    const f = makeUnit("follower", t.x, t.y);
    f.x = clamp(x, 0.5, MAP - 0.5); f.y = clamp(y, 0.5, MAP - 0.5);
    if (circleBlocked(f.x, f.y, f.r)) { f.x = t.x + 0.5; f.y = t.y + 0.5; }
    applyClass(f, cls || "trooper");
    G.followers.push(f);
    G.stats.peakSquad = Math.max(G.stats.peakSquad, G.followers.length);
    return f;
  }

  // ---------------------------------------------------------------- effects
  function burst(x, y, color, n = 12, speed = 3) {
    for (let i = 0; i < n; i++) {
      const a = rand(0, Math.PI * 2), s = rand(0.4, 1) * speed;
      G.particles.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: rand(0.4, 0.8), max: 0.8, color, size: rand(2, 5) });
    }
  }
  function floatText(x, y, text, color, size = 16) {
    G.floats.push({ x, y, text, color, life: 1.2, size });
  }
  function ring(x, y, color, maxR, life = 0.6) { G.rings.push({ x, y, color, r: 0.2, maxR, life, max: life }); }

  function showToast(text, dur = 2.2) {
    ui.toast.textContent = text; ui.toast.classList.remove("hidden"); ui.toast.style.opacity = 1;
    G.toastT = dur;
  }

  // ---------------------------------------------------------------- abilities
  function ownedSectors() { return map ? map.beacons.filter(b => b.owner === 1).length : 0; }
  function pulseCooldownMax() { return Math.max(3.5, 7 - ownedSectors() * 0.6); }

  function doPulse() {
    if (G.state !== "playing" || G.pulseCd > 0) return;
    G.pulseCd = pulseCooldownMax();
    G.stats.pulses++;
    const p = G.player, R = 5 * (1 + 0.25 * G.run.up.pulse);
    ring(p.x, p.y, COL.player, R, 0.7);
    ring(p.x, p.y, "#ffffff", R * 0.7, 0.5);
    G.shake = 0.25;
    Sound.pulse();
    for (const c of [...G.civs]) if (dist(c.x, c.y, p.x, p.y) <= R) convertCiv(c, "player");
    for (const e of G.enemies) {
      if (dist(e.x, e.y, p.x, p.y) <= R) {
        e.stun = 2.2 + 0.6 * G.run.up.pulse; e.hit = 0.3;
        e.hp -= (e.cmd || e.boss ? 2 : 1.5) * (1 + 0.3 * G.run.up.pulse);
        const d = dist(e.x, e.y, p.x, p.y) || 1;
        e.kx = (e.x - p.x) / d * 5; e.ky = (e.y - p.y) / d * 5;
        burst(e.x, e.y, COL.player, 6, 2);
      }
    }
    resolveEnemyDeaths();
  }
  function cycleOrder() {
    if (G.state !== "playing") return;
    G.order = ORDERS[(ORDERS.indexOf(G.order) + 1) % ORDERS.length];
    Sound.order();
    showToast("Order: " + G.order + (innerWidth < 700 ? "" : " — " + ORDER_HINT[G.order]), 2);
    for (const f of G.followers) { f.repathT = 0; f.path = null; }
    updateHud();
  }
  function doDash() {
    if (G.state !== "playing" || G.dashCd > 0) return;
    G.dashT = 1.4; G.dashCd = 5; Sound.dash();
  }

  // ---------------------------------------------------------------- attack
  const ATTACK_CD = 0.4;
  function spawnBolt(x, y, dx, dy, side, dmg, speed, range, big) {
    const l = Math.hypot(dx, dy) || 1;
    G.bolts.push({ x, y, px: x, py: y, vx: dx / l * speed, vy: dy / l * speed, side, dmg, life: range / speed, big: !!big });
  }
  function slashFx(x, y, ang, color) { G.slashes.push({ x, y, ang, color, life: 0.18, max: 0.18 }); }

  function doAttack() {
    if (G.state !== "playing" || G.attackCd > 0) return;
    G.attackCd = attackCooldown();
    G.stats.attacks = (G.stats.attacks || 0) + 1;
    const p = G.player;
    let dx = p.faceX || p.face || 1, dy = p.faceY || 0;
    // auto-aim at nearest enemy within range (prefer ones roughly in front)
    let best = null, bs = Infinity;
    for (const e of G.enemies) {
      const d = dist(e.x, e.y, p.x, p.y);
      if (d > 7.5) continue;
      const dot = ((e.x - p.x) * dx + (e.y - p.y) * dy) / (d || 1);
      const score = d + (dot < -0.2 ? 3 : 0);
      if (score < bs) { bs = score; best = e; }
    }
    if (best) {
      dx = best.x - p.x; dy = best.y - p.y;
      const l = Math.hypot(dx, dy) || 1; dx /= l; dy /= l;
      if (Math.abs(dx) > 0.05) p.face = dx < 0 ? -1 : 1;
      p.faceX = dx; p.faceY = dy;
    }
    const shots = 1 + Math.min(2, G.run.up.twin);
    const baseAng = Math.atan2(dy, dx);
    const bspd = 13 * (1 + 0.12 * G.run.up.rapid);
    for (let i = 0; i < shots; i++) {
      const off = (i - (shots - 1) / 2) * 0.2;
      const a = baseAng + off;
      spawnBolt(p.x + dx * 0.4, p.y + dy * 0.4 - 0.1, Math.cos(a), Math.sin(a), "player", 1.3, bspd, 7.5, true);
    }
    slashFx(p.x + dx * 0.7, p.y + dy * 0.7, Math.atan2(dy, dx), COL.player);
    burst(p.x + dx * 0.6, p.y + dy * 0.6 - 0.1, "#bff6ff", 5, 3);
    p.recoil = 0.12;
    Sound.attack();
  }

  function updateBolts(dt) {
    const p = G.player;
    for (const b of G.bolts) {
      b.px = b.x; b.py = b.y;
      const steps = 3;
      for (let i = 0; i < steps && !b.dead; i++) {
        b.x += b.vx * dt / steps; b.y += b.vy * dt / steps;
        if (isWall(Math.floor(b.x), Math.floor(b.y))) { b.dead = true; burst(b.x, b.y, "#cfd6ea", 4, 2); break; }
        if (b.side === "player") {
          for (const e of G.enemies) {
            if (e.dead) continue;
            if (dist(e.x, e.y, b.x, b.y) < (e.cmd ? 0.6 : 0.5) + (b.big ? 0.1 : 0)) {
              b.dead = true;
              let dmg = b.dmg * (e.cls === "brute" && !e.cmd ? 0.8 : 1);
              if (e.cls === "shield" && !e.cmd) {
                const l2 = Math.hypot(b.vx, b.vy) || 1;
                const facing = e.face === -1 ? -1 : 1;
                // bolt travelling opposite to facing means it hits the front shield
                if ((-b.vx / l2) * facing > 0.3) { dmg *= 0.25; floatText(e.x, e.y - 1.1, "Blocked!", "#cfd8ff", 12); Sound.block(); }
              }
              if (e.boss) dmg *= 0.85;
              e.hp -= dmg;
              e.hit = 0.2;
              const l = Math.hypot(b.vx, b.vy) || 1;
              const kb = (b.big ? 3.2 : 2.0) / (CLASSES[e.cls] ? CLASSES[e.cls].weight : 1);
              e.kx += b.vx / l * kb; e.ky += b.vy / l * kb;
              if (b.big) e.stun = Math.max(e.stun, 0.25);
              burst(b.x, b.y, "#fff3a0", 7, 3);
              floatText(e.x, e.y - 0.7, "-" + dmg.toFixed(1), "#ffe08a", 12);
              Sound.hit();
              break;
            }
          }
        } else {
          let hitU = null;
          for (const f of G.followers) if (dist(f.x, f.y, b.x, b.y) < 0.5) { hitU = f; break; }
          if (hitU) {
            b.dead = true; hitU.hp -= b.dmg; burst(b.x, b.y, "#ffb0b8", 6, 2.5);
          } else if (dist(p.x, p.y, b.x, b.y) < 0.5) {
            b.dead = true; p.hp -= 3.5; p.lastHit = G.time; Sound.hurt(); burst(b.x, b.y, "#ff6070", 6, 2.5);
          }
        }
      }
      b.life -= dt;
      if (b.life <= 0) b.dead = true;
    }
    G.bolts = G.bolts.filter(b => !b.dead);
    for (const s of G.slashes) s.life -= dt;
    G.slashes = G.slashes.filter(s => s.life > 0);
  }

  // blasters fire from mid-range; recruiters convert faster and heal nearby allies
  function unitFire(u, side, dt) {
    if (u.cls !== "blaster" || u.stun > 0) return;
    u.fireT -= dt;
    if (u.fireT > 0) return;
    const targets = side === "player" ? G.enemies : [...G.followers, G.player];
    let best = null, bd = 5.2;
    for (const t of targets) { const d = dist(t.x, t.y, u.x, u.y); if (d < bd && d > 1.1) { bd = d; best = t; } }
    if (!best) return;
    u.fireT = side === "player" ? 1.3 : 1.7;
    spawnBolt(u.x, u.y - 0.1, best.x - u.x, best.y - u.y, side, side === "player" ? 0.8 : 0.6, 10, 6, false);
    if (Math.abs(best.x - u.x) > 0.05) u.face = best.x < u.x ? -1 : 1;
    burst(u.x, u.y - 0.1, side === "player" ? "#bfffb0" : "#ffb0b8", 3, 2);
  }

  function recruitersAndHeals(dt) {
    for (const f of G.followers) {
      if (f.cls !== "recruiter") continue;
      for (const c of G.civs) if (!c.dead && dist(c.x, c.y, f.x, f.y) < 2.0) {
        c.convP += dt / 1.1;
        if (c.convP >= 1) convertCiv(c, "player");
      }
      for (const o of G.followers) if (o !== f && o.hp < o.maxHp && dist(o.x, o.y, f.x, f.y) < 2.5 && !G.enemies.some(e => dist(e.x, e.y, o.x, o.y) < 1.3)) {
        o.hp = Math.min(o.maxHp, o.hp + 0.6 * dt);
        if (Math.random() < dt * 1.5) G.particles.push({ x: o.x + rand(-0.2, 0.2), y: o.y - 0.3, vx: 0, vy: -0.8, life: 0.6, max: 0.6, color: "#9dffcf", size: 3 });
      }
    }
    G.civs = G.civs.filter(c => !c.dead);
    for (const e of G.enemies) {
      if (e.cls !== "recruiter" || e.cmd) continue;
      for (const c of G.civs) if (!c.dead && dist(c.x, c.y, e.x, e.y) < 2.0) {
        c.convE += dt / 1.6;
        if (c.convE >= 1) convertCiv(c, "enemy");
      }
    }
    G.civs = G.civs.filter(c => !c.dead);
  }

  // ---------------------------------------------------------------- conversion
  function convertCiv(c, side) {
    if (c.dead) return;
    c.dead = true;
    if (side === "player") {
      const nf = addFollower(c.x, c.y, false, c.cls);
      G.stats.converted++;
      onPlayerGain("convert", c.x, c.y);
      floatText(c.x, c.y - 0.6, c.cls && c.cls !== "trooper" ? "+1 " + CLASSES[c.cls].name : "+1", COL.follower, 18);
      void nf;
      burst(c.x, c.y, COL.follower, 14, 3);
      ring(c.x, c.y, COL.follower, 1.2, 0.5);
      Sound.convert();
    } else if (G.enemies.length < enemyCap()) {
      const e = makeUnit("enemy", Math.floor(c.x), Math.floor(c.y));
      e.x = c.x; e.y = c.y; e.squad = -1; e.home = { x: Math.floor(c.x), y: Math.floor(c.y) };
      applyClass(e, c.cls);
      G.enemies.push(e);
      floatText(c.x, c.y - 0.6, "Red +1", COL.enemy, 14);
      burst(c.x, c.y, COL.enemy, 10, 2.5);
      Sound.enemyConvert();
    } else {
      // red squads are at full strength: the civilian just flees
      c.convE = 0; burst(c.x, c.y, COL.redciv, 4, 1.5);
    }
  }

  function enemyCap() { return 14 + Math.min(G.stage, 6) * 3; }

  function resolveEnemyDeaths() {
    for (const e of G.enemies) {
      if (e.dead || e.hp > 0) continue;
      e.dead = true;
      if (e.boss) { onBossDefeated(e); continue; }
      // defeated enemies flip to your side more often when outnumbered
      const allies = G.followers.filter(f => dist(f.x, f.y, e.x, e.y) < 3).length + (dist(G.player.x, G.player.y, e.x, e.y) < 3 ? 1 : 0);
      const foes = G.enemies.filter(o => !o.dead && dist(o.x, o.y, e.x, e.y) < 3).length;
      const chance = (e.cmd || e.noFlip || e.cls === "bomber") ? 0.0 : clamp(0.3 + 0.15 * (allies - foes), 0.15, 0.85);
      if (Math.random() < chance) {
        addFollower(e.x, e.y, false, e.cls);
        G.stats.flipped++;
        onPlayerGain("flip", e.x, e.y);
        floatText(e.x, e.y - 0.6, "Flipped!", COL.follower, 16);
        burst(e.x, e.y, COL.follower, 16, 3);
        Sound.flip();
      } else {
        G.stats.lost++;
        if (!e.boss) gainXp(6);
        floatText(e.x, e.y - 0.6, e.cmd ? "Commander down!" : "Defeated", "#ffd0d5", 14);
        burst(e.x, e.y, "#ff8088", 14, 3);
        Sound.fall();
      }
    }
    G.enemies = G.enemies.filter(e => !e.dead);
  }

  // ---------------------------------------------------------------- update
  function update(dt) {
    const p = G.player;
    G.time += dt;

    // --- player movement
    let mx = 0, my = 0;
    const K = G.keys;
    if (K.ArrowLeft || K.KeyA) mx -= 1;
    if (K.ArrowRight || K.KeyD) mx += 1;
    if (K.ArrowUp || K.KeyW) my -= 1;
    if (K.ArrowDown || K.KeyS) my += 1;
    if (G.dashT > 0) G.dashT -= dt;
    if (G.dashCd > 0) G.dashCd -= dt;
    if (G.pulseCd > 0) G.pulseCd -= dt;
    if (G.attackCd > 0) G.attackCd -= dt;
    if (p.recoil > 0) p.recoil -= dt;
    if (G.attackHeld && G.attackCd <= 0) doAttack();
    let analog = 1;
    const ST = G.stick;
    if (!mx && !my && ST.active && Math.hypot(ST.x, ST.y) > 0.12) {
      mx = ST.x; my = ST.y;
      analog = 0.35 + 0.65 * Math.min(1, Math.hypot(ST.x, ST.y)); // gentle slow walk on small deflections
    }
    const speed = 4.6 * (G.dashT > 0 ? 1.8 : 1) * analog * (G.buffs.over > 0 ? 1.3 : 1);
    let moved = false;
    if (mx || my) {
      G.path = [];
      const l = Math.hypot(mx, my);
      steerTo(p, p.x + mx / l, p.y + my / l, dt, speed);
      moved = true;
    } else if (G.path.length) {
      const wp = G.path[0];
      const tx = wp.x + 0.5, ty = wp.y + 0.5;
      const d = dist(p.x, p.y, tx, ty);
      const step = speed * dt;
      if (d <= step) { p.x = tx; p.y = ty; G.path.shift(); }
      else { steerTo(p, tx, ty, dt, speed); if (dist(p.x, p.y, tx, ty) > d + 0.001 && d < 0.6) G.path.shift(); }
      moved = true;
    }
    p.moving = moved;
    if (moved) {
      p.stepT -= dt;
      if (p.stepT <= 0) { p.stepT = G.dashT > 0 ? 0.14 : 0.26; }
      if (G.dashT > 0) G.particles.push({ x: p.x, y: p.y + 0.2, vx: rand(-0.3, 0.3), vy: rand(-0.3, 0.3), life: 0.35, max: 0.35, color: COL.player, size: rand(3, 6) });
    }

    // --- player converts civilians by proximity
    const magnet = G.buffs.magnet > 0;
    let nearest = null, nd = 1.7 * (magnet ? 2 : 1);
    for (const c of G.civs) { const d = dist(c.x, c.y, p.x, p.y); if (d < nd) { nd = d; nearest = c; } }
    for (const c of G.civs) if (c !== nearest) c.convP = Math.max(0, c.convP - dt * 0.6);
    if (nearest) {
      nearest.convP += dt / (0.7 * (magnet ? 0.55 : 1) / (1 + 0.12 * G.run.up.haste));
      if (nearest.convP >= 1) convertCiv(nearest, "player");
    }
    p.convTarget = nearest;

    // --- civilians wander
    for (const c of G.civs) {
      c.wanderT -= dt;
      // flee nearby enemies a little
      let threat = null, td = 3;
      for (const e of G.enemies) { const d = dist(e.x, e.y, c.x, c.y); if (d < td) { td = d; threat = e; } }
      if (threat) {
        steerTo(c, c.x + (c.x - threat.x), c.y + (c.y - threat.y), dt, 1.8);
        c.convE += dt / (threat.cmd ? 2.6 : 3.6);
        if (c.convE >= 1) convertCiv(c, "enemy");
        continue;
      } else c.convE = Math.max(0, c.convE - dt * 0.5);
      if (c.wanderT <= 0) {
        c.wanderT = rand(1.5, 4);
        const a = rand(0, Math.PI * 2), r = rand(1, 4);
        c.tx = clamp(c.x + Math.cos(a) * r, 1, MAP - 1); c.ty = clamp(c.y + Math.sin(a) * r, 1, MAP - 1);
      }
      if (dist(c.x, c.y, c.tx, c.ty) > 0.2) steerTo(c, c.tx, c.ty, dt, 1.0);
    }
    G.civs = G.civs.filter(c => !c.dead);

    // respawn civilians so the map never runs dry
    G.civSpawnT -= dt;
    if (G.civSpawnT <= 0) {
      G.civSpawnT = 6;
      if (G.civs.length < 22) {
        const t = randomOpenTile((x, y) => dist(x, y, p.x, p.y) > 8);
        const c = makeUnit("civ", t.x, t.y);
        c.cls = rollClass(); c.look = CIV_LOOKS[irand(0, CIV_LOOKS.length - 1)]; c.tint = irand(0, CIV_TINTS.length - 1);
        G.civs.push(c);
      }
    }

    updateFollowers(dt);
    updateEnemies(dt);
    combat(dt);
    resolveEnemyDeaths();
    updateSectors(dt);
    separate();
    for (const f of G.followers) unitFire(f, "player", dt);
    for (const e of G.enemies) unitFire(e, "enemy", dt);
    recruitersAndHeals(dt);
    updateBolts(dt);
    resolveEnemyDeaths();
    updateWalkCycles(dt);
    updateExpansion(dt);

    // --- player damage from nearby enemies
    let touching = 0, closeEnemy = false;
    for (const e of G.enemies) {
      const d = dist(e.x, e.y, p.x, p.y);
      if (d < 5) closeEnemy = true;
      if (d < 0.95 && e.stun <= 0) {
        const guarded = G.followers.some(f => dist(f.x, f.y, e.x, e.y) < 1.6);
        touching += (e.cmd ? 2 : 1) * (guarded ? 0.35 : 1);
      }
    }
    if (touching) {
      const dmg = (9 + touching * 4) * dt;
      p.hp -= dmg; p.lastHit = G.time;
      if (Math.random() < dt * 4) { Sound.hurt(); G.shake = Math.max(G.shake, 0.12); burst(p.x, p.y, "#ff6070", 3, 2); }
    } else if (p.hp > 0 && G.time - p.lastHit > 3 && p.hp < p.maxHp) {
      p.hp = Math.min(p.maxHp, p.hp + 7 * dt);
    }
    const danger = p.hp < 30 || (touching && p.hp < 60);
    ui.danger.classList.toggle("hidden", !danger);

    // --- effects
    for (const q of G.particles) { q.life -= dt; q.x += q.vx * dt; q.y += q.vy * dt; q.vx *= 0.92; q.vy *= 0.92; }
    G.particles = G.particles.filter(q => q.life > 0);
    for (const f of G.floats) { f.life -= dt; f.y -= dt * 0.8; }
    G.floats = G.floats.filter(f => f.life > 0);
    for (const r of G.rings) { r.life -= dt; r.r = lerp(r.r, r.maxR, 1 - Math.pow(0.02, dt)); }
    G.rings = G.rings.filter(r => r.life > 0);
    if (G.shake > 0) G.shake -= dt;
    if (G.toastT > 0) { G.toastT -= dt; if (G.toastT <= 0) ui.toast.classList.add("hidden"); }

    // --- win / lose
    if (p.hp <= 0) { p.hp = 0; endGame(false, "Your morale broke under the red squads."); return; }
    if (ownedSectors() === 5) { endGame(true, "All five sectors fly your banner!"); return; }
    if (G.enemies.length === 0) { endGame(true, "Every red squad has been defeated!"); return; }

    updateHud();
  }

  function formationSlot(i, n) {
    // rings around the player
    if (i === 0 && n <= 0) return { x: 0, y: 0 };
    const ringIdx = Math.floor((Math.sqrt(1 + 8 * i / 6) - 1) / 2) ; // rough
    const ring = 1 + Math.floor(i / 8) * 0; // unused
    const perRing = 8;
    const rIdx = Math.floor(i / perRing);
    const idx = i % perRing;
    const count = Math.min(perRing, n - rIdx * perRing);
    const a = (idx / Math.max(1, count)) * Math.PI * 2 + rIdx * 0.4 + Math.PI / 2;
    const rad = 1.3 + rIdx * 0.9;
    return { x: Math.cos(a) * rad, y: Math.sin(a) * rad };
  }

  function updateFollowers(dt) {
    const p = G.player;
    const n = G.followers.length;
    let holdBeacon = null;
    if (G.order === "HOLD") {
      let bd = Infinity;
      for (const b of map.beacons) { const d = dist(b.x, b.y, p.x, p.y); if (d < bd) { bd = d; holdBeacon = b; } }
    }
    G.followers.forEach((f, i) => {
      f.repathT -= dt;
      if (f.stun > 0) { f.stun -= dt; return; }
      // knockback
      if (f.kx || f.ky) {
        const nx = f.x + f.kx * dt, ny = f.y + f.ky * dt;
        if (!circleBlocked(nx, ny, f.r)) { f.x = nx; f.y = ny; }
        f.kx *= 0.85; f.ky *= 0.85; if (Math.abs(f.kx) < 0.05) f.kx = 0; if (Math.abs(f.ky) < 0.05) f.ky = 0;
      }
      // fighting? engage close enemies
      let foe = null, fd = f.fighting ? 4.5 : 2.6;
      if (G.order === "FOLLOW") fd = f.fighting ? 3 : 1.8;
      for (const e of G.enemies) { const d = dist(e.x, e.y, f.x, f.y); if (d < fd) { fd = d; foe = e; } }
      if (foe) {
        f.fighting = true;
        if (f.cls === "blaster" && fd < 2.6 && fd > 0) steerTo(f, f.x - (foe.x - f.x), f.y - (foe.y - f.y), dt, 3.2);
        else if (fd > (f.cls === "blaster" ? 3.8 : 0.8)) steerTo(f, foe.x, foe.y, dt, 4.2 * CLASSES[f.cls].spd);
        f.path = null;
        return;
      }
      f.fighting = false;

      let tx, ty, speed = 4.4 * CLASSES[f.cls].spd * (1 + 0.12 * G.run.up.haste);
      if (G.order === "FOLLOW") {
        const s = formationSlot(i, n);
        tx = p.x + s.x; ty = p.y + s.y;
        const d = dist(f.x, f.y, p.x, p.y);
        if (d > 9) speed = 6.2;
        if (d > 22) { const t = nearestOpen(Math.floor(p.x), Math.floor(p.y)); f.x = t.x + 0.5; f.y = t.y + 0.5; }
      } else if (G.order === "HUNT") {
        // seek civilians, else nearest enemy in range, else follow loosely
        let best = null, bd = 14;
        for (const c of G.civs) { const d = dist(c.x, c.y, f.x, f.y); if (d < bd) { bd = d; best = c; } }
        let foe2 = null, fd2 = 12;
        for (const e of G.enemies) { const d = dist(e.x, e.y, f.x, f.y); if (d < fd2) { fd2 = d; foe2 = e; } }
        if (f.cls === "scout") { bd = 20; fd2 = 16; } // scouts range farther
        if (foe2 && (!best || fd2 < bd + 2)) { tx = foe2.x; ty = foe2.y; }
        else if (best) { tx = best.x; ty = best.y; }
        else { const s = formationSlot(i, n); tx = p.x + s.x * 2; ty = p.y + s.y * 2; }
        if (dist(f.x, f.y, p.x, p.y) > 26) { const s = formationSlot(i, n); tx = p.x + s.x; ty = p.y + s.y; }
      } else {
        const a = (i / Math.max(1, n)) * Math.PI * 2;
        const rad = 1.2 + Math.floor(i / 8) * 0.8;
        tx = holdBeacon.x + 0.5 + Math.cos(a) * rad; ty = holdBeacon.y + 0.5 + Math.sin(a) * rad;
      }

      const dTarget = dist(f.x, f.y, tx, ty);
      if (dTarget < 0.25) { f.path = null; return; }
      // hunt civilians: convert by proximity
      if (G.order === "HUNT") {
        for (const c of G.civs) if (!c.dead && dist(c.x, c.y, f.x, f.y) < 1.3) {
          c.convP += dt / ((f.cls === "recruiter" ? 0.55 : 1.0) / (1 + 0.15 * G.run.up.haste));
          if (c.convP >= 1) convertCiv(c, "player");
        }
      }
      if (dTarget < 2.5) { steerTo(f, tx, ty, dt, speed); f.path = null; return; }
      if (f.repathT <= 0 || !f.path) {
        f.repathT = 0.45 + rand(0, 0.3);
        f.path = findPath(f.x, f.y, tx, ty, 3000); f.pathIdx = 0;
      }
      if (f.path && f.path.length) followPath(f, dt, speed);
      else steerTo(f, tx, ty, dt, speed);
    });
    G.civs = G.civs.filter(c => !c.dead);
  }

  function updateEnemies(dt) {
    const p = G.player;
    for (const e of G.enemies) {
      e.repathT -= dt;
      if (e.hit > 0) e.hit -= dt;
      if (e.kx || e.ky) {
        const nx = e.x + e.kx * dt, ny = e.y + e.ky * dt;
        if (!circleBlocked(nx, ny, e.r)) { e.x = nx; e.y = ny; }
        e.kx *= 0.85; e.ky *= 0.85; if (Math.abs(e.kx) < 0.05) e.kx = 0; if (Math.abs(e.ky) < 0.05) e.ky = 0;
      }
      if (e.stun > 0) { e.stun -= dt; continue; }
      const speed = ((e.cmd ? 2.6 : 3.0) + G.stage * 0.08) * (e.cmd ? 1 : CLASSES[e.cls].spd);

      // fight nearby followers
      let foe = null, fd = e.fighting ? 5 : 3.2;
      for (const f of G.followers) { const d = dist(f.x, f.y, e.x, e.y); if (d < fd) { fd = d; foe = f; } }
      if (foe) {
        e.fighting = true;
        if (e.cls === "blaster" && !e.cmd && fd < 2.6) steerTo(e, e.x - (foe.x - e.x), e.y - (foe.y - e.y), dt, 2.8);
        else if (fd > (e.cls === "blaster" && !e.cmd ? 3.8 : 0.8)) steerTo(e, foe.x, foe.y, dt, speed + 0.6);
        e.path = null; continue;
      }
      e.fighting = false;

      // chase player if close
      const dp = dist(e.x, e.y, p.x, p.y);
      let tx, ty;
      if (dp < (e.cmd ? 9 : 7)) { tx = p.x; ty = p.y; }
      else {
        // seek civilians
        let civ = null, cd = 11;
        for (const c of G.civs) { const d = dist(c.x, c.y, e.x, e.y); if (d < cd) { cd = d; civ = c; } }
        if (civ) { tx = civ.x; ty = civ.y; }
        else {
          // contest: go to a player-owned or neutral beacon, otherwise patrol near home
          if (!e.goal || e.goalT <= 0 || dist(e.x, e.y, e.goal.x, e.goal.y) < 1.5) {
            e.goalT = rand(5, 9);
            const targets = map.beacons.filter(b => b.owner !== 2);
            const b = targets.length && Math.random() < 0.6 ? targets[irand(0, targets.length - 1)] : null;
            if (b) e.goal = { x: b.x + 0.5 + rand(-2, 2), y: b.y + 0.5 + rand(-2, 2) };
            else { const t = randomOpenTile((x, y) => dist(x, y, e.home.x, e.home.y) < 9); e.goal = { x: t.x + 0.5, y: t.y + 0.5 }; }
          }
          e.goalT -= dt;
          tx = e.goal.x; ty = e.goal.y;
        }
      }
      const d = dist(e.x, e.y, tx, ty);
      if (d < 2) { steerTo(e, tx, ty, dt, speed); continue; }
      if (e.repathT <= 0 || !e.path) {
        e.repathT = 0.6 + rand(0, 0.4);
        e.path = findPath(e.x, e.y, tx, ty, 2500); e.pathIdx = 0;
      }
      if (e.path && e.path.length) followPath(e, dt, speed);
      else steerTo(e, tx, ty, dt, speed);
    }
  }

  let clashSoundT = 0;
  function combat(dt) {
    clashSoundT -= dt;
    let clashed = false;
    for (const f of G.followers) {
      let engaged = 0;
      for (const e of G.enemies) {
        const d = dist(e.x, e.y, f.x, f.y);
        if (d < 1.05) {
          engaged++;
          // outnumbering: count nearby allies of each
          const allies = G.followers.filter(o => dist(o.x, o.y, f.x, f.y) < 2.5).length;
          const foes = G.enemies.filter(o => dist(o.x, o.y, e.x, e.y) < 2.5).length;
          const fAdv = 1 + 0.25 * Math.max(0, allies - foes);
          const eAdv = 1 + 0.25 * Math.max(0, foes - allies);
          const fMul = f.cls === "brute" ? 1.45 : f.cls === "scout" ? 0.9 : f.cls === "blaster" ? 0.6 : 1;
          const eMul = e.cls === "brute" ? 1.4 : e.cls === "scout" ? 0.9 : e.cls === "blaster" ? 0.6 : 1;
          e.hp -= 1.1 * fAdv * fMul * dt * (f.stun > 0 ? 0.3 : 1);
          f.hp -= (e.cmd ? 1.0 : 0.75) * eAdv * eMul * dt * (e.stun > 0 ? 0.2 : 1);
          e.hit = 0.15;
          clashed = true;
          if (Math.random() < dt * 8) {
            burst((e.x + f.x) / 2, (e.y + f.y) / 2 - 0.2, "#fff3a0", 2, 2.5);
            // knockback
            const nx = (e.x - f.x) / (d || 1), ny = (e.y - f.y) / (d || 1);
            const fkb = f.cls === "brute" ? 2.2 : 1, ekb = e.cls === "brute" ? 2.2 : 1;
            e.kx += nx * 1.2 * fkb; e.ky += ny * 1.2 * fkb; f.kx -= nx * 0.8 * ekb; f.ky -= ny * 0.8 * ekb;
          }
        }
      }
    }
    if (clashed && clashSoundT <= 0) { Sound.clash(); clashSoundT = 0.25; }
    // followers recover morale out of combat
    for (const f of G.followers) {
      const inFight = G.enemies.some(e => dist(e.x, e.y, f.x, f.y) < 1.3);
      if (!inFight && f.hp < f.maxHp) f.hp = Math.min(f.maxHp, f.hp + 0.4 * dt);
      if (f.hp <= 0 && !f.dead) {
        f.dead = true;
        // defeated followers can be turned red
        if (Math.random() < 0.35) {
          const e = makeUnit("enemy", Math.floor(f.x), Math.floor(f.y));
          e.x = f.x; e.y = f.y; e.squad = -1; e.home = { x: Math.floor(f.x), y: Math.floor(f.y) };
          applyClass(e, f.cls);
          G.enemies.push(e);
          floatText(f.x, f.y - 0.6, "Turned!", COL.enemy, 14);
        } else floatText(f.x, f.y - 0.6, "Lost", "#dddddd", 13);
        burst(f.x, f.y, "#cccccc", 8, 2);
      }
    }
    G.followers = G.followers.filter(f => !f.dead);
    // enemies recover slowly
    for (const e of G.enemies) {
      if (e.stun > 0) continue;
      const inFight = G.followers.some(f => dist(f.x, f.y, e.x, e.y) < 1.3);
      if (e.hp > 0 && !inFight && e.hp < e.maxHp) e.hp = Math.min(e.maxHp, e.hp + 0.2 * dt);
    }
  }

  function separate() {
    const all = [...G.followers, ...G.enemies, ...G.civs];
    for (let i = 0; i < all.length; i++) {
      const a = all[i];
      for (let j = i + 1; j < all.length; j++) {
        const b = all[j];
        const dx = b.x - a.x, dy = b.y - a.y;
        const d2 = dx * dx + dy * dy;
        const min = 0.62;
        if (d2 < min * min && d2 > 0.0001) {
          const d = Math.sqrt(d2), push = (min - d) * 0.5;
          const px = dx / d * push, py = dy / d * push;
          if (!circleBlocked(a.x - px, a.y - py, a.r)) { a.x -= px; a.y -= py; }
          if (!circleBlocked(b.x + px, b.y + py, b.r)) { b.x += px; b.y += py; }
        }
      }
    }
  }

  function updateSectors(dt) {
    const p = G.player;
    for (const b of map.beacons) {
      const bx = b.x + 0.5, by = b.y + 0.5;
      let pf = 0, ef = 0, inSectorF = 0, inSectorE = 0;
      for (const f of G.followers) {
        if (dist(f.x, f.y, bx, by) < CAP_R) pf++;
        if (map.sector[key(clamp(Math.floor(f.x), 0, MAP - 1), clamp(Math.floor(f.y), 0, MAP - 1))] === b.sector) inSectorF++;
      }
      for (const e of G.enemies) {
        if (dist(e.x, e.y, bx, by) < CAP_R) ef += e.cmd ? 2 : 1;
        if (map.sector[key(clamp(Math.floor(e.x), 0, MAP - 1), clamp(Math.floor(e.y), 0, MAP - 1))] === b.sector) inSectorE++;
      }
      const playerNear = dist(p.x, p.y, bx, by) < CAP_R ? 1 : 0;
      let push = 0;
      const pScore = pf + playerNear, eScore = ef;
      if (pScore > eScore && (pf >= 1 || playerNear)) push = 1 * (1 + 0.15 * Math.min(6, pScore - eScore));
      else if (eScore > pScore) push = -1 * (1 + 0.15 * Math.min(6, eScore - pScore));
      // presence: 5+ followers in the sector with majority
      if (inSectorF >= PRESENCE_WIN && inSectorF > inSectorE) push = Math.max(push, 0.8);
      if (inSectorE >= PRESENCE_WIN + 1 && inSectorE > inSectorF + 1) push = Math.min(push, -0.6);
      if (G.time < 12 && push < 0) push = 0; // opening grace period
      if (push === 0 && b.owner === 0) b.prog *= Math.pow(0.8, dt);

      b.prog = clamp(b.prog + push * dt * (push < 0 ? 6 : 11), -100, 100);
      b.push = push;
      if (b.prog >= 100 && b.owner !== 1) {
        b.owner = 1; setSectorOwner(b.sector, 1);
        floatText(bx, by - 1.2, b.name + " captured!", COL.follower, 20);
        showToast("⚑ " + b.name + " captured! Sectors " + ownedSectors() + "/5", 2.5);
        burst(bx, by, COL.follower, 30, 4); ring(bx, by, COL.follower, 6, 0.9);
        Sound.capture();
        b.recruitT = 6;
        b.turretCd = 1;
        gainXp(25);
      } else if (b.prog <= -100 && b.owner !== 2) {
        const was = b.owner;
        b.owner = 2; setSectorOwner(b.sector, 2);
        showToast("✖ " + b.name + (was === 1 ? " lost to the red squads!" : " taken by the red squads!"), 2.5);
        burst(bx, by, COL.enemy, 24, 4);
        Sound.lost();
        b.turretCd = 1;
      } else if (b.owner === 1 && b.prog < 50) { b.owner = 0; setSectorOwner(b.sector, 0); }
      else if (b.owner === 2 && b.prog > -50) { b.owner = 0; setSectorOwner(b.sector, 0); }

      if (b.owner === 1) {
        b.recruitT -= dt;
        if (b.recruitT <= 0) {
          b.recruitT = 14;
          if (G.followers.length < 40) {
            addFollower(bx + rand(-1, 1), by + 1.2, false, rollClass());
            floatText(bx, by - 1, "Recruit +1", COL.follower, 15);
            burst(bx, by, COL.follower, 10, 2);
            Sound.recruit();
          }
        }
      }
      if (b.owner === 2) {
        b.recruitT -= dt;
        if (b.recruitT <= 0) {
          b.recruitT = 30;
          if (G.enemies.length < enemyCap() - 4) {
            const t = nearestOpen(b.x + 1, b.y + 1);
            const e = makeUnit("enemy", t.x, t.y); e.squad = -1; e.home = { x: b.x, y: b.y }; applyClass(e, rollClass(false));
            G.enemies.push(e);
          }
        }
      }
    }
    G.stats.sectors = Math.max(G.stats.sectors, ownedSectors());
    if (!G.bossSpawned && G.stage === 1 && ownedSectors() >= 3) spawnWarlord();
  }

  function setSectorOwner(sector, owner) {
    for (let k = 0; k < MAP * MAP; k++) if (map.sector[k] === sector) map.owner[k] = owner;
    mmDirty = true;
  }

  // ---------------------------------------------------------------- walk animation
  function animUnit(u, dt, rate) {
    const d = dist(u.x, u.y, u.lx ?? u.x, u.ly ?? u.y);
    u.lx = u.x; u.ly = u.y;
    const moving = d > 0.002 && d < 3; // ignore teleports
    const target = moving ? 1 : 0;
    u.moveAmt = lerp(u.moveAmt || 0, target, 1 - Math.pow(moving ? 0.0001 : 0.0005, dt));
    if (moving) u.phase = (u.phase || 0) + dt * rate * (0.8 + Math.min(1.5, d / dt / 4));
    const amp = u.moveAmt;
    u.hop = Math.abs(Math.sin(u.phase || 0)) * amp;          // 0..1 rhythmic hop
    const t = Math.sin(u.phase || 0) * 0.16 * amp;             // side-to-side tilt (radians)
    u.tilt = moving ? t : lerp(u.tilt || 0, 0, 1 - Math.pow(0.0001, dt));
  }
  function updateWalkCycles(dt) {
    animUnit(G.player, dt, 11);
    for (const f of G.followers) animUnit(f, dt, f.cls === "scout" ? 14 : f.cls === "brute" ? 8 : 11);
    for (const e of G.enemies) animUnit(e, dt, e.cls === "scout" ? 14 : e.cls === "brute" ? 8 : 11);
    for (const c of G.civs) animUnit(c, dt, 9);
  }


  // ================================================================ EXPANSION
  const UPGRADES = [
    { id: "twin",  icon: "⋔", name: "Twin Bolts",    max: 2, desc: (l) => l === 0 ? "Attack fires 2 spread bolts" : "Attack fires 3 spread bolts" },
    { id: "rapid", icon: "⚡", name: "Rapid Fire",    max: 4, desc: () => "Faster Attack cooldown & quicker bolts" },
    { id: "pulse", icon: "◉", name: "Mega Pulse",    max: 3, desc: () => "Bigger Convert Pulse, stronger stun & damage" },
    { id: "haste", icon: "»", name: "Squad Haste",   max: 4, desc: () => "Followers move faster & convert quicker" },
    { id: "iron",  icon: "⛨", name: "Iron Morale",   max: 4, desc: () => "+20 max morale for you & your squad, full heal" },
    { id: "vamp",  icon: "♥", name: "Vampiric Rally", max: 3, desc: () => "Converting or flipping units restores your morale" },
    { id: "drop",  icon: "✪", name: "Drop Squad",    max: 99, desc: () => "A Brute, Blaster & Recruiter drop in beside you" },
  ];
  const POWERUPS = {
    med:    { name: "Medpack", color: "#5dff8a", glyph: "+" },
    over:   { name: "Overcharge", color: "#ffd23c", glyph: "⚡" },
    magnet: { name: "Magnet Rally", color: "#3cf0e0", glyph: "◎" },
    pod:    { name: "Reinforcement Pod", color: "#ff9a3c", glyph: "✦" },
  };
  const POWER_KEYS = Object.keys(POWERUPS);

  function resetRun() {
    G.run = { level: 1, xp: 0, xpNext: 30, up: { twin: 0, rapid: 0, pulse: 0, haste: 0, iron: 0, vamp: 0, drop: 0 }, score: 0 };
  }
  function resetStickSafe() { if (typeof resetStick === "function" && G.stick) resetStick(); }
  function attackCooldown() {
    return ATTACK_CD * Math.pow(0.82, G.run.up.rapid) * (G.buffs.over > 0 ? 0.45 : 1);
  }
  function scoreNow() {
    const s = G.stats || { converted: 0, flipped: 0 };
    return s.converted * 10 + s.flipped * 15 + (G.stats ? G.stats.sectors : 0) * 50 + (G.run.level - 1) * 20 + Math.max(0, G.stage - 1) * 100;
  }

  // ---------- saved records
  const Records = { bestStage: 0, bestScore: 0, totalConverted: 0 };
  function loadRecords() {
    try {
      Records.bestStage = +(localStorage.getItem("cb_bestStage") || 0) || 0;
      Records.bestScore = +(localStorage.getItem("cb_bestScore") || 0) || 0;
      Records.totalConverted = +(localStorage.getItem("cb_totalConverted") || 0) || 0;
    } catch (e) {}
    renderTitleRecords();
  }
  function recordsHtml(extra) {
    return (extra || "") + "<span>Best stage <b>" + Records.bestStage + "</b></span><span>Best score <b>" + Records.bestScore + "</b></span><span>Total converted <b>" + Records.totalConverted + "</b></span>";
  }
  function renderTitleRecords() { const el = $("titleRecords"); if (el) el.innerHTML = recordsHtml(); }
  function saveRecords(won) {
    const score = scoreNow();
    const reached = won ? G.stage : Math.max(0, G.stage - 1);
    Records.totalConverted += G.stats.converted;
    Records.bestScore = Math.max(Records.bestScore, score);
    Records.bestStage = Math.max(Records.bestStage, won ? G.stage : reached);
    try {
      localStorage.setItem("cb_bestStage", String(Records.bestStage));
      localStorage.setItem("cb_bestScore", String(Records.bestScore));
      localStorage.setItem("cb_totalConverted", String(Records.totalConverted));
    } catch (e) {}
    const el = $("endRecords");
    if (el) el.innerHTML = recordsHtml("<span>Score <b>" + score + "</b></span><span>Level <b>" + G.run.level + "</b></span><span>Best streak <b>x" + (G.bestStreak || 0) + "</b></span>");
    renderTitleRecords();
  }

  // ---------- XP, levels, streaks
  function gainXp(n) {
    if (!G.run) return;
    G.run.xp += n;
    while (G.run.xp >= G.run.xpNext) {
      G.run.xp -= G.run.xpNext;
      G.run.level++;
      G.run.xpNext = Math.round(G.run.xpNext * 1.35 + 8);
      G.pendingLevels = (G.pendingLevels || 0) + 1;
    }
  }
  function onPlayerGain(kind, x, y) {
    gainXp(kind === "flip" ? 8 : 5);
    // streak
    if (G.streakT > 0) G.streak++; else G.streak = 1;
    G.streakT = 3.2;
    G.bestStreak = Math.max(G.bestStreak || 0, G.streak);
    if (G.streak >= 3) {
      floatText(x, y - 1.3, "x" + G.streak + " STREAK!", "#ffd35a", 18 + Math.min(8, G.streak));
      G.shake = Math.max(G.shake, 0.1);
      Sound.streak(G.streak);
      burst(x, y, "#ffd35a", 6, 2.5);
    }
    if (G.run.up.vamp > 0) {
      const p = G.player;
      p.hp = Math.min(p.maxHp, p.hp + 3 * G.run.up.vamp);
    }
  }

  function openLevelUp() {
    G.pendingLevels--;
    G.state = "levelup";
    G.attackHeld = false; G.keys = {}; resetStickSafe();
    const pool = UPGRADES.filter(u => (G.run.up[u.id] || 0) < u.max);
    const picks = [];
    while (picks.length < 3 && pool.length) picks.push(pool.splice(Math.floor(Math.random() * pool.length), 1)[0]);
    G.upgradeChoices = picks;
    $("lvlNum").textContent = G.run.level;
    const wrap = $("upgradeCards");
    wrap.innerHTML = "";
    picks.forEach((u, i) => {
      const lvl = G.run.up[u.id] || 0;
      const b = document.createElement("button");
      b.className = "ucard"; b.dataset.idx = i;
      b.innerHTML = '<span class="u-key">' + (i + 1) + '</span><span class="u-icon">' + u.icon + '</span><span class="u-name">' + u.name + '</span><span class="u-desc">' + u.desc(lvl) + '</span>' +
        (u.max < 99 ? '<span class="u-lvl">Rank ' + (lvl + 1) + " / " + u.max + "</span>" : "");
      b.addEventListener("pointerdown", (ev) => { ev.preventDefault(); ev.stopPropagation(); Sound.unlock(); pickUpgrade(i); });
      wrap.appendChild(b);
    });
    ui.level.classList.remove("hidden");
    Sound.levelup();
  }
  function pickUpgrade(i) {
    if (G.state !== "levelup" || !G.upgradeChoices || !G.upgradeChoices[i]) return;
    const u = G.upgradeChoices[i];
    applyUpgrade(u.id);
    G.upgradeChoices = null;
    ui.level.classList.add("hidden");
    G.state = "playing";
    floatText(G.player.x, G.player.y - 1.4, u.name + "!", "#ffe27a", 18);
    if (G.pendingLevels > 0) openLevelUp();
  }
  function dropUnits(classes, label) {
    const p = G.player;
    classes.forEach((cls, i) => {
      const a = -Math.PI / 2 + (i - (classes.length - 1) / 2) * 0.9 + Math.PI;
      const f = addFollower(p.x + Math.cos(a) * 1.4, p.y + Math.sin(a) * 1.4 + 0.3, false, cls);
      f.hp = f.maxHp;
      ring(f.x, f.y, "#ffd27a", 1.2, 0.6);
      burst(f.x, f.y - 0.3, "#ffe9a8", 16, 3.5);
      for (let k = 0; k < 6; k++) G.particles.push({ x: f.x + rand(-0.2, 0.2), y: f.y - rand(2, 4), vx: rand(-0.3, 0.3), vy: 5, life: 0.5, max: 0.5, color: "#fff1b8", size: 3 });
    });
    if (label) floatText(p.x, p.y - 1.6, label, "#ffe27a", 17);
  }
  function applyUpgrade(id) {
    const U = G.run.up;
    U[id] = (U[id] || 0) + 1;
    const p = G.player;
    if (id === "iron") {
      p.maxHp += 20; p.hp = p.maxHp;
      for (const f of G.followers) { f.maxHp += 1; f.hp = f.maxHp; }
    } else if (id === "drop") {
      dropUnits(["brute", "blaster", "recruiter"], "Drop Squad!");
    }
    Sound.pickup();
  }

  // ---------- powerup crates
  function spawnCrate() {
    const p = G.player;
    const t = randomOpenTile((x, y) => dist(x + 0.5, y + 0.5, p.x, p.y) > 4 && dist(x + 0.5, y + 0.5, p.x, p.y) < 22 &&
      !G.crates.some(c => dist(c.x, c.y, x + 0.5, y + 0.5) < 4) && map.beacons.every(b => dist(b.x, b.y, x, y) > 2));
    const type = POWER_KEYS[irand(0, POWER_KEYS.length - 1)];
    G.crates.push({ x: t.x + 0.5, y: t.y + 0.5, type, bob: rand(0, 6.28), life: 45 });
    ring(t.x + 0.5, t.y + 0.5, POWERUPS[type].color, 1.2, 0.6);
  }
  function collectCrate(c) {
    const p = G.player, P = POWERUPS[c.type];
    Sound.pickup();
    burst(c.x, c.y, P.color, 22, 3.5);
    ring(c.x, c.y, P.color, 2, 0.6);
    floatText(c.x, c.y - 0.8, P.name + "!", P.color, 17);
    if (c.type === "med") {
      p.hp = Math.min(p.maxHp, p.hp + 40);
      for (const f of G.followers) if (dist(f.x, f.y, p.x, p.y) < 6) f.hp = f.maxHp;
    } else if (c.type === "over") G.buffs.over = 8;
    else if (c.type === "magnet") G.buffs.magnet = 10;
    else if (c.type === "pod") {
      const opts = ["scout", "brute", "blaster", "recruiter"];
      dropUnits([opts[irand(0, 3)], opts[irand(0, 3)]], "Reinforcements!");
    }
    G.cratesCollected = (G.cratesCollected || 0) + 1;
  }

  // ---------- turrets
  const TURRET_RANGE = 7;
  function updateTurrets(dt) {
    const p = G.player;
    for (const b of map.beacons) {
      b.turretAngle = (b.turretAngle || 0) + dt * 1.2;
      if (b.owner !== 1 && b.owner !== 2) continue;
      b.turretCd = (b.turretCd || 0) - dt;
      if (b.turretCd > 0) continue;
      const bx = b.x + 0.5, by = b.y + 0.5;
      let target = null, bd = TURRET_RANGE;
      if (b.owner === 1) {
        for (const e of G.enemies) { const d = dist(e.x, e.y, bx, by); if (d < bd) { bd = d; target = e; } }
      } else {
        for (const f of G.followers) { const d = dist(f.x, f.y, bx, by); if (d < bd) { bd = d; target = f; } }
        const dp = dist(p.x, p.y, bx, by); if (dp < bd) { bd = dp; target = p; }
      }
      if (!target) continue;
      b.turretCd = b.owner === 1 ? 0.9 : 1.3;
      b.aim = Math.atan2(target.y - by, target.x - bx);
      spawnBolt(bx, by - 0.3, target.x - bx, target.y - by, b.owner === 1 ? "player" : "enemy", b.owner === 1 ? 0.7 : 0.5, 11, TURRET_RANGE + 1, false);
      G.turretShots++;
      if (dist(p.x, p.y, bx, by) < 14) Sound.turret();
    }
  }

  // ---------- bombers
  function updateBombers(dt) {
    const p = G.player;
    for (const e of G.enemies) {
      if (e.cls !== "bomber" || e.cmd || e.boss || e.dead) continue;
      const near = dist(e.x, e.y, p.x, p.y) < 1.8 || G.followers.some(f => dist(f.x, f.y, e.x, e.y) < 1.6);
      if (e.fuse === undefined) e.fuse = -1;
      if (e.fuse < 0 && near && e.stun <= 0) e.fuse = 0.9;
      if (e.fuse >= 0) {
        e.fuse -= dt;
        if (Math.random() < dt * 20) G.particles.push({ x: e.x + rand(-0.2, 0.2), y: e.y - 0.8, vx: rand(-1, 1), vy: -1.5, life: 0.3, max: 0.3, color: "#ffd35a", size: 3 });
        if (e.fuse <= 0) {
          e.fuse = -1;
          const R = 2.4;
          ring(e.x, e.y, "#ff8a3c", R, 0.5);
          burst(e.x, e.y, "#ff8a3c", 26, 4);
          Sound.boom();
          G.shake = Math.max(G.shake, 0.25);
          const dp = dist(e.x, e.y, p.x, p.y);
          if (dp < R) { p.hp -= 14 * (1 - dp / R) + 4; p.lastHit = G.time; }
          for (const f of G.followers) {
            const d = dist(e.x, e.y, f.x, f.y);
            if (d < R) { f.hp -= 1.6; const l = d || 1; f.kx += (f.x - e.x) / l * 5; f.ky += (f.y - e.y) / l * 5; }
          }
          e.hp = 0; e.noFlip = true;
        }
      }
    }
  }

  // ---------- Rival Warlord boss
  function spawnWarlord() {
    if (G.bossSpawned) return;
    G.bossSpawned = true;
    const cit = map.beacons[3];
    const t = nearestOpen(cit.x + 2, cit.y + 2);
    const w = makeUnit("enemy", t.x, t.y);
    w.boss = true; w.cmd = true; w.cls = "brute";
    w.maxHp = w.hp = 70 + G.stage * 15;
    w.r = 0.55;
    w.squad = -2; w.home = { x: cit.x, y: cit.y };
    w.atkT = 3; w.slam = null; w.phase2 = false;
    G.enemies.push(w);
    G.boss = w;
    showToast("👑 The Rival Warlord enters the Citadel!", 3);
    Sound.bossRoar();
    ring(w.x, w.y, "#ff2a4a", 4, 1);
  }
  function updateBoss(dt) {
    const w = G.boss;
    if (!w || w.dead || !G.enemies.includes(w)) return;
    const p = G.player;
    if (w.slam) {
      w.slam.t -= dt;
      if (w.slam.t <= 0) {
        const s = w.slam; w.slam = null;
        ring(s.x, s.y, "#ff5a3c", s.r, 0.6);
        burst(s.x, s.y, "#ff8a5c", 30, 5);
        Sound.boom();
        G.shake = Math.max(G.shake, 0.45);
        const dp = dist(s.x, s.y, p.x, p.y);
        if (dp < s.r) { p.hp -= 18; p.lastHit = G.time; }
        for (const f of G.followers) if (dist(s.x, s.y, f.x, f.y) < s.r) { f.hp -= 2; f.stun = Math.max(f.stun, 0.6); }
      }
    }
    if (w.stun > 0) return;
    w.atkT -= dt;
    if (w.atkT > 0) return;
    const dp = dist(w.x, w.y, p.x, p.y);
    if (dp > 12) { w.atkT = 0.5; return; }
    const enraged = w.hp < w.maxHp * 0.5;
    w.atkT = enraged ? 2.0 : 3.0;
    if (Math.random() < 0.5 && dp < 6) {
      // telegraphed ring slam centered on the player
      w.slam = { x: p.x, y: p.y, r: 3.0, t: 1.0, max: 1.0 };
    } else {
      // 3-bolt fan (5 when enraged)
      const a0 = Math.atan2(p.y - w.y, p.x - w.x);
      const n = enraged ? 5 : 3;
      for (let i = 0; i < n; i++) {
        const a = a0 + (i - (n - 1) / 2) * 0.24;
        spawnBolt(w.x, w.y - 0.2, Math.cos(a), Math.sin(a), "enemy", 1, 8, 10, false);
      }
      Sound.attack();
    }
  }
  function onBossDefeated(w) {
    G.boss = null;
    G.stats.lost++;
    gainXp(60);
    showToast("👑 The Rival Warlord is defeated! His guard joins you!", 3.5);
    floatText(w.x, w.y - 1.5, "WARLORD DOWN!", "#ffd35a", 24);
    Sound.bossDown();
    G.shake = 0.6;
    for (let i = 0; i < 5; i++) { ring(w.x, w.y, i % 2 ? "#7dff5a" : "#ffd35a", 2 + i * 1.5, 0.8 + i * 0.15); }
    burst(w.x, w.y, "#ffd35a", 60, 6);
    burst(w.x, w.y, COL.follower, 40, 5);
    const classes = ["brute", "blaster", "scout", "recruiter", "trooper", "scout"];
    classes.forEach((cls, i) => {
      const a = i / classes.length * Math.PI * 2;
      const f = addFollower(w.x + Math.cos(a) * 1.6, w.y + Math.sin(a) * 1.6, false, cls);
      burst(f.x, f.y, COL.follower, 8, 2);
    });
    G.stats.flipped += classes.length;
    ui.boss.classList.add("hidden");
  }

  // ---------- per-frame expansion update
  function updateExpansion(dt) {
    const p = G.player;
    if (G.buffs.over > 0) G.buffs.over -= dt;
    if (G.buffs.magnet > 0) G.buffs.magnet -= dt;
    if (G.streakT > 0) { G.streakT -= dt; if (G.streakT <= 0) G.streak = 0; }

    // crates
    G.crateT -= dt;
    if (G.crateT <= 0) { G.crateT = 11; if (G.crates.length < 3) spawnCrate(); }
    for (const c of G.crates) {
      c.life -= dt;
      if (!c.taken && dist(c.x, c.y, p.x, p.y) < 0.9) { c.taken = true; collectCrate(c); }
    }
    G.crates = G.crates.filter(c => !c.taken && c.life > 0);

    updateTurrets(dt);
    updateBombers(dt);
    updateBoss(dt);
    resolveEnemyDeaths();

    if (G.pendingLevels > 0 && G.state === "playing" && p.hp > 0) openLevelUp();
  }

  function updateExpansionHud() {
    const xpPct = clamp(G.run.xp / G.run.xpNext * 100, 0, 100);
    ui.xpFill.style.width = xpPct + "%";
    ui.lvl.textContent = "Lv " + G.run.level;
    const sb = ui.streak;
    if (G.streak >= 2 && G.streakT > 0) { sb.classList.remove("hidden"); sb.textContent = "x" + G.streak + " streak"; }
    else sb.classList.add("hidden");
    const w = G.boss;
    if (w && !w.dead && G.enemies.includes(w)) {
      ui.boss.classList.remove("hidden");
      ui.bossFill.style.width = clamp(w.hp / w.maxHp * 100, 0, 100) + "%";
    } else ui.boss.classList.add("hidden");
    let html = "";
    if (G.buffs.over > 0) html += '<div class="buff over">⚡ Overcharge ' + Math.ceil(G.buffs.over) + "s</div>";
    if (G.buffs.magnet > 0) html += '<div class="buff magnet">◎ Magnet Rally ' + Math.ceil(G.buffs.magnet) + "s</div>";
    if (ui.buffs.innerHTML !== html) ui.buffs.innerHTML = html;
  }

  // ---------- expansion drawing
  function drawExpansionBelow(X, Y, tile) {
    const t = performance.now() / 1000;
    // turret range hints + rotating rings drawn with beacons later
    for (const c of G.crates) {
      const bob = Math.sin(t * 3 + c.bob) * tile * 0.12;
      const px = X(c.x), py = Y(c.y) + bob;
      const P = POWERUPS[c.type];
      const s = tile * 0.34;
      ctx.save();
      ctx.globalAlpha = c.life < 5 ? 0.4 + 0.6 * Math.abs(Math.sin(t * 6)) : 1;
      ctx.fillStyle = "rgba(0,0,0,.35)";
      ctx.beginPath(); ctx.ellipse(X(c.x), Y(c.y) + tile * 0.3, s * 0.9, s * 0.35, 0, 0, Math.PI * 2); ctx.fill();
      ctx.translate(px, py); ctx.rotate(Math.PI / 4);
      ctx.shadowColor = P.color; ctx.shadowBlur = 16;
      ctx.fillStyle = P.color;
      ctx.fillRect(-s / 1.4, -s / 1.4, s * 1.4, s * 1.4);
      ctx.shadowBlur = 0;
      ctx.fillStyle = "rgba(255,255,255,.45)";
      ctx.fillRect(-s / 1.4, -s / 1.4, s * 0.5, s * 0.5);
      ctx.restore();
      ctx.save();
      ctx.fillStyle = "#1a1206"; ctx.font = "bold " + Math.round(tile * 0.32) + "px sans-serif";
      ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.fillText(P.glyph, px, py + 1);
      ctx.restore();
    }
    // boss slam telegraph
    const w = G.boss;
    if (w && w.slam) {
      const s = w.slam;
      const frac = 1 - s.t / s.max;
      ctx.save();
      ctx.fillStyle = "rgba(255,60,40," + (0.15 + 0.2 * frac) + ")";
      ctx.beginPath(); ctx.arc(X(s.x), Y(s.y), s.r * tile, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = "rgba(255,90,60,.95)"; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(X(s.x), Y(s.y), s.r * tile, 0, Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = "rgba(255,220,120,.9)";
      ctx.beginPath(); ctx.arc(X(s.x), Y(s.y), s.r * tile * frac, 0, Math.PI * 2); ctx.stroke();
      ctx.restore();
    }
  }
  function drawTurret(b, X, Y, tile) {
    if (b.owner !== 1 && b.owner !== 2) return;
    const bx = X(b.x + 0.5), by = Y(b.y + 0.5);
    const col = b.owner === 1 ? "#3ce66e" : "#ff4055";
    const R = tile * 1.25;
    const a = b.turretAngle || 0;
    ctx.save();
    ctx.strokeStyle = col; ctx.lineWidth = 3;
    ctx.globalAlpha = 0.85;
    for (let i = 0; i < 3; i++) {
      const st = a + i * Math.PI * 2 / 3;
      ctx.beginPath(); ctx.arc(bx, by + tile * 0.1, R, st, st + 1.2); ctx.stroke();
    }
    // turret barrels
    const aim = b.aim !== undefined ? b.aim : a;
    ctx.strokeStyle = col; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(bx, by - tile * 0.1); ctx.lineTo(bx + Math.cos(aim) * R * 0.9, by - tile * 0.1 + Math.sin(aim) * R * 0.5); ctx.stroke();
    ctx.restore();
  }
  function drawExpansionUnits(u, X, Y, tile) {
    // bomber fuse telegraph + shield glow handled in drawAccents; boss aura here
    if (u.boss) {
      const px = X(u.x), py = Y(u.y);
      const pulse = 0.6 + 0.4 * Math.sin(performance.now() / 180);
      ctx.save();
      ctx.strokeStyle = "rgba(255,60,90," + (0.5 + 0.4 * pulse) + ")"; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.ellipse(px, py + tile * 0.3, tile * 0.9, tile * 0.35, 0, 0, Math.PI * 2); ctx.stroke();
      ctx.restore();
    }
    if (u.cls === "bomber" && u.fuse >= 0 && !u.boss) {
      const px = X(u.x), py = Y(u.y);
      const frac = 1 - u.fuse / 0.9;
      ctx.save();
      ctx.strokeStyle = "rgba(255,140,60," + (0.5 + 0.5 * Math.abs(Math.sin(performance.now() / (120 - frac * 80)))) + ")";
      ctx.lineWidth = 3;
      ctx.setLineDash([5, 4]);
      ctx.beginPath(); ctx.arc(px, py, 2.4 * tile, 0, Math.PI * 2); ctx.stroke();
      ctx.restore();
    }
  }
  function drawPlayerAuras(X, Y, tile) {
    const p = G.player;
    if (!p || G.state === "title") return;
    const px = X(p.x), py = Y(p.y);
    if (G.buffs && G.buffs.over > 0) {
      ctx.save();
      ctx.strokeStyle = "rgba(255,220,90,.85)"; ctx.lineWidth = 3;
      ctx.shadowColor = "#ffd23c"; ctx.shadowBlur = 14;
      ctx.beginPath(); ctx.arc(px, py, tile * (0.62 + 0.06 * Math.sin(performance.now() / 90)), 0, Math.PI * 2); ctx.stroke();
      ctx.restore();
    }
    if (G.buffs && G.buffs.magnet > 0) {
      ctx.save();
      ctx.strokeStyle = "rgba(60,240,224,.5)"; ctx.lineWidth = 2;
      ctx.setLineDash([6, 6]);
      ctx.beginPath(); ctx.arc(px, py, 1.7 * 2 * tile, 0, Math.PI * 2); ctx.stroke();
      ctx.restore();
    }
  }

  // ---------------------------------------------------------------- end screens
  function fmtTime(t) { const m = Math.floor(t / 60), s = Math.floor(t % 60); return m + ":" + String(s).padStart(2, "0"); }

  function endGame(won, reason) {
    G.state = won ? "victory" : "defeat";
    G.path = [];
    ui.danger.classList.add("hidden");
    if (won) Sound.victory(); else Sound.defeat();
    ui.endTitle.textContent = won ? "Victory!" : "Defeated";
    ui.endTitle.style.background = won ? "linear-gradient(90deg,#3fe3ff,#7dff5a)" : "linear-gradient(90deg,#ff4d5e,#ffb35a)";
    ui.endTitle.style.webkitBackgroundClip = "text"; ui.endTitle.style.backgroundClip = "text";
    ui.endReason.textContent = reason;
    const s = G.stats;
    ui.endStats.innerHTML =
      "<span>Time <b>" + fmtTime(G.time) + "</b></span>" +
      "<span>Converted <b>" + s.converted + "</b></span>" +
      "<span>Peak squad <b>" + s.peakSquad + "</b></span>" +
      "<span>Sectors held <b>" + ownedSectors() + "/5</b></span>" +
      "<span>Enemies flipped <b>" + s.flipped + "</b></span>" +
      "<span>Stage <b>" + G.stage + "</b></span>";
    saveRecords(won);
    ui.next.classList.toggle("hidden", !won);
    ui.again.classList.toggle("hidden", !won);
    ui.retry.classList.toggle("hidden", won);
    setTimeout(() => ui.end.classList.remove("hidden"), 700);
  }

  // ---------------------------------------------------------------- HUD
  function updateHud() {
    const p = G.player;
    ui.stage.textContent = "Stage " + G.stage;
    ui.sectors.textContent = "Sectors " + ownedSectors() + "/5";
    const pct = clamp(p.hp / p.maxHp * 100, 0, 100);
    ui.hpFill.style.width = pct + "%";
    ui.hpText.textContent = "Morale " + Math.ceil(pct);
    ui.hpBar.classList.toggle("low", pct < 30);
    ui.squad.textContent = G.followers.length;
    ui.civ.textContent = G.civs.length;
    ui.enemy.textContent = G.enemies.length;
    ui.time.textContent = fmtTime(G.time);
    ui.order.textContent = G.order;
    ui.orderSub.textContent = G.order;
    setCd(ui.btnPulse, G.pulseCd / pulseCooldownMax());
    setCd(ui.btnDash, G.dashCd / 5);
    if (ui.btnAttack) setCd(ui.btnAttack, G.attackCd / ATTACK_CD);
    if (G.run && ui.xpFill) updateExpansionHud();
  }
  function setCd(btn, frac) {
    frac = clamp(frac, 0, 1);
    btn.querySelector(".cd").style.height = (frac * 100) + "%";
    btn.classList.toggle("cooling", frac > 0);
  }

  // ---------------------------------------------------------------- rendering
  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = window.innerWidth, h = window.innerHeight;
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
    const portrait = h > w;
    const tilesAcross = portrait ? 11 : (h < 480 ? 20 : 22);
    G.view = { w, h, dpr, tile: clamp(w / tilesAcross, 26, 64) };
    // minimap size
    const mmSize = w < 700 || h < 480 ? 104 : 168;
    mm.style.width = mmSize + "px"; mm.style.height = mmSize + "px";
    mm.width = MAP * 3; mm.height = MAP * 3;
    mmDirty = true;
  }

  function draw() {
    const { w, h, dpr, tile } = G.view;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = "#070a12";
    ctx.fillRect(0, 0, w, h);
    if (!map || !G.player) return;

    // camera
    const halfW = w / tile / 2, halfH = h / tile / 2;
    const cam = G.cam;
    cam.x = lerp(cam.x, G.player.x, 0.15); cam.y = lerp(cam.y, G.player.y, 0.15);
    let cx = MAP > halfW * 2 ? clamp(cam.x, halfW, MAP - halfW) : MAP / 2;
    let cy = MAP > halfH * 2 ? clamp(cam.y, halfH, MAP - halfH) : MAP / 2;
    if (G.shake > 0) { cx += rand(-1, 1) * G.shake * 0.4; cy += rand(-1, 1) * G.shake * 0.4; }
    const ox = w / 2 - cx * tile, oy = h / 2 - cy * tile;
    G.view.ox = ox; G.view.oy = oy;
    const X = (x) => ox + x * tile, Y = (y) => oy + y * tile;

    // terrain
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(floorCanvas, ox, oy, MAP * tile, MAP * tile);

    // ownership overlay
    const x0 = Math.max(0, Math.floor(-ox / tile)), y0 = Math.max(0, Math.floor(-oy / tile));
    const x1 = Math.min(MAP - 1, Math.ceil((w - ox) / tile)), y1 = Math.min(MAP - 1, Math.ceil((h - oy) / tile));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const k = key(x, y);
      if (map.wall[k] || !map.owner[k]) continue;
      ctx.fillStyle = map.owner[k] === 1 ? "rgba(60,230,110,0.20)" : "rgba(255,60,80,0.20)";
      ctx.fillRect(X(x), Y(y), tile + 0.5, tile + 0.5);
    }

    // sector names on floor
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    for (const b of map.beacons) {
      ctx.font = "bold " + Math.round(tile * 0.9) + "px sans-serif";
      ctx.fillStyle = "rgba(255,255,255,0.07)";
      ctx.fillText(b.name.toUpperCase(), X(b.x + 0.5), Y(b.y + 4.5));
    }

    // path preview
    if (G.state === "playing" && G.path.length) {
      const t = performance.now() / 300;
      ctx.fillStyle = "rgba(63,227,255,0.75)";
      G.path.forEach((n, i) => {
        const pulse = 0.8 + 0.2 * Math.sin(t - i * 0.4);
        ctx.beginPath(); ctx.arc(X(n.x + 0.5), Y(n.y + 0.5), tile * 0.11 * pulse, 0, Math.PI * 2); ctx.fill();
      });
      const last = G.path[G.path.length - 1];
      ctx.strokeStyle = "rgba(63,227,255,0.9)"; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(X(last.x + 0.5), Y(last.y + 0.5), tile * 0.32, 0, Math.PI * 2); ctx.stroke();
    }

    drawExpansionBelow(X, Y, tile);

    // beacons
    for (const b of map.beacons) { drawBeacon(b, X, Y, tile); drawTurret(b, X, Y, tile); }

    // rings
    for (const r of G.rings) {
      ctx.globalAlpha = clamp(r.life / r.max, 0, 1);
      ctx.strokeStyle = r.color; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.arc(X(r.x), Y(r.y), r.r * tile, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.globalAlpha = 1;

    // units sorted by y
    const units = [];
    for (const c of G.civs) units.push(c);
    for (const f of G.followers) units.push(f);
    for (const e of G.enemies) units.push(e);
    units.push({ kind: "player", ...G.player, ref: G.player });
    units.sort((a, b) => a.y - b.y);
    drawPlayerAuras(X, Y, tile);
    for (const u of units) {
      if (u.x < cx - halfW - 2 || u.x > cx + halfW + 2 || u.y < cy - halfH - 2 || u.y > cy + halfH + 2) continue;
      drawExpansionUnits(u, X, Y, tile);
      drawUnit(u, X, Y, tile);
    }

    drawBolts(X, Y, tile);

    // conversion ring on player target
    const ct = G.player.convTarget;
    if (ct && !ct.dead && G.state === "playing") {
      ctx.strokeStyle = "rgba(125,255,90,0.9)"; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(X(ct.x), Y(ct.y), tile * 0.5, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * clamp(ct.convP, 0, 1)); ctx.stroke();
    }

    // particles
    for (const q of G.particles) {
      ctx.globalAlpha = clamp(q.life / q.max, 0, 1);
      ctx.fillStyle = q.color;
      ctx.fillRect(X(q.x) - q.size / 2, Y(q.y) - q.size / 2, q.size, q.size);
    }
    ctx.globalAlpha = 1;

    // floating text
    for (const f of G.floats) {
      ctx.globalAlpha = clamp(f.life / 0.6, 0, 1);
      ctx.font = "bold " + f.size + "px sans-serif";
      ctx.lineWidth = 3; ctx.strokeStyle = "rgba(0,0,0,.7)";
      ctx.strokeText(f.text, X(f.x), Y(f.y));
      ctx.fillStyle = f.color; ctx.fillText(f.text, X(f.x), Y(f.y));
    }
    ctx.globalAlpha = 1;

    // order indicator above player
    if (G.state === "playing") {
      ctx.font = "bold " + Math.max(10, Math.round(tile * 0.28)) + "px sans-serif";
      ctx.fillStyle = "rgba(63,227,255,.9)";
      ctx.fillText(G.order, X(G.player.x), Y(G.player.y) + tile * 0.78);
    }

    // low health vignette
    if (G.player.hp < 35 && G.state === "playing") {
      const a = (1 - G.player.hp / 35) * (0.35 + 0.15 * Math.sin(performance.now() / 150));
      const grd = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.35, w / 2, h / 2, Math.max(w, h) * 0.7);
      grd.addColorStop(0, "rgba(255,0,30,0)"); grd.addColorStop(1, "rgba(255,0,30," + a + ")");
      ctx.fillStyle = grd; ctx.fillRect(0, 0, w, h);
    }

    drawMinimap();
  }

  function drawBeacon(b, X, Y, tile) {
    const bx = X(b.x + 0.5), by = Y(b.y + 0.5);
    const col = b.owner === 1 ? "#3ce66e" : b.owner === 2 ? "#ff4055" : "#cfd6ea";
    // capture radius
    ctx.strokeStyle = b.owner === 1 ? "rgba(60,230,110,.35)" : b.owner === 2 ? "rgba(255,64,85,.35)" : "rgba(255,255,255,.18)";
    ctx.setLineDash([6, 6]); ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(bx, by, CAP_R * tile, 0, Math.PI * 2); ctx.stroke();
    ctx.setLineDash([]);
    // base
    ctx.fillStyle = "rgba(0,0,0,.35)";
    ctx.beginPath(); ctx.ellipse(bx, by + tile * 0.25, tile * 0.55, tile * 0.22, 0, 0, Math.PI * 2); ctx.fill();
    // pole
    ctx.fillStyle = "#aab3cc"; ctx.fillRect(bx - tile * 0.05, by - tile * 1.3, tile * 0.1, tile * 1.55);
    // flag waving
    const t = performance.now() / 250;
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.moveTo(bx + tile * 0.05, by - tile * 1.3);
    for (let i = 0; i <= 6; i++) { const fx = i / 6; ctx.lineTo(bx + tile * 0.05 + fx * tile * 0.8, by - tile * 1.3 + tile * 0.22 + Math.sin(t + fx * 4) * tile * 0.06); }
    for (let i = 6; i >= 0; i--) { const fx = i / 6; ctx.lineTo(bx + tile * 0.05 + fx * tile * 0.8, by - tile * 1.3 + tile * 0.45 + Math.sin(t + fx * 4) * tile * 0.06); }
    ctx.closePath(); ctx.fill();
    // capture ring
    ctx.lineWidth = 5;
    ctx.strokeStyle = "rgba(0,0,0,.45)";
    ctx.beginPath(); ctx.arc(bx, by - tile * 0.3, tile * 0.62, 0, Math.PI * 2); ctx.stroke();
    if (Math.abs(b.prog) > 0.5) {
      ctx.strokeStyle = b.prog > 0 ? "#3ce66e" : "#ff4055";
      const frac = Math.abs(b.prog) / 100;
      ctx.beginPath(); ctx.arc(bx, by - tile * 0.3, tile * 0.62, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * frac); ctx.stroke();
    } else if (b.owner !== 0) {
      ctx.strokeStyle = col;
      ctx.beginPath(); ctx.arc(bx, by - tile * 0.3, tile * 0.62, 0, Math.PI * 2); ctx.stroke();
    }
    // label
    ctx.font = "bold " + Math.max(11, Math.round(tile * 0.32)) + "px sans-serif";
    ctx.lineWidth = 3; ctx.strokeStyle = "rgba(0,0,0,.7)";
    const label = b.name + (b.owner === 1 ? " ✓" : b.owner === 2 ? " ✖" : "");
    ctx.strokeText(label, bx, by + tile * 0.7);
    ctx.fillStyle = col; ctx.fillText(label, bx, by + tile * 0.7);
  }

  // class accent colours
  const ACCENT = { scout: "#ffe14d", brute: "#c9d2e8", blaster: "#ff9a3c", recruiter: "#7dffcf" };

  function drawAccents(u, wid, hgt, tile) {
    // local coords: feet at (0, 0), head top around -hgt*0.95
    const cls = u.cls || "trooper";
    const top = -hgt * 0.95;
    if (u.kind === "civ") {
      const look = u.look || "none";
      if (look === "hat") {
        ctx.fillStyle = "#8a5a2b";
        ctx.fillRect(-wid * 0.42, top - hgt * 0.04, wid * 0.84, hgt * 0.06);
        ctx.fillRect(-wid * 0.26, top - hgt * 0.2, wid * 0.52, hgt * 0.18);
      } else if (look === "cap") {
        ctx.fillStyle = "#3b6fd8";
        ctx.fillRect(-wid * 0.3, top - hgt * 0.08, wid * 0.6, hgt * 0.1);
        ctx.fillRect(wid * 0.2, top - hgt * 0.02, wid * 0.28, hgt * 0.05);
      } else if (look === "pack") {
        ctx.fillStyle = "#a0663a";
        ctx.fillRect(-wid * 0.5, -hgt * 0.62, wid * 0.2, hgt * 0.3);
      } else if (look === "scarf") {
        ctx.fillStyle = "#e0455a";
        ctx.fillRect(-wid * 0.3, -hgt * 0.66, wid * 0.6, hgt * 0.08);
        ctx.fillRect(wid * 0.14, -hgt * 0.6, wid * 0.1, hgt * 0.22);
      }
      // small class hint badge above head
      if (cls !== "trooper") {
        ctx.fillStyle = ACCENT[cls];
        ctx.beginPath(); ctx.arc(0, top - hgt * 0.3, Math.max(2, tile * 0.06), 0, Math.PI * 2); ctx.fill();
      }
      return;
    }
    if (cls === "scout") {
      // headband / visor with a fluttering tail
      ctx.fillStyle = ACCENT.scout;
      ctx.fillRect(-wid * 0.31, top + hgt * 0.1, wid * 0.62, hgt * 0.07);
      const fl = Math.sin(performance.now() / 90 + (u.bob || 0)) * hgt * 0.04;
      ctx.beginPath(); ctx.moveTo(-wid * 0.3, top + hgt * 0.1); ctx.lineTo(-wid * 0.58, top + hgt * 0.06 + fl); ctx.lineTo(-wid * 0.52, top + hgt * 0.2 + fl); ctx.lineTo(-wid * 0.3, top + hgt * 0.17); ctx.closePath(); ctx.fill();
      ctx.fillStyle = "rgba(255,255,255,.85)";
      ctx.fillRect(-wid * 0.2, top + hgt * 0.115, wid * 0.4, hgt * 0.025);
    } else if (cls === "brute") {
      // beefy pauldrons + shield plate
      ctx.fillStyle = "#8d99b8";
      ctx.beginPath(); ctx.ellipse(-wid * 0.36, -hgt * 0.6, wid * 0.2, hgt * 0.11, -0.3, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.ellipse(wid * 0.36, -hgt * 0.6, wid * 0.2, hgt * 0.11, 0.3, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#d7def0";
      ctx.fillRect(-wid * 0.2, -hgt * 0.52, wid * 0.4, hgt * 0.2);
      ctx.strokeStyle = "#5d6780"; ctx.lineWidth = 1.5; ctx.strokeRect(-wid * 0.2, -hgt * 0.52, wid * 0.4, hgt * 0.2);
    } else if (cls === "blaster") {
      // glowing visor + arm cannon
      ctx.save();
      ctx.shadowColor = "#ffb347"; ctx.shadowBlur = 8;
      ctx.fillStyle = "#ffd27a";
      ctx.fillRect(-wid * 0.24, top + hgt * 0.12, wid * 0.48, hgt * 0.06);
      ctx.restore();
      ctx.fillStyle = "#6b7288";
      ctx.fillRect(wid * 0.36, -hgt * 0.5, wid * 0.3, hgt * 0.12);
      ctx.fillStyle = ACCENT.blaster;
      ctx.fillRect(wid * 0.6, -hgt * 0.49, wid * 0.08, hgt * 0.1);
    } else if (cls === "bomber" && u.kind === "enemy") {
      // sparking fuse on top of head + orange belt
      const fy = top - hgt * 0.05;
      ctx.strokeStyle = "#3a2a1a"; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(0, top); ctx.quadraticCurveTo(wid * 0.2, fy - hgt * 0.12, wid * 0.32, fy - hgt * 0.2); ctx.stroke();
      const spark = 0.6 + 0.4 * Math.random();
      ctx.fillStyle = "rgba(255,220,90," + spark + ")";
      ctx.beginPath(); ctx.arc(wid * 0.32, fy - hgt * 0.2, Math.max(2, tile * 0.07) * spark, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#ff8a3c";
      ctx.fillRect(-wid * 0.28, -hgt * 0.45, wid * 0.56, hgt * 0.1);
      return;
    }
    if (cls === "shield" && u.kind !== "civ") {
      // front shield plate
      ctx.save();
      ctx.fillStyle = "#9fb3d9"; ctx.strokeStyle = "#e6eeff"; ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(wid * 0.34, -hgt * 0.66); ctx.lineTo(wid * 0.72, -hgt * 0.6); ctx.lineTo(wid * 0.72, -hgt * 0.22);
      ctx.quadraticCurveTo(wid * 0.53, -hgt * 0.02, wid * 0.34, -hgt * 0.22); ctx.closePath();
      ctx.fill(); ctx.stroke();
      ctx.fillStyle = "#ffd35a"; ctx.fillRect(wid * 0.49, -hgt * 0.46, wid * 0.08, hgt * 0.22);
      ctx.restore();
      return;
    }
    if (cls === "recruiter") {
      // star / aura halo
      const hy = top - hgt * 0.14;
      const pulse = 0.8 + 0.2 * Math.sin(performance.now() / 200 + (u.bob || 0));
      ctx.save();
      ctx.strokeStyle = "rgba(125,255,207," + (0.7 * pulse) + ")"; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.ellipse(0, hy, wid * 0.36, hgt * 0.07, 0, 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = ACCENT.recruiter;
      ctx.shadowColor = ACCENT.recruiter; ctx.shadowBlur = 8;
      const R = Math.max(3, tile * 0.09) * pulse;
      ctx.beginPath();
      for (let i = 0; i < 10; i++) {
        const a = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? R * 0.45 : R;
        ctx.lineTo(Math.cos(a) * rr, hy - hgt * 0.12 + Math.sin(a) * rr);
      }
      ctx.closePath(); ctx.fill();
      ctx.restore();
    }
  }

  function drawUnit(u, X, Y, tile) {
    const kind = u.kind === "enemy" && u.cmd ? "commander" : u.kind;
    let spr = Sprites.variants[kind] || Sprites.variants.civ;
    if (u.kind === "civ" && u.tint) spr = Sprites.civTints[u.tint] || spr;
    const clsScale = u.kind === "civ" ? 1 : (CLASSES[u.cls] ? CLASSES[u.cls].scale : 1);
    const scale = (u.kind === "player" ? 1.0 : u.cmd ? 1.2 : 0.82) * (u.kind === "player" ? 1 : clsScale);
    const hgt = tile * 0.95 * scale, wid = hgt * spr.width / spr.height;
    const hop = (u.hop || 0) * tile * (u.cls === "scout" ? 0.2 : 0.15);
    const tilt = u.tilt || 0;
    const px = X(u.x);
    const feet = Y(u.y) + tile * 0.36;
    // shadow shrinks as the character hops
    const shScale = 1 - 0.3 * (u.hop || 0);
    ctx.fillStyle = "rgba(0,0,0," + (0.35 - 0.12 * (u.hop || 0)) + ")";
    ctx.beginPath(); ctx.ellipse(px, feet, wid * 0.32 * shScale, tile * 0.1 * shScale, 0, 0, Math.PI * 2); ctx.fill();

    ctx.save();
    ctx.translate(px + (u.recoil > 0 && u.kind === "player" ? -(u.faceX || 1) * tile * 0.06 : 0), feet - hop);
    ctx.rotate(tilt);
    const top = -hgt * 0.98;
    if (u.kind === "player") {
      ctx.save();
      ctx.shadowColor = COL.player; ctx.shadowBlur = 16;
      ctx.drawImage(spr, -wid / 2, top, wid, hgt);
      ctx.restore();
    } else {
      if (u.face === -1) ctx.scale(-1, 1);
      ctx.drawImage(spr, -wid / 2, top, wid, hgt);
    }
    if (u.kind !== "player") drawAccents(u, wid, hgt, tile);
    ctx.restore();

    const py = feet - hgt * 0.5 - hop;
    if (u.kind === "player" && G.dashT > 0) { ctx.strokeStyle = "rgba(63,227,255,.6)"; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(px, Y(u.y), tile * 0.55, 0, Math.PI * 2); ctx.stroke(); }
    if (u.hit > 0) {
      ctx.globalAlpha = 0.6; ctx.fillStyle = "#fff";
      ctx.beginPath(); ctx.arc(px, py, tile * 0.35, 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = 1;
    }
    if (u.stun > 0) {
      ctx.fillStyle = "#ffe66b"; ctx.font = "bold " + Math.round(tile * 0.3) + "px sans-serif";
      ctx.fillText("✦", px + tile * 0.25, feet - hgt - hop);
    }
    // morale bars
    if ((u.kind === "follower" || u.kind === "enemy") && u.hp < u.maxHp) {
      const bw = tile * 0.55, bh = 4;
      const by = feet - hgt - hop - 6 - (u.cls === "recruiter" ? tile * 0.18 : 0) - (u.cmd ? tile * 0.2 : 0);
      ctx.fillStyle = "rgba(0,0,0,.6)"; ctx.fillRect(px - bw / 2, by, bw, bh);
      ctx.fillStyle = u.kind === "follower" ? COL.follower : COL.enemy;
      ctx.fillRect(px - bw / 2, by, bw * clamp(u.hp / u.maxHp, 0, 1), bh);
    }
    if (u.cmd) {
      // crown
      const cy0 = feet - hgt - hop - tile * 0.02, cw = tile * 0.42;
      ctx.fillStyle = "#ffd35a";
      ctx.beginPath();
      ctx.moveTo(px - cw / 2, cy0); ctx.lineTo(px - cw / 2, cy0 - cw * 0.5); ctx.lineTo(px - cw / 4, cy0 - cw * 0.2);
      ctx.lineTo(px, cy0 - cw * 0.6); ctx.lineTo(px + cw / 4, cy0 - cw * 0.2); ctx.lineTo(px + cw / 2, cy0 - cw * 0.5);
      ctx.lineTo(px + cw / 2, cy0); ctx.closePath(); ctx.fill();
    }
    // civilian conversion progress (enemy side)
    if (u.kind === "civ" && u.convE > 0.02) {
      ctx.strokeStyle = "rgba(255,77,94,.9)"; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(px, Y(u.y), tile * 0.5, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * u.convE); ctx.stroke();
    }
  }

  function drawBolts(X, Y, tile) {
    for (const b of G.bolts) {
      const col = b.side === "player" ? (b.big ? "#8ff4ff" : "#b6ff8a") : "#ff7a86";
      ctx.save();
      ctx.strokeStyle = col; ctx.lineWidth = b.big ? 5 : 3; ctx.lineCap = "round";
      ctx.shadowColor = col; ctx.shadowBlur = 10;
      ctx.beginPath();
      ctx.moveTo(X(b.x - b.vx * 0.035), Y(b.y - b.vy * 0.035));
      ctx.lineTo(X(b.x), Y(b.y));
      ctx.stroke();
      ctx.restore();
    }
    for (const s of G.slashes) {
      const a = clamp(s.life / s.max, 0, 1);
      ctx.save();
      ctx.globalAlpha = a;
      ctx.translate(X(s.x), Y(s.y)); ctx.rotate(s.ang);
      ctx.strokeStyle = s.color; ctx.lineWidth = 4;
      ctx.shadowColor = s.color; ctx.shadowBlur = 12;
      ctx.beginPath(); ctx.arc(0, 0, tile * (0.45 + 0.25 * (1 - a)), -0.9, 0.9); ctx.stroke();
      ctx.restore();
    }
    ctx.globalAlpha = 1;
  }

  // ---------------------------------------------------------------- minimap (buffered)
  const mmBase = document.createElement("canvas");
  mmBase.width = MAP * 3; mmBase.height = MAP * 3;
  const mmb = mmBase.getContext("2d");
  let mmDirty = true;

  function rebuildMinimap() {
    const S = 3;
    for (let y = 0; y < MAP; y++) for (let x = 0; x < MAP; x++) {
      const k = key(x, y);
      if (map.wall[k]) mmb.fillStyle = "#05070c";
      else if (map.owner[k] === 1) mmb.fillStyle = "#1f9a4a";
      else if (map.owner[k] === 2) mmb.fillStyle = "#a3232f";
      else mmb.fillStyle = "hsl(" + SECTORS[map.sector[k]].hue + ",35%,26%)";
      mmb.fillRect(x * S, y * S, S, S);
    }
    mmDirty = false;
  }

  function drawMinimap() {
    if (!map) return;
    if (mmDirty) rebuildMinimap();
    mctx.drawImage(mmBase, 0, 0);
    const S = 3;
    const dot = (x, y, c, s = 1) => { mctx.fillStyle = c; mctx.fillRect(x * S - s + 1, y * S - s + 1, S * s, S * s); };
    for (const c of G.civs) dot(c.x, c.y, CIV_TINTS[c.tint || 0]);
    for (const f of G.followers) dot(f.x, f.y, COL.follower);
    for (const e of G.enemies) dot(e.x, e.y, e.boss ? "#ff9a3c" : COL.enemy, e.boss ? 3 : e.cmd ? 2 : 1);
    for (const c of (G.crates || [])) {
      mctx.save(); mctx.translate(c.x * S, c.y * S); mctx.rotate(Math.PI / 4);
      mctx.fillStyle = POWERUPS[c.type].color; mctx.fillRect(-3, -3, 6, 6);
      mctx.strokeStyle = "#fff"; mctx.lineWidth = 1; mctx.strokeRect(-3, -3, 6, 6); mctx.restore();
    }
    for (const b of map.beacons) {
      mctx.strokeStyle = b.owner === 1 ? "#7dff5a" : b.owner === 2 ? "#ff4d5e" : "#ffffff";
      mctx.lineWidth = 2;
      mctx.strokeRect((b.x - 1) * S, (b.y - 1) * S, S * 3, S * 3);
    }
    if (G.path.length) {
      mctx.fillStyle = "rgba(63,227,255,.6)";
      const last = G.path[G.path.length - 1];
      mctx.fillRect(last.x * S - 1, last.y * S - 1, S + 2, S + 2);
    }
    dot(G.player.x, G.player.y, COL.player, 2);
    // camera viewport rectangle
    const { w, h, tile, ox, oy } = G.view;
    if (ox !== undefined) {
      mctx.strokeStyle = "rgba(255,255,255,.55)"; mctx.lineWidth = 1.5;
      mctx.strokeRect(-ox / tile * S, -oy / tile * S, w / tile * S, h / tile * S);
    }
  }

  // ---------------------------------------------------------------- input
  function screenToTile(clientX, clientY) {
    const { tile, ox, oy } = G.view;
    return { x: Math.floor((clientX - ox) / tile), y: Math.floor((clientY - oy) / tile) };
  }

  function commandMoveTo(tx, ty) {
    if (G.state !== "playing") return;
    if (tx < 0 || ty < 0 || tx >= MAP || ty >= MAP) return;
    let goal = { x: tx, y: ty };
    if (map.wall[key(tx, ty)]) goal = nearestOpen(tx, ty);
    const p = G.player;
    const path = findPath(p.x, p.y, goal.x, goal.y);
    if (path.length) {
      G.path = path;
      ring(goal.x + 0.5, goal.y + 0.5, COL.player, 0.8, 0.4);
      Sound.click();
    } else if (Math.floor(p.x) === goal.x && Math.floor(p.y) === goal.y) G.path = [];
  }

  let ptrDown = null;
  canvas.addEventListener("pointerdown", (e) => {
    Sound.unlock();
    ptrDown = { x: e.clientX, y: e.clientY, id: e.pointerId };
  });
  canvas.addEventListener("pointerup", (e) => {
    if (!ptrDown || ptrDown.id !== e.pointerId) return;
    const moved = dist(ptrDown.x, ptrDown.y, e.clientX, e.clientY);
    ptrDown = null;
    if (moved > 18) return;
    const t = screenToTile(e.clientX, e.clientY);
    commandMoveTo(t.x, t.y);
  });
  canvas.addEventListener("pointercancel", () => { ptrDown = null; });

  function minimapCommand(e) {
    const r = mm.getBoundingClientRect();
    const tx = Math.floor((e.clientX - r.left) / r.width * MAP);
    const ty = Math.floor((e.clientY - r.top) / r.height * MAP);
    commandMoveTo(tx, ty);
  }
  ui.mmWrap.addEventListener("pointerdown", (e) => { Sound.unlock(); e.preventDefault(); minimapCommand(e); });

  window.addEventListener("keydown", (e) => {
    Sound.unlock();
    if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space"].includes(e.code)) e.preventDefault();
    if (e.repeat) { G.keys[e.code] = true; return; }
    G.keys[e.code] = true;
    if (G.state === "title" && (e.code === "Enter" || e.code === "Space")) { startStage(1); return; }
    if (G.state === "levelup") {
      const idx = { Digit1: 0, Digit2: 1, Digit3: 2, Numpad1: 0, Numpad2: 1, Numpad3: 2 }[e.code];
      if (idx !== undefined) pickUpgrade(idx);
      return;
    }
    if (G.state !== "playing") return;
    if (e.code === "Space") doPulse();
    else if (e.code === "KeyQ") cycleOrder();
    else if (e.code === "KeyE") doDash();
    else if (e.code === "KeyF" || e.code === "ShiftLeft" || e.code === "ShiftRight") { G.attackHeld = true; doAttack(); }
    else if (e.code === "KeyM") Sound.toggleMute();
  });
  window.addEventListener("keyup", (e) => { G.keys[e.code] = false; if (e.code === "KeyF" || e.code === "ShiftLeft" || e.code === "ShiftRight") G.attackHeld = false; });
  window.addEventListener("blur", () => { G.keys = {}; resetStick(); });

  // ---- virtual thumbstick (multi-touch: uses its own pointer id, independent of canvas taps and ability buttons)
  const stickEl = $("stick"), knobEl = $("knob");
  function resetStick() {
    G.stick.active = false; G.stick.id = null; G.stick.x = 0; G.stick.y = 0;
    stickEl.classList.remove("active");
    knobEl.style.transform = "translate(0px, 0px)";
  }
  function moveStick(e) {
    const r = stickEl.getBoundingClientRect();
    let dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2);
    const max = r.width * 0.34;
    const len = Math.hypot(dx, dy);
    if (len > max) { dx = dx / len * max; dy = dy / len * max; }
    G.stick.x = dx / max; G.stick.y = dy / max;
    knobEl.style.transform = "translate(" + dx.toFixed(1) + "px, " + dy.toFixed(1) + "px)";
  }
  stickEl.addEventListener("pointerdown", (e) => {
    e.preventDefault(); e.stopPropagation();
    Sound.unlock();
    if (G.stick.active) return; // ignore extra fingers on the stick
    G.stick.active = true; G.stick.id = e.pointerId;
    try { stickEl.setPointerCapture(e.pointerId); } catch (err) {}
    stickEl.classList.add("active");
    moveStick(e);
  });
  stickEl.addEventListener("pointermove", (e) => {
    if (!G.stick.active || e.pointerId !== G.stick.id) return;
    e.preventDefault();
    moveStick(e);
  });
  const endStick = (e) => {
    if (!G.stick.active || e.pointerId !== G.stick.id) return;
    try { stickEl.releasePointerCapture(e.pointerId); } catch (err) {}
    resetStick();
  };
  stickEl.addEventListener("pointerup", endStick);
  stickEl.addEventListener("pointercancel", endStick);
  stickEl.addEventListener("lostpointercapture", endStick);
  stickEl.addEventListener("contextmenu", (e) => e.preventDefault());

  function bindButton(btn, fn) {
    btn.addEventListener("pointerdown", (e) => { e.preventDefault(); e.stopPropagation(); Sound.unlock(); fn(); });
  }
  bindButton(ui.btnPulse, doPulse);
  bindButton(ui.btnOrder, cycleOrder);
  bindButton(ui.btnDash, doDash);
  ui.btnAttack = $("btnAttack");
  ui.btnAttack.addEventListener("pointerdown", (e) => { e.preventDefault(); e.stopPropagation(); Sound.unlock(); G.attackHeld = true; doAttack(); });
  const stopAttack = () => { G.attackHeld = false; };
  ui.btnAttack.addEventListener("pointerup", stopAttack);
  ui.btnAttack.addEventListener("pointercancel", stopAttack);
  ui.btnAttack.addEventListener("pointerleave", stopAttack);
  window.addEventListener("blur", stopAttack);
  bindButton(ui.mute, () => Sound.toggleMute());

  $("playBtn").addEventListener("click", () => { Sound.unlock(); startStage(1); });
  ui.next.addEventListener("click", () => { Sound.unlock(); startStage(G.stage + 1); });
  ui.again.addEventListener("click", () => { Sound.unlock(); startStage(1); });
  ui.retry.addEventListener("click", () => { Sound.unlock(); startStage(G.stage); });

  // prevent pinch zoom / double-tap zoom / gestures
  document.addEventListener("gesturestart", (e) => e.preventDefault());
  document.addEventListener("dblclick", (e) => e.preventDefault());
  document.addEventListener("touchmove", (e) => { if (e.touches.length > 1) e.preventDefault(); }, { passive: false });

  window.addEventListener("resize", resize);
  window.addEventListener("orientationchange", () => setTimeout(resize, 150));

  // ---------------------------------------------------------------- loop
  let last = performance.now();
  let fpsAcc = 0, fpsN = 0;
  function loop(now) {
    let dt = (now - last) / 1000; last = now;
    dt = Math.min(dt, 0.05);
    if (dt > 0) { fpsAcc += dt; fpsN++; }
    if (G.state === "playing") update(dt);
    else if (map) {
      for (const q of G.particles) { q.life -= dt; q.x += q.vx * dt; q.y += q.vy * dt; }
      G.particles = G.particles.filter(q => q.life > 0);
    }
    draw();
    if (G.state === "title" && map) drawTitleBackdrop();
    requestAnimationFrame(loop);
  }
  function drawTitleBackdrop() {
    // dim the map behind the title
    const { w, h, dpr } = G.view;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = "rgba(5,8,16,.35)";
    ctx.fillRect(0, 0, w, h);
  }

  // ---------------------------------------------------------------- boot
  async function boot() {
    Sound.init();
    loadRecords();
    resize();
    await Sprites.load();
    // title backdrop: generate a preview stage
    const keepState = G.state;
    generateMap(1);
    G.player = { x: MAP / 2, y: MAP / 2, r: 0.3, hp: 100, maxHp: 100, convTarget: null };
    G.state = keepState;
    ui.loading.classList.add("hidden");
    requestAnimationFrame(loop);
  }
  boot();

  // ---------------------------------------------------------------- debug / test API
  window.CB = {
    G, Sprites, Sound,
    get map() { return map; },
    start: (s = 1) => startStage(s),
    findPath, generateMap, floodFrom,
    commandMoveTo,
    snapshot() {
      const p = G.player;
      return {
        state: G.state, stage: G.stage, time: G.time, order: G.order,
        player: p ? { x: p.x, y: p.y, hp: p.hp, tile: [Math.floor(p.x), Math.floor(p.y)], inWall: p ? isWall(Math.floor(p.x), Math.floor(p.y)) : null } : null,
        followers: G.followers.length, enemies: G.enemies.length, civs: G.civs.length,
        sectors: map ? map.beacons.map(b => ({ name: b.name, owner: b.owner, prog: Math.round(b.prog) })) : [],
        pathLen: G.path.length, pulseCd: G.pulseCd, dashT: G.dashT, dashCd: G.dashCd,
        stats: G.stats, spriteLoaded: Sprites.loaded, spriteFailed: Sprites.failed,
        audio: Sound.ctx ? Sound.ctx.state : "none",
      };
    },
    checkConnectivity() {
      // verify player, beacons, civilians, enemies all on the connected region
      const { seen } = floodFrom(Math.floor(G.player.x), Math.floor(G.player.y));
      const ok = (u) => seen[key(clamp(Math.floor(u.x), 0, MAP - 1), clamp(Math.floor(u.y), 0, MAP - 1))] === 1;
      return {
        playerInWall: isWall(Math.floor(G.player.x), Math.floor(G.player.y)),
        beacons: map.beacons.every(ok), civs: G.civs.every(ok), enemies: G.enemies.every(ok), followers: G.followers.every(ok),
      };
    },
    forceWin: () => { if (G.state === "playing") { map.beacons.forEach(b => { b.prog = 100; b.owner = 1; setSectorOwner(b.sector, 1); }); } },
    anim() {
      const pick = (u) => ({ hop: +(u.hop || 0).toFixed(3), tilt: +(u.tilt || 0).toFixed(3), moveAmt: +(u.moveAmt || 0).toFixed(3) });
      return { player: pick(G.player), followers: G.followers.map(pick), enemies: G.enemies.map(pick), civs: G.civs.map(pick) };
    },
    classes() {
      const count = (arr) => arr.reduce((m, u) => { const k = u.cmd ? "commander" : u.cls; m[k] = (m[k] || 0) + 1; return m; }, {});
      return { followers: count(G.followers), enemies: count(G.enemies), civs: count(G.civs), civLooks: G.civs.reduce((m, c) => { m[c.look] = (m[c.look] || 0) + 1; return m; }, {}) };
    },
    bolts: () => G.bolts.length,
    expansion() {
      return {
        theme: map ? map.theme : null, level: G.run.level, xp: G.run.xp, xpNext: G.run.xpNext, up: { ...G.run.up },
        pendingLevels: G.pendingLevels, crates: G.crates.map(c => ({ x: c.x, y: c.y, type: c.type })), cratesCollected: G.cratesCollected || 0,
        streak: G.streak, bestStreak: G.bestStreak || 0, buffs: { ...G.buffs }, turretShots: G.turretShots || 0,
        boss: G.boss && !G.boss.dead ? { hp: G.boss.hp, maxHp: G.boss.maxHp, slam: !!G.boss.slam } : null, bossSpawned: G.bossSpawned,
        records: { ...Records }, choices: G.upgradeChoices ? G.upgradeChoices.map(u => u.id) : null,
        turrets: map ? map.beacons.map(b => ({ owner: b.owner })) : [],
      };
    },
    giveXp: (n) => gainXp(n),
    spawnCrateNear: (type) => { const p = G.player; G.crates.push({ x: p.x + 1.5, y: p.y, type: type || "med", bob: 0, life: 45 }); },
    spawnBoss: () => spawnWarlord(),
    addEnemy: (cls, dx = 3, dy = 0) => { const p = G.player; const e = makeUnit("enemy", Math.floor(p.x + dx), Math.floor(p.y + dy)); e.x = p.x + dx; e.y = p.y + dy; applyClass(e, cls); e.squad = -1; e.home = { x: Math.floor(e.x), y: Math.floor(e.y) }; G.enemies.push(e); return e; },
    captureSector: (i) => { const b = map.beacons[i]; b.prog = 100; },
    pickUpgrade: (i) => pickUpgrade(i),
    forceLose: () => { if (G.state === "playing") G.player.hp = 0; },
  };
})();
