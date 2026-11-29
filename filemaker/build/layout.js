// Generates the Quote layout (clipboard class XML2) as a copy of index.html: same text, sizes, colors, icons and
// show/hide rules. Values come from the Tailwind classes in index.html (1 CSS px = 1 FileMaker pt).
const fs = require("fs");
const path = require("path");
const OUT = path.join(__dirname, "out");

// ---------- tokens (Tailwind values used by index.html) ----------
const C = {
  navy: "#1E3A5F", orange: "#FF6B35", orangeHover: "#E85A2A", white: "#FFFFFF", black: "#000000",
  s50: "#F8FAFC", s100: "#F1F5F9", s200: "#E2E8F0", s300: "#CBD5E1", s400: "#94A3B8", s500: "#64748B", s600: "#475569", s700: "#334155",
  o50: "#FFF7ED", o100: "#FFEDD5", o600: "#EA580C", r50: "#FFF1F2", r100: "#FFE4E6", r600: "#E11D48",
};
// Poppins is the web font. Set FONT to "Poppins" once it is installed on the Mac; Helvetica Neue is the stand-in.
const FONT = "Helvetica Neue";
const FACE = FONT === "Poppins"
  ? { 400: "Poppins-Regular", 500: "Poppins-Medium", 600: "Poppins-SemiBold", 700: "Poppins-Bold", 800: "Poppins-ExtraBold" }
  : { 400: "HelveticaNeue", 500: "HelveticaNeue-Medium", 600: "HelveticaNeue-Medium", 700: "HelveticaNeue-Bold", 800: "HelveticaNeue-Bold" };

const pct = (h) => [0, 2, 4].map((i) => (parseInt(h.replace("#", "").slice(i, i + 2), 16) / 255 * 100).toFixed(2) + "%");
const rgba = (h, a = 1) => `rgba(${pct(h).join(",")},${a})`;
const x = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const cdata = (s) => `<![CDATA[${s}]]>`;
const SIDES = ["top", "right", "bottom", "left"];

// ---------- CSS ----------
const box = (o) => {
  const p = [];
  if (o.bg) p.push(`background-color: ${rgba(o.bg, o.bgA ?? 1)};`, "background-image: none;");
  else p.push("background-color: rgba(0%,0%,0%,0);", "background-image: none;");
  const bw = o.border ? (o.bw ?? 1) : 0;
  SIDES.forEach((s) => p.push(`border-${s}-color: ${o.border ? rgba(o.border) : "rgba(0%,0%,0%,0)"};`, `border-${s}-style: ${bw ? (o.dashed ? "dashed" : "solid") : "none"};`, `border-${s}-width: ${bw}pt;`));
  const r = o.radius || 0;
  ["top-left", "top-right", "bottom-right", "bottom-left"].forEach((c) => p.push(`border-${c}-radius: ${r}pt ${r}pt;`));
  p.push(`box-shadow: ${o.shadow || "none"};`);
  return p;
};
const font = (o) => o.size ? [`font-family: -fm-font-family(${FONT},${FACE[o.weight || 400]});`, `font-weight: ${(o.weight || 400) >= 700 ? "bold" : "normal"};`, `font-size: ${o.size}pt;`, `color: ${rgba(o.color || C.black, o.colorA ?? 1)};`] : [];
const pad = (o) => o.pad ? SIDES.map((s, i) => `padding-${s}: ${o.pad[i]}pt;`) : [];
const rule = (sel, props) => `self:${sel} .self\n{\n\t${props.join("\n\t")}\n}\n`;
const css = (o) => {
  const normal = [...box(o), ...font(o), ...pad(o)];
  if (o.align) normal.push(`text-align: ${o.align};`);
  normal.push(`-fm-text-vertical-align: ${o.valign || "top"};`);
  if (o.icon) normal.push(`-fm-icon-color: ${rgba(o.icon)};`, "-fm-icon-padding: 0em;");
  let s = rule("normal", normal);
  s += `self:normal .inner_border\n{\n${SIDES.map((d) => `\tborder-${d}-style: none;\n\tborder-${d}-width: 0pt;`).join("\n")}\n}\n`;
  s += `self:normal .baseline\n{\n${SIDES.map((d) => `\tborder-${d}-color: rgba(0%,0%,0%,0);\n\tborder-${d}-style: none;\n\tborder-${d}-width: 0pt;`).join("\n")}\n}\n`;
  // Buttons keep the same look when hovered or pressed unless the web changes it (only Calculate Quote does).
  if (o.button) {
    const hov = box({ ...o, bg: o.hoverBg || o.bg });
    s += rule("hover", hov) + rule("pressed", hov);
  }
  if (o.field) {
    // FileMaker insets field text with ".text" margins (theme: 0.4em 0.5em 0.3em 0.5em, plus 11pt top padding on
    // focus), not with padding, so the web's px-4 etc. go there.
    const m = o.inset || [0, 0, 0, 0];
    const margins = SIDES.map((d, i) => `margin-${d}: ${m[i]}pt;`);
    s += `self:normal .text\n{\n\t${margins.join("\n\t")}\n}\nself:focus .text\n{\n\tpadding-top: 0pt;\n\t${margins.join("\n\t")}\n}\n`;
    s += rule("hover", box(o)); // the theme adds a grey 1pt border on hover; the web has none
    if (o.phColor) s += `self:placeholder .self\n{\n\tcolor: ${rgba(o.phColor)};\n}\n`;
    // Web: input:focus, select:focus { border-color: #ff6b35; box-shadow: 0 0 0 3px rgba(255,107,53,.12) }.
    // An input without a border of its own (inside an icon box) only shows the ring.
    const ring = "box-shadow: 0pt 0pt 0pt 3pt rgba(100%,41.96%,20.78%,0.12);";
    if (!o.focus) s += rule("focus", box(o)); // display-only fields: no theme focus outline
    else s += rule("focus", o.border ? [...SIDES.map((d) => `border-${d}-color: ${rgba(C.orange)};`), ring] : [...box(o), ring]);
  }
  return s;
};

