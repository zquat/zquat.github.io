// Irina Draw: pages of drawings and notes, kept on the device.
// A page is a list of items that never change once made, so undo only keeps older lists:
//   { t: "pen" | "marker" | "eraser", c: colour, w: width, p: [x, y, pressure, ...] }
//   { t: "text", c, s: font size, x, y, v: the words }
const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

const COLOURS = { Black: "#1d2433", Red: "#e5383b", Orange: "#f7862e", Yellow: "#f7c325", Green: "#2f9e5b", Blue: "#2d7dd2", Purple: "#8447c4", Pink: "#ef5da8" };
const SIZES = { pen: [2, 4, 9], marker: [14, 24, 40], eraser: [16, 36, 80], text: [22, 32, 52] };
const FONT = 'ui-rounded, "SF Pro Rounded", system-ui, sans-serif';

let toastTimer;
function toast(words, ms = 3500) { $("toast").textContent = words; $("toast").hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => { $("toast").hidden = true; }, ms); }

// ---- storage: `pages` holds what the gallery shows, `items` the drawing, `kv` the settings
let opening;
const open = () => opening ??= new Promise((ok, no) => {
  const r = indexedDB.open("irina-draw", 1);
  r.onupgradeneeded = () => { for (const s of ["pages", "items", "kv"]) r.result.createObjectStore(s); };
  r.onsuccess = () => { r.result.onclose = () => { opening = null; }; ok(r.result); };
  r.onerror = () => { opening = null; no(r.error); };
});
async function tx(stores, mode, work, again = true) {
  try {
    const db = await open();
    return await new Promise((ok, no) => {
      const t = db.transaction(stores, mode), r = work(t);
      t.oncomplete = () => ok(r?.result);
      t.onabort = t.onerror = () => no(t.error || new Error("Storage failed"));
    });
  } catch (e) {
    // Safari can drop the connection while the app sleeps: open it once more.
    if (!again || e.name !== "InvalidStateError") throw e;
    opening = null;
    return tx(stores, mode, work, false);
  }
}
const get = (s, k) => tx([s], "readonly", (t) => t.objectStore(s).get(k));
const put = (s, k, v) => tx([s], "readwrite", (t) => t.objectStore(s).put(v, k));

