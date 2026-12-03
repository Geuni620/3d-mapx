"""자양역 2번 출구 촬영본과 OSM 외곽으로 지도·비교 화면에서 공유할 GLB를 만든다.

uv run --with numpy --with pillow --with mapbox-earcut scripts/generate-jayang-exterior.py Jayang_Station_20260416.jpg
"""
import argparse
import hashlib
import io
import json
import math
import struct
from pathlib import Path

import mapbox_earcut
import numpy as np
from PIL import Image, ImageEnhance


ROOT = Path(__file__).resolve().parents[1]
DEST = ROOT / "public/station-models"
DATA = ROOT / "src/features/subway/data"
STATION = "osm-node-6048955206"
CENTER = (127.06672, 37.53155)
BEARING = math.radians(19.7937829573)
ORIGINAL_HASH = "0562370b70b6a556029697d2bde8f5958576e452d6c6d6475f2763d397b50421"


def wall_textures(photo):
    if hashlib.sha256(photo.read_bytes()).hexdigest() != ORIGINAL_HASH:
        raise ValueError("Motoko C. K.의 6240×4160 원본 사진을 사용하세요.")
    image = Image.open(photo).convert("RGB")
    def rectify(width,height,points):
        corners = np.array(points) * (image.width / 1280)
        matrix, values = [], []
        for (x, y), (u, v) in zip([(0, 0), (width, 0), (width, height), (0, height)], corners):
            matrix.extend(([x,y,1,0,0,0,-u*x,-u*y], [0,0,0,x,y,1,-v*x,-v*y]))
            values.extend((u,v))
        return image.transform((width,height), Image.Transform.PERSPECTIVE, np.linalg.solve(matrix, values), Image.Resampling.BICUBIC)
    # 1280px 검토본에서 읽은 외장 모서리. 수평 창틀과 패널 줄눈의 소실점을 보정한다.
    height=454
    wall = rectify(1536,height,[(568,291),(1248,78),(1245,421),(564,510)])
    # 2번 출구 표지와 차양은 별도 입체다. 가려진 유리 칸만 같은 사진의 이웃 창으로 복원한다.
    strip = wall.crop((535, 290, 1015, height))
    wall.paste(strip.resize((490, height-290)), (1046, 290))
    panel = wall.crop((6, 0, 227, height))
    pole = rectify(88,430,[(967.2,349.0),(977.7,347.9),(983.1,420.1),(973.0,417.9)])
    # 그늘에서 촬영한 교각은 모형 조명이 한 번 더 적용되므로 표면 밝기를 보정한다.
    concrete = ImageEnhance.Brightness(rectify(190,320,[(221,445),(241,445),(241,535),(221,535)])).enhance(1.65)
    plaza = rectify(512,512,[(74,757),(372,757),(418,838),(35,838)])
    return wall, panel, pole, concrete, plaza


def local(lon, lat):
    east = (lon-CENTER[0]) * 111320 * math.cos(math.radians(CENTER[1]))
    north = (lat-CENTER[1]) * 111320
    return (east*math.sin(BEARING)+north*math.cos(BEARING), east*math.cos(BEARING)-north*math.sin(BEARING))


def clip(ring, x, keep_greater):
    result = []
    for a,b in zip(ring[-1:] + ring[:-1],ring):
        a_in = (a[0] >= x) if keep_greater else (a[0] <= x)
        b_in = (b[0] >= x) if keep_greater else (b[0] <= x)
        if a_in != b_in:
            t = (x-a[0])/(b[0]-a[0])
            result.append((x,a[1]+t*(b[1]-a[1])))
        if b_in:
            result.append(b)
    return result


