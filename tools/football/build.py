import json,sys,re
sys.path.insert(0,'/home/claude/fb')
from data import *

ents=[];eid={}
def add(disp,info,aliases,kind):
    k=(disp.lower(),kind)
    if k in eid:
        return eid[k]
    eid[k]=len(ents);ents.append([disp,info,sorted(set(a for a in aliases if a)),kind]);return eid[k]

# colleges (dedupe by name)
col={}
for name,al,nick,state,confs,cur in C:
    if name in col: continue
    col[name]=dict(name=name,al=al,nick=nick,state=state,confs=confs,cur=cur)
def col_info(c):
    cur=c['cur'] if c['cur'] not in ('none','D2','FCS') else ('FCS' if c['cur']=='FCS' else 'small school')
    return f"{c['nick']} · {cur} · {c['state']}"
cid={}
for c in col.values():
    cid[c['name']]=add(c['name'],col_info(c),c['al']+[c['name']+' '+c['nick']],'college')

def confs_of(colleges):
    s=[]
    for x in colleges:
        if x in col: s+=col[x]['confs']
    return set(s)
def school_str(colleges):
    out=[]
    for x in colleges:
        if x in col and col[x]['cur'] not in ('none','D2','FCS','Independent'):
            out.append(f"{x} ({'/'.join(dict.fromkeys(col[x]['confs']))})")
        else: out.append(x)
    return ', '.join(out)
POSN={'QB':'QB','RB':'RB','WR':'WR','TE':'TE'}
pl={}
for name,pos,cols,al in P:
    if name in pl: continue
    pl[name]=dict(name=name,pos=pos,cols=cols,al=al)
pid={}
for p in pl.values():
    pid[p['name']]=add(p['name'],f"{p['pos']} · {school_str(p['cols'])}",p['al'],'player')
def person(name,info,al=()):
    if name in pid: return pid[name]
    return add(name,info,list(al),'person')
tid={}
for name,al,conf,sb in T:
    tid[name]=add(name,f"{conf}"+(f" · {sb} Super Bowl win{'s' if sb!=1 else ''}" if sb else " · no Super Bowl wins yet"),al,'team')

keys={}
def key(prompt,t,ids,auth=False):
    ids=list(dict.fromkeys(ids))
    if len(ids)>=4:
        keys[prompt]={'t':t,'ids':ids}
        if auth: keys[prompt]['a']=1

art={'SEC':'an SEC','ACC':'an ACC','Big Ten':'a Big Ten','Big 12':'a Big 12','Pac-12':'a Pac-12'}
for pos,label in [('QB','QB'),('RB','Running back'),('WR','Receiver')]:
    for conf in PLAYER_CONFS:
        ids=[pid[p['name']] for p in pl.values() if p['pos']==pos and conf in confs_of(p['cols'])]
        key(f"{label} who went to {art[conf]} school",'p',ids,True)
        if f"{label} who went to {art[conf]} school" in keys: keys[f"{label} who went to {art[conf]} school"]['pos']=pos
for pos,label in [('QB','QB'),('RB','Running back'),('WR','Receiver'),('TE','Tight end')]:
    names=SB[pos].split('|')[::-1]
    ids=[]
    for n in names:
        if n in pid: ids.append(pid[n])
        else: ids.append(person(n,f"{pos} · Super Bowl champion"))
    key(f"{label} who won a Super Bowl",'p',ids)
    keys[f"{label} who won a Super Bowl"]['pos']=pos
for sch in []:
    ids=[pid[p['name']] for p in pl.values() if sch in p['cols']]
    key(f"NFL players who went to {sch}",'p',ids)
key("Super Bowl MVPs",'p',[person(n,'Super Bowl MVP') for n in SB_MVP.split('|')[::-1]])
key("Heisman Trophy winners",'p',[person(n,'Heisman Trophy winner') for n in HEISMAN.split('|')[::-1]])
key("Coaches who won a Super Bowl",'p',[person(n,'Super Bowl-winning head coach') for n in COACHES.split('|')[::-1]])
key("Football announcers and TV analysts",'p',[person(n,'Broadcaster or analyst') for n in ANNOUNCERS.split('|')])
for conf in CURRENT_CONF_LIST:
    key(f"{conf} schools",'x',[cid[c['name']] for c in col.values() if c['cur']==conf],True)
