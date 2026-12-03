"""정차·승강장 relation을 통해 광역·도시철도 여객시설을 연결한다.

uv run --with osmium scripts/generate-regional-facilities.py south-korea.osm.pbf
"""
import argparse
import json
import math
import re
from collections import defaultdict
from pathlib import Path

import osmium


ROOT = Path(__file__).resolve().parents[1] / "src/features"
DATA = ROOT/"subway/data"

# 정차구역 relation의 승강장 멤버. 금정의 섬식 승강장은 두 여객 노선에서 함께 쓴다.
PLATFORM_AREAS = {
    7284107: ([3405090091, 10795263940], []), 7284108: ([3405090091, 10795263940], []),
    7284146: ([3426723656], []), 7284147: ([3426723656], []),
    7284170: ([3426724594], []), 7284171: ([3426724594], []),
    16662584: ([6094327328], []), 16662585: ([], ["SB:복정"]),
}


def platform_multipolygons(pbf):
    result = []
    processor = osmium.FileProcessor(pbf).with_areas(osmium.filter.IdFilter(list(PLATFORM_AREAS)))
    processor = processor.with_filter(osmium.filter.EntityFilter(osmium.osm.AREA))
    # libosmium은 relation의 area ID를 2 × relation ID + 1로 만든다.
    for area in processor.with_filter(osmium.filter.IdFilter([2*n+1 for n in PLATFORM_AREAS])):
        rings = list(area.outer_rings())
        if len(rings) != 1 or area.tags.get("railway") != "platform": continue
        outer = rings[0]
        polygon = [[[n.lon,n.lat] for n in ring] for ring in [outer, *area.inner_rings(outer)]]
        relation = area.orig_id()
        stations, regional = PLATFORM_AREAS[relation]
        result.append({"type":"Feature","geometry":{"type":"Polygon","coordinates":polygon},
                       "properties":{"kind":"platform","osm":f"relation/{relation}","ref":area.tags.get("ref",""),
                                     "stations":stations,"regional":regional,"basis":"stop-area"}})
    return result


def nearest(stations, point, limit):
    def meters(s):
        x,y=s["coordinate"]
        return math.hypot((x-point[0])*88200,(y-point[1])*111100)
    station=min(stations,key=meters)
    return station["id"] if meters(station)<=limit else None


