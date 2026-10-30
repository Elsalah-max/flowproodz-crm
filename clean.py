import re,os
def clean(p,rm):
    if not os.path.exists(p): return
    with open(p,encoding='utf-8',errors='ignore') as f: s=f.read()
    for r in rm:
        s=re.sub(r'\\b'+re.escape(r)+r'\\b\\s*,?\\s*','',s)
    s=re.sub(r'import\\s+\\{\\s*,?\\s*\\}\\s+from\\s+[^\\n]+\\n?','',s)
    with open(p,'w',encoding='utf-8') as f: f.write(s)
clean('apps/web/src/components/companies/companies-columns.tsx',['Building2Icon'])
clean('apps/web/src/components/companies/details/company-activity-card.tsx',['CalendarClockIcon'])
clean('apps/web/src/components/deals/deals-columns.tsx',['UserRoundIcon'])
clean('apps/web/src/components/settings/billing-settings.tsx',['ArrowUpRight','ExternalLink','Receipt'])
clean('apps/web/src/components/settings/security-settings.tsx',['Copy'])
