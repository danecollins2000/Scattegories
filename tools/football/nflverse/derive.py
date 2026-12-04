"""Build stat prompts from nflverse season data (https://github.com/nflverse/nflverse-data).
Download first (GitHub works from the sandbox):
  curl -sSL -o player_stats_season.csv https://github.com/nflverse/nflverse-data/releases/download/player_stats/player_stats_season.csv   (1999-2024)
  curl -sSL -o reg2025.csv https://github.com/nflverse/nflverse-data/releases/download/stats_player/stats_player_reg_2025.csv            (one file per finished season)
Then: python3 derive.py  -> stat_prompts.json (only completed regular seasons are used)."""
import csv,json,os,re,glob
HERE=os.path.dirname(os.path.abspath(__file__))
TEAM={'ARI':'Cardinals','ATL':'Falcons','BAL':'Ravens','BUF':'Bills','CAR':'Panthers','CHI':'Bears','CIN':'Bengals','CLE':'Browns','DAL':'Cowboys','DEN':'Broncos','DET':'Lions','GB':'Packers','HOU':'Texans','IND':'Colts','JAX':'Jaguars','JAC':'Jaguars','KC':'Chiefs','LA':'Rams','LAR':'Rams','STL':'Rams','LAC':'Chargers','SD':'Chargers','LV':'Raiders','OAK':'Raiders','MIA':'Dolphins','MIN':'Vikings','NE':'Patriots','NO':'Saints','NYG':'Giants','NYJ':'Jets','PHI':'Eagles','PIT':'Steelers','SEA':'Seahawks','SF':'49ers','TB':'Buccaneers','TEN':'Titans','WAS':'Commanders','WSH':'Commanders'}
rows=[]
def f(x):
    try: return float(x or 0)
    except: return 0.0
p=os.path.join(HERE,'player_stats_season.csv')
if os.path.exists(p):
    for r in csv.DictReader(open(p)):
        if r['season_type']!='REG': continue
        rows.append(dict(id=r['player_id'],name=r['player_display_name'],pos=r['position'],season=int(r['season']),team=r['recent_team'],
            py=f(r['passing_yards']),ptd=f(r['passing_tds']),ry=f(r['rushing_yards']),rtd=f(r['rushing_tds']),rec=f(r['receptions']),recy=f(r['receiving_yards']),rectd=f(r['receiving_tds']),fp=f(r['fantasy_points']),ppr=f(r['fantasy_points_ppr'])))
have=set(x['season'] for x in rows)
for p in sorted(glob.glob(os.path.join(HERE,'reg20*.csv'))):
    for r in csv.DictReader(open(p)):
        s=int(r['season'])
        if s in have and s<=2024: continue
        rows.append(dict(id=r['player_id'],name=r['player_display_name'],pos=r['position'],season=s,team=r['recent_team'],
            py=f(r.get('passing_yards')),ptd=f(r.get('passing_tds')),ry=f(r.get('rushing_yards')),rtd=f(r.get('rushing_tds')),rec=f(r.get('receptions')),recy=f(r.get('receiving_yards')),rectd=f(r.get('receiving_tds')),fp=f(r.get('fantasy_points')),ppr=f(r.get('fantasy_points_ppr'))))
LAST=max(x['season'] for x in rows)
print('seasons',min(x['season'] for x in rows),'-',LAST,len(rows),'rows')
# player info: position and every team
pinfo={}
for x in rows:
    d=pinfo.setdefault(x['id'],dict(name=x['name'],pos=x['pos'],teams=[],best=0))
    t=TEAM.get(x['team'])
    if t and t not in d['teams']: d['teams'].append(t)
    d['best']=max(d['best'],x['ppr'])
S=f"(1999-{LAST})"
out={}
def add(prompt,cond,info,pos=None):
    hits={}
    for x in rows:
        if cond(x): hits[x['id']]=max(hits.get(x['id'],0),x['ppr'])
    ids=sorted(hits,key=lambda i:-pinfo[i]['best'])
    out[prompt]=dict(info=info,pos=pos,players=ids)
POS={'QB':'QB','RB':'RB','WR':'WR','TE':'TE'}
# fantasy
add(f"Player with a 300-point PPR fantasy season {S}",lambda x:x['ppr']>=300,'300+ PPR season')
add(f"Running back with a 300-point PPR season {S}",lambda x:x['pos']=='RB' and x['ppr']>=300,'300+ PPR season','RB')
add(f"Receiver with a 300-point PPR season {S}",lambda x:x['pos']=='WR' and x['ppr']>=300,'300+ PPR season','WR')
add(f"Tight end with a 200-point PPR season {S}",lambda x:x['pos']=='TE' and x['ppr']>=200,'200+ PPR season','TE')
add(f"QB with a 350-point fantasy season {S}",lambda x:x['pos']=='QB' and x['fp']>=350,'350+ fantasy points in a season','QB')
add(f"Running back with a 250-point PPR season {S}",lambda x:x['pos']=='RB' and x['ppr']>=250,'250+ PPR season','RB')
add(f"Receiver with a 250-point PPR season {S}",lambda x:x['pos']=='WR' and x['ppr']>=250,'250+ PPR season','WR')
# top-5 finishes by position each season
top={}
for s in set(x['season'] for x in rows):
    for pos in POS:
        key='fp' if pos=='QB' else 'ppr'
        for x in sorted([y for y in rows if y['season']==s and y['pos']==pos],key=lambda y:-y[key])[:5]: top.setdefault(pos,set()).add(x['id'])