// ---- drawing a page
const mid = (P, i) => i === 0 ? [P[0], P[1]] : [(P[i * 3] + P[i * 3 + 3]) / 2, (P[i * 3 + 1] + P[i * 3 + 4]) / 2];
const widthAt = (s, i) => s.t === "pen" ? Math.round(s.w * (.4 + 1.2 * s.p[i * 3 + 2]) * 8) / 8 : s.w;
function setup(c, s) {
  c.globalCompositeOperation = s.t === "eraser" ? "destination-out" : s.t === "marker" ? "multiply" : "source-over";
  c.globalAlpha = s.t === "marker" ? .45 : 1;
  c.strokeStyle = c.fillStyle = s.t === "eraser" ? "#000" : s.c; c.lineCap = c.lineJoin = "round";
}
// The curve pieces from..to, each around point i. Neighbours of one width share a path.
function pieces(c, s, from, to) {
  let w = 0;
  for (let i = from; i <= to; i++) {
    const v = widthAt(s, i), b = mid(s.p, i);
    if (v !== w) { if (w) c.stroke(); c.beginPath(); c.moveTo(...mid(s.p, i - 1)); c.lineWidth = w = v; }
    c.quadraticCurveTo(s.p[i * 3], s.p[i * 3 + 1], ...b);
  }
  if (w) c.stroke();
}
function tail(c, s) {
  const n = s.p.length / 3;
  c.lineWidth = widthAt(s, n - 1); c.beginPath(); c.moveTo(...(n > 1 ? mid(s.p, n - 2) : s.p)); c.lineTo(s.p[n * 3 - 3], s.p[n * 3 - 2]); c.stroke();
}
function drawStroke(c, s) {
  const n = s.p.length / 3;
  c.save(); setup(c, s);
  if (s.t === "marker") {   // see-through, so one path: overlaps inside a stroke must not darken
    c.lineWidth = s.w; c.beginPath(); c.moveTo(s.p[0], s.p[1]);
    for (let i = 1; i < n - 1; i++) c.quadraticCurveTo(s.p[i * 3], s.p[i * 3 + 1], ...mid(s.p, i));
    c.lineTo(s.p[n * 3 - 3], s.p[n * 3 - 2]); c.stroke();
  } else { pieces(c, s, 1, n - 2); tail(c, s); }
  c.restore();
}
const measure = el("canvas").getContext("2d");
const layouts = new WeakMap();
function layout(item, pageW) {
  let l = layouts.get(item);
  if (l) return l;
  measure.font = `${item.s}px ${FONT}`;
  const max = Math.max(item.s, pageW - item.x - 12), lines = [];
  for (const para of item.v.split("\n")) {
    let line = "";
    for (let word of para.split(/(?<=\s)/)) {
      if (line && measure.measureText((line + word).trimEnd()).width > max) { lines.push(line); line = ""; }
      while (word.length > 1 && measure.measureText(word.trimEnd()).width > max) {
        let k = word.length - 1;
        while (k > 1 && measure.measureText(word.slice(0, k)).width > max) k--;
        lines.push(word.slice(0, k)); word = word.slice(k);
      }
      line += word;
    }
    lines.push(line);
  }
  l = { lines, w: Math.max(...lines.map((s) => measure.measureText(s).width)), h: lines.length * item.s * 1.3 };
  layouts.set(item, l);
  return l;
}
function drawText(c, item, pageW) {
  c.fillStyle = item.c; c.font = `${item.s}px ${FONT}`; c.textBaseline = "middle";
  layout(item, pageW).lines.forEach((s, i) => c.fillText(s, item.x, item.y + (i + .5) * item.s * 1.3));
}
function drawPaper(c, { w, h, paper }) {
  c.fillStyle = "#fff"; c.fillRect(0, 0, w, h);
  c.fillStyle = "#b9cfe0";
  if (paper === "lines") for (let y = 72; y < h - 10; y += 36) c.fillRect(0, y, w, 1);
  if (paper === "dots") { c.beginPath(); for (let y = 28; y < h; y += 28) for (let x = 28; x < w; x += 28) { c.moveTo(x + 1.5, y); c.arc(x, y, 1.5, 0, 7); } c.fill(); }
  if (paper === "week") {   // dots spaced so that seven equal columns meet on them; those dots stand out
    const n = Math.max(2, Math.round(w / 7 / 28)), gap = w / 7 / n;
    for (const edge of [false, true]) {
      c.fillStyle = edge ? "#4f7f9f" : "#b9cfe0"; c.beginPath();
      for (let i = 1; i < 7 * n; i++) if ((i % n === 0) === edge) for (let y = gap; y < h; y += gap) { const r = edge ? 2.5 : 1.5; c.moveTo(i * gap + r, y); c.arc(i * gap, y, r, 0, 7); }
      c.fill();
    }
  }
}
function picture(page, items, scale) {
  const size = { width: Math.round(page.w * scale), height: Math.round(page.h * scale) };
  const out = el("canvas", size), ink = el("canvas", size), o = out.getContext("2d"), k = ink.getContext("2d");
  o.scale(scale, scale); k.scale(scale, scale);
  drawPaper(o, page);
  for (const s of items) if (s.t !== "text") drawStroke(k, s);
  o.save(); o.setTransform(1, 0, 0, 1, 0, 0); o.globalCompositeOperation = "multiply"; o.drawImage(ink, 0, 0); o.restore();
  for (const s of items) if (s.t === "text") drawText(o, s, page.w);
  return out;
}

// ---- the open page
const canvas = $("canvas"), ctx = canvas.getContext("2d"), stage = $("stage");
const ink = el("canvas"), ictx = ink.getContext("2d");   // every finished stroke, at the current view
let page = null, items = [], undo = [], redo = [];
let view = { x: 0, y: 0, z: 1 }, inkView = view, fitZ = 1, fitted = true;
let tool = "pen", kit = { pen: { c: COLOURS.Black, s: 1 }, marker: { c: COLOURS.Yellow, s: 1 }, eraser: { s: 1 }, text: { c: COLOURS.Black, s: 0 } };
let finger = true, pencilSeen = false, lastPaper = "blank";
let live = null, typing = null, queued = false;

