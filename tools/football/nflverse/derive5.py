"""Career milestones (1970-2025), defensive seasons, playoff defense, playoff-winning QBs and two-point conversions.
Sources (same downloads as derive.py, derive2.py and derive3.py; the CSVs are gitignored):
  nflverse season stats (regular season), 1999-2025, incl. defense (def_tackles_solo, def_tackle_assists, def_fumbles_forced, def_sacks):
    curl -sSL -o stats_player_reg_<year>.csv https://github.com/nflverse/nflverse-data/releases/download/stats_player/stats_player_reg_<year>.csv
  nflverse weekly stats, 1999-2025 (regular season and playoffs):
    curl -sSL -o stats_player_week_<year>.csv https://github.com/nflverse/nflverse-data/releases/download/stats_player/stats_player_week_<year>.csv
  1970-1998 season tables from fantasydatapros/data (Pro-Football-Reference):
    curl -sSL -o fdp_<year>.csv https://raw.githubusercontent.com/fantasydatapros/data/master/yearly/<year>.csv
  nflverse schedules (every game 1999-2025 with scores and each team's starting QB):
    curl -sSL -o games.csv https://github.com/nflverse/nflverse-data/releases/download/schedules/games.csv
Career totals only count seasons inside the year range in each prompt's name (1970-2025, or 1999-2025 for defense).
Run: python3 derive5.py [folder with the CSVs]  -> stat_prompts5.json (same shape as stat_prompts4.json)."""
import csv,json,os,re,glob,sys
HERE=os.path.dirname(os.path.abspath(__file__))
SRC=sys.argv[1] if len(sys.argv)>1 else HERE
TEAM={'ARI':'Cardinals','ATL':'Falcons','BAL':'Ravens','BUF':'Bills','CAR':'Panthers','CHI':'Bears','CIN':'Bengals','CLE':'Browns','DAL':'Cowboys','DEN':'Broncos','DET':'Lions','GB':'Packers','HOU':'Texans','IND':'Colts','JAX':'Jaguars','JAC':'Jaguars','KC':'Chiefs','LA':'Rams','LAR':'Rams','STL':'Rams','LAC':'Chargers','SD':'Chargers','LV':'Raiders','OAK':'Raiders','MIA':'Dolphins','MIN':'Vikings','NE':'Patriots','NO':'Saints','NYG':'Giants','NYJ':'Jets','PHI':'Eagles','PIT':'Steelers','SEA':'Seahawks','SF':'49ers','TB':'Buccaneers','TEN':'Titans','WAS':'Commanders','WSH':'Commanders'}
DGRP={'DE':'DL','DT':'DL','NT':'DL','DL':'DL','LB':'LB','OLB':'LB','ILB':'LB','MLB':'LB','CB':'DB','S':'DB','SS':'DB','FS':'DB','DB':'DB','SAF':'DB'}
FDP_TM={'ARI':'Cardinals','PHO':'Cardinals','ATL':'Falcons','BUF':'Bills','CAR':'Panthers','CHI':'Bears','CIN':'Bengals','CLE':'Browns','DAL':'Cowboys','DEN':'Broncos','DET':'Lions','GNB':'Packers','IND':'Colts','JAX':'Jaguars','KAN':'Chiefs','MIA':'Dolphins','MIN':'Vikings','NOR':'Saints','NWE':'Patriots','BOS':'Patriots','NYG':'Giants','NYJ':'Jets','OAK':'Raiders','RAI':'Raiders','PHI':'Eagles','PIT':'Steelers','RAM':'Rams','SDG':'Chargers','SEA':'Seahawks','SFO':'49ers','TAM':'Buccaneers','TEN':'Titans','WAS':'Commanders'}
def fdp_team(t,y):
    if t=='STL': return 'Cardinals' if y<=1987 else 'Rams'
    if t=='HOU': return 'Titans' if y<=1996 else 'Texans'
    if t=='BAL': return 'Colts' if y<=1983 else 'Ravens'
    return FDP_TM.get(t)
def f(x):
    try: return float(x or 0)
    except: return 0.0
