// Draws the icons that have no generated art: the Guro_Ai cutout holding a
// simple object. Writes compose.html (one 512px cell each) and prints the list.
// Run through scripts/guroai-compose.sh.
import fs from "fs";
const N = "#12163a", SK = "#f2b27a";
const s = `stroke="${N}" stroke-width="13" stroke-linejoin="round" stroke-linecap="round"`;
const thin = `stroke="${N}" stroke-width="8" stroke-linejoin="round" stroke-linecap="round"`;
const line = (d, c, w = 14) => `<path d="${d}" fill="none" stroke="${c}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;
const out = (d, c, w = 14) => line(d, N, w + 14) + line(d, c, w);
const p = (d, c, a = s) => `<path d="${d}" fill="${c}" ${a}/>`;
const r = (x, y, w, h, c, rx = 16, a = s) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}" fill="${c}" ${a}/>`;
const c = (x, y, q, f, a = s) => `<circle cx="${x}" cy="${y}" r="${q}" fill="${f}" ${a}/>`;
const hand = (x, y) => `<ellipse cx="${x}" cy="${y}" rx="25" ry="21" fill="${SK}" stroke="${N}" stroke-width="10"/>`;
const hands = (x = 112, y = 20) => hand(-x, y) + hand(x, y);
const play = (x, y, k, f = "#fff", a = "") => `<path d="M${x - k * 0.7} ${y - k}L${x + k} ${y}L${x - k * 0.7} ${y + k}Z" fill="${f}" stroke="${f}" stroke-width="8" stroke-linejoin="round" ${a}/>`;
const spark = (x, y, k) => p(`M${x} ${y - k}Q${x + k * 0.2} ${y - k * 0.2} ${x + k} ${y}Q${x + k * 0.2} ${y + k * 0.2} ${x} ${y + k}Q${x - k * 0.2} ${y + k * 0.2} ${x - k} ${y}Q${x - k * 0.2} ${y - k * 0.2} ${x} ${y - k}Z`, "#fbbf24", thin);
const vinyl = (x, y, q, f) => c(x, y, q, N) + `<circle cx="${x}" cy="${y}" r="${q * 0.72}" fill="none" stroke="#4b5078" stroke-width="5"/>` + c(x, y, q * 0.4, f, "") + c(x, y, q * 0.1, "#fff", "");
const clock = (f) => c(0, 8, 104, f) + c(0, 8, 74, "#fff8ea", thin) + line("M0 -36V8L34 30", N, 13);
const globe = c(0, 14, 112, "#2f8de4") + p("M-92 -22Q-50 -78 -10 -70Q0 -44 -34 -30Q-30 0 -62 10Q-92 6 -92 -22Z", "#35a852", thin) + p("M-30 40Q10 14 30 44Q26 90 -2 106Q-30 84 -30 40Z", "#35a852", thin) + p("M36 -62Q84 -44 96 0Q74 22 52 4Q30 -20 36 -62Z", "#35a852", thin);
const bubble = (f) => p("M-84 -84H84Q112 -84 112 -56V36Q112 64 84 64H-14L-58 106V64H-84Q-112 64 -112 36V-56Q-112 -84 -84 -84Z", f);
const tv = (x, y, w, h, f) => out(`M${x + w * 0.35} ${y}L${x + w * 0.15} ${y - 34}M${x + w * 0.65} ${y}L${x + w * 0.85} ${y - 34}`, "#8b93a7", 6) + r(x, y, w, h, f, 18) + r(x + 18, y + 18, w - 36, h - 36, "#fff8ea", 10, thin);
const note = (x, y, f) => p(`M${x} ${y}V-${0 - (y - 70)}`, "none", "") + line(`M${x} ${y}V${y - 62}L${x + 26} ${y - 70}`, f, 10) + c(x - 12, y, 13, f, "");

