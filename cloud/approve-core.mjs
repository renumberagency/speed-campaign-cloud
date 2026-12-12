// אישור מהטלפון לפעולה חיה בענן - מה שמשותף לשומר (guard.mjs) ולפקודת האישור (approve.mjs).
// כל פעולה מזוהה בגיבוב של הפעולה עצמה (הפקודה, או שם הכלי והפרמטרים). השרת חותם על הגיבוב רק אחרי
// שבעל העסק אישר מהטלפון המחובר (כפתור או "אשר"), והשומר בודק את החתימה עם המפתח הציבורי של המכונה.
// כך אישור לפעולה אחת לא פותח פעולה אחרת, ואי אפשר לזייף אישור מתוך הענן.
import fs from 'node:fs';
import path from 'node:path';
import { createHash, createPublicKey, verify } from 'node:crypto';

export const DIR = '/tmp/cm-approve';
export const OK_TTL = 15 * 60e3; // אישור לפעולה אחת: תקף רבע שעה מרגע שאישר
export const META_TTL = 30 * 60e3; // אישור להקמה במטא: חצי שעה להקים ולהדליק
const PUB = createPublicKey('-----BEGIN PUBLIC KEY-----\nMCowBQYDK2VwAyEAXWx3YJ50AdP3s7lvae3iKFfXDZ0CE/A6R50A/JULFgE=\n-----END PUBLIC KEY-----\n');

export const canon = v => Array.isArray(v) ? '[' + v.map(canon).join(',') + ']'
  : v && typeof v === 'object' ? '{' + Object.keys(v).sort().filter(k => v[k] !== undefined).map(k => JSON.stringify(k) + ':' + canon(v[k])).join(',') + '}'
  : JSON.stringify(v ?? null);
export const sha = s => createHash('sha256').update(String(s)).digest('hex');
export const actionOf = (tool, input) => tool === 'Bash' ? { kind: 'bash', command: String(input?.command || '').trim() } : { kind: 'mcp', tool: String(tool), input: input ?? {} };
export const hashOf = a => sha(canon(a));
export const HASH = /^[a-f0-9]{64}$/;

export function licenseKey(D) {
  try { return ((/^LICENSE_KEY=(.*)$/m.exec(fs.readFileSync(path.join(D, '.env'), 'utf8')) || [])[1] || '').trim(); } catch { return ''; }
}

// אישור חתום מהשרת: לגיבוב הזה, למנוי הזה, טרי
export function verifyToken(tok, { key, hash, ttl }) {
  try {
    const [body, sig] = String(tok || '').trim().split('.');
    if (!body || !sig || !verify(null, Buffer.from('wa1.' + body), PUB, Buffer.from(sig, 'base64url'))) return null;
    const p = JSON.parse(Buffer.from(body, 'base64url').toString());
    if (!p.cloud || p.device !== 'cloud' || p.hash !== hash || !key || p.key !== key) return null;
    if (!(Date.now() - p.at < ttl && p.at <= Date.now() + 60e3)) return null;
    return p;
  } catch { return null; }
}

// ---------- מטא: אישור אחד להקמה ולהדלקה, עד תקציב ----------
export const isFacebook = (server, tool) => /facebook/i.test(server) || (/^ads_/.test(tool) && !/tiktok/i.test(server));
export const FB_READ = /^(ads_(get_|insights_|library_search$|account_get_)|offer_report$)|_(get|read|list)(_|$)|_list_|check_eligibility$|_preview_/;
export const FB_DELETE = /delete/;
const DAILY = /^(daily_budget|daily_spend_cap|daily_min_spend_target|daily_spend_cap_amount)$/i;
const TOTAL = /^(lifetime_budget|spend_cap|lifetime_spend_cap|lifetime_min_spend_target|amount_spent_cap)$/i;
// כל שדה תקציב בפרמטרים (גם עמוק), בשקלים - כמו שמזינים ב-MCP של פייסבוק
export function budgets(input) {
  const out = [];
  const walk = (v, depth = 0) => {
    if (!v || typeof v !== 'object' || depth > 8) return;
    for (const [k, x] of Object.entries(v)) {
      const n = typeof x === 'number' ? x : typeof x === 'string' && /^\d+(\.\d+)?$/.test(x.trim()) ? Number(x) : NaN;
      if (DAILY.test(k) && Number.isFinite(n)) out.push({ field: k, kind: 'daily', value: n });
      else if (TOTAL.test(k) && Number.isFinite(n)) out.push({ field: k, kind: 'total', value: n });
      else if (typeof x === 'object') walk(x, depth + 1);
    }
  };
  walk(input);
  return out;
}

export function metaWindow(D) {
  try {
    const w = JSON.parse(fs.readFileSync(path.join(DIR, 'meta.json'), 'utf8'));
    const p = verifyToken(w.token, { key: licenseKey(D), hash: hashOf(w.descriptor), ttl: META_TTL });
    return p ? { ...w.descriptor, approvedAt: p.at } : null;
  } catch { return null; }
}

// ---------- תיאור הפעולה לבעל העסק (נבנה מהפעולה עצמה, לא ממה ש-Claude כתב) ----------
const ENGINE = { campaign: 'קמפיין במטא', gcampaign: 'קמפיין בגוגל', social: 'פרסום פוסט', channels: 'פרסום ברשתות', landing: 'פרסום דף נחיתה לאוויר', calendar: 'תזמון פוסטים', manychat: "שינוי במאני צ'אט" };
const SERVERS = [[/gmail/i, "ג'ימייל"], [/calendar/i, 'יומן'], [/drive/i, 'דרייב'], [/canva/i, 'קנבה'], [/metricool/i, 'מטריקול (פרסום ברשתות)'], [/tiktok/i, 'טיקטוק'], [/zoom/i, 'זום'], [/gamma/i, 'גאמה'], [/vimeo/i, 'וימאו'], [/facebook/i, 'מטא']];
const FIELDS = /^(to|cc|bcc|subject|name|title|summary|status|daily_budget|lifetime_budget|budget|attendees|invitees|start|start_time|text|message|caption|body|content|email|emails)$/i;
const short = (v, n = 120) => { const s = typeof v === 'string' ? v : JSON.stringify(v); return s.length > n ? s.slice(0, n) + '…' : s; };
export function describe(a) {
  if (a.kind === 'bash') {
    const m = /engine[\\/]+([\w-]+)\.mjs/i.exec(a.command);
    const label = m && ENGINE[m[1].toLowerCase()];
    return `${label ? label + ' - ' : ''}${short(a.command, 260)}`;
  }
  const mm = /^mcp__(.+?)__(.+)$/.exec(a.tool) || [, '', a.tool];
  const label = (SERVERS.find(([r]) => r.test(mm[1])) || [, mm[1]])[1];
  const f = [];
  const walk = (v, depth = 0) => { if (!v || typeof v !== 'object' || depth > 3) return; for (const [k, x] of Object.entries(v)) { if (f.length >= 6) return; if (FIELDS.test(k) && x !== '' && x != null) f.push(`${k}: ${short(x)}`); else if (typeof x === 'object') walk(x, depth + 1); } };
  walk(a.input);
  return `${label}: ${mm[2]}${f.length ? ' (' + f.join(' · ') + ')' : ''}`;
}
