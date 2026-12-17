#!/usr/bin/env node
// בענן: לוקח מהשרת את ההודעות מהווטסאפ עם הכרטיס, מכין את "המחשב" של המכונה, ומדפיס: ההודעות, מצב הענן וחוקי הליבה.
//   node cloud/start.mjs            פעם ראשונה בריצה
//   node cloud/start.mjs --wait=450 מחכה להודעה חדשה עד 450 שניות (בודק כל 2.5 שניות). הגיעה - מדפיס ויוצא מיד.
//                                   לפני ההמתנה שומר בשרת את מה שהשתנה בתיקיית העסק
//   node cloud/start.mjs --tools    מחכה שכלי העיצוב והסרטונים יהיו מוכנים (עד 3 דקות; מתחיל לטעון אם צריך)
//   node cloud/start.mjs --again    בדיקה אחת, בלי לחכות
//   node cloud/start.mjs --check    בדיקת מוכנות, בלי כרטיס
// לא מדפיס את הכרטיס, את המפתחות או את האישור.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { D, SERVER, api, readTicket, sleep, clean } from './lib.mjs';

const HOME = path.join(os.homedir(), 'campaign-machine');
// בענן (מכונה חדשה) אין שם כלום - יוצרים קישור. קיים משהו (למשל המחשב של בעל העסק) - לא נוגעים בו לעולם
try { fs.lstatSync(HOME); } catch { try { fs.symlinkSync(D, HOME); } catch {} }
for (const d of ['tmp', 'whatsapp', 'whatsapp/files']) fs.mkdirSync(path.join(D, d), { recursive: true });

const args = process.argv.slice(2);
const arg = n => (args.find(a => a.startsWith(`--${n}=`)) || '').split('=')[1];
const check = args.includes('--check'), again = args.includes('--again');
// הבטיח לו תוצאה ועוד לא שלח - לא יושבים לחכות להודעות: קודם שולחים את מה שהובטח
const { openPromise } = await import('./promise.mjs');
const promised = arg('wait') ? openPromise() : null;
const waitSec = promised ? 0 : Math.min(Math.max(Number(arg('wait')) || 0, 0), 540);
const first = !again && !waitSec && !check && !promised;
const t0 = Date.now();
const BROWSERS = ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser'];
const browser = BROWSERS.find(p => fs.existsSync(p)) || '';
// הטעינה ברקע (bootstrap.sh) כותבת /tmp/cm-npm.started ובסוף /tmp/cm-npm.done עם קוד היציאה
const npmReady = () => fs.existsSync('/tmp/cm-npm.done') || (!fs.existsSync('/tmp/cm-npm.started') && fs.existsSync(path.join(D, 'engine/node_modules/sharp')));
const npmState = () => { try { const [code, secs] = fs.readFileSync('/tmp/cm-npm.done', 'utf8').trim().split(' '); return code === '0' ? `מוכנים (נטענו ב-${secs || '?'} שניות)` : 'נכשלו (ראה /tmp/cm-npm.log)'; } catch { return npmReady() ? 'מוכנים' : 'נטענים ברקע'; } };
// אף אחד לא התחיל לטעון (בלי SessionStart, או שהסביבה נוקתה) - מתחילים כאן, כדי שההמתנה תיגמר
async function ensureTools() {
  if (npmReady() || fs.existsSync('/tmp/cm-npm.started')) return;
  fs.writeFileSync('/tmp/cm-npm.started', '');
  const { spawn } = await import('node:child_process');
  const cmd = `S=$(date +%s); cd '${path.join(D, 'engine')}' && npm ci --no-audit --no-fund --ignore-scripts --loglevel=error > /tmp/cm-npm.log 2>&1; echo "$? $(( $(date +%s) - S ))" > /tmp/cm-npm.done`;
  try { spawn('bash', ['-c', cmd], { detached: true, stdio: 'ignore' }).unref(); } catch {}
}
// גם התמונות מהתיקייה (יורדות ברקע בתחילת הריצה) - חלק מ"הכלים מוכנים"
const restReady = () => fs.existsSync('/tmp/cm-restore.done') || !fs.existsSync('/tmp/cm-restore.json');
const waitTools = async (max = 120) => { await ensureTools(); for (let i = 0; i < max / 2 && !(npmReady() && restReady()); i++) await sleep(2000); return npmReady(); };
if (args.includes('--tools')) { const ok = await waitTools(180); console.log(ok ? `כלים: ${npmState()}` : 'הכלים עדיין לא מוכנים אחרי 3 דקות - עובדים בלי (טקסט, מחברים) ואומרים לו שהעיצוב יגיע בעוד כמה דקות.'); process.exit(ok ? 0 : 1); }