// ---------- objects ----------
const B = (t, l, b, r) => `<Bounds top="${t}" left="${l}" bottom="${b}" right="${r}"/>`;
const styles = (o) => `<Styles><LocalCSS>${x(css(o))}</LocalCSS></Styles>`;
const charStyle = (o) => `<CharacterStyle mask="32695"><Font-family codeSet="Other" fontId="0" postScript="${FACE[o.weight || 400]}">${FONT}</Font-family><Font-size>${o.size || 14}</Font-size><Face>${(o.weight || 400) >= 700 ? 1 : 0}</Face><Color>${o.color || C.black}</Color></CharacterStyle>`;
// Whole number with a comma every three digits, like the web's formatWholeNumberWithCommas().
const NUM_THOUSANDS = '<NumFormat flags="10" charStyle="0" negativeStyle="0" currencySymbol="#" thousandsSep="44" decimalPoint="46" negativeColor="#DD000000" decimalDigits="0" trueString="Yes" falseString="No"/>';
const ext = (o) => `<ExtendedAttributes fontHeight="${o.size || 14}" graphicFormat="5">${o.thousands ? NUM_THOUSANDS : ""}${charStyle(o)}</ExtendedAttributes>`;
// A "\n" in the text is a line break (FileMaker stores it as a carriage return).
const runs = (text, o) => { const d = x(text).replace(/\n/g, "&#13;"); return `<CharacterStyleVector><Style><Data>${d}</Data>${charStyle(o)}</Style></CharacterStyleVector><ParagraphStyleVector><Style><Data>${d}</Data><ParagraphStyle mask="0"></ParagraphStyle></Style></ParagraphStyleVector>`; };
const hide = (c) => c ? `<HideCondition findMode="False"><Calculation>${cdata(c)}</Calculation></HideCondition>` : "";
const placeholder = (p) => p ? `<PlaceholderText findMode="False"><Calculation>${cdata(JSON.stringify(p))}</Calculation></PlaceholderText>` : "";

