import { esc } from "./render";

export type CertDesign = "classic" | "modern" | "simple";
export type NameFont = "script" | "elegant" | "serif" | "sans";
export type Signatory = { name: string; position: string };

export type CertData = {
  design: CertDesign;
  header: string;
  title: string;
  preface: string;
  body: string;
  given: string;
  signatories: Signatory[];
  nameFont: NameFont;
  upperName: boolean;
  logoLeft: string;
  logoRight: string;
  accent: string;
};

export const NAME_FONTS: { id: NameFont; label: string; css: string }[] = [
  { id: "script", label: "Script", css: `'Segoe Script', 'Monotype Corsiva', cursive` },
  { id: "elegant", label: "Elegant", css: `'Edwardian Script ITC', Gabriola, 'Monotype Corsiva', cursive` },
  { id: "serif", label: "Classic", css: `Georgia, 'Times New Roman', serif` },
  { id: "sans", label: "Plain", css: `'Segoe UI', Arial, sans-serif` },
];

export const DEFAULT_CERT: CertData = {
  design: "classic",
  header: "Republic of the Philippines\nDepartment of Education\nRegion\nSchools Division\nName of School",
  title: "Certificate of Recognition",
  preface: "is presented to",
  body: "for being a Consistent Honor Pupil in the First Quarter of School Year 2026–2027.",
  given: "Given this 20th day of December 2026 at Name of School.",
  signatories: [
    { name: "JUAN DELA CRUZ", position: "Class Adviser" },
    { name: "MARIA SANTOS", position: "School Principal" },
  ],
  nameFont: "script",
  upperName: false,
  logoLeft: "",
  logoRight: "",
  accent: "#1C4ED8",
};

/** Text with {name} filled in and line breaks kept. */
function fill(text: string, name: string): string {
  return esc(text).replace(/\{name\}/gi, `<b>${esc(name)}</b>`).replace(/\n/g, "<br/>");
}

function safeColor(c: string): string {
  return /^#[0-9a-f]{3,8}$/i.test(c) ? c : "#1C4ED8";
}

function safeImage(src: string): string {
  return /^data:image\/(png|jpe?g|gif|webp|svg\+xml);base64,[A-Za-z0-9+/=]+$/.test(src) ? src : "";
}

export function certificateHtml(d: CertData, name: string): string {
  const font = NAME_FONTS.find((f) => f.id === d.nameFont)?.css ?? NAME_FONTS[0].css;
  const shown = d.upperName ? name.toLocaleUpperCase() : name;
  const header = d.header
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l, i, all) => `<div class="cert-h${i === all.length - 1 && all.length > 2 ? " cert-school" : ""}">${esc(l)}</div>`)
    .join("");
  const logo = (src: string, side: string) => {
    const ok = safeImage(src);
    return ok ? `<img class="cert-logo cert-logo-${side}" src="${ok}" alt=""/>` : `<div class="cert-logo cert-logo-${side}"></div>`;
  };
  const signs = d.signatories
    .filter((s) => s.name.trim() || s.position.trim())
    .map((s) => `<div class="cert-sign"><div class="cert-sign-name">${esc(s.name)}</div><div class="cert-sign-pos">${esc(s.position)}</div></div>`)
    .join("");
  return `<div class="cert cert-${d.design}" style="--cert-accent:${safeColor(d.accent)}">
  <div class="cert-frame">
    <div class="cert-top">${logo(d.logoLeft, "left")}<div class="cert-header">${header}</div>${logo(d.logoRight, "right")}</div>
    <div class="cert-title">${esc(d.title)}</div>
    <div class="cert-preface">${fill(d.preface, shown)}</div>
    <div class="cert-name" style="font-family:${font}">${esc(shown)}</div>
    <div class="cert-body">${fill(d.body, shown)}</div>
    <div class="cert-given">${fill(d.given, shown)}</div>
    <div class="cert-signs">${signs}</div>
  </div>
</div>`;
}

export const CERT_CSS = `
.cert { position:absolute; inset:0; padding:28px; box-sizing:border-box; background:#fff; color:#1f2937; font-family:Georgia,"Times New Roman",serif; }
.cert * { box-sizing:border-box; }
.cert-frame { position:relative; width:100%; height:100%; display:flex; flex-direction:column; align-items:center; text-align:center; padding:30px 56px 34px; }
.cert-classic .cert-frame { border:6px double var(--cert-accent); outline:2px solid #C9A227; outline-offset:-16px; }
.cert-modern { padding:0; }
.cert-modern .cert-frame { border-left:34px solid var(--cert-accent); box-shadow:inset 8px 0 0 #F59E0B; padding-left:70px; font-family:"Segoe UI",Arial,sans-serif; }
.cert-simple .cert-frame { border:2px solid var(--cert-accent); }
.cert-top { width:100%; display:flex; align-items:center; justify-content:center; gap:22px; }
.cert-logo { width:84px; height:84px; object-fit:contain; flex:none; }
.cert-header { line-height:1.3; font-size:14px; }
.cert-h { font-size:14px; }
.cert-h:first-child { font-family:"Old English Text MT",Georgia,serif; font-size:16px; }
.cert-school { font-weight:700; font-size:17px; text-transform:uppercase; letter-spacing:.04em; margin-top:3px; color:var(--cert-accent); }
.cert-title { margin-top:22px; font-family:"Old English Text MT",Georgia,serif; font-size:44px; line-height:1.1; color:var(--cert-accent); }
.cert-modern .cert-title, .cert-simple .cert-title { font-family:"Segoe UI",Arial,sans-serif; font-weight:800; text-transform:uppercase; letter-spacing:.08em; font-size:34px; }
.cert-preface { margin-top:16px; font-size:17px; font-style:italic; }
.cert-name { margin-top:6px; font-size:50px; line-height:1.25; color:#111827; border-bottom:2px solid #C9A227; padding:0 36px 4px; max-width:92%; }
.cert-body { margin-top:16px; font-size:17px; line-height:1.5; max-width:84%; }
.cert-given { margin-top:12px; font-size:15px; line-height:1.4; }
.cert-signs { margin-top:auto; width:100%; display:flex; justify-content:space-around; gap:24px; padding-top:22px; }
.cert-sign { min-width:200px; }
.cert-sign-name { font-weight:700; font-size:15px; border-top:1.5px solid #374151; padding-top:4px; text-transform:uppercase; }
.cert-sign-pos { font-size:13px; font-style:italic; }
.cert-portrait .cert-title { font-size:38px; }
`;