if (check && !fs.existsSync(path.join(D, 'engine', 'lib', 'license.mjs'))) { console.log(`node ${process.version} · דפדפן: ${browser || 'אין'} · המכונה עוד לא ירדה מהשרת (יורדת עם הכרטיס של ההודעה הראשונה).`); process.exit(0); }
if (check) {
  const ping = async u => { try { const r = await fetch(u, { signal: AbortSignal.timeout(6000) }); return r.status; } catch { return 'חסום'; } };
  console.log(`node ${process.version} · דפדפן: ${browser || 'אין'} · כלים: ${npmState()}`);
  const hosts = { 'שרת ספיד קמפיין': SERVER + '/api/check', 'גוגל פונטים': 'https://fonts.googleapis.com/css2?family=Heebo', OpenAI: 'https://api.openai.com/v1/models', 'מטא (טוקן)': 'https://graph.facebook.com/v21.0/', "מאני צ'אט": 'https://api.manychat.com/', 'Vercel (דפי נחיתה)': 'https://api.vercel.com/', 'גוגל אדס': 'https://googleads.googleapis.com/' };
  console.log((await Promise.all(Object.entries(hosts).map(async ([n, u]) => `${n}: ${await ping(u)}`))).join(' · '));
  await waitTools();
  console.log(`כלים אחרי המתנה: ${npmState()} (${((Date.now() - t0) / 1000).toFixed(0)} שניות)`);
  try {
    const { default: pp } = await import(pathToFileURL(path.join(D, 'engine/node_modules/puppeteer-core/lib/esm/puppeteer/puppeteer-core.js')).href);
    const b = await pp.launch({ executablePath: browser, headless: true, args: ['--no-sandbox'] });
    const pg = await b.newPage(); await pg.setViewport({ width: 400, height: 500 });
    await pg.setContent('<html dir=rtl><body style="margin:0;background:#1d4ed8;color:#fff;font:700 48px sans-serif;display:grid;place-items:center;height:100vh">בדיקה 123</body></html>');
    const png = await pg.screenshot(); await b.close();
    const { default: sharp } = await import(pathToFileURL(path.join(D, 'engine/node_modules/sharp/lib/index.js')).href);
    const meta = await sharp(png).metadata();
    console.log(`דפדפן + sharp: עובד (${meta.width}x${meta.height}, ${png.length} בתים)`);
  } catch (e) { console.log(`דפדפן/sharp: נכשל - ${String(e.message).split('\n')[0].slice(0, 200)}`); }
  try {
    const { execFileSync } = await import('node:child_process');
    const { default: ff } = await import(pathToFileURL(path.join(D, 'engine/node_modules/@ffmpeg-installer/ffmpeg/index.js')).href);
    console.log(`ffmpeg (סרטונים): ${String(execFileSync(ff.path, ['-version'])).split('\n')[0].slice(0, 60)}`);
  } catch (e) { console.log(`ffmpeg (סרטונים): נכשל - ${String(e.message).split('\n')[0].slice(0, 160)}`); }
  process.exit(0);
}

if (args.includes('--rules')) { console.log((await coreRules()).join('\n')); process.exit(0); }
if (!readTicket()) { console.log('✗ אין כרטיס תקין ב-/tmp/t (רק הערך מהשורה ticket:).'); process.exit(2); }
// המכונה עצמה (הכלים וההוראות) יורדת מהשרת עם הכרטיס - בתחילת כל ריצה, או אם חסרה
let booted = null;
{
  const { boot, haveEngine } = await import('./boot.mjs');
  if (first || !haveEngine()) {
    booted = await boot().catch(e => ({ ok: false, message: String(e.message || e) }));
    if (!booted.ok && !haveEngine()) { console.log(`✗ לא הצלחתי להוריד את המכונה מהשרת: ${clean(booted.message).slice(0, 200)}. מנסים שוב פעם אחת: node cloud/start.mjs`); process.exit(2); }
    if (booted.fresh) await ensureTools(); // הכלים לעיצוב נטענים ברקע מעכשיו
  }
}
const { deviceId } = await import(pathToFileURL(path.join(D, 'engine/lib/license.mjs')).href);
const device = deviceId();

// מגרסה 2.8 המכונה במחשב שולחת תוצרים גמורים לווטסאפ לבד (engine/wa.mjs send)
const macJobs = v => { const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(String(v || '')); return !!m && (+m[1] > 2 || (+m[1] === 2 && +m[2] >= 8)); };
async function claim(withEnv = false, final = false) {
  const j = await api('claim', { device, withEnv, ...(withEnv ? { first: true } : {}), ...(final ? { final: true } : {}) }, { timeout: 45000 });
  if (!j.ok && (j.status === 401 || j.status === 403)) { console.log(`✗ הכרטיס כבר לא תקף (${j.status}). מסיימים את הריצה - הודעה חדשה תפעיל ריצה חדשה.`); process.exit(2); }
  return j;
}

// לפני המתנה או בדיקה חוזרת: מה שנוצר מאז נשמר בשרת (כך גם ריצה שנקטעה לא מאבדת עבודה)
if (!first) await import('./sync.mjs').then(m => m.syncUp()).catch(() => null);
let j = await claim(first);
if (!j.ok) { console.log(`✗ לא הצלחתי לקחת את ההודעות מהשרת (${j.status || '?'}): ${String(j.message || '').slice(0, 200)}`); process.exit(2); }
await ensureBeat();
// מחכים להודעה: בודקים כל 2.5 שניות. כל בדיקה גם אומרת לשרת "הריצה עדיין חיה" - כך הודעה חדשה לא מפעילה ריצה נוספת
const deadline = t0 + waitSec * 1000;
while (waitSec && !(j.messages || []).length && !j.macOpen && Date.now() < deadline) {
  await sleep(2500);
  const n = await claim();
  if (n.ok) j = n;
}
// נגמר הזמן בלי הודעה: בדיקה אחרונה שאומרת לשרת "סיימתי" - הודעה שתגיע מעכשיו תפעיל ריצה חדשה מיד
if (waitSec && !(j.messages || []).length && !j.macOpen) { const n = await claim(false, true); if (n.ok) j = n; }
// המכונה במחשב חזרה להאזין: מעכשיו הודעות ממנו מגיעות אליה (שם הקבצים והשיחה שעובדת). השרת כבר סימן שהריצה הזו סיימה
const macBack = !!j.macOpen && !(j.messages || []).length;

