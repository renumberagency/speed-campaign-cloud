#!/usr/bin/env node
// בענן: תשובה לבעל העסק בווטסאפ, דרך השרת שלנו עם הכרטיס. נשלח רק לטלפון שחובר למנוי - אי אפשר לבחור נמען.
//   node cloud/reply.mjs "<טקסט>"
//   node cloud/reply.mjs "<כיתוב>" --file=<נתיב לתמונה PNG/JPG, PDF או סרטון MP4>
// טקסט ארוך מתחלק לבד לכמה הודעות. קובץ גדול נשלח בחלקים (עד 16MB). סרטון גדול יותר - מוקטן לבד.
import fs from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { D, api, readTicket } from './lib.mjs';
import { notePromise } from './promise.mjs';

const MB = 1024 * 1024, PART = 2.8 * MB, MAX = 16 * MB;
const args = process.argv.slice(2);
const fileArg = (args.find(a => a.startsWith('--file=')) || '').slice(7);
let text = args.filter(a => !a.startsWith('--file=')).join(' ');
// סגנון ווטסאפ: מקף קצר, הדגשה בכוכבית אחת, בלי כותרות
text = text.replace(/\r/g, '').replace(/[—–]/g, '-').replace(/\*\*(.+?)\*\*/g, '*$1*').replace(/^#{1,6}\s*/gm, '').trim();
if (!readTicket()) { console.log('✗ אין כרטיס תקין ב-/tmp/t.'); process.exit(2); }

const send = body => api('reply', body, { timeout: 60000 }).then(r => (r.ok ? r : { ok: false, message: r.message || `שגיאה ${r.status}` }));
// חלוקה להודעות עד 3,500 תווים, בגבולות פסקה או שורה
function chunks(s, max = 3500) {
  const out = []; let cur = '';
  for (const para of s.split(/\n(?=\S)/)) {
    if ((cur + '\n' + para).length > max && cur) { out.push(cur.trim()); cur = ''; }
    if (para.length > max) { for (let i = 0; i < para.length; i += max) out.push(para.slice(i, i + max)); continue; }
    cur += (cur ? '\n' : '') + para;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

// סרטון גדול מ-16MB: מקטינים עם ffmpeg של המכונה (רוחב עד 1080, קצב לפי האורך)
async function shrinkVideo(p) {
  const { default: ff } = await import(pathToFileURL(path.join(D, 'engine/node_modules/@ffmpeg-installer/ffmpeg/index.js')).href);
  const { spawnSync } = await import('node:child_process');
  const info = spawnSync(ff.path, ['-hide_banner', '-i', p], { encoding: 'utf8' }).stderr || '';
  const m = /Duration: (\d+):(\d+):([\d.]+)/.exec(info);
  const secs = m ? +m[1] * 3600 + +m[2] * 60 + +m[3] : 60;
  const kbps = Math.max(300, Math.floor((14 * MB * 8) / secs / 1000) - 96);
  const out = p.replace(/\.\w+$/, '') + '-wa.mp4';
  const r = spawnSync(ff.path, ['-hide_banner', '-y', '-i', p, '-vf', "scale='min(1080,iw)':-2", '-c:v', 'libx264', '-preset', 'veryfast', '-b:v', `${kbps}k`, '-maxrate', `${kbps}k`, '-bufsize', `${kbps * 2}k`, '-c:a', 'aac', '-b:a', '96k', '-movflags', '+faststart', out], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error((r.stderr || '').split('\n').slice(-3).join(' '));
  return fs.readFileSync(out);
}

let file = null;
if (fileArg) {
  const p = path.resolve(fileArg);
  if (!fs.existsSync(p)) { console.log(`✗ הקובץ לא נמצא: ${fileArg}`); process.exit(2); }
  let name = path.basename(p), buf = fs.readFileSync(p);
  const ext = name.split('.').pop().toLowerCase();
  if (!['png', 'jpg', 'jpeg', 'pdf', 'mp4'].includes(ext)) { console.log('✗ אפשר לשלוח תמונה (PNG, JPG), PDF או סרטון MP4.'); process.exit(2); }
  if (/^(png|jpe?g)$/.test(ext) && buf.length > 3.4 * MB) {
    try { const { default: sharp } = await import(pathToFileURL(path.join(D, 'engine/node_modules/sharp/lib/index.js')).href); buf = await sharp(buf).resize({ width: 1600, withoutEnlargement: true }).jpeg({ quality: 85 }).toBuffer(); name = name.replace(/\.\w+$/, '.jpg'); }
    catch { console.log('✗ התמונה גדולה מ-3.5MB ולא הצלחתי להקטין אותה.'); process.exit(2); }
  }
  if (ext === 'mp4' && buf.length > MAX) {
    try { buf = await shrinkVideo(p); } catch (e) { console.log(`✗ הסרטון גדול מ-16MB ולא הצלחתי להקטין אותו: ${String(e.message).slice(0, 160)}`); process.exit(2); }
  }
  if (buf.length > MAX) { console.log(`✗ הקובץ גדול מדי לווטסאפ (${(buf.length / MB).toFixed(1)}MB, עד 16MB).`); process.exit(2); }
  // הנתיב בתיקייה (בתוך clients/ או whatsapp/): השרת שומר את הקובץ יומיים, וריצה הבאה מחזירה אותו לאותו מקום
  let rel = ''; try { rel = path.relative(fs.realpathSync(D), fs.realpathSync(p)); } catch {}
  if (rel && name !== path.basename(p)) rel = rel.replace(/[^/]+$/, name);
  const keep = /^(clients|whatsapp)\//.test(rel) ? { path: rel } : {};
  if (buf.length <= PART) file = { name, base64: buf.toString('base64'), ...keep };
  else {
    // בחלקים: כל חלק בבקשה משלו, ואז שליחה אחת
    const up = randomBytes(8).toString('hex'), n = Math.ceil(buf.length / PART);
    for (let i = 0; i < n; i++) {
      const r = await api('part', { up, n: i, base64: buf.subarray(i * PART, (i + 1) * PART).toString('base64') }, { timeout: 60000 });
      if (!r.ok) { console.log(`✗ העלאת הקובץ נכשלה (חלק ${i + 1}/${n}): ${r.message || r.status}`); process.exit(2); }
    }
    file = { name, up, parts: n, ...keep };
  }
}

const parts = text ? chunks(text) : [];
let sent = 0;
if (file) {
  const caption = parts.length === 1 && parts[0].length <= 900 ? parts.shift() : '';
  for (const p of parts) { const r = await send({ text: p }); if (!r.ok) { console.log(`✗ ${r.message}`); process.exit(2); } sent++; }
  const r = await send({ text: caption, file });
  if (!r.ok) { console.log(`✗ ${r.message}`); process.exit(2); }
  notePromise(text, true);
  console.log(`✓ נשלח ל-${r.to} (${sent + 1} הודעות, כולל הקובץ)`);
} else {
  if (!parts.length) { console.log('✗ אין מה לשלוח.'); process.exit(2); }
  let to = '';
  for (const p of parts) { const r = await send({ text: p }); if (!r.ok) { console.log(`✗ ${r.message}`); process.exit(2); } to = r.to; sent++; }
  notePromise(text, false);
  console.log(`✓ נשלח ל-${to} (${sent} הודעות)`);
}