function paint() { if (!queued) { queued = true; requestAnimationFrame(render); } }
const setView = (c, v) => { const d = devicePixelRatio; c.setTransform(d * v.z, 0, 0, d * v.z, d * v.x, d * v.y); };
function redrawInk() {
  ictx.setTransform(1, 0, 0, 1, 0, 0); ictx.clearRect(0, 0, ink.width, ink.height);
  inkView = { ...view }; setView(ictx, view);
  for (const s of items) if (s.t !== "text") drawStroke(ictx, s);
  paint();
}
function render() {
  queued = false;
  if (!page) return;
  const d = devicePixelRatio;
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.save(); setView(ctx, view);
  ctx.beginPath(); ctx.rect(0, 0, page.w, page.h); ctx.clip();
  drawPaper(ctx, page);
  const k = view.z / inkView.z;
  ctx.save(); ctx.setTransform(k, 0, 0, k, d * (view.x - inkView.x * k), d * (view.y - inkView.y * k));
  ctx.globalCompositeOperation = "multiply"; ctx.drawImage(ink, 0, 0); ctx.restore();
  if (live?.item?.t === "marker") drawStroke(ctx, live.item);
  if (live?.item?.t === "pen") { ctx.save(); setup(ctx, live.item); tail(ctx, live.item); ctx.restore(); }
  for (const s of items) if (s.t === "text" && s !== typing?.old && !live?.gone?.has(s)) drawText(ctx, s === live?.hit && live.moved ? live.moved : s, page.w);
  if (live?.item?.t === "eraser") {
    const p = live.item.p, n = p.length;
    ctx.strokeStyle = "#1d243399"; ctx.lineWidth = 1.5 / view.z; ctx.beginPath(); ctx.arc(p[n - 3], p[n - 2], live.item.w / 2, 0, 7); ctx.stroke();
  }
  ctx.restore();
}
function fit() {
  const W = stage.clientWidth, H = stage.clientHeight;
  fitZ = Math.min((W - 24) / page.w, (H - 24) / page.h); fitted = true;
  view = { z: fitZ, x: (W - page.w * fitZ) / 2, y: (H - page.h * fitZ) / 2 };
}
new ResizeObserver(() => {
  if (!page || !stage.clientWidth) return;
  const d = devicePixelRatio;
  for (const c of [canvas, ink]) { c.width = Math.round(stage.clientWidth * d); c.height = Math.round(stage.clientHeight * d); }
  if (fitted) fit(); else fitZ = Math.min((stage.clientWidth - 24) / page.w, (stage.clientHeight - 24) / page.h);
  redrawInk(); render(); typing?.place();
}).observe(stage);

function buttons() { $("undo").disabled = !undo.length; $("redo").disabled = !redo.length; }
function change(next) { undo.push(items); if (undo.length > 300) undo.shift(); redo = []; items = next; buttons(); touch(); paint(); }
function step(from, to) {
  if (live) return;
  finishTyping();
  if (!from.length) return;
  to.push(items); items = from.pop(); buttons(); touch(); redrawInk();
}
$("undo").onclick = () => step(undo, redo);
$("redo").onclick = () => step(redo, undo);

// saving: a moment after each change, and at once when the app is left
let saveTimer, unsaved = false, saving = Promise.resolve();
function touch() { unsaved = true; clearTimeout(saveTimer); saveTimer = setTimeout(save, 700); }
function save() {
  clearTimeout(saveTimer);
  if (!page || !unsaved) return saving;
  unsaved = false; page.updated = Date.now();
  page.thumb = picture(page, items, 400 / Math.max(page.w, page.h)).toDataURL("image/png");
  const p = { ...page }, list = items;
  return saving = saving.then(() => tx(["pages", "items"], "readwrite", (t) => { t.objectStore("pages").put(p, p.id); t.objectStore("items").put(list, p.id); }))
    .catch((e) => { unsaved = true; toast(`Not saved: ${e.message}. Is the iPad out of space?`, 8000); });
}
addEventListener("visibilitychange", () => { if (document.hidden) { finishTyping(); save(); } });
addEventListener("pagehide", () => { finishTyping(); save(); });