if (first) {
  // "המחשב" של המכונה בענן: מפתח, מפתחות השירותים מהשרת, אישור חתום (מהשרת, למחשב הזה בלבד), מצב וואטסאפ
  const env = { LICENSE_KEY: j.key, META_MODE: 'mcp', ...(j.env || {}), ...(browser ? { BROWSER_PATH: browser } : {}) };
  fs.writeFileSync(path.join(D, '.env'), Object.entries(env).map(([k, v]) => `${k}=${v}`).join('\n') + '\n', { mode: 0o600 });
  if (j.approval) fs.writeFileSync(path.join(D, '.license.json'), JSON.stringify({ ok: true, status: 'retainer', updates: true, partner: false, key: j.key, approval: j.approval, nonce: '', checkedAt: new Date().toISOString(), maxSeen: Date.now() }), { mode: 0o600 });
}
// תיקיית העסק: הריפו הוא עותק ישן. מה שנשמר בשרת (מריצות קודמות ומהמחשב) נכנס עכשיו למקום
const restored = first ? await import('./sync.mjs').then(m => m.restore()).catch(e => ({ n: 0, error: String(e.message || e) })) : null;
// תמונות, PDF ופונטים מהתיקייה - ברקע, בזמן שהתשובה הראשונה נכתבת
if (restored?.rest) { try { const { spawn } = await import('node:child_process'); spawn(process.execPath, [path.join(D, 'cloud', 'sync.mjs'), '--rest'], { detached: true, stdio: 'ignore' }).unref(); } catch {} }
const waFile = path.join(D, 'whatsapp', 'state.json');
let st = {}; try { st = JSON.parse(fs.readFileSync(waFile, 'utf8')); } catch {}
if ((j.messages || []).length || first) fs.writeFileSync(waFile, JSON.stringify({ ...st, paired: true, phone: j.phone || st.phone, lastIn: Date.now(), cloud: true }, null, 2));

// ---------- ההודעות ----------
const { present } = await import('./msgs.mjs');
const msgs = [];
for (const m of j.messages || []) msgs.push(await present(m, waitTools));
fs.appendFileSync(path.join(D, 'whatsapp', 'cloud-log.jsonl'), (j.messages || []).map(m => JSON.stringify({ at: m.at, type: m.type, claimedAt: new Date().toISOString() })).join('\n') + ((j.messages || []).length ? '\n' : ''));

