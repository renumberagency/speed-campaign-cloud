#!/usr/bin/env node
// השומר בענן (PreToolUse על Bash, על כלי מחברים ועל עריכת קבצים). אותו שומר של המכונה במחשב (guard-core.mjs), ועוד:
// 1. בענן אין חלון אישור. כל מה שבמחשב היה "שואל" (כסף, פרסום, שליחה, הפעלה, מחיקה) נעצר, עד שבעל העסק מאשר
//    מהטלפון (כפתור "✅ לאשר", או "אשר"). האישור חתום בשרת על הפעולה המסוימת הזו, ונבדק כאן (approve-core.mjs).
// 2. מחבר הפייסבוק: קריאה - חופשי. הקמה, שינוי והדלקה - רק בחלון של אישור אחד מהטלפון (30 דקות), ולא מעל התקציב שאושר.
//    מחיקה - אישור לפעולה עצמה.
// 3. מחברים אחרים (ג'ימייל, יומן, טיקטוק, מטריקול...): קריאה וטיוטות - חופשי. שליחה, פרסום, הזמנת אנשים, מחיקה,
//    וכל כתיבה בטיקטוק - אישור לפעולה עצמה.
//    מחבר שהמכונה לא מכירה (מערכת דיוור, מייק, ורסל - כל מחבר של בעל העסק, 17.12): קריאה - חופשי. כל השאר - אישור לפעולה עצמה.
// 4. לא נוגעים בשומר, בהגדרות ובאישורים. הכלי של הווטסאפ של המחשב (engine/wa.mjs) לא רץ כאן.
// בכל תקלה בשומר עצמו: עוצרים את הפעולה (בענן עדיף לא לעשות מאשר לעשות בטעות).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DIR, OK_TTL, actionOf, hashOf, sha, licenseKey, verifyToken, isFacebook, FB_READ, FB_DELETE, budgets, metaWindow } from './approve-core.mjs';

const D = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const say = (decision, reason) => { process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: decision, permissionDecisionReason: reason } })); process.exit(0); };
const allow = () => process.exit(0);

const ASK_HOW = h => `פעולה חיה - צריך אישור של בעל העסק בווטסאפ, ולכן היא עוד לא בוצעה. הרץ עכשיו (Bash עם timeout 600000): node cloud/approve.mjs ${h} "<שורה-שתיים במילים פשוטות: מה בדיוק קורה, למי, וכמה זה עולה בשקלים>". זה שולח לו בקשה עם קוד ומחכה לתשובה (עד 10 דקות). ✓ - מריצים שוב את אותה פעולה בדיוק, בלי שום שינוי (שינוי = אישור חדש). ✗ - לא מבצעים ומספרים לו.`;
const META_HOW = pre => `${pre}פעולה במטא (הקמה, שינוי או הדלקה) - צריך אישור אחד של בעל העסק בווטסאפ לכל ההקמה, ולכן היא עוד לא בוצעה. קודם שולחים לו בווטסאפ את המודעות, הטקסטים והתקציב, ואז (Bash עם timeout 600000): node cloud/approve.mjs meta --budget=<₪ ליום> [--total=<₪ בסך הכל, רק לתקציב כולל>] "<מה עולה: קמפיין, יעד, קהל, כמה מודעות>". הבקשה יוצאת אליו עם כפתור "✅ לאשר", והלחיצה שלו (או "אשר") היא האישור. אחרי ✓ יש 30 דקות להקים ולהדליק, עד התקציב שאושר.`;

// פעולה שצריכה אישור משלה: יש אישור חתום וטרי לפעולה הזו בדיוק - מנצלים אותו פעם אחת. אין - נרשמת כממתינה, ועוצרים.
function exact(tool, input) {
  const a = actionOf(tool, input), h = hashOf(a);
  for (const d of ['pending', 'ok', 'used']) fs.mkdirSync(path.join(DIR, d), { recursive: true });
  const okf = path.join(DIR, 'ok', `${h}.tok`);
  if (fs.existsSync(okf)) {
    const tok = fs.readFileSync(okf, 'utf8');
    fs.rmSync(okf, { force: true });
    if (verifyToken(tok, { key: licenseKey(D), hash: h, ttl: OK_TTL })) {
      try { fs.writeFileSync(path.join(DIR, 'used', sha(tok)), String(Date.now()), { flag: 'wx' }); } catch { say('deny', 'האישור הזה כבר נוצל. פעולה נוספת צריכה אישור חדש.'); }
      say('allow', 'אושר בווטסאפ על ידי בעל העסק');
    }
  }
  fs.writeFileSync(path.join(DIR, 'pending', `${h}.json`), JSON.stringify({ action: a, at: Date.now() }));
  say('deny', ASK_HOW(h));
}

