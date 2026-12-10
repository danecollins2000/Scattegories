import json,sys,re
import os;HERE=os.path.dirname(os.path.abspath(__file__));sys.path.insert(0,HERE)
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
    k=(name.lower(),'person')
    if k in eid: return eid[k]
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

# ---- ball-knower prompts from verified stat lists ----
from data2 import *
def softk(p):
    if p in keys: keys[p]['soft']=1
def posk(p,pos):
    if p in keys: keys[p]['pos']=pos
TEAMS_L=[l.split('|') for l in TEAMS.strip().split('\n') if l.strip()]
tposn={}
def tplayer(pos,name,teams):
    ts=', '.join(TEAMFULL[t].split()[-1] if t!='49ers' else '49ers' for t in teams)
    if name not in pid and (name.lower(),'person') in eid: pid[name]=eid[(name.lower(),'person')];ents[pid[name]][1]=f"{pos} · "+ents[pid[name]][1];ents[pid[name]][3]='player'
    if name in pid:
        e=ents[pid[name]]
        if 'NFL:' not in e[1]: e[1]=e[1]+' · NFL: '+ts
        return pid[name]
    i=add(name,f"{pos} · NFL: {ts}",[],'player');pid[name]=i;return i
tp={}
for pos,name,teams in TEAMS_L:
    tl=teams.split(',');tp[name]=(pos,tl,tplayer(pos,name,tl))
LBL={'QB':'QB','RB':'Running back','WR':'Receiver','TE':'Tight end'}
for div,teams in DIV.items():
    for pos in ('QB','RB','WR','TE'):
        p=f"{LBL[pos]} who played in the {div}"
        key(p,'p',[i for n,(ps,tl,i) in tp.items() if ps==pos and set(tl)&set(teams)]);softk(p);posk(p,pos)
        if p in keys: keys[p]['tm']=[TEAMFULL[t].split()[-1] for t in teams]
for t,full in TEAMFULL.items():
    p=f"Players who played for the {full.replace('Los Angeles ','').replace('Las Vegas ','') if False else full}"
    key(p,'p',[i for n,(ps,tl,i) in tp.items() if t in tl]);softk(p)
    if p in keys: keys[p]['tm']=[full.split()[-1]]
def mvp_info(n):
    yrs=', '.join(str(y) for y,m in MVP if m==n);return f"NFL MVP {yrs}"
key("NFL MVP winners",'p',[person(n,mvp_info(n)) for y,n in reversed(MVP)],True)
key("Defensive Player of the Year winners",'p',[person(n,f"{p} · Defensive Player of the Year "+', '.join(str(y) for y,m,pp in DPOY if m==n)) for y,n,p in reversed(DPOY)],True)
key("Number one overall draft picks",'p',[person(n,f"#1 overall pick {y}") for y,n in reversed(FIRST_PICKS)],True)
key("Players with 10,000 career receiving yards",'p',[person(n,'10,000+ career receiving yards') for n in REC10K.split('|')],True)
key("Running backs with 10,000 career rushing yards",'p',[person(n,'10,000+ career rushing yards') for n in RUSH10K.split('|')],True)
key("QBs with 40,000 career passing yards",'p',[person(n,'40,000+ career passing yards') for n in PASS40K.split('|')],True)
key("Receivers with a 1,500-yard season",'p',[person(n,'1,500-yard receiving season') for n in REC1500.split('|')]);softk("Receivers with a 1,500-yard season");posk("Receivers with a 1,500-yard season",'WR')
key("Running backs with a 1,500-yard rushing season",'p',[person(n,'1,500-yard rushing season') for n in RUSH1500.split('|')]);softk("Running backs with a 1,500-yard rushing season");posk("Running backs with a 1,500-yard rushing season",'RB')

# ---- big knowledge lists: lots of real answers for every letter ----
from data3 import *
def dplayer(pos,name):
    if name in pid: return pid[name]
    k=(name.lower(),'person')
    if k in eid:
        i=eid[k];ents[i][1]=f"{pos} · "+ents[i][1];ents[i][3]='player';pid[name]=i;return i
    i=add(name,f"{pos} · Defense",[],'player');pid[name]=i;return i
