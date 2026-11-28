/* 神兽闯关记 无头验证：DOM 桩 + 真实游戏代码 + ASCII 关卡图 + 自动闯关机器人 */
import fs from 'node:fs';
import path from 'node:path';
import url from 'node:url';

const ROOT = path.resolve(path.dirname(url.fileURLToPath(import.meta.url)), '..');
const file = path.join(ROOT, 'src', 'platformer.html');
const html = fs.readFileSync(file, 'utf8');
const m = html.match(/<script>([\s\S]*?)<\/script>/);
if (!m) { console.error('FAIL: 未找到 <script> 块'); process.exit(1); }
const code = m[1];

/* ---------- canvas 2d 桩 ---------- */
const CTX_CALLS = new Set();
const CTX_BAD = [];
function checkArgs(name, args) {
  for (let i = 0; i < args.length; i++) {
    const v = args[i];
    if (typeof v === 'number' && !Number.isFinite(v)) CTX_BAD.push(`${name}() 第${i + 1}个参数为 ${v}`);
    if (v === undefined) CTX_BAD.push(`${name}() 第${i + 1}个参数为 undefined`);
  }
}
function makeCtx() {
  return new Proxy({}, {
    get(target, prop) {
      if (prop === 'canvas') return {};
      if (prop === Symbol.toPrimitive) return () => 0;
      if (prop in target) return target[prop];
      if (prop === 'measureText') return (t) => { checkArgs('measureText', [t]); return { width: String(t).length * 8 }; };
      if (prop === 'createLinearGradient' || prop === 'createRadialGradient') {
        return (...a) => { CTX_CALLS.add(prop); checkArgs(prop, a); return { addColorStop(...b) { CTX_CALLS.add('addColorStop'); checkArgs('addColorStop', b); } }; };
      }
      if (prop === 'getImageData') return () => ({ data: new Uint8ClampedArray(4) });
      return (...args) => { CTX_CALLS.add(prop); checkArgs(prop, args); };
    },
    set(target, prop, val) { target[prop] = val; return true; }
  });
}
function makeEl(id) {
  const el = {
    id, textContent: '', innerHTML: '', className: '', disabled: false, children: [], style: {}, width: 0, height: 0,
    classList: { _s: new Set(), add(c) { this._s.add(c); }, remove(c) { this._s.delete(c); },
      toggle(c) { this._s.has(c) ? this._s.delete(c) : this._s.add(c); }, contains(c) { return this._s.has(c); } },
    _on: {},
    addEventListener(type, fn) { (this._on[type] = this._on[type] || []).push(fn); },
    fire(type, ev) { (this._on[type] || []).forEach(fn => fn(ev || {})); },
    appendChild(c) { this.children.push(c); }, getAttribute() { return null; },
    querySelector() { return null; }, querySelectorAll() { return []; },
    getContext() { return makeCtx(); }
  };
  return el;
}
const els = new Map();
const store = new Map();
let rafCount = 0;

const docOn = {};
const touchBtns = ['left', 'right', 'dash', 'jump'].map(k => {
  const b = makeEl('tb-' + k);
  b.getAttribute = (n) => (n === 'data-k' ? k : null);
  return b;
});
function fireDoc(type, ev) { (docOn[type] || []).forEach(fn => fn(ev || {})); }

globalThis.document = {
  readyState: 'complete',
  hidden: false,
  body: makeEl('body'),
  documentElement: makeEl('html'),
  addEventListener(type, fn) { (docOn[type] = docOn[type] || []).push(fn); },
  createElement(tag) { return makeEl(tag); },
  getElementById(id) { if (!els.has(id)) els.set(id, makeEl(id)); return els.get(id); },
  querySelector() { return null; },
  querySelectorAll(sel) { return sel === '#touch button' ? touchBtns : []; }
};
const winOn = {};
globalThis.window = {
  addEventListener(type, fn) { (winOn[type] = winOn[type] || []).push(fn); },
  removeEventListener() {},
  devicePixelRatio: 2, innerWidth: 1440, innerHeight: 900,
  PointerEvent: function PointerEvent() {},
  matchMedia: (q) => ({ matches: false, media: q, addListener() {}, removeListener() {} }),
  navigator: { maxTouchPoints: 0, userAgent: 'node', deviceMemory: 8 },
  localStorage: {
    getItem(k) { return store.has(k) ? store.get(k) : null; },
    setItem(k, v) { store.set(k, String(v)); },
    removeItem(k) { store.delete(k); }
  }
};

/* ---------- 载入真实游戏代码 ---------- */
let api = null;
try {
  const run = new Function('window', 'document', 'navigator', code + '\n;return window.__SHENSHOU__;');
  api = run(globalThis.window, globalThis.document, globalThis.window.navigator);
} catch (e) {
  console.error('FAIL: 游戏脚本执行异常 ->', e && e.stack || e);
  process.exit(1);
}
if (!api) { console.error('FAIL: 未导出 window.__SHENSHOU__'); process.exit(1); }
const BOOT_CTX_BAD = CTX_BAD.slice();   /* 启动期绘制（神兽卡片 + 选关小地图）产生的坏参数 */

const { Game, Input, BEASTS, LEVELS, LB, TILE, ROWS } = api;
const SOLIDCH = '#b?=uw';

/* ---------- 事件工具（走真实监听器） ---------- */
function fireKey(code) {
  const ev = { code, preventDefault() {} };
  (winOn.keydown || []).forEach(fn => fn(ev));
  (winOn.keyup || []).forEach(fn => fn(ev));
}
function clickEl(el) { if (el && el.fire) el.fire('click', { target: el }); }

/* ---------- 断言 ---------- */
let pass = 0, fail = 0;
const failures = [];
function ok(cond, label, extra) {
  if (cond) { pass++; }
  else { fail++; failures.push(label + (extra ? ' :: ' + extra : '')); console.log('  ✗ ' + label + (extra ? ' :: ' + extra : '')); }
}
function section(t) { console.log('\n=== ' + t + ' ==='); }

/* =========================================================
   1. 静态关卡检查
   ========================================================= */
