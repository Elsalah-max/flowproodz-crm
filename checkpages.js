const fs = require('fs');
const files = [
  '_admin.contacts.$contactId',
  '_admin.companies.$companyId',
  '_admin.activities.index',
  '_admin.contacts.index',
  '_admin.companies.index',
  '_admin.deals.index',
  '_admin.team',
  '_admin.settings',
];
for (const f of files) {
  const p = 'apps/web/src/routes/' + f + '.tsx';
  if (!fs.existsSync(p)) { console.log('MISSING', p); continue; }
  const s = fs.readFileSync(p, 'utf8');
  const m = s.match(/function (\w+)Page|const (\w+)Page\s*=/);
  console.log(p, '->', m ? (m[1] || m[2]) : 'no page func');
}