dids=[dplayer(*l.split('|')) for l in DEFENDERS.strip().split('\n') if l.strip()]
key("NFL defensive players (any era)",'p',dids);softk("NFL defensive players (any era)")
for pos,label in [('QB','NFL quarterbacks (any era)'),('RB','NFL running backs (any era)'),('WR','NFL wide receivers (any era)'),('TE','NFL tight ends (any era)')]:
    key(label,'p',[i for i,e in enumerate(ents) if e[3]=='player' and str(e[1]).startswith(pos+' ')]);softk(label);posk(label,pos)
key("Football coaches (NFL or college)",'p',[person(n,'Coach') for n in list(dict.fromkeys(COACHES_ALL.split('|')+COACHES.split('|')))]);softk("Football coaches (NFL or college)")
key("NFL kickers and punters",'p',[person(n,'Kicker or punter') for n in KICKERS.split('|')]);softk("NFL kickers and punters")
key("NFL stadiums, past or present",'x',[add(n,'Football stadium',[],'stadium') for n in NFL_STADIUMS.split('|')]);softk("NFL stadiums, past or present")
# College football stadiums removed at the owner's request (too obscure)

# ---- team-by-position prompts ----
from qbstarts import QBSTART
def nname(n):
    return re.sub(r'\b([A-Z])\. ([A-Z])\.', r'\1.\2.', n.strip())
notable=set(pid.values())
nk={re.sub(r'[^a-z]','',n.lower()):n for n in pid}
for pp in pl.values(): ents[pid[pp['name']]].append(list(pp['cols']))  # e[4]: colleges, so wrong-school answers can be caught
for t,lst in QBSTART.items():
    full=TEAMFULL[t];short=full.split()[-1]
    ids=[]
    for n in [nname(x) for x in lst.split(',') if x.strip()]:
        n=nk.get(re.sub(r'[^a-z]','',n.lower()),n)
        if n in pid: i=pid[n]
        else:
            k=(n.lower(),'person')
            if k in eid:
                i=eid[k];ents[i][1]='QB · '+ents[i][1];ents[i][3]='player';pid[n]=i
            else:
                i=add(n,'QB · NFL starter',[],'player');pid[n]=i
        ids.append(i)
    ids=list(dict.fromkeys(ids))
    ids=sorted(ids,key=lambda i:0 if i in notable else 1)
    p=f"QB who started a game for the {full}"
    key(p,'p',ids,True)
    if p in keys: keys[p]['f']=[i for i in ids if i in notable];keys[p]['pos']='QB'
for t,full in TEAMFULL.items():
    for pos in ('RB','WR','TE'):
        p=f"{LBL[pos]} who played for the {full}"
        key(p,'p',[i for n,(ps,tl,i) in tp.items() if ps==pos and t in tl]);softk(p);posk(p,pos)
        if p in keys: keys[p]['tm']=[full.split()[-1]]
# ---- NFL players by college (colleges known for every player in data.py) ----
from collections import Counter
cc=Counter(c for pp in pl.values() for c in pp['cols'])
for sch,n in cc.most_common():
    if n<10 or sch not in col: continue
    p=f"NFL players who went to {sch}"
    key(p,'p',[pid[pp['name']] for pp in pl.values() if sch in pp['cols']]);softk(p)
    if p in keys: keys[p]['cl']=sch
for conf in PLAYER_CONFS:
    p=f"Tight end who went to {art[conf]} school"
    key(p,'p',[pid[pp['name']] for pp in pl.values() if pp['pos']=='TE' and conf in confs_of(pp['cols'])],True);posk(p,'TE')

# ---- awards and stat leaders (complete lists) ----
from data4 import AWARDS
ALIAS={'stevesmith':'Steve Smith Sr.'}
def aperson(n,info):
    n=nname(n);k=re.sub(r'[^a-z]','',n.lower());n=ALIAS.get(k,nk.get(k,n))
    return person(n,info)
for prompt,lst,info in AWARDS:
    key(prompt,'p',[aperson(x,info) for x in lst.split(',') if x.strip()],True)

# ---- fantasy and season-stat prompts from nflverse data (complete for 1999 onward) ----
SJ=json.load(open(os.path.join(HERE,'nflverse','stat_prompts.json')))
def lk(n): return re.sub(r'[^a-z]','',re.sub(r'\b(jr|sr|ii|iii|iv)\b\.?','',n.lower()))
nk2={}
for n,i in pid.items(): nk2.setdefault(lk(n),i)
for i,e in enumerate(ents):
    if e[3] in ('player','person'): nk2.setdefault(lk(e[0]),i)