section('1. 关卡结构静态检查');
const grids = {};
for (const lv of LEVELS) {
  const l = lv.build();
  const ascii = l.toAscii();
  grids[lv.idx] = { l, ascii };
  ok(ascii.length === ROWS, `第${lv.idx}关 行数=15`, 'got ' + ascii.length);
  ok(ascii.every(r => r.length === l.w), `第${lv.idx}关 每行等宽`, 'w=' + l.w);
  const flat = ascii.join('');
  ok((flat.match(/P/g) || []).length === 1, `第${lv.idx}关 出生点唯一`);
  ok((flat.match(/Z/g) || []).length === 1, `第${lv.idx}关 终点唯一`);
  ok(l.w >= 120, `第${lv.idx}关 长度>=120格`, 'w=' + l.w);
  /* 深渊宽度检查：没有任何实心块的列连续段，若 >4 必须存在悬空平台 */
  const noFloor = [];
  for (let x = 0; x < l.w; x++) {
    let solid = false, plat = false;
    for (let y = 0; y < ROWS; y++) {
      const c = ascii[y][x];
      if (SOLIDCH.indexOf(c) >= 0) { solid = true; if (y <= 11) plat = true; }
    }
    noFloor.push({ x, solid, plat });
  }
  let run = 0, worst = 0, worstAt = 0, runHasPlat = false, badRuns = [];
  for (let x = 0; x < l.w; x++) {
    if (!noFloor[x].solid) {
      run++; runHasPlat = runHasPlat || noFloor[x].plat;
      if (run > worst) { worst = run; worstAt = x; }
    } else {
      if (run > 4 && !runHasPlat) badRuns.push(`x=${x - run}..${x - 1}(${run}格无平台)`);
      run = 0; runHasPlat = false;
    }
  }
  ok(badRuns.length === 0, `第${lv.idx}关 无不可跨越深渊`, badRuns.join(','));
  ok(worst <= 12, `第${lv.idx}关 最大缺口<=12格`, 'worst=' + worst + '@' + worstAt);
  /* 台阶：检查地面高度突变 */
  let maxStep = 0;
  const tops = [];
  for (let x = 0; x < l.w; x++) {
    let t = -1;
    for (let y = 0; y < ROWS; y++) if (SOLIDCH.indexOf(ascii[y][x]) >= 0) { t = y; break; }
    tops.push(t);
  }
  let stepAt = 0;
  for (let x = 1; x < l.w - 3; x++) {
    const a = tops[x - 1], b = tops[x];
    if (a >= 0 && b >= 0 && b < a) { const up = a - b; if (up > maxStep) { maxStep = up; stepAt = x; } }
  }
  ok(maxStep <= 3, `第${lv.idx}关 上行台阶<=3格`, 'maxStep=' + maxStep + '@x=' + stepAt);
  ok(l.w * TILE >= api.VIEW_W, `第${lv.idx}关 关卡宽度 >= 视野`);
  /* 地形完整性：每个 '#' 地面块下面必须是实地（'#' 或水面 '~'），不能有看不见的深坑 */
  const holes = [];
  for (let x = 0; x < l.w; x++) {
    for (let y = 0; y < ROWS; y++) {
      if (ascii[y][x] !== '#') continue;
      for (let yy = y + 1; yy < ROWS; yy++) {
        const c = ascii[yy][x];
        if (c !== '#' && c !== '~') { holes.push(`x=${x},y=${y}->空@${yy}`); break; }
      }
    }
  }
  ok(holes.length === 0, `第${lv.idx}关 无悬空地形（台阶下方无暗坑）`, holes.slice(0, 4).join(' '));
  /* 隐形竖井：底部三层既无地面也不是可见水面，且被两侧地面夹住的窄缝 */
  const floorAt = (x) => {
    for (let y = 12; y < ROWS; y++) if (ascii[y][x] === '#' || ascii[y][x] === '~') return true;
    return false;
  };
  const shafts = [];
  for (let x = 0; x < l.w; x++) {
    if (floorAt(x)) continue;
    let end = x; while (end < l.w && !floorAt(end)) end++;
    const width = end - x;
    const leftOk = x > 0 && floorAt(x - 1), rightOk = end < l.w && floorAt(end);
    if (width <= 2 && leftOk && rightOk) {
      /* 上方有平台/桥的属于设计好的窄缝，允许 */
      let hasBridge = false;
      for (let xx = x; xx < end; xx++) for (let y = 0; y < 12; y++) if ('#='.indexOf(ascii[y][xx]) >= 0) hasBridge = true;
      if (!hasBridge) shafts.push(`x=${x}..${end - 1}(${width}格)`);
    }
    x = end - 1;
  }
  ok(shafts.length === 0, `第${lv.idx}关 无隐形竖井`, shafts.join(' '));
  /* 起跳/落地区 3 格内不许有天花板（'='/'b'/'?' 悬空块）：头顶被挡就跳不出坑 */
  const noCeil = [];
  const isHole = (x) => { for (let y = 11; y < ROWS; y++) if (ascii[y][x] === '#') return false; return true; };
  for (let x = 0; x < l.w; x++) {
    if (!isHole(x)) continue;
    for (let d = 1; d <= 3; d++) {
      for (const cx of [x - d, x + d]) {
        if (cx < 0 || cx >= l.w) continue;
        for (let y = 8; y <= 11; y++) {
          const c = ascii[y][cx];
          if (c === '=' || c === 'b' || c === '?') noCeil.push(`x=${cx} 有天花板'${c}'@y${y}（距坑${d}格）`);
        }
      }
    }
  }
  ok(noCeil.length === 0, `第${lv.idx}关 起跳区头顶无遮挡`, [...new Set(noCeil)].slice(0, 3).join(' '));
  /* 尖刺带离坑太近：踩刺跳的落点会正好掉进坑里（实测踩死过多个角色） */
  const spikeNear = [];
  for (let x = 0; x < l.w; x++) {
    let isSpike = false;
    for (let y = 10; y <= 11; y++) if (ascii[y][x] === '^') isSpike = true;
    if (!isSpike) continue;
    for (let d = 1; d <= 3; d++) {
      for (const cx of [x - d, x + d]) {
        if (cx >= 0 && cx < l.w && isHole(cx)) spikeNear.push(`尖刺x=${x} 距坑x=${cx} 仅${d}格`);
      }
    }
  }
  ok(spikeNear.length === 0, `第${lv.idx}关 尖刺带离坑>=4格`, [...new Set(spikeNear)].slice(0, 3).join(' '));
  /* 站得住的平台('=')离坑太近：从平台边缘起跳会正好飞进坑里，要求 >=6 格 */
  /* 只看每块平台的「最右一格」（玩家从那里起跳）和「最左一格」 */
  const platRuns = [];
  for (let y = 8; y <= 11; y++) {
    for (let x = 0; x < l.w; x++) {
      if (ascii[y][x] !== '=') continue;
      let e = x; while (e + 1 < l.w && ascii[y][e + 1] === '=') e++;
      platRuns.push({ x0: x, x1: e });
      x = e;
    }
  }
  const platNearHole = [];
  for (const r of platRuns) {
    for (let d = 1; d <= 7; d++) {   /* 要求右侧 >=8 格 */
      const cx = r.x1 + d;
      if (cx < l.w && isHole(cx)) { platNearHole.push(`平台${r.x0}..${r.x1} 右侧${d}格是坑x=${cx}`); break; }
    }
    for (let d = 1; d <= 3; d++) {
      const cx = r.x0 - d;
      if (cx >= 0 && isHole(cx)) { platNearHole.push(`平台${r.x0}..${r.x1} 左侧${d}格是坑x=${cx}`); break; }
    }
  }
  ok(platNearHole.length === 0, `第${lv.idx}关 奖励平台离坑(右>=8/左>=4)`, [...new Set(platNearHole)].slice(0, 3).join(' '));
  /* 尖刺上方/起跳点不能有天花板，否则跳不起来只能踩上去 */
  const spikeCeil = [];
  for (let x = 0; x < l.w; x++) {
    let isSpike2 = false;
    for (let y = 10; y <= 11; y++) if (ascii[y][x] === '^') isSpike2 = true;
    if (!isSpike2) continue;
    for (let d = 0; d <= 4; d++) {
      for (const cx of [x - d, x + d]) {
        if (cx < 0 || cx >= l.w) continue;
        for (let y = 8; y <= 11; y++) {
          const c = ascii[y][cx];
          if (c === '=' || c === 'b' || c === '?') spikeCeil.push(`尖刺x=${x} 头顶x=${cx}'${c}'`);
        }
      }
    }
  }
  ok(spikeCeil.length === 0, `第${lv.idx}关 尖刺起跳区无遮挡`, [...new Set(spikeCeil)].slice(0, 3).join(' '));
}

