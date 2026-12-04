import json,re,unicodedata,glob,os
HERE=os.path.dirname(os.path.abspath(__file__))
STD='ABCDFGHLMNPRSTW'
TH=2;MINL=7
DROP_PROMPTS={'Things that wiggle',"Things you'd find in a hooker's car",'Pickup lines'}
DROP_ANS={'Vibrator':['Things that need batteries'],'Wet Dream':None,'Adolf':None,'Iphones':None,'Iphone':None,'Indian Jones':None}
def fl(s):
    s=unicodedata.normalize('NFD',s);s=re.sub(r'[̀-ͯ]','',s);s=re.sub(r'^(the|a|an)\s+','',s,flags=re.I)
    m=re.search(r'[A-Za-z]',s);return m.group(0).upper() if m else ''
decks={};out={}
CUTS=set(l.strip() for l in open(os.path.join(HERE,'cuts.txt')) if l.strip() and not l.startswith('#')) if os.path.exists(os.path.join(HERE,'cuts.txt')) else set()
import os
SUP={}
for f in sorted(glob.glob(os.path.join(HERE,'deep_*.txt'))):
    for line in open(f):
        if '::' not in line: continue
        p,a=[x.strip() for x in line.split('::',1)]
        SUP.setdefault(p,[]).extend(x.strip() for x in a.split(',') if x.strip())
for deck,files in [('classic',sorted(glob.glob(os.path.join(HERE,'classic*.txt')))),('adult',sorted(glob.glob(os.path.join(HERE,'adult*.txt')))),('sports',sorted(glob.glob(os.path.join(HERE,'football*.txt'))))]:
    decks[deck]=[];acc={}
    for f in files:
        if not os.path.exists(f): continue
        for line in open(f):
            if '::' not in line: continue
            p,a=[x.strip() for x in line.split('::',1)]
            acc.setdefault(p,[]).extend(x.strip() for x in a.split(',') if x.strip() and '...' not in x)
    for p in acc: acc[p].extend(SUP.get(p,[]))
    for p,ans in acc.items():
            if p in DROP_PROMPTS or p in CUTS or p in out: continue
            ans=[('Indiana Jones' if x=='Indian Jones' else x) for x in ans]
            ans=[x for x in ans if not (x in DROP_ANS and (DROP_ANS[x] is None or p in DROP_ANS[x]))]
            seen=set();ans=[x for x in ans if not (x.lower() in seen or seen.add(x.lower()))]
            cov={L:sum(1 for x in ans if fl(x)==L) for L in STD}
            good=sum(1 for L in STD if cov[L]>=TH)
            if good<MINL: print(f'DROP {deck}: {p} ({good} letters)'); continue
            out[p]=ans; decks[deck].append(p)
json.dump({'ab':out,'decks':decks},open(os.path.join(HERE,'ab.json'),'w'),ensure_ascii=False)
for d,ps in decks.items():
    per={L:sum(1 for p in ps if sum(1 for x in out[p] if fl(x)==L)>=TH) for L in STD}
    print(d,len(ps),'prompts | usable per letter:',' '.join(f'{L}{n}' for L,n in per.items()))
print('KB',len(json.dumps(out))//1024)
