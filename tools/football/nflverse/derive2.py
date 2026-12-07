"""More stat prompts: single-game feats, defensive seasons, interception-throwing QBs, and the NFL draft.
Sources (all download fine from the sandbox; the CSVs are gitignored):
  nflverse weekly stats, one file per season (regular season and playoffs), 1999-2025:
    curl -sSL -o stats_player_week_<year>.csv https://github.com/nflverse/nflverse-data/releases/download/stats_player/stats_player_week_<year>.csv
  nflverse season stats (regular season), 1999-2025, incl. defense (def_sacks, def_interceptions):
    curl -sSL -o stats_player_reg_<year>.csv https://github.com/nflverse/nflverse-data/releases/download/stats_player/stats_player_reg_<year>.csv
  1970-1998 season tables from fantasydatapros/data (Pro-Football-Reference), same files derive.py uses:
    curl -sSL -o fdp_<year>.csv https://raw.githubusercontent.com/fantasydatapros/data/master/yearly/<year>.csv
  every NFL draft pick 1980-2026 (nflverse, from Pro-Football-Reference):
    curl -sSL -o draft_picks.csv https://github.com/nflverse/nflverse-data/releases/download/draft_picks/draft_picks.csv
Run: python3 derive2.py [folder with the CSVs]  -> stat_prompts2.json (same shape as stat_prompts.json)."""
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
    t=TEAM.get(team) if team in TEAM else (team if team in TEAM.values() else None)
    if t and t not in d['teams']: d['teams'].append(t)
    d['best']=max(d['best'],score)
out={}
def put(prompt,hits,info,pos=None):  # hits: {pid: score}; best first
    out[prompt]=dict(info=info,pos=pos,players=sorted(hits,key=lambda i:-hits[i]))
# ---- single games, 1999-2025 (regular season and playoffs) ----
G=dict(py400={},ry200={},recy200={},ptd5={},td3={})
yrs=[]
for p in sorted(glob.glob(os.path.join(SRC,'stats_player_week_*.csv'))):
    yrs.append(int(re.search(r'(\d{4})',os.path.basename(p)).group(1)))
    for r in csv.DictReader(open(p)):
        if r['season_type'] not in ('REG','POST'): continue
        pid,name,pos,team=r['player_id'],r['player_display_name'],r['position'],r['team']
        py,ry,recy,ptd=f(r['passing_yards']),f(r['rushing_yards']),f(r['receiving_yards']),f(r['passing_tds'])
        td=f(r['rushing_tds'])+f(r['receiving_tds'])+f(r.get('special_teams_tds'))+f(r.get('def_tds'))
        hit=False
        for k,v,cut in (('py400',py,400),('ry200',ry,200),('recy200',recy,200),('ptd5',ptd,5),('td3',td,3)):
            if v>=cut: G[k][pid]=max(G[k].get(pid,0),v);hit=True
        if hit: note(pid,name,pos,team,max(py/25,ry/10,recy/10))
GS=f"({min(yrs)}-{max(yrs)})"
put(f"QB with a 400-yard passing game {GS}",G['py400'],'400-yard passing game','QB')
put(f"Player with a 200-yard rushing game {GS}",G['ry200'],'200-yard rushing game')
# 200-yard receiving games left out: too few well-known names for half the letters
put(f"QB who threw 5 touchdown passes in a game {GS}",G['ptd5'],'5 TD passes in a game','QB')
put(f"Player who scored 3 touchdowns in a game {GS}",G['td3'],'3 touchdowns in a game')
# ---- seasons: defense 1999-2025, interceptions thrown 1970-2025 ----
sacks,dints,ints20,rtd12={},{},{},{}
syrs=[]
for p in sorted(glob.glob(os.path.join(SRC,'stats_player_reg_*.csv'))):
    syrs.append(int(re.search(r'(\d{4})',os.path.basename(p)).group(1)))
    for r in csv.DictReader(open(p)):
        if r['season_type']!='REG': continue
        pid,name,pos,team=r['player_id'],r['player_display_name'],r['position'],r['recent_team']
        sk,di,pi,rt=f(r['def_sacks']),f(r['def_interceptions']),f(r['passing_interceptions']),f(r['rushing_tds'])
        if sk>=10: sacks[pid]=max(sacks.get(pid,0),sk);note(pid,name,DGRP.get(pos,pos),team,sk*20)
        if di>=6: dints[pid]=max(dints.get(pid,0),di);note(pid,name,DGRP.get(pos,pos),team,di*30)
        if pi>=20: ints20[pid]=max(ints20.get(pid,0),pi);note(pid,name,pos,team,f(r['fantasy_points']))
        if rt>=12: rtd12[pid]=max(rtd12.get(pid,0),rt);note(pid,name,pos,team,f(r['fantasy_points_ppr']))
