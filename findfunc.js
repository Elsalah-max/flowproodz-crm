const fs = require('fs');
const p = 'apps/web/src/routes/_admin.contacts.$contactId.tsx';
const s = fs.readFileSync(p, 'utf8');
const lines = s.split('\n');
for (let i = 0; i < lines.length; i++) {
  if (/function Contact/.test(lines[i])) {
    console.log((i + 1) + ': ' + JSON.stringify(lines[i]));
  }
}