// ---- pencil, fingers and mouse
const at = (e) => { const r = canvas.getBoundingClientRect(); return { x: (e.clientX - r.left - view.x) / view.z, y: (e.clientY - r.top - view.y) / view.z }; };
const round = (v) => Math.round(v * 20) / 20;
const textAt = (p) => items.findLast((s) => { if (s.t !== "text") return false; const l = layout(s, page.w); return p.x > s.x - 10 && p.y > s.y - 6 && p.x < s.x + l.w + 10 && p.y < s.y + l.h + 6; });

function begin(e) {
  const p = at(e), k = kit[tool];
  live = { id: e.pointerId, type: e.pointerType, start: p };
  if (tool === "text") { live.hit = textAt(p); return; }
  live.item = { t: tool, c: k.c, w: SIZES[tool][k.s], p: [] }; live.next = 1; live.gone = new Set();
  extend(e, true);
}
function extend(e, force) {
  const s = live.item, P = s.p, n = P.length, p = at(e);
  if (!force && Math.hypot(p.x - P[n - 3], p.y - P[n - 2]) < .8 / view.z) return;
  let f = e.pointerType === "pen" && e.pressure ? e.pressure : .5;
  if (n) f = P[n - 1] * .6 + f * .4;
  P.push(round(p.x), round(p.y), Math.round(f * 100) / 100);
  if (s.t === "eraser") { const hit = textAt(p); if (hit) live.gone.add(hit); }
}
// Pen and eraser go straight onto the ink, only the new pieces.
function follow() {
  const s = live.item, last = s.p.length / 3 - 2;
  if (s.t !== "marker" && last >= live.next) { ictx.save(); setup(ictx, s); pieces(ictx, s, live.next, last); ictx.restore(); live.next = last + 1; }
  paint();
}
function end(e) {
  const l = live;
  if (l.item) {
    follow(); live = null;
    if (l.item.t === "marker") drawStroke(ictx, l.item); else { ictx.save(); setup(ictx, l.item); tail(ictx, l.item); ictx.restore(); }
    change([...(l.gone.size ? items.filter((s) => !l.gone.has(s)) : items), l.item]);
  } else {
    live = null;
    if (l.moved) change(items.map((s) => s === l.hit ? l.moved : s)); else type(l.hit, l.start);
  }
}
function cancel() { const l = live; live = null; if (l?.item) redrawInk(); else paint(); }

const touches = new Map();
let pinch = null, lastPen = 0;
function startPinch() {
  const c = centre();
  pinch = { ...c, view: { ...view }, first: pinch?.first || { ...view }, time: pinch?.time || performance.now(), most: Math.max(pinch?.most || 0, touches.size), moved: pinch?.moved || false };
}
function centre() {
  const r = canvas.getBoundingClientRect(), a = [...touches.values()].slice(0, 2), b = a[1] || a[0];
  return { cx: (a[0].x + b.x) / 2 - r.left, cy: (a[0].y + b.y) / 2 - r.top, gap: Math.hypot(a[0].x - b.x, a[0].y - b.y) };
}
function dropPinch() { if (!pinch) return; view = pinch.first; pinch = null; paint(); }

