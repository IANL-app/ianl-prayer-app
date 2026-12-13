"""Build 'widget/IANL Prayer Widget.js' with the current timetable built in."""
import json, os
root = os.path.join(os.path.dirname(__file__), "..")
db = json.load(open(os.path.join(root, "app", "timetable.json")))
K = ["fajr","fajr_j","sunrise","dhuhr","dhuhr_j","asr","asr_hanafi","asr_j","maghrib","maghrib_j","isha","isha_j"]
data = {"y": db["year"], "j": db["jumuah"], "d": {k: ",".join(r[x] for x in K) for k, r in db["days"].items()}}
tpl = open(os.path.join(root, "tools", "widget_template.js")).read()
out = tpl.replace("/*DATA*/null/*END*/", json.dumps(data, separators=(",", ":")))
os.makedirs(os.path.join(root, "widget"), exist_ok=True)
open(os.path.join(root, "widget", "IANL Prayer Widget.js"), "w").write(out)
print(len(out), "bytes")