sid={}
for nid,pi in SJ['players'].items():
    k=lk(pi['name'])
    if k in nk2:
        i=nk2[k];e=ents[i]
        if e[3]=='person': e[1]=f"{pi['pos']} · "+e[1];e[3]='player'
        if 'NFL:' not in e[1] and pi['teams']: e[1]+=' · NFL: '+', '.join(pi['teams'])
    else:
        i=add(pi['name'],f"{pi['pos']} · NFL: "+', '.join(pi['teams']),[],'player');nk2[k]=i
    sid[nid]=i
for prompt,v in SJ['prompts'].items():
    key(prompt,'p',[sid[x] for x in v['players']],True)
    if prompt in keys and v['pos']: keys[prompt]['pos']=v['pos']

# ---- every NFL roster 1970-2025 (nflverse): positions and teams for ~12,000 players ----
RP=json.load(open(os.path.join(HERE,'nflverse','roster_players.json')))
DEFP=['DL','DE','DT','NT','LB','OLB','ILB','MLB','DB','CB','S','SS','FS']
rid=[]
for r in RP:
    k=lk(r['name'])
    if k in nk2:
        i=nk2[k];e=ents[i]
        if e[3]=='person': e[1]=f"{r['pos']} · "+e[1];e[3]='player'
        if 'NFL:' in e[1]:
            have=e[1].split('NFL: ')[1].split(', ');extra_t=[t for t in r['teams'] if t not in have]
            if extra_t: e[1]+=', '+', '.join(extra_t)
        elif r['teams']: e[1]+=' · NFL: '+', '.join(r['teams'])
    else:
        i=add(r['name'],f"{r['pos']} · NFL: "+', '.join(r['teams']),[],'player');nk2[k]=i
    rid.append((r,i))
def teams_of(i):
    s=str(ents[i][1]);return s.split('NFL: ')[1].split(', ') if 'NFL: ' in s else []
def pos_of(i): return str(ents[i][1]).split(' ')[0]
key("NFL defensive players (any era)",'p',dids+[i for r,i in rid if r['pos'] in('DL','LB','DB')]);softk("NFL defensive players (any era)")
if "NFL defensive players (any era)" in keys: keys["NFL defensive players (any era)"]['pg']=DEFP
for pos,label in [('QB','NFL quarterbacks (any era)'),('RB','NFL running backs (any era)'),('WR','NFL wide receivers (any era)'),('TE','NFL tight ends (any era)')]:
    key(label,'p',[i for i,e in enumerate(ents) if e[3]=='player' and str(e[1]).startswith(pos+' ')]);softk(label);posk(label,pos)
key("NFL kickers and punters",'p',[person(n,'Kicker or punter') for n in KICKERS.split('|')]+[i for r,i in rid if r['pos'] in('K','P')]);softk("NFL kickers and punters")
NICK={t:TEAMFULL[t].split()[-1] for t in TEAMFULL}
allp=[i for i,e in enumerate(ents) if e[3]=='player']
for t,full in TEAMFULL.items():
    nick=NICK[t]
    for pos in ('RB','WR','TE'):
        p=f"{LBL[pos]} who played for the {full}"
        key(p,'p',[i for i in allp if pos_of(i)==pos and nick in teams_of(i)]);softk(p);posk(p,pos)
        if p in keys: keys[p]['tm']=[nick]
    p=f"Defensive player who played for the {full}"
    key(p,'p',[i for i in allp if pos_of(i) in DEFP and nick in teams_of(i)]);softk(p)
    if p in keys: keys[p]['tm']=[nick];keys[p]['pg']=DEFP
for div,teams in DIV.items():
    nicks=[NICK[t] for t in teams]
    p=f"Defensive player who played in the {div}"
    key(p,'p',[i for i in allp if pos_of(i) in DEFP and set(teams_of(i))&set(nicks)]);softk(p)
    if p in keys: keys[p]['tm']=nicks;keys[p]['pg']=DEFP
    for pos in ('QB','RB','WR','TE'):
        p=f"{LBL[pos]} who played in the {div}"
        key(p,'p',[i for i in allp if pos_of(i)==pos and set(teams_of(i))&set(nicks)]);softk(p);posk(p,pos)
        if p in keys: keys[p]['tm']=nicks