canvas.addEventListener("pointerdown", (e) => {
  e.preventDefault();
  if (document.activeElement === $("title")) $("title").blur();
  if (typing) { finishTyping(); return; }
  try { canvas.setPointerCapture(e.pointerId); } catch {}
  if (e.pointerType === "touch") {
    if (live && live.type !== "touch" || performance.now() - lastPen < 400) return;   // a resting hand
    // With a pencil, one touch is taken for a resting hand. Only two fingers landing together move the page.
    const now = performance.now();
    if (!finger && !pinch) for (const [id, t] of touches) if (now - t.since > 300) touches.delete(id);
    touches.set(e.pointerId, { x: e.clientX, y: e.clientY, since: now });
    if (touches.size === 1 && (finger || tool === "text")) return begin(e);
    if (live) cancel();
    if (!finger && !pinch && touches.size < 2) return;
    startPinch();
    return;
  }
  if (e.button !== 0 && e.pointerType === "mouse") return;
  if (e.pointerType === "pen") {
    lastPen = performance.now();
    if (!pencilSeen) { pencilSeen = true; finger = false; keep(); toast("Pencil draws. Use two fingers to move and zoom the page."); }
  }
  if (live) cancel();
  dropPinch(); touches.clear();
  begin(e);
});
canvas.addEventListener("pointermove", (e) => {
  if (live && e.pointerId === live.id) {
    if (e.pointerType === "pen") lastPen = performance.now();
    if (live.item) { const all = e.getCoalescedEvents?.() || []; for (const c of all.length ? all : [e]) extend(c); return follow(); }
    if (live.hit) {
      const p = at(e), dx = p.x - live.start.x, dy = p.y - live.start.y;
      if (live.moved || Math.hypot(dx, dy) * view.z > 8) { live.moved = { ...live.hit, x: clamp(live.hit.x + dx, 0, page.w - 40), y: clamp(live.hit.y + dy, 0, page.h - 20) }; paint(); }
    }
    return;
  }
  if (!touches.has(e.pointerId) || !pinch) return;
  Object.assign(touches.get(e.pointerId), { x: e.clientX, y: e.clientY });
  const c = centre(), v = pinch.view;
  if (!pinch.moved && Math.hypot(c.cx - pinch.cx, c.cy - pinch.cy) < 8 && Math.abs(c.gap - pinch.gap) < 12) return;
  pinch.moved = true;
  const z = touches.size > 1 && pinch.gap ? clamp(v.z * c.gap / pinch.gap, fitZ * .6, fitZ * 10) : v.z;
  view = { z, x: c.cx - (pinch.cx - v.x) * z / v.z, y: c.cy - (pinch.cy - v.y) * z / v.z };
  paint();
});
function lift(e) {
  if (e.pointerType === "pen") lastPen = performance.now();
  const known = touches.delete(e.pointerId);
  if (live && e.pointerId === live.id) return e.type === "pointercancel" ? cancel() : end(e);
  if (!known || !pinch) return;
  // The iPad cancels a hand's touches when the pencil lands: put the page back where it was.
  if (e.type === "pointercancel") { dropPinch(); touches.clear(); return; }
  if (touches.size) return startPinch();
  const p = pinch; pinch = null;
  if (!p.moved) {   // two fingers undo, three redo
    if (e.type === "pointerup" && performance.now() - p.time < 350) { if (p.most === 2) step(undo, redo); if (p.most === 3) step(redo, undo); }
    return;
  }
  settle();
}
// Never leave the page smaller than the screen or pushed out of sight.
function settle() {
  if (view.z <= fitZ * 1.02) fit();
  else {
    fitted = false;
    const W = stage.clientWidth, H = stage.clientHeight, w = page.w * view.z, h = page.h * view.z;
    view.x = w + 24 < W ? (W - w) / 2 : clamp(view.x, W - w - 12, 12);
    view.y = h + 24 < H ? (H - h) / 2 : clamp(view.y, H - h - 12, 12);
  }
  redrawInk();
}
canvas.addEventListener("pointerup", lift);
canvas.addEventListener("pointercancel", lift);
canvas.addEventListener("wheel", (e) => {
  e.preventDefault();
  if (live) return;
  finishTyping();
  if (e.ctrlKey) { const r = canvas.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top, z = clamp(view.z * Math.exp(-e.deltaY / 200), fitZ, fitZ * 10); view = { z, x: x - (x - view.x) * z / view.z, y: y - (y - view.y) * z / view.z }; }
  else view = { ...view, x: view.x - e.deltaX, y: view.y - e.deltaY };
  settle();
}, { passive: false });
// Without this, Safari shows its magnifier or selects things under the pencil.
for (const t of ["touchstart", "touchmove"]) canvas.addEventListener(t, (e) => e.preventDefault(), { passive: false });
for (const t of ["gesturestart", "contextmenu"]) document.addEventListener(t, (e) => { if (!e.target.matches("input, textarea")) e.preventDefault(); });