def generate(pbf):
    lines={line["id"]:line for path in (ROOT/"travel-time/data/regional").glob("*.json") for line in [json.loads(path.read_text())]}
    routes={rid:line for line in lines.values() for rid in line["osm"]["routeRelationIds"]}
    stop_ids=defaultdict(set)
    for line in lines.values():
        for extra in line.get("supplementalStops",[]):
            stop_ids[extra["osmNodeId"]].add(line["id"]+":"+extra["name"])
    nodes, features, areas, memberships={}, {}, {}, []
    groups = {}
    facility_names = {}
    tags=osmium.filter.TagFilter(("railway","platform"),("public_transport","platform"),("railway","station"),("railway","stop"),
        ("public_transport","stop_position"),("railway","subway_entrance"),("building","train_station"),("public_transport","stop_area"),
        ("public_transport","stop_area_group"),("type","route"))
    for obj in osmium.FileProcessor(pbf).with_locations().with_filter(tags):
        if obj.is_relation():
            members=[(m.type,m.ref,m.role) for m in obj.members]
            if obj.id in routes: memberships.append((routes[obj.id],members))
            if obj.tags.get("public_transport")=="stop_area":areas[obj.id]=members
            if obj.tags.get("public_transport")=="stop_area_group":groups[obj.id]=members
            continue
        if obj.is_node():
            coord=[obj.location.lon,obj.location.lat];nodes[obj.id]=coord
            if obj.tags.get("railway")!="subway_entrance":continue
            kind,geom="entrance",{"type":"Point","coordinates":coord}
        else:
            if obj.tags.get("railway")=="platform" or (obj.tags.get("public_transport")=="platform" and
                    (obj.tags.get("train")=="yes" or obj.tags.get("subway")=="yes")):kind="platform"
            elif obj.tags.get("building")=="train_station" or (obj.tags.get("railway")=="station"
                    and obj.tags.get("building") not in (None,"no")):kind="building"
            else:continue
            if len(obj.nodes)<2 or any(not n.location.valid() for n in obj.nodes):continue
            points=[[round(n.lon,7),round(n.lat,7)] for n in obj.nodes]
            closed=len(points)>=4 and points[0]==points[-1]
            if kind=="building" and not closed:continue
            geom={"type":"Polygon" if closed else "LineString","coordinates":[points] if closed else points}
            coord=[sum(p[i] for p in points)/len(points) for i in (0,1)]
        key=(obj.type_str(),obj.id)
        props={"osm":("node/" if obj.is_node() else "way/")+str(obj.id),"kind":kind,"ref":obj.tags.get("ref",""),"stations":[]}
        name = obj.tags.get("name:ko") or obj.tags.get("name","")
        facility_names[key] = name.partition("(")[0].strip().removesuffix("역").replace(" ","")
        height = obj.tags.get("height","")
        if kind=="building" and re.fullmatch(r"\d+(\.\d+)?\s*m?",height):
            props["height"]=float(height.rstrip("m "))
        levels = obj.tags.get("building:levels","")
        if kind=="building" and levels.isdecimal() and 0 < int(levels) <= 100:
            props["levels"]=int(levels)
        features[key]=(coord,{"type":"Feature","geometry":geom,"properties":props})
    explicit=defaultdict(set)
    for line,members in memberships:
        for t,ref,role in members:
            if t=="n" and (role.startswith("stop") or role.startswith("platform")) and ref in nodes:
                sid=nearest(line["stations"],nodes[ref],460)
                if sid: stop_ids[ref].add(sid)
            if t=="w" and role.startswith("platform") and (t,ref) in features:
                sid=nearest(line["stations"],features[t,ref][0],320)
                if sid:explicit[t,ref].add(sid)
    station_by_id={s["id"]:s for line in lines.values() for s in line["stations"]}
    # 소래역남로에서 촬영한 고가 역사의 외벽과 양쪽 정차 위치를 확인했다.
    sorae = ("w",385906247)
    if sorae in features and features[sorae][1]["properties"]["kind"]=="building":
        explicit[sorae].add("SB:소래포구")
    # 응봉역 북쪽 역사는 두 승강장 끝과 접하고, 강변 산책로의 6월 촬영 위치 두 곳에서 같은 외벽이 보인다.
    eungbong=("w",405481030)
    if eungbong in features and features[eungbong][1]["properties"]["kind"]=="building":
        explicit[eungbong].add("GJ:응봉")
    # 인천논현 1번 출구와 맞닿은 역사이며, 남측 광장에서 찍은 전경과 긴 창면을 대조했다.
    nonhyeon=("w",588907915)
    if nonhyeon in features and features[nonhyeon][1]["properties"]["kind"]=="building":
        explicit[nonhyeon].add("SB:인천논현")
    # 두 출구 사이의 경전철 역사 외곽과 북측·서측 촬영 위치를 대조했다.
    myongji=("w",778206866)
    if myongji in features and features[myongji][1]["properties"]["kind"]=="building":
        explicit[myongji].add("EVER:명지대")
    # 2026-08-31 공사 등록자료에서 GTX-A가 관리하며, 6월 촬영본의 출구 표지에서도 세 노선을 확인했다.
    registry=json.loads((DATA/"station-public-metrics.json").read_text())["stations"]
    yeonsinnae=registry["osm-node-6033544692"]["entrances"]
    for number,node in (("6",3401440832),("7",3401440831)):
        key=("n",node)
        if key in features and features[key][1]["properties"]["ref"]==number and yeonsinnae[number]["manager"]=="GTX-A":
            explicit[key].add("GTXA:연신내")
    links=defaultdict(set)
    for members in areas.values():
        ids={sid for t,ref,role in members if t=="n" for sid in stop_ids.get(ref,())}
        for t,ref,_ in members:
            key=t,ref
            if key not in features or not ids:continue
            coord,feature=features[key]
            # 출입구와 건물은 공용공간일 수 있다. 귀속 불명인 환승 승강장을 여러 노선에 배분하지 않는다.
            if feature["properties"]["kind"]=="platform" and len(ids)>1:
                # 같은 정차구역의 정차 노드에 K323;S10 등 두 노선의 역번호가 병기된다.
                common=any(ids=={"GJ:"+name,"SH:"+name} for name in ("곡산","백마","풍산"))
                if not common:continue
            for sid in ids:
                if nearest([station_by_id[sid]],coord,450):links[key].add(sid)
    base={f["properties"]["osm"] for f in json.loads((DATA/"station-facilities.json").read_text())["features"]}
    # 역명이 일치하는 별도 역사 건물과, 하나의 역 주변에만 있는 출입구를 보완한다.
    # 원거리 출입구와 환승역의 개별 승강장은 거리만으로 배정하지 않는다.
    nearby={}
    stations=list(station_by_id.values())
    numbered=[s for f in DATA.glob("osm-subway-line-*.json") for s in json.loads(f.read_text())["stations"]]
    numbered_ids = {s["osmNodeId"]:s["id"] for s in numbered}
    group_exits = {}
    for gid, members in groups.items():
        children = [areas[ref] for t,ref,_ in members if t=="r" and ref in areas]
        if len(children)<2:continue
        child_nodes = {ref for child in children for t,ref,_ in child if t=="n"}
        owners = {numbered_ids[n] for n in child_nodes if n in numbered_ids}
        owners.update(sid for n in child_nodes for sid in stop_ids.get(n, ()))
        if len(owners)<2:continue
        # 같은 환승역 단지의 지상 출입구임을 표시한다. 개별 호선으로 곧바로 연결된다는 뜻은 아니다.
        exits = child_nodes | {ref for t,ref,_ in members if t=="n"}
        for n in exits:
            key="n",n
            if key in features and features[key][1]["properties"]["kind"]=="entrance":
                group_exits[key]={"group":gid,"stations":sorted(owners)}
    for key,(coord,feature) in features.items():
        prop=feature["properties"]
        if key in links or key in explicit or prop["osm"] in base or prop["kind"]=="platform":continue
        x,y=coord
        candidates=[s for s in stations if abs(s["coordinate"][0]-x)<.003 and abs(s["coordinate"][1]-y)<.003
                    and math.hypot((s["coordinate"][0]-x)*88200,(s["coordinate"][1]-y)*111100)<200]
        if not candidates or len({s["name"] for s in candidates})!=1:continue
        name=candidates[0]["name"]
        if prop["kind"]=="building" and facility_names[key]!=name.removesuffix("역").replace(" ",""):continue
        if any(s["name"]!=name and abs(s["longitude"]-x)<.003 and abs(s["latitude"]-y)<.003 and
               math.hypot((s["longitude"]-x)*88200,(s["latitude"]-y)*111100)<230 for s in numbered):continue
        nearby[key]={s["id"] for s in candidates}
    shared,extra={},[]
    for key in sorted(set(links)|set(explicit)|set(nearby)|set(group_exits)):
        coord,feature=features[key]
        props=feature["properties"];ids=sorted(explicit.get(key) or links.get(key) or nearby.get(key,()))
        if props["osm"] in base:
            if ids:shared[props["osm"]]=ids
        else:
            props.update(regional=ids,basis="route" if key in explicit else "nearby" if key in nearby else "stop-area" if ids else "interchange")
            extra.append(feature)
    extra.extend(platform_multipolygons(pbf))
    interchange={f"node/{n}":e for (_,n),e in sorted(group_exits.items())}
    out={"asOf":osmium.io.Reader(str(pbf)).header().get("osmosis_replication_timestamp")[:10],"shared":shared,
         "interchange":interchange,"features":extra}
    (DATA/"regional-facilities.json").write_text(json.dumps(out,ensure_ascii=False,separators=(",",":"))+"\n")
    print(f"기존 도형 공유 {len(shared)}, 추가 도형 {len(extra)}")


if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__);parser.add_argument("pbf",type=Path);generate(parser.parse_args().pbf)