const rect = (t, l, b, r, o = {}, h) => `<Object type="Rect" key="0" LabelKey="0" flags="0" rotation="0">${B(t, l, b, r)}${styles(o)}<RenderFormat renderType="0"></RenderFormat>${hide(h)}</Object>`;
const text = (t, l, b, r, s, o = {}, h) => `<Object type="Text" key="0" LabelKey="0" flags="0" rotation="0">${B(t, l, b, r)}<TextObj flags="0">${ext(o)}${styles(o)}${runs(s, o)}</TextObj>${hide(h)}</Object>`;
const VLID = { "Cargo Types": 4, "Origin Ports": 7, "Destination Ports": 8, "Destination Countries": 10, Years: 0 };
const field = (t, l, b, r, name, o = {}, h) => {
  const [tbl, fld] = name.split("::");
  return `<Object type="Field" key="0" LabelKey="0" flags="0" rotation="0">${B(t, l, b, r)}<FieldObj numOfReps="1" flags="32" inputMode="0" keyboardType="1" displayType="${o.display || 0}" quickFind="1" pictFormat="5"><Name>${name}</Name>${o.vl ? `<ValueList>${x(o.vl)}</ValueList>` : ""}${ext(o)}` +
    `${styles({ valign: "center", ...o, field: true, pad: [0, 0, 0, 0] })}${placeholder(o.placeholder)}` +
    `<DDRInfo><Field name="${fld}" id="0" repetition="1" maxRepetition="1" table="${tbl}"/>${o.vl ? `<ValueList name="${x(o.vl)}" id="${VLID[o.vl]}"/>` : ""}</DDRInfo></FieldObj>${hide(h)}</Object>`;
};
const button = (t, l, b, r, label, step, o = {}, h) => `<Object type="Button" key="0" LabelKey="0" flags="0" rotation="0">${B(t, l, b, r)}<TextObj flags="2">${ext(o)}${styles({ valign: "center", ...o, button: true })}${runs(label, o)}</TextObj><ButtonObj buttonFlags="0" iconSize="8" displayType="0">${step || ""}</ButtonObj>${hide(h)}</Object>`;
// Icon-only button (FileMaker keeps the SVG inside the button). Same lucide icons, sizes and colors as the web.
// FileMaker draws button SVG icons wrongly below ~48pt (dots, cropped, rotated), so icons are picture objects:
// the same lucide SVG (icons/) in the web's color, rendered by rsvg-convert at 4x for Retina.
const icon = (t, l, size, name, color, step, h) => {
  const svg = fs.readFileSync(path.join(__dirname, "icons", name + ".svg"), "utf8").replace(/currentColor/g, color);
  const px = size * 4;
  const png = require("child_process").execFileSync("rsvg-convert", ["-w", String(px), "-h", String(px)], { input: svg });
  const hx = (n) => n.toString(16).padStart(4, "0").toUpperCase();
  return `<Object type="Graphic" key="0" LabelKey="0" flags="0" rotation="0">${B(t, l, t + size, l + size)}<GraphicObj pictFormat="5" mixColor="#0"><Stream size="${png.length}"><Type>PNGf</Type><HexData>${png.toString("hex").toUpperCase()}</HexData></Stream><Stream size="4"><Type>SIZE</Type><HexData>${hx(px)}${hx(px)}</HexData></Stream></GraphicObj>${hide(h)}</Object>`;
};
// Web .step-inactive is opacity 0.35 with pointer-events none: a white layer at 0.65 that also takes the clicks.
const dim = (t, l, b, r, alpha, h) => button(t, l, b, r, "", "", { bg: C.white, bgA: alpha }, h);
const webviewer = (t, l, b, r, calc) => `<Object type="ExternalObject" key="0" LabelKey="0" flags="0" rotation="0">${B(t, l, b, r)}<ExternalObj typeID="WEBV" typeIndex="0" externalFlagSet="32801"><Calculation index="0">${cdata(calc)}</Calculation></ExternalObj></Object>`;

const setField = (fld, v) => `<Step enable="True" id="76" name="Set Field"><Calculation>${cdata(JSON.stringify(v))}</Calculation><Field table="QUOTES" id="0" name="${fld}"/></Step>`;
const perform = (n, param = '""') => `<Step enable="True" id="1" name="Perform Script"><CurrentScript value="Pause"/><Calculation>${cdata(param)}</Calculation><Script id="0" name="${x(n)}"/></Step>`;