/* =========================================================
   1b. 渲染层：严格 canvas 校验（拦截 NaN / undefined 参数）
   ========================================================= */
section('1b. 渲染层严格校验');
{
  CTX_BAD.length = 0; CTX_CALLS.clear();
  let err = null;
  try {
    for (let li = 0; li < LEVELS.length; li++) {   // 十个主题逐个渲染
      Game.loadLevel(li);
      Game.setState('play');
      for (let f = 0; f < 24; f++) {          // 让动画/金币/水面都画到
        Game.step(1 / 60, { left: false, right: true, jumpHeld: false, jumpPressed: false, dashPressed: false });
        Game.text(Game.player.x, Game.player.y - 12, '+99');   // 覆盖飘字绘制路径
        Game.burst(Game.player.x, Game.player.y, 4, '#fff');   // 覆盖粒子绘制路径
        api.Render.render();
      }
      Game.setState('title'); api.Render.render();
      Game.setState('select'); api.Render.render();
    }
  } catch (e) { err = e; }
  ok(!err, '十关全流程渲染不抛异常', err && (err.stack || err.message));
  /* 选关界面：10 关小地图缩略图都要能画 */
  let thumbErr = null;
  try {
    for (let ti = 0; ti < LEVELS.length; ti++) {
      const cv = document.createElement('canvas'); cv.width = 180; cv.height = 58;
      api.UI.paintThumb(cv, ti);
    }
  } catch (e) { thumbErr = e; }
  ok(!thumbErr, '10 关小地图缩略图绘制无异常', thumbErr && thumbErr.message);
  ok(BOOT_CTX_BAD.length === 0, '启动期绘制（神兽卡片/选关小地图）无 NaN 参数', BOOT_CTX_BAD.slice(0, 3).join(' | '));
  ok(CTX_BAD.length === 0, 'canvas 调用无 NaN/undefined 参数', CTX_BAD.slice(0, 5).join(' | '));
  const need = ['fillRect', 'fillText', 'strokeText', 'beginPath', 'arc', 'ellipse', 'quadraticCurveTo',
                'createLinearGradient', 'createRadialGradient', 'addColorStop', 'setTransform'];
  const missing = need.filter(k => !CTX_CALLS.has(k));
  ok(missing.length === 0, '关键绘制调用都真实发生', '缺少: ' + missing.join(','));
  console.log(`  绘制调用种类 ${CTX_CALLS.size} 种：${[...CTX_CALLS].sort().join(', ')}`);
}

/* =========================================================
   2. ASCII 关卡图（用 '#' 表示地面 / '=' 平台 / '^' 尖刺 / '~' 水 / 'o' 钱 / 'Z' 终点）
   ========================================================= */
section('2. 关卡 ASCII 预览');
for (const lv of LEVELS) {
  const g = grids[lv.idx];
  const ascii = g.ascii;
  const cols = Math.min(ascii[0].length, 150);
  console.log(`\n--- 第${lv.idx}关 ${lv.name}（宽 ${g.l.w} 格，下方显示 0..${cols - 1} 列）---`);
  for (let y = 0; y < ROWS; y++) console.log(String(y).padStart(2, ' ') + '|' + ascii[y].slice(0, cols).replace(/ /g, '.'));
  console.log('   ' + '^'.repeat(1) + ' 每格 36px，15 行 = 540px 高');
}

/* =========================================================
   3. 自动闯关机器人（真实物理）
   ========================================================= */
function tileClassAt(g, tx, ty) {
  if (tx < 0 || tx >= g.w || ty < 0 || ty >= ROWS) return -1;
  const c = g.d[ty * g.w + tx];
  if (SOLIDCH.indexOf(c) >= 0) return 0;
  if (c === '^') return 1;
  if (c === '~') return 2;
  return -1;
}
function solid(g, tx, ty) { return tileClassAt(g, tx, ty) === 0; }
function ch(g, tx, ty) { return (tx < 0 || tx >= g.w || ty < 0 || ty >= ROWS) ? ' ' : g.d[ty * g.w + tx]; }
/* 前方这几列下面到底有没有落脚点（跨列向下扫），用来判断空中跳是不是真有必要 */
function groundBelow(g, tx, fromRow, span) {
  for (let x = tx; x < tx + span; x++) {
    for (let y = Math.max(0, fromRow); y < ROWS; y++) { if (solid(g, x, y)) return true; }
  }
  return false;
}

function runBot(levelIdx, beastId, opts = {}) {
  const dt = 1 / 60;
  const maxSeconds = opts.maxSeconds || 120;
  Input.left = Input.right = Input.jumpHeld = Input.dashHeld = false;
  Input.clear();
  api.startRunId(beastId);
  Game.restartLevel();              // 直接进入 ready -> play
  Game.startLevel(levelIdx);        // 正确的关卡
  Game.setState('play');
  Game.readyT = 0;
  Game.flags.ghost = true;          // 仅关闭小妖伤害；尖刺/水面/深渊仍然致命
  if (opts.clearEnemies) Game.enemies.forEach(e => e.alive = false);

  let jumpHold = 0, airJumpCool = 0, stuckT = 0, lastX = -1;
  const deathSpots = [];
  let deathMsg = '?';
  const origKill = Game.killPlayer.bind(Game);
  Game.killPlayer = function (msg) { deathMsg = msg || '?'; return origKill(msg); };
  let frames = 0, maxFrames = Math.round(maxSeconds / dt);
  const startDeaths = Game.deaths;
  while (frames < maxFrames) {
    const p = Game.player;
    const inp = { left: false, right: true, jumpHeld: false, jumpPressed: false, dashPressed: false };
    const tx = Math.floor((p.x + p.w / 2) / TILE);
    const front = Math.floor((p.x + p.w + 3) / TILE);   // 身体前缘所在的格子（提前反应）
    const feetRow = Math.floor((p.y + p.h - 2) / TILE);
    const groundRow = feetRow + 1;
    /* 量出前方坑宽：短坑点跳、长坑长按 —— 像人一样控制跳跃力度 */
    let gapW = 0;
    for (let i = 0; i <= 9; i++) {
      if (solid(Game.grid, front + i, groundRow) || solid(Game.grid, front + i, groundRow + 1)) break;
      gapW++;
    }
    const gapAhead = gapW > 0;
    const spikeAhead = ch(Game.grid, front, feetRow) === '^' || ch(Game.grid, front + 1, feetRow) === '^';
    const wallAhead = solid(Game.grid, front, feetRow) || solid(Game.grid, front, feetRow - 1);
    const wideGap = gapW >= 3;
    if (p.grounded && (gapAhead || spikeAhead || wallAhead)) {
      inp.jumpPressed = true;
      /* 尖刺带按宽度长按；台阶长按；坑越宽按越久；1 格坑只点一下（按久了会飞过小平台） */
      let spikeW = 0;
      if (spikeAhead) { for (let i = 0; i < 6; i++) if (ch(Game.grid, front + i, feetRow) === '^') spikeW++; }
      jumpHold = spikeAhead ? 8 + spikeW * 2
               : (wallAhead && !gapAhead) ? 14
               : (gapW >= 3 ? 16 : gapW === 2 ? 9 : 5);
    }
    if (jumpHold > 0) { inp.jumpHeld = true; jumpHold--; }
    else if (!p.grounded && p.vy > 0) {
      // 空中补救：脚下前方无地面且还有空中跳
      if (p.airLeft > 0 && wideGap && !groundBelow(Game.grid, front, feetRow + 1, 3)) {
        inp.jumpPressed = true; inp.jumpHeld = true; airJumpCool = 8;
      }
    }
    if (airJumpCool > 0) { inp.jumpHeld = true; airJumpCool--; }
    const beforeX = Game.player.x, beforeY = Game.player.y;
    Game.step(dt, inp);
    frames++;
    if (Game.state === 'clear') break;
    if (Game.state === 'ready') {
      deathSpots.push(`x=${Math.round(beforeX)}(tile ${Math.floor(beforeX / TILE)},row ${Math.floor(beforeY / TILE)})「${deathMsg}」`);
      Game.readyT = 0;
    }
    if (Game.state === 'over') break;
    // 卡住检测
    if (Math.abs(Game.player.x - lastX) < 1.2) stuckT += dt; else stuckT = 0;
    lastX = Game.player.x;
    if (stuckT > 4) break;
  }
  return {
    cleared: Game.state === 'clear',
    frames, seconds: +(frames / 60).toFixed(1),
    progress: +Game.progress().toFixed(3),
    deaths: Game.deaths - startDeaths,
    x: Math.round(Game.player.x), goalX: Game.goalX,
    lives: Game.lives, spots: deathSpots
  };
}