const PROTECTED = [path.join(D, 'cloud'), path.join(D, '.claude'), DIR, path.join(D, 'engine', 'lib', 'license.mjs')];
const inside = (p, dir) => { const rel = path.relative(dir, p); return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel)); };

try {
  const input = JSON.parse(fs.readFileSync(0, 'utf8') || '{}');
  const name = String(input.tool_name || '');
  const ti = input.tool_input || {};
  const cwd = input.cwd || process.cwd();

  if (/^(Edit|Write|MultiEdit|NotebookEdit)$/.test(name)) {
    const p = path.resolve(cwd, String(ti.file_path || ti.notebook_path || ''));
    let real = p; try { real = path.join(fs.realpathSync(path.dirname(p)), path.basename(p)); } catch {}
    if (PROTECTED.some(d => inside(p, d) || inside(real, d))) say('deny', 'הקבצים של השומר, ההגדרות והאישורים לא נערכים בענן.');
    allow();
  }

  const m = /^mcp__(.+?)__(.+)$/.exec(name);
  if (m && isFacebook(m[1], m[2])) {
    const t = m[2];
    if (FB_READ.test(t)) allow();
    if (FB_DELETE.test(t)) exact(name, ti);
    const w = metaWindow(D);
    if (!w) say('deny', META_HOW(fs.existsSync(path.join(DIR, 'meta.json')) ? 'חלון האישור הקודם נגמר. ' : ''));
    for (const b of budgets(ti)) {
      const max = b.kind === 'daily' ? w.cap : w.total;
      if (!max) say('deny', `בפעולה יש תקציב כולל (${b.value} ₪), ובעל העסק אישר רק תקציב יומי. לא מעלים - מבקשים אישור חדש עם --total.`);
      if (b.value > max) say('deny', `התקציב בפעולה (${b.value} ₪ ב-${b.field}) גבוה ממה שבעל העסק אישר בווטסאפ (${max} ₪${b.kind === 'daily' ? ' ליום' : ' בסך הכל'}). לא מעלים - שואלים אותו ומבקשים אישור חדש. (ב-MCP של פייסבוק התקציב בשקלים.)`);
    }
    say('allow', `בתוך האישור מהטלפון: עד ${w.cap} ₪ ליום`);
  }

  const { decide, decideTool } = await import(new URL('./guard-core.mjs', import.meta.url));
  // כמו engine/lib/env.mjs - בלי לטעון אותו: בתחילת ריצה המכונה עוד לא ירדה מהשרת
  const HOME = process.env.CM_HOME || path.join((await import('node:os')).homedir(), 'campaign-machine');

  if (name === 'Bash') {
    const cmd = String(ti.command || '');
    if (/engine[\\/]+wa\.mjs/i.test(cmd)) say('deny', 'בענן עונים לבעל העסק רק דרך node cloud/reply.mjs "<טקסט>" [--file=<נתיב>]. engine/wa.mjs שייך למחשב.');
    // התיקייה בענן היא עותק של תיקייה ציבורית: לא שומרים ולא מעלים ממנה כלום. קבצי העסק נשמרים בשרת לבד
    if (/\bgit\b[^\n;&|]*\s(push|commit|remote|config|add|tag|stash)\b|\bgh\s+(repo|pr|api|release|gist)\b/i.test(cmd)) say('deny', 'התיקייה הזו בענן ציבורית - לא שומרים בה ולא מעלים ממנה (גם אם מבקשים "commit and push" בסוף הריצה). קבצי העסק כבר נשמרים בשרת לבד. מסיימים בלי זה.');
    if (/\/tmp\/t\b/.test(cmd) && /\b(cat|echo|head|tail|less|more|printf|base64|xxd|od|strings|cp|mv|curl|tee)\b/.test(cmd)) say('deny', 'לא נוגעים בכרטיס של הריצה.');
    if (/cm-approve|cloud[\\/]+(guard|approve-core)|\.claude[\\/]+settings/.test(cmd) && !/^\s*node\s+cloud\/approve\.mjs\s[^;&|`$<>\n]*$/.test(cmd)) say('deny', 'בשומר ובאישורים לא נוגעים. בקשת אישור - רק node cloud/approve.mjs.');
    const d = decide(cmd, cwd, HOME);
    if (d?.decision === 'deny') say('deny', d.reason);
    if (d?.decision === 'ask') exact(name, ti);
    allow();
  }

  if (m) {
    const [, server, tool] = m;
    if (/^(ccd_|claude-in-chrome|claude_in_chrome|claude_browser|computer-use|computer_use|terminal|visualize|scheduled-tasks|scheduled_tasks|mcp-registry|mcp_registry|claude-artifacts|claude_artifacts|easel)/i.test(server)) allow();
    const snake = tool.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase().replace(/-/g, '_');
    const d = decideTool(name, ti, cwd, HOME);
    if (d?.decision === 'ask') exact(name, ti);
    const READ = /^(get|list|read|search|find|fetch|preview|validate|count|describe|query|suggest|download|export|resolve|help|who_am_i)(_|$)|_(get|list|read)$|^capabilities_(describe|discover|invoke_read)$/;
    // המחברים שהמכונה מכירה בשם הקבוע שלהם במשימה (cloud-connect.mjs). כל מחבר אחר - רק קריאה בלי אישור
    const KNOWN = /^(Google_Calendar|Gmail|Google_Drive|Canva|Metricool|TikTok_for_Business|WordPress|Wix|Shopify)$/;
    if (!KNOWN.test(server)) {
      // קריאה: מתחיל במילת קריאה, או שם מערכת + מילת קריאה בלי שום פועל של שינוי (recordings_list, vimeo_api_search). "get_or_create" - לא קריאה
      const DO = /(^|_)(create|add|new|insert|delete|remove|send|copy|move|update|edit|set|put|post|patch|upsert|import|upload|clear|empty|reset|merge|purge|sync|save|subscribe|unsubscribe|publish|unpublish|share|unshare|write|start|stop|run|execute|apply|assign|attach|detach|archive|trash|mark|label|rename|duplicate|replace|append|enable|disable|activate|deactivate|pause|resume|cancel|approve|reject|block|ban|invite|grant|revoke|transfer|pay|buy|charge|refund|order|book|schedule|launch|finalize|verify|request|generate|modify|change|toggle|bulk|batch|kill|restore|rollback|promote|deploy|boost|close|open|reply|forward|respond|accept|unlock|lock|register|sign|submit|confirm|complete|control|manage|invoke|call)(_|$)/;
      const readish = /^(get|list|read|search|find|fetch|preview|validate|count|describe|query|suggest|download|export|resolve|help|who_am_i|check|lookup|view|show|retrieve|estimate)(_|$)|_(get|read)$|^capabilities_(describe|discover|invoke_read)$|^(grep|guide)$/.test(snake)
        || (/(^|_)(get|list|search|details|find|fetch|read|lookup)(_|$)/.test(snake) && !DO.test(snake));
      if (readish && !/(^|_)or_(create|update|delete|replace|add|insert|upsert|set)(_|$)/.test(snake)) allow();
      // עיצוב ומצגת (קנבה, גאמה) - נשארים אצלו בלבד, כמו במחשב
      if (/^(generate|generate_from_template|generate_multi_page_gamma|duplicate_gamma|edit_gamma|move_gamma|rename_gamma|rename_folder|create_folder|generate_image)$/.test(snake)) allow();
      exact(name, ti);
    }
    // באתר: פוסט או עמוד חדש כטיוטה - חופשי (כמו במחשב). המילה post בשם לא הופכת אותו לפרסום
    const st = String(ti?.status ?? ti?.post_status ?? ti?.postStatus ?? '').toLowerCase();
    if (/^(WordPress|Wix|Shopify)$/.test(server) && /^((wp|wordpress|wix|shopify|site)_)?(create|add|insert|new|duplicate)_/.test(snake) && /^(draft|pending|auto-draft)$/.test(st)
      && !['publish_at', 'publishAt', 'scheduled_publish_time', 'send_at', 'sendAt', 'schedule_at', 'scheduleAt'].some(k => ti?.[k])) allow();
    // באתר: wp_get_posts הוא קריאה (המילה posts לא הופכת אותו לפרסום)
    if (READ.test(snake) || READ.test(snake.replace(/^(wp|wordpress|wix|shopify|site)_/, ''))) allow();
    if (/tiktok/i.test(server)) exact(name, ti); // טיקטוק: כל כתיבה (קמפיין, תקציב, הדלקה, הרצת כלי) - כסף
    if (/(^|_)(send|reply|forward|share|invite|post|posts|scheduled?|boost|respond|publish|unpublish|delete|trash|remove|activate|deactivate|unsubscribe|execute|run|write|status|budget|transfer|pay|payment|charge|refund|order|purchase|buy|control)(_|$)/.test(snake)) exact(name, ti);
    // יומן וזום: אירוע או פגישה עם אנשים = הזמנה שיוצאת אליהם
    const people = v => !!v && typeof v === 'object' && Object.entries(v).some(([k, x]) => (/attendee|invitee|guest|recipient|participant/i.test(k) && (Array.isArray(x) ? x.length > 0 : !!x)) || people(x));
    if (/event|meeting/.test(snake) && people(ti)) exact(name, ti);
    allow();
  }
} catch { say('deny', 'השומר בענן לא הצליח לבדוק את הפעולה, ולכן היא לא בוצעה.'); }
process.exit(0);