def lk(n): return re.sub(r'[^a-z]','',re.sub(r'\b(jr|sr|ii|iii|iv)\b\.?','',n.lower()))
pinfo={}
def note(pid,name,pos,team,score=0):
    d=pinfo.setdefault(pid,dict(name=name,pos=pos,teams=[],best=0))
    if team and team not in d['teams']: d['teams'].append(team)
    d['best']=max(d['best'],score)
out={}
def put(prompt,hits,info,pos=None):  # hits: {pid: score}; best first
    out[prompt]=dict(info=info,pos=pos,players=sorted(hits,key=lambda i:-hits[i]))

# ---- seasons 1970-2025 (offense): fantasydatapros 1970-1998, nflverse 1999-2025 ----
rows=[]
for p in sorted(glob.glob(os.path.join(SRC,'stats_player_reg_*.csv'))):
    for r in csv.DictReader(open(p)):
        rows.append(dict(id=r['player_id'],name=r['player_display_name'],pos=r['position'],season=int(r['season']),team=TEAM.get(r['recent_team']),
            py=f(r['passing_yards']),ry=f(r['rushing_yards']),rtd=f(r['rushing_tds']),rec=f(r['receptions']),recy=f(r['receiving_yards']),rectd=f(r['receiving_tds']),
            tk=f(r['def_tackles_solo'])+f(r['def_tackle_assists']),ff=f(r['def_fumbles_forced']),sk=f(r['def_sacks']),dint=f(r['def_interceptions'])))
for p in sorted(glob.glob(os.path.join(SRC,'fdp_*.csv'))):
    y=int(re.search(r'(\d{4})',os.path.basename(p)).group(1))
    if y>=1999: continue
    for r in csv.DictReader(open(p)):
        name=re.sub(r'[*+]','',r['Player']).strip();g=lambda k:f(r.get(k))
        pos=r['Pos'] if r['Pos'] in ('QB','RB','WR','TE') else ('QB' if g('PassingAtt')>=100 else 'RB' if g('RushingAtt')>g('Rec') else 'WR')
        rows.append(dict(id='fdp:'+name,name=name,pos=pos,season=y,team=fdp_team(r['Tm'],y),py=g('PassingYds'),ry=g('RushingYds'),rtd=g('RushingTD'),
            rec=g('Rec'),recy=g('ReceivingYds'),rectd=g('ReceivingTD'),tk=0,ff=0,sk=0,dint=0))
# fantasydatapros has no player ids: split a name into separate careers at any 4+ year gap (two players with one name),
# and join the last one to an nflverse id only when that player's nflverse seasons pick up within 2 years
first={}
for x in rows:
    if not x['id'].startswith('fdp:'):
        k=lk(x['name']);first[k]=min(first.get(k,(9999,None)),(x['season'],x['id']))
seg={}
for x in sorted((x for x in rows if x['id'].startswith('fdp:')),key=lambda x:x['season']):
    s=seg.setdefault(x['id'],[[x['season'],x['season'],0]])
    if x['season']-s[-1][1]>=4: s.append([x['season'],x['season'],len(s)])
    s[-1][1]=x['season'];x['_seg']=s[-1]
for x in rows:
    if x['id'].startswith('fdp:'):
        sg=x['_seg'];fs=first.get(lk(x['name']))
        x['id']=fs[1] if fs and sg is seg[x['id']][-1] and fs[0]-sg[1]<=2 else f"{x['id']}:{sg[2]}"
S=f"({min(x['season'] for x in rows)}-{max(x['season'] for x in rows)})"
car={}
for x in rows:
    c=car.setdefault(x['id'],dict(py=0,ry=0,recy=0,rec=0,td=0,sk=0,pos={}))
    for k in ('py','ry','recy','rec','sk'): c[k]+=x[k]
    c['td']+=x['rtd']+x['rectd']
    p=DGRP.get(x['pos'],x['pos']);c['pos'][p]=c['pos'].get(p,0)+1
def career(stat,th,pos=None):
    h={}
    for i,c in car.items():
        if c[stat]>=th and (pos is None or max(c['pos'],key=c['pos'].get)==pos): h[i]=c[stat]
    return h
for x in rows:
    note(x['id'],x['name'],DGRP.get(x['pos'],x['pos']),x['team'],max(x['py']/25,x['ry']/10+x['recy']/10+6*(x['rtd']+x['rectd'])+x['rec'],x['tk']*1.5,x['sk']*20))