class Mesh:
    """재질별 삼각형 묶음을 하나의 glTF 메시로 내보낸다."""
    def __init__(self):
        self.parts = {}
        self.colors = {}

    def material(self, name, color, texture=None):
        rgb = [int(color[i:i+2],16)/255 for i in (0,2,4)]
        linear = [v/12.92 if v <= 0.04045 else ((v+0.055)/1.055)**2.4 for v in rgb]
        pbr = {"baseColorFactor": [*linear,1], "metallicFactor": 0, "roughnessFactor": 0.85}
        if texture is not None:
            pbr["baseColorTexture"] = {"index": texture}
        self.colors[name] = {"name": name, "doubleSided": True, "pbrMetallicRoughness": pbr}
        if texture in (0,1,2):
            self.colors[name]["extensions"] = {"KHR_materials_unlit": {}}

    def face(self, material, pts, uv=None, outward=None):
        a,b,c = np.array(pts[:3])
        normal = np.cross(b-a,c-a)
        length = np.linalg.norm(normal)
        if length < 0.00000001:
            return
        normal /= length
        indices = [0,1,2] if len(pts)==3 else [0,1,2,0,2,3]
        if outward is not None and np.dot(normal,outward)<0:
            indices = list(reversed(indices))
            normal *= -1
        buf = self.parts.setdefault(material, [])
        for i in indices:
            buf.append([*pts[i], *normal, *(uv[i] if uv else (0,0))])

    def box(self, material, x,y,z, sx,sy,sz):
        self.sloped_box(material,x-sx/2,y,x+sx/2,y,z,sy,sz)

    def sloped_box(self, material, x1,y1,x2,y2,z,h,d):
        pts = [(x,y+v*h/2,z+s*d/2) for x,y in [(x1,y1),(x2,y2)] for v,s in [(-1,-1),(-1,1),(1,1),(1,-1)]]
        for corners in [(0,1,2,3),(4,7,6,5),(0,4,5,1),(1,5,6,2),(2,6,7,3),(3,7,4,0)]:
            self.face(material,[pts[i] for i in corners])

    def cylinder(self, material,x,z,y0,y1,r0,r1):
        for i in range(20):
            a,b=[j*math.tau/20 for j in (i,i+1)]
            self.face(material,[(x+math.cos(t)*r,y,z+math.sin(t)*r) for t,y,r in [(a,y0,r0),(a,y1,r1),(b,y1,r1),(b,y0,r0)]],
                      [(i/5,1),(i/5,0),((i+1)/5,0),((i+1)/5,1)])

    def write(self, dest, images, title="자양역 7호선", credit="Facade photograph © Motoko C. K., CC BY 4.0. Footprint © OpenStreetMap contributors."):
        gltf = {"asset":{"version":"2.0","generator":"3d-mapx · station exterior","copyright":credit},
                "extensionsUsed":["KHR_materials_unlit"],"scene":0,"scenes":[{"nodes":[0]}],"nodes":[{"mesh":0}],"meshes":[{"name":title,"primitives":[]}],
                "materials":list(self.colors.values()),"bufferViews":[],"accessors":[],"images":[],
                "samplers":[{"wrapS":10497,"wrapT":33071,"minFilter":9987,"magFilter":9729}],"textures":[]}
        blob = bytearray()
        def view(data, target=None):
            blob.extend(b"\0"*((-len(blob))%4))
            desc={"buffer":0,"byteOffset":len(blob),"byteLength":len(data)}
            if target: desc["target"]=target
            gltf["bufferViews"].append(desc); blob.extend(data)
            return len(gltf["bufferViews"])-1
        for i,im in enumerate(images):
            io_buf=io.BytesIO()
            if im.mode=="RGBA":
                im.save(io_buf,format="PNG")
                mime="image/png"
            else:
                im.save(io_buf,format="JPEG",quality=93,subsampling=0)
                mime="image/jpeg"
            gltf["images"].append({"mimeType":mime,"bufferView":view(io_buf.getvalue())})
            gltf["textures"].append({"sampler":0,"source":i})
        for name,values in self.parts.items():
            data=np.asarray(values,dtype="<f4");attrs={}
            for key,cols,kind in [("POSITION",slice(0,3),"VEC3"),("NORMAL",slice(3,6),"VEC3"),("TEXCOORD_0",slice(6,8),"VEC2")]:
                col=data[:,cols];desc={"bufferView":view(col.tobytes(),34962),"componentType":5126,"count":len(col),"type":kind}
                if key=="POSITION": desc.update(min=col.min(0).tolist(),max=col.max(0).tolist())
                attrs[key]=len(gltf["accessors"]);gltf["accessors"].append(desc)
            gltf["meshes"][0]["primitives"].append({"material":list(self.colors).index(name),"attributes":attrs})
        blob.extend(b"\0"*((-len(blob))%4));gltf["buffers"]=[{"byteLength":len(blob)}]
        head=json.dumps(gltf,separators=(",",":"),ensure_ascii=False).encode();head+=b" "*((-len(head))%4)
        dest.write_bytes(struct.pack("<4sII",b"glTF",2,28+len(head)+len(blob))+struct.pack("<I4s",len(head),b"JSON")+head+struct.pack("<I4s",len(blob),b"BIN\0")+blob)


