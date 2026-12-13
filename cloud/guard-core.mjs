#!/usr/bin/env node
// שומר לפני כל פקודת טרמינל ש-Claude מריץ (PreToolUse על Bash).
// רשימת ההרשאות של Claude Code משווה טקסט: "node engine/*" מותר בלי לשאול, ופקודות שמוציאות כסף או מפרסמות - שואלות.
// אבל אותו כלי אפשר לכתוב אחרת (engine/lib/../campaign.mjs, Engine/Campaign.mjs, או "cd" לתיקייה אחרת עם engine משלה),
// וכך לעקוף את השאלה. כאן בודקים לאיזה קובץ הפקודה באמת מגיעה:
//   - קובץ מחוץ לכלים של המכונה -> שואלים את המשתמש.
//   - כלי שמוציא כסף או מפרסם החוצה -> שואלים, בכל כתיב.
// בכל ספק או תקלה בשומר עצמו - לא מחליטים כלום, ו-Claude Code ממשיך לפי הרשימה הרגילה.
// מאותה סיבה הוא רץ גם לפני כלים של מחברים (mcp__...): מייק, סמוב, פלאשי, רב מסר, ג'ימייל וכל מערכת של העסק.
// מה ששולח, מפרסם, מפעיל, מריץ או מוחק שם - שואלים. קריאה וטיוטות - לא.
// כשהבקשה הגיעה מהווטסאפ (בעל העסק לא ליד המחשב) - במקום לשאול, עוצרים ומסבירים (ראו "וואטסאפ" למטה).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const say = (decision, reason) => { process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: decision, permissionDecisionReason: reason } })); process.exit(0); };

// מה שמחייב אישור, לפי שם הכלי (באותיות קטנות) והפקודה הראשונה שלו. null = כל פקודה של הכלי.
const ASK = {
  'campaign.mjs': null,
  'gcampaign.mjs': null, // גוגל: בנייה, הדלקה, תקציב, מילים שליליות - הכל שואל
  'social.mjs': /^post/,
  'channels.mjs': /^(post|cancel)/, // פרסום וביטול בכל הרשתות דרך ספיד קמפיין
  'landing.mjs': /^publish/,
  'calendar.mjs': /^(schedule|due)/,
  // מאני צ'אט: הכל חוץ מקריאה ושמירת הדף אצל הלקוח שואל (תגית יכולה להפעיל אוטומציה ששולחת הודעה)
  'manychat.mjs': /^(?!(check|flows|tags|fields|growth|find|subscriber|link)$)/,
};

