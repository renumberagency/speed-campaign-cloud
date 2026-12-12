// משותף לכלים של הענן: התיקייה, השרת, הכרטיס, ופנייה לשרת עם הכרטיס.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const D = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const SERVER = 'https://campaign-machine-license.vercel.app';
export const APPROVE_DIR = '/tmp/cm-approve';

export function readTicket() {
  try { const t = fs.readFileSync('/tmp/t', 'utf8').trim().replace(/^ticket:\s*/i, ''); return /^[a-f0-9]{48}$/.test(t) ? t : ''; } catch { return ''; }
}

// פנייה לשרת עם הכרטיס. מחזיר את התשובה + status (קוד ה-HTTP) + state (המצב שהשרת החזיר, למשל approved). שגיאת רשת = { ok:false, status:0 }
export async function api(action, body = {}, { timeout = 30000, tries = 2 } = {}) {
  const ticket = readTicket();
  if (!ticket) return { ok: false, status: 0, message: 'אין כרטיס תקין ב-/tmp/t.' };
  let last = { ok: false, status: 0, message: 'השרת לא ענה' };
  for (let i = 0; i < tries; i++) {
    const r = await fetch(`${SERVER}/api/wa?cloud=${action}`, {
      method: 'POST', headers: { Authorization: `Bearer ${ticket}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body), signal: AbortSignal.timeout(timeout),
    }).catch(e => ({ ok: false, status: 0, json: async () => ({ message: String(e.message || e) }) }));
    const j = await r.json().catch(() => ({}));
    last = { ...j, status: r.status, state: j.status };
    if (j.ok || (r.status && r.status < 500)) return last;
    await new Promise(res => setTimeout(res, 1500));
  }
  return last;
}

export const sleep = ms => new Promise(r => setTimeout(r, ms));
export const clean = s => String(s || '').replace(/[\u0000-\u0008\u000b-\u001f\u007f‪-‮⁦-⁩]/g, '');
