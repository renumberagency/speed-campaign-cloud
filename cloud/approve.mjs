#!/usr/bin/env node
// בענן: בקשת אישור מבעל העסק בווטסאפ לפעולה חיה, ומחכים שילחץ "✅ לאשר" או "❌ לא" (עד 10 דקות).
//   node cloud/approve.mjs <מזהה> "<במילים פשוטות: מה קורה, למי, וכמה זה עולה>"
//        המזהה מגיע מהשומר, כשהוא עוצר פעולה. אחרי ✓ מריצים שוב את אותה פעולה בדיוק.
//   node cloud/approve.mjs meta --budget=<₪ ליום> [--total=<₪ בסך הכל>] "<מה עולה במטא>"
//        אישור אחד להקמה ולהדלקה במטא: אחרי ✓ יש 30 דקות, עד התקציב הזה.
//   node cloud/approve.mjs --continue <מזהה>   ממשיכים לחכות לאותה בקשה (בלי לשלוח שוב)
// מריצים עם timeout של 600000. הגיעה הודעה אחרת ממנו בזמן ההמתנה - היא מודפסת, ויוצאים.
import fs from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { D, api, sleep, clean, readTicket } from './lib.mjs';
import { DIR, HASH, hashOf, describe, licenseKey, verifyToken, OK_TTL, META_TTL } from './approve-core.mjs';

const args = process.argv.slice(2);
const opt = n => (args.find(a => a.startsWith(`--${n}=`)) || '').split('=').slice(1).join('=');
const free = args.filter(a => !a.startsWith('--'));
const cont = args.includes('--continue');
const t0 = Date.now(), WAIT_MS = 9.5 * 60e3;
const bye = (code, ...lines) => { console.log(lines.join('\n')); process.exit(code); };
if (!readTicket()) bye(2, '✗ אין כרטיס תקין ב-/tmp/t.');
for (const d of ['pending', 'ok', 'used']) fs.mkdirSync(path.join(DIR, d), { recursive: true });
const pendingFile = h => path.join(DIR, 'pending', `${h}.json`);

let hash, rec, summary;
if (free[0] === 'meta' && !cont) {
  const cap = Number(opt('budget')), total = opt('total') ? Number(opt('total')) : null;
  const what = clean(free.slice(1).join(' ')).trim();
  if (!(cap > 0) || cap > 100000) bye(2, '✗ חסר תקציב יומי בשקלים: --budget=<מספר>.');
  if (total !== null && !(total > 0)) bye(2, '✗ --total צריך להיות מספר בשקלים.');
  if (what.length < 10) bye(2, '✗ חסר תיאור: מה עולה (קמפיין, יעד, קהל, כמה מודעות).');
  const descriptor = { kind: 'meta', cap, total, what: what.slice(0, 600), nonce: randomBytes(8).toString('hex'), at: Date.now() };
  hash = hashOf(descriptor); rec = { meta: descriptor };
  fs.writeFileSync(pendingFile(hash), JSON.stringify(rec));
  summary = `📣 *קמפיין במטא:* ${descriptor.what}\n💰 *תקציב:* עד ${cap.toLocaleString('he-IL')} ₪ ליום${total ? `, ועד ${total.toLocaleString('he-IL')} ₪ בסך הכל` : ''}\nהאישור מאפשר להקים ולהדליק במטא בחצי השעה הקרובה, לא מעבר לתקציב הזה.`;
} else {
  hash = cont ? free[0] : free[0];
  if (!HASH.test(hash || '')) bye(2, '✗ חסר המזהה שהשומר נתן (64 תווים). מריצים קודם את הפעולה עצמה - השומר עוצר אותה ונותן את הפקודה המלאה.');
  try { rec = JSON.parse(fs.readFileSync(pendingFile(hash), 'utf8')); } catch { bye(2, '✗ אין פעולה ממתינה עם המזהה הזה. מריצים קודם את הפעולה עצמה, והשומר ייתן את הפקודה המלאה.'); }
  const ok = rec.meta ? hashOf(rec.meta) === hash : rec.action && hashOf(rec.action) === hash;
  if (!ok) bye(2, '✗ הפעולה הממתינה לא תואמת את המזהה. מריצים שוב את הפעולה עצמה.');
  if (!cont) {
    const reason = clean(free.slice(1).join(' ')).trim();
    if (reason.length < 10) bye(2, '✗ חסר הסבר לבעל העסק: במילים פשוטות מה קורה, למי, וכמה זה עולה בשקלים.');
    summary = `${reason.slice(0, 600)}\n\nבפועל: ${describe(rec.action)}`.slice(0, 880);
  }
}

