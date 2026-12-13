#!/usr/bin/env python3
"""Refresh app/timetable.json from IANL's website.

Reads the 12 monthly tables at https://ianl.org.uk/monthly-prayer-times?mymosque_month=N
and the Jumu'ah times from the home page, checks them, and only overwrites the
database if everything looks right. Run daily by .github/workflows/update.yml.

Usage: python tools/update_timetable.py [--year 2027] [--html-dir saved_pages/]
"""
import argparse, datetime as dt, json, os, re, sys, urllib.request
from bs4 import BeautifulSoup

BASE = "https://ianl.org.uk/monthly-prayer-times?mymosque_month={}"
HOME = "https://ianl.org.uk/"
OUT = os.path.join(os.path.dirname(__file__), "..", "app", "timetable.json")
KEYS = ["fajr", "fajr_j", "sunrise", "dhuhr", "dhuhr_j", "asr", "asr_hanafi", "asr_j",
        "maghrib", "maghrib_j", "isha", "isha_j"]
TIME = re.compile(r"\b(\d{1,2})[:.](\d{2})\s*(am|pm|AM|PM)?")


def fetch(url):
    req = urllib.request.Request(url, headers={"User-Agent": "IANL-prayer-app/1.0"})
    with urllib.request.urlopen(req, timeout=30) as r:
        return r.read().decode("utf-8", "replace")


def to24(h, m, ampm, idx):
    h, m = int(h), int(m)
    if ampm:
        ampm = ampm.lower()
        if ampm == "pm" and h != 12: h += 12
        if ampm == "am" and h == 12: h = 0
    elif idx >= 3 and h < 10:      # Dhuhr onwards written as 12-hour without am/pm
        h += 12
    return f"{h:02d}:{m:02d}"


def parse_month(html):
    """Return {day: {key: 'HH:MM'}} from the first table that has prayer rows."""
    soup = BeautifulSoup(html, "html.parser")
    for table in soup.find_all("table"):
        if "fajr" not in table.get_text(" ").lower():
            continue
        out = {}
        for tr in table.find_all("tr"):
            cells = [c.get_text(" ", strip=True) for c in tr.find_all(["td", "th"])]
            if not cells:
                continue
            day = re.match(r"^\s*(\d{1,2})\b", cells[0])
            if not day:
                continue
            times = [m for c in cells[1:] for m in TIME.finditer(c)]
            if len(times) < len(KEYS):
                continue
            times = times[:len(KEYS)]
            out[int(day.group(1))] = {k: to24(*t.groups(), i) for i, (k, t) in enumerate(zip(KEYS, times))}
        if len(out) >= 28:
            return out
    return {}


def mins(s): return int(s[:2]) * 60 + int(s[3:])


def check(days):
    problems = []
    for k, r in days.items():
        seq = [mins(r[x]) for x in ["fajr", "sunrise", "dhuhr", "asr", "maghrib", "isha"]]
        if seq != sorted(seq): problems.append(f"{k}: prayers out of order")
        for b in ["fajr", "dhuhr", "asr", "maghrib", "isha"]:
            if mins(r[b + "_j"]) < mins(r[b]): problems.append(f"{k}: {b} jamaat before it begins")
    return problems


def jumuah(html):
    text = BeautifulSoup(html, "html.parser").get_text(" ")
    i = text.lower().find("jumu")
    if i < 0: return None
    found = [to24(*t.groups(), 3) for t in TIME.finditer(text[i:i + 300])]
    return found[:4] or None


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--year", type=int, default=dt.date.today().year)
    ap.add_argument("--html-dir", help="read month1.html..month12.html and home.html from here instead of the web")
    a = ap.parse_args()
    get = (lambda name, url: open(os.path.join(a.html_dir, name), encoding="utf-8").read()) if a.html_dir \
        else (lambda name, url: fetch(url))

    old = json.load(open(OUT)) if os.path.exists(OUT) else {}
    days = {}
    for m in range(1, 13):
        rows = parse_month(get(f"month{m}.html", BASE.format(m)))
        n_days = (dt.date(a.year + (m == 12), m % 12 + 1, 1) - dt.timedelta(days=1)).day
        if len(rows) < n_days - 1:
            sys.exit(f"Month {m}: only found {len(rows)} rows, keeping the old timetable.")
        for d, r in rows.items():
            if d <= n_days: days[f"{a.year}-{m:02d}-{d:02d}"] = r
    problems = check(days)
    if len(problems) > 10:
        sys.exit("Timetable failed checks, keeping the old one:\n" + "\n".join(problems[:20]))

    db = {k: old.get(k) for k in ["mosque", "address", "lat", "lng", "source"]}
    db.update(year=a.year, days=days, updated=dt.date.today().isoformat(),
              jumuah=old.get("jumuah", ["12:05", "12:45", "13:25"]))
    try:
        j = jumuah(get("home.html", HOME))
        if j: db["jumuah"] = j
    except Exception as e:
        print("Jumu'ah times not updated:", e)
    if {k: v for k, v in db.items() if k != "updated"} == {k: v for k, v in old.items() if k != "updated"}:
        print("No change."); return
    json.dump(db, open(OUT, "w"), separators=(",", ":"))
    print(f"Updated {len(days)} days for {a.year}; Jumu'ah {db['jumuah']}. {len(problems)} warnings.")


if __name__ == "__main__":
    main()
