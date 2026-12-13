// Variables used by Scriptable.
// These must be at the very top of the file. Do not edit.
// icon-color: deep-green; icon-glyph: mosque;
/*
  IANL Prayer Times widget for Scriptable (iPhone)
  Home screen: small, medium, large.  Lock screen: circular, rectangular, inline.
  Shows a live countdown to the next prayer with IANL begin + jamaat times.

  Setup: see "Widgets" in README.md. In short: paste this into a new Scriptable
  script, then add a Scriptable widget and choose this script.
*/

// ---- Settings -------------------------------------------------------------
// Where to fetch the latest timetable each day. Leave "" to use the built-in
// copy. Once the app is on GitHub Pages, put e.g.
// "https://YOURNAME.github.io/ianl-prayer/timetable.json"
const TIMETABLE_URL = "";
// What opens when you tap the widget (your installed app's address).
const APP_URL = "";
// "asr" (Mithl 1) or "asr_hanafi"
const ASR = "asr";
// ---------------------------------------------------------------------------

const BUILTIN = /*DATA*/null/*END*/;

const GREEN = new Color("#35d47d"), BG = new Color("#07130e"), CARD = new Color("#0e1d16"),
      INK = new Color("#eaf4ef"), MUTE = new Color("#8fa79b"), GOLD = new Color("#f2b247"), TRACK = new Color("#1b2f25");
const ORDER = ["fajr", "sunrise", "dhuhr", "asr", "maghrib", "isha"];
const NAMES = {fajr: "Fajr", sunrise: "Sunrise", dhuhr: "Dhuhr", asr: "Asr", maghrib: "Maghrib", isha: "Isha"};
const KEYS = ["fajr","fajr_j","sunrise","dhuhr","dhuhr_j","asr","asr_hanafi","asr_j","maghrib","maghrib_j","isha","isha_j"];
const pad = n => String(n).padStart(2, "0");
const keyOf = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const toMin = s => +s.slice(0, 2) * 60 + +s.slice(3);
const fromMin = m => { m = ((m % 1440) + 1440) % 1440; return pad(Math.floor(m / 60)) + ":" + pad(m % 60); };

function ldnOff(y, m, d) {
  try {
    const f = new Intl.DateTimeFormat("en-GB", {timeZone: "Europe/London", hour: "2-digit", minute: "2-digit", hourCycle: "h23"});
    const p = f.formatToParts(new Date(Date.UTC(y, m - 1, d, 12)));
    const g = t => +p.find(x => x.type === t).value;
    return g("hour") * 60 + g("minute") - 720;
  } catch (e) { return -new Date(y, m - 1, d, 12).getTimezoneOffset(); }
}

// ---- Timetable: download once a day, keep a copy, fall back to built-in ----
async function loadDB() {
  const fm = FileManager.local(), path = fm.joinPath(fm.documentsDirectory(), "ianl-timetable.json");
  const today = keyOf(new Date());
  let cached = null;
  try { if (fm.fileExists(path)) cached = JSON.parse(fm.readString(path)); } catch (e) {}
  if (TIMETABLE_URL && (!cached || cached._fetched !== today)) {
    try {
      const r = new Request(TIMETABLE_URL + "?v=" + today); r.timeoutInterval = 8;
      const j = await r.loadJSON();
      if (j && j.days) {
        const db = {y: j.year, j: j.jumuah, d: {}, _fetched: today};
        for (const k in j.days) db.d[k] = KEYS.map(x => j.days[k][x]).join(",");
        fm.writeString(path, JSON.stringify(db)); return db;
      }
    } catch (e) {}
  }
  return cached || BUILTIN;
}