// ---------- web building blocks ----------
const Q = "QUOTES::";
const eyebrow = (t, l, r, s, color = C.s500) => text(t, l, t + 16, r, s.toUpperCase(), { size: 12, weight: 700, color });
const sectionHead = (y, n, title, desc, h) => [
  text(y, 24, y + 16, 696, `STEP ${n}`, { size: 12, weight: 700, color: C.s400 }, h),
  text(y + 16, 24, y + 48, 696, title, { size: 24, weight: 700, color: C.navy }, h),
  text(y + 48, 24, y + 68, 696, desc, { size: 14, color: C.s500 }, h),
];
// <input class="border-2 border-slate-100 rounded-xl px-4 py-3 text-sm font-semibold text-slate-700">:
// text starts after the 2pt border and px-4 (16pt).
const inputStyle = (o = {}) => ({ bg: o.bg, border: C.s100, bw: 2, radius: 12, inset: [0, 18, 0, 18], size: 14, weight: 600, color: C.s700, focus: true, phColor: "#9CA3AF", ...o });
const input = (t, l, r, name, ph, o = {}, h) => field(t, l, t + 48, r, name, inputStyle({ placeholder: ph, ...o }), h);
// <div class="flex items-center border-2 border-slate-100 rounded-xl px-4 py-3"><icon class="mr-3"><select|input class="w-full bg-transparent">:
// the box is a rect, and the field is the borderless select/input after the icon (so its focus ring sits where the web's does).
const boxed = (t, l, r, name, textL, o = {}, h) => [
  rect(t, l, t + 48, r, { bg: o.bg, border: C.s100, bw: 2, radius: 12 }, h),
  field(t + 12, l + textL, t + 36, r - 18, name, inputStyle({ ...o, border: null, bw: 0, radius: 0, bg: null, inset: [0, 0, 0, 0] }), h),
];
// <select class="w-full bg-transparent">: one line (a long name is cut at the right, not wrapped) and the
// browser's chevron at the right edge, vertically centered. The field sits in front of the chevron so a
// click there still opens the list; its right text margin keeps the name clear of the chevron.
// narrow: the field runs over the chevron with no right inset, so a short placeholder like "Select year" isn't wrapped in a narrow column.
const select = (t, l, r, name, vl, ph, ic, h, bg, narrow = false) => [
  rect(t, l, t + 48, r, { bg, border: C.s100, bw: 2, radius: 12 }, h),
  ...(ic ? [icon(t + 17, l + 18, 14, ic, C.s400, "", h)] : []),
  icon(t + 18, r - 30, 12, "chevron-down", C.s500, "", h),
  field(t + 15, l + (ic ? 44 : 18), t + 33, narrow ? r - 6 : r - 18, name, inputStyle({ display: 2, vl, placeholder: ph, phColor: C.s700, border: null, bw: 0, radius: 0, bg: null, inset: [0, narrow ? 0 : 18, 0, 0] }), h),
];
const unitToggle = (t, r, h) => {
  // <div class="flex bg-slate-100 rounded-xl p-1 text-[11px] font-bold"><button class="px-3 py-1.5 rounded-lg [selected-card]">
  const l = r - 122, mid = l + 4 + 64;
  const sel = { bg: C.o50, radius: 8, shadow: "0pt 10pt 25pt -5pt rgba(100%,41.96%,20.78%,0.12)" };
  const lab = { size: 11, weight: 700, color: C.black, align: "center" };
  return [
    rect(t, l, t + 37, r, { bg: C.s100, radius: 12 }, h),
    rect(t + 4, l + 4, t + 33, mid, sel, any(`${Q}DimensionsUnit ≠ "Inches"`, h)),
    rect(t + 4, mid, t + 33, r - 4, sel, any(`${Q}DimensionsUnit ≠ "Feet"`, h)),
    button(t + 4, l + 4, t + 33, mid, "Inches", setField("DimensionsUnit", "Inches"), lab, h),
    button(t + 4, mid, t + 33, r - 4, "Feet", setField("DimensionsUnit", "Feet"), lab, h),
  ];
};
// Length / Width / Height / Weight: four columns, gap-4, labels follow the unit.
const dimsGrid = (t, l, r, h) => {
  const w = (r - l - 48) / 4, col = (i) => [l + i * (w + 16), l + i * (w + 16) + w];
  const out = [];
  ["Length", "Width", "Height"].forEach((n, i) => {
    const [a, b] = col(i);
    out.push(eyebrow(t, a, b, `${n} (in)`, C.s500).replace("</Object>", hide(any(`${Q}DimensionsUnit = "Feet"`, h)) + "</Object>"));
    out.push(eyebrow(t, a, b, `${n} (ft)`, C.s500).replace("</Object>", hide(any(`${Q}DimensionsUnit ≠ "Feet"`, h)) + "</Object>"));
    out.push(input(t + 24, a, b, `${Q}Dim${n}`, "0", {}, h));
  });
  const [a, b] = col(3);
  out.push(eyebrow(t, a, b, "Weight (lbs)", C.s500).replace("</Object>", hide(h) + "</Object>"));
  out.push(input(t + 24, a, b, `${Q}WeightLbs`, "0", { thousands: true }, h));
  return out;
};
const cbmBox = (t, l, r, bg, h) => [
  rect(t, l, t + 82, r, { bg, border: C.s100, radius: 16 }, h),
  eyebrow(t + 17, l + 17, r - 17, "Estimated Cubic Meters", C.s400).replace("</Object>", hide(h) + "</Object>"),
  field(t + 32, l + 17, t + 79, r - 17, `${Q}wCBM`, { size: 24, weight: 400, color: C.navy, pad: [0, 0, 0, 0], valign: "top" }, h),
];
const alertBox = (t, l, r, content, colors, h) => [
  rect(t, l, t + 34, r, { bg: colors[0], border: colors[1], radius: 12 }, h),
  content.startsWith(Q)
    ? field(t + 1, l + 13, t + 33, r - 13, content, { size: 12, weight: 600, color: colors[2], pad: [0, 0, 0, 0] }, h)
    : text(t + 9, l + 13, t + 25, r - 13, content, { size: 12, weight: 600, color: colors[2] }, h),
];
const any = (...c) => c.filter(Boolean).map((v) => `( ${v} )`).join(" or ");
const notState = (...s) => s.map((v) => `${Q}wState ≠ "${v}"`).join(" and ");

