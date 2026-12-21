'use strict';
// Aufruf: npm run check  (prüft alle Dateien in questions/)
const fs = require('fs');
const path = require('path');
const { validateSet } = require('../lib/validate');
const dir = path.join(__dirname, '..', 'questions');
let bad = 0;
for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.json'))) {
  let errs;
  try { errs = validateSet(JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'))); } catch (e) { errs = ['JSON ungültig: ' + e.message]; }
  console.log(errs.length ? `✗ ${f}\n  - ${errs.join('\n  - ')}` : `✓ ${f}`);
  bad += errs.length ? 1 : 0;
}
process.exit(bad ? 1 : 0);