def build(photo):
    wall,panel,pole,concrete,plaza=wall_textures(photo)
    records=json.loads((DATA/"station-facilities.json").read_text())["features"]
    footprint=next(f for f in records if f["properties"]["osm"]=="way/946455007")
    ring=[local(*p) for p in footprint["geometry"]["coordinates"][0][:-1]]
    platform=-json.loads((DATA/"station-structures.json").read_text())[STATION]["depth"]
    base, top = platform-7.2, platform+3.85
    mesh=Mesh()
    for name,color in {"concrete":"8b8b83","base":"777b75","girder":"52616a","shadow":"414d54","rim":"8e9fa5",
                       "roof":"a8b9be","road":"777b7e","lane":"d6d3bc","frame":"71828b","soffit":"68777a",
                       "stair":"c3c7c2","step":"9da39f","rail":"aac0c1","canopy":"376c74","metal":"aebfc0",
                       "letter":"edf3e7","marker":"23515b","yellow":"e6bb58"}.items(): mesh.material(name,color)
    mesh.material("signed-east-wall","ffffff",0);mesh.material("plain-panel","ffffff",1)
    mesh.material("exit-two-sign","ffffff",2)
    mesh.material("concrete","ffffff",3)
    xmin,xmax=min(x for x,z in ring),max(x for x,z in ring)
    def shell(poly,y0,y1):
        xy=np.asarray(poly,dtype=np.float64)
        idx=mapbox_earcut.triangulate_float64(xy,np.array([len(poly)],dtype=np.uint32))
        for y,mat,normal in [(y0,"soffit",(0,-1,0)),(y1,"roof",(0,1,0))]:
            for i in range(0,len(idx),3):mesh.face(mat,[(poly[j][0],y,poly[j][1]) for j in idx[i:i+3]],outward=normal)
        for a,b in zip(poly,poly[1:]+poly[:1]):
            x,z=a;xx,zz=b
            east=z>11 and zz>11 and abs(x-xx)>1
            signed=east and x< xmin+39.01 and xx<xmin+39.01
            mat="signed-east-wall" if signed else "plain-panel"
            def u(px,pz):
                return (px-xmin)/39 if signed else (px if abs(xx-x)>abs(zz-z) else pz)/5.6
            uv=[(u(px,pz),(top-y)/(top-base)) for px,y,pz in [(x,y0,z),(xx,y0,zz),(xx,y1,zz),(x,y1,z)]]
            mesh.face(mat,[(x,y0,z),(xx,y0,zz),(xx,y1,zz),(x,y1,z)],uv)
    # 대합실은 양 끝에 있고 그 사이에는 고가 승강장 하부 공간이 열린다.
    for lo,hi,lower in [(xmin,xmin+39,base),(xmin+39,-30,base),(-30,19.6,platform-1.25),(19.6,xmax,base)]:
        poly=clip(clip(ring,lo,True),hi,False)
        shell(poly,lower,top)
    # 역사와 바로 접하는 상부 도로와 하부 철도교의 짧은 접속부만 표현한다.
    for z in (-5.45,4.95):
        mesh.box("girder",-9,top+1.06,z,216,1.88,8.8)
        mesh.box("road",-9,top+2.10,z,216,0.20,9.45)
        for side in (-1,1):
            mesh.box("rim",-9,top+2.53,z+side*4.65,216,0.66,0.24)
            mesh.box("shadow",-9,top+0.26,z+side*4.28,216,0.19,0.35)
            mesh.box("rim",-9,top+3.00,z+side*4.65,216,0.08,0.08)
            for x in np.arange(-116,99,4.2):
                mesh.box("frame",x,top+2.8,z+side*4.65,0.075,0.52,0.075)
            for x in np.arange(-116,99,5.6):
                mesh.box("shadow",x,top+1.03,z+side*4.42,0.13,1.60,0.15)
        for x in np.arange(-112,99,9):
            mesh.box("shadow",x,top+0.13,z,0.28,0.22,8.65)
        for x in np.arange(-114,98,11): mesh.box("lane",x,top+2.215,z,4.3,0.014,0.12)
    for x in (-91,-58,-24,10,44,78):
        mesh.cylinder("frame",x,8.98,top+2.15,top+6.8,0.065,0.055)
        mesh.box("frame",x,top+6.8,8.55,0.09,0.09,0.98)
        mesh.box("shadow",x,top+6.75,8.15,0.22,0.15,0.52)
    for x in (-111,-95,-73,-48,-23,2,27,52,77,96):
        for z in (-6.0,6.0):
            approach = x < xmin or x > xmax
            height = top+0.04 if approach else (base-0.22 if x < -30 or x > 19.6 else platform-1.35)
            radius = 1.48 if approach else 1.18
            mesh.cylinder("concrete",x,z,0,height-1.38,radius,radius)
            mesh.cylinder("base",x,z,0,0.68,radius+0.04,radius+0.04)
            mesh.cylinder("concrete",x,z,height-1.38,height,radius,radius+0.68)
        mesh.box("girder",x,height+0.05,0,2.2,0.46,17.4)
    for x,span in ((-100.3,33.7),(91.8,17.3)):
        for z in (-4.0,4.0):
            mesh.box("girder",x,platform-2.18,z,span,1.5,0.42)
        mesh.box("soffit",x,platform-1.30,0,span,0.35,13.3)
        for side in (-1,1):
            mesh.box("frame",x,platform-0.24,side*6.52,span,0.08,0.08)
            for xx in np.arange(x-span/2,x+span/2,2.1):
                mesh.box("frame",xx,platform-0.69,side*6.52,0.06,0.9,0.06)
    for z in (-10.25,10.4):
        mesh.box("frame",0,top+0.1,z,166,0.22,4.1)
        # 사진 상단의 좁은 채광 지붕과 가로 리브.
        for side in (-1,1):
            for x in np.arange(-82,84,3.2):
                mesh.face("roof",[(x-1.58,top+0.23,z+side*1.85),(x+1.58,top+0.23,z+side*1.85),
                                  (x+1.58,top+0.72,z),(x-1.58,top+0.72,z)],outward=(0,1,0))
    # 사진 속 계단의 지상 시작점은 OSM 2번 출구에 고정한다. 계단참과 차양 비례는 촬영면 기준이다.
    exit2=next(f for f in records if f["properties"]["osm"]=="node/3401325746")
    foot,z=local(*exit2["geometry"]["coordinates"])
    rise=base+0.14;run=rise*1.72;landing=1.64;width=3.05
    for level in range(3):
        start=foot+level*(run/3+landing);end=start+run/3;y=level*rise/3;ey=(level+1)*rise/3
        mesh.sloped_box("soffit",start,y-0.09,end,ey-0.09,z,0.29,width+0.28)
        for i in range(14):
            mesh.box("step",start+(i+0.5)*(end-start)/14,y+(i+1)*(ey-y)/14-0.09,z,(end-start)/14,0.18,width)
        mesh.box("step",end+landing/2,ey-0.11,z,landing,0.25,width+0.28)
        for edge in (-1,1):
            side=z+edge*width/2
            mesh.sloped_box("stair",start,y+0.38,end,ey+0.38,side,1.08,0.18)
            mesh.box("stair",end+landing/2,ey+0.38,side,landing,1.08,0.18)
            mesh.sloped_box("rail",start,y+0.97,end,ey+0.97,side,0.075,0.075)
            for t in (0,0.48,0.95):
                mesh.box("metal",start+t*(end-start),y+t*(ey-y)+1.57,side,0.065,2.25,0.065)
        for i in range(8):
            lo,hi=[-math.pi/2+math.pi*j/8 for j in (i,i+1)]
            def cover(px,py,t):return (px,py+2.55+0.64*math.cos(t),z+(width/2+0.12)*math.sin(t))
            mesh.face("canopy",[cover(start,y,lo),cover(end,ey,lo),cover(end,ey,hi),cover(start,y,hi)],outward=(0,1,0))
            for px,py in ((start,y),(end,ey)):
                mesh.face("metal",[cover(px-0.048,py+0.025,lo),cover(px+0.048,py+0.025,lo),cover(px+0.048,py+0.025,hi),cover(px-0.048,py+0.025,hi)],outward=(0,1,0))
    last=foot+run+3*landing
    mesh.box("girder",last-0.4,rise-0.16,z-1.5,2.1,0.36,4.5)
    for x in (foot+run/3+landing,foot+2*run/3+2*landing):
        mesh.cylinder("concrete",x,z,0,(x-foot)/(last-foot)*rise-0.23,0.26,0.26)
    px,pz=foot+run/3+landing,z+width/2+0.15
    bottom=rise/3+3.10
    mesh.cylinder("metal",px,pz,rise/3,bottom+0.1,0.09,0.09)
    mesh.box("marker",px,bottom+0.97,pz,0.38,1.94,0.30)
    mesh.face("exit-two-sign",[(px-0.19,bottom,pz+0.16),(px+0.19,bottom,pz+0.16),(px+0.19,bottom+1.94,pz+0.16),(px-0.19,bottom+1.94,pz+0.16)],[(0,1),(1,1),(1,0),(0,0)])
    DEST.mkdir(exist_ok=True)
    mesh.write(DEST/"jayang-exterior.glb",[wall,panel,pole,concrete])
    plaza.save(DEST/"jayang-plaza.webp",quality=86)


if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("original_photo",type=Path)
    build(parser.parse_args().original_photo)