function dayTimes(db, date) {
  const y = date.getFullYear(), m = date.getMonth() + 1, d = date.getDate();
  let row = db.d[keyOf(date)], shift = 0;
  if (!row) {
    const dd = (m === 2 && d === 29) ? 28 : d;
    row = db.d[`${db.y}-${pad(m)}-${pad(dd)}`];
    shift = ldnOff(y, m, d) - ldnOff(db.y, m, dd);
  }
  const v = row.split(","), base = Date.UTC(y, m - 1, d) - ldnOff(y, m, d) * 60000, out = {t: {}, x: {}};
  KEYS.forEach((k, i) => { if (!v[i]) return; const mm = toMin(v[i]) + shift; out.t[k] = new Date(base + mm * 60000); out.x[k] = fromMin(mm); });
  if (date.getDay() === 5 && db.j && db.j.length) {
    out.jumuah = db.j.map(j => ({x: j, t: new Date(base + toMin(j) * 60000)}));
    out.x.dhuhr_j = db.j[0]; out.t.dhuhr_j = out.jumuah[out.jumuah.length - 1].t;
  }
  return out;
}

function state(db, now) {
  const d0 = dayTimes(db, now), d1 = dayTimes(db, addDays(now, 1)), dy = dayTimes(db, addDays(now, -1));
  const k = n => n === "asr" ? ASR : n;
  const ev = [["isha", dy.t.isha, dy]];
  for (const n of ORDER) ev.push([n, d0.t[k(n)], d0]);
  ev.push(["fajr", d1.t.fajr, d1]);
  const i = ev.findIndex(e => e[1] > now);
  const [cn, ct, cday] = ev[i - 1], [nn, nt, nday] = ev[i];
  return {
    cur: cn, curDay: cday, tomorrow: d1, curJamaat: cday.t[cn + "_j"], next: nn, nextAt: nt, nextDay: nday, today: d0,
    frac: Math.min(1, Math.max(0, (now - ct) / (nt - ct))),
    label: nn === "dhuhr" && nday.jumuah ? "Jumu'ah" : NAMES[nn],
    nextBegin: nday.x[k(nn)], nextJamaat: nn === "sunrise" ? null : nday.x[nn + "_j"]
  };
}

// ---- Drawing ---------------------------------------------------------------
function ring(frac, size, width, color, track) {
  const c = new DrawContext(); c.size = new Size(size, size); c.opaque = false; c.respectScreenScale = true;
  const r = (size - width) / 2, cx = size / 2;
  const arc = (from, to, col) => {
    const pts = [], steps = Math.max(2, Math.ceil((to - from) * 120));
    for (let s = 0; s <= steps; s++) { const a = -Math.PI / 2 + 2 * Math.PI * (from + (to - from) * s / steps); pts.push(new Point(cx + r * Math.cos(a), cx + r * Math.sin(a))); }
    const p = new Path(); p.addLines(pts); c.addPath(p); c.setStrokeColor(col); c.setLineWidth(width); c.strokePath();
    for (const q of [pts[0], pts[pts.length - 1]]) { c.setFillColor(col); c.fillEllipse(new Rect(q.x - width / 2, q.y - width / 2, width, width)); }
  };
  arc(0, 1, track);
  if (frac > 0.005) arc(0, frac, color);
  return c.getImage();
}
const txt = (stack, s, font, color, align) => { const t = stack.addText(s); t.font = font; if (color) t.textColor = color; t.lineLimit = 1; t.minimumScaleFactor = 0.6; if (align === "c") t.centerAlignText(); return t; };
const timer = (stack, date, font, color, align) => { const t = stack.addDate(date); t.applyTimerStyle(); t.font = font; if (color) t.textColor = color; t.lineLimit = 1; t.minimumScaleFactor = 0.6; if (align === "c") t.centerAlignText(); return t; };
const soon = s => s.nextAt - new Date() < 15 * 60000;

function homeSmall(w, s) {
  w.backgroundColor = BG; w.setPadding(8, 8, 8, 8);
  const z = w.addStack(); z.size = new Size(140, 140); z.backgroundImage = ring(s.frac, 280, 22, soon(s) ? GOLD : GREEN, TRACK);
  z.layoutVertically(); z.addSpacer();
  for (const f of [(c) => txt(c, s.label, Font.boldRoundedSystemFont(20), INK, "c"),
                   (c) => timer(c, s.nextAt, Font.semiboldRoundedSystemFont(17), soon(s) ? GOLD : GREEN, "c"),
                   (c) => txt(c, s.nextJamaat ? "Jamaat " + s.nextJamaat : s.nextBegin, Font.mediumSystemFont(11), MUTE, "c")]) {
    const row = z.addStack(); row.addSpacer(18); f(row); row.addSpacer(18);
  }
  z.addSpacer();
}

