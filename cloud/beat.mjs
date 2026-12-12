#!/usr/bin/env node
// בענן: אות חיים לשרת כל 8 שניות, כל עוד הריצה עובדת (עיצוב, סרטון, דוח - דקות בלי לבדוק הודעות).
// כך הודעה שמגיעה באמצע העבודה מחכה לריצה הזו, שיודעת על מה מדברים, ולא מעירה ריצה שנייה בלי ההקשר.
// start.mjs מפעיל אותו ברקע (פעם אחת). נעצר לבד כש: Claude של הריצה כבר לא רץ, הריצה אמרה לשרת שסיימה,
// הכרטיס פג, או אחרי 90 דקות.
//   node cloud/beat.mjs [<pid של Claude>]
import fs from 'node:fs';
import { api, sleep } from './lib.mjs';

const PID_FILE = '/tmp/cm-beat.pid';
const claudePid = Number(process.argv[2]) || 0;
const end = Date.now() + 90 * 60e3;
fs.writeFileSync(PID_FILE, String(process.pid));
const alive = pid => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };

let bad = 0;
while (Date.now() < end) {
  if (claudePid && !alive(claudePid)) break; // הריצה נגמרה (או נפלה) - לא מחזיקים אותה "חיה"
  const j = await api('beat', {}, { timeout: 8000, tries: 1 });
  if (j.final) break;
  if (j.status === 401 || j.status === 403) { if (++bad >= 2) break; } else bad = 0;
  await sleep(8000);
}
try { if (fs.readFileSync(PID_FILE, 'utf8').trim() === String(process.pid)) fs.unlinkSync(PID_FILE); } catch {}
