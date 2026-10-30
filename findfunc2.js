const fs = require('fs');
const files = [
  'apps/web/src/routes/_admin.companies.$companyId.tsx',
  'apps/web/src/routes/_admin.deals.pipeline.tsx',
  'apps/web/src/routes/_admin.activities.index.tsx',
  'apps/web/src/routes/_admin.deals.index.tsx',
];
for (const p of files) {
  const s = fs.readFileSync(p, 'utf8');
  const lines = s.split('\n');
  console.log('=== ' + p);
  for (let i = 0; i < lines.length; i++) {
    if (/^(export\s+)?function [A-Z]/.test(lines[i])) {
      console.log('  ' + (i + 1) + ': ' + lines[i].trim());
    }
  }
}
