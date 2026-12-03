"""사진의 촬영면과 OSM 외곽·출구가 연결된 역의 지도/비교 공용 GLB를 생성한다.

uv run --with numpy --with pillow --with mapbox-earcut scripts/generate-station-site-models.py
"""
import importlib
import json
import math
from pathlib import Path

import mapbox_earcut
import numpy as np
from PIL import Image

Mesh = importlib.import_module("generate-jayang-exterior").Mesh
ROOT=Path(__file__).resolve().parents[1]
DATA=ROOT/"src/features/subway/data"
DEST=ROOT/"public/station-models"
# chain 순서는 관찰면의 왼쪽에서 오른쪽. 길이·위치는 OSM에 맞추고 관찰면의 상하단은 사진 비례로 근사한다.
SITES=[
    dict(key="soyosan",page=203325610,way=496422723,chain=[3,4,5],width=14.6,base=0.15,top=8.9,height=9.2,
         wall="c9c6b7",glass="537f77",bearing=354,kind="building",label="1번 출구 전면",sign=True),
    dict(key="yongsan",page=202403395,way=210309806,chain=list(range(32,42)),width=None,base=38.1,top=49,height=50,
         wall="a2a3a0",glass="485d66",bearing=35,kind="arc",label="광장 쪽 곡면 외벽"),
    dict(key="soraepogu",page=181704093,way=385906247,chain=[14,15,16],width=28,base=10.5,top=18.3,height=19.2,
         wall="c1c7c5",glass="829c9c",bearing=124,kind="elevated",label="소래역남로 쪽 창면",
         referencePages=[181704093,181704102,181704087]),
    dict(key="jihaeng",page=196214200,way=471499231,chain=None,width=5.1,base=2.55,top=3.24,height=3.9,
         wall="aba9a4",glass="729796",bearing=176,kind="portal",label="1번 출입문",node="node/4656699753"),
    dict(key="sangcheon",page=192672257,way=622737890,chain=[1,2,3],width=15.6,base=.25,top=6.5,height=8.5,
         wall="cdc6b6",glass="8aa9aa",bearing=141,kind="building",label="광장 쪽 출입문",sign=True),
    dict(key="yeouinaru",page=190290637,way=617983154,chain=[0,1],width=2.15,base=2.55,top=2.99,height=3.30,
         wall="7d96a4",glass="a4b8be",bearing=226,kind="canopy",label="2번 출구 차양"),
    dict(key="eungbong",page=196562069,way=405481030,chain=[2,3],width=16.8,base=1.55,top=6.6,height=7.05,
         wall="abaca5",glass="556166",bearing=334.5,kind="facade",label="산책로 쪽 역사 외벽",
         referencePages=[196562069,196562071]),
    dict(key="incheon-nonhyeon",page=181527172,way=588907915,chain=[11,12],width=49,base=7.65,top=13.05,height=13.65,
         wall="deded7",glass="698c91",bearing=77.9,kind="facade",label="남측 광장 쪽 창면",panelWidth=20.8),
    dict(key="myongji",page=201665147,way=778206866,chain=[0,1],width=26,base=7.15,top=11.75,height=12.25,
         wall="d3d2cc",glass="aab5b7",bearing=114,kind="elevated",label="도로 쪽 고가 역사",referencePages=[201665147,201665137]),
]


