#!/usr/bin/env node
// Stop hook בענן: Claude של הריצה עומד לסיים את התור.
// הגיעו הודעות מבעל העסק בזמן העבודה - לא מסיימים: חוזרים לענות עליהן.
// לא הגיעו - אומרים לשרת שהריצה סיימה, כדי שהודעה חדשה תעיר מיד ריצה חדשה (עם השיחה עד עכשיו) ולא תחכה לריצה שכבר לא עובדת.
// בלי כרטיס (ריצת בדיקה בלי הפעלה) - לא עושים כלום.
import fs from 'node:fs';
import { api, readTicket } from './lib.mjs';

let input = {};
try { input = JSON.parse(fs.readFileSync(0, 'utf8') || '{}'); } catch {}
if (!readTicket()) process.exit(0);
// כבר הוחזר פעם אחת: לא מחזירים שוב (אין לולאה). השרת מסמן "סיימה", ואם נשארה הודעה - מעיר בשבילה ריצה חדשה
const again = !!input.stop_hook_active;
// הבטיח לו תוצאה ("יגיע תוך 10 דקות") ועוד לא שלח: לא מסיימים - סיום התור עוצר גם סוכנים שעובדים ברקע
const { openPromise, clearPromise } = await import('./promise.mjs');
const promised = openPromise();
if (promised && !again) {
  console.log(JSON.stringify({ decision: 'block', reason: `רגע לפני סיום: בהודעה האחרונה אמרת לו בווטסאפ «${promised.text}» - והתוצאה עוד לא נשלחה. הריצה נגמרת כשאתה מסיים את התור, וסוכן שעובד ברקע נעצר איתה. אם הפעלת סוכן ברקע - חכה לתוצאה שלו; אם לא - עשה את העבודה עכשיו, בחזית. שלח לו את התוצאה (node cloud/reply.mjs), ורק אז סיים. אם באמת אי אפשר - כתוב לו בשורה, ביושר, מה לא הצליח ומה כן.` }));
  process.exit(0);
}
if (promised) clearPromise();
// קודם שומרים בשרת את מה שנוצר או השתנה בתיקיית העסק - הריצה הבאה (או המחשב) תמשיך ממנו
await import('./sync.mjs').then(m => m.syncUp()).catch(() => null);
const j = await api('idle', { force: again }, { timeout: 10000, tries: 2 }).catch(() => ({}));
if (j.pending && !again) {
  console.log(JSON.stringify({ decision: 'block', reason: `הגיעו ${j.pending} הודעות חדשות מבעל העסק בווטסאפ בזמן שעבדת. הרץ node cloud/start.mjs --again, ענה עליהן כרגיל (node cloud/reply.mjs), ורק אז סיים.` }));
}
process.exit(0);