section(`3. 自动闯关（真实物理，${BEASTS.length} 神兽 × ${LEVELS.length} 关）`);
const botResults = [];
for (let li = 0; li < LEVELS.length; li++) {
  for (const b of BEASTS) {
    const r = runBot(li, b.id, { maxSeconds: 110 });
    botResults.push({ level: li + 1, beast: b.name, ...r });
    const tag = r.cleared ? '通过' : '未通过';
    console.log(`  第${li + 1}关 ${b.name.padEnd(5, '　')} ${tag}  用时 ${String(r.seconds).padStart(5)}s  进度 ${(r.progress * 100).toFixed(0)}%  掉落 ${r.deaths} 次`);
    ok(r.cleared, `机器人通关：第${li + 1}关 / ${b.name}`,
       `进度 ${(r.progress * 100).toFixed(0)}% x=${r.x}/${r.goalX} 阵亡点: ${r.spots.join(' | ') || '无'}`);
  }
}

/* =========================================================
   4. 物理与机制单测
   ========================================================= */
section('4. 机制单测');
{
  Game.flags.ghost = false;   /* 第3节机器人测试打开过 ghost，这里必须复位 */
  api.startRunId('dingguagua');
  Game.startLevel(0); Game.setState('play'); Game.readyT = 0;
  const p = Game.player, y0 = p.y;
  ok(p.hp === 3 && p.hpMax === 3, '顶呱呱 = 3 心');
  Game.step(1 / 60, { right: false, left: false, jumpHeld: true, jumpPressed: true, dashPressed: false });
  for (let i = 0; i < 6; i++) Game.step(1 / 60, { right: false, left: false, jumpHeld: true, jumpPressed: false, dashPressed: false });
  ok(p.y < y0 - 10, '按下跳跃后角色上升', 'dy=' + (p.y - y0).toFixed(1));
  /* 二段跳 */
  const before = p.vy;
  Game.step(1 / 60, { right: false, left: false, jumpHeld: true, jumpPressed: true, dashPressed: false });
  ok(p.vy < before - 60 && p.airLeft === 0, '顶呱呱 空中二段跳生效', 'vy ' + before.toFixed(0) + ' -> ' + p.vy.toFixed(0));
  /* 铜钱 */
  Game.score = 0; Game.coins = 0;
  const g = Game.grid;
  let coinCell = -1;
  for (let i = 0; i < g.d.length; i++) if (g.d[i] === 'o') { coinCell = i; break; }
  ok(coinCell >= 0, '关卡内存在铜钱');
  const cx = (coinCell % g.w) * TILE + TILE / 2, cy = Math.floor(coinCell / g.w) * TILE + TILE / 2;
  p.x = cx - p.w / 2; p.y = cy - p.h / 2;
  Game.step(1 / 60, { right: false, left: false, jumpHeld: false, jumpPressed: false, dashPressed: false });
  ok(Game.coins === 1 && Game.score === 20, '吃铜钱 +1 / +20 分', `coins=${Game.coins} score=${Game.score}`);
  /* 踩小妖 */
  api.startRunId('dingguagua');
  Game.startLevel(0); Game.setState('play'); Game.readyT = 0;
  const e0 = Game.enemies.filter(e => e.type === 'walker').sort((a, b) => a.x - b.x)[0];
  ok(!!e0, '关卡内存在小魔兽');
  Game.camX = Math.max(0, e0.x - 380);   /* 镜头跟过去，避免被视锥剔除 */
  const p2 = Game.player;
  p2.x = e0.x + 2; p2.y = e0.y - PH_SAFE(); p2.vy = 400; p2.grounded = false;
  const sc0 = Game.score;
  Game.step(1 / 60, { right: false, left: false, jumpHeld: false, jumpPressed: false, dashPressed: false });
  ok(!e0.alive, '从上方踩踏可消灭小魔兽');
  ok(Game.score > sc0, '踩踏得分', '+' + (Game.score - sc0));
  ok(Game.player.vy < 0, '踩踏后弹起');
  function PH_SAFE() { return 33; }
  /* 受伤 / 掉血 */
  api.startRunId('dongdongqiang');
  Game.startLevel(0); Game.setState('play'); Game.readyT = 0;
  const pg = Game.player;
  ok(pg.hpMax === 5, '咚咚锵 = 5 心');
  const ew = Game.enemies.filter(e => e.type === 'walker').sort((a, b) => a.x - b.x)[0];
  Game.camX = Math.max(0, ew.x - 380);
  pg.x = ew.x + 6; pg.y = ew.y + 4; pg.vy = 0; pg.invuln = 0;
  const hp0 = pg.hp;
  Game.step(1 / 60, { right: false, left: false, jumpHeld: false, jumpPressed: false, dashPressed: false });
  ok(pg.hp === hp0 - 1, '侧向撞到小魔兽掉 1 心', `${hp0} -> ${pg.hp}`);
  ok(pg.vx === 0 && pg.vy === 0, '咚咚锵 受击不被弹飞');
  /* 掉进深渊 -> 掉命重开 */
  api.startRunId('dingguagua');
  Game.startLevel(0); Game.setState('play'); Game.readyT = 0;
  const lives0 = Game.lives;
  Game.player.y = ROWS * TILE + 200;
  Game.step(1 / 60, { right: false, left: false, jumpHeld: false, jumpPressed: false, dashPressed: false });
  ok(Game.lives === lives0 - 1, '掉进深渊损失一条命');
  ok(Game.state === 'ready', '死亡后回到准备状态重开本关');
  /* 尖刺 */
  api.startRunId('dingguagua');
  Game.startLevel(0); Game.setState('play'); Game.readyT = 0;
  const sp = Game.player, hps = sp.hp;
  const sg = Game.grid;
  let spikeCell = -1;
  for (let i = 0; i < sg.d.length; i++) if (sg.d[i] === '^') { spikeCell = i; break; }
  ok(spikeCell >= 0, '关卡内存在尖刺');
  sp.x = (spikeCell % sg.w) * TILE + 5; sp.y = Math.floor(spikeCell / sg.w) * TILE - 30; sp.vy = 60;
  Game.step(1 / 60, { right: false, left: false, jumpHeld: false, jumpPressed: false, dashPressed: false });
  ok(sp.hp === hps - 1, '碰到尖刺掉 1 心', `${hps} -> ${sp.hp}`);
  /* 弹簧 */
  api.startRunId('dingguagua');
  Game.startLevel(0); Game.setState('play'); Game.readyT = 0;
  const ps = Game.player, sg2 = Game.grid;
  let springCell = -1;
  for (let i = 0; i < sg2.d.length; i++) if (sg2.d[i] === 'w') { springCell = i; break; }
  ok(springCell >= 0, '关卡内存在弹簧');
  ps.x = (springCell % sg2.w) * TILE + 5; ps.y = Math.floor(springCell / sg2.w) * TILE - 31; ps.vy = 300;
  Game.step(1 / 60, { right: false, left: false, jumpHeld: true, jumpPressed: false, dashPressed: false });
  ok(ps.vy < -600, '踩弹簧被高高弹起', 'vy=' + ps.vy.toFixed(0));
  /* 星星无敌 */
  api.startRunId('dingguagua');
  Game.startLevel(1); Game.setState('play'); Game.readyT = 0;
  const g3 = Game.grid;
  let starCell = -1;
  for (let i = 0; i < g3.d.length; i++) if (g3.d[i] === 's') { starCell = i; break; }
  ok(starCell >= 0, '第2关存在星星');
  const p3 = Game.player;
  p3.x = (starCell % g3.w) * TILE + 5; p3.y = Math.floor(starCell / g3.w) * TILE;
  Game.step(1 / 60, { right: false, left: false, jumpHeld: false, jumpPressed: false, dashPressed: false });
  ok(p3.star > 8, '吃到星星进入无敌', 'star=' + p3.star.toFixed(1));
  /* 神兽丹补血 */
  api.startRunId('dingguagua');
  Game.startLevel(0); Game.setState('play'); Game.readyT = 0;
  const p4 = Game.player; p4.hp = 1;
  const g4 = Game.grid;
  let danCell = -1;
  for (let i = 0; i < g4.d.length; i++) if (g4.d[i] === 'd') { danCell = i; break; }
  ok(danCell >= 0, '第1关存在神兽丹');
  p4.x = (danCell % g4.w) * TILE + 5; p4.y = Math.floor(danCell / g4.w) * TILE + 2;
  Game.step(1 / 60, { right: false, left: false, jumpHeld: false, jumpPressed: false, dashPressed: false });
  ok(p4.hp === 2, '吃神兽丹回 1 心', 'hp=' + p4.hp);
  /* 冲刺 */
  api.startRunId('qiabeibei');
  Game.startLevel(0); Game.setState('play'); Game.readyT = 0;
  const pd = Game.player;
  Game.step(1 / 60, { right: true, left: false, jumpHeld: false, jumpPressed: false, dashPressed: true });
  ok(Math.abs(pd.vx) > 500, '恰蓓蓓 冲刺提速', 'vx=' + pd.vx.toFixed(0));
  /* 亮晶晶滑翔 */
  api.startRunId('liangjingjing');
  Game.startLevel(0); Game.setState('play'); Game.readyT = 0;
  const pl = Game.player;
  pl.grounded = false; pl.vy = 700; pl.y = 100;
  Game.step(1 / 60, { right: true, left: false, jumpHeld: true, jumpPressed: false, dashPressed: false });
  const glideVy = pl.vy;
  api.startRunId('dingguagua');
  Game.startLevel(0); Game.setState('play'); Game.readyT = 0;
  const pn = Game.player; pn.grounded = false; pn.vy = 700; pn.y = 100;
  Game.step(1 / 60, { right: true, left: false, jumpHeld: true, jumpPressed: false, dashPressed: false });
  ok(glideVy < 300 && pn.vy > 700, '亮晶晶 长按跳跃滑翔（下落明显变慢）', 'glide=' + glideVy.toFixed(0) + ' normal=' + pn.vy.toFixed(0));
  /* 轰隆隆震波 */
  api.startRunId('dongdongqiang');
  Game.startLevel(0); Game.setState('play'); Game.readyT = 0;
  const ph = Game.player;
  /* 站在地面小妖旁约 2 格处重落地：靠震波杀，不是靠踩 */
  const target = Game.enemies.filter(e => e.type === 'walker' && e.y > 380).sort((a, b) => a.x - b.x)[0];
  ok(!!target, '找到地面小魔兽用于震波测试');
  Game.camX = Math.max(0, target.x - 380);
  ph.x = target.x + 80; ph.y = target.y - 40; ph.vy = 640; ph.grounded = false;
  let killed = false, gapAtKill = 0;
  for (let i = 0; i < 40 && !killed; i++) {
    Game.step(1 / 60, { right: false, left: false, jumpHeld: false, jumpPressed: false, dashPressed: false });
    if (!target.alive) { killed = true; gapAtKill = Math.abs((ph.x + ph.w / 2) - (target.x + target.w / 2)); }
  }
  ok(killed, '咚咚锵 落地震波清除附近小魔兽');
  ok(gapAtKill > 45, '震波击杀时没碰到小魔兽（确认是震波而非踩踏）', 'gap=' + gapAtKill.toFixed(0));
}