// ---------- geometry ----------
const W = 1152, MAIN = 720, HEAD = 112;
const S1 = HEAD + 32, S2 = 484, Y0 = 576;
// Vehicle states are "veh" + age alert + "not a passenger vehicle" alert + dimensions panel (each 0 or 1).
const VEH = ["veh000", "veh100", "veh011", "veh111", "veh001", "veh101"];
const vehAlerts = (s) => Number(s[3]) + Number(s[4]);
const vehCardEnd = (s) => Y0 + 215 + 50 * vehAlerts(s);
const vehEnd = Object.fromEntries(VEH.map((s) => [s, s[5] === "1" ? vehCardEnd(s) + 16 + 257 : vehCardEnd(s)]));
// High and Heavy: Year / Make / Model / Serial No. row under the cargo type (and description), then the dimensions.
const machIdent = { mach: 664, machDesc: 752, machAlert: 664 };
const machY1 = Object.fromEntries(Object.entries(machIdent).map(([k, v]) => [k, v + 88]));
const machEnd = (s) => machY1[s] + 53 + (s === "machAlert" ? 50 : 0) + 88 + 82;
const STATES = { none: 552, ...vehEnd, mach: machEnd("mach"), machDesc: machEnd("machDesc"), machAlert: machEnd("machAlert") };
const S3 = Object.fromEntries(Object.entries(STATES).map(([k, v]) => [k, v + 32]));
const S3H = 301; // web step-3 section height: heading 92 + boxes 137 + 24 + button 48
const H = Math.max(...Object.values(S3)) + S3H + 32;

const o = [];
// page
o.push(rect(0, 0, H, W, { bg: C.white }));