for typ,nicks in MASCOTS.items():
    key(f"College with a {typ} mascot",'x',[cid[c['name']] for c in col.values() if c['nick'] in nicks],True)
for st in STATES:
    key(f"College football teams from {st}",'x',[cid[c['name']] for c in col.values() if c['state']==st],True)
key("NFL teams",'x',list(tid.values()),True)
key("AFC teams",'x',[tid[n] for n,al,conf,sb in T if conf=='AFC'],True)
key("NFC teams",'x',[tid[n] for n,al,conf,sb in T if conf=='NFC'],True)
key("Teams that have won a Super Bowl",'x',[tid[n] for n,al,conf,sb in T if sb>0],True)
key("Football penalties",'x',[add(x,'Penalty',[],'thing') for x in PENALTIES.split('|')])
key("Football positions",'x',[add(x,'Position',[],'thing') for x in POSITIONS.split('|')])
key("Bowl games",'x',[add(x,'Bowl game',[],'thing') for x in BOWLS.split('|')])

# ---- extra creative verifiable prompts ----
def soft(prompt): 
    if prompt in keys: keys[prompt]['soft']=1
multi=[]
for p in pl.values():
    cols=list(p['cols'])+([JUCO[p['name']]] if JUCO.get(p['name']) else [])
    if len(cols)>1: multi.append(pid[p['name']])
key("Player who went to more than one college",'p',multi); soft("Player who went to more than one college")
for d in (1990,2000,2010,2020):
    ids=[pid[n] for n,(a,b) in QB_YEARS.items() if n in pid and a<=d+9 and b>=d]
    key(f"QB who played in the {d}s",'p',ids,True); 
    if f"QB who played in the {d}s" in keys: keys[f"QB who played in the {d}s"]['pos']='QB'
key("Player who is 6'5\" or taller",'p',[person(n,'Listed 6\'5" or taller') for n in TALL.split('|')]); soft("Player who is 6'5\" or taller")
key("Players who weighed over 300 pounds",'p',[person(n,'Listed over 300 lbs') for n in HEAVY.split('|')]); soft("Players who weighed over 300 pounds")
key("Football player nicknames",'x',[add(nk,real,[],'nick') for nk,real in NICKS])
key("Player who won a Heisman and a Super Bowl",'p',[person(n,'Heisman winner and Super Bowl champ') for n in HEIS_SB.split('|')])
qbs=set(n for n,pp in pl.items() if pp['pos']=='QB')
key("Super Bowl MVP who wasn't a quarterback",'p',[person(n,'Super Bowl MVP') for n in SB_MVP.split('|')[::-1] if n not in qbs],True)
key("NFL team named after an animal",'x',[tid[n] for n in ANIMAL_TEAMS],True)
key("NFL team named after a bird",'x',[tid[n] for n,t in ANIMAL_TEAMS.items() if t=='bird'],True)
key("NFL team that has never won a Super Bowl",'x',[tid[n] for n,al,conf,sb in T if sb==0],True)
key("NFL teams that changed cities",'x',[tid[n] for n in MOVED])
key("College with a color in its nickname",'x',[cid[c['name']] for c in col.values() if any(w in c['nick'].split() or c['nick'].startswith(w) for w in COLOR_WORDS)],True)
def initials_ok(n):
    w=[x for x in re.sub(r"[^A-Za-z ]"," ",n).split() if x.lower() not in ('jr','sr','ii','iii','iv')]
    return len(w)>=2 and w[0][0].lower()==w[-1][0].lower()
key("Football player whose first and last names start with the same letter",'p',[i for i,e in enumerate(ents) if e[3] in ('player','person') and initials_ok(e[0])],True)

creative=[c for c in dict.fromkeys(CREATIVE) if c not in keys]
FB={'ents':ents,'keys':keys}
prompts=list(keys.keys())+creative
open('/home/claude/fb/fb.json','w').write(json.dumps(FB,separators=(',',':')))
open('/home/claude/fb/prompts.json','w').write(json.dumps(prompts))
print('entities',len(ents),'keyed prompts',len(keys),'creative',len(creative),'total',len(prompts),'json KB',round(len(json.dumps(FB,separators=(',',':')))/1024))
for k,v in list(keys.items()):
    print(f"  {len(v['ids']):3d}  {k}")
