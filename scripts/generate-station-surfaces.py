"""호선별로 판독한 평면의 네 모서리를 정면으로 펴서 실사 재질을 만든다.

uv run --with pillow --with numpy scripts/generate-station-surfaces.py
"""
import json
import math
from pathlib import Path
from urllib.parse import quote

import numpy as np
from PIL import Image


ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "src/features/subway/data"
DEST = ROOT / "public/station-surfaces-2026"
LICENSES = {"공공누리 제1유형":"https://www.kogl.or.kr/info/licenseType1.do",
            "CC0":"https://creativecommons.org/publicdomain/zero/1.0/","CC BY 4.0":"https://creativecommons.org/licenses/by/4.0/",
            "CC BY-SA 4.0":"https://creativecommons.org/licenses/by-sa/4.0/"}


def warp(image, corners, width, height):
    matrix, rhs = [], []
    for (x,y),(u,v) in zip([(0,0),(width,0),(width,height),(0,height)], corners):
        u, v = u*image.width/100, v*image.height/100
        matrix.extend(([x,y,1,0,0,0,-u*x,-u*y],[0,0,0,x,y,1,-v*x,-v*y]))
        rhs.extend((u,v))
    return image.transform((width,height), Image.Transform.PERSPECTIVE, np.linalg.solve(matrix,rhs),Image.Resampling.BICUBIC)


def generate():
    photos = {p["page"]:p for p in json.loads((DATA/"station-photos-2026.json").read_text())}
    samples = json.loads((DATA/"station-surface-samples.json").read_text())
    registry=DATA/"station-surface-materials.json"
    previous={m["file"] for m in json.loads(registry.read_text())["materials"]} if registry.exists() else set()
    DEST.mkdir(exist_ok=True)
    floors = [s for s in samples if s["surface"]=="floor"]
    columns = math.ceil(math.sqrt(len(floors)))
    tile, pad = 128, 2
    atlas = Image.new("RGB",(columns*(tile+2*pad),math.ceil(len(floors)/columns)*(tile+2*pad)))
    index, mapping, credits = [], {}, ["2026년 역사 실사 재질", "원본의 일부를 원근 보정해 축소했다. 바닥 견본은 경계의 명도 차이를 완화해 반복한다.", ""]
    for sample in samples:
        page, surface = sample["page"], sample["surface"]
        photo = photos[page]
        with Image.open(ROOT/"public/station-photos-2026"/f"{page}.webp") as image:
            aspect = sample.get("aspect", {"floor":1,"facade":2.9,"sign":5,"entrance":4,"roof":1.6,"door":1.25,"wall":1.75,"fascia":7.5,"panel":2}[surface])
            width = 256 if surface=="floor" else 640
            height = round(width/aspect)
            rgb=image.convert("RGB")
            strips=sample.get("columns")
            if strips:
                texture=Image.new("RGB",(width,height))
                for j,(left,right) in enumerate(zip(strips,strips[1:])):
                    x0=round(width*j/(len(strips)-1));x1=round(width*(j+1)/(len(strips)-1))
                    texture.paste(warp(rgb,[left[0],right[0],right[1],left[1]],x1-x0,height),(x0,0))
            else:
                texture = warp(rgb,sample["corners"],width,height)
        if surface=="floor":
            # 이음매 부근만 반대쪽 가장자리와 혼합해 타일 무늬가 좌우로 뒤집히는 현상을 피한다.
            pixels=np.asarray(texture,dtype=float).copy()
            for axis in (0,1):
                arr=np.swapaxes(pixels,0,axis);margin=12
                for k in range(margin):
                    mix=0.5*(1-k/margin)
                    a,b=arr[k].copy(),arr[-k-1].copy()
                    arr[k]=a*(1-mix)+b*mix;arr[-k-1]=b*(1-mix)+a*mix
            texture=Image.fromarray(pixels.astype("uint8"))
            i=len(mapping); x=i%columns*(tile+2*pad)+pad; y=i//columns*(tile+2*pad)+pad
            swatch=texture.resize((tile,tile),Image.Resampling.LANCZOS)
            atlas.paste(Image.fromarray(np.pad(np.asarray(swatch),((pad,pad),(pad,pad),(0,0)),mode="wrap")),(x-pad,y-pad))
            mapping[str(page)]={"x":x,"y":y,"width":tile,"height":tile}
        filename=f"{page}-{surface}.webp"
        texture.save(DEST/filename,quality=90,method=4)
        index.append({"page":page,"surface":surface,"file":filename,"aspect":round(aspect,3)})
        credits.extend([filename+"  "+photo["file"],photo["taken"]+"  "+photo["author"]+"  "+photo["license"]+"  "+LICENSES[photo["license"]],
            photo.get("sourceUrl") or "https://commons.wikimedia.org/wiki/File:"+quote(photo["file"].replace(" ","_"))])
        if photo.get("editNote"):
            credits.append(photo["editNote"])
        credits.append("")
    atlas.save(DEST/"platform-floors.webp",quality=90,method=4)
    registry.write_text(json.dumps({"materials":index,"floors":mapping},ensure_ascii=False,separators=(",",":"))+"\n")
    (DEST/"credits.txt").write_text("\n".join(credits))
    # 지난 생성 목록에 있던 파일만 정리해 삭제·재분류된 견본이 배포 디렉터리에 남지 않게 한다.
    for filename in previous-{m["file"] for m in index}:
        if Path(filename).name==filename and filename.endswith(".webp"):
            (DEST/filename).unlink(missing_ok=True)


if __name__=="__main__":
    generate()