// ---- typing
function type(old, p) {
  const s = SIZES.text[kit.text.s];
  const item = old || { t: "text", c: kit.text.c, s, x: round(clamp(p.x, 8, page.w - 80)), y: round(clamp(p.y - s * .65, 0, page.h - s * 1.3)), v: "" };
  const box = el("textarea", { value: item.v, spellcheck: false, ariaLabel: "Text on the page" });
  typing = { old, item, box };
  const place = () => {
    const { z, x, y } = view, i = typing.item;
    Object.assign(box.style, { left: `${x + i.x * z}px`, top: `${y + i.y * z}px`, width: `${Math.max(i.s, page.w - i.x - 12) * z}px`, fontSize: `${i.s * z}px`, color: i.c, height: "0" });
    box.style.height = `${Math.max(box.scrollHeight, i.s * z * 1.3)}px`;
  };
  typing.place = place;
  box.oninput = place;
  box.onblur = () => setTimeout(() => { if (typing?.box === box && document.activeElement !== box && !document.hidden) finishTyping(); }, 250);
  box.onkeydown = (e) => { if (e.key === "Escape") finishTyping(); };
  stage.append(box); place(); box.focus(); paint();
}
function finishTyping() {
  if (!typing) return;
  const { old, item, box } = typing, v = box.value.replace(/\s+$/, "");
  typing = null; box.remove(); scrollTo(0, 0);
  const next = v && { ...item, v };
  if (old && next && old.v === v && old.c === item.c && old.s === item.s) paint();
  else if (old) change(next ? items.map((s) => s === old ? next : s) : items.filter((s) => s !== old));
  else if (next) change([...items, next]);
}

// ---- tools
const keep = () => put("kv", "settings", { kit, finger, pencilSeen, lastPaper }).catch(() => {});
function drawKit() {
  for (const b of $("tools").children) b.setAttribute("aria-pressed", b.dataset.tool === tool);
  const k = kit[tool];
  $("sizes").replaceChildren(...["Small", "Medium", "Large"].map((name, i) => {
    const dot = el("i"); dot.style.cssText = `width:${[6, 13, 22][i]}px;height:${[6, 13, 22][i]}px`;
    const b = el("button", { ariaLabel: name, ariaPressed: String(k.s === i), onclick: () => pick({ s: i }) }, dot);
    return b;
  }));
  $("colours").classList.toggle("off", tool === "eraser");
  $("colours").replaceChildren(...Object.entries(COLOURS).map(([name, c]) => {
    const b = el("button", { ariaLabel: name, ariaPressed: String(k.c === c), onclick: () => pick({ c }) }, el("i"));
    b.style.setProperty("--c", c);
    return b;
  }));
}
function pick(what) {
  Object.assign(kit[tool], what); keep(); drawKit();
  if (typing) { const { c, s } = kit.text; typing.item = { ...typing.item, ...("c" in what ? { c } : { s: SIZES.text[s] }) }; typing.place(); typing.box.focus(); }
}
$("tools").onclick = (e) => { const t = e.target.closest("button")?.dataset.tool; if (t) { finishTyping(); tool = t; drawKit(); } };