key("Player who is 6'5\" or taller",'p',[person(n,'Listed 6\'5" or taller') for n in TALL.split('|')]+[i for r,i in rid if r['ht']>=77]);softk("Player who is 6'5\" or taller")
key("Players who weighed over 300 pounds",'p',[person(n,'Listed over 300 lbs') for n in HEAVY.split('|')]+[i for r,i in rid if r['wt']>300]);softk("Players who weighed over 300 pounds")

# ---- career length and journeymen, from every roster 1970-2025 (seasons counted from 1970 on, so soft lists) ----
BEST={}
for nid,pi in SJ['players'].items(): BEST[sid[nid]]=max(BEST.get(sid[nid],0),pi['best'])
STAR=set(pid.values())|set(dids)
RN={i:r['n'] for r,i in rid}
from collections import Counter as _C
_cnt=_C(i for r,i in rid)
def _same(r,i):  # a roster row shared by two same-name players only counts if its position matches the player we know
    if _cnt[i]<2: return True
    p=pos_of(i)
    return r['pos']==p or (p in DEFP and r['pos'] in ('DL','LB','DB'))
rid2=[(r,i) for r,i in rid if _same(r,i)]
def rkey(p,ids,pos=None,pg=None):
    ids=sorted(dict.fromkeys(ids),key=lambda i:(i not in STAR,-BEST.get(i,0),-RN.get(i,0)))  # best-known first, for top answers
    key(p,'p',ids);softk(p)
    if pos: posk(p,pos)
    if pg and p in keys: keys[p]['pg']=pg
def rpos(r,i,pos): return pos_of(i)==pos
rkey("Player who played 15 or more NFL seasons",[i for r,i in rid2 if r['n']>=15 and r['pos'] not in('K','P')])
rkey("QB who played 12 or more NFL seasons",[i for r,i in rid2 if r['n']>=12 and rpos(r,i,'QB')],'QB')
rkey("Receiver who played 12 or more NFL seasons",[i for r,i in rid2 if r['n']>=12 and rpos(r,i,'WR')],'WR')
rkey("Running back who played 10 or more NFL seasons",[i for r,i in rid2 if r['n']>=10 and rpos(r,i,'RB')],'RB')
rkey("Defensive player who played 13 or more NFL seasons",[i for r,i in rid2 if r['n']>=13 and pos_of(i) in DEFP],pg=DEFP)
rkey("Player who played for 5 or more NFL teams",[i for r,i in rid2 if len(r['teams'])>=5])
rkey("QB who played for 4 or more NFL teams",[i for r,i in rid2 if len(r['teams'])>=4 and rpos(r,i,'QB')],'QB')
rkey("Receiver who played for 4 or more NFL teams",[i for r,i in rid2 if len(r['teams'])>=4 and rpos(r,i,'WR')],'WR')
rkey("Player who spent a 10+ season career with one team",[i for r,i in rid2 if r['n']>=10 and len(r['teams'])==1 and r['pos'] not in('K','P')])
rkey("Defensive player who played for 5 or more NFL teams",[i for r,i in rid2 if len(r['teams'])>=5 and pos_of(i) in DEFP],pg=DEFP)

# ---- players by decade, from every roster 1970-2025 (soft lists: a player counts if any season fell in that decade) ----
def indec(r,d): return r['first']<=d+9 and r['last']>=d
rkey("QB who played in the 1980s",[i for r,i in rid2 if indec(r,1980) and rpos(r,i,'QB')],'QB')
for d in (1980,1990,2000,2010):
    rkey(f"Running back who played in the {d}s",[i for r,i in rid2 if indec(r,d) and rpos(r,i,'RB')],'RB')
    rkey(f"Receiver who played in the {d}s",[i for r,i in rid2 if indec(r,d) and rpos(r,i,'WR')],'WR')
    rkey(f"Defensive player who played in the {d}s",[i for r,i in rid2 if indec(r,d) and pos_of(i) in DEFP],pg=DEFP)
rkey("Tight end who played in the 2010s",[i for r,i in rid2 if indec(r,2010) and rpos(r,i,'TE')],'TE')  # TE lists for older decades were too thin