function prayerRows(stack, s, font, small) {
  const t = s.today, k = n => n === "asr" ? ASR : n;
  for (const n of ORDER) {
    const row = stack.addStack(); row.centerAlignContent(); row.setPadding(2, 6, 2, 6); row.cornerRadius = 6;
    const isCur = n === s.cur && s.curDay === t;
    if (isCur) row.backgroundColor = new Color("#11301f");
    const c = isCur ? GREEN : (n === "sunrise" ? MUTE : INK);
    txt(row, n === "dhuhr" && t.jumuah ? "Jumu'ah" : NAMES[n], font, c);
    row.addSpacer();
    const b = txt(row, t.x[k(n)], font, c); b.rightAlignText();
    if (!small) { row.addSpacer(10); const j = row.addStack(); j.size = new Size(44, 0); const jt = txt(j, t.x[n + "_j"] || "", font, isCur ? GREEN : MUTE); jt.rightAlignText(); }
    stack.addSpacer(2);
  }
}

function homeMedium(w, s) {
  w.backgroundColor = BG; w.setPadding(12, 14, 12, 14);
  const h = w.addStack(); h.centerAlignContent();
  const left = h.addStack(); left.size = new Size(124, 124); left.backgroundImage = ring(s.frac, 248, 20, soon(s) ? GOLD : GREEN, TRACK);
  left.layoutVertically(); left.centerAlignContent();
  left.addSpacer();
  for (const f of [(c) => txt(c, s.label, Font.boldRoundedSystemFont(18), INK, "c"), (c) => timer(c, s.nextAt, Font.semiboldRoundedSystemFont(15), soon(s) ? GOLD : GREEN, "c"),
                   (c) => txt(c, s.nextJamaat ? "Jamaat " + s.nextJamaat : s.nextBegin, Font.mediumSystemFont(10), MUTE, "c")]) { const r = left.addStack(); r.addSpacer(); f(r); r.addSpacer(); }
  left.addSpacer();
  h.addSpacer(12);
  const right = h.addStack(); right.layoutVertically();
  prayerRows(right, s, Font.semiboldSystemFont(12), false);
}

function homeLarge(w, s) {
  w.backgroundColor = BG; w.setPadding(16, 16, 16, 16);
  const top = w.addStack(); top.layoutVertically();
  txt(top, "IANL · North Finchley", Font.semiboldSystemFont(13), MUTE);
  let hijri = ""; try { hijri = " · " + new Intl.DateTimeFormat("en-GB-u-ca-islamic-umalqura", {day: "numeric", month: "short", year: "numeric"}).format(new Date()); } catch (e) {}
  txt(top, new Date().toLocaleDateString("en-GB", {weekday: "long", day: "numeric", month: "long"}) + hijri, Font.regularSystemFont(12), MUTE);
  w.addSpacer(10);
  const h = w.addStack(); h.centerAlignContent();
  const r = h.addStack(); r.size = new Size(110, 110); r.backgroundImage = ring(s.frac, 220, 18, soon(s) ? GOLD : GREEN, TRACK);
  h.addSpacer(16);
  const info = h.addStack(); info.layoutVertically();
  txt(info, "Next prayer", Font.regularSystemFont(13), MUTE);
  txt(info, s.label, Font.boldRoundedSystemFont(30), INK);
  timer(info, s.nextAt, Font.semiboldRoundedSystemFont(26), soon(s) ? GOLD : GREEN);
  txt(info, s.nextBegin + (s.nextJamaat ? " · Jamaat " + s.nextJamaat : ""), Font.mediumSystemFont(12), MUTE);
  w.addSpacer(14);
  const head = w.addStack(); head.setPadding(0, 6, 0, 6);
  txt(head, "Prayer", Font.mediumSystemFont(11), MUTE); head.addSpacer(); txt(head, "Begins", Font.mediumSystemFont(11), MUTE);
  head.addSpacer(10); const hj = head.addStack(); hj.size = new Size(44, 0); txt(hj, "Jamaat", Font.mediumSystemFont(11), MUTE).rightAlignText();
  w.addSpacer(4);
  prayerRows(w, s, Font.semiboldSystemFont(15), false);
  if (s.today.jumuah) { w.addSpacer(4); txt(w, "Jumu'ah: " + s.today.jumuah.map(j => j.x).join(", "), Font.mediumSystemFont(11), MUTE); }
}

