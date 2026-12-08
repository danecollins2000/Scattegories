"""Playoff, Super Bowl, single-game and draft prompts (complete lists for the stated years).
Sources (same downloads as derive2.py; the CSVs are gitignored):
  nflverse weekly stats, 1999-2025 (regular season and playoffs; the Super Bowl is each season's last playoff week):
    curl -sSL -o stats_player_week_<year>.csv https://github.com/nflverse/nflverse-data/releases/download/stats_player/stats_player_week_<year>.csv
  every NFL draft pick 1980-2026 (nflverse, from Pro-Football-Reference):
    curl -sSL -o draft_picks.csv https://github.com/nflverse/nflverse-data/releases/download/draft_picks/draft_picks.csv
Run: python3 derive3.py [folder with the CSVs]  -> stat_prompts3.json (same shape as stat_prompts2.json)."""
import csv,json,os,re,glob,sys
HERE=os.path.dirname(os.path.abspath(__file__))
SRC=sys.argv[1] if len(sys.argv)>1 else HERE
TEAM={'ARI':'Cardinals','ATL':'Falcons','BAL':'Ravens','BUF':'Bills','CAR':'Panthers','CHI':'Bears','CIN':'Bengals','CLE':'Browns','DAL':'Cowboys','DEN':'Broncos','DET':'Lions','GB':'Packers','HOU':'Texans','IND':'Colts','JAX':'Jaguars','JAC':'Jaguars','KC':'Chiefs','LA':'Rams','LAR':'Rams','STL':'Rams','LAC':'Chargers','SD':'Chargers','LV':'Raiders','OAK':'Raiders','MIA':'Dolphins','MIN':'Vikings','NE':'Patriots','NO':'Saints','NYG':'Giants','NYJ':'Jets','PHI':'Eagles','PIT':'Steelers','SEA':'Seahawks','SF':'49ers','TB':'Buccaneers','TEN':'Titans','WAS':'Commanders','WSH':'Commanders'}
DGRP={'DE':'DL','DT':'DL','NT':'DL','DL':'DL','LB':'LB','OLB':'LB','ILB':'LB','MLB':'LB','CB':'DB','S':'DB','SS':'DB','FS':'DB','DB':'DB','SAF':'DB'}
def f(x):
    try: return float(x or 0)
    except: return 0.0
def lk(n): return re.sub(r'[^a-z]','',re.sub(r'\b(jr|sr|ii|iii|iv)\b\.?','',n.lower()))
pinfo={}
def note(pid,name,pos,team,score=0):
    d=pinfo.setdefault(pid,dict(name=name,pos=pos,teams=[],best=0))
    t=TEAM.get(team)
    if t and t not in d['teams']: d['teams'].append(t)
    d['best']=max(d['best'],score)
out={}
def put(prompt,hits,info,pos=None):
    out[prompt]=dict(info=info,pos=pos,players=sorted(hits,key=lambda i:-hits[i]))
H={k:{} for k in ('ptd','qbtd','ry100','recy100','py300','sbtd','rectd3','te100','sk3','qbry100','wr150')}
rows=[];yrs=[]
for p in sorted(glob.glob(os.path.join(SRC,'stats_player_week_*.csv'))):
    yrs.append(int(re.search(r'(\d{4})',os.path.basename(p)).group(1)))
    rows=list(csv.DictReader(open(p)))
    sbw=max((int(r['week']) for r in rows if r['season_type']=='POST'),default=None)
    for r in rows:
        st=r['season_type']
        if st not in ('REG','POST'): continue
        post=st=='POST';sb=post and int(r['week'])==sbw
        pid,name,pos,team=r['player_id'],r['player_display_name'],r['position'],r['team']
        py,ry,recy,ptd=f(r['passing_yards']),f(r['rushing_yards']),f(r['receiving_yards']),f(r['passing_tds'])
        rec_td=f(r['receiving_tds']);td=f(r['rushing_tds'])+rec_td+f(r.get('special_teams_tds'))+f(r.get('def_tds'))
        sk=f(r.get('def_sacks'))
        sc=max(py/25,ry/10,recy/10,sk*20)
        hit=[]
        if post and td>=1: hit.append(('ptd',td))
        if post and pos=='QB' and ptd>=1: hit.append(('qbtd',ptd))
        if post and ry>=100: hit.append(('ry100',ry))
        if post and recy>=100: hit.append(('recy100',recy))
        if post and py>=300: hit.append(('py300',py))
        if sb and td>=1: hit.append(('sbtd',td))
        if rec_td>=3: hit.append(('rectd3',rec_td))
        if pos=='TE' and recy>=100: hit.append(('te100',recy))
        if sk>=3: hit.append(('sk3',sk))
        if pos=='QB' and ry>=100: hit.append(('qbry100',ry))
        if pos=='WR' and recy>=150: hit.append(('wr150',recy))
        for k,v in hit: H[k][pid]=max(H[k].get(pid,0),v)
        if hit: note(pid,name,DGRP.get(pos,pos) if sk>=3 else pos,team,sc)