canon={}
for pid,d in pinfo.items(): canon.setdefault(lk(d['name']),pid)
FDP_TM={'ARI':'Cardinals','PHO':'Cardinals','ATL':'Falcons','BUF':'Bills','CAR':'Panthers','CHI':'Bears','CIN':'Bengals','CLE':'Browns','DAL':'Cowboys','DEN':'Broncos','DET':'Lions','GNB':'Packers','IND':'Colts','JAX':'Jaguars','KAN':'Chiefs','MIA':'Dolphins','MIN':'Vikings','NOR':'Saints','NWE':'Patriots','BOS':'Patriots','NYG':'Giants','NYJ':'Jets','OAK':'Raiders','RAI':'Raiders','PHI':'Eagles','PIT':'Steelers','RAM':'Rams','SDG':'Chargers','SEA':'Seahawks','SFO':'49ers','TAM':'Buccaneers','TEN':'Titans','WAS':'Commanders'}
def fdp_team(t,y):
    if t=='STL': return 'Cardinals' if y<=1987 else 'Rams'
    if t=='HOU': return 'Titans' if y<=1996 else 'Texans'
    if t=='BAL': return 'Colts' if y<=1983 else 'Ravens'
    return FDP_TM.get(t)
fy=[]
for p in sorted(glob.glob(os.path.join(SRC,'fdp_*.csv'))):
    y=int(re.search(r'(\d{4})',os.path.basename(p)).group(1))
    if y>=1999: continue
    fy.append(y)
    for r in csv.DictReader(open(p)):
        name=re.sub(r'[*+]','',r['Player']).strip()
        pos=r['Pos'] if r['Pos'] in ('QB','RB','WR','TE') else ('QB' if f(r.get('PassingAtt'))>=100 else 'RB')
        pid=canon.get(lk(name),'fdp:'+name)
        if f(r.get('Int'))>=20 and f(r.get('PassingAtt'))>=100:
            ints20[pid]=max(ints20.get(pid,0),f(r['Int']));note(pid,name,pos,fdp_team(r['Tm'],y),f(r.get('FantasyPoints')))
        if f(r.get('RushingTD'))>=12:
            rtd12[pid]=max(rtd12.get(pid,0),f(r['RushingTD']));note(pid,name,pos,fdp_team(r['Tm'],y),f(r.get('FantasyPoints')))
SS=f"({min(syrs)}-{max(syrs)})";LS=f"({min(fy+syrs)}-{max(syrs)})"
put(f"Defensive player with a 10-sack season {SS}",sacks,'10+ sacks in a season')
put(f"Defensive player with a 6-interception season {SS}",dints,'6+ interceptions in a season')
put(f"QB who threw 20 interceptions in a season {LS}",ints20,'20+ interceptions thrown in a season','QB')
put(f"Player with 12 rushing touchdowns in a season {LS}",rtd12,'12+ rushing TDs in a season')
# ---- the draft, 1980-2026 ----
dp=list(csv.DictReader(open(os.path.join(SRC,'draft_picks.csv'))))
DY=f"({min(int(r['season']) for r in dp)}-{max(int(r['season']) for r in dp)})"
D=dict(qb1={},rb1={},wr1={},def10={},late={})
for r in dp:
    pos,rd,pk=r['position'],int(r['round']),int(r['pick'])
    name=r['pfr_player_name'];pid=canon.get(lk(name),'draft:'+name)
    grp={'FB':'RB','HB':'RB'}.get(pos,DGRP.get(pos,pos))
    sc=f(r['car_av'] or r['w_av'])
    k=None
    if rd==1 and pos=='QB': k='qb1'
    elif rd==1 and grp=='RB': k='rb1'
    elif rd==1 and pos=='WR': k='wr1'
    elif pk<=10 and grp in ('DL','LB','DB'): k='def10'
    if k: D[k][pid]=max(D[k].get(pid,0),sc+1);note(pid,name,grp,None,sc)  # drafting team left out: some never played for it
    if rd>=5 and f(r['probowls'])>=1 and grp not in ('K','P','LS'):
        D['late'][pid]=max(D['late'].get(pid,0),sc+1);note(pid,name,grp,None,sc)  # drafting team left out: some never played for it
put(f"QB drafted in the first round {DY}",D['qb1'],'First-round pick','QB')
put(f"Running back drafted in the first round {DY}",D['rb1'],'First-round pick','RB')
put(f"Receiver drafted in the first round {DY}",D['wr1'],'First-round pick','WR')
put(f"Defensive player drafted in the top 10 {DY}",D['def10'],'Top-10 pick')
put(f"Pro Bowler who was drafted in round 5 or later {DY}",D['late'],'Pro Bowler, drafted round 5 or later')
json.dump(dict(players={i:pinfo[i] for i in set(i for v in out.values() for i in v['players'])},prompts=out),open(os.path.join(HERE,'stat_prompts2.json'),'w'))
for k,v in out.items(): print(f"  {len(v['players']):4d} {k}")