// ---- page options
const menu = $("menu");
function drawMenu() { for (const b of $("papers").children) b.setAttribute("aria-pressed", b.dataset.paper === page.paper); $("finger").checked = finger; $("delete").textContent = "Delete page"; $("delete").classList.remove("sure"); }
$("more").onclick = () => { finishTyping(); drawMenu(); menu.showModal(); };
$("close").onclick = () => menu.close();
menu.onclick = (e) => { if (e.target === menu) { const r = menu.getBoundingClientRect(); if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) menu.close(); } };
$("papers").onclick = (e) => { const p = e.target.dataset.paper; if (p) { page.paper = lastPaper = p; keep(); touch(); drawMenu(); paint(); } };
$("finger").onchange = (e) => { finger = e.target.checked; keep(); };
$("share").onclick = () => {
  const name = (page.title || "Drawing").replace(/[^\p{L}\p{N} _-]+/gu, " ").trim() || "Drawing";
  picture(page, items, 2).toBlob(async (blob) => {
    if (!blob) return toast("The picture could not be made.");
    const file = new File([blob], `${name}.png`, { type: "image/png" });
    if (navigator.canShare?.({ files: [file] })) {
      try { await navigator.share({ files: [file] }); } catch (e) { if (e.name !== "AbortError") toast("Sharing did not work. Try again."); }
    } else { const a = el("a", { href: URL.createObjectURL(blob), download: file.name }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); }
  }, "image/png");
};
$("delete").onclick = async () => {
  const b = $("delete");
  if (!b.classList.contains("sure")) { b.classList.add("sure"); b.textContent = "Tap again to delete for good"; return; }
  clearTimeout(saveTimer); unsaved = false;
  const { id } = page;
  try { await saving; await tx(["pages", "items"], "readwrite", (t) => { t.objectStore("pages").delete(id); t.objectStore("items").delete(id); }); }
  catch (e) { return toast(`Not deleted: ${e.message}`); }
  menu.close(); page = null; await showGallery();
};
$("title").oninput = (e) => { page.title = e.target.value.trim(); touch(); };
$("title").onkeydown = (e) => { if (e.key === "Enter") e.target.blur(); };
$("title").onblur = () => scrollTo(0, 0);

addEventListener("keydown", (e) => {
  if (!page || menu.open || e.target.matches("input, textarea") || !(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== "z") return;
  e.preventDefault(); if (e.shiftKey) step(redo, undo); else step(undo, redo);
});

// ---- gallery
async function openPage(p, list) {
  page = p; items = list; undo = []; redo = []; live = pinch = null; touches.clear(); unsaved = false; tool = "pen";
  $("gallery").hidden = true; $("editor").hidden = false; $("title").value = p.title;
  drawKit(); buttons();
  const d = devicePixelRatio, W = stage.clientWidth, H = stage.clientHeight;
  if (!p.w) { p.w = Math.max(320, W - 24); p.h = Math.max(320, H - 24); }   // a new page fills the screen as it is held now
  for (const c of [canvas, ink]) { c.width = Math.round(W * d); c.height = Math.round(H * d); }
  fit(); redrawInk();
}
async function showGallery() {
  const pages = (await tx(["pages"], "readonly", (t) => t.objectStore("pages").getAll())).sort((a, b) => b.updated - a.updated);
  const day = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short", year: "numeric" });
  $("pages").replaceChildren(...pages.map((p) => el("button", { onclick: async () => {
    try { await openPage(p, await get("items", p.id) || []); } catch (e) { toast(`Could not open the page: ${e.message}`); }
  } }, el("span", {}, el("img", { src: p.thumb, alt: "" })), el("b", { textContent: p.title || "Untitled" }), el("small", { textContent: day.format(p.updated) }))));
  if (!pages.length) $("pages").append(el("p", { textContent: "No pages yet. Tap New page to start drawing." }));
  $("editor").hidden = true; $("gallery").hidden = false;
}
$("new").onclick = () => openPage({ id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, title: "", paper: lastPaper, updated: Date.now() }, []);
$("back").onclick = async () => {
  finishTyping(); await save();
  if (unsaved) return;   // the save failed and said so: stay, so nothing is lost
  page = null; await showGallery();
};

try {
  const s = await get("kv", "settings");
  if (s) ({ kit, finger, pencilSeen, lastPaper } = s);
  await showGallery();
} catch (e) { toast(`Storage is not available: ${e.message}. Private browsing can cause this.`, 15000); }
const installed = navigator.standalone || matchMedia("(display-mode: standalone)").matches;
$("hint").hidden = installed || !("standalone" in navigator) || navigator.maxTouchPoints < 2;
navigator.storage?.persist?.();
navigator.serviceWorker?.register("sw.js").catch(() => {});
