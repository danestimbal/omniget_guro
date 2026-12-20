// Draws the small walking Guro_Ai used by World and the desktop pet: one
// 48x64 frame per entry of static/world/omni/atlas.json (feet at y=60).
// Usage: node sprites.mjs <out dir>; see scripts/guroai-sprites.sh.
import fs from "fs";
const N = "#12163a", SKIN = "#f2b27a", SHIRT = "#ffffff", TAN = "#e2b15e", STRAW = "#c9924a", RED = "#e0432f", PANTS = "#2b4fb3";
const outDir = process.argv[2];
const atlas = JSON.parse(fs.readFileSync(new URL("../../static/world/omni/atlas.json", import.meta.url), "utf8"));
const o = `stroke="${N}" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round"`;
const TAU = Math.PI * 2;
// How far the face is turned: 0 front, 1 side. Back views show hair instead.
const VIEW = { S: { t: 0 }, SW: { t: 0.5 }, W: { t: 1 }, NW: { t: 0.6, back: true }, N: { t: 0, back: true } };

function limb(x1, y1, x2, y2, color, w = 3.6, end = SKIN) {
  const l = (c, k) => `<path d="M${x1} ${y1}L${x2} ${y2}" stroke="${c}" stroke-width="${k}" stroke-linecap="round" fill="none"/>`;
  return l(N, w + 2.6) + l(color, w) + `<circle cx="${x2}" cy="${y2}" r="2.3" fill="${end}" ${o} stroke-width="1.1"/>`;
}
function leg(x, hip, foot, dx) {
  return `<path d="M${x} ${hip}L${x + dx} ${foot - 2}" stroke="${N}" stroke-width="7" stroke-linecap="round"/><path d="M${x} ${hip}L${x + dx} ${foot - 3}" stroke="${PANTS}" stroke-width="4.4" stroke-linecap="round"/><ellipse cx="${x + dx - 0.6}" cy="${foot - 1.2}" rx="3.9" ry="2.2" fill="${N}"/>`;
}
function head(view, y, st) {
  const { t, back } = VIEW[view], f = -6.2 * t;
  let h = "";
  if (back) {
    h += `<ellipse cx="24" cy="${y}" rx="10.4" ry="10.6" fill="${N}" ${o}/>`;
    if (view === "NW") h += `<path d="M14.4 ${y - 3}Q12.4 ${y + 3} 16 ${y + 8}L18.4 ${y + 5}V${y - 3}Z" fill="${SKIN}" ${o} stroke-width="1"/>`;
    h += `<path d="M20 ${y + 9.6}H28V${y + 12}H20Z" fill="${SKIN}" ${o} stroke-width="1"/>`;
  } else {
    h += `<path d="M20.5 ${y + 8}H27.5V${y + 13}H20.5Z" fill="${SKIN}"/>`;
    h += `<ellipse cx="24" cy="${y}" rx="10.4" ry="11" fill="${N}" ${o}/>`;
    if (t < 0.9) h += `<ellipse cx="13.8" cy="${y + 1.5}" rx="1.9" ry="2.6" fill="${SKIN}" ${o} stroke-width="1"/>`;
    const fw = 9.4 - 1.2 * t;
    h += `<path d="M${24 + f * 0.22 - fw} ${y - 4}Q${24 + f * 0.22} ${y - 8} ${24 + f * 0.22 + fw * (1 - 0.42 * t)} ${y - 4}V${y + 3}Q${24 + f * 0.3 + fw * 0.8 * (1 - 0.4 * t)} ${y + 10.6} ${24 + f * 0.35} ${y + 11}Q${24 + f * 0.22 - fw} ${y + 10} ${24 + f * 0.22 - fw} ${y + 3}Z" fill="${SKIN}" ${o} stroke-width="1.1"/>`;
    h += `<ellipse cx="${34.2 - 5.2 * t}" cy="${y + 1.5}" rx="1.9" ry="2.6" fill="${SKIN}" ${o} stroke-width="1"/>`;
    const eyes = t > 0.9 ? [18 - 1.6] : [24 + f - 4.1 + t, 24 + f + 4.1 - t];
    for (const x of eyes) {
      h += `<rect x="${x - 3.1}" y="${y - 2.5}" width="6.2" height="5.2" rx="1.6" fill="#fff" stroke="${N}" stroke-width="1.15"/>`;
      h += st.closed ? `<path d="M${x - 1.6} ${y + 0.4}Q${x} ${y + 1.6} ${x + 1.6} ${y + 0.4}" stroke="${N}" stroke-width="1" fill="none"/>` : `<circle cx="${x - 0.5 * t}" cy="${y + 0.2}" r="1.35" fill="${N}"/>`;
    }
    h += t > 0.9 ? `<path d="M19.5 ${y - 0.6}L27.5 ${y - 1}" stroke="${N}" stroke-width="1.1"/>` : `<path d="M${eyes[0] + 3} ${y - 0.6}H${eyes[1] - 3}" stroke="${N}" stroke-width="1.1"/>`;
    const mx = 24 + f * (t > 0.9 ? 1.15 : 0.95), mw = 3.2 - 1.1 * t;
    h += st.mouth ? `<ellipse cx="${mx}" cy="${y + 6.4}" rx="${mw * 0.8}" ry="${st.mouth}" fill="#8f1d1d" stroke="${N}" stroke-width="0.9"/>` : `<path d="M${mx - mw} ${y + 5.6}Q${mx} ${y + 8.6} ${mx + mw} ${y + 5.6}" stroke="${N}" stroke-width="1.2" fill="none" stroke-linecap="round"/>`;
  }
  const hy = y - 7.2, tilt = back ? 0 : -3 * t;
  h += `<g transform="rotate(${tilt} 24 ${hy})"><ellipse cx="24" cy="${hy}" rx="17.6" ry="5" fill="${STRAW}" ${o}/><path d="M6.6 ${hy - 0.6}Q8 ${hy - 5.6} 24 ${hy - 5.8}Q40 ${hy - 5.6} 41.4 ${hy - 0.6}Q34 ${hy + 2} 24 ${hy + 2}Q14 ${hy + 2} 6.6 ${hy - 0.6}Z" fill="${RED}" ${o} stroke-width="1"/><path d="M12 ${hy - 2.2}Q14 ${hy - 11.6} 24 ${hy - 11.8}Q34 ${hy - 11.6} 36 ${hy - 2.2}Q24 ${hy + 0.8} 12 ${hy - 2.2}Z" fill="${TAN}" ${o}/><path d="M17 ${hy - 4}Q18 ${hy - 8.4} 21.4 ${hy - 9.6}" stroke="#fff3dc" stroke-width="1.3" fill="none" stroke-linecap="round"/><ellipse cx="24" cy="${hy - 12}" rx="2.6" ry="1.5" fill="${RED}" ${o} stroke-width="1"/></g>`;
  return h;
}
function body(view, y, drop) {
  const { t, back } = VIEW[view], w = 8.8 - 2.2 * t, b = 52.5 + drop;
  let s = `<path d="M${24 - w + 1.5} ${y}H${24 + w - 1.5}Q${24 + w + 0.4} ${y + 1} ${24 + w + 0.6} ${b}H${24 - w - 0.6}Q${24 - w - 0.4} ${y + 1} ${24 - w + 1.5} ${y}Z" fill="${SHIRT}" ${o}/><path d="M${24 - w - 0.4} ${b - 2}H${24 + w + 0.4}V${b}H${24 - w - 0.4}Z" fill="${PANTS}" stroke="${N}" stroke-width="1"/>`;
  if (!back) {
    const x = 24 - 5 * t;
    s += `<path d="M${x - 1.6} ${y + 0.6}H${x + 1.6}L${x + 0.9} ${y + 3}L${x + 2} ${y + 9.6}L${x} ${y + 11.8}L${x - 2} ${y + 9.6}L${x - 0.9} ${y + 3}Z" fill="${RED}" stroke="${N}" stroke-width="0.9" stroke-linejoin="round"/>`;
  }
  return s;
}
function draw(anim, view, i, n) {
  const p = (i / n) * TAU, { t, back } = VIEW[view], side = t > 0.9, w = 8.8 - 2.2 * t;
  const seated = anim === "sit" || anim === "sleep";
  const bob = anim === "walk" ? -Math.abs(Math.sin(p)) * 1.3 : -(1 - Math.cos(p)) * (anim === "sleep" ? 0.7 : 0.45);
  const drop = seated ? 4 : 0, y = 36 + bob + drop, hy = 25.6 + bob * 1.15 + drop + (anim === "sleep" ? 1 : 0);
  const st = { closed: anim === "sleep" || (anim === "idle" && i === n - 1), mouth: anim === "talk" ? [0, 1.7, 2.5, 1.5][i % 4] : 0 };
  let legs = "", arms = "", front = "";
  if (seated) {
    const k = side ? -8 : -3 * t;
    legs = leg(20.5 + t, 56, 60, side ? k : -3.5 + k) + leg(27.5 - 3 * t, 56, 60, side ? k + 3 : 3.5 + k);
  } else if (anim === "walk") {
    const sw = Math.sin(p), lift = (v) => Math.max(0, v) * 2.4, st2 = t * 4.6;
    legs = leg(20.4 + 1.8 * t, 52, 60 - lift(Math.cos(p)), -sw * st2) + leg(27.6 - 1.8 * t, 52, 60 - lift(-Math.cos(p)), sw * st2);
  } else legs = leg(20.4 + 1.2 * t, 52, 60, 0) + leg(27.6 - 1.2 * t, 52, 60, 0);
  const lx = 24 - w + 0.4, rx = 24 + w - 0.4, sy = y + 3;
  const rest = (x, d, s = 0) => limb(x, sy, x + d * 2.4 + s, sy + 10, SHIRT);
  let L = rest(lx, -1), Rr = rest(rx, 1);
  if (anim === "walk") { const s = Math.sin(p) * (1.5 + 4 * t); L = rest(lx, -1, s); Rr = rest(rx, 1, -s); }
  if (anim === "talk") { const g = Math.sin(p) * 2; Rr = limb(rx, sy, rx + 5, sy + 4 - g, SHIRT); L = limb(lx, sy, lx - 3.5, sy + 8 + g, SHIRT); }
  if (anim === "wave") { const g = Math.sin(p) * 3; const x = side || view === "SW" || view === "NW" ? lx : rx, d = x === lx ? -1 : 1; const up = limb(x, sy, x + d * 7 + g, sy - 8, SHIRT); if (d < 0) L = up; else Rr = up; }
  if (anim === "sit") { L = limb(lx, sy, 20 - 4 * t, sy + 11, SHIRT); Rr = limb(rx, sy, 28 - 8 * t, sy + 11, SHIRT); }
  if (anim === "sleep") { L = limb(lx, sy, 22 - 3 * t, sy + 10, SHIRT); Rr = limb(rx, sy, 26 - 6 * t, sy + 10, SHIRT); }
  if (anim === "work") {
    const a = Math.sin(p * 2) * 1.2, c = 24 - 9 * t;
    if (!back) {
      front = `<path d="M${c - 8 + 3 * t} ${y + 8}H${c + 8 - 3 * t}L${c + 9.5 - 3 * t} ${y + 16}H${c - 9.5 + 3 * t}Z" fill="#f97316" ${o}/><path d="M${c} ${y + 8.4}V${y + 15.6}" stroke="${N}" stroke-width="1"/>`;
      L = ""; Rr = "";
      front += limb(lx, sy, c - 7 + 3 * t, y + 11 + a, SHIRT) + limb(rx, sy, c + 7 - 3 * t, y + 11 - a, SHIRT);
    } else { L = limb(lx, sy, lx - 2.5 + 1, sy + 6 + a, SHIRT); Rr = limb(rx, sy, rx + 2.5 - 4 * t, sy + 6 - a, SHIRT); }
  }
  const b = body(view, y, drop);
  arms = side ? [Rr, L] : ["", L + Rr];
  let z = "";
  if (anim === "sleep") z = [0, 1].map((k) => { const q = ((i + k * 2) % n) / n; const s = 1.6 + q * 1.8, x = 38 + q * 4, yy = 15 - q * 9; return `<path d="M${x} ${yy}h${s}l${-s} ${s}h${s}" stroke="#2f8de4" stroke-width="1.3" fill="none" stroke-linejoin="round" stroke-linecap="round" opacity="${1 - q * 0.6}"/>`; }).join("");
  const order = anim === "wave" ? legs + arms[0] + b + head(view, hy, st) + arms[1] : back ? legs + arms[0] + arms[1] + b + head(view, hy, st) : legs + arms[0] + b + arms[1] + front + head(view, hy, st);
  return order + z;
}
const counts = {};
for (const k of Object.keys(atlas.frames)) { const [, a, d] = k.split("/"); counts[`${a}/${d}`] = (counts[`${a}/${d}`] ?? 0) + 1; }
const cell = (a, d, i, x, y) => `<svg x="${x}" y="${y}" width="48" height="64" viewBox="0 0 48 64">${draw(a, d, i, counts[`${a}/${d}`])}</svg>`;
const page = (w, h, body, k) => `<body style="margin:0;background:transparent"><svg xmlns="http://www.w3.org/2000/svg" width="${w * k}" height="${h * k}" viewBox="0 0 ${w} ${h}">${body}</svg></body>`;
let sheet = "";
for (const [k, f] of Object.entries(atlas.frames)) { const [, a, d, i] = k.split("/"); sheet += cell(a, d, +i, f.x, f.y); }
fs.writeFileSync(`${outDir}/atlas.html`, page(1024, 1024, sheet, 4));
// Same pose order as OMNI_STRIP in src/lib/omni/skins.ts.
let strip = "", x = 0;
for (const [a, n] of [["idle", 4], ["talk", 4], ["wave", 6], ["sleep", 4], ["work", 8]]) for (let i = 0; i < n; i++, x += 48) strip += cell(a, "S", i, x, 0);
fs.writeFileSync(`${outDir}/strip.html`, page(1248, 64, strip, 4));