// ---- header: <header class="bg-[#1E3A5F] text-white px-6 py-8"> ----
o.push(rect(0, 0, HEAD, W, { bg: C.navy }));
o.push(rect(36, 24, 76, 64, { bg: C.orange, radius: 8 }));
o.push(icon(44, 32, 24, "ship", C.white));
o.push(text(32, 76, 48, 420, "JMS EXPRESS", { size: 12, color: C.white, colorA: 0.7 }));
o.push(text(48, 76, 80, 520, "Export Calculator", { size: 24, weight: 800, color: C.white }));
[782, 877, 972, 1067].forEach((l, i) => {
  o.push(rect(45, l, 68, l + 61, { bg: C.white, bgA: 0.1, radius: 11.5 }));
  o.push(text(49, l, 64, l + 61, `STEP ${i + 1}`, { size: 10, weight: 700, color: C.white, align: "center" }));
  if (i < 3) o.push(text(49, l + 73, 64, l + 83, "→", { size: 10, weight: 700, color: C.white, colorA: 0.3, align: "center" }));
});

// ---- Step 1: Quick Start ----
o.push(...sectionHead(S1, 1, "Quick Start", "Choose your route and cargo category to get started."));
o.push(eyebrow(236, 24, 696, "Category"));
[["Passenger Car", "car"], ["Motorcycle", "motorbike"], ["Truck / Van / Bus / Coach", "truck"], ["High and Heavy", "construction"]].forEach(([label, ic], i) => {
  const t = i < 2 ? 260 : 316, l = i % 2 ? 364 : 24, r = l + 332, b = t + 48;
  const step = perform("Category · Choose", JSON.stringify(label));
  o.push(rect(t, l, b, r, { border: C.s100, bw: 2, radius: 12 }));
  o.push(rect(t, l, b, r, { bg: C.o50, border: C.orange, bw: 2, radius: 12, shadow: "0pt 10pt 25pt -5pt rgba(100%,41.96%,20.78%,0.12)" }, `${Q}Category ≠ "${label}"`));
  o.push(icon(t + 17, l + 18, 14, ic, C.orange));
  o.push(button(t, l, b, r, label, step, { pad: [0, 18, 0, 40], align: "left", size: 14, weight: 600, color: C.s600 }));
});
o.push(eyebrow(380, 24, 237, "Origin Port"), eyebrow(380, 253, 466, "Destination Country"), eyebrow(380, 482, 696, "Destination Port"));
o.push(...select(404, 24, 237, `${Q}OriginPort`, "Origin Ports", "Select origin", "map-pin"));
o.push(...select(404, 253, 466, `${Q}DestinationCountry`, "Destination Countries", "Select country", "globe"));
o.push(...select(404, 482, 696, `${Q}DestinationPort`, "Destination Ports", "Select port", "anchor"));

// ---- Step 2: Cargo Details ----
o.push(...sectionHead(S2, 2, "Cargo Details", "Provide the details we need to unlock accurate pricing."));
// vehicle-details (Passenger Car, Truck / Van, Bus / Coach)
const notVeh = `not ${Q}cIsVehicle`;
[0, 1, 2].forEach((n) =>
  o.push(rect(Y0, 24, Y0 + 215 + 50 * n, 696, { bg: C.s50, border: C.s100, radius: 16 }, notState(...VEH.filter((s) => vehAlerts(s) === n)))));