# ---- single-game feats, defensive seasons, picks-thrown seasons and the draft (nflverse/derive2.py, complete lists) ----
SJ2=json.load(open(os.path.join(HERE,'nflverse','stat_prompts2.json')))
sid2={}
for nid,pi in SJ2['players'].items():
    k=lk(pi['name'])
    if k in nk2:
        i=nk2[k];e=ents[i]
        if e[3]=='person': e[1]=f"{pi['pos']} · "+e[1];e[3]='player'
        if pi['teams']:
            if 'NFL:' in e[1]:
                have=e[1].split('NFL: ')[1].split(', ');extra_t=[t for t in pi['teams'] if t not in have]
                if extra_t: e[1]+=', '+', '.join(extra_t)
            else: e[1]+=' · NFL: '+', '.join(pi['teams'])
    else:
        i=add(pi['name'],f"{pi['pos']} · "+(('NFL: '+', '.join(pi['teams'])) if pi['teams'] else 'NFL'),[],'player');nk2[k]=i
    sid2[nid]=i
for prompt,v in SJ2['prompts'].items():
    key(prompt,'p',[sid2[x] for x in v['players']],True)
    if prompt not in keys: continue
    if v['pos']: keys[prompt]['pos']=v['pos']
    if prompt.startswith('Defensive player'): keys[prompt]['pg']=DEFP
    if prompt.startswith('Pro Bowler'): keys[prompt].pop('a',None);keys[prompt]['soft']=1  # Pro Bowl counts can lag a season behind

# ---- playoffs, Super Bowl touchdowns, more single-game feats and first-round picks by position (nflverse/derive3.py, complete lists) ----
SJ3=json.load(open(os.path.join(HERE,'nflverse','stat_prompts3.json')))
PG3={'Linebacker':['LB','OLB','ILB','MLB'],'Defensive back':['DB','CB','S','SS','FS'],'Defensive lineman':['DL','DE','DT','NT'],'Defensive player':DEFP}
sid3={}
for nid,pi in SJ3['players'].items():
    k=lk(pi['name'])
    if k in nk2:
        i=nk2[k];e=ents[i]
        if e[3]=='person': e[1]=f"{pi['pos']} · "+e[1];e[3]='player'
        if pi['teams']:
            if 'NFL:' in e[1]:
                have=e[1].split('NFL: ')[1].split(', ');extra_t=[t for t in pi['teams'] if t not in have]
                if extra_t: e[1]+=', '+', '.join(extra_t)
            else: e[1]+=' · NFL: '+', '.join(pi['teams'])
    else:
        i=add(pi['name'],f"{pi['pos']} · "+(('NFL: '+', '.join(pi['teams'])) if pi['teams'] else 'NFL'),[],'player');nk2[k]=i
    sid3[nid]=i
for prompt,v in SJ3['prompts'].items():
    key(prompt,'p',[sid3[x] for x in v['players']],True)
    if prompt not in keys: continue
    if v['pos']: keys[prompt]['pos']=v['pos']
    for lab,pg in PG3.items():
        if prompt.startswith(lab): keys[prompt]['pg']=pg

# ---- more single-game feats, defensive/return touchdowns, conference-championship scorers (nflverse/derive4.py, complete lists) ----
SJ4=json.load(open(os.path.join(HERE,'nflverse','stat_prompts4.json')))
DROP4=set()  # prompts with too few well-known answers per letter
sid4={}
for nid,pi in SJ4['players'].items():
    k=lk(pi['name'])
    if k in nk2:
        i=nk2[k];e=ents[i]
        if e[3]=='person': e[1]=f"{pi['pos']} · "+e[1];e[3]='player'
        if pi['teams']:
            if 'NFL:' in e[1]:
                have=e[1].split('NFL: ')[1].split(', ');extra_t=[t for t in pi['teams'] if t not in have]
                if extra_t: e[1]+=', '+', '.join(extra_t)
            else: e[1]+=' · NFL: '+', '.join(pi['teams'])
    else:
        i=add(pi['name'],f"{pi['pos']} · "+(('NFL: '+', '.join(pi['teams'])) if pi['teams'] else 'NFL'),[],'player');nk2[k]=i
    sid4[nid]=i