def build(site,features,photo,samples):
    way="way/"+str(site["way"])
    ring=features[way]["geometry"]["coordinates"][0][:-1]
    anchor=features[site["node"]]["geometry"]["coordinates"] if site.get("node") else [
        sum(p[i] for p in ring)/len(ring) for i in (0,1)]
    angle=math.radians(site["bearing"]); east=111320*math.cos(math.radians(anchor[1]))
    def local(p):
        ex,ny=(p[0]-anchor[0])*east,(p[1]-anchor[1])*111320
        return (ex*math.sin(angle)+ny*math.cos(angle),ex*math.cos(angle)-ny*math.sin(angle))
    def lonlat(x,z):
        return [anchor[0]+(x*math.sin(angle)+z*math.cos(angle))/east,
                anchor[1]+(x*math.cos(angle)-z*math.sin(angle))/111320]
    xy=[local(p) for p in ring]
    shape=[xy[i] for i in site["chain"]] if site["chain"] is not None else [(-site["width"]/2,0),(site["width"]/2,0)]
    if site["kind"]=="facade" and len(shape)==2 and site["width"]:
        a,b=shape;length=math.dist(a,b);margin=max(0,(length-site["width"])/(2*length))
        shape=[(a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t) for t in (margin,1-margin)]
    meshes=Mesh()
    for name,color in {"wall":site["wall"],"glass":site["glass"],"frame":"929a99","base":"8d928f","roof":"c4c9c5","beam":"697471"}.items():
        meshes.material(name,color)
    material=next(s for s in samples if s["surface"] in ("facade","entrance","sign") and
                  (s["surface"]=="sign") == (site["kind"]=="canopy"))
    textures=[Image.open(ROOT/"public/station-surfaces-2026"/material["file"]).convert("RGB")]
    meshes.material("photographed-front","ffffff",0)
    def face(name,a,b,lo,hi,uv=None):
        meshes.face(name,[(a[0],lo,a[1]),(b[0],lo,b[1]),(b[0],hi,b[1]),(a[0],hi,a[1])],uv)
    def lid(poly,y):
        tris=mapbox_earcut.triangulate_float64(np.asarray(poly,dtype=np.float64),np.array([len(poly)],dtype=np.uint32))
        for i in range(0,len(tris),3):
            meshes.face("roof",[(poly[j][0],y,poly[j][1]) for j in tris[i:i+3]],outward=(0,1,0))
    h=site["height"];kind=site["kind"]
    if kind=="portal":
        meshes.box("frame",0,3.0,0,5.5,0.85,0.7)
        for x in [-2.8,2.8]:meshes.cylinder("wall",x,-0.12,0,h,0.54,0.54)
        meshes.box("glass",0,1.26,-0.09,5.1,2.52,0.12)
        for x in [-2.45,-1.12,0,1.12,2.45]:meshes.box("frame",x,1.26,0.02,0.075,2.52,0.08)
        meshes.box("base",0,-0.09,0.25,6.45,0.18,2.7)
        shape=[(x,0.365) for x,_ in shape]
    elif kind=="canopy":
        lid(xy,h)
        for a,b in zip(xy,xy[1:]+xy[:1]):
            face("frame",a,b,h-.18,h)
            x,z=a
            meshes.cylinder("wall",x*.90,z*.90,0,h-.12,.115,.115)
        for t in (.33,.66):
            a=(xy[0][0]*(1-t)+xy[3][0]*t,xy[0][1]*(1-t)+xy[3][1]*t)
            b=(xy[1][0]*(1-t)+xy[2][0]*t,xy[1][1]*(1-t)+xy[2][1]*t)
            face("beam",a,b,h-.22,h-.10)
    elif kind=="facade":
        # 관찰된 한쪽 입면만 세운다. 역 내부와 서측 입면은 두 촬영본에서 보이지 않는다.
        for a,b in zip(shape,shape[1:]):
            apron=1.55 if site["key"]=="incheon-nonhyeon" else .42
            face("wall",a,b,site["base"]-apron,site["base"]+.02)
            face("frame",a,b,site["top"],h)
            # 유리면 뒤쪽으로 처마 두께를 주고, 관찰된 콘크리트 받침을 지표까지 연결한다.
            meshes.face("roof",[(a[0],h,a[1]),(b[0],h,b[1]),(b[0],h,b[1]-1.3),(a[0],h,a[1]-1.3)],outward=(0,1,0))
            for t in (0,.33,.66,1):
                x,z=a[0]+t*(b[0]-a[0]),a[1]+t*(b[1]-a[1])
                meshes.box("wall",x,(h+site["base"])/2,z-.13,.23,h-site["base"],.35)
                meshes.box("base",x,site["base"]/2,z-.48,.54,site["base"],.66)
            if site["key"]=="eungbong":
                face("wall",a,b,0,site["base"]-.42)
    elif kind=="arc":
        # 곡면부의 촬영된 구간만 추가한다. 본관 전체는 기존 지도 건물이다.
        for a,b in zip(shape,shape[1:]):
            face("glass",a,b,site["base"]-7.0,h)
            for y in (site["base"]-6.5,site["base"]-3.8,site["base"]-0.9,h-0.25):face("frame",a,b,y,y+0.24)
    else:
        low=0 if kind=="building" else site["base"]-1.9
        for a,b in zip(xy,xy[1:]+xy[:1]):
            face("wall",a,b,low,h)
            if site["key"]!="myongji" and (kind=="elevated" or math.dist(a,b)>3):
                delta=(b[0]-a[0],b[1]-a[1]);length=math.hypot(*delta)
                if length<0.1:continue
                # 바깥 법선은 외곽 중심에서 더 멀어지는 쪽이다.
                ox,oz=delta[1]/length,-delta[0]/length
                if ox*(a[0]+b[0])+oz*(a[1]+b[1])<0:ox,oz=-ox,-oz
                move=lambda t: (a[0]+t*delta[0]+.045*ox,a[1]+t*delta[1]+.045*oz)
                face("glass",move(.015),move(.985),h*.59 if kind=="building" else low+2,h-1.1)
                for t in range(1,math.ceil(length/2.1)):
                    u=t*2.1/length
                    face("frame",move(max(.015,u-.04/length)),move(min(.985,u+.04/length)),h*.59 if kind=="building" else low+2,h-1.1)
        if site["key"]=="myongji":
            # 플랫폼 사진의 채광부와 외관 사진의 원호 리브를 같은 건물 폭에 맞춘다.
            x0,x1=min(p[0] for p in xy),max(p[0] for p in xy)
            z0,z1=min(p[1] for p in xy),max(p[1] for p in xy)
            meshes.material("skylight","c1dae2")
            skylight=meshes.colors["skylight"]
            skylight["alphaMode"]="BLEND"
            skylight["pbrMetallicRoughness"]["baseColorFactor"][3]=.48
            def arch(t):return ((z0+z1)/2+(z1-z0)*.5*math.cos(t),h+3.45*math.sin(t))
            for i in range(20):
                z,y=arch(math.pi*i/20);zz,yy=arch(math.pi*(i+1)/20)
                if 5<=i<15:
                    meshes.face("skylight" if 8<=i<12 else "roof",[(x0,y,z),(x1,y,z),(x1,yy,zz),(x0,yy,zz)])
                else:
                    meshes.face("beam",[(x0,y,z),(x1,y,z),(x1,y+(yy-y)*.53,z+(zz-z)*.53),(x0,y+(yy-y)*.53,z+(zz-z)*.53)])
                for x in np.linspace(x0,x1,11):
                    meshes.face("frame",[(x-.095,y,z),(x+.095,y,z),(x+.095,yy,zz),(x-.095,yy,zz)])
                    for xx in (x-.095,x+.095):
                        meshes.face("frame",[(xx,y,z),(xx,yy,zz),(xx,yy-.20,zz),(xx,y-.20,z)])
        else:lid(xy,h)
        if kind=="elevated":
            west,east_x=min(p[0] for p in xy),max(p[0] for p in xy)
            for x in np.arange(west+8,east_x-4,20):
                # 교각은 남·북 외곽 사이의 횡단면 안에 놓는다.
                crossings=[a[1]+(b[1]-a[1])*(x-a[0])/(b[0]-a[0]) for a,b in zip(xy,xy[1:]+xy[:1]) if min(a[0],b[0])<=x<max(a[0],b[0])]
                if len(crossings)<2:continue
                mid=(min(crossings)+max(crossings))/2
                if site["key"]=="myongji":meshes.box("wall",x,low/2,mid,2.25,low,3.0)
                else:
                    for z in (mid-3,mid+3):meshes.cylinder("base",x,z,0,low,1.0,1.12)
    # 누적 호길이로 곡면의 각 조각에 UV를 나눠 같은 역명판이 여러 번 복제되지 않게 한다.
    lengths=[math.dist(a,b) for a,b in zip(shape,shape[1:])]
    total=sum(lengths);span=min(site.get("panelWidth",site["width"]) or total,total)
    center=total/2
    if site["key"]=="soyosan":
        center=lengths[0]  # 1번 출구 노드가 동쪽 외벽 두 조각의 접점이다.
    begin=max(0,min(total-span,center-span/2));end=begin+span
    n=0;focus=None
    for a,b,length in zip(shape,shape[1:],lengths):
        lo=max(n,begin);hi=min(n+length,end)
        if hi>lo:
            tx,tz=(b[0]-a[0])/length,(b[1]-a[1])/length
            point=lambda t:(a[0]+tx*(t-n)-tz*.13,a[1]+tz*(t-n)+tx*.13)
            face("photographed-front",point(lo),point(hi),site["base"],site["top"],
                 [((lo-begin)/span,1),((hi-begin)/span,1),((hi-begin)/span,0),((lo-begin)/span,0)])
            if lo<=center<=hi:focus=point(center)
        n+=length
    focus=focus or shape[len(shape)//2]
    supplemental=next((s for s in samples if s["surface"]=="wall"),None)
    if supplemental and kind in ("arc","building","elevated","facade"):
        texture_id=len(textures)
        textures.append(Image.open(ROOT/"public/station-surfaces-2026"/supplemental["file"]).convert("RGB"))
        meshes.material("window-bays","ffffff",texture_id)
        lower,upper=((site["base"]-10,site["base"]-.15) if kind=="arc" else
                     (site["base"],site["top"]) if kind in ("elevated","facade") else (.65,h-.8))
        n=0
        for a,b,length in zip(shape,shape[1:],lengths):
            spans=[(n,n+length)] if kind=="arc" else [(max(n,end+.28),n+length)]
            if kind in ("facade","elevated"):spans.append((n,min(begin-.28,n+length)))
            for first,last in spans:
                if last<=first:continue
                tx,tz=(b[0]-a[0])/length,(b[1]-a[1])/length
                at=lambda t:(a[0]+tx*(t-n)-tz*.14,a[1]+tz*(t-n)+tx*.14)
                repeat=10.5 if kind=="arc" else 16.5 if kind=="facade" else 6.6
                face("window-bays",at(first),at(last),lower,upper,[(first/repeat,1),(last/repeat,1),(last/repeat,0),(first/repeat,0)])
            n+=length
    if site["key"]=="soyosan":
        x,z=focus
        meshes.box("frame",x+.8,3.75,z+.42,7.2,.22,1.25)
        for post in [x-3.8,x+4.5]:meshes.box("wall",post,1.78,z+.18,.26,3.55,.44)
    if site.get("sign"):
        sign=next(s for s in samples if s["surface"]=="sign")
        image=Image.open(ROOT/"public/station-surfaces-2026"/sign["file"]).convert("RGB")
        if site["key"]=="sangcheon":
            rgb=np.asarray(image,dtype=float)
            image.putalpha(Image.fromarray(np.clip((rgb[:,:,2]-rgb[:,:,0]-6)*12,0,255).astype("uint8")))
        textures.append(image)
        meshes.material("roof-sign","ffffff",len(textures)-1);x,z=focus
        if site["key"]=="sangcheon":
            meshes.colors["roof-sign"].update(alphaMode="MASK",alphaCutoff=.25)
            for offset in (-1.46,0,1.46):meshes.box("frame",x+offset,h+.38,z-.42,.07,.76,.08)
            meshes.box("wall",x,6.46,z+.18,16.4,.29,1.45)
            meshes.box("wall",x,h+.02,z+.01,17.4,.32,1.26)
        else:meshes.box("frame",x,h+.94,z-.45,4.5,1.88,.20)
        face("roof-sign",(x-2.22,z-.32),(x+2.22,z-.32),h+.06,h+1.82,[(0,1),(1,1),(1,0),(0,0)])
    photo_views={}
    if site["key"]=="myongji":
        # 근접 촬영한 북측 역명 띠는 사진과 대응하는 4→5번 변에 한 번만 입힌다.
        a,b=xy[4],xy[5];length=math.dist(a,b);tx,tz=(b[0]-a[0])/length,(b[1]-a[1])/length
        mx,mz=(a[0]+b[0])/2,(a[1]+b[1])/2
        def north(t):return (mx+tx*t-tz*.15,mz+tz*t+tx*.15)
        textures.append(Image.open(ROOT/"public/station-surfaces-2026"/"201665137-facade.webp").convert("RGB"))
        meshes.material("north-cladding","ffffff",len(textures)-1)
        meshes.colors["north-cladding"]["extensions"]={"KHR_materials_unlit":{}}
        face("north-cladding",north(-8.3),north(8.3),site["base"],site["top"],[(0,1),(1,1),(1,0),(0,0)])
        textures.append(Image.open(ROOT/"public/station-surfaces-2026"/"201665137-wall.webp").convert("RGB"))
        meshes.material("louver","ffffff",len(textures)-1)
        meshes.colors["louver"]["extensions"]={"KHR_materials_unlit":{}}
        textures.append(Image.open(ROOT/"public/station-surfaces-2026"/"201665137-panel.webp").convert("RGB"))
        meshes.material("metal-cladding","ffffff",len(textures)-1)
        meshes.colors["metal-cladding"]["extensions"]={"KHR_materials_unlit":{}}
        for a,b in zip(xy,xy[1:]+xy[:1]):
            dx,dz=b[0]-a[0],b[1]-a[1];dist=math.hypot(dx,dz)
            ox,oz=-dz/dist,dx/dist
            if ox*(a[0]+b[0])+oz*(a[1]+b[1])<0:ox,oz=-ox,-oz
            face("louver",(a[0]+ox*.17,a[1]+oz*.17),(b[0]+ox*.17,b[1]+oz*.17),
                 site["base"]-1.55,site["base"]+.15,[(0,1),(dist/3.4,1),(dist/3.4,0),(0,0)])
            face("metal-cladding",(a[0]+ox*.04,a[1]+oz*.04),(b[0]+ox*.04,b[1]+oz*.04),
                 site["base"]+.12,h,[(0,1),(dist/5.5,1),(dist/5.5,0),(0,0)])
        photo_views["201665137"]={"target":[mx,(site["base"]+site["top"])/2,mz],"direction":[-.12,-.15,-1],"span":20}
        photo_views["201665147"]={"target":[0,8.0,0],"direction":[-.80,-.12,.70],"span":39}
    if site["key"]=="soraepogu":
        meshes.material("lobby-cladding","c7c8bc")
        meshes.material("lobby-glazing","728f8d")
        meshes.material("canopy-trim","83a4a7")
        # 양쪽 도로에서 각각 촬영한 출구다. 출입문은 출구 노드에, 상층 역명은 가장 가까운 역사 외곽 변에 둔다.
        for page,node,edge_index in [(181704102,"node/3408217104",14),(181704087,"node/3408217105",5)]:
            cx,cz=local(features[node]["geometry"]["coordinates"])
            a,b=xy[edge_index],xy[edge_index+1]
            length=math.dist(a,b)
            tx,tz=(b[0]-a[0])/length,(b[1]-a[1])/length
            nearest=max(0,min(length,(cx-a[0])*tx+(cz-a[1])*tz))
            fx,fz=a[0]+nearest*tx,a[1]+nearest*tz
            nx,nz=-tz,tx
            # 1번 출구는 고가 건물 돌출부 아래에 있다. 외벽에서 출구가 아닌 광장 쪽으로 시선을 둔다.
            if fx*nx+fz*nz<0:tx,tz,nx,nz=-tx,-tz,-nx,-nz
            def at(x,z): return (cx+x*tx+z*nx,cz+x*tz+z*nz)
            def texture(role,source=None):
                source=source or page
                name=f"exit-{source}-{role}"
                if name in meshes.colors:return name
                textures.append(Image.open(ROOT/"public/station-surfaces-2026"/f"{source}-{role}.webp").convert("RGB"))
                meshes.material(name,"ffffff",len(textures)-1)
                meshes.colors[name]["extensions"]={"KHR_materials_unlit":{}}
                return name
            opening=8.7 if page==181704102 else 7.3
            for lo,hi in ((-opening*1.20,-opening/2),(opening/2,opening*1.20)):
                face(texture("door",181704102),at(lo,-.24),at(hi,-.24),.16,3.85,[(0,1),(2.5,1),(2.5,0),(0,0)])
                for pos in np.arange(lo,hi,.95):
                    face("frame",at(pos,-.21),at(min(hi,pos+.052),-.21),.16,3.85)
            face(texture("wall",181704102),at(-opening*1.20,-.27),at(opening*1.20,-.27),4.05,8.86,[(0,1),(4.6,1),(4.6,0),(0,0)])
            face("lobby-glazing",at(-opening*1.20,-.20),at(opening*1.20,-.20),4.22,5.30)
            for z in (-2.0,-4.0):
                for edge in (-opening*1.20,opening*1.20):face("lobby-cladding",at(edge,z),at(edge,z+2.0),.12,8.70)
            for x in (-opening/2-.28,opening/2+.28):
                px,pz=at(x,-.25);meshes.cylinder("frame",px,pz,.02,4.1,.41,.47)
            face("glass",at(-opening/2,-.1),at(opening/2,-.1),.10,3.60)
            if page==181704102:
                face(texture("entrance"),at(-opening/2,.02),at(opening/2,.02),.10,3.60,[(0,1),(1,1),(1,0),(0,0)])
            else:
                for x in np.linspace(-opening/2,opening/2,7):
                    face("frame",at(x-.035,-.06),at(x+.035,-.06),.10,3.60)
                face("frame",at(-opening/2,-.045),at(opening/2,-.045),2.64,2.71)
            roof=[at(-opening*.69,1.3),at(opening*.69,1.3),at(opening*.69,-2.2),at(-opening*.69,-2.2)]
            lid(roof,4.22)
            for left,right in zip(roof,roof[1:]+roof[:1]):face("canopy-trim",left,right,3.91,4.22)
            sign_span=7.6
            face(texture("sign"),at(-sign_span/2,-.14),at(sign_span/2,-.14),6.29,7.78,[(0,1),(1,1),(1,0),(0,0)])
            face(texture("fascia"),at(-3.42,1.33),at(3.42,1.33),3.86,4.34,[(0,1),(1,1),(1,0),(0,0)])
            if page==181704087:
                face(texture("facade"),(fx-15*tx+.23*nx,fz-15*tz+.23*nz),(fx+15*tx+.23*nx,fz+15*tz+.23*nz),11.15,17.8,[(0,1),(2,1),(2,0),(0,0)])
            photo_views[str(page)]={"target":[cx,4.9,cz],"direction":[nx,-.085,nz],"span":19 if page==181704102 else 25}
    file=site["key"]+"-2026.glb"
    meshes.write(DEST/file,textures,title=photo["file"],credit=f"{photo['author']} · {photo['license']}. © OpenStreetMap contributors · ODbL.")
    bound=[min(p[0] for p in ring),min(p[1] for p in ring),max(p[0] for p in ring),max(p[1] for p in ring)]
    area=abs(sum(a[0]*b[1]-a[1]*b[0] for a,b in zip(xy,xy[1:]+xy[:1])))/2
    occupancy=area/((bound[2]-bound[0])*east*(bound[3]-bound[1])*111320)
    return dict(key=site["key"],page=photo["page"],stations=photo["stations"],file=file,anchor=anchor,bearing=site["bearing"],occupancy=occupancy,
                bounds=bound,focus=lonlat(*focus),localFocus=[focus[0],(site["base"]+site["top"])/2,focus[1]],
                span=span,kind=kind,way=site["way"],label=site["label"],height=h,
                **({"source":site["node"]} if site.get("node") else {}),
                **({"photoViews":photo_views} if photo_views else {}),
                **({"referencePages":site["referencePages"]} if site.get("referencePages") else {}))


def build_guseong(features, photos):
    # 2026-07-05 같은 촬영자의 세 시점. 출구 노드와 사진의 위치·방위로 관찰면을 정하고 치수는 사진 비례로 근사한다.
    pages = [195161145, 195161144, 195161143]
    node = "node/13065432333"
    lon, lat = features[node]["geometry"]["coordinates"]
    mesh = Mesh()
    textures = []
    for name, color in {"frame":"bec6c4", "gasket":"424f50", "post":"e1e4de", "spandrel":"82969a",
                        "fascia":"d1d5d4", "roof-frame":"abb8b6", "sill":"a5a6a0", "inside":"686f6e",
                        "paving":"b4b4ab", "joint":"92948e", "tactile":"d4ad65"}.items():
        mesh.material(name, color)
    for name, color, opacity in (("glazing","90b2b5",.21), ("roof-glass","b4c6c7",.41)):
        mesh.material(name, color)
        mesh.colors[name]["alphaMode"] = "BLEND"
        pbr = mesh.colors[name]["pbrMetallicRoughness"]
        pbr["baseColorFactor"][3] = opacity
        pbr["roughnessFactor"] = .22

    def roof_y(x):
        return 4.23 + (x+10) * .051

    def side_panel(mat, x0, x1, bottom, top, z):
        mesh.face(mat, [(x0,bottom,z),(x1,bottom,z),(x1,top,z),(x0,top,z)])

    mesh.box("sill", 0,.08,0,20,.16,5.62)
    mesh.box("inside", 0,.166,0,19.94,.012,5.52)
    bays = np.linspace(-10, 10, 13)
    for z in (-2.78, 2.78):
        for left, right in zip(bays, bays[1:]):
            side_panel("glazing", left+.032,right-.032,.85,3.0,z)
            mesh.box("spandrel",(left+right)/2,.49,z,right-left-.05,.66,.059)
        for x in bays:
            mesh.box("frame",x,1.57,z,.062,2.83,.09)
        for y in (.82,2.84):
            mesh.box("frame",0,y,z,20,.057,.088)
        mesh.box("fascia",0,3.12,z,20.13,.27,.17)
        # 유리 밖의 V자 받침과 안쪽 기둥열이 회전할 때 서로 다르게 겹친다.
        for x in np.linspace(-8.33,8.33,6):
            mesh.box("post",x,1.69,z*.84,.22,3.04,.24)
            for dx in (-1.26,1.26):
                mesh.sloped_box("roof-frame",x,3.26,x+dx,roof_y(x+dx)-.12,z*1.12,.11,.14)
        mesh.box("gasket",0,2.99,z*.83,19.4,.10,.16)
    # 투명한 외벽을 통해 건너편 기둥과 안쪽 상부 가로틀이 보인다.
    for x in np.linspace(-8.33,8.33,6):
        mesh.box("post",x,3.01,0,.18,.15,4.76)
    for z in np.linspace(-3.36,3.36,5):
        mesh.sloped_box("roof-frame",-10.54,roof_y(-10.54),10.54,roof_y(10.54),z,.14,.10)
    roof_bays = np.linspace(-10.52,10.52,11)
    for left,right in zip(roof_bays,roof_bays[1:]):
        mesh.face("roof-glass",[(left,roof_y(left)+.06,-3.36),(right,roof_y(right)+.06,-3.36),
                                (right,roof_y(right)+.06,3.36),(left,roof_y(left)+.06,3.36)],outward=(0,1,0))
    for x in roof_bays:
        mesh.box("roof-frame",x,roof_y(x),0,.10,.18,6.88)
    for x in (-9.97,9.97):
        # 전면 상인방 아래에는 실제 문턱만큼 뒤로 들어간 유리문과 개구부가 있다.
        mesh.box("fascia",x,3.12,0,.16,.27,5.68)
        for z in (-2.77,-.06,1.38,2.77):
            mesh.box("frame",x,1.65,z,.105,3.01,.085)
        for lo,hi in ((-2.74,-.09),(-.03,1.34),(1.42,2.74)):
            if x < 0 or lo >= -.03:
                mesh.face("glazing",[(x,.21,lo),(x,.21,hi),(x,2.99,hi),(x,2.99,lo)])
    mesh.box("gasket",9.99,2.67,-1.40,.23,.62,2.67)
    photo_dir = ROOT/"public/station-surfaces-2026"
    door = Image.open(photo_dir/"195161144-entrance.webp").convert("RGB")
    textures.append(door.crop((0,0,door.width,round(door.height*.207))))
    mesh.material("entrance-sign","ffffff",0)
    uv=[(0,1),(1,1),(1,0),(0,0)]
    mesh.face("entrance-sign",[(10.114,2.38,-.09),(10.114,2.38,-2.72),
                               (10.114,2.97,-2.72),(10.114,2.97,-.09)],uv)
    for z in (-2.70,-1.38,-.10):
        mesh.box("frame",9.73,1.24,z,.085,2.18,.055)
    mesh.face("glazing",[(9.73,.17,-.13),(9.73,.17,-1.36),(9.73,2.32,-1.36),(9.73,2.32,-.13)])
    # 사진에서 바깥으로 열려 보이는 오른쪽 유리문과 되돌아가는 문틀.
    door_z = -2.67
    mesh.face("glazing",[(9.75,.18,door_z),(10.79,.18,door_z+.26),(10.79,2.31,door_z+.26),(9.75,2.31,door_z)])
    mesh.box("frame",10.79,1.24,door_z+.26,.05,2.15,.05)
    for y in (.20,2.29):
        mesh.face("frame",[(9.73,y-.033,door_z),(10.81,y-.033,door_z+.26),
                           (10.81,y+.033,door_z+.26),(9.73,y+.033,door_z)])
    # 촬영본에서 밝은 역명 글자만 분리한다. 유리 뒤 풍경은 텍스처에 포함하지 않는다.
    source = Image.open(photo_dir/"195161145-facade.webp").convert("RGB")
    letters = Image.new("L", source.size)
    bright = source.convert("L").point(lambda v: min(255,max(0,(v-146)*4)))
    for rect in ((263,34,297,73),(333,34,366,73),(399,34,435,75),(270,81,347,102),(365,81,428,102)):
        letters.paste(bright.crop(rect),rect)
    ink = Image.new("RGBA",source.size,"#f4f3e9")
    ink.putalpha(letters)
    textures.append(ink)
    mesh.material("station-letters","ffffff",1)
    mesh.colors["station-letters"].update(alphaMode="MASK", alphaCutoff=.40)
    mesh.face("station-letters",[(-5.12,.28,2.86),(5.12,.28,2.86),(5.12,3.01,2.86),(-5.12,3.01,2.86)],uv)
    # 원근을 보정한 실제 불투명 하단 마감 한 칸만 각 창 아래의 받침에 붙인다.
    skirt=source.crop((177,121,238,170))
    textures.append(skirt)
    mesh.material("base-cladding","ffffff",len(textures)-1)
    mesh.colors["base-cladding"].pop("extensions",None)
    for z in (-2.813,2.813):
        for left,right in zip(bays,bays[1:]):
            mesh.face("base-cladding",[(left+.034,.17,z),(right-.034,.17,z),
                                       (right-.034,.805,z),(left+.034,.805,z)],uv)
    mesh.box("joint",12.06,.031,0,4.23,.062,5.66)
    for i in range(6):
        for j in range(8):
            mesh.box("paving",10.32+i*.71,.080,-2.46+j*.70,.696,.037,.688)
    mesh.box("tactile",12.03,.108,-1.60,4.18,.016,.27)
    for z in (-2.63,2.63):
        for y in (.56,.99):
            mesh.box("frame",12.03,y,z,4.18,.043,.043)
        for x in (10.1,12.06,14.10):
            mesh.box("frame",x,.55,z,.044,.91,.044)
    file="guseong-2026.glb"
    photo=photos[pages[0]]
    mesh.write(DEST/file,textures,title="GTX-A 구성역 5번 출구",credit=f"{photo['author']} · {photo['license']}. © OpenStreetMap contributors · ODbL.")
    return dict(key="guseong",page=pages[0],referencePages=pages,stations=photo["stations"],file=file,
                anchor=[lon,lat],focus=[lon,lat],bearing=145,height=5.2,kind="pavilion",source=node,
                bounds=[lon-.00014,lat-.00011,lon+.00014,lat+.00011],localFocus=[0,2.2,2.8],
                span=16,occupancy=0,label="5번 출구 유리면")


def build_street_entrance(key, page, node, bearing, label, features, photos):
    # 두 사진 모두 정면 역명 띠와 그 뒤 차양을 함께 보여 준다. 방위는 촬영 위치·나침반과 출구 노드로 근사한다.
    station = photos[page]
    lon, lat = features[node]["geometry"]["coordinates"]
    is_glass = key == "dongcheon"
    width, depth = (5.9, 9.5) if is_glass else (8.2, 9.5)
    half = width/2
    mesh = Mesh()
    for name,color in {"pier":"c4c5bf","stone":"a8aaa6","trim":"858d8c","pavement":"a5a09a",
                       "roof":"b8cbce" if is_glass else "575b5b","glass":"a3b6b4","dark":"525957",
                       "tactile":"c7a851"}.items():mesh.material(name,color)
    mesh.material("sign","ffffff",0)
    image=Image.open(ROOT/"public/station-surfaces-2026"/f"{page}-entrance.webp").convert("RGB")
    textures=[image]
    for material,opacity in (("glass",.34),("roof",.30 if is_glass else 1)):
        if opacity<1:
            mesh.colors[material]["alphaMode"]="BLEND"
            mesh.colors[material]["pbrMetallicRoughness"]["baseColorFactor"][3]=opacity
    def rail(x,z1,h1,z2,h2):
        mesh.face("trim",[(x-.03,h1,z1),(x+.03,h1,z1),(x+.03,h2,z2),(x-.03,h2,z2)])
        mesh.face("trim",[(x,h1-.03,z1),(x,h1+.03,z1),(x,h2+.03,z2),(x,h2-.03,z2)])
    mesh.box("stone",0,.18,-depth/2,width,.36,depth)
    for x in (-half,half):
        for z in (-.3,-depth+.3):mesh.box("pier",x*.92,1.95,z,.45,3.9,.55)
        mesh.box("glass",x,1.08,-depth/2,.10,1.75,depth-.35)
        mesh.box("trim",x,1.95,-depth/2,.09,.09,depth-.35)
        mesh.box("trim",x,3.83,-depth/2,.12,.14,depth)
    if is_glass:
        for z in np.arange(-depth,1.3,1.5):mesh.box("trim",0,3.94,z,width+.8,.12,.11)
        for x in np.arange(-half,half+.3,1.15):mesh.box("trim",x,4,-depth/2+.35,.065,.075,depth+1.15)
        mesh.box("roof",0,4.01,-depth/2+.35,width+.8,.045,depth+1.15)
        for side in (-1,1):
            x=side*.82
            for i in range(11):
                h=.41-.035*i
                mesh.box("dark",x,h/2,-.48-i*.37,1.35,h,.36)
            for ex in (x-.71,x+.71):
                mesh.face("glass",[(ex,.38,-.35),(ex,1.12,-.35),(ex,.62,-4.26),(ex,.06,-4.26)])
                rail(ex,-.35,1.12,-4.26,.62)
                mesh.box("trim",ex,.71,-.37,.11,.62,.29)
        pier=Image.open(ROOT/"public/station-surfaces-2026"/f"{page}-wall.webp").convert("RGB")
        textures.append(pier);mesh.material("pillar-surface","ffffff",1)
        x=half*.92
        mesh.face("pillar-surface",[(x-.36,.37,.02),(x+.36,.37,.02),(x+.36,3.79,.02),(x-.36,3.79,.02)],[(0,1),(1,1),(1,0),(0,0)])
    else:
        mesh.box("roof",0,3.99,-depth/2+.6,width+1.5,.20,depth+1.75)
        mesh.box("trim",0,3.82,-.26,width,.14,.18)
        for z in (-2,-4,-6,-8):
            mesh.box("trim",0,3.7,z,width-.45,.10,.10)
        # 촬영된 왼쪽 경사로와 양쪽 난간을 계단 앞까지 잇는다.
        left=-half+.16;right=left+1.6
        mesh.face("stone",[(left,.41,-.8),(right,.41,-.8),(right,.02,4.1),(left,.02,4.1)])
        for x in (left,right):
            rail(x,-.8,1.35,4.1,.95)
            for z,h in ((-.8,1.35),(1.65,1.15),(4.1,.95)):mesh.box("trim",x,h/2,z,.055,h,.055)
    sign_width=width*.70
    sign_height=sign_width/image.width*image.height
    mesh.box("dark",0,2.94,0,sign_width+.05,sign_height+.045,.14)
    mesh.face("sign",[(-sign_width/2,2.94-sign_height/2,.075),(sign_width/2,2.94-sign_height/2,.075),
                      (sign_width/2,2.94+sign_height/2,.075),(-sign_width/2,2.94+sign_height/2,.075)],[(0,1),(1,1),(1,0),(0,0)])
    for x in (-sign_width*.39,sign_width*.39):mesh.box("trim",x,3.53,-.02,.055,.68,.075)
    for i in range(3):
        h=(3-i)*.13
        mesh.box("pavement",0,h/2,.22+i*.37,width-.5,h,.39)
    mesh.box("tactile",0,.404,.22,width-.8,.026,.22)
    file=key+"-2026.glb"
    mesh.write(DEST/file,textures,title=label,credit=f"{station['author']} · {station['license']}. © OpenStreetMap contributors · ODbL.")
    return dict(key=key,page=page,stations=station["stations"],file=file,source=node,kind="pavilion",bearing=bearing,
                anchor=[lon,lat],focus=[lon,lat],bounds=[lon-.00013,lat-.00011,lon+.00013,lat+.00011],
                localFocus=[0,1.9,0],span=width,height=4.1,occupancy=0,label=label)


def build_bucheon(features, photo):
    # 사진의 남부광장 쪽 촬영 위치와 2번 출구를 대조했다. 출구에서 1.2m인 역사 외곽 변의 방위를 쓴다.
    node, way = "node/3406758801", 191947328
    lon, lat = features[node]["geometry"]["coordinates"]
    ring = features[f"way/{way}"]["geometry"]["coordinates"][0]
    east = 111320*math.cos(math.radians(lat))
    segments = []
    for a,b in zip(ring,ring[1:]):
        x,y=(a[0]-lon)*east,(a[1]-lat)*111320
        dx,dy=(b[0]-a[0])*east,(b[1]-a[1])*111320
        if dx==0 and dy==0:continue
        t=max(0,min(1,-(x*dx+y*dy)/(dx*dx+dy*dy)))
        segments.append((math.hypot(x+t*dx,y+t*dy),math.degrees(math.atan2(dx,dy))%180))
    offset,bearing=min(segments)
    if offset>4:raise ValueError("부천역 2번 출구와 남측 외곽 변을 다시 확인하세요.")
    mesh=Mesh()
    textures=[]
    for role in ("sign","wall","facade","floor"):
        textures.append(Image.open(ROOT/"public/station-surfaces-2026"/f"{photo['page']}-{role}.webp").convert("RGB"))
        mesh.material(role,"ffffff",len(textures)-1)
    for name,color in {"stone":"aba8a0","riser":"827e75","rail":"acaaa5","truss":"b1ada7","soffit":"6b655f"}.items():
        mesh.material(name,color)
    for i in range(20):
        height=(i+1)*.155
        mesh.box("riser",0,height/2,1.8-i*.34,15.7,height,.345)
        mesh.box("stone",0,height-.01,1.8-i*.34,15.76,.045,.35)
    mesh.face("floor",[(-8.7,.015,4.9),(8.7,.015,4.9),(8.7,.015,1.99),(-8.7,.015,1.99)],
              [(0,1),(9.8,1),(9.8,0),(0,0)])
    def bar_z(x,z1,y1,z2,y2):
        mesh.face("rail",[(x-.038,y1,z1),(x+.038,y1,z1),(x+.038,y2,z2),(x-.038,y2,z2)])
        mesh.face("rail",[(x,y1-.038,z1),(x,y1+.038,z1),(x,y2+.038,z2),(x,y2-.038,z2)])
    for x in (-7.55,-.31,.31,7.55):
        for i in (0,5,10,15,19):
            surface=(i+1)*.155;mesh.box("rail",x,surface+.46,1.9-i*.34,.075,.92,.075)
        bar_z(x,1.9,1.075,1.9-19*.34,4.02)
    for x in (-8.15,8.15):
        mesh.cylinder("wall",x,1.93,0,7.3,.49,.52)
        mesh.cylinder("soffit",x,1.93,0,.11,.52,.52)
    mesh.box("soffit",0,7.74,-1.2,18.4,.18,6.9)
    for z in (-4.35,-2.2,-.05,2.12):
        for y in (6.97,7.56):mesh.box("truss",0,y,z,18,.07,.08)
        for i in range(15):
            x=-9+i*1.2
            mesh.sloped_box("truss",x,6.98,x+.6,7.56,z,.064,.069)
            mesh.sloped_box("truss",x+.6,7.56,x+1.2,6.98,z,.064,.069)
    mesh.box("stone",0,8.40,2.13,18.45,1.31,.24)
    mesh.face("facade",[(-9.20,7.76,2.26),(9.20,7.76,2.26),(9.20,9.04,2.26),(-9.20,9.04,2.26)],
              [(0,1),(2.3,1),(2.3,0),(0,0)])
    for i in range(18):
        a,b=math.pi*i/18,math.pi*(i+1)/18
        mesh.sloped_box("stone",4.15*math.cos(a),8.91+2.54*math.sin(a),4.15*math.cos(b),8.91+2.54*math.sin(b),2.13,.38,.28)
    for x in (-3.7,3.7):mesh.box("truss",x,6.39,1.73,.06,1.32,.06)
    mesh.box("soffit",0,5.55,1.71,9.7,1.62,.14)
    mesh.face("sign",[(-4.84,4.75,1.79),(4.84,4.75,1.79),(4.84,6.35,1.79),(-4.84,6.35,1.79)],[(0,1),(1,1),(1,0),(0,0)])
    # 계단 상단을 남측 외곽 변에 접속하고, 하단과 차양은 사진에서 보이는 광장 쪽으로 내민다.
    outward=4.8+offset
    for vertices in mesh.parts.values():
        for vertex in vertices:vertex[2]+=outward
    angle=math.radians(bearing)
    focus=[lon+(outward+1.7)*math.cos(angle)/east,lat-(outward+1.7)*math.sin(angle)/111320]
    file="bucheon-2026.glb"
    mesh.write(DEST/file,textures,title="부천역 남부광장 계단",credit=f"{photo['author']} · {photo['license']}. © OpenStreetMap contributors · ODbL.")
    return dict(key="bucheon",page=photo["page"],stations=photo["stations"],file=file,source=node,way=way,kind="portal",bearing=bearing,
                anchor=[lon,lat],focus=focus,bounds=[lon-.00014,lat-.00013,lon+.00014,lat+.00008],
                localFocus=[0,4.4,1.7+outward],span=19.6,height=11.65,occupancy=0,label="남부광장 계단")


def generate():
    base=json.loads((DATA/"station-facilities.json").read_text())["features"]
    more=json.loads((DATA/"regional-facilities.json").read_text())["features"]
    features={f["properties"]["osm"]:f for f in base+more}
    # 2026-12-01 OSM way 617983154는 2번 출구의 지붕이다. 역사 건물 수에는 포함하지 않는다.
    canopy=[[126.932429,37.5270899],[126.9323956,37.5270642],[126.9324769,37.5269978],[126.9325103,37.5270235]]
    features["way/617983154"]={"geometry":{"coordinates":[canopy+[canopy[0]]]}}
    photos={p["page"]:p for p in json.loads((DATA/"station-photos-2026.json").read_text())}
    materials=json.loads((DATA/"station-surface-materials.json").read_text())["materials"]
    DEST.mkdir(exist_ok=True)
    sites=[build(s,features,photos[s["page"]],[m for m in materials if m["page"]==s["page"]]) for s in SITES]
    sites.append(build_guseong(features,photos))
    sites.append(build_bucheon(features,photos[181702095]))
    sites.append(build_street_entrance("dongcheon",194722088,"node/4820118361",80,"2번 출구 정면",features,photos))
    sites.append(build_street_entrance("singal",194877097,"node/3406775031",246,"1번 출구 정면",features,photos))
    (DATA/"station-sites-2026.json").write_text(json.dumps(sites,ensure_ascii=False,indent=2)+"\n")


if __name__=="__main__":
    generate()