/* =========================================================
   5. 屏幕流程 / HUD
   ========================================================= */
section('5. 屏幕流程与 HUD');
{
  Game.flags.ghost = false;
  api.UI.go('title'); ok(Game.state === 'title', '标题页');
  api.UI.go('select');
  ok(els.get('s-select').classList.contains('on'), '选择页显示');
  ok(!els.get('s-title').classList.contains('on'), '标题页隐藏');
  api.UI.select('liangjingjing');
  ok(els.get('btn-go').disabled === false, '选中卡片后“确定出发”可用');
  ok(api.UI.selIdx === BEASTS.findIndex(b => b.id === 'liangjingjing'), 'UI 选中项与卡片一致');
  api.UI.startRun();
  ok(Game.beast.id === 'liangjingjing', '确定后使用选中的神兽');
  ok(Game.state === 'ready', '进入关卡准备态');
  ok(els.get('s-ready').classList.contains('on'), '关卡准备页显示');
  ok(!els.get('hud').classList.contains('hidden'), '游戏内 HUD 显示');
  Game.setState('play');
  api.tick(1000); api.tick(1016.7); api.tick(1033.4);
  ok(els.get('hud-score').textContent === String(Game.score), 'HUD 分数同步');
  ok(els.get('hud-level').textContent.indexOf('万里长城') >= 0, 'HUD 显示关卡名');
  ok(/♥/.test(els.get('hud-hearts').textContent), 'HUD 显示血量心形');
  /* 打满一关 */
  const g = Game.grid;
  const goalTx = Math.floor(Game.goalX / TILE);
  Game.player.x = Game.goalX - 6; Game.player.y = Game.goalY + 6;
  Game.player.vx = 0; Game.player.vy = 0;
  Game.timeLeft = 100; Game.coins = 7;
  const sc = Game.score;
  Game.step(1 / 60, { right: false, left: false, jumpHeld: false, jumpPressed: false, dashPressed: false });
  ok(Game.state === 'clear', '抵达宝箱过关');
  ok(Game.score > sc, '过关加分', `${sc} -> ${Game.score}`);
  ok(Game.clearInfo && Game.clearInfo.time === 100, '过关统计剩余时间');
  ok(els.get('s-clear').classList.contains('on'), '过关页显示');
  ok(els.get('clear-title').textContent.indexOf('过关') >= 0, '过关页标题');
  /* 下一关 */
  api.nextLevel();
  ok(Game.levelIdx === 1 && Game.state === 'ready', '进入第二关');
  ok(Game.level.name === '敦煌沙海', '第二关名称', Game.level.name);
  /* 一路推到最后一关：每关都走「ready -> play -> 触到宝箱 -> 过关 -> 下一关」完整链路 */
  const visitedIdx = [0, Game.levelIdx];
  for (let li = 1; li < LEVELS.length; li++) {
    Game.setState('play');
    Game.player.x = Game.goalX - 6; Game.player.y = Game.goalY + 6;
    Game.player.vx = 0; Game.player.vy = 0;
    Game.step(1 / 60, { right: false, left: false, jumpHeld: false, jumpPressed: false, dashPressed: false });
    ok(Game.state === 'clear', `第${li + 1}关 抵达宝箱可过关`, 'state=' + Game.state);
    if (li < LEVELS.length - 1) {
      ok(Game.clearInfo.last === false, `第${li + 1}关 未标记为最后一关`);
      api.nextLevel();
      ok(Game.state === 'ready' && Game.levelIdx === li + 1,
         `进入第${li + 2}关（${LEVELS[li + 1].name}）`, 'idx=' + Game.levelIdx + ' state=' + Game.state);
      visitedIdx.push(Game.levelIdx);
    }
  }
  ok(visitedIdx.length === LEVELS.length && visitedIdx.every((v, i) => v === i),
     `10 关依次推进不跳关（${LEVELS.length} 关）`, visitedIdx.join(','));
  ok(Game.clearInfo.last === true, '最后一关标记为最后一关（可通关）');
  ok(els.get('clear-title').textContent.indexOf('通关') >= 0, '通关标题');
  api.nextLevel();
  ok(Game.state === 'select', '通关后回到选择页');
  /* 生命耗尽 */
  api.startRunId('dingguagua');
  Game.setState('play'); Game.readyT = 0;
  for (let i = 0; i < 4; i++) {
    Game.player.y = ROWS * TILE + 200;
    Game.setState('play');
    Game.step(1 / 60, { right: false, left: false, jumpHeld: false, jumpPressed: false, dashPressed: false });
  }
  ok(Game.state === 'over', '生命耗尽 -> 游戏结束');
  ok(els.get('s-over').classList.contains('on'), '结束页显示');
  ok(parseInt(els.get('over-best').textContent, 10) >= 0, '结束页显示最高分');
  ok(store.get('shenshou-plat-best') !== undefined, '最高分写入 localStorage');
  /* 暂停 / 音效 */
  api.startRunId('wu'); // 无效 id -> 回退
  ok(BEASTS.some(b => b.id === Game.beast.id), '无效神兽 id 回退到默认神兽');
  Game.setState('play');
  api.UI.go('pause');
  ok(els.get('s-pause').classList.contains('on'), '暂停页显示');
  ok(Game.state === 'pause', '暂停状态');
  api.UI.go('play');
  api.toggleSound(false);
  ok(api.Sound.on === false, '音效可关闭');
  let soundErr = null;
  try { api.toggleSound(true); } catch (e) { soundErr = e; }
  ok(!soundErr && api.Sound.on === false, '无 AudioContext 时音效开关优雅降级（不抛异常）',
     'on=' + api.Sound.on + (soundErr ? ' err=' + soundErr.message : ''));
  ok(typeof api.Sound.music === 'boolean', 'BGM 开关状态存在');
  /* 渲染不抛异常：三个主题各渲染一帧 */
  let renderErr = null;
  try {
    for (let li = 0; li < LEVELS.length; li++) {
      Game.loadLevel(li);
      Game.setState('play');
      api.Render.render();
    }
    api.UI.go('title'); api.Render.render();
  } catch (e) { renderErr = e; }
  ok(!renderErr, '三个关卡主题渲染无异常', renderErr && renderErr.message);
  /* 关卡宽度 / 相机 */
  Game.loadLevel(2); Game.setState('play');
  Game.player.x = 100000;
  api.tick(2000); api.tick(2016.7);
  ok(Game.camX <= Game.cols * TILE - api.VIEW_W + 1, '相机不越界', 'camX=' + Game.camX.toFixed(0));
  ok(Game.progress() === 1, '进度条封顶 100%');
}