GS=f"({min(yrs)}-{max(yrs)})"
put(f"Player who scored a touchdown in a playoff game {GS}",H['ptd'],'Scored a playoff touchdown')
put(f"QB who threw a touchdown pass in a playoff game {GS}",H['qbtd'],'Playoff TD pass','QB')
put(f"Player with a 100-yard rushing game in the playoffs {GS}",H['ry100'],'100-yard playoff rushing game')
put(f"Player with a 100-yard receiving game in the playoffs {GS}",H['recy100'],'100-yard playoff receiving game')
# 300-yard playoff passing games, QBs with a 100-yard rushing game, first-round TEs and second-round WRs left out: too few well-known names for many letters
put(f"Player who scored a touchdown in a Super Bowl {GS}",H['sbtd'],'Super Bowl touchdown')
put(f"Player with 3 receiving touchdowns in a game {GS}",H['rectd3'],'3 receiving TDs in a game')
put(f"Tight end with a 100-yard receiving game {GS}",H['te100'],'100-yard receiving game','TE')
put(f"Defensive player with 3 sacks in a game {GS}",H['sk3'],'3+ sacks in a game')
put(f"Receiver with a 150-yard receiving game {GS}",H['wr150'],'150-yard receiving game','WR')
canon={}
for pid,d in pinfo.items(): canon.setdefault(lk(d['name']),pid)
# ---- the draft, 1980-2026 ----
dp=list(csv.DictReader(open(os.path.join(SRC,'draft_picks.csv'))))
DY=f"({min(int(r['season']) for r in dp)}-{max(int(r['season']) for r in dp)})"
D=dict(te1={},lb1={},db1={},dl1={},qb3={},wr2={})
for r in dp:
    pos,rd=r['position'],int(r['round'])
    name=r['pfr_player_name'];pid=canon.get(lk(name),'draft:'+name)
    grp={'FB':'RB','HB':'RB'}.get(pos,DGRP.get(pos,pos))
    sc=f(r['car_av'] or r['w_av'])
    k=None
    if rd==1 and pos=='TE': k='te1'
    elif rd==1 and grp=='LB': k='lb1'
    elif rd==1 and grp=='DB': k='db1'
    elif rd==1 and grp=='DL': k='dl1'
    elif rd>=3 and pos=='QB': k='qb3'
    elif rd==2 and pos=='WR': k='wr2'
    if k: D[k][pid]=max(D[k].get(pid,0),sc+1);note(pid,name,grp,None,sc)
put(f"Linebacker drafted in the first round {DY}",D['lb1'],'First-round pick (LB)')
put(f"Defensive back drafted in the first round {DY}",D['db1'],'First-round pick (DB)')
put(f"Defensive lineman drafted in the first round {DY}",D['dl1'],'First-round pick (DL)')
put(f"QB drafted in round 3 or later {DY}",D['qb3'],'Drafted round 3 or later','QB')
json.dump(dict(players={i:pinfo[i] for i in set(i for v in out.values() for i in v['players'])},prompts=out),open(os.path.join(HERE,'stat_prompts3.json'),'w'))
for k,v in out.items(): print(f"  {len(v['players']):4d} {k}")