function lockCircular(w, s) {
  w.addAccessoryWidgetBackground = true;
  w.backgroundImage = ring(s.frac, 120, 9, Color.white(), new Color("#ffffff", 0.25));
  const col = w.addStack(); col.layoutVertically(); col.centerAlignContent();
  for (const f of [(c) => txt(c, s.label === "Jumu'ah" ? "Jum'a" : s.label, Font.semiboldSystemFont(10), null, "c"),
                   (c) => timer(c, s.nextAt, Font.boldRoundedSystemFont(12), null, "c")]) { const r = col.addStack(); r.addSpacer(); f(r); r.addSpacer(); }
}

function lockRect(w, s) {
  const top = w.addStack(); top.centerAlignContent();
  txt(top, s.label, Font.boldRoundedSystemFont(15)); top.addSpacer(6);
  timer(top, s.nextAt, Font.semiboldRoundedSystemFont(15));
  txt(w, s.nextBegin + (s.nextJamaat ? " · Jamaat " + s.nextJamaat : ""), Font.mediumSystemFont(12));
  const cj = s.curJamaat;
  const now = new Date(), jum = s.cur === "dhuhr" && s.curDay.jumuah && s.curDay.jumuah.find(j => j.t > now);
  if (jum) txt(w, "Jumu'ah jamaat " + jum.x, Font.regularSystemFont(11));
  else if (cj && cj > now && s.cur !== "sunrise") txt(w, NAMES[s.cur] + " jamaat " + s.curDay.x[s.cur + "_j"], Font.regularSystemFont(11));
  else {
    const after = ORDER[(ORDER.indexOf(s.next) + 1) % 6], day = s.next === "isha" ? s.tomorrow : s.nextDay;
    txt(w, "Then " + NAMES[after] + " " + day.x[after === "asr" ? ASR : after], Font.regularSystemFont(11));
  }
}

function lockInline(w, s) {
  // iOS shows a single line of text here, so this one is a time rather than a live countdown.
  txt(w, `${s.label} ${s.nextBegin}` + (s.nextJamaat ? ` · Jamaat ${s.nextJamaat}` : ""), Font.regularSystemFont(12));
}

async function build(family) {
  const db = await loadDB(), now = new Date(), s = state(db, now), w = new ListWidget();
  ({small: homeSmall, medium: homeMedium, large: homeLarge, extraLarge: homeLarge,
    accessoryCircular: lockCircular, accessoryRectangular: lockRect, accessoryInline: lockInline}[family] || homeMedium)(w, s);
  // Redraw when the next prayer starts (so the countdown never runs past zero), and
  // every 15 minutes in between so the ring moves. iOS decides the exact moment.
  w.refreshAfterDate = new Date(Math.min(+s.nextAt + 1000, +now + 15 * 60000));
  if (APP_URL) w.url = APP_URL;
  return w;
}

const family = config.widgetFamily;
if (config.runsInWidget) {
  Script.setWidget(await build(family));
} else {
  const pick = new Alert(); pick.title = "Preview IANL widget";
  const opts = [["Small", "small"], ["Medium", "medium"], ["Large", "large"], ["Lock screen (rectangular)", "accessoryRectangular"], ["Lock screen (circular)", "accessoryCircular"]];
  opts.forEach(o => pick.addAction(o[0])); pick.addCancelAction("Cancel");
  const i = await pick.presentSheet();
  if (i >= 0) {
    const sz = opts[i][1], w = await build(sz);
    const show = {small: "presentSmall", large: "presentLarge", accessoryRectangular: "presentAccessoryRectangular", accessoryCircular: "presentAccessoryCircular"}[sz];
    await (show && typeof w[show] === "function" ? w[show]() : w.presentMedium());
  }
}
Script.complete();
