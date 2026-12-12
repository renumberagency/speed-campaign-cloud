#!/usr/bin/env node
// תיקיית העסק בין ריצות. הריפו הוא רק עותק ישן של התיקייה במחשב, ומה שנעשה בריצה נמחק בסופה.
// לכן: מה שמשתנה ב-clients/ נשמר בשרת (עד 2.8MB לקובץ), וריצה חדשה מתחילה מהעותק שבשרת. גם המחשב מקבל משם את מה שהענן עשה.
//   restore()  פעם ראשונה בריצה: מוריד מהשרת את כל הקבצים השמורים לתוך התיקייה
//   syncUp()   שומר בשרת כל קובץ ב-clients/ שנוצר או השתנה מאז (נקרא לפני המתנה להודעה ובסוף תור)
import fs from 'node:fs';
import path from 'node:path';
import { D, api } from './lib.mjs';

const STATE = '/tmp/cm-sync.json';
const PART = 2.8 * 1024 * 1024;
const SKIP = /(^|\/)(node_modules|\.git|\.DS_Store)(\/|$)/;
const OK_PATH = /^(clients|whatsapp)\/[\w\-.א-ת /]+$/;
const read = () => { try { return JSON.parse(fs.readFileSync(STATE, 'utf8')); } catch { return null; } };
const write = s => fs.writeFileSync(STATE, JSON.stringify(s));
const inside = (R, p) => { const rel = path.relative(R, p).split(path.sep).join('/'); return !rel.startsWith('..') && OK_PATH.test(rel) && !rel.split('/').some(x => x === '..' || x === '.' || !x) ? rel : ''; };

// טקסטים (החלטות, התקדמות, ערכת מותג) יורדים מיד. תמונות, PDF ופונטים - ברקע (node cloud/sync.mjs --rest), כדי שהתשובה הראשונה לא תחכה
const TEXT = /\.(md|json|txt|csv|html?|css|svg|mjs|js|ya?ml)$/i;
export const REST_DONE = '/tmp/cm-restore.done', REST_LIST = '/tmp/cm-restore.json';
export const restDone = () => fs.existsSync(REST_DONE) || !fs.existsSync(REST_LIST);
export async function restore() {
  if (read()) return { n: 0, again: true };
  const t0 = Date.now();
  const st = { t0, up: {}, skipped: [] };
  write(st);
  const l = await api('folder', {}, { timeout: 20000 });
  if (!l.ok) return { n: 0, error: String(l.message || l.status || '?') };
  const R = fs.realpathSync(D);
  const okFiles = (l.files || []).filter(f => inside(R, path.resolve(R, String(f.path || ''))));
  const rest = okFiles.filter(f => !TEXT.test(f.path));
  if (rest.length) fs.writeFileSync(REST_LIST, JSON.stringify({ t0, files: rest }));
  const r = await download(okFiles.filter(f => TEXT.test(f.path)), t0, st);
  write(st);
  return { ...r, rest: rest.length };
}
// התמונות והקבצים הגדולים, ברקע. הזמן שלהם לפני תחילת הריצה - כך syncUp לא מעלה אותם שוב
export async function restoreRest() {
  let job; try { job = JSON.parse(fs.readFileSync(REST_LIST, 'utf8')); } catch { return { n: 0 }; }
  try { return await download(job.files || [], job.t0 || Date.now(), null); }
  finally { fs.writeFileSync(REST_DONE, String(Date.now())); }
}
async function download(files, t0, st) {
  const R = fs.realpathSync(D);
  let n = 0;
  const put = (rel, g, f) => {
    const to = path.resolve(R, rel);
    // ברקע: קובץ שהריצה כבר יצרה או שינתה באותו מקום - לא דורסים
    if (!st) { try { if (fs.statSync(to).mtimeMs > t0) return; } catch {} }
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.writeFileSync(to, Buffer.from(g.base64, 'base64'));
    const at = new Date(Math.min(Number(g.at) || Number(f.at) || t0, t0) - 1000);
    try { fs.utimesSync(to, at, at); } catch {}
    if (st) st.up[rel] = fs.statSync(to).mtimeMs;
    n++;
  };
  // הרבה קבצים בכל בקשה (עד ~3MB): תיקייה של מאות קבצים יורדת בכמה שניות
  const rels = files.map(f => inside(R, path.resolve(R, f.path))).filter(Boolean), byRel = Object.fromEntries(files.map(f => [f.path, f]));
  const left = new Set(rels);
  for (let i = 0; i < rels.length; i += 60) {
    const batch = rels.slice(i, i + 60).filter(r => left.has(r));
    for (let tries = 0; batch.length && tries < 4; tries++) {
      const g = await api('fmany', { paths: batch }, { timeout: 40000 });
      if (!g.ok || !Array.isArray(g.files)) break;
      for (const x of g.files) if (left.has(x.path) && typeof x.base64 === 'string') { put(x.path, x, byRel[x.path] || {}); left.delete(x.path); }
      for (let k = batch.length - 1; k >= 0; k--) if (!left.has(batch[k])) batch.splice(k, 1);
      if (!g.files.length) break;
    }
  }
  // מה שלא ירד בבקשות הגדולות (שרת ישן, או קובץ גדול) - אחד אחד
  const rest = files.filter(f => left.has(inside(R, path.resolve(R, String(f.path || '')))));
  for (let i = 0; i < rest.length; i += 6) await Promise.all(rest.slice(i, i + 6).map(async f => {
    const rel = inside(R, path.resolve(R, f.path));
    const g = await api('fget', { path: rel }, { timeout: 30000 });
    if (g.ok && typeof g.base64 === 'string') put(rel, g, f);
  }));
  return { n };
}

export async function syncUp({ max = 60 } = {}) {
  const st = read();
  if (!st) return { n: 0 };
  const R = fs.realpathSync(D), todo = [];
  const walk = dir => {
    let list = [];
    try { list = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of list) {
      const p = path.join(dir, e.name), rel = path.relative(R, p).split(path.sep).join('/');
      if (SKIP.test(rel)) continue;
      if (e.isDirectory()) walk(p);
      else if (e.isFile()) {
        const m = fs.statSync(p).mtimeMs;
        if ((m > st.t0 || rel in st.up) && st.up[rel] !== m) todo.push({ rel, p, m });
      }
    }
  };
  walk(path.join(R, 'clients'));
  let n = 0;
  for (let i = 0; i < Math.min(todo.length, max); i += 4) await Promise.all(todo.slice(i, Math.min(i + 4, max)).map(async f => {
    const size = fs.statSync(f.p).size;
    if (size > PART || !OK_PATH.test(f.rel)) { if (!st.skipped.includes(f.rel)) st.skipped.push(f.rel); st.up[f.rel] = f.m; return; }
    const r = await api('fput', { path: f.rel, base64: fs.readFileSync(f.p).toString('base64') }, { timeout: 30000 });
    if (r.ok) { st.up[f.rel] = f.m; n++; }
    else if (r.status === 400) { if (!st.skipped.includes(f.rel)) st.skipped.push(f.rel); st.up[f.rel] = f.m; }
  }));
  write(st);
  return { n, skipped: st.skipped, more: Math.max(0, todo.length - max) };
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname) && process.argv.includes('--rest')) {
  await restoreRest();
  process.exit(0);
}
if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname)) {
  const r = await syncUp();
  console.log(`נשמרו בשרת ${r.n} קבצים${r.skipped?.length ? ` · לא נשמרו (גדולים מדי או שם לא תקין): ${r.skipped.slice(-5).join(', ')}` : ''}${r.more ? ` · נשארו עוד ${r.more} - מריצים שוב` : ''}`);
}
