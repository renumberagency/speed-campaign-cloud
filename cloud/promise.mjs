// הבטחה פתוחה לבעל העסק ("הקופירייטר כותב עכשיו, יגיע תוך 10 דקות") שהתוצאה שלה עוד לא נשלחה.
// reply.mjs רושם אותה, וכל תשובה אחרת אחריה (תוצאה, קובץ, או הסבר למה לא) סוגרת אותה.
// כל עוד היא פתוחה: הריצה לא מסיימת את התור (stop.mjs) ולא יושבת לחכות להודעות (start.mjs --wait).
import fs from 'node:fs';
const F = '/tmp/cm-promise.json';
const NOT_HE = '(^|[^א-ת])';
const PROMISE = new RegExp([
  '(תוך|בעוד)\\s*(כ-?\\s*)?\\d+\\s*(דק|שעה|שעות)', // "תוך 10 דקות", "בעוד כ-5 דק'"
  '[,·(-]\\s*(כ-?\\s*)?\\d+\\s*דקות', // "..., 4 דקות"
  `${NOT_HE}(יגיע|תגיע|יגיעו|אשלח לך|אחזור אליך)([^א-ת]|$)`,
  '(כותב|כותבת|כותבים|מכין|מכינה|מכינים|עורך|עורכת|בונה|בונים|מושך|עובר)\\s+עכשיו',
].join('|'));
export const isPromise = (text, hasFile = false) => !hasFile && String(text).length < 700 && PROMISE.test(String(text));
export function notePromise(text, hasFile = false) {
  try {
    if (isPromise(text, hasFile)) fs.writeFileSync(F, JSON.stringify({ text: String(text).replace(/\s+/g, ' ').slice(0, 220), at: Date.now() }));
    else fs.rmSync(F, { force: true });
  } catch {}
}
export function openPromise(maxMs = 3 * 3600e3) {
  try { const p = JSON.parse(fs.readFileSync(F, 'utf8')); return p?.text && Date.now() - p.at < maxMs ? p : null; } catch { return null; }
}
export const clearPromise = () => { try { fs.rmSync(F, { force: true }); } catch {} };
