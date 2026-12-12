#!/bin/bash
# SessionStart בענן: מכין את "המחשב" של המכונה תוך שנייה. טעינת הכלים (sharp וכו') רצה ברקע, כדי שהתשובה הראשונה לא תחכה.
D="${CLAUDE_PROJECT_DIR:-$(cd "$(dirname "$0")/.." && pwd)}"
# רק אם אין שם כלום (בענן). במחשב של בעל העסק זו התיקייה האמיתית שלו - לא נוגעים
[ -e "$HOME/campaign-machine" ] || [ -L "$HOME/campaign-machine" ] || ln -s "$D" "$HOME/campaign-machine"
mkdir -p "$D/tmp" "$D/whatsapp"
# הכלים כבר שם (הסביבה שמרה אותם מריצה קודמת): מסמנים "מוכנים" מיד, כדי שאף אחד לא יחכה לסימן שלא יגיע
if [ -d "$D/engine/node_modules/sharp" ]; then
  [ -f /tmp/cm-npm.done ] || echo "0 0" > /tmp/cm-npm.done
elif [ -f "$D/engine/package.json" ] && [ ! -f /tmp/cm-npm.started ]; then
  touch /tmp/cm-npm.started
  nohup bash -c "S=\$(date +%s); cd '$D/engine' && npm ci --no-audit --no-fund --ignore-scripts --loglevel=error > /tmp/cm-npm.log 2>&1; echo \"\$? \$(( \$(date +%s) - S ))\" > /tmp/cm-npm.done" < /dev/null > /dev/null 2>&1 &
  disown || true
fi
# המכונה עצמה יורדת מהשרת ב-node cloud/start.mjs (עם הכרטיס). אם עדיין אין אותה כאן - הכלים נטענים אחרי שהיא יורדת
echo "ספיד קמפיין בענן: תיקיית העבודה ~/campaign-machine."