o.push(eyebrow(597, 45, 675, "Vehicle VIN", C.s500).replace("</Object>", hide(notVeh) + "</Object>"));
o.push(...boxed(621, 45, 675, `${Q}VIN`, 48, { bg: C.white, placeholder: "Enter 17-character VIN", phColor: C.s300 }, notVeh));
o.push(icon(636, 63, 18, "barcode", C.orange, "", notVeh));
o.push(field(674, 45, 698, 675, `${Q}wVINStatus`, { size: 12, color: C.s400, pad: [0, 0, 0, 0], valign: "top" }, notVeh));
[["Year", "v_ModelYear"], ["Make", "v_Make"], ["Model", "v_Model"], ["Fuel", "v_FuelType"]].forEach(([n, f], i) => {
  const l = 45 + i * 160.5, r = l + 148.5;
  o.push(rect(709, l, 770, r, { bg: C.white, border: C.s100, radius: 12 }, notVeh));
  o.push(text(722, l + 13, 737, r - 13, n.toUpperCase(), { size: 10, weight: 700, color: C.s400 }, notVeh));
  o.push(field(734, l + 13, 762, r - 13, `${Q}${f}`, { size: 14, weight: 600, color: C.s700, pad: [0, 0, 0, 0] }, any(notVeh, `not ${Q}cVINDecoded`)));
  o.push(text(734, l + 13, 762, r - 13, "-", { size: 14, weight: 600, color: C.s700, valign: "center" }, any(notVeh, `${Q}cVINDecoded and not IsEmpty ( ${Q}${f} )`)));
});
const VIN_ALERT = [C.o50, C.o100, C.o600], DIM_ALERT = [C.s100, C.s200, C.s600], MANUAL = [C.r50, C.r100, C.r600];
o.push(...alertBox(786, 45, 675, `${Q}wAgeAlertText`, VIN_ALERT, any(`not ${Q}wAgeAlert`, notVeh)));
o.push(...alertBox(786, 45, 675, "This is not a passenger vehicle. Please enter dimensions to continue.", DIM_ALERT, notState("veh011")));
o.push(...alertBox(836, 45, 675, "This is not a passenger vehicle. Please enter dimensions to continue.", DIM_ALERT, notState("veh111")));
// vehicle-dimensions panel
VEH.filter((s) => s[5] === "1").map((s) => [s, vehCardEnd(s) + 16]).forEach(([s, T]) => {
  const h = notState(s);
  o.push(rect(T, 24, T + 257, 696, { bg: C.s50, border: C.s100, radius: 16 }, h));
  o.push(eyebrow(T + 27, 41, 400, "Dimensions Unit", C.s500).replace("</Object>", hide(h) + "</Object>"));
  o.push(...unitToggle(T + 17, 679, h));
  o.push(...dimsGrid(T + 70, 41, 679, h));
  o.push(...cbmBox(T + 158, 41, 679, C.white, h));
});
// machinery-details (High and Heavy)
const notMach = notState("mach", "machDesc", "machAlert");
o.push(eyebrow(576, 24, 696, "Cargo Type", C.s500).replace("</Object>", hide(notMach) + "</Object>"));
o.push(...select(600, 24, 696, `${Q}CargoType`, "Cargo Types", "Select cargo type", null, notMach, C.white));
o.push(eyebrow(664, 24, 696, "Cargo Description", C.s500).replace("</Object>", hide(notState("machDesc")) + "</Object>"));
o.push(input(688, 24, 696, `${Q}CargoDescription`, "Describe the cargo", {}, notState("machDesc")));
Object.entries(machIdent).forEach(([s, t]) => {
  const h = notState(s);
  const w = (672 - 48) / 4, col = (i) => [24 + i * (w + 16), 24 + i * (w + 16) + w];
  ["Year", "Make", "Model", "Serial No."].forEach((n, i) => o.push(eyebrow(t, ...col(i), n, C.s500).replace("</Object>", hide(h) + "</Object>")));
  o.push(...select(t + 24, ...col(0), `${Q}MachYear`, "Years", "Select year", null, h, C.white, true));
  o.push(input(t + 24, ...col(1), `${Q}MachMake`, "Enter make", {}, h));
  o.push(input(t + 24, ...col(2), `${Q}MachModel`, "Enter model", {}, h));
  o.push(input(t + 24, ...col(3), `${Q}MachSerial`, "Enter serial no.", {}, h));
});
Object.entries(machY1).forEach(([s, y1]) => {
  const h = notState(s);
  o.push(eyebrow(y1 + 10, 24, 400, "Dimensions Unit", C.s500).replace("</Object>", hide(h) + "</Object>"));
  o.push(...unitToggle(y1, 696, h));
  const alert = s === "machAlert" ? 50 : 0;
  if (alert) o.push(...alertBox(y1 + 53, 24, 696, "Contact for quote. This equipment requires flat rack or breakbulk handling.", MANUAL, h));
  const y2 = y1 + 53 + alert;
  o.push(...dimsGrid(y2, 24, 696, h));
  o.push(...cbmBox(y2 + 88, 24, 696, C.s50, h));
});