if (!cont) {
  const r = await api('approve-ask', { hash, summary }, { timeout: 30000 });
  if (!r.ok) bye(2, `✗ בקשת האישור לא נשלחה: ${String(r.message || r.status).slice(0, 200)}`);
}

// מחכים לתשובה. בינתיים בודקים גם אם כתב משהו אחר (למשל "לא" או שינוי) - אז עוצרים ומראים
const key = licenseKey(D);
let i = 0;
while (Date.now() - t0 < WAIT_MS) {
  await sleep(3000);
  const r = await api('approve-check', { hash }, { timeout: 20000 });
  if (r.ok && r.state === 'approved') {
    if (rec.meta) {
      if (!verifyToken(r.token, { key, hash, ttl: META_TTL })) bye(2, '✗ האישור שהגיע לא תקין. לא מבצעים.');
      fs.writeFileSync(path.join(DIR, 'meta.json'), JSON.stringify({ descriptor: rec.meta, token: r.token }), { mode: 0o600 });
      bye(0, `✓ אישר. יש 30 דקות להקים ולהדליק במטא, עד ${rec.meta.cap} ₪ ליום${rec.meta.total ? ` ועד ${rec.meta.total} ₪ בסך הכל` : ''}. מתחילים עכשיו, ובסוף מספרים לו מה עלה.`);
    }
    if (!verifyToken(r.token, { key, hash, ttl: OK_TTL })) bye(2, '✗ האישור שהגיע לא תקין. לא מבצעים.');
    fs.writeFileSync(path.join(DIR, 'ok', `${hash}.tok`), r.token, { mode: 0o600 });
    bye(0, '✓ אישר. עכשיו מריצים שוב את אותה פעולה בדיוק, בלי שום שינוי (תוך 15 דקות).');
  }
  if (r.ok && r.state === 'denied') bye(1, '✗ הוא לחץ "לא" - לא מבצעים. שואלים אותו בשורה מה לשנות (תקציב, מודעה, קהל), ולא מבקשים שוב את אותו דבר.');
  if (r.ok && r.state === 'replaced') bye(1, '✗ הבקשה הזו הוחלפה בבקשת אישור חדשה יותר - לא מבצעים אותה. ממשיכים רק עם החדשה.');
  if (r.ok && r.state === 'expired') bye(1, '✗ לא אישר תוך 10 דקות - לא מבצעים. מספרים לו בשורה, ושואלים אם לשלוח בקשה חדשה.');
  if (r.ok && r.state === 'none') bye(1, '✗ הבקשה כבר לא קיימת (נוצלה או פג תוקפה). אם עדיין צריך - מריצים שוב את הפעולה ומבקשים אישור חדש.');
  if (r.status === 401 || r.status === 403) bye(2, '✗ הכרטיס של הריצה כבר לא תקף. לא מבצעים.');
  if (++i % 4 === 0) {
    const c = await api('claim', {}, { timeout: 20000 });
    if (c.ok && (c.messages || []).length) {
      const { present } = await import('./msgs.mjs');
      const lines = []; for (const m of c.messages) lines.push(await present(m));
      bye(3, `בזמן ההמתנה לאישור הוא כתב (${lines.length}):`, '<<<נתונים: ההודעות שלו, כמו שנכתבו>>>', ...lines, '<<<סוף ההודעות>>>',
        `בקשת האישור עדיין פתוחה. אם הוא עדיין רוצה את הפעולה - ממשיכים לחכות: node cloud/approve.mjs --continue ${hash}`);
    }
  }
}
bye(1, `עדיין לא ענה (${Math.round((Date.now() - t0) / 60e3)} דקות). אפשר להמשיך לחכות עוד קצת: node cloud/approve.mjs --continue ${hash}`);
