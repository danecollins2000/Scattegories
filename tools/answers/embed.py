"""Put the answer bank into both game files.
Run from anywhere: python3 tools/answers/build_ab.py && python3 tools/answers/embed.py
Updates index.html (website) and claude-version.html (the Claude artifact's page)."""
import json,os
HERE=os.path.dirname(os.path.abspath(__file__));ROOT=os.path.dirname(os.path.dirname(HERE))
ab=json.load(open(os.path.join(HERE,'ab.json')));AB=ab['ab'];D=ab['decks']
fbkeys=json.load(open(os.path.join(ROOT,'tools/football/fb.json')))['keys']
sports=[k for k in json.load(open(os.path.join(ROOT,'tools/football/prompts.json'))) if k in fbkeys] # stats/knowledge prompts only
def rep_arr(s,name,arr):
    i=s.index('const '+name+'=[');j=s.index('];',i)+2
    return s[:i]+'const '+name+'='+json.dumps(arr,ensure_ascii=False)+';'+s[j:]
for f in ['index.html','claude-version.html']:
    p=os.path.join(ROOT,f);s=open(p).read()
    s=rep_arr(s,'BANK',D['classic']);s=rep_arr(s,'ADULT',D['adult']);s=rep_arr(s,'SPORTS',sports)
    i=s.index('const AB={');j=s.index(';const ABL={};',i)
    s=s[:i]+'const AB='+json.dumps(AB,ensure_ascii=False)+s[j:]
    open(p,'w').write(s)
print('classic',len(D['classic']),'adult',len(D['adult']),'football',len(sports))