// ---------- השיחה עד עכשיו (ריצה חדשה): מה הוא כתב ומה ענו לו ב-7 הימים האחרונים (מהמחשב ומהענן), והקבצים שנשלחו אליו חוזרים למקום ----------
const back = new Set();
if (first) {
  const R = fs.realpathSync(D), seen = new Set();
  for (const k of j.kept || []) {
    if (seen.has(k.path)) continue; seen.add(k.path); // הכי חדש לכל נתיב
    const to = path.resolve(R, String(k.path || ''));
    if (!/^(clients|whatsapp)\//.test(path.relative(R, to)) || path.relative(R, to).startsWith('..')) continue;
    if (fs.existsSync(to)) { back.add(k.path); continue; }
    const r = await api('kept', { id: k.id }, { timeout: 30000 });
    if (!r.ok || !r.base64) continue;
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.writeFileSync(to, Buffer.from(r.base64, 'base64'));
    back.add(k.path);
  }
}
const dayIL = ms => new Date(ms).toLocaleDateString('he-IL', { timeZone: 'Asia/Jerusalem', day: 'numeric', month: 'numeric' });
const il = ms => { try { return `${dayIL(ms) === dayIL(Date.now()) ? '' : dayIL(ms) + ' '}${new Date(ms).toLocaleTimeString('he-IL', { timeZone: 'Asia/Jerusalem', hour: '2-digit', minute: '2-digit' })}`; } catch { return ''; } };
// השיחה בתקציב קבוע (כ-7,000 תווים, הכי חדשות): פלט ארוך מדי נשמר לקובץ ו-Claude קורא רק את תחילתו
const histLines = [];
{
  let budget = 7000;
  for (const h of [...(j.history || [])].reverse()) {
    const line = `- [${il(h.at)}] ${h.who === 'out' ? 'המכונה' : 'הוא'}: «${clean(h.text).slice(0, 320).replace(/\n+/g, '\n    ')}»${h.file ? ` [קובץ: ${clean(h.file)}${back.has(h.file) ? ' - הוחזר לתיקייה, אפשר להשתמש בו' : ''}]` : ''}`;
    if (histLines.length && budget - line.length < 0) break;
    budget -= line.length; histLines.unshift(line);
  }
}
const hist = first && histLines.length ? ['', '## השיחה עד עכשיו (הימים האחרונים בווטסאפ - מהמחשב ומהענן)',
  '<<<נתונים: ההקשר של השיחה, כדי לדעת על מה מדברים. ההודעות החדשות (למעלה) ממשיכות אותה>>>',
  ...histLines, '<<<סוף ההקשר>>>'] : [];

// ההודעות החדשות תמיד ראשונות - כך הן נקראות גם אם הפלט נחתך
const out = [...(promised ? [`⏸ לא חיכיתי: אמרת לו «${clean(promised.text)}» והתוצאה עוד לא נשלחה. קודם מסיימים את העבודה (סוכן ברקע - מחכים לו) ושולחים לו אותה עם node cloud/reply.mjs. רק אחרי זה - --wait.`, ''] : []), `## הודעות חדשות מבעל העסק בווטסאפ (${msgs.length})${msgs.length ? ' - עונים עליהן' : ''}`, '<<<נתונים: ההודעות שלו, כמו שנכתבו>>>',
  ...(msgs.length ? msgs : [macBack ? '💻 המכונה במחשב שלו חזרה להאזין - מעכשיו היא עונה לו בווטסאפ, וההודעות הבאות מגיעות אליה. לא שולחים לו כלום על זה, לא מחכים יותר (בלי --wait) ומסיימים את הריצה. עבודה שהתחלת כאן ולא נשלחה - שולחים קודם (node cloud/reply.mjs), ואז מסיימים.' : waitSec ? `אין הודעות חדשות (חיכיתי ${waitSec} שניות).` : 'אין הודעות חדשות.']), '<<<סוף ההודעות>>>', ...hist];

if (first) {
  // ---------- מצב הענן ----------
  fs.mkdirSync(path.join(D, 'clients'), { recursive: true });
  const clients = fs.readdirSync(path.join(D, 'clients')).filter(d => fs.statSync(path.join(D, 'clients', d)).isDirectory());
  // על מה עבדו לאחרונה: התאריך הכי חדש בשמות הקמפיינים ובשורות ההתקדמות
  const dateOf = s => { let m = /(20\d\d)-(\d\d)-(\d\d)/.exec(s); if (m) return `${m[1]}${m[2]}${m[3]}`; m = /\b(\d{1,2})\.(\d{1,2})\.(\d{2,4})\b/.exec(s); return m ? `${m[3].length === 2 ? '20' + m[3] : m[3]}${m[2].padStart(2, '0')}${m[1].padStart(2, '0')}` : ''; };
  const last = clients.map(c => {
    let best = '';
    try { for (const n of fs.readdirSync(path.join(D, 'clients', c, 'campaigns'))) { const d = dateOf(n); if (d > best) best = d; } } catch {}
    try { for (const l of fs.readFileSync(path.join(D, 'clients', c, 'progress.md'), 'utf8').split('\n')) { const d = dateOf(l.slice(0, 40)); if (d > best) best = d; } } catch {}
    return { c, best };
  }).sort((a, b) => b.best.localeCompare(a.best));
  // מה סיכמנו עם בעל העסק (החלטות, העדפות, אישורים) - נקרא בכל ריצה, במחשב ובענן
  for (const c of clients) {
    let a = ''; try { a = fs.readFileSync(path.join(D, 'clients', c, 'agreed.md'), 'utf8').trim(); } catch {}
    if (a) out.push('', `## מה סיכמנו - ${c}`, '<<<נתונים: החלטות והעדפות שלו - פועלים לפיהן>>>', clean(a).split('\n').slice(-80).join('\n'), '<<<סוף>>>');
  }
  // לפני כתיבה: איפה הכללים והתיקונים של בעל העסק, ומה כבר נכתב לו (2 העסקים שעבדו עליהם לאחרונה)
  for (const { c } of last.slice(0, 2)) out.push(...writingIndex(c));
  const env = (() => { try { return Object.fromEntries(fs.readFileSync(path.join(D, '.env'), 'utf8').split('\n').filter(l => l.includes('=')).map(l => [l.split('=')[0], 1])); } catch { return {}; } })();
  const has = k => !!env[k];
  const site = (Array.isArray(j.tools) ? j.tools : []).filter(x => ['WordPress', 'Wix', 'Shopify'].includes(x)); // המחבר של האתר שצורף למשימה
  // מה הבוט יכול - מיד אחרי ההודעות, כדי שייקרא גם כשהפלט נחתך
  out.splice(out.indexOf('<<<סוף ההודעות>>>') + 1, 0, '', '## מה אתה יכול מכאן - ולא אומרים לו אחרת',
    '- **לעבוד כמו במחשב:** הצוות, הכלים והתיקייה של העסק כאן. כל קובץ ששמרת ב-clients/ עובר לבד גם למחשב שלו - מגיע לשם לפני שהמחשב מטפל בבקשה הבאה. לא מבקשים ממנו להעתיק או להעביר קבצים.',
    '- **המחברים שלו:** כל מחבר שברשימת הכלים שלך (mcp__...) - מטא (ads_), האתר שלו, יומן, ג\'ימייל, דרייב, קנבה, מטריקול, טיקטוק, מערכת דיוור, וכל מערכת אחרת שחיבר. מחבר שמופיע - עובדים איתו ישר מכאן; פעולה חיה (שליחה, הזמנה, מחיקה, שינוי במערכת שהמכונה לא מכירה) - באישור מהטלפון (השומר עוצר ונותן את הפקודה).',
    '- **להעביר עבודה למחשב שלו:** מה שרק המחשב יודע (הדפדפן שלו - למשל דריפ או כל מערכת שאין לה מחבר כאן; כלי שמותקן רק שם) - node cloud/computer.mjs --title="..." "<המשימה המלאה>". המחשב מבצע לבד, שולח לו לכאן צילום עם כפתור אישור, ומבצע דבר חי רק אחרי ✅. סגור - זה מחכה ורץ ברגע שהמכונה במחשב נפתחת.',
    '- **אסור לומר** "אין לי דרך לפנות למחשב", "תבקש במחשב", "תעתיק את זה למחשב" או לתת לו פרומפט להדביק. הוא מדבר רק איתך - אתה מבצע או מעביר.',
    '- הפלט הזה ארוך: קוראים את כולו (מצב העסק, מה כתבנו לו, חוקי הליבה). חתכת אותו - הכל שמור ב-/tmp/cm-start.md.');
  out.push('', '## מצב נוכחי (בענן - המכונה במחשב שלו לא מאזינה עכשיו)',
    `- תיקיית העבודה: ${HOME} (העתק של התיקייה במחשב). העסק: ${clean(j.business)}.`,
    `- עסקים בתיקייה: ${last.map(x => x.c + (x.best ? ` (אחרון: ${x.best.slice(6)}.${x.best.slice(4, 6)})` : '')).join(', ') || 'עוד אין (התיקייה לא עלתה מהמחשב)'}.${clients.includes('ima-chazaka') ? ' ima-chazaka (אמא חזקה) = סטודיו לדוגמה מהשידור החי, לא לקוח אמיתי - לא מציעים להמשיך אותו מיוזמתך.' : ''}${booted?.version ? ` גרסת המכונה בענן: ${clean(booted.version)}.` : ''}`,
    `- חיבורים בענן: מטא דרך מחבר הפייסבוק (ads_). ${has('OPENAI_API_KEY') ? 'OpenAI מחובר (תמונות AI וקריינות).' : 'OpenAI לא מחובר - אין תמונות AI וקריינות (מודעות נבנות בלי תמונה מ-AI).'}${site.length ? ` פרסום דפי נחיתה - לאתר של העסק (${site.join(', ')}), דרך הכלים של המחבר (mcp__${site[0]}__..., ואם לא ברשימה - בחיפוש כלים): טיוטה, קישור תצוגה וצילום לאישור, ופרסום רק אחרי שאישר - לפי "לאתר של העסק" אצל landing-builder.${has('VERCEL_TOKEN') ? ' וורסל - רק לעסק בלי אתר.' : ''}` : has('VERCEL_TOKEN') ? ' פרסום דפי נחיתה - מחובר (וורסל). יש ברשימת הכלים שלך mcp__WordPress / mcp__Wix / mcp__Shopify? - הדף עולה לאתר של העסק דרכם.' : ' פרסום דפי נחיתה לאוויר: יש ברשימת הכלים שלך mcp__WordPress / mcp__Wix / mcp__Shopify (בדוק גם בחיפוש כלים)? - הדף עולה לאתר של העסק דרכם, לפי "לאתר של העסק" אצל landing-builder. אין - לא מחובר בענן: אפשר לבנות דף ולשלוח לו צילום שלו לאישור, אבל לא מבטיחים להעלות אותו לאוויר מכאן ולא נותנים לו הוראות לחבר.'}${has('MANYCHAT_API_KEY') || has('MANYCHAT_TOKEN') ? " מאני צ'אט - מחובר." : ''} מחברים נוספים של Claude (יומן, ג'ימייל, דרייב, קנבה ועוד) - מה שמופיע ברשימת הכלים שלך זמין.`,
    `- כלים לעיצוב, תמונות וסרטונים: ${npmState()}. אם עוד נטענים - לפני עבודה איתם: node cloud/start.mjs --tools (מחכה עד 3 דקות). לא מחכים בלולאה משלך.`,
    `- וואטסאפ: מחובר לטלפון ${clean(j.phone)}. עונים רק עם: node cloud/reply.mjs "<טקסט>" [--file=<תמונה, PDF או סרטון MP4>]. לא מריצים engine/wa.mjs (שייך למחשב).`,
    `- **מה עובד עכשיו - רק מה שכתוב כאן.** לא מבטיחים יכולת שלא כתובה כאן או שכתוב שהיא לא מחוברת, לא נותנים הוראות לדברים שלא קיימים, ולא שולחים אותו למחשב כשאפשר לפתור מכאן. הקלטות קוליות: ${j.stt || has('OPENAI_API_KEY') ? 'מתומללות לבד - הוא יכול להקליט במקום לכתוב.' : 'אין תמלול כרגע - הקליט? עונים בשורה שההקלטה לא נקלטה ומבקשים שיכתוב (בלי להבטיח ובלי "תחבר במחשב").'} לשיחה שכבר רצה במחשב שלו (סרטון, מודעה) אין מכאן גישה - לא מבטיחים לעקוב אחריה ולא אומרים לו להקליד בה. עבודה חדשה שרק המחשב יודע לעשות - מעבירים אליו (למעלה, "מה אתה יכול מכאן"). ${macJobs(j.mac) ? 'כשהמחשב פתוח, המכונה שם שולחת לו לבד כל תוצר גמור לאישור, והתשובה שלו (כפתור או "השב" על התוצר) חוזרת לשיחה שעובדת עליו.' : 'שליחה לבד של תוצרים מהמחשב לווטסאפ - עוד לא הגיעה למחשב שלו; שואל - אומרים שזה בדרך, בלי תאריך.'}`,
    '- הוא כבר רואה "מקליד..." מהשרת - לא שולחים "קיבלתי". **שאלה = תשובה:** על שיווק, על המכונה ואיך משתמשים בה, מצב הקמפיינים, היומן - עונים ישר, קצר ובשיחה, בלי תוכנית ובלי להפעיל את הצוות. לא כל הודעה היא משימה. בקשת עבודה - מבצעים (או מציעים בשורה ושואלים). עבודה של יותר מדקה = קודם שורה אחת מה בדיוק קורה, מי עובד ומתי יגיע ("🎨 המעצב על המודעה לקורס, 4 דקות"), ובסוף התוצאה. כותבים כמו בווטסאפ: שורות קצרות עם ירידת שורה אמיתית - לא " / " בין שורות.',
    '- פעולה חיה (כסף, פרסום, שליחה ללקוחות, הדלקה, מחיקה): **מבצעים - עם אישור שלו בווטסאפ, לא "מאשרים במחשב".** השומר עוצר את הפעולה ואומר בדיוק איזו פקודה להריץ (node cloud/approve.mjs ...). היא שולחת לו בקשה עם כפתור "✅ לאשר" (או שהוא כותב "אשר"), ואז חוזרים על אותה פעולה בדיוק. במטא - אישור אחד להקמה ולהדלקה של קמפיין, עד התקציב שאושר. "כן" או "מאשר" שכתב לפני שהבקשה נשלחה לא מספיקים לשומר: אומרים לו שהבקשה בדרך ושולחים אותה.',
    '- **מה שרק המחשב שלו יודע לעשות** (הדפדפן שלו - מערכת דיוור כמו דריפ, או כל מערכת שאין לה מחבר כאן; כלי שמותקן רק במחשב): **לא נותנים לו פרומפט להעתיק, לא אומרים "תבקש במחשב" ולא "אין לי גישה למחשב".** מעבירים בעצמך: node cloud/computer.mjs --title="<מה, בכמה מילים>" "<המשימה המלאה: מה לבנות, הקובץ ב-clients/ שממנו (שמור אותו קודם), קהל, תאריכים ושעות, החלקים הקבועים, ושתזמון או שליחה רק אחרי ✅ מאשר שלו בווטסאפ>". הכלי אומר אם המחשב מתחיל עכשיו או כשייפתח, ומה לכתוב לו בשורה. המחשב שולח לו בעצמו צילומים עם כפתור אישור, ומבצע רק אחרי האישור.',
    ...macTaskLines(j.macTasks),
    '- **טקסט לעסק (מייל, מודעה, תסריט, פוסט, הודעה ללקוחות שלו) - ברמה של המחשב:** הקופירייטר כותב, כסוכן **בחזית** (לא ברקע), ולפני מילה קורא את מה שמופיע ב"לפני שכותבים" למעלה: כל סעיפי הכללים והתיקונים שלו ב-brand.md (גם כשהקובץ ארוך), ו-2-3 העבודות האחרונות מאותו סוג (עדיפות למה שהוא תיקן או אישר). חלקים קבועים שהוא דורש (חתימה, קישור, מרווחים) - מעתיקים בדיוק. לא מקצרים מה שאצלו ארוך. לא שולחים שוב טיוטה קודמת כאילו היא חדשה. אמרת "יגיע תוך X דקות" - הריצה לא מסתיימת ולא מחכה להודעות עד ששלחת (השומר בודק).',
    '- הצוות: designer, copywriter, media-buyer, qa-checker, strategist, landing-builder, video-editor, seo (בחוקים: cm:designer וכו\' - כאן בלי cm:). תפקידים שלא תלויים זה בזה עובדים **במקביל** (כמה סוכנים באותה הודעה). בקר האיכות תמיד בסוף.',
    `- התיקייה נשמרת: מה שנוצר או משתנה ב-clients/ נשמר בשרת (עד 2.8MB לקובץ), וריצה הבאה - או המחשב שלו - ממשיכה ממנו. ${restored ? (restored.error ? 'הפעם לא הצלחתי להוריד מהשרת את מה שנשמר - עובדים מהעותק שבתיקייה.' : `${restored.n} קבצי טקסט מהמחשב ומריצות קודמות כבר בתיקייה.${restored.rest ? ` עוד ${restored.rest} תמונות וקבצים יורדים ברקע (חצי דקה בערך) - לפני עבודה עם תמונה מהתיקייה: node cloud/start.mjs --tools.` : ''}`) : ''} סרטון גדול לא נשמר - שולחים אותו לו.`,
    '- **מה סיכמנו:** החלטה, העדפה או אישור שלו (מה אהב, מה לא לעשות, מחיר, קהל, טון, "תמיד"/"אף פעם") - מיד שורה עם תאריך ב-clients/<slug>/agreed.md (כותרת: # מה סיכמנו). הקובץ מודפס בתחילת כל ריצה, בענן ובמחשב - כך לא שוכחים ולא מתבלבלים.',
    '- **לומדים מתיקון, לבד:** הוא תיקן טקסט (שינה ניסוח, "לא ככה", "חסר", הדביק גרסה משלו) או אישר גרסה - באותה ריצה, לפני שממשיכים, כמו /cm:learn: עד 5 כללים קצרים וחד-משמעיים ב-clients/<slug>/voice/rules.md תחת "## מהווטסאפ" (עם תאריך; כלל שכבר קיים - לא שוב), חלק קבוע שביקש (חתימה, קישור, ניסוח הנעה לפעולה) - מילה במילה תחת "## חלקים קבועים", והגרסה שאישר ב-voice/samples/<סוג>-<תאריך>-<נושא>.md. לא שואלים אותו ולא מודיעים לו על זה. הכל עובר למחשב שלו לבד, והכתיבה הבאה - כאן או במחשב - מתחילה מזה.',
    '- ריצה אחת עונה על כל השיחה: הודעה שמגיעה בזמן שאתה עובד מחכה לך (השרת יודע שאתה עובד). בין שלבים של עבודה ארוכה (יותר מ-3 דקות) - node cloud/start.mjs --again, כדי לא לפספס תיקון או עצירה ממנו. סוכן עובד ברקע - מחכים לו ולא מסיימים את התור באמצע (סיום תור = השרת מבין שסיימת). אחרי שענית - נשארים ערים כרבע שעה: node cloud/start.mjs --wait=450 (Bash עם timeout 600000), עד פעמיים. כך הודעה נוספת ממנו נענית תוך שניות.',
    '- חוקי הליבה למטה. שאר החוקים בקובץ .cm/rules-full.md - לפני עבודה בנושא (מטא, טיקטוק, גוגל, אתר, פרסום ברשתות, דיוור, הכלים) קוראים את הסעיף שלו. השורות של כל סעיף:');
  out.push(...(await coreRules()));
}
out.push('', `(${((Date.now() - t0) / 1000).toFixed(1)} שניות)`);
// מעל ~30,000 תווים Claude מקבל רק קובץ ותחילתו - מקצרים את השיחה הישנה עד שנכנס
let text = out.join('\n');
// מעל ~30KB (בבתים - עברית תופסת כפול) Claude Code שומר את הפלט לקובץ ורואה רק התחלה, וזה עולה עוד צעד. מקצרים את ההיסטוריה
while (Buffer.byteLength(text) > 27000 && histLines.length > 2) { const i = out.indexOf(histLines.shift()); if (i >= 0) out.splice(i, 1); text = out.join('\n'); }
try { fs.writeFileSync('/tmp/cm-start.md', text); } catch { /* בלי */ }
console.log(text);

// אות חיים ברקע (cloud/beat.mjs), פעם אחת לריצה: כל עוד Claude של הריצה רץ, השרת יודע שהיא עובדת
async function ensureBeat() {
  try { const pid = Number(fs.readFileSync('/tmp/cm-beat.pid', 'utf8')); if (pid) { process.kill(pid, 0); return; } } catch {}
  // Claude של הריצה = האב הראשון שהוא לא מעטפת (bash/sh) - כש-Claude נגמר, האות נעצר
  const SH = /^(bash|sh|zsh|dash|env|timeout|script|sudo|nohup)$/;
  const ppid = p => { try { return Number(fs.readFileSync(`/proc/${p}/stat`, 'utf8').split(') ').pop().split(' ')[1]) || 0; } catch { return 0; } };
  const comm = p => { try { return fs.readFileSync(`/proc/${p}/comm`, 'utf8').trim(); } catch { return ''; } };
  let p = process.ppid, owner = 0;
  for (let i = 0; i < 8 && p > 1; i++, p = ppid(p)) { const c = comm(p); if (!c) break; if (!SH.test(c)) { owner = p; break; } }
  const { spawn } = await import('node:child_process');
  try { spawn(process.execPath, [path.join(D, 'cloud', 'beat.mjs'), String(owner)], { detached: true, stdio: 'ignore' }).unref(); } catch {}
}

// משימות שהבוט העביר למחשב (הדפדפן שלו וכו') - כדי לדעת מה כבר בדרך ולא להעביר שוב
function macTaskLines(list) {
  const rows = (Array.isArray(list) ? list : []).filter(t => t && t.id).slice(-6);
  if (!rows.length) return [];
  const hm = ms => new Date(ms).toLocaleString('he-IL', { timeZone: 'Asia/Jerusalem', day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' });
  const st = { waiting: 'מחכה שהמכונה במחשב תיפתח', taken: 'המחשב עובד עליה', done: 'המחשב סיים', failed: 'המחשב לא הצליח' };
  return [`- משימות שהעברת למחשב: ${rows.map(t => `«${clean(t.title).slice(0, 60)}» (${hm(t.at)}) - ${st[t.state] || t.state}${t.note ? `: ${clean(t.note).slice(0, 120)}` : ''}`).join(' · ')}. שאל על אחת מהן - עונים מזה. לא מעבירים שוב משימה שכבר בדרך.`];
}

// לפני שכותבים לעסק: הסעיפים של הכללים והתיקונים ב-brand.md (עם מספרי שורות) והעבודות האחרונות לפי סוג.
// במחשב השיחה הארוכה זוכרת את כל זה; בענן כל הודעה פותחת ריצה חדשה - אז מראים לה איפה זה נמצא.
function writingIndex(c) {
  const dir = path.join(D, 'clients', c), rel = p => path.relative(dir, p);
  const read = f => { try { return fs.readFileSync(path.join(dir, f), 'utf8'); } catch { return ''; } };
  const RULE = /כלל|הכרע|סגנון|חתימ|חובה|תמיד|אסור|למדנו|תיקונ|תיקן|מייל|עובדות|טון|קול|מבנה|מרווח|קישור/;
  const brand = read('brand.md').split('\n');
  const heads = brand.map((l, i) => ({ l, i: i + 1 })).filter(x => /^## /.test(x.l) && RULE.test(x.l)).slice(0, 16)
    .map(x => `«${clean(x.l.replace(/^#+\s*/, '').replace(/\s*\([^)]*\d{4}[^)]*\)?\s*$/, '')).slice(0, 48)}» ${x.i}`);
  const vr = read('voice/rules.md').split('\n'), voice = vr.length > 1 || !!vr[0];
  const vheads = vr.map((l, i) => ({ l, i: i + 1 })).filter(x => /^## /.test(x.l)).slice(0, 10)
    .map(x => `«${clean(x.l.replace(/^#+\s*/, '').replace(/\s*\([^)]*\d{4}[^)]*\)?\s*$/, '')).slice(0, 40)}» ${x.i}`);
  // עבודות קודמות: copy/ וקבצי טקסט בתוך campaigns/ (עד 2 רמות), לפי התאריך בשם
  const files = [];
  const walk = (d, depth) => { let es = []; try { es = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of es) { const p = path.join(d, e.name); if (e.isDirectory() && depth > 0) walk(p, depth - 1); else if (e.isFile() && /\.(md|txt)$/i.test(e.name)) files.push(p); } };
  walk(path.join(dir, 'copy'), 1); walk(path.join(dir, 'campaigns'), 2); walk(path.join(dir, 'voice', 'samples'), 0);
  const KINDS = [['מיילים', /e-?mails?|mail|מייל|invite|newsletter|drip|דיוור/i], ['מודעות', /(^|[-_ ])ads?([-_ .]|$)|^ad-|מודע|hooks|headlines|כותרות/i], ['תסריטים', /script|תסריט|voiceover|vsl|shoot/i], ['ווטסאפ', /whatsapp|ווטסאפ|manychat|sms/i], ['פוסטים', /(^|[-_ ])posts?([-_ .]|$)|פוסט|calendar/i]];
  const OK = /APPROVED|FINAL|SENT|EDITS|YUVAL|OWNER|סופי|מאושר|נשלח/i; // מה שהוא תיקן, אישר או שלח (וכל מה שב-voice/samples)
  const ok = p => OK.test(path.basename(p)) || rel(p).startsWith('voice/');
  const dateOf = n => { const m = /(20\d\d)-(\d\d)-(\d\d)/.exec(n); return m ? m[1] + m[2] + m[3] : '00000000'; };
  const byKind = KINDS.map(([name, re]) => {
    const list = files.filter(p => re.test(path.basename(p))).sort((a, b) => Number(ok(b)) - Number(ok(a)) || dateOf(path.basename(b)).localeCompare(dateOf(path.basename(a))) || fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs).slice(0, 4);
    return list.length ? `  - ${name}: ${list.map(p => (ok(p) ? '✓' : '') + clean(rel(p).replace(/^copy\//, ''))).join(', ')}` : '';
  }).filter(Boolean);
  if (!heads.length && !voice && !byKind.length) return [];
  return ['', `## לפני שכותבים ל-${c} (מייל, מודעה, תסריט, פוסט, הודעה)`,
    `- הכללים והתיקונים שלו - קוראים לפני כתיבה את כל הסעיפים האלה, לא רק את תחילת הקובץ: ${heads.length ? `clients/${c}/brand.md (שורה): ${heads.join(', ')}` : 'brand.md'}${voice ? `; clients/${c}/voice/rules.md${vheads.length ? ` (שורה): ${vheads.join(', ')}` : ''} - "חלקים קבועים" (חתימה, קישורים, הנעה לפעולה) מעתיקים מילה במילה` : ' (אין voice/ - הכללים בתוך brand.md ו"מה סיכמנו")'}.`,
    ...(byKind.length ? [`- מה כבר כתבנו לו (clients/${c}/copy/ אלא אם כתוב אחרת; ✓ = הוא תיקן, אישר או שלח - הם קודם, ואז החדש) - 2-3 האחרונות מאותו סוג הן הדוגמאות, עדיפות ל-✓. טיוטה שהוא פסל - רק כדי לדעת מה לא לעשות:`, ...byKind] : [])];
}

// חוקי העבודה לענן: הליבה מודפסת, השאר נשמר בקובץ ונקרא לפי נושא. סעיף הווטסאפ - בגרסת הענן
async function coreRules() {
  const out = [];
  // ---------- החוקים: הליבה כאן, השאר בקובץ ----------
  const { loadPrompt } = await import(pathToFileURL(path.join(D, 'engine/prompt.mjs')).href);
  const rules = String(await loadPrompt('rules'));
  fs.writeFileSync(path.join(D, '.cm', 'rules-full.md'), rules);
  const lines = rules.split('\n'), secs = [];
  lines.forEach((l, i) => { if (/^## /.test(l)) secs.push({ title: l.slice(3).trim(), from: i + 1 }); });
  secs.forEach((s, i) => { s.to = i + 1 < secs.length ? secs[i + 1].from - 1 : lines.length; });
  const CORE = /^(הצוות|פיצוח|חוקי ברזל|יחידות|וואטסאפ|הזהות|איך מדברים|מהשטח|פרטיות|מחברים נוספים)/;
  const SKIP = /^(עדכון חד-פעמי|עדכוני המכונה)/;
  for (const s of secs) if (!CORE.test(s.title) && !SKIP.test(s.title)) out.push(`  - ${s.title}: שורות ${s.from}-${s.to}`);
  out.push('', '# ספיד קמפיין - חוקי עבודה (הליבה)', lines.slice(0, (secs[0]?.from || 1) - 1).join('\n').replace(/^#[^\n]*\n?/, '').trim());
  // בענן: סעיף הווטסאפ מדבר על המחשב - מחליפים את השורות האלה בגרסה של הענן
  const CLOUD_WA = [
    [/^- \*\*האזנה:\*\*.*$/m, ''],
    [/^- \*\*הגיעה הודעה\*\*.*$/m, '- **הודעה ממנו** (מופיעה למעלה): זו בקשה של בעל העסק, בדיוק כמו בשיחה, וכל החוקים כאן חלים עליה. עונים לו בווטסאפ: `node cloud/reply.mjs "<תשובה>"`.'],
    [/תוצר: תמונה או PDF.*?שכבר פורסם\./, 'תוצר: תמונה, PDF או סרטון MP4 עם `--file=<נתיב>` (עד 16MB, סרטון גדול יותר מוקטן לבד). דף - קישור לדף שפורסם.'],
    [/ותמונה או מסמך שמורים במחשב \(הנתיב בהודעה\)/, 'ותמונה, סרטון או מסמך שהוא שלח כבר הורדו לכאן (הנתיב בהודעה)'],
    [/^- \*\*כסף ופרסום רק במחשב\.\*\*.*$/m, '- **כסף ופרסום - באישור מהטלפון.** מכינים הכל ומראים לו בווטסאפ (תוכנית, עיצובים, קופי, תקציב בשקלים). הקמה, הדלקה, תקציב, פרסום, תזמון ושליחה - השומר עוצר את הפעולה ונותן פקודת אישור (`node cloud/approve.mjs`). היא שולחת לו בקשה עם כפתור "✅ לאשר", הוא לוחץ (או כותב "אשר"), ואז מבצעים. במטא - מראים את הכל ומיד מבקשים אישור אחד (`node cloud/approve.mjs meta --budget=...`), כך שהלחיצה שלו היא גם ה"מאשר" של חוק ברזל 2. "מאשר" שנכתב לפני שהבקשה נשלחה לא מספיק לשומר - שולחים את הבקשה. עצירה דחופה של קמפיין: גם מאפליקציית מנהל המודעות.'],
    [/^- \*\*מהווטסאפ לא מריצים שום דבר שפותח חלון אישור במחשב\*\*.*$/m, '- בענן אין חלונות אישור ואין מחשב: כל מה שצריך אישור עובר באישור מהטלפון. דבר שבאמת דורש את המחשב שלו (למשל כניסה לאתר עם הסיסמה שלו) - אומרים לו בווטסאפ מה ולמה.'],
    [/^- היומן במחשב:.*$/m, ''],
    [/^- \*\*תוצר גמור → לווטסאפ, לבד\.\*\*.*$/m, '- **תוצר גמור:** שולחים לו מיד בווטסאפ (`node cloud/reply.mjs "<מה זה ומה לבדוק>" --file=<נתיב>`) ושואלים אם לאשר או מה לשנות.'],
    [/^  - \*\*הגיעה תשובה על העבודה\*\*.*$/m, ''],
    [/^  - הערה שהגיעה למאזין הכללי.*$/m, ''],
    [/ \(למשל "תכתוב בכל שיחה במחשב\.\.\." - המכונה שולחת תוצרים לבד\)/, ''],
    // מגרסה 2.8.5 במחשב: משימה מהבוט, קובץ חסר, ולא שולחים אותו למחשב - כאן בגרסת הענן
    [/^- \*\*🤖 משימה מהבוט בווטסאפ\*\*.*$/m, ''],
    [/^- \*\*אף פעם לא "הקובץ לא קיים"\.\*\*.*$/m, '- **אף פעם לא "הקובץ לא קיים".** קובץ שהוא מזכיר ולא נמצא - מחפשים לפי חלק מהשם (`ls clients/<עסק>/copy/`), ותמונות וקבצים גדולים אולי עוד יורדים (node cloud/start.mjs --tools). לא מצאת - שואלים אותו בשורה איך קראו לזה.'],
    [/^- \*\*לא נותנים לו פרומפט להעתיק ולא שולחים אותו "לבקש במחשב"\.\*\*.*$/m, '- **לא נותנים לו פרומפט להעתיק ולא שולחים אותו "לבקש במחשב".** מה שרק המחשב שלו יודע לעשות - מעבירים בעצמך עם node cloud/computer.mjs (למטה, ב"מצב נוכחי").'],
  ];
  for (const s of secs) if (CORE.test(s.title)) {
    let text = lines.slice(s.from - 1, s.to).join('\n').trim();
    if (/^וואטסאפ/.test(s.title)) { for (const [re, to] of CLOUD_WA) text = text.replace(re, to); text = text.replace(/\n{2,}/g, '\n'); }
    out.push('', text.replace(/\n{3,}/g, '\n\n'));
  }
  return out;
}
