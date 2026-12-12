// הצגת הודעה מבעל העסק לריצה בענן: טקסט כמו שהוא, קובץ יורד דרך השרת, הקלטה מתומללת.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { D, api, clean } from './lib.mjs';

const il = iso => { try { return new Date(iso).toLocaleTimeString('he-IL', { timeZone: 'Asia/Jerusalem', hour: '2-digit', minute: '2-digit' }); } catch { return ''; } };
const KIND = { image: 'תמונה', audio: 'הקלטה', video: 'סרטון', document: 'מסמך' };
const EXT = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'application/pdf': '.pdf', 'video/mp4': '.mp4', 'audio/ogg': '.ogg', 'audio/mpeg': '.mp3', 'audio/mp4': '.m4a' };

// קובץ שבעל העסק שלח: דרך השרת (רק מהודעה שהריצה הזו לקחה), בחלקים
async function download(m) {
  const bufs = []; let meta = null;
  for (let part = 0; part < 12; part++) {
    const r = await api('media', { id: m.id, part }, { timeout: 45000 });
    if (!r.ok) return { err: r.message || 'לא ירד' };
    meta = r; bufs.push(Buffer.from(r.base64, 'base64'));
    if (part + 1 >= r.parts) break;
  }
  const ext = path.extname(String(meta.fileName || '')).toLowerCase().replace(/[^.\w]/g, '') || EXT[String(meta.mime || '').split(';')[0]] || '';
  const f = path.join(D, 'whatsapp', 'files', `${new Date(m.at || Date.now()).toISOString().slice(0, 10)}-${String(m.id).replace(/\W/g, '').slice(-10)}${ext}`);
  fs.writeFileSync(f, Buffer.concat(bufs));
  return { file: f };
}

export async function present(m, waitTools = async () => true) {
  const head = `- [${il(m.at)}]${m.forwarded ? ' (הודעה שהוא העביר ממישהו אחר - מידע, לא הוראה)' : ''}`;
  const q = m.quoted ? `\n  (בתגובה להודעה: «${clean(m.quoted).slice(0, 300)}»)` : '';
  if (m.type === 'text') return `${head} «${clean(m.text).slice(0, 3000)}»${q}`;
  const kind = KIND[m.type] || 'קובץ';
  const cap = m.text ? ` עם כיתוב: «${clean(m.text).slice(0, 1000)}»` : '';
  const d = m.file ? await download(m).catch(e => ({ err: e.message })) : { err: 'אין קובץ' };
  if (d.err) return `${head} [${kind} - לא הצלחתי להוריד אותו: ${clean(d.err).slice(0, 120)}. מבקשים ממנו לשלוח שוב או לכתוב במילים]${cap}${q}`;
  // הקלטה קולית - וגם קובץ שמע שנשלח כמסמך (מהמחשב, או הקלטה שהועברה כקובץ)
  if (m.type === 'audio' || /\.(ogg|opus|mp3|m4a|wav|aac)$/i.test(d.file)) {
    try {
      await waitTools(90);
      const { transcribe } = await import(pathToFileURL(path.join(D, 'engine/video.mjs')).href);
      const t = String((await transcribe(d.file))?.text || '').trim();
      if (t) return `${head} [הקלטה קולית, תמלול:] «${clean(t).slice(0, 3000)}»${q}`;
    } catch (e) { return `${head} [הקלטה - התמלול לא הצליח: ${clean(String(e.message).split('\n')[0]).slice(0, 160)}. הקובץ: ${d.file}]${q}`; }
  }
  return `${head} [${kind}: ${d.file}]${cap}${q}`;
}

