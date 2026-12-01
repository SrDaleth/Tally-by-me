/*
 * theme.js — App theme handling (light / dark / system) using the custom palette in css/colors.css,
 * WCAG contrast calculation (inkOn), and text scaling.
 */
"use strict";

let SYS = null;
function hexRgb(h) {
  h = String(h).replace("#", "");
  return [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16));
}
function rgbHex(c) {
  return "#" + c.map(v => pad(Math.round(v).toString(16))).join("");
}
/* WCAG 2 relative luminance and contrast ratio of two #rrggbb colours */
function lumOf(c) {
  const [r, g, b] = hexRgb(c).map(v => {
    v /= 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
const contrast = (a, b) => {
  const x = lumOf(a),
    y = lumOf(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
};
/* a colour as small text on the page's surface: the same hue, taken towards black (light theme) or white (dark) just
   enough to read at 4.5:1 (WCAG AA); cached per colour and surface */
const INKS = new Map();
function inkOn(c) {
  const bg = getComputedStyle(document.documentElement).getPropertyValue("--surface").trim(),
    k = c + bg;
  if (!/^#[0-9a-f]{6}$/i.test(c) || !/^#[0-9a-f]{6}$/i.test(bg)) return c;
  if (INKS.has(k)) return INKS.get(k);
  const to = lumOf(bg) > 0.18 ? [0, 0, 0] : [255, 255, 255],
    rgb = hexRgb(c);
  let out = c;
  for (let f = 0.05; f <= 1 && contrast(out, bg) < 4.5; f += 0.05) out = rgbHex(rgb.map((v, i) => v + (to[i] - v) * f));
  INKS.set(k, out);
  return out;
}
function readSys() {
  try {
    if (window.Android && Android.getColors) {
      const j = Android.getColors();
      SYS = j ? JSON.parse(j) : null;
    }
  } catch (e) {
    SYS = null;
  }
}
/* The phone's text size (Android.fontScale; the WebView's own text zoom is off): every size in rem follows it through
   the root font size, between the smallest setting and TEXT_MAX, the largest the layouts are checked for */
const TEXT_MAX = 1.3;
function applyTextScale() {
  let f = 1;
  try {
    if (window.Android && Android.fontScale) f = +Android.fontScale() || 1;
  } catch (e) {}
  document.documentElement.style.fontSize = 16 * Math.min(Math.max(f, 0.85), TEXT_MAX) + "px";
}
function applyTheme() {
  const root = document.documentElement,
    pref = S.settings.theme || "system";
  const mode = pref === "system" ? (SYS && typeof SYS.dark === "boolean" ? (SYS.dark ? "dark" : "light") : "") : pref;
  if (mode) root.dataset.theme = mode;
  else delete root.dataset.theme;
  $("#dyn").textContent = "";
  const dark = root.dataset.theme ? root.dataset.theme === "dark" : matchMedia("(prefers-color-scheme: dark)").matches;
  const bg = getComputedStyle(root).getPropertyValue("--surface").trim();
  try {
    if (window.Android && Android.setBars) Android.setBars(bg, dark);
  } catch (e) {}
}
/* the phone's light/dark mode changed (window.tallyTheme, from MainActivity) */
function onSystemTheme(p) {
  try {
    SYS = typeof p === "string" ? JSON.parse(p) : p;
  } catch (e) {
    SYS = null;
  }
  applyTheme();
  render();
}
