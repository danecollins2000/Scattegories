"""More single-game feats, defensive and return touchdowns, and conference-championship scorers (complete lists for 1999-2025).
Source (same download as derive3.py; the CSVs are gitignored):
  nflverse weekly stats, 1999-2025 (regular season and playoffs; the Super Bowl is each season's last playoff week,
  the conference championships the week before it):
    curl -sSL -o stats_player_week_<year>.csv https://github.com/nflverse/nflverse-data/releases/download/stats_player/stats_player_week_<year>.csv
Run: python3 derive4.py [folder with the CSVs]  -> stat_prompts4.json (same shape as stat_prompts3.json)."""
import csv,json,os,re,glob,sys
HERE=os.path.dirname(os.path.abspath(__file__))
SRC=sys.argv[1] if len(sys.argv)>1 else HERE
TEAM={'ARI':'Cardinals','ATL':'Falcons','BAL':'Ravens','BUF':'Bills','CAR':'Panthers','CHI':'Bears','CIN':'Bengals','CLE':'Browns','DAL':'Cowboys','DEN':'Broncos','DET':'Lions','GB':'Packers','HOU':'Texans','IND':'Colts','JAX':'Jaguars','JAC':'Jaguars','KC':'Chiefs','LA':'Rams','LAR':'Rams','STL':'Rams','LAC':'Chargers','SD':'Chargers','LV':'Raiders','OAK':'Raiders','MIA':'Dolphins','MIN':'Vikings','NE':'Patriots','NO':'Saints','NYG':'Giants','NYJ':'Jets','PHI':'Eagles','PIT':'Steelers','SEA':'Seahawks','SF':'49ers','TB':'Buccaneers','TEN':'Titans','WAS':'Commanders','WSH':'Commanders'}
DGRP={'DE':'DL','DT':'DL','NT':'DL','DL':'DL','LB':'LB','OLB':'LB','ILB':'LB','MLB':'LB','CB':'DB','S':'DB','SS':'DB','FS':'DB','DB':'DB','SAF':'DB'}
def f(x):
    try: return float(x or 0)
    except: return 0.0
pinfo={}
def note(pid,name,pos,team,score=0):
    d=pinfo.setdefault(pid,dict(name=name,pos=pos,teams=[],best=0))
    t=TEAM.get(team)
    if t and t not in d['teams']: d['teams'].append(t)
    d['best']=max(d['best'],score)
out={}
def put(prompt,hits,info,pos=None):
    out[prompt]=dict(info=info,pos=pos,players=sorted(hits,key=lambda i:-hits[i]))
K=('py350','ptd4','rb150','rtd3','rec10','rbrec100','dint2','deftd','sttd','post2td','cctd')
H={k:{} for k in K}
yrs=[]
for p in sorted(glob.glob(os.path.join(SRC,'stats_player_week_*.csv'))):
    yrs.append(int(re.search(r'(\d{4})',os.path.basename(p)).group(1)))
    rows=list(csv.DictReader(open(p)))
    pw=sorted(set(int(r['week']) for r in rows if r['season_type']=='POST'))
    ccw=pw[-2] if len(pw)>=2 else None
    for r in rows:
        st=r['season_type']
        if st not in ('REG','POST'): continue
        post=st=='POST';cc=post and int(r['week'])==ccw
        pid,name,pos,team=r['player_id'],r['player_display_name'],r['position'],r['team']
        py,ry,recy,ptd=f(r['passing_yards']),f(r['rushing_yards']),f(r['receiving_yards']),f(r['passing_tds'])
        rtd,rectd,sttd,dtd=f(r['rushing_tds']),f(r['receiving_tds']),f(r.get('special_teams_tds')),f(r.get('def_tds'))
        td=rtd+rectd+sttd+dtd
        sc=max(py/25,ry/10,recy/10,f(r.get('def_sacks'))*20,f(r.get('def_interceptions'))*30)
        hit=[]
        if pos=='QB' and py>=350: hit.append(('py350',py))
        if pos=='QB' and ptd>=4: hit.append(('ptd4',ptd))
        if pos in ('RB','FB') and ry>=150: hit.append(('rb150',ry))
        if rtd>=3: hit.append(('rtd3',rtd))
        if f(r['receptions'])>=10: hit.append(('rec10',f(r['receptions'])))
        if pos in ('RB','FB') and recy>=100: hit.append(('rbrec100',recy))
        if pos in DGRP and f(r.get('def_interceptions'))>=2: hit.append(('dint2',f(r['def_interceptions'])))
        if pos in DGRP and dtd>=1: hit.append(('deftd',dtd))
        if sttd>=1: hit.append(('sttd',sttd))
        if post and td>=2: hit.append(('post2td',td))
        if cc and td>=1: hit.append(('cctd',td))
        for k,v in hit: H[k][pid]=max(H[k].get(pid,0),v)
        if hit: note(pid,name,DGRP.get(pos,pos),team,sc)
GS=f"({min(yrs)}-{max(yrs)})"
put(f"QB with a 350-yard passing game {GS}",H['py350'],'350-yard passing game','QB')
put(f"QB who threw 4 touchdown passes in a game {GS}",H['ptd4'],'4 TD passes in a game','QB')
put(f"Running back with a 150-yard rushing game {GS}",H['rb150'],'150-yard rushing game','RB')
put(f"Player with 3 rushing touchdowns in a game {GS}",H['rtd3'],'3 rushing TDs in a game')
put(f"Player with 10 catches in a game {GS}",H['rec10'],'10+ catches in a game')
put(f"Running back with a 100-yard receiving game {GS}",H['rbrec100'],'100-yard receiving game','RB')
put(f"Defensive player with 2 interceptions in a game {GS}",H['dint2'],'2+ interceptions in a game')
put(f"Defensive player who scored a touchdown {GS}",H['deftd'],'Defensive touchdown')
put(f"Player who scored on a kick or punt return {GS}",H['sttd'],'Special teams touchdown')
put(f"Player with 2 touchdowns in a playoff game {GS}",H['post2td'],'2+ TDs in a playoff game')
put(f"Player who scored a touchdown in a conference championship game {GS}",H['cctd'],'Conference championship touchdown')
json.dump(dict(players={i:pinfo[i] for i in set(i for v in out.values() for i in v['players'])},prompts=out),open(os.path.join(HERE,'stat_prompts4.json'),'w'))
for k,v in out.items(): print(f"  {len(v['players']):4d} {k}")
