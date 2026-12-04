"""Every NFL roster 1970-2025 from nflverse (complete): download with
  for y in 1970..2025: curl -sSL -o roster_$y.csv https://github.com/nflverse/nflverse-data/releases/download/rosters/roster_$y.csv
Writes roster_players.json: one entry per player (not offensive linemen), with position group, every franchise, college, height, weight."""
import csv,glob,json,os,re
HERE=os.path.dirname(os.path.abspath(__file__))
def team(t,y):
    if t in('BAL',): return 'Colts' if y<=1983 else 'Ravens'
    if t=='BLT': return 'Ravens'
    if t=='HOU': return 'Titans' if y<=1996 else 'Texans'
    if t=='HST': return 'Texans'
    if t=='STL': return 'Cardinals' if y<=1987 else 'Rams'
    if t=='SL': return 'Rams'
    return {'ARI':'Cardinals','ARZ':'Cardinals','PHO':'Cardinals','ATL':'Falcons','BOS':'Patriots','NE':'Patriots','BUF':'Bills','CAR':'Panthers','CHI':'Bears','CIN':'Bengals','CLE':'Browns','CLV':'Browns','DAL':'Cowboys','DEN':'Broncos','DET':'Lions','GB':'Packers','IND':'Colts','JAX':'Jaguars','KC':'Chiefs','LA':'Rams','RAM':'Rams','LAC':'Chargers','SD':'Chargers','LV':'Raiders','OAK':'Raiders','RAI':'Raiders','MIA':'Dolphins','MIN':'Vikings','NO':'Saints','NYG':'Giants','NYJ':'Jets','PHI':'Eagles','PIT':'Steelers','SEA':'Seahawks','SF':'49ers','TB':'Buccaneers','TEN':'Titans','WAS':'Commanders'}.get(t)
GRP={'QB':'QB','RB':'RB','FB':'RB','HB':'RB','WR':'WR','TE':'TE','DL':'DL','DE':'DL','DT':'DL','NT':'DL','LB':'LB','OLB':'LB','ILB':'LB','MLB':'LB','DB':'DB','CB':'DB','S':'DB','SS':'DB','FS':'DB','K':'K','P':'P'}
pl={}
for p in sorted(glob.glob(os.path.join(HERE,'roster_*.csv'))):
    for r in csv.DictReader(open(p)):
        y=int(r['season']);g=GRP.get(r['position']) or GRP.get(r['depth_chart_position'])
        k=r['gsis_id'] or (r['full_name']+'|'+r['birth_date'])
        d=pl.setdefault(k,dict(name=r['full_name'].strip(),pos={},teams=[],college=r['college'] or '',ht=0,wt=0,seasons=set()))
        if g: d['pos'][g]=d['pos'].get(g,0)+1
        t=team(r['team'],y)
        if t and t not in d['teams']: d['teams'].append(t)
        if r['college'] and not d['college']: d['college']=r['college']
        try: d['ht']=max(d['ht'],int(float(r['height'] or 0)))
        except: pass
        try: d['wt']=max(d['wt'],int(float(r['weight'] or 0)))
        except: pass
        d['seasons'].add(y)
out=[]
for k,d in pl.items():
    if not d['pos'] or len(d['seasons'])<3: continue
    main=max(d['pos'],key=d['pos'].get)
    out.append(dict(name=d['name'],pos=main,teams=d['teams'],college=d['college'],ht=d['ht'],wt=d['wt'],first=min(d['seasons']),last=max(d['seasons']),n=len(d['seasons'])))
json.dump(out,open(os.path.join(HERE,'roster_players.json'),'w'))
import collections;print(len(out),'players',collections.Counter(x['pos'] for x in out))