export function decide(command, cwd, home, execPath = process.execPath) {
  const icase = process.platform === 'darwin' || process.platform === 'win32';
  const norm = p => { let r = path.resolve(p); try { r = fs.realpathSync.native(r); } catch {} return icase ? r.toLowerCase() : r; };
  const HOME = norm(home), ENGINE = norm(path.join(home, 'engine'));
  const inside = (p, dir) => { const rel = path.relative(dir, p); return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel)); };
  if (!inside(norm(cwd), HOME)) return null; // לא בתיקיית המכונה - לא שלנו

  // קובץ המפתחות והרישיון לא נפתחים מהטרמינל (cat, grep וכו' רצים בלי שאלה, וחסימת הקריאה לא חלה עליהם)
  if (/(^|[\s'"\/\\=<])\.(env|license\.json)(?![\w.-])/.test(String(command))) return { decision: 'deny', reason: 'קובץ המפתחות לא נפתח ישירות. מצב החיבורים מופיע בפתיחת השיחה, ושינוי מפתח - engine/setkey.mjs' };
  const unq = t => t.replace(/^(["'])(.*)\1$/, '$2');
  const nodes = new Set(['node', 'node.exe', path.basename(execPath).toLowerCase()]);
  let here = path.resolve(cwd);
  const parts = String(command).split(/&&|\|\||[;|&\n]/);
  for (let seg of parts) {
    seg = seg.trim().replace(/^[({\s]+/, '').replace(/[)}\s]+$/, '');
    if (!seg) continue;
    const toks = seg.match(/"[^"]*"|'[^']*'|\S+/g) || [];
    if (!toks.length) continue;
    const cmd0 = unq(toks[0]);
    if (/^(cd|pushd)$/i.test(cmd0)) { if (toks[1]) here = path.resolve(here, unq(toks[1]).replace(/^~(?=$|[\\/])/, process.env.HOME || process.env.USERPROFILE || '~')); continue; }
    if (!nodes.has(path.basename(cmd0).toLowerCase()) && path.resolve(here, cmd0) !== path.resolve(execPath)) continue;
    const script = toks[1] ? unq(toks[1]) : '';
    if (!script || script.startsWith('-')) continue; // node עם דגלים - לא ברשימת "מותר", ו-Claude Code ישאל ממילא
    const abs = norm(path.resolve(here, script));
    if (!inside(abs, ENGINE)) {
      // הכתיב "node engine/..." שמגיע לקובץ אחר (cd לתיקייה אחרת, ../) - שואלים. שאר המקרים Claude Code שואל ממילא.
      if (/^engine[\\/]/i.test(script)) return { decision: 'ask', reason: 'הפקודה מריצה קובץ שלא שייך לכלים של המכונה' };
      continue;
    }
    const rel = path.relative(ENGINE, abs).split(path.sep).join('/').toLowerCase();
    const first = toks[2] ? unq(toks[2]).toLowerCase() : '';
    if (rel in ASK && (ASK[rel] === null || ASK[rel].test(first))) return { decision: 'ask', reason: rel === 'manychat.mjs' ? "שליחה או שינוי אצל אנשי הקשר במאני צ'אט - צריך את האישור שלך" : 'פעולה שמוציאה כסף או מפרסמת החוצה - צריך את האישור שלך' };
  }
  return null;
}

// --- כלים של מחברים (mcp__<שרת>__<כלי>) ---
// כלים של Claude עצמו (דפדפן, מחשב, טרמינל, שיחות, ארטיפקטים) - לא מערכות של העסק, לא שלנו.
const LOCAL_SERVERS = /^(ccd_|claude-in-chrome|claude_in_chrome|claude_browser|computer-use|computer_use|terminal|visualize|scheduled-tasks|scheduled_tasks|mcp-registry|mcp_registry|claude-artifacts|claude_artifacts|claude_code_ios_simulator|easel)/i;
// שמות של פעולות שיוצאות החוצה או משנות משהו חי. נבדק על שם הכלי באותיות קטנות.
const RISKY_TOOLS = [
  /(^|[_.-])send($|[_.-]|flow|content|email|sms|message|now)/, // שליחת מייל, SMS, הודעה, אוטומציה (רב מסר, ג'ימייל, מאני צ'אט)
  /(^|[_.-])(publish|unpublish|broadcast|delete|unsubscribe|activate|deactivate|schedule)([_.-]|$)/, // פרסום, מחיקה, הסרה מרשימה, הדלקה/כיבוי, תזמון
  /^scenarios?_run$/, // מייק: הרצת תרחיש (תרחיש עם ממשק נפתח גם ככלי בשם משלו - החוקים מכסים)
  /^function_run_create(_inline)?$/, // מייק: הרצת פונקציה
  /^start[_-]ab[_-]test$/, /^remove[_-]subscriber$/, /^add[_-]to[_-]blocklist$/, /^copy[_-]series[_-]to[_-]list$/, // רב מסר
  /^upsert[_-]subscriber$/, // רב מסר: איש קשר שנכנס לרשימה יכול להתחיל לקבל סדרת מיילים
  /^update[_-]automation$/, /^create[_-]widget$/, // פלאשי: עריכת אוטומציה פעילה משנה אותה מיד; פופאפ באתר
  /landing[_-]?pages?/, // דף נחיתה: בסמוב נוצר ומתעדכן ישר באוויר (יצירה, עדכון). קריאה - למטה
];
const READ_ONLY = /^(get|list|read|search|find|fetch|preview|validate|count|describe)([_.-]|$)/;
// האתר של העסק (וורדפרס, וויקס, שופיפיי): יצירה או עדכון של עמוד, פוסט, מוצר, תפריט או תבנית - מופיע באתר מיד.
// עמוד או פוסט חדש שנשמר כטיוטה (status: draft) - לא חי, בלי אישור. שינוי בעמוד קיים, ופרסום - רק באישור.
const SITE_PREFIX = /^(wp|wordpress|wix|shopify|site)[_-]/;
const SITE_WRITE = /^((wp|wordpress|wix|shopify|site)[_-])?(create|add|insert|new|duplicate|update|edit|upsert|patch|put|save|set|restore|trash|bulk)[_-]?(\w*?[_-])?(page|post|product|template|menu|theme)s?([_-]|$)/;
const SITE_NEW = /^((wp|wordpress|wix|shopify|site)[_-])?(create|add|insert|new|duplicate)/;
const DRAFT = /^(draft|pending|auto-draft)$/;
const LIVE_STATUS = /^(publish|published|future|private|live)$/;
const statusOf = i => String(i && typeof i === 'object' ? (i.status ?? i.post_status ?? i.postStatus ?? '') : '').toLowerCase();
// פרמטרים ששולחים מיד או מתזמנים, גם בכלי שבדרך כלל שומר טיוטה (רב מסר: upsert_email)
const SENDS_NOW = i => i && typeof i === 'object' && (['send_now', 'sendNow', 'sendnow'].some(k => i[k] === true || i[k] === 'true' || i[k] === 1)
  || ['send_at', 'sendAt', 'schedule_at', 'scheduleAt', 'scheduleto', 'scheduleTo'].some(k => i[k] !== undefined && i[k] !== null && i[k] !== '' && i[k] !== false));

export function decideTool(toolName, input, cwd, home) {
  const m = /^mcp__(.+?)__(.+)$/.exec(String(toolName || ''));
  if (!m) return null;
  const icase = process.platform === 'darwin' || process.platform === 'win32';
  const norm = p => { let r = path.resolve(p); try { r = fs.realpathSync.native(r); } catch {} return icase ? r.toLowerCase() : r; };
  const rel = path.relative(norm(home), norm(cwd || '.'));
  if (rel.startsWith('..') || path.isAbsolute(rel)) return null; // לא בתיקיית המכונה - לא שלנו
  const [, server, tool] = m, t = tool.toLowerCase();
  if (LOCAL_SERVERS.test(server)) return null;
  if (t.startsWith('ads_')) return null; // מחבר הפייסבוק: לו יש סדר הקמה ואישור משלו בחוקים
  const ask = { decision: 'ask', reason: 'פעולה שיוצאת החוצה או משנה משהו חי (שליחה, פרסום, הפעלה, הרצה או מחיקה) - צריך את האישור שלך' };
  if (SENDS_NOW(input)) return ask;
  const bare = t.replace(SITE_PREFIX, '');
  if (READ_ONLY.test(t) || READ_ONLY.test(bare)) return null;
  const st = statusOf(input);
  if (LIVE_STATUS.test(st)) return ask; // מעלה לאוויר (status: publish וכו') - בכל כלי
  if (SITE_WRITE.test(t)) return SITE_NEW.test(t) && DRAFT.test(st) ? null : ask; // עמוד חדש כטיוטה - בלי אישור; כל השאר באתר חי מיד
  return RISKY_TOOLS.some(r => r.test(t)) ? ask : null;
}

// --- וואטסאפ: כשהשיחה מתנהלת עכשיו מהטלפון ---
// ההאזנה (engine/wa.mjs wait) רושמת מתי הגיעה הודעה מהווטסאפ, וכל הודעה שבעל העסק מקליד במחשב נרשמת כאן (UserPromptSubmit).
// ההודעה האחרונה הגיעה מהטלפון: פעולה שמוציאה כסף או מפרסמת לא מחכה לחלון אישור שאף אחד לא רואה. היא נעצרת,
// ו-Claude אומר לו בווטסאפ שהכל מוכן ושמאשרים במחשב. כשהוא כותב במחשב - חוזרים לחלון האישור הרגיל.
const WA_WINDOW_MS = 6 * 3600e3;
const waFile = home => path.join(home, 'whatsapp', 'state.json');
const waState = home => { try { return JSON.parse(fs.readFileSync(waFile(home), 'utf8')) || {}; } catch { return {}; } };
export function fromWhatsApp(home, now = Date.now()) {
  const s = waState(home);
  return !!(s.paired && s.lastIn && now - s.lastIn < WA_WINDOW_MS && !(s.lastLocal > s.lastIn));
}
// מה ש-Claude Code מכניס לשיחה לבד (משימה ברקע שהסתיימה, התראה) - לא הקלדה של בעל העסק במחשב
export const typedPrompt = p => { const t = String(p ?? '').trimStart(); return !!t && !t.startsWith('<') && !t.startsWith('[SYSTEM') && !t.includes('<task-notification>'); };
export function markLocal(prompt, home) {
  if (!typedPrompt(prompt) || !fs.existsSync(waFile(home))) return false; // וואטסאפ לא חובר - אין מה לרשום
  fs.writeFileSync(waFile(home), JSON.stringify({ ...waState(home), lastLocal: Date.now() }, null, 2));
  return true;
}
export const WA_DENY = 'הבקשה הגיעה מהווטסאפ, ופעולה שמוציאה כסף או מפרסמת מאשרים רק במחשב - לכן היא לא בוצעה. ספר לו בווטסאפ שהכל מוכן, ושכדי שזה יעלה הוא כותב "מאשר" במחשב.';

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const input = JSON.parse(fs.readFileSync(0, 'utf8') || '{}');
    if (input.hook_event_name === 'UserPromptSubmit') {
      const { HOME } = await import(new URL('../engine/lib/env.mjs', import.meta.url));
      markLocal(input.prompt, HOME);
      process.exit(0);
    }
    const isTool = String(input.tool_name || '').startsWith('mcp__');
    if (input.tool_name !== 'Bash' && !isTool) process.exit(0);
    const { HOME } = await import(new URL('../engine/lib/env.mjs', import.meta.url));
    const d = isTool ? decideTool(input.tool_name, input.tool_input, input.cwd || process.cwd(), HOME)
      : decide(input.tool_input?.command || '', input.cwd || process.cwd(), HOME);
    if (d?.decision === 'ask' && fromWhatsApp(HOME)) say('deny', WA_DENY);
    if (d) say(d.decision, d.reason);
  } catch { /* השומר לא חוסם עבודה בגלל תקלה של עצמו */ }
  process.exit(0);
}