for prompt,v in SJ4['prompts'].items():
    if prompt in DROP4: continue
    key(prompt,'p',[sid4[x] for x in v['players']],True)
    if prompt not in keys: continue
    if v['pos']: keys[prompt]['pos']=v['pos']
    if prompt.startswith('Defensive player'): keys[prompt]['pg']=DEFP

# ---- career milestones, defensive seasons, playoff defense, playoff-winning QBs, two-point conversions (nflverse/derive5.py, complete lists) ----
SJ5=json.load(open(os.path.join(HERE,'nflverse','stat_prompts5.json')))
DROP5={"QB who ran for a touchdown in a playoff game (1999-2025)"}  # prompts with too few well-known answers per letter
sid5={}
for nid,pi in SJ5['players'].items():
    k=lk(pi['name'])
    if k in nk2:
        i=nk2[k];e=ents[i]
        if e[3]=='person': e[1]=f"{pi['pos']} · "+e[1];e[3]='player'
        if pi['teams']:
            if 'NFL:' in e[1]:
                have=e[1].split('NFL: ')[1].split(', ');extra_t=[t for t in pi['teams'] if t not in have]
                if extra_t: e[1]+=', '+', '.join(extra_t)
            else: e[1]+=' · NFL: '+', '.join(pi['teams'])
    else:
        i=add(pi['name'],f"{pi['pos']} · "+(('NFL: '+', '.join(pi['teams'])) if pi['teams'] else 'NFL'),[],'player');nk2[k]=i
    sid5[nid]=i
for prompt,v in SJ5['prompts'].items():
    if prompt in DROP5: continue
    key(prompt,'p',[sid5[x] for x in v['players']],True)
    if prompt not in keys: continue
    if v['pos']: keys[prompt]['pos']=v['pos']
    if prompt.startswith('Defensive player'): keys[prompt]['pg']=DEFP

# ---- "gettable" answers: people most fans would actually name ----
FAMOUS=set(pid[pp['name']] for pp in pl.values())|set(i for n,(ps,tl,i) in tp.items())|set(dids)
FAMOUS|=set(eid[(n.lower(),'person')] for n in list(dict.fromkeys(COACHES_ALL.split('|')+COACHES.split('|')))+KICKERS.split('|') if (n.lower(),'person') in eid)
for nid,pi in SJ['players'].items():
    if pi['best']>=280: FAMOUS.add(sid[nid])
for r,i in rid:
    if r['n']>=10: FAMOUS.add(i)  # 10+ seasons in the league
for k,v in keys.items():
    if 'f' in v: continue
    if v['ids'] and all(ents[i][3] in ('player','person') for i in v['ids']):
        fam=[i for i in v['ids'] if i in FAMOUS]
        v['ids']=fam+[i for i in v['ids'] if i not in FAMOUS]
        v['f']=fam

# rank colleges by how well known they are: power conferences, then the rest of FBS, then smaller schools.
# a college prompt only counts the FBS schools when deciding if a letter has enough answers ("f").
TIER={'SEC':0,'Big Ten':0,'ACC':0,'Big 12':0,'Pac-12':0,'Independent':0,'AAC':1,'Sun Belt':1,'MAC':1,'Mountain West':1,'C-USA':1}
coll_tier={cid[c['name']]:TIER.get(c['cur'],2) for c in col.values()}
for k,v in keys.items():
    if v['ids'] and all(i in coll_tier for i in v['ids']):
        v['ids']=sorted(v['ids'],key=lambda i:coll_tier[i])
        v['f']=[i for i in v['ids'] if coll_tier[i]<2]

creative=[c for c in dict.fromkeys(CREATIVE) if c not in keys]
FB={'ents':ents,'keys':keys}
prompts=list(keys.keys()) # football is stats and knowledge only: no stat-free prompts
open(os.path.join(HERE,'fb.json'),'w').write(json.dumps(FB,separators=(',',':')))
open(os.path.join(HERE,'prompts.json'),'w').write(json.dumps(prompts))
print('entities',len(ents),'keyed prompts',len(keys),'creative',len(creative),'total',len(prompts),'json KB',round(len(json.dumps(FB,separators=(',',':')))/1024))
for k,v in list(keys.items()):
    print(f"  {len(v['ids']):3d}  {k}")
