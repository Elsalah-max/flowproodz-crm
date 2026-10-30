const fs = require('fs');
const path = require('path');
const motifs = [/\u00c2\u00a9/, /\u00e2\u20ac\u00a2/, /\u00c3/, /\u00e2\u20ac\u201d/, /\u00c2 /];
function scan(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory() && !['node_modules', 'dist', '.pnpm-store'].includes(e.name)) scan(p);
    else if (/\.(tsx|ts)$/i.test(e.name)) {
      try {
        const s = fs.readFileSync(p, 'utf8');
        const lines = s.split('\n');
        lines.forEach((l, i) => {
          motifs.forEach((m) => {
            if (m.test(l)) console.log(p + ':' + (i + 1) + ' ' + l.trim().substring(0, 110));
          });
        });
      } catch {}
    }
  }
}
scan('apps/web/src');
console.log('scan encodage termine');
