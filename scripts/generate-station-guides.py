"""서울교통공사 2026-08-31 원본 ZIP에서 호선별 공식 안내도 열람용 이미지를 만든다.

uv run --with pillow scripts/generate-station-guides.py 서울교통공사_역이용안내도_20260831.zip
"""
import argparse
import hashlib
import io
import json
import re
import zipfile
from pathlib import Path

from PIL import Image, ImageOps


ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "src/features/subway/data"
DEST = ROOT / "public/station-guides-2026"
ALIASES = {(2, "이대입구"): "이대", (4, "당고개"): "불암산"}


def station_name(name):
    return name.split("(")[0].replace(" ", "").replace("·", "").removesuffix("역")


def generate(archive):
    with archive.open("rb") as file:
        if hashlib.file_digest(file, "sha256").hexdigest() != "198fe443fe86adba8a7eb3026fb8935b46225755b036279fb5f5465e831bc81c":
            raise ValueError("2026-08-31 원본 ZIP과 일치하지 않습니다.")
    # 이 배포본의 최대 JPEG는 14,195px 정사각형이다. JPEG 디코더에서 먼저 축소한다.
    Image.MAX_IMAGE_PIXELS = 14195 ** 2
    stations = {}
    for path in DATA.glob("osm-subway-line-*.json"):
        for station in json.loads(path.read_text())["stations"]:
            stations[(station["lineNumber"], station_name(station["name"]))] = station["id"]
    guides = {}
    with zipfile.ZipFile(archive) as source:
        for member in source.infolist():
            if member.is_dir():
                continue
            name = member.filename
            if not member.flag_bits & 0x800:
                name = name.encode("cp437").decode("cp949")
            line = int(name.split("호선/")[0])
            label = re.sub(r"^\d+\.-[67]호선-|^P?\d+(?:-\d+)?\s*", "", Path(name).stem)
            label = station_name(re.sub(r"_\d+$", "", label))
            station_id = stations[(line, ALIASES.get((line, label), label))]
            if station_id in guides:
                raise ValueError(f"중복 안내도: {name}")
            guides[station_id] = member
        if len(guides) != 276:
            raise ValueError("2026-08-31 배포본의 안내도 수를 확인하세요.")
        DEST.mkdir(parents=True, exist_ok=True)
        for station_id, member in guides.items():
            with Image.open(io.BytesIO(source.read(member))) as image:
                image.draft("RGB", (1440, 1440))
                preview = ImageOps.exif_transpose(image).convert("RGB")
                preview.thumbnail((1440, 1440), Image.Resampling.LANCZOS)
                preview.save(DEST / f"{station_id}.webp", quality=86, method=4)
    (DATA / "station-guides-2026.json").write_text(json.dumps(sorted(guides), indent=2) + "\n")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path)
    generate(parser.parse_args().archive)