for pos,label in [('QB','QB'),('RB','Running back'),('WR','Receiver'),('TE','Tight end')]:
    p=f"{label} who finished top 5 at their position in fantasy {S}"
    ids=sorted(top[pos],key=lambda i:-pinfo[i]['best']);out[p]=dict(info=f'Top-5 fantasy {pos} season',pos=pos,players=ids)
# stat seasons
add(f"QB with a 4,000-yard passing season {S}",lambda x:x['py']>=4000,'4,000-yard passing season','QB')
add(f"QB with a 30-touchdown passing season {S}",lambda x:x['ptd']>=30,'30+ TD passing season','QB')
add(f"QB with a 500-yard rushing season {S}",lambda x:x['pos']=='QB' and x['ry']>=500,'500+ rushing yards in a season','QB')
add(f"Player with a 1,000-yard rushing season {S}",lambda x:x['ry']>=1000,'1,000-yard rushing season')
add(f"Player with a 1,000-yard receiving season {S}",lambda x:x['recy']>=1000,'1,000-yard receiving season')
add(f"Tight end with a 1,000-yard receiving season {S}",lambda x:x['pos']=='TE' and x['recy']>=1000,'1,000-yard receiving season','TE')
add(f"Player with a 100-catch season {S}",lambda x:x['rec']>=100,'100-catch season')
add(f"Running back with a 70-catch season {S}",lambda x:x['pos']=='RB' and x['rec']>=70,'70+ catches in a season','RB')
add(f"Player with 15 total touchdowns in a season {S}",lambda x:x['rtd']+x['rectd']>=15,'15+ rushing/receiving TDs in a season')
add(f"Receiver with 10 receiving touchdowns in a season {S}",lambda x:x['pos'] in('WR','TE') and x['rectd']>=10,'10+ receiving TDs in a season')
add(f"Player with 2,000 scrimmage yards in a season {S}",lambda x:x['ry']+x['recy']>=2000,'2,000 scrimmage yards in a season')
add(f"Player with 1,500 scrimmage yards in a season {S}",lambda x:x['ry']+x['recy']>=1500,'1,500 scrimmage yards in a season')
# by team
for ab,t in sorted(set(TEAM.items()),key=lambda kv:kv[1]):
    pass
teams=sorted(set(TEAM.values()))
FULL={'Cardinals':'Arizona Cardinals','Falcons':'Atlanta Falcons','Ravens':'Baltimore Ravens','Bills':'Buffalo Bills','Panthers':'Carolina Panthers','Bears':'Chicago Bears','Bengals':'Cincinnati Bengals','Browns':'Cleveland Browns','Cowboys':'Dallas Cowboys','Broncos':'Denver Broncos','Lions':'Detroit Lions','Packers':'Green Bay Packers','Texans':'Houston Texans','Colts':'Indianapolis Colts','Jaguars':'Jacksonville Jaguars','Chiefs':'Kansas City Chiefs','Rams':'Los Angeles Rams','Chargers':'Los Angeles Chargers','Raiders':'Las Vegas Raiders','Dolphins':'Miami Dolphins','Vikings':'Minnesota Vikings','Patriots':'New England Patriots','Saints':'New Orleans Saints','Giants':'New York Giants','Jets':'New York Jets','Eagles':'Philadelphia Eagles','Steelers':'Pittsburgh Steelers','Seahawks':'Seattle Seahawks','49ers':'San Francisco 49ers','Buccaneers':'Tampa Bay Buccaneers','Titans':'Tennessee Titans','Commanders':'Washington Commanders'}
for t in teams:
    add(f"1,000-yard rusher for the {FULL[t]} {S}",lambda x,t=t:TEAM.get(x['team'])==t and x['ry']>=1000,f'1,000-yard rushing season')
    add(f"1,000-yard receiver for the {FULL[t]} {S}",lambda x,t=t:TEAM.get(x['team'])==t and x['recy']>=1000,f'1,000-yard receiving season')
    add(f"Player with a 200-point PPR season for the {FULL[t]} {S}",lambda x,t=t:TEAM.get(x['team'])==t and x['ppr']>=200,'200+ PPR season')
json.dump(dict(last=LAST,players={i:pinfo[i] for i in set(i for v in out.values() for i in v['players'])},prompts=out),open(os.path.join(HERE,'stat_prompts.json'),'w'))
print(len(out),'prompts;',sum(len(v['players']) for v in out.values()),'player-entries')
for k,v in list(out.items())[:24]: print(f"  {len(v['players']):4d} {k}")
