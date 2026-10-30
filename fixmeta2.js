const fs=require('fs');
const p='apps/web/src/routes/__root.tsx';
let s=fs.readFileSync(p,'utf8');
s=s.replace(/CRM conversationnel B2B pour piloter contacts, entreprises, opportunitÃ©s et activitÃ©s\./g, 'CRM conversationnel pour suivre vos clients, vos opportunitÃ©s et vos Ã©quipes.');
fs.writeFileSync(p,s);
console.log(s.includes('CRM conversationnel pour suivre'));