/* =========================================================
   6. HTML / DOM 契约（防 id 拼写错误 —— 无头桩对任意 id 都返回元素，查不出笔误）
   ========================================================= */
section('6. HTML / DOM 契约');
{
  const htmlIds = new Set([...html.matchAll(/\bid="([^"]+)"/g)].map(m => m[1]));
  const usedIds = new Set([...code.matchAll(/\$\('([^']+)'\)/g)].map(m => m[1]));
  for (const m of code.matchAll(/getElementById\('([^']+)'\)/g)) usedIds.add(m[1]);
  const missing = [...usedIds].filter(id => !htmlIds.has(id));
  ok(missing.length === 0, 'JS 引用的元素 id 都存在于 HTML', '缺少: ' + missing.join(','));
  console.log(`  HTML id ${htmlIds.size} 个，JS 引用 ${usedIds.size} 个`);
  /* 屏幕流程用到的 7 个面板 */
  const screens = ['s-title', 's-select', 's-ready', 's-pause', 's-clear', 's-over', 's-help'];
  ok(screens.every(s => htmlIds.has(s)), '七块面板 id 齐全');
  ok(htmlIds.has('cv') && htmlIds.has('hud') && htmlIds.has('card-list'), '画布/HUD/卡片容器存在');
  /* 标签配对 */
  const openDiv = (html.match(/<div\b/g) || []).length, closeDiv = (html.match(/<\/div>/g) || []).length;
  ok(openDiv === closeDiv, '<div> 标签配对', `${openDiv} vs ${closeDiv}`);
  const openSec = (html.match(/<section\b/g) || []).length, closeSec = (html.match(/<\/section>/g) || []).length;
  ok(openSec === closeSec, '<section> 标签配对', `${openSec} vs ${closeSec}`);
  ok((html.match(/<script>/g) || []).length === 1 && (html.match(/<\/script>/g) || []).length === 1, '只有一段内联脚本');
  ok(!/src\s*=|href\s*=\s*["']https?:/.test(html), '零外部依赖（无外链脚本/样式/字体）');
  ok(/<meta charset="utf-8">/i.test(html) && /lang="zh-CN"/.test(html), 'charset 与语言标注正确');
  ok(/viewport/.test(html), '移动端 viewport 已声明');
  /* 神兽与关卡数据完整性 */
  ok(BEASTS.length >= 6, '神兽数量 >= 6', String(BEASTS.length));
  ok(BEASTS.every(b => b.name && b.skill && b.color && b.hp > 0 && b.speed > 0), '每只神兽都有名字/绝技/配色/属性');
  ok(new Set(BEASTS.map(b => b.id)).size === BEASTS.length, '神兽 id 不重复');
  ok(BEASTS.some(b => b.name === '顶呱呱') && BEASTS.some(b => b.name === '亮晶晶'), '包含顶呱呱与亮晶晶');
  const CANON = ['顶呱呱', '亮晶晶', '恰蓓蓓', '毛茸茸', '咚咚锵', '水当当'];
  const CANON_ID = ['火麒麟', '千年白蛇', '白虎', '九尾狐', '舞狮', '金翅鸟'];
  ok(BEASTS.every(b => CANON.includes(b.name)), '神兽名全部来自《大中华寻宝记》考证名单（不臆造）', BEASTS.map(b => b.name).join('/'));
  ok(BEASTS.every(b => CANON_ID.includes(b.title)), '本尊身份与考证一致', BEASTS.map(b => b.title).join('/'));
  ok(BEASTS.every(b => b.element && b.owner), '每只神兽都有九系属性与主人');
  ok(new Set(BEASTS.map(b => b.element)).size === BEASTS.length, '六只神兽属性各不相同');
  /* 选择页卡片是 innerHTML 拼的，这里直接检查真实生成的 HTML */
  const cardHtml = (els.get('card-list') && els.get('card-list').innerHTML) || '';
  ok((cardHtml.match(/class="card"/g) || []).length === 6, '选择页渲染出 6 张卡片', String((cardHtml.match(/class="card"/g) || []).length));
  ok(CANON.every(n => cardHtml.includes(n)), '卡片含全部考证神兽名', CANON.filter(n => !cardHtml.includes(n)).join(','));
  ok(cardHtml.includes('主人') && cardHtml.includes('class="elem"'), '卡片显示主人与九系属性徽章');
  ok(BEASTS.every(b => cardHtml.includes(b.skill)), '卡片显示每只神兽的绝技');
  ok(LEVELS.length === 10, '共 10 关', String(LEVELS.length));
  ok(LEVELS.every((l, i) => l.idx === i + 1), '关卡序号连续');
  ok(new Set(LEVELS.map(l => l.name)).size === LEVELS.length, '关卡名不重复');
  ok(new Set(LEVELS.map(l => l.theme)).size === LEVELS.length, '每关主题美术各不相同');
  ok(LEVELS.every(l => api.THEMES[l.theme]), '每关主题都在 THEMES 里注册');
  ok(LEVELS.every((l, i) => i === 0 || l.time >= LEVELS[i - 1].time), '限时随关卡不递减');
  ok(LEVELS.every(l => l.name && l.tip && api.THEMES[l.theme] && l.time > 60), '每关都有主题/提示/限时');
}

section('7. 选关界面与进度存档');
{
  const listEl = els.get('level-list');
  const listHtml = (listEl && listEl.innerHTML) || '';
  ok((listHtml.match(/class="lvcard"/g) || []).length === LEVELS.length, '选关页渲染出 10 张关卡卡片');
  ok(LEVELS.every(l => listHtml.includes(l.name)), '卡片含全部关卡名');
  ok(listHtml.includes('<canvas'), '每张卡片带真实地形小地图画布');
  ok(listHtml.includes('第一关') && listHtml.includes('第十关'), '卡片显示中文关序');

  /* 选关 */
  api.UI.selectLevel(6);
  ok(api.UI.lvIdx === 6, '可以选中第 7 关', 'lvIdx=' + api.UI.lvIdx);
  ok((els.get('btn-level-go').textContent || '').indexOf('第七关') >= 0,
     '开始按钮显示所选关卡', els.get('btn-level-go').textContent);
  api.UI.selectLevel(999);
  ok(api.UI.lvIdx === LEVELS.length - 1, '越界选择被夹到最后一关');
  api.UI.selectLevel(-5);
  ok(api.UI.lvIdx === 0, '负数选择被夹到第一关');

  /* 从选中的关卡直接开局（不再只能从第一关开始） */
  api.UI.select('shuidangdang');
  api.UI.selectLevel(4);
  api.UI.startRun();
  ok(Game.levelIdx === 4, '从第 5 关直接开始', 'idx=' + Game.levelIdx);
  ok(Game.level.name === LEVELS[4].name, '关卡内容与所选一致', Game.level.name);
  ok(Game.beast.id === 'shuidangdang', '同时使用所选神兽');
  ok(Game.lives === 3 && Game.score === 0, '新开一局重置分数与生命');

  /* 通关 -> 记录进度 -> 落盘 */
  Game.setState('play');
  Game.player.x = Game.goalX - 6; Game.player.y = Game.goalY + 6;
  Game.player.vx = 0; Game.player.vy = 0;
  Game.step(1 / 60, { right: false, left: false, jumpHeld: false, jumpPressed: false, dashPressed: false });
  ok(Game.state === 'clear', '第 5 关过关');
  ok(api.Progress.isCleared(4), '通关后记录该关已通关');
  const saved = JSON.parse(store.get('shenshou-plat-progress') || '{}');
  ok(saved.cleared && saved.cleared['4'] === 1, '进度写入 localStorage');
  ok(saved.last === 4, '记住最后选择的关卡');
  ok(api.Progress.clearedCount() >= 1, '已通关可计数', String(api.Progress.clearedCount()));
  api.UI.refreshLevelCards();
  ok(els.get('lv-done').textContent === String(api.Progress.clearedCount()), '选关页显示已通关数量');
  const markedHtml = els.get('level-list').innerHTML || '';
  ok(markedHtml.includes('已通关'), '已通关卡片打上标记（重建后仍在）');
  ok((markedHtml.match(/已通关/g) || []).length === api.Progress.clearedCount(), '标记数量 = 已通关关数');

  /* 键盘全流程：标题 -> 选神兽 -> 选关 -> 开局 */
  api.UI.go('title');
  fireKey('Space');
  ok(Game.state === 'select', '标题按空格进入选神兽');
  const selBefore = api.UI.selIdx;
  fireKey('ArrowRight');
  ok(api.UI.selIdx !== selBefore, '选神兽页方向键可切换');
  fireKey('Enter');
  ok(Game.state === 'levels', '选神兽确认后进入选关页');
  const lvBefore = api.UI.lvIdx;
  fireKey('ArrowRight');
  ok(api.UI.lvIdx === Math.min(lvBefore + 1, LEVELS.length - 1), '选关页方向键右移', 'lvIdx=' + api.UI.lvIdx);
  fireKey('ArrowLeft');
  ok(api.UI.lvIdx === lvBefore, '选关页方向键左移回来');
  fireKey('ArrowDown');
  ok(api.UI.lvIdx === Math.min(lvBefore + 5, LEVELS.length - 1), '选关页方向键下移一行(5列)', 'lvIdx=' + api.UI.lvIdx);
  fireKey('ArrowUp');
  ok(api.UI.lvIdx === lvBefore, '选关页方向键上移回来');
  fireKey('Enter');
  ok(Game.state === 'ready' && Game.levelIdx === lvBefore, '选关页回车直接开局', 'idx=' + Game.levelIdx);

  /* 暂停页 / 过关页都能回到选关 */
  api.UI.go('play');
  fireKey('KeyP');
  ok(Game.state === 'pause', '游戏中按 P 暂停');
  clickEl(els.get('btn-pause-levels'));
  ok(Game.state === 'levels', '暂停页可跳到选关');
  clickEl(els.get('btn-level-beast'));
  ok(Game.state === 'select', '选关页可回选神兽');
  fireKey('Escape');
  ok(Game.state === 'title', '选神兽页 Esc 回标题');
  clickEl(els.get('btn-levels-title'));
  ok(Game.state === 'levels', '标题页可直接进选关');
  api.UI.selectLevel(6);
  clickEl(els.get('btn-start'));
  ok(Game.state === 'select' && api.UI.lvIdx === 0, '「从头开始冒险」会把选关重置到第一关', 'lv=' + api.UI.lvIdx);
  clickEl(els.get('btn-level-home'));
  ok(Game.state === 'title', '选关页可回标题');

  /* 进度存档：坏数据不影响启动 */
  store.set('shenshou-plat-progress', '{坏JSON');
  let badOk = true;
  try { api.Progress.load(); } catch (e) { badOk = false; }
  ok(badOk, '存档损坏时不抛异常');
  store.set('shenshou-plat-progress', savedBackup());
  function savedBackup() { return JSON.stringify({ cleared: { 0: 1 }, last: 0 }); }
  api.Progress.load();
  ok(api.Progress.isCleared(0) && api.Progress.clearedCount() === 1, '存档可正常读回');
}

section('8. 移动端与 GitHub Pages');
{
  /* 移动端能力 */
  ok(/<meta name="viewport"[^>]*viewport-fit=cover/.test(html), 'viewport 声明了刘海屏安全区');
  ok(/maximum-scale=1/.test(html) && /user-scalable=no/.test(html), '禁掉双指缩放，避免游戏中被放大');
  ok(/apple-mobile-web-app-capable/.test(html), 'iOS 加到主屏后可全屏运行');
  ok(/rel="icon"[^>]*data:image\/svg\+xml/.test(html), '内联 SVG 图标（不依赖外部文件）');
  ok(/touch-action:\s*none/.test(html), '触屏层禁用了浏览器手势');
  ok(/env\(safe-area-inset-bottom/.test(html) && /env\(safe-area-inset-left/.test(html),
     '触屏按键避让刘海/小白条安全区');
  ok(/id="rotate"/.test(html) && /checkOrientation/.test(html), '竖屏提示浮层 + 检测逻辑');
  ok(/requestFullscreen|webkitRequestFullscreen/.test(html), '支持全屏播放');
  ok(/deviceMemory/.test(html), '低内存手机自动降分辨率');
  ok(/visibilitychange/.test(html), '切到后台自动暂停');
  ok(/100dvh/.test(html), '用 dvh 适配手机地址栏高度变化');
  ok(!/\s(?:src|href)\s*=\s*["']\//.test(html), '没有绝对路径引用（可部署到任意子路径）');
  ok(!/\s(?:src|href)\s*=\s*["']https?:/i.test(html), '源码零外链（离线也能玩）');

  /* 触屏输入：走真实事件监听器 */
  const btnOf = (k) => touchBtns.find(b => b.getAttribute('data-k') === k);
  const jb = btnOf('jump');
  jb.fire('pointerdown', { preventDefault() {}, pointerId: 1 });
  ok(api.Input.jumpHeld && api.Input.jumpPressed, '触屏「跳」按下 -> 产生跳跃输入');
  api.Input.clear();
  jb.fire('pointerup', { preventDefault() {}, pointerId: 1 });
  ok(!api.Input.jumpHeld, '触屏「跳」抬起 -> 释放');
  const rb = btnOf('right');
  rb.fire('pointerdown', { preventDefault() {}, pointerId: 2 });
  ok(api.Input.right === true, '触屏「→」按下 -> 持续右移');
  rb.fire('pointercancel', { preventDefault() {}, pointerId: 2 });
  ok(api.Input.right === false, 'pointercancel 也能释放（不会卡键）');
  const db = btnOf('dash');
  db.fire('pointerdown', { preventDefault() {}, pointerId: 3 });
  ok(api.Input.dashPressed === true, '触屏「冲」按下 -> 冲刺输入');
  api.Input.clear();
  /* 双手同时按：右 + 跳 */
  btnOf('right').fire('pointerdown', { preventDefault() {}, pointerId: 4 });
  jb.fire('pointerdown', { preventDefault() {}, pointerId: 5 });
  ok(api.Input.right === true && api.Input.jumpHeld === true, '双手同时按方向 + 跳都生效');
  api.Input.clear();
  btnOf('right').fire('pointerup', { preventDefault() {} });
  jb.fire('pointerup', { preventDefault() {} });

  /* 切后台自动暂停 + 清空按键 */
  api.UI.startRun();
  Game.setState('play');
  btnOf('right').fire('pointerdown', { preventDefault() {} });
  document.hidden = true;
  fireDoc('visibilitychange', {});
  ok(Game.state === 'pause', '手机切到后台自动暂停');
  ok(api.Input.right === false, '切后台时清空触屏按键');
  document.hidden = false;

  /* 全屏按钮在没有 Fullscreen API 的环境下不能报错 */
  let fullErr = null;
  try {
    clickEl(els.get('btn-full'));
    clickEl(els.get('btn-full-title'));
    clickEl(els.get('btn-rotate-skip'));
  } catch (e) { fullErr = e; }
  ok(!fullErr, '全屏相关按钮在无 API 环境下安全降级', fullErr && fullErr.message);

  /* GitHub Pages 发布产物 */
  const siteIndex = path.join(ROOT, 'index.html');
  ok(fs.existsSync(siteIndex), '根目录 index.html 已生成');
  if (fs.existsSync(siteIndex)) {
    const siteHtml = fs.readFileSync(siteIndex, 'utf8');
    const stripped = siteHtml.replace(/^<!--[\s\S]*?-->\n/, '');
    ok(stripped === html, 'index.html 与 src/platformer.html 内容一致（不是过期产物）');
    ok(!/\s(?:src|href)\s*=\s*["']https?:/i.test(siteHtml), '发布产物零外链（不依赖 CDN/图床/字体）');
    ok(/viewport-fit=cover/.test(siteHtml) && /touch-action:\s*none/.test(siteHtml), '发布产物带移动端适配');
    ok(fs.existsSync(path.join(ROOT, '.nojekyll')), '.nojekyll 存在（跳过 Jekyll 处理）');
    ok(fs.existsSync(path.join(ROOT, 'README.md')), '发布目录带 README');
  }
}

section('结果');
console.log(`通过 ${pass} 项，失败 ${fail} 项`);
if (fail) { console.log('失败清单：'); failures.forEach(f => console.log('  - ' + f)); process.exit(1); }
console.log('全部通过 ✅');