put(f"Player with 5,000 career rushing yards {S}",career('ry',5000),'5,000+ career rushing yards')
put(f"Player with 5,000 career receiving yards {S}",career('recy',5000),'5,000+ career receiving yards')
put(f"QB with 20,000 career passing yards {S}",career('py',20000,'QB'),'20,000+ career passing yards','QB')
put(f"Player with 50 career rushing and receiving touchdowns {S}",career('td',50),'50+ career rushing/receiving TDs')
put(f"Player with 400 career catches {S}",career('rec',400),'400+ career catches')
put(f"Tight end with a 60-catch season {S}",{x['id']:x['rec'] for x in rows if x['pos']=='TE' and x['rec']>=60},'60+ catches in a season','TE')
# ---- defense, 1999-2025 (nflverse only) ----
D=[x for x in rows if x['season']>=1999 and x['pos'] in DGRP]
DS=f"({min(x['season'] for x in D)}-{max(x['season'] for x in D)})"
put(f"Defensive player with 100 tackles in a season {DS}",{x['id']:x['tk'] for x in D if x['tk']>=100},'100+ tackles in a season')
put(f"Defensive player who forced 4 fumbles in a season {DS}",{x['id']:x['ff'] for x in D if x['ff']>=4},'4+ forced fumbles in a season')
dc={}
for x in D: dc[x['id']]=dc.get(x['id'],0)+x['sk']
put(f"Defensive player with 40 total sacks {DS}",{i:v for i,v in dc.items() if v>=40},'40+ sacks 1999-2025')
# ---- playoffs and two-point conversions, 1999-2025 (weekly stats) ----
H={k:{} for k in ('psack','pint','p2pt','prtd')}
for p in sorted(glob.glob(os.path.join(SRC,'stats_player_week_*.csv'))):
    for r in csv.DictReader(open(p)):
        st=r['season_type']
        if st not in ('REG','POST'): continue
        pid,pos=r['player_id'],r['position'];hit=[]
        if st=='POST' and pos in DGRP and f(r.get('def_sacks'))>=1: hit.append(('psack',f(r['def_sacks'])))
        if st=='POST' and pos in DGRP and f(r.get('def_interceptions'))>=1: hit.append(('pint',f(r['def_interceptions'])))
        if st=='POST' and pos=='QB' and f(r.get('rushing_tds'))>=1: hit.append(('prtd',f(r['rushing_tds'])))
        two=f(r.get('rushing_2pt_conversions'))+f(r.get('receiving_2pt_conversions'))
        if two>=1: hit.append(('p2pt',two))
        for k,v in hit: H[k][pid]=H[k].get(pid,0)+v
        if hit: note(pid,r['player_display_name'],DGRP.get(pos,pos),TEAM.get(r['team']))
GS="(1999-2025)"
put(f"Defensive player with a sack in a playoff game {GS}",H['psack'],'Playoff sack')
put(f"Defensive player with an interception in a playoff game {GS}",H['pint'],'Playoff interception')
put(f"QB who ran for a touchdown in a playoff game {GS}",H['prtd'],'Playoff rushing TD','QB')
put(f"Player who scored a two-point conversion {GS}",H['p2pt'],'Ran or caught a two-point conversion')
# ---- starting QBs who won a playoff game (schedules) ----
win={}
gp=os.path.join(SRC,'games.csv')
for r in csv.DictReader(open(gp)):
    if r['game_type']=='REG' or not r['result'] or not (1999<=int(r['season'])<=2025): continue
    res=f(r['result'])  # home score minus away score
    if res==0: continue
    side='home' if res>0 else 'away';qid=r[side+'_qb_id']
    if not qid: continue
    win[qid]=win.get(qid,0)+1
    note(qid,r[side+'_qb_name'],'QB',TEAM.get(r[side+'_team']))
put(f"QB who started and won a playoff game {GS}",win,'Started and won a playoff game','QB')
# keep each player's display name from nflverse where we have it
json.dump(dict(players={i:pinfo[i] for i in set(i for v in out.values() for i in v['players'])},prompts=out),open(os.path.join(HERE,'stat_prompts5.json'),'w'))
for k,v in out.items(): print(f"  {len(v['players']):4d} {k}")
