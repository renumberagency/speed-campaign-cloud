// בענן, בתחילת ריצה: מוריד מהשרת את המכונה עצמה (הכלים וההוראות) - רק עם כרטיס תקף של הריצה הזו.
// המאגר הציבורי מחזיק רק את הסקריפטים של הענן. המנוע וההוראות לא נמצאים בו, ותיקיית העסק מגיעה מהשרת (sync.mjs).
// גרסה שכבר ירדה בריצה הזו (או בסביבה ששמרה אותה) - לא מורידים שוב.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { D, api } from './lib.mjs';

const VER = path.join(D, '.cm', 'bundle.json');
export const bundleVersion = () => { try { return JSON.parse(fs.readFileSync(VER, 'utf8')).version || ''; } catch { return ''; } };
export const haveEngine = () => fs.existsSync(path.join(D, 'engine', 'lib', 'license.mjs')) && fs.existsSync(path.join(D, 'engine', 'prompt.mjs'));

// מחזיר { ok, version, fresh } או { ok:false, message }
export async function boot() {
  const meta = await api('boot', { part: 0 }, { timeout: 40000, tries: 3 });
  if (!meta.ok) return { ok: false, message: String(meta.message || meta.status || 'השרת לא ענה') };
  if (meta.version && meta.version === bundleVersion() && haveEngine()) return { ok: true, version: meta.version, fresh: false };
  const parts = [Buffer.from(String(meta.base64 || ''), 'base64')];
  for (let i = 1; i < (Number(meta.parts) || 1); i++) {
    const p = await api('boot', { part: i, version: meta.version }, { timeout: 40000, tries: 3 });
    if (!p.ok) return { ok: false, message: `חלק ${i + 1}: ${String(p.message || p.status)}` };
    parts.push(Buffer.from(String(p.base64 || ''), 'base64'));
  }
  const buf = Buffer.concat(parts);
  if (createHash('sha256').update(buf).digest('hex') !== meta.sha) return { ok: false, message: 'הקובץ שירד מהשרת פגום' };
  const tmp = path.join('/tmp', `cm-bundle-${process.pid}.tgz`);
  fs.writeFileSync(tmp, buf);
  // פורסים לתיקייה זמנית ומעבירים: engine/ ו-.cm/prompts/ בלבד (שום דבר אחר מהקובץ לא נכנס)
  fs.mkdirSync(path.join(D, 'tmp'), { recursive: true });
  const into = fs.mkdtempSync(path.join(D, 'tmp', 'bundle-')); // באותו דיסק כמו התיקייה, כדי שהעברה לא תיכשל
  try {
    execFileSync('tar', ['-xzf', tmp, '-C', into, '--no-same-owner'], { stdio: 'ignore' });
    for (const rel of ['engine', path.join('.cm', 'prompts')]) {
      const from = path.join(into, rel);
      if (!fs.existsSync(from)) continue;
      const to = path.join(D, rel);
      // הכלים שכבר נטענו (node_modules) נשארים - רק הקוד מתחלף
      if (rel === 'engine' && fs.existsSync(path.join(to, 'node_modules'))) fs.renameSync(path.join(to, 'node_modules'), path.join(into, '.nm'));
      fs.rmSync(to, { recursive: true, force: true });
      fs.mkdirSync(path.dirname(to), { recursive: true });
      fs.cpSync(from, to, { recursive: true });
      if (rel === 'engine' && fs.existsSync(path.join(into, '.nm'))) fs.renameSync(path.join(into, '.nm'), path.join(to, 'node_modules'));
    }
    fs.writeFileSync(VER, JSON.stringify({ version: meta.version, at: new Date().toISOString() }));
  } finally {
    fs.rmSync(into, { recursive: true, force: true });
    fs.rmSync(tmp, { force: true });
  }
  if (!haveEngine()) return { ok: false, message: 'המכונה לא נפרסה כמו שצריך' };
  return { ok: true, version: meta.version, fresh: true };
}