const A = {
  "menu/phonechat": c(0, 4, 108, "#16a34a") + p("M-84 60L-108 110L-40 98Z", "#16a34a") + c(0, 4, 100, "#16a34a", "") + `<g transform="rotate(-12)"><path d="M-46 -52Q-64 -44 -58 -14Q-40 44 18 60Q46 64 54 46L56 34L22 14L4 28Q-18 16 -28 -8L-14 -26L-32 -58Z" fill="#fff"/></g>` + hands(116, 14),
  "menu/world": globe + hand(-74, -74) + hand(74, -74),
  "tube/explore": c(0, 8, 106, "#0f9aa0") + c(0, 8, 78, "#fff8ea", thin) + p("M0 -54L22 8H-22Z", "#dc2626", thin) + p("M0 70L22 8H-22Z", "#cbd5e1", thin) + hands(112, 20),
  "tube/history": clock("#b4733a") + out("M-60 -92A118 118 0 0 1 112 -20", "#fbbf24", 12) + p("M-52 -124L-96 -78L-36 -64Z", "#fbbf24", thin) + hands(112, 40),
  "tube/watch-later": out("M-62 94L-84 116M62 94L84 116", "#1c4ed8", 12) + c(-64, -78, 32, "#1c4ed8") + c(64, -78, 32, "#1c4ed8") + clock("#1c4ed8") + hands(114, 30),
  "tube/subscriptions": c(0, 88, 24, "#fbbf24") + p("M-100 70Q-70 44 -70 -10Q-66 -84 0 -88Q66 -84 70 -10Q70 44 100 70Z", "#dc2626") + out("M-112 -52Q-128 -22 -118 8M112 -52Q128 -22 118 8", "#fbbf24", 8),
  "tube/liked": spark(100, -78, 34) + r(-96, -8, 54, 108, "#1c4ed8", 12) + p("M-42 4L0 -34Q4 -92 26 -92Q54 -88 44 -24H84Q108 -20 102 6L88 78Q82 100 58 100H-42Z", SK) + line("M50 14H90M46 46H84M44 76H74", N, 8),
  "tube/import": r(-76, -108, 46, 40, "#dc2626", 8, thin) + r(-24, -116, 46, 40, "#1c4ed8", 8, thin) + r(28, -108, 46, 40, "#7c3aed", 8, thin) + p("M-100 -20H100V104H-100Z", "#c98b4e") + p("M-100 -20L-126 -62H-40L0 -20L40 -62H126L100 -20Z", "#e0a566") + p("M-20 -4H20V40H48L0 86L-48 40H-20Z", "#f97316", thin),
  "tube/queue": ["#7c3aed", "#1c4ed8", "#dc2626"].map((f, i) => r(-86 + i * 4, 46 - i * 64, 164, 56, f, 12) + play(-4 + i * 4, 74 - i * 64, 16)).join("") + hands(108, 44),
  "tube/radio": out("M54 -60L96 -124", "#8b93a7", 6) + r(-114, -60, 228, 160, "#0f9aa0", 26) + c(-48, 20, 46, "#fff8ea", thin) + c(-48, 20, 20, N, "") + r(22, -28, 70, 34, "#fbbf24", 8, thin) + c(38, 52, 15, "#dc2626", thin) + c(80, 52, 15, "#fff8ea", thin),
  "tube/mix": vinyl(-84, 44, 62, "#dc2626") + vinyl(84, 44, 62, "#1c4ed8") + vinyl(0, 50, 72, "#fbbf24"),
  "tube/shorts-off": r(-66, -112, 132, 220, N, 24) + r(-50, -90, 100, 168, "#fff8ea", 10, "") + c(0, -6, 40, "#fff", `stroke="#dc2626" stroke-width="13"`) + line("M-27 -33L27 21", "#dc2626", 13) + hands(76, 20),
  "tube/dearrow": r(-112, -62, 224, 152, "#fff8ea", 18) + c(0, 14, 46, "#fff", `stroke="#dc2626" stroke-width="14"`) + line("M-31 -17L31 45", "#dc2626", 14) + p("M62 -24L70 -92L88 -74L124 -110L142 -92L106 -56L124 -38Z", "#2f8de4", thin) + hands(116, 50),
  "tube/sponsorblock": p("M0 -112Q52 -84 104 -84Q112 50 0 114Q-112 50 -104 -84Q-52 -84 0 -112Z", "#16a34a") + play(-34, 0, 36) + play(34, 0, 36) + hands(106, 24),
  "video/addons": p("M-112 -44H-70Q-76 -86 -48 -86Q-20 -86 -26 -44H4V0Q46 -6 46 24Q46 54 4 48V100H-112Z", "#35a852") + p("M12 -44H112V100H12V54Q52 56 52 24Q52 -8 12 -6Z", "#fbbf24") + hands(114, 40),
  "video/anime": out("M-96 104Q-30 40 84 -70M-20 34Q30 40 74 20", "#8a5a34", 10) + [[-58, 40], [8, -14], [84, -74], [82, 18], [-96, 96]].map(([x, y]) => [0, 72, 144, 216, 288].map((a) => `<ellipse cx="${x}" cy="${y - 20}" rx="15" ry="19" fill="#f9a8d4" stroke="${N}" stroke-width="6" transform="rotate(${a} ${x} ${y})"/>`).join("") + c(x, y, 9, "#fbbf24", "")).join(""),
  "video/ask-ai": bubble("#7c3aed") + play(0, -10, 38) + spark(104, -88, 38) + hand(-112, 10),
  "video/cast": tv(-30, -34, 150, 128, "#2f8de4") + out("M-58 70A34 34 0 0 0 -92 36M-58 10", "#2f8de4", 9) + out("M-24 -60", "#2f8de4") + out("M-112 -6A84 84 0 0 1 -50 60", "#2f8de4", 9) + c(-104, 88, 13, "#2f8de4", thin),
  "video/continue": c(0, 8, 108, "#f97316") + c(0, 8, 76, "#fb923c", thin) + play(4, 8, 38) + hands(114, 14),
  "video/flashcards": `<g transform="rotate(-20 -50 80)">${r(-112, -66, 106, 150, "#2f8de4", 14)}</g><g transform="rotate(20 50 80)">${r(6, -66, 106, 150, "#fbbf24", 14)}</g>` + r(-54, -78, 108, 160, "#fff8ea", 14) + line("M-28 -40H28M-28 -8H28M-28 24H8", "#8b93a7", 9) + hands(70, 80),
  "video/folders": r(0, -116, 92, 70, N, 8, thin) + [0, 1, 2].map((i) => r(10 + i * 28, -106, 16, 14, "#fff", 3, "")).join("") + p("M-114 -70H-34L-10 -42H114V96H-114Z", "#1c4ed8") + p("M-124 -10H124L108 100H-108Z", "#2f8de4"),
  "video/library": [64, 4, -56].map((y, i) => `<ellipse cx="0" cy="${y + 22}" rx="104" ry="32" fill="#5b21b6" ${s}/><ellipse cx="0" cy="${y}" rx="104" ry="32" fill="#8b5cf6" ${s}/>` + (i === 2 ? [[-54, 0], [54, 0], [0, -14], [0, 14]].map(([x, d]) => `<ellipse cx="${x}" cy="${y + d}" rx="17" ry="7" fill="${N}"/>`).join("") : "")).join("") + hands(112, 30),
  "video/live": out("M-40 106L0 -56L40 106M-28 58H28M-17 12H17M-28 58L17 12M28 58L-17 12", "#dc2626", 9) + c(0, -66, 17, "#dc2626", thin) + out("M-44 -104A56 56 0 0 0 -44 -28M44 -104A56 56 0 0 1 44 -28M-78 -126A92 92 0 0 0 -78 -8M78 -126A92 92 0 0 1 78 -8", "#dc2626", 9),
  "video/notes": r(-92, -76, 184, 184, "#fbbf24", 16) + r(-92, -76, 184, 38, "#f97316", 14, thin) + line("M-60 -6H56M-60 30H56M-60 66H10", N, 9) + `<g transform="rotate(38 80 30)">${r(64, -74, 34, 120, "#2f8de4", 4, thin)}${p("M64 46H98L81 80Z", "#fff8ea", thin)}</g>` + hand(-98, 30) + hand(106, 0),
  "video/server": r(-112, -80, 224, 180, "#4338ca", 22) + r(-88, -56, 124, 132, "#1e1b4b", 12, thin) + play(-28, 10, 34, "#67e8f9") + c(74, -34, 14, "#4ade80", thin) + c(74, 8, 14, "#fbbf24", thin) + line("M58 54H90", "#c7d2fe", 10) + hand(-86, -84) + hand(86, -84),
  "video/transcript": p("M-96 -96H44L84 -56V104H-96Z", "#a78bfa") + line("M-66 -56H20M-66 -24H48M-66 8H-20M-66 40H-20M-66 72H20", "#fff", 11) + out("M66 56L104 98", "#f97316", 14) + c(36, 24, 44, "#e0f2fe") + hand(-98, 40),
};
const big = {
  "empty-library": ["#", `<g transform="translate(0 -14)">${[-84, -42, 0, 42, 84].map((x, i) => `<g transform="rotate(${(i - 2) * 5} ${x} 60)">${r(x - 30, -104, 60, 160, ["#dc2626", "#2f8de4", "#fbbf24", "#7c3aed", "#0f9aa0"][i], 6, thin)}</g>`).join("")}</g>` + p("M-138 -10H138V112H-138Z", "#c98b4e") + line("M-128 30H128M-128 72H128", N, 8)],
  "now-playing": ["#", vinyl(0, 14, 108, "#ec4899") + hands(112, 20) + out("M-176 -96V-160L-140 -170V-106", "#f97316", 9) + out("M170 -110V-176", "#2f8de4", 9) + c(-186, -94, 14, "#f97316", thin) + c(-150, -104, 14, "#f97316", thin) + c(160, -108, 14, "#2f8de4", thin)],
  radio: ["#", A["tube/radio"] + out("M134 -150A50 50 0 0 1 134 -80M162 -178A90 90 0 0 1 162 -52", "#0f9aa0", 9)],
  download: ["#", p("M-120 60V108H120V60H76V72H-76V60Z", "#fb923c") + p("M-34 -100H34V-20H82L0 64L-82 -20H-34Z", "#f97316") + hand(-44, -84)],
  tools: ["#", p("M-150 100L-124 -54H124L150 100Z", "#7c3aed") + [-84, -42, 0, 42, 84].map((x, i) => line(`M${x} -30V72`, "#c4b5fd", 8) + r(x - 15, [10, -20, 34, -4, 20][i], 30, 22, "#fbbf24", 6, thin)).join("") + hand(-84, 20) + hand(42, 6)],
};
const names = [], cells = [];
const W = 8;
const cell = (name, obj, scale = 1) => {
  const i = names.length, x = (i % W) * 512, y = Math.floor(i / W) * 512;
  names.push(name);
  cells.push(`<g transform="translate(${x} ${y})" filter="url(#b)"><svg width="512" height="512" viewBox="${scale === 1 ? "0 0 512 512" : "-24 -24 560 560"}"><image href="character-cutout.png" x="46" y="14" width="420" height="420"/><g transform="translate(256 396) scale(0.9)">${obj}</g></svg></g>`);
};
for (const [k, v] of Object.entries(A)) cell(`icons/${k}`, v);
for (const [k, v] of Object.entries(big)) cell(`music/${k}`, v[1], 2);
const H = Math.ceil(names.length / W) * 512;
const filter = `<filter id="b" x="-5%" y="-5%" width="110%" height="110%"><feMorphology in="SourceAlpha" operator="dilate" radius="9" result="d"/><feGaussianBlur in="d" stdDeviation="2" result="e"/><feComponentTransfer in="e" result="f"><feFuncA type="linear" slope="4" intercept="-1.5"/></feComponentTransfer><feFlood flood-color="#fff3dc"/><feComposite in2="f" operator="in" result="g"/><feMerge><feMergeNode in="g"/><feMergeNode in="SourceGraphic"/></feMerge></filter>`;
fs.writeFileSync(new URL("compose.html", import.meta.url), `<body style="margin:0;background:transparent"><svg xmlns="http://www.w3.org/2000/svg" width="${W * 512}" height="${H}"><defs>${filter}</defs>${cells.join("\n")}</svg></body>`);
const cloud = (x, y, k) => `<g transform="translate(${x} ${y}) scale(${k})">${p("M-90 30A36 36 0 0 1 -70 -34A52 52 0 0 1 30 -50A42 42 0 0 1 92 30Z", "#e8f1ff")}</g>`;
fs.writeFileSync(new URL("hero.html", import.meta.url), `<body style="margin:0;background:transparent"><svg xmlns="http://www.w3.org/2000/svg" width="996" height="689"><defs>${filter}</defs><g filter="url(#b)">${cloud(150, 560, 1.25)}${cloud(850, 590, 1.35)}${cloud(820, 130, 0.9)}${out("M60 330L190 310M40 420L170 398M110 480L210 462", "#2f8de4", 12)}<image href="character-cutout.png" x="300" y="20" width="430" height="430"/>${p("M250 500L940 250L560 640L470 520Z", "#2f8de4")}${p("M250 500L940 250L470 520Z", "#60a5fa")}${p("M470 520L940 250L500 636Z", "#1c4ed8")}</g></svg></body>`);
console.log(names.map((n, i) => `${n} ${(i % W) * 512} ${Math.floor(i / W) * 512}`).join("\n"));
console.error(`${W * 512},${H}`);