// ---- Step 3: Service Options (placed under whichever Step 2 arrangement is showing) ----
Object.entries(S3).forEach(([s, y]) => {
  const h = notState(s), G = y + 92;
  o.push(...sectionHead(y, 3, "Service Options", "Tell us about the condition and declared value.", h));
  // Is it Running?
  o.push(rect(G, 24, G + 137, 237.33, { border: C.s100, bw: 2, radius: 16 }, h));
  o.push(text(G + 18, 42, G + 34, 220, "IS IT RUNNING?", { size: 12, weight: 700, color: C.s400 }, h));
  [["Yes", 42, 126.67], ["No", 134.67, 219.33]].forEach(([v, l, r]) => {
    o.push(rect(G + 46, l, G + 84, r, { border: C.s200, radius: 8 }, h));
    o.push(rect(G + 46, l, G + 84, r, { bg: C.o50, border: C.orange, radius: 8, shadow: "0pt 10pt 25pt -5pt rgba(100%,41.96%,20.78%,0.12)" }, any(`${Q}IsRunning ≠ "${v}"`, h)));
    o.push(button(G + 46, l, G + 84, r, v, setField("IsRunning", v), { size: 14, weight: 600, color: C.s600, align: "center" }, h));
  });
  // Declared Value
  // Web: both boxes stretch to 137pt because the insurance note wraps after "2% of".
  o.push(rect(G, 253.33, G + 137, 466.67, { border: C.s100, bw: 2, radius: 16 }, h));
  o.push(text(G + 23, 271.33, G + 39, 448.67, "DECLARED VALUE", { size: 12, weight: 700, color: C.s400 }, h));
  o.push(text(G + 50, 271.33, G + 78, 283.33, "$", { size: 18, weight: 700, color: C.s400, valign: "center" }, h));
  o.push(field(G + 50, 291.33, G + 78, 448.67, `${Q}DeclaredValue`, { size: 14, weight: 600, color: C.s700, placeholder: "0", phColor: "#9CA3AF", focus: true, thousands: true }, h));
  o.push(text(G + 86, 271.33, G + 120, 448.67, "Insurance billed at 2% of\ndeclared value.", { size: 11, color: C.s400 }, h));
  // Calculate Quote
  const Bt = G + 161;
  o.push(button(Bt, 24, Bt + 48, 199, "Calculate Quote", perform("Calculate Quote"),
    { bg: C.orange, hoverBg: C.orangeHover, radius: 12, size: 16, weight: 700, color: C.white, align: "center", shadow: "0pt 10pt 15pt -3pt rgba(97.65%,45.10%,8.63%,0.3)" }, h));
  if (s === "machAlert") o.push(dim(Bt, 24, Bt + 48, 199, 0.5, h));
});

// ---- inactive steps (drawn last so they sit on top) ----
Object.entries(STATES).forEach(([s, end]) => {
  o.push(dim(S2, 24, end, 696, 0.65, any(`${Q}wStep1OK`, notState(s))));
  o.push(dim(S3[s], 24, S3[s] + S3H, 696, 0.65, any(`${Q}wStep2OK`, notState(s))));
});

// ---- Step 4 aside: <aside class="bg-slate-50 border-l border-slate-100 px-6 py-8"> rendered by the web viewer ----
o.push(webviewer(HEAD, MAIN, H, W, `${Q}wAsideViewer`));

// FileMaker prepends a preceding Text or Button object's text to a pasted button's label, so every button gets a 1x1 spacer rect first.
const spacer = rect(0, 0, 1, 1, {});
let KEY = 3000;
const body = o.map((obj) => (obj.startsWith('<Object type="Button"') ? spacer + obj : obj)).join("").replace(/key="0"/g, () => `key="${KEY++}"`);
fs.writeFileSync(path.join(OUT, "layout-quote.xml"), `<?xml version="1.0" encoding="UTF-8"?><fmxmlsnippet type="LayoutObjectList"><Layout enclosingRectTop="0" enclosingRectLeft="0" enclosingRectBottom="${H}" enclosingRectRight="${W}">${body}</Layout></fmxmlsnippet>`, "utf8");
console.log("layout-quote.xml", o.length, "objects, height", H, STATES, S3);
