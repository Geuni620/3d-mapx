"""공사에 설치가 등록된 출구와 OSM 차양 외곽을 노드 또는 출구 위치·폭으로 대조한다."""
import argparse
import json
import math
from collections import defaultdict
from pathlib import Path

import osmium


DATA = Path(__file__).resolve().parents[1] / "src/features/subway/data"


def footprint_metrics(ring, point):
    east = 111320 * math.cos(math.radians(point[1]))
    xy = [((x-point[0])*east,(y-point[1])*111320) for x,y in ring]
    edges = [(a,b,math.dist(a,b)) for a,b in zip(xy,xy[1:]) if a != b]
    if len(edges)<3: return None
    a,b,length = max(edges,key=lambda e:e[2])
    ux,uy = (b[0]-a[0])/length,(b[1]-a[1])/length
    xs=[x*ux+y*uy for x,y in xy];ys=[y*ux-x*uy for x,y in xy]
    width,span = sorted((max(xs)-min(xs),max(ys)-min(ys)))
    area=abs(sum(a[0]*b[1]-a[1]*b[0] for a,b,_ in edges))/2
    if not (2.0<=width<=16 and 3.0<=span<=36 and area>=.67*span*width): return None
    dist=float("inf");inside=False
    for (x,y),(bx,by),length in edges:
        dx,dy=bx-x,by-y
        t=max(0,min(1,-(x*dx+y*dy)/length**2))
        dist=min(dist,math.hypot(x+t*dx,y+t*dy))
        if (y>0)!=(by>0) and x-y*dx/dy>0:inside=not inside
    return 0 if inside else dist,width


def generate(pbf):
    read=lambda name:json.loads((DATA/name).read_text())
    registry=read("station-public-metrics.json")["stations"]
    regional=read("regional-facilities.json")
    entrances=read("station-facilities.json")["features"]+regional["features"]
    official=defaultdict(list)
    for station,record in registry.items():
        for ref,fact in record.get("entrances",{}).items():
            official[station,ref].append(fact)
    by_ref=defaultdict(list)
    for f in entrances:
        prop=f["properties"]
        if prop["kind"]!="entrance" or not prop["ref"]:continue
        for n in prop["stations"]:by_ref[f"osm-node-{n}",prop["ref"]].append(f)
    by_node={}
    for key,facts in official.items():
        matches=by_ref[key]
        if len(matches)!=1:continue
        f=matches[0];node=f["properties"]["osm"]
        record=by_node.setdefault(node,{"point":f["geometry"]["coordinates"],"refs":[]})
        record["refs"].append((key,facts[0]))
    grid=defaultdict(list)
    for node,item in by_node.items():
        x,y=item["point"];grid[int(x*1000),int(y*1000)].append((node,item))
    candidates=defaultdict(list)
    tags=osmium.filter.TagFilter(("building","roof"),("building:part","roof"),("man_made","canopy"))
    for way in osmium.FileProcessor(pbf).with_locations().with_filter(tags):
        if not way.is_way() or len(way.nodes)<4 or way.nodes[0].ref!=way.nodes[-1].ref:continue
        if any(not n.location.valid() for n in way.nodes):continue
        grid_x,grid_y=int(way.nodes[0].lon*1000),int(way.nodes[0].lat*1000)
        near=[item for x in range(grid_x-1,grid_x+2) for y in range(grid_y-1,grid_y+2) for item in grid.get((x,y),[])]
        if not near:continue
        ring=[[n.lon,n.lat] for n in way.nodes];nodes={n.ref for n in way.nodes}
        hits=[]
        for node,item in near:
            metric=footprint_metrics(ring,item["point"])
            if metric is None:continue
            distance,roof_width=metric
            connected=int(node.split("/")[1]) in nodes
            widths=[e["width"] for _,e in item["refs"] if e["width"]]
            if any(e["type"]=="미설치" for _,e in item["refs"]):continue
            if not connected and (distance>2 or not widths or not all(.72*w<=roof_width<=w+2.8 for w in widths)):continue
            hits.append((node,item,connected))
        if len(hits)!=1:continue
        node,item,connected=hits[0]
        props={"osm":f"way/{way.id}","exit":node,"ref":item["refs"][0][0][1],"stations":sorted({k[0] for k,_ in item["refs"]}),
               "basis":"node" if connected else "position-width"}
        height=way.tags.get("height","").removesuffix("m").strip()
        if height.replace(".","",1).isdigit() and float(height)>0:props["height"]=float(height)
        candidates[node].append({"type":"Feature","properties":props,"geometry":{"type":"Polygon","coordinates":[ring]}})
    features=[items[0] for _,items in sorted(candidates.items()) if len(items)==1]
    (DATA/"station-canopy-footprints.json").write_text(json.dumps({"type":"FeatureCollection","features":features},ensure_ascii=False,separators=(",",":"))+"\n")
    print("출구별 차양 외곽",len(features),"개")


if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("pbf",type=Path)
    generate(parser.parse_args().pbf)
