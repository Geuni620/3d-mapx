"""
완전 오프라인 Blender 5.2 LTS `bpy` 산타 3D 에셋 마스터 빌더.

docs/santa-asset-concepts/01~04 레퍼런스 시트를 기준으로
2.2등신 Pixar풍 산타(말린 콧수염·다발 웨이브 수염·웃는 입·뒤 곱슬머리·양털 트리밍·벨벳 코트·버클 벨트·트레드 부츠),
독립 소품(황동 랜턴·태슬 선물 보따리 & 선물상자 3개),
Armature 리깅(수염·모자 꼬리·코트 밑단 보조본 포함),
5종 루프 NLA 애니메이션(idle, wave, spin, groove, manse)을 생성한다.

실행 예:
  /Applications/Blender.app/Contents/MacOS/Blender \
    --background --offline-mode --factory-startup \
    --python scripts/santa-asset/build-santa-blender.py
"""

from __future__ import annotations

import json
import math
import struct
from pathlib import Path
from typing import Sequence

import bmesh
import bpy
from mathutils import Vector

REPO_ROOT = Path(__file__).resolve().parents[2]
CONCEPT_DIR = REPO_ROOT / "docs" / "santa-asset-concepts"
MASTER_BLEND_PATH = REPO_ROOT / "assets" / "santa" / "santa-master.blend"
OUTPUT_GLB_PATH = REPO_ROOT / "public" / "christmas" / "santa-claus.glb"


# ---------------------------------------------------------------------------
# 1. PBR 재질 라이브러리 (외부 파일 의존 0)
# ---------------------------------------------------------------------------


def create_material_library() -> dict[str, bpy.types.Material]:
    """벨벳·양털·수염·피부·가죽·황동·유리 발광 PBR 재질 세트를 생성한다.

    WebGPU/WebGL2 양쪽에서 노멀 탄젠트 오류 없이 선명하고 가볍게 렌더되도록
    실제 3D 지오메트리 요철(양털 범프·벨벳 주름)과 KHR_materials_sheen/clearcoat를 조합한다.
    """
    mats: dict[str, bpy.types.Material] = {}

    def build_pbr(
        name: str,
        base_color: tuple[float, float, float, float],
        roughness: float,
        metallic: float = 0.0,
        sheen: float = 0.0,
        sheen_tint: tuple[float, float, float, float] = (1.0, 0.88, 0.86, 1.0),
        coat: float = 0.0,
        coat_roughness: float = 0.15,
        emission: tuple[float, float, float, float] | None = None,
        emission_strength: float = 0.0,
    ) -> bpy.types.Material:
        mat = bpy.data.materials.new(name=name)
        bsdf = mat.node_tree.nodes.get("Principled BSDF")
        bsdf.inputs["Base Color"].default_value = base_color
        bsdf.inputs["Roughness"].default_value = roughness
        bsdf.inputs["Metallic"].default_value = metallic
        bsdf.inputs["Sheen Weight"].default_value = sheen
        bsdf.inputs["Sheen Roughness"].default_value = 0.45
        bsdf.inputs["Sheen Tint"].default_value = sheen_tint
        bsdf.inputs["Coat Weight"].default_value = coat
        bsdf.inputs["Coat Roughness"].default_value = coat_roughness
        if emission is not None and emission_strength > 0.0:
            bsdf.inputs["Emission Color"].default_value = emission
            bsdf.inputs["Emission Strength"].default_value = emission_strength

        mats[name] = mat
        return mat

    # 딥 크림슨 벨벳 코트 & 모자 & 벙어리장갑 (풍부한 크림슨 + 부드러운 벨벳 쉰)
    build_pbr(
        "Santa_Velvet_Red",
        base_color=(0.68, 0.045, 0.068, 1.0),
        roughness=0.72,
        sheen=0.85,
        sheen_tint=(1.0, 0.62, 0.58, 1.0),
    )
    # 짙은 와인벨벳 선물 보따리
    build_pbr(
        "Santa_Sack_Velvet",
        base_color=(0.44, 0.032, 0.072, 1.0),
        roughness=0.78,
        sheen=0.78,
        sheen_tint=(0.98, 0.56, 0.62, 1.0),
    )
    # 복슬복슬 크림 양털 트리밍
    build_pbr(
        "Santa_Sherpa_Fur",
        base_color=(0.96, 0.92, 0.84, 1.0),
        roughness=0.88,
        sheen=0.55,
        sheen_tint=(1.0, 0.98, 0.94, 1.0),
    )
    # 부드러운 크림화이트 웨이브 수염·눈썹·뒷머리
    build_pbr(
        "Santa_Beard_Hair",
        base_color=(0.97, 0.95, 0.90, 1.0),
        roughness=0.50,
        sheen=0.40,
        sheen_tint=(1.0, 0.99, 0.96, 1.0),
    )
    # 따뜻한 복숭아빛 피부
    build_pbr("Santa_Skin", base_color=(0.94, 0.68, 0.54, 1.0), roughness=0.48)
    # 홍조 볼·빨간 코
    build_pbr("Santa_Rosy_Blush", base_color=(0.90, 0.36, 0.32, 1.0), roughness=0.42)
    # 입안 어두운 공간 / 혀 / 치아
    build_pbr("Santa_Mouth_Dark", base_color=(0.14, 0.02, 0.03, 1.0), roughness=0.75)
    build_pbr("Santa_Tongue", base_color=(0.78, 0.25, 0.30, 1.0), roughness=0.35)
    build_pbr("Santa_Teeth", base_color=(0.97, 0.96, 0.93, 1.0), roughness=0.20)
    # 눈 흰자 / 따뜻한 갈색 홍채 / 동공 / 캐치라이트
    build_pbr("Santa_Eye_White", base_color=(0.97, 0.97, 0.98, 1.0), roughness=0.14, coat=0.6, coat_roughness=0.04)
    build_pbr("Santa_Eye_Iris", base_color=(0.28, 0.13, 0.04, 1.0), roughness=0.10, coat=0.9, coat_roughness=0.03)
    build_pbr("Santa_Eye_Pupil", base_color=(0.015, 0.015, 0.02, 1.0), roughness=0.06, coat=1.0, coat_roughness=0.02)
    build_pbr(
        "Santa_Eye_Catchlight",
        base_color=(1.0, 1.0, 1.0, 1.0),
        roughness=0.05,
        emission=(1.0, 1.0, 1.0, 1.0),
        emission_strength=2.2,
    )
    # 검은 가죽 벨트 & 진한 갈색 트레드 부츠
    build_pbr("Santa_Belt_Leather", base_color=(0.06, 0.055, 0.06, 1.0), roughness=0.34, metallic=0.08, coat=0.35, coat_roughness=0.22)
    build_pbr("Santa_Boot_Leather", base_color=(0.15, 0.085, 0.052, 1.0), roughness=0.38, metallic=0.05, coat=0.28, coat_roughness=0.25)
    build_pbr("Santa_Boot_Sole", base_color=(0.05, 0.038, 0.032, 1.0), roughness=0.72)
    # 버클 & 랜턴 빈티지 황동 / 금실 태슬
    build_pbr("Santa_Brass_Gold", base_color=(0.90, 0.66, 0.20, 1.0), roughness=0.24, metallic=0.86)
    build_pbr("Santa_Lantern_Brass", base_color=(0.62, 0.44, 0.16, 1.0), roughness=0.30, metallic=0.84)
    build_pbr(
        "Santa_Lantern_Flame",
        base_color=(1.0, 0.94, 0.74, 1.0),
        roughness=0.15,
        emission=(1.0, 0.76, 0.32, 1.0),
        emission_strength=5.2,
    )
    build_pbr("Santa_Cord_Gold", base_color=(0.86, 0.66, 0.24, 1.0), roughness=0.52, metallic=0.28)
    # 선물상자 3색
    build_pbr("Gift_Forest_Green", base_color=(0.06, 0.28, 0.15, 1.0), roughness=0.42)
    build_pbr("Gift_Crimson", base_color=(0.64, 0.05, 0.08, 1.0), roughness=0.38)
    build_pbr("Gift_Champagne", base_color=(0.85, 0.70, 0.42, 1.0), roughness=0.32, metallic=0.34)

    return mats


# ---------------------------------------------------------------------------
# 2. 기하/스컬핑 헬퍼(서브디비전, 레이스, 테이퍼드 커브 다발, 양털 범프 변위)
# ---------------------------------------------------------------------------
def _apply_smooth_and_uv(obj: bpy.types.Object) -> None:
    mesh = obj.data
    if not isinstance(mesh, bpy.types.Mesh):
        return
    mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))
    if not mesh.uv_layers:
        uv_layer = mesh.uv_layers.new(name="UVMap")
        verts = mesh.vertices
        for loop in mesh.loops:
            co = verts[loop.vertex_index].co
            angle = math.atan2(co.y, co.x) / (2.0 * math.pi) + 0.5
            uv_layer.data[loop.index].uv = (angle, co.z * 0.8 + 0.5)
    mesh.update()


def _create_lathe_mesh(
    name: str,
    profile_rz: Sequence[tuple[float, float]],
    segments: int,
    mat: bpy.types.Material,
    scale_xyz: tuple[float, float, float] = (1.0, 1.0, 1.0),
    location: tuple[float, float, float] = (0.0, 0.0, 0.0),
    cap_bottom: bool = True,
    cap_top: bool = True,
    fold_amp: float = 0.0,
    fold_freq: int = 8,
) -> bpy.types.Object:
    bm = bmesh.new()
    rings: list[list[bmesh.types.BMVert]] = []
    for r_idx, (r, z) in enumerate(profile_rz):
        ring = []
        v_norm = r_idx / max(1, len(profile_rz) - 1)
        for i in range(segments):
            theta = (i / segments) * 2.0 * math.pi
            fold = 1.0 + fold_amp * math.sin(theta * fold_freq + v_norm * 2.2) * math.sin(v_norm * math.pi)
            x = math.cos(theta) * r * fold * scale_xyz[0]
            y = math.sin(theta) * r * fold * scale_xyz[1]
            ring.append(bm.verts.new((x, y, z * scale_xyz[2])))
        rings.append(ring)

    bm.verts.ensure_lookup_table()
    for r_idx in range(len(rings) - 1):
        ra = rings[r_idx]
        rb = rings[r_idx + 1]
        for i in range(segments):
            ni = (i + 1) % segments
            bm.faces.new((ra[i], ra[ni], rb[ni], rb[i]))

    if cap_bottom and profile_rz[0][0] > 1e-4:
        c_bot = bm.verts.new((0.0, 0.0, profile_rz[0][1] * scale_xyz[2]))
        ra = rings[0]
        for i in range(segments):
            ni = (i + 1) % segments
            bm.faces.new((c_bot, ra[ni], ra[i]))
    if cap_top and profile_rz[-1][0] > 1e-4:
        c_top = bm.verts.new((0.0, 0.0, profile_rz[-1][1] * scale_xyz[2]))
        rb = rings[-1]
        for i in range(segments):
            ni = (i + 1) % segments
            bm.faces.new((c_top, rb[i], rb[ni]))

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()

    obj = bpy.data.objects.new(name, mesh)
    obj.location = location
    obj.data.materials.append(mat)
    bpy.context.collection.objects.link(obj)
    _apply_smooth_and_uv(obj)
    return obj


def _create_sphere(
    name: str,
    radius: float,
    location: tuple[float, float, float],
    mat: bpy.types.Material,
    scale: tuple[float, float, float] = (1.0, 1.0, 1.0),
    rotation: tuple[float, float, float] = (0.0, 0.0, 0.0),
    u_seg: int = 24,
    v_seg: int = 16,
    fluff_amp: float = 0.0,
    fluff_freq: float = 16.0,
) -> bpy.types.Object:
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=u_seg, v_segments=v_seg, radius=radius)
    if fluff_amp > 0.0:
        for v in bm.verts:
            n = v.co.normalized()
            bump = (
                math.sin(n.x * fluff_freq) * math.cos(n.y * fluff_freq * 1.1) * math.sin(n.z * fluff_freq * 0.9)
                + 0.45 * math.cos((n.x + n.z) * fluff_freq * 1.7)
            )
            v.co += n * (bump * fluff_amp)
    for v in bm.verts:
        v.co.x *= scale[0]
        v.co.y *= scale[1]
        v.co.z *= scale[2]
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    obj.location = location
    obj.rotation_euler = rotation
    obj.data.materials.append(mat)
    bpy.context.collection.objects.link(obj)
    _apply_smooth_and_uv(obj)
    return obj


def _create_fluffy_torus(
    name: str,
    major_r: float,
    minor_r: float,
    location: tuple[float, float, float],
    mat: bpy.types.Material,
    major_seg: int = 44,
    minor_seg: int = 16,
    scale: tuple[float, float, float] = (1.0, 1.0, 1.0),
    rotation: tuple[float, float, float] = (0.0, 0.0, 0.0),
    fluff_amp: float = 0.015,
    fluff_freq: float = 14.0,
) -> bpy.types.Object:
    bm = bmesh.new()
    rings: list[list[bmesh.types.BMVert]] = []
    for i in range(major_seg):
        u = (i / major_seg) * 2.0 * math.pi
        cu, su = math.cos(u), math.sin(u)
        ring = []
        for j in range(minor_seg):
            v = (j / minor_seg) * 2.0 * math.pi
            cv, sv = math.cos(v), math.sin(v)
            bump = (
                fluff_amp
                * (
                    math.sin(u * fluff_freq + v * 3.0) * math.cos(v * 5.0 - u * 7.0)
                    + 0.45 * math.sin(u * (fluff_freq * 1.7) - v * 4.0)
                )
            )
            rr = minor_r + bump
            x = (major_r + rr * cv) * cu * scale[0]
            y = (major_r + rr * cv) * su * scale[1]
            z = rr * sv * scale[2]
            ring.append(bm.verts.new((x, y, z)))
        rings.append(ring)

    bm.verts.ensure_lookup_table()
    for i in range(major_seg):
        ni = (i + 1) % major_seg
        for j in range(minor_seg):
            nj = (j + 1) % minor_seg
            bm.faces.new((rings[i][j], rings[ni][j], rings[ni][nj], rings[i][nj]))

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    obj.location = location
    obj.rotation_euler = rotation
    obj.data.materials.append(mat)
    bpy.context.collection.objects.link(obj)
    _apply_smooth_and_uv(obj)
    return obj


def _create_tapered_strand(
    name: str,
    points_r: Sequence[tuple[float, float, float, float]],
    mat: bpy.types.Material,
    ring_seg: int = 12,
    samples_per_seg: int = 5,
    groove_amp: float = 0.0,
    groove_count: int = 6,
) -> bpy.types.Object:
    """Catmull-Rom 스플라인을 따라 굵기가 변하는 3D 조각 가닥(수염·콧수염·모자 꼬리·팔 소매)을 생성한다."""
    pts = [Vector((p[0], p[1], p[2])) for p in points_r]
    radii = [p[3] for p in points_r]

    def sample_catmull(p0: Vector, p1: Vector, p2: Vector, p3: Vector, t: float) -> Vector:
        t2 = t * t
        t3 = t2 * t
        return 0.5 * (
            (2.0 * p1)
            + (-p0 + p2) * t
            + (2.0 * p0 - 5.0 * p1 + 4.0 * p2 - p3) * t2
            + (-p0 + 3.0 * p1 - 3.0 * p2 + p3) * t3
        )

    def sample_scalar(a: float, b: float, c: float, d: float, t: float) -> float:
        t2 = t * t
        t3 = t2 * t
        val = 0.5 * (
            (2.0 * b)
            + (-a + c) * t
            + (2.0 * a - 5.0 * b + 4.0 * c - d) * t2
            + (-a + 3.0 * b - 3.0 * c + d) * t3
        )
        return max(0.004, val)

    centers: list[Vector] = []
    r_list: list[float] = []
    n_pts = len(pts)
    for idx in range(n_pts - 1):
        p0 = pts[max(0, idx - 1)]
        p1 = pts[idx]
        p2 = pts[idx + 1]
        p3 = pts[min(n_pts - 1, idx + 2)]
        r0 = radii[max(0, idx - 1)]
        r1 = radii[idx]
        r2 = radii[idx + 1]
        r3 = radii[min(n_pts - 1, idx + 2)]
        steps = samples_per_seg + (1 if idx == n_pts - 2 else 0)
        for s in range(steps):
            t = s / samples_per_seg
            centers.append(sample_catmull(p0, p1, p2, p3, t))
            r_list.append(sample_scalar(r0, r1, r2, r3, t))

    bm = bmesh.new()
    rings: list[list[bmesh.types.BMVert]] = []
    prev_up = Vector((0.0, 0.0, 1.0))

    for idx, c in enumerate(centers):
        if idx == 0:
            tangent = (centers[1] - centers[0]).normalized()
        elif idx == len(centers) - 1:
            tangent = (centers[-1] - centers[-2]).normalized()
        else:
            tangent = (centers[idx + 1] - centers[idx - 1]).normalized()
        if tangent.length < 1e-6:
            tangent = Vector((0.0, 0.0, 1.0))

        # 병렬 이동 프레임으로 꼬임 없는 단면 링 구성
        side = tangent.cross(prev_up)
        if side.length < 1e-4:
            alt = Vector((1.0, 0.0, 0.0)) if abs(tangent.x) < 0.8 else Vector((0.0, 1.0, 0.0))
            side = tangent.cross(alt)
        side.normalize()
        up = side.cross(tangent).normalized()
        prev_up = up

        r = r_list[idx]
        ring = []
        for j in range(ring_seg):
            ang = (j / ring_seg) * 2.0 * math.pi
            groove = 1.0 + groove_amp * math.sin(ang * groove_count)
            offset = (side * math.cos(ang) + up * math.sin(ang)) * (r * groove)
            ring.append(bm.verts.new(c + offset))
        rings.append(ring)

    bm.verts.ensure_lookup_table()
    for idx in range(len(rings) - 1):
        ra, rb = rings[idx], rings[idx + 1]
        for j in range(ring_seg):
            nj = (j + 1) % ring_seg
            bm.faces.new((ra[j], ra[nj], rb[nj], rb[j]))

    # 양끝 둥근 캡
    start_t = (centers[0] - centers[1]).normalized()
    end_t = (centers[-1] - centers[-2]).normalized()
    c_start = bm.verts.new(centers[0] + start_t * (r_list[0] * 0.45))
    c_end = bm.verts.new(centers[-1] + end_t * (r_list[-1] * 0.45))
    for j in range(ring_seg):
        nj = (j + 1) % ring_seg
        bm.faces.new((c_start, rings[0][nj], rings[0][j]))
        bm.faces.new((c_end, rings[-1][j], rings[-1][nj]))

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    obj.data.materials.append(mat)
    bpy.context.collection.objects.link(obj)
    _apply_smooth_and_uv(obj)
    return obj


def _create_box(
    name: str,
    size: tuple[float, float, float],
    location: tuple[float, float, float],
    mat: bpy.types.Material,
    rotation: tuple[float, float, float] = (0.0, 0.0, 0.0),
    bevel: float = 0.0,
) -> bpy.types.Object:
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts:
        v.co.x *= size[0]
        v.co.y *= size[1]
        v.co.z *= size[2]
    if bevel > 0.0:
        bmesh.ops.bevel(bm, geom=list(bm.edges), offset=bevel, segments=2, affect="EDGES")
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    obj.location = location
    obj.rotation_euler = rotation
    obj.data.materials.append(mat)
    bpy.context.collection.objects.link(obj)
    _apply_smooth_and_uv(obj)
    return obj


def _bake_transform_and_join(name: str, objs: list[bpy.types.Object]) -> bpy.types.Object:
    """여러 파트 오브젝트를 월드 변환 적용 후 하나의 깔끔한 메시로 병합한다."""
    bpy.ops.object.select_all(action="DESELECT")
    for obj in objs:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    if len(objs) > 1:
        bpy.ops.object.join()
    joined = bpy.context.view_layer.objects.active
    joined.name = name
    joined.data.name = f"{name}_Mesh"
    return joined


# ---------------------------------------------------------------------------
# 3. 2.2등신 Pixar풍 산타 조형 + 독립 소품(황동 랜턴 · 선물 보따리)
# ---------------------------------------------------------------------------
def build_santa_character_parts(mats: dict[str, bpy.types.Material]) -> list[tuple[bpy.types.Object, str]]:
    """
    각 부위 오브젝트와 스키닝 힌트 태그(body/head/beard/hat/arm_L/arm_R/leg_L/leg_R/coat_hem)를 반환한다.
    Blender 좌표계: +Z 위, -Y 정면, +X 산타 왼쪽(화면 오른쪽).
    """
    parts: list[tuple[bpy.types.Object, str]] = []

    def add(obj: bpy.types.Object, tag: str) -> bpy.types.Object:
        parts.append((obj, tag))
        return obj

    # === A. 튼튼한 트레드 가죽 부츠 & 붉은 바지 ===
    for side in (-1, 1):
        s_tag = "leg_R" if side < 0 else "leg_L"
        bx = side * 0.23
        rot_z = side * -0.14

        # 둥글고 탄탄한 부츠 밑창 + 둥근 코 부츠 몸통 + 발목 커프
        sole = _create_lathe_mesh(
            f"Boot_Sole_{s_tag}",
            [(0.125, 0.0), (0.132, 0.022), (0.134, 0.056), (0.126, 0.074)],
            28,
            mats["Santa_Boot_Sole"],
            scale_xyz=(0.94, 1.38, 1.0),
            location=(bx, -0.055, 0.0),
        )
        sole.rotation_euler = (0.0, 0.0, rot_z)
        add(sole, s_tag)

        toe = _create_sphere(
            f"Boot_Toe_{s_tag}",
            0.132,
            (bx - math.sin(rot_z) * 0.095, -0.105, 0.145),
            mats["Santa_Boot_Leather"],
            scale=(0.98, 1.24, 0.80),
            rotation=(0.0, 0.0, rot_z),
        )
        add(toe, s_tag)

        shaft = _create_lathe_mesh(
            f"Boot_Shaft_{s_tag}",
            [(0.115, 0.06), (0.122, 0.16), (0.116, 0.28), (0.128, 0.35)],
            24,
            mats["Santa_Boot_Leather"],
            location=(bx, 0.02, 0.0),
        )
        add(shaft, s_tag)

        boot_cuff = _create_fluffy_torus(
            f"Boot_Cuff_{s_tag}",
            0.126,
            0.036,
            (bx, 0.02, 0.335),
            mats["Santa_Boot_Leather"],
            major_seg=28,
            minor_seg=12,
            fluff_amp=0.002,
        )
        add(boot_cuff, s_tag)

        pants = _create_lathe_mesh(
            f"Pants_{s_tag}",
            [(0.122, 0.33), (0.168, 0.43), (0.178, 0.56)],
            24,
            mats["Santa_Velvet_Red"],
            location=(bx, 0.01, 0.0),
        )
        add(pants, s_tag)

    # === B. 벨벳 플레어 코트 & 셰르파 양털 트리밍 & 가죽 벨트/황동 버클 ===
    coat_profile = [
        (0.585, 0.48),
        (0.605, 0.54),
        (0.565, 0.65),
        (0.495, 0.77),  # 벨트 잘록 라인
        (0.495, 0.85),
        (0.515, 0.96),
        (0.465, 1.10),
        (0.355, 1.22),
        (0.245, 1.28),
    ]
    coat = _create_lathe_mesh(
        "Santa_Coat",
        coat_profile,
        40,
        mats["Santa_Velvet_Red"],
        scale_xyz=(1.0, 0.92, 1.0),
        fold_amp=0.014,
        fold_freq=10,
    )
    add(coat, "body")

    # 하단 두툼한 셰르파 양털 밑단(01·02 기준 복슬복슬한 실루엣)
    hem_fur = _create_fluffy_torus(
        "Santa_Coat_Hem_Fur",
        0.585,
        0.095,
        (0.0, 0.0, 0.485),
        mats["Santa_Sherpa_Fur"],
        major_seg=48,
        minor_seg=16,
        scale=(1.0, 0.92, 1.05),
        fluff_amp=0.018,
        fluff_freq=16.0,
    )
    add(hem_fur, "coat_hem")

    # 중앙 하단 수직 양털 트리밍(벨트 아래부터 밑단까지 연결)
    front_trim = _create_tapered_strand(
        "Santa_Coat_Front_Fur",
        [
            (0.0, -0.505, 0.74, 0.068),
            (0.0, -0.545, 0.61, 0.078),
            (0.0, -0.56, 0.48, 0.088),
        ],
        mats["Santa_Sherpa_Fur"],
        ring_seg=14,
        groove_amp=0.08,
        groove_count=7,
    )
    add(front_trim, "coat_hem")

    # 검은 가죽 벨트
    belt = _create_lathe_mesh(
        "Santa_Belt",
        [(0.508, 0.73), (0.522, 0.76), (0.524, 0.855), (0.508, 0.885)],
        40,
        mats["Santa_Belt_Leather"],
        scale_xyz=(1.0, 0.925, 1.0),
        cap_bottom=False,
        cap_top=False,
    )
    add(belt, "body")

    # 둥글게 모깎인 황동 버클(프레임 4변 + 중앙 핀)
    buckle_y = -0.495
    buckle_z = 0.808
    bw, bh, bt = 0.215, 0.195, 0.036
    add(_create_box("Buckle_Top", (bw, bt, 0.034), (0.0, buckle_y, buckle_z + bh * 0.5 - 0.017), mats["Santa_Brass_Gold"], bevel=0.011), "body")
    add(_create_box("Buckle_Bot", (bw, bt, 0.034), (0.0, buckle_y, buckle_z - bh * 0.5 + 0.017), mats["Santa_Brass_Gold"], bevel=0.011), "body")
    add(_create_box("Buckle_L", (0.034, bt, bh), (bw * 0.5 - 0.017, buckle_y, buckle_z), mats["Santa_Brass_Gold"], bevel=0.011), "body")
    add(_create_box("Buckle_R", (0.034, bt, bh), (-bw * 0.5 + 0.017, buckle_y, buckle_z), mats["Santa_Brass_Gold"], bevel=0.011), "body")
    add(_create_box("Buckle_Pin", (0.085, 0.024, 0.022), (-0.035, buckle_y - 0.012, buckle_z), mats["Santa_Brass_Gold"], bevel=0.007), "body")

    # === C. A-포즈 양팔 · 셰르파 커프스 · 벙어리장갑 ===
    for side in (-1, 1):
        a_tag = "arm_R" if side < 0 else "arm_L"
        # 어깨(±0.42, 0.0, 1.08) -> 팔꿈치(±0.62, -0.02, 0.93) -> 손목(±0.78, -0.04, 0.79)
        sleeve = _create_tapered_strand(
            f"Sleeve_{a_tag}",
            [
                (side * 0.37, 0.0, 1.11, 0.155),
                (side * 0.54, -0.015, 0.99, 0.138),
                (side * 0.72, -0.035, 0.85, 0.125),
                (side * 0.78, -0.04, 0.80, 0.118),
            ],
            mats["Santa_Velvet_Red"],
            ring_seg=18,
        )
        add(sleeve, a_tag)

        # 팔 방향에 맞춘 두툼한 양털 손목 커프스
        cuff = _create_fluffy_torus(
            f"Wrist_Cuff_{a_tag}",
            0.118,
            0.056,
            (side * 0.785, -0.04, 0.795),
            mats["Santa_Sherpa_Fur"],
            major_seg=28,
            minor_seg=14,
            rotation=(0.08, side * 0.84, 0.0),
            fluff_amp=0.012,
            fluff_freq=12.0,
        )
        add(cuff, a_tag)

        # 벙어리장갑 + 엄지손가락
        mitten = _create_sphere(
            f"Mitten_{a_tag}",
            0.112,
            (side * 0.915, -0.05, 0.695),
            mats["Santa_Velvet_Red"],
            scale=(1.22, 0.88, 0.92),
            rotation=(0.0, side * 0.65, 0.0),
        )
        add(mitten, a_tag)

        thumb = _create_sphere(
            f"Thumb_{a_tag}",
            0.056,
            (side * 0.89, -0.075, 0.78),
            mats["Santa_Velvet_Red"],
            scale=(1.15, 0.82, 0.78),
            rotation=(0.0, side * -0.25, 0.0),
        )
        add(thumb, a_tag)

    # === D. Pixar풍 머리 · 표정(웃는 입/혀/치아 · 갈색 눈 · 홍조 볼/코 · 귀) ===
    head_z = 1.445
    skull = _create_sphere(
        "Santa_Head_Skull",
        0.345,
        (0.0, 0.0, head_z),
        mats["Santa_Skin"],
        scale=(1.04, 0.98, 1.02),
        u_seg=32,
        v_seg=22,
    )
    add(skull, "head")

    # 둥근 빨간 코
    nose = _create_sphere(
        "Santa_Nose",
        0.072,
        (0.0, -0.355, head_z - 0.015),
        mats["Santa_Rosy_Blush"],
        scale=(1.22, 0.96, 0.88),
    )
    add(nose, "head")

    # 활짝 웃는 입(어두운 입안 + 윗니 + 핑크 혀)
    mouth_cavity = _create_sphere(
        "Santa_Mouth_Cavity",
        0.088,
        (0.0, -0.295, head_z - 0.135),
        mats["Santa_Mouth_Dark"],
        scale=(1.18, 0.55, 0.92),
    )
    add(mouth_cavity, "head")
    teeth = _create_box(
        "Santa_Upper_Teeth",
        (0.115, 0.025, 0.032),
        (0.0, -0.33, head_z - 0.095),
        mats["Santa_Teeth"],
        bevel=0.008,
    )
    add(teeth, "head")
    tongue = _create_sphere(
        "Santa_Tongue",
        0.056,
        (0.0, -0.315, head_z - 0.168),
        mats["Santa_Tongue"],
        scale=(1.12, 0.72, 0.56),
    )
    add(tongue, "head")

    for side in (-1, 1):
        # 귀
        add(_create_sphere(f"Ear_{side}", 0.078, (side * 0.355, 0.0, head_z - 0.025), mats["Santa_Skin"], scale=(0.68, 0.92, 1.1)), "head")
        # 통통한 홍조 볼
        add(
            _create_sphere(
                f"Cheek_{side}",
                0.096,
                (side * 0.175, -0.285, head_z - 0.045),
                mats["Santa_Rosy_Blush"],
                scale=(1.24, 0.65, 0.82),
            ),
            "head",
        )
        # 눈(흰자 + 따뜻한 갈색 홍채 + 동공 + 이중 캐치라이트)
        ex, ey, ez = side * 0.106, -0.288, head_z + 0.045
        add(_create_sphere(f"Eye_White_{side}", 0.066, (ex, ey, ez), mats["Santa_Eye_White"], scale=(1.04, 0.85, 1.08)), "head")
        add(_create_sphere(f"Eye_Iris_{side}", 0.044, (ex, ey - 0.038, ez), mats["Santa_Eye_Iris"], scale=(1.0, 0.58, 1.04)), "head")
        add(_create_sphere(f"Eye_Pupil_{side}", 0.025, (ex, ey - 0.054, ez), mats["Santa_Eye_Pupil"], scale=(1.0, 0.45, 1.0)), "head")
        add(_create_sphere(f"Eye_HL1_{side}", 0.013, (ex - 0.014, ey - 0.063, ez + 0.018), mats["Santa_Eye_Catchlight"]), "head")
        add(_create_sphere(f"Eye_HL2_{side}", 0.006, (ex + 0.014, ey - 0.061, ez - 0.014), mats["Santa_Eye_Catchlight"]), "head")

        # 도톰한 흰 눈썹(아치형 튜브)
        brow = _create_tapered_strand(
            f"Brow_{side}",
            [
                (side * 0.042, -0.325, head_z + 0.135, 0.026),
                (side * 0.115, -0.312, head_z + 0.162, 0.032),
                (side * 0.195, -0.258, head_z + 0.132, 0.020),
            ],
            mats["Santa_Beard_Hair"],
            ring_seg=10,
        )
        add(brow, "head")

    # === E. 시그니처 말린 콧수염 + 11가닥 웨이브 조각 수염 + 뒤 곱슬머리 ===
    # 1) 말린 콧수염(좌/우 S자 컬)
    for side in (-1, 1):
        mustache = _create_tapered_strand(
            f"Mustache_{side}",
            [
                (side * 0.02, -0.355, head_z - 0.068, 0.055),
                (side * 0.125, -0.358, head_z - 0.088, 0.062),
                (side * 0.235, -0.325, head_z - 0.075, 0.046),
                (side * 0.275, -0.295, head_z - 0.032, 0.024),
                (side * 0.245, -0.295, head_z - 0.008, 0.014),
            ],
            mats["Santa_Beard_Hair"],
            ring_seg=12,
            groove_amp=0.06,
            groove_count=5,
        )
        add(mustache, "head")

    # 2) 풍성한 수염 안쪽 베이스 볼륨
    beard_core = _create_sphere(
        "Beard_Core",
        0.265,
        (0.0, -0.215, head_z - 0.255),
        mats["Santa_Beard_Hair"],
        scale=(1.28, 0.78, 1.05),
    )
    add(beard_core, "beard")

    # 3) 중앙 시그니처 웨이브 + 끝단 말린 컬(벨트 버클 바로 위까지!)
    center_wave = _create_tapered_strand(
        "Beard_Center_Wave",
        [
            (0.0, -0.31, head_z - 0.19, 0.105),
            (0.025, -0.385, head_z - 0.30, 0.112),
            (-0.02, -0.43, head_z - 0.43, 0.088),
            (0.015, -0.46, head_z - 0.545, 0.052),
            (0.058, -0.465, head_z - 0.555, 0.026),
            (0.045, -0.455, head_z - 0.515, 0.015),
        ],
        mats["Santa_Beard_Hair"],
        ring_seg=14,
        groove_amp=0.08,
        groove_count=6,
    )
    add(center_wave, "beard")

    # 4) 좌우 대칭 5쌍 웨이브 수염 다발(볼 옆~턱~가슴 풍성한 층)
    for side in (-1, 1):
        # 안쪽 웨이브
        add(
            _create_tapered_strand(
                f"Beard_Inner_{side}",
                [
                    (side * 0.09, -0.30, head_z - 0.16, 0.092),
                    (side * 0.145, -0.365, head_z - 0.28, 0.102),
                    (side * 0.12, -0.395, head_z - 0.415, 0.078),
                    (side * 0.075, -0.395, head_z - 0.505, 0.036),
                ],
                mats["Santa_Beard_Hair"],
                ring_seg=12,
                groove_amp=0.07,
            ),
            "beard",
        )
        # 중간 웨이브
        add(
            _create_tapered_strand(
                f"Beard_Mid_{side}",
                [
                    (side * 0.18, -0.255, head_z - 0.125, 0.088),
                    (side * 0.255, -0.315, head_z - 0.245, 0.098),
                    (side * 0.235, -0.34, head_z - 0.375, 0.072),
                    (side * 0.17, -0.335, head_z - 0.455, 0.032),
                ],
                mats["Santa_Beard_Hair"],
                ring_seg=12,
                groove_amp=0.07,
            ),
            "beard",
        )
        # 바깥쪽 볼 수염 컬
        add(
            _create_tapered_strand(
                f"Beard_Outer_{side}",
                [
                    (side * 0.285, -0.155, head_z - 0.075, 0.076),
                    (side * 0.355, -0.205, head_z - 0.185, 0.086),
                    (side * 0.335, -0.235, head_z - 0.295, 0.062),
                    (side * 0.275, -0.23, head_z - 0.365, 0.028),
                ],
                mats["Santa_Beard_Hair"],
                ring_seg=12,
                groove_amp=0.07,
            ),
            "beard",
        )
        # 구레나룻 연결 뭉치
        add(
            _create_sphere(
                f"Sideburn_{side}",
                0.082,
                (side * 0.32, -0.07, head_z + 0.015),
                mats["Santa_Beard_Hair"],
                scale=(0.82, 1.05, 1.2),
            ),
            "head",
        )

    # 5) 뒤 곱슬머리(02 후면 레퍼런스 기준 — 모자 테두리 아래 풍성한 흰 곱슬 컬 7개)
    for idx in range(-3, 4):
        ang = idx * 0.34
        cx = math.sin(ang) * 0.305
        cy = math.cos(ang) * 0.295
        curl = _create_tapered_strand(
            f"Back_Hair_Curl_{idx}",
            [
                (cx * 0.92, cy * 0.92, head_z + 0.06, 0.068),
                (cx * 1.12, cy * 1.10, head_z - 0.06, 0.074),
                (cx * 1.18 + (0.04 if idx >= 0 else -0.04), cy * 1.16, head_z - 0.155, 0.056),
                (cx * 1.05, cy * 1.18, head_z - 0.195, 0.028),
            ],
            mats["Santa_Beard_Hair"],
            ring_seg=10,
            groove_amp=0.06,
        )
        add(curl, "head")

    # === F. 산타 모자(복슬 양털 테두리 + 산타 왼쪽(+X)으로 부드럽게 처진 벨벳 꼬리 + 폼폼) ===
    # 눈썹 위 이마를 가리지 않도록 뒤로 자연스럽게 젖혀(-0.18 rad) 밝은 표정을 살린다.
    hat_brim = _create_fluffy_torus(
        "Santa_Hat_Brim",
        0.345,
        0.084,
        (0.0, 0.045, head_z + 0.245),
        mats["Santa_Sherpa_Fur"],
        major_seg=44,
        minor_seg=16,
        scale=(1.04, 1.02, 0.96),
        rotation=(-0.18, 0.0, 0.0),
        fluff_amp=0.016,
        fluff_freq=15.0,
    )
    add(hat_brim, "head")

    # 모자 본체 + 왼쪽(+X)으로 우아하게 늘어진 꼬리(01·02 기준)
    hat_tail = _create_tapered_strand(
        "Santa_Hat_Crown_Tail",
        [
            (0.0, 0.05, head_z + 0.26, 0.335),
            (0.05, 0.06, head_z + 0.45, 0.275),
            (0.20, 0.065, head_z + 0.56, 0.205),
            (0.40, 0.07, head_z + 0.46, 0.140),
            (0.51, 0.075, head_z + 0.25, 0.092),
            (0.555, 0.08, head_z + 0.05, 0.060),
        ],
        mats["Santa_Velvet_Red"],
        ring_seg=22,
        samples_per_seg=6,
    )
    add(hat_tail, "hat")

    hat_pom = _create_sphere(
        "Santa_Hat_PomPom",
        0.130,
        (0.565, 0.08, head_z - 0.045),
        mats["Santa_Sherpa_Fur"],
        u_seg=24,
        v_seg=16,
        fluff_amp=0.017,
        fluff_freq=14.0,
    )
    add(hat_pom, "hat")

    return parts


def build_independent_props(mats: dict[str, bpy.types.Material]) -> list[bpy.types.Object]:
    """03·05 레퍼런스 기준 독립 소품: 빈티지 황동 랜턴 + 금실 태슬 선물 보따리 & 선물상자 3개."""
    props: list[bpy.types.Object] = []

    # 1. 빈티지 황동 랜턴 (산타 오른발 옆 x=-0.88, y=-0.16, z=0)
    lx, ly = -0.88, -0.16
    lantern_parts: list[bpy.types.Object] = [
        _create_lathe_mesh(
            "Lantern_Base",
            [(0.145, 0.0), (0.145, 0.035), (0.115, 0.06), (0.125, 0.08)],
            8,
            mats["Santa_Lantern_Brass"],
            location=(lx, ly, 0.0),
        ),
        _create_lathe_mesh(
            "Lantern_Cap",
            [(0.135, 0.34), (0.155, 0.365), (0.11, 0.425), (0.065, 0.47), (0.032, 0.51)],
            8,
            mats["Santa_Lantern_Brass"],
            location=(lx, ly, 0.0),
        ),
        _create_lathe_mesh(
            "Lantern_Glass_Core",
            [(0.088, 0.075), (0.096, 0.21), (0.088, 0.345)],
            12,
            mats["Santa_Lantern_Flame"],
            location=(lx, ly, 0.0),
        ),
        _create_fluffy_torus(
            "Lantern_Handle_Ring",
            0.055,
            0.011,
            (lx, ly, 0.555),
            mats["Santa_Lantern_Brass"],
            major_seg=20,
            minor_seg=8,
            rotation=(math.pi * 0.5, 0.0, 0.0),
            fluff_amp=0.0,
        ),
    ]
    for p_idx in range(4):
        ang = (p_idx / 4.0) * 2.0 * math.pi + math.pi * 0.25
        px = lx + math.cos(ang) * 0.112
        py = ly + math.sin(ang) * 0.112
        lantern_parts.append(
            _create_box(f"Lantern_Post_{p_idx}", (0.018, 0.018, 0.275), (px, py, 0.21), mats["Santa_Lantern_Brass"], bevel=0.004)
        )
    props.append(_bake_transform_and_join("Prop_Brass_Lantern", lantern_parts))

    # 2. 크림슨 벨벳 선물 보따리 + 금실 태슬 + 선물상자 3개 (산타 왼발 바깥쪽 x=+1.06, y=+0.26, z=0)
    sx, sy = 1.06, 0.26
    sack_parts: list[bpy.types.Object] = [
        _create_lathe_mesh(
            "Sack_Body",
            [
                (0.24, 0.0),
                (0.39, 0.07),
                (0.45, 0.22),
                (0.42, 0.40),
                (0.31, 0.56),
                (0.25, 0.65),
                (0.34, 0.75),
                (0.30, 0.78),
            ],
            32,
            mats["Santa_Sack_Velvet"],
            location=(sx, sy, 0.0),
            cap_top=False,
            fold_amp=0.055,
            fold_freq=9,
        ),
        _create_fluffy_torus(
            "Sack_Gold_Cord",
            0.265,
            0.026,
            (sx, sy, 0.635),
            mats["Santa_Cord_Gold"],
            major_seg=32,
            minor_seg=10,
            fluff_amp=0.003,
        ),
        # 앞쪽 리본 매듭 & 금실 태슬 2개
        _create_sphere("Sack_Cord_Knot", 0.042, (sx, sy - 0.27, 0.63), mats["Santa_Cord_Gold"]),
        _create_tapered_strand(
            "Sack_Tassel_L",
            [(sx - 0.02, sy - 0.27, 0.62, 0.015), (sx - 0.075, sy - 0.34, 0.49, 0.014), (sx - 0.095, sy - 0.36, 0.39, 0.046)],
            mats["Santa_Cord_Gold"],
            ring_seg=10,
        ),
        _create_tapered_strand(
            "Sack_Tassel_R",
            [(sx + 0.02, sy - 0.27, 0.62, 0.015), (sx + 0.08, sy - 0.34, 0.48, 0.014), (sx + 0.095, sy - 0.36, 0.38, 0.046)],
            mats["Santa_Cord_Gold"],
            ring_seg=10,
        ),
    ]

    # 보따리 안에서 삐죽 나온 리본 선물상자 3개
    gifts_spec = [
        ("Gift_Green", (0.28, 0.24, 0.24), (sx + 0.08, sy + 0.04, 0.79), (0.12, 0.18, 0.35), mats["Gift_Forest_Green"], mats["Santa_Brass_Gold"]),
        ("Gift_Red", (0.22, 0.20, 0.22), (sx - 0.12, sy - 0.06, 0.74), (-0.15, -0.22, -0.45), mats["Gift_Crimson"], mats["Santa_Brass_Gold"]),
        ("Gift_Gold", (0.19, 0.18, 0.18), (sx + 0.02, sy - 0.12, 0.70), (0.18, -0.1, 0.65), mats["Gift_Champagne"], mats["Gift_Crimson"]),
    ]
    for gname, gsize, gloc, grot, gmat, rmat in gifts_spec:
        box = _create_box(gname, gsize, gloc, gmat, rotation=grot, bevel=0.012)
        rib1 = _create_box(f"{gname}_Rib1", (gsize[0] + 0.014, 0.042, gsize[2] + 0.014), gloc, rmat, rotation=grot, bevel=0.004)
        rib2 = _create_box(f"{gname}_Rib2", (0.042, gsize[1] + 0.014, gsize[2] + 0.014), gloc, rmat, rotation=grot, bevel=0.004)
        sack_parts.extend([box, rib1, rib2])

    props.append(_bake_transform_and_join("Prop_Gift_Sack", sack_parts))
    return props


# ---------------------------------------------------------------------------
# 4. Armature 리깅 + 정밀 버텍스 웨이트 + 5종 루프 NLA 애니메이션
# ---------------------------------------------------------------------------
def build_armature_and_skin(
    tagged_parts: list[tuple[bpy.types.Object, str]],
) -> tuple[bpy.types.Object, bpy.types.Object]:
    """
    파트별 태그와 3D 좌표를 결합해 깔끔한 가중치를 직접 계산한다.
    자동 열확산(Heat Weight) 실패 없이 2.2등신 수염·코트·팔 관절이 찢어지지 않도록 보장한다.
    """
    arm_data = bpy.data.armatures.new("SantaArmature")
    arm_obj = bpy.data.objects.new("SantaArmature", arm_data)
    bpy.context.collection.objects.link(arm_obj)
    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.mode_set(mode="EDIT")

    eb = arm_data.edit_bones

    def add_bone(name: str, head: tuple[float, float, float], tail: tuple[float, float, float], parent_name: str | None = None):
        b = eb.new(name)
        b.head = Vector(head)
        b.tail = Vector(tail)
        if parent_name:
            b.parent = eb[parent_name]
        return b

    add_bone("root", (0.0, 0.0, 0.0), (0.0, 0.0, 0.25))
    add_bone("pelvis", (0.0, 0.0, 0.52), (0.0, 0.0, 0.78), "root")
    add_bone("spine", (0.0, 0.0, 0.78), (0.0, 0.0, 1.18), "pelvis")
    add_bone("head", (0.0, 0.0, 1.18), (0.0, 0.0, 1.72), "spine")

    # 보조본(수염 끝단 · 모자 꼬리 · 코트 밑단)
    add_bone("beard_tip", (0.0, -0.30, 1.18), (0.0, -0.44, 0.90), "head")
    add_bone("hat_tail", (0.14, 0.04, 1.88), (0.54, 0.065, 1.39), "head")
    add_bone("coat_flare", (0.0, 0.0, 0.66), (0.0, 0.0, 0.45), "pelvis")

    # 양팔(어깨 -> 손) — align_roll로 로컬 Z축이 정면(-Y)을 향하게 정렬해 Z회전 = 정면 상하 스윙으로 일치시킨다.
    arm_l = add_bone("arm_L", (0.40, 0.0, 1.10), (0.88, -0.05, 0.71), "spine")
    arm_l.align_roll(Vector((0.0, -1.0, 0.0)))
    arm_r = add_bone("arm_R", (-0.40, 0.0, 1.10), (-0.88, -0.05, 0.71), "spine")
    arm_r.align_roll(Vector((0.0, -1.0, 0.0)))

    # 양다리(고관절 -> 부츠) — 로컬 X축이 좌우, Z축이 정면이 되도록 정렬
    leg_l = add_bone("leg_L", (0.23, 0.01, 0.54), (0.23, 0.0, 0.04), "pelvis")
    leg_l.align_roll(Vector((0.0, -1.0, 0.0)))
    leg_r = add_bone("leg_R", (-0.23, 0.01, 0.54), (-0.23, 0.0, 0.04), "pelvis")
    leg_r.align_roll(Vector((0.0, -1.0, 0.0)))

    bpy.ops.object.mode_set(mode="OBJECT")

    # 각 부위 메시에 태그별 정밀 버텍스 웨이트를 부여한 뒤 하나로 병합
    all_bone_names = [b.name for b in arm_data.bones]
    objs_to_join: list[bpy.types.Object] = []

    for obj, tag in tagged_parts:
        bpy.ops.object.select_all(action="DESELECT")
        obj.select_set(True)
        bpy.context.view_layer.objects.active = obj
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

        vgroups = {bn: obj.vertex_groups.new(name=bn) for bn in all_bone_names}
        for v in obj.data.vertices:
            co = v.co
            if tag == "head":
                vgroups["head"].add([v.index], 1.0, "REPLACE")
            elif tag == "beard":
                # 윗부분은 head에 단단히 고정, 아래 끝으로 갈수록 beard_tip 보조본 비중 증가
                t = max(0.0, min(1.0, (1.28 - co.z) / 0.38))
                vgroups["head"].add([v.index], 1.0 - t * 0.78, "REPLACE")
                if t > 0.01:
                    vgroups["beard_tip"].add([v.index], t * 0.78, "REPLACE")
            elif tag == "hat":
                # 모자 정수리에서 왼쪽 꼬리 끝(+X)으로 갈수록 hat_tail 보조본에 부드럽게 전환
                t = max(0.0, min(1.0, (co.x - 0.08) / 0.42))
                vgroups["head"].add([v.index], 1.0 - t * 0.92, "REPLACE")
                if t > 0.01:
                    vgroups["hat_tail"].add([v.index], t * 0.92, "REPLACE")
            elif tag == "arm_L":
                # 겨드랑이(x < 0.46)는 spine과 부드럽게 블렌드해 어깨 이음새가 자연스럽게 휘도록 처리
                t = max(0.0, min(1.0, (co.x - 0.34) / 0.18))
                vgroups["arm_L"].add([v.index], t, "REPLACE")
                if t < 0.99:
                    vgroups["spine"].add([v.index], 1.0 - t, "REPLACE")
            elif tag == "arm_R":
                t = max(0.0, min(1.0, (-co.x - 0.34) / 0.18))
                vgroups["arm_R"].add([v.index], t, "REPLACE")
                if t < 0.99:
                    vgroups["spine"].add([v.index], 1.0 - t, "REPLACE")
            elif tag == "leg_L":
                vgroups["leg_L"].add([v.index], 1.0, "REPLACE")
            elif tag == "leg_R":
                vgroups["leg_R"].add([v.index], 1.0, "REPLACE")
            elif tag == "coat_hem":
                vgroups["coat_flare"].add([v.index], 1.0, "REPLACE")
            else:
                # body(코트·벨트): z 높이에 따라 coat_flare -> pelvis -> spine 부드럽게 블렌드
                if co.z < 0.68:
                    t_hem = max(0.0, min(1.0, (0.68 - co.z) / 0.20))
                    vgroups["coat_flare"].add([v.index], t_hem, "REPLACE")
                    vgroups["pelvis"].add([v.index], 1.0 - t_hem, "REPLACE")
                elif co.z < 0.95:
                    t_sp = max(0.0, min(1.0, (co.z - 0.72) / 0.23))
                    vgroups["spine"].add([v.index], t_sp, "REPLACE")
                    vgroups["pelvis"].add([v.index], 1.0 - t_sp, "REPLACE")
                else:
                    vgroups["spine"].add([v.index], 1.0, "REPLACE")

        objs_to_join.append(obj)

    santa_mesh = _bake_transform_and_join("Santa_Character", objs_to_join)
    santa_mesh.parent = arm_obj
    mod = santa_mesh.modifiers.new(name="Armature", type="ARMATURE")
    mod.object = arm_obj
    return arm_obj, santa_mesh


def build_nla_animations(arm_obj: bpy.types.Object) -> None:
    """04 액션 시트 기준으로 5종 끊김 없는 루프 NLA 트랙(idle, wave, spin, groove, manse)을 생성한다."""
    bpy.context.scene.render.fps = 30
    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.mode_set(mode="POSE")

    for pb in arm_obj.pose.bones:
        pb.rotation_mode = "XYZ"

    arm_obj.animation_data_create()
    pb = arm_obj.pose.bones

    def reset_pose() -> None:
        for bone in pb:
            bone.location = (0.0, 0.0, 0.0)
            bone.rotation_euler = (0.0, 0.0, 0.0)
            bone.scale = (1.0, 1.0, 1.0)

    def key_all(frame: int) -> None:
        for bone in pb:
            bone.keyframe_insert(data_path="location", frame=frame)
            bone.keyframe_insert(data_path="rotation_euler", frame=frame)
            bone.keyframe_insert(data_path="scale", frame=frame)

    def push_clip(clip_name: str, num_frames: int, pose_fn) -> None:
        act = bpy.data.actions.new(name=clip_name)
        arm_obj.animation_data.action = act
        for frame in range(1, num_frames + 1):
            t = (frame - 1) / (num_frames - 1)  # 0..1 완벽 루프
            reset_pose()
            pose_fn(t)
            key_all(frame)
        track = arm_obj.animation_data.nla_tracks.new()
        track.name = clip_name
        strip = track.strips.new(clip_name, 1, act)
        strip.action_frame_end = num_frames
        arm_obj.animation_data.action = None

    # 수직 본(root/pelvis/spine/head: head->tail이 월드 +Z)의 로컬 축 기준:
    #   로컬 +X = 월드 +X(좌우), 로컬 +Y = 월드 +Z(위아래/수직 스핀축), 로컬 +Z = 월드 +Y(앞뒤/좌우 기울임축)
    # 팔 본(arm_L/arm_R: align_roll((0,-1,0))):
    #   로컬 Z 회전 = 정면 상하 스윙, 로컬 X 회전 = 앞뒤 스윙

    # 1. idle (60f = 2.0s): 온화한 호흡 + 고개 까딱 + 모자·수염 미세 탄성
    def pose_idle(t: float) -> None:
        w = 2.0 * math.pi * t
        s = math.sin(w)
        c = math.cos(w)
        pb["pelvis"].location.y = s * 0.025
        pb["spine"].rotation_euler = (s * 0.035, math.sin(w) * 0.06, 0.0)
        pb["head"].rotation_euler = (-s * 0.04, math.cos(w) * 0.07, math.sin(w) * 0.06)
        pb["hat_tail"].rotation_euler = (c * 0.05, 0.0, s * 0.08)
        pb["beard_tip"].rotation_euler = (s * 0.06, 0.0, 0.0)
        pb["arm_L"].rotation_euler = (0.0, 0.0, s * 0.08)
        pb["arm_R"].rotation_euler = (0.0, 0.0, -s * 0.08)

    # 2. wave (60f = 2.0s): 오른팔(-X, 화면 왼쪽)을 머리 위로 번쩍 들어 흔들기 + 왼손 허리춤 (04 좌상단)
    def pose_wave(t: float) -> None:
        w = 2.0 * math.pi * t
        wave3 = math.sin(w * 3.0)
        bob = abs(math.sin(w * 2.0))
        pb["pelvis"].location.y = bob * 0.045
        pb["spine"].rotation_euler = (-0.04, math.sin(w) * 0.08, -0.07 + math.sin(w) * 0.04)
        pb["head"].rotation_euler = (-0.04, math.sin(w) * 0.08, 0.10 + math.sin(w) * 0.05)
        pb["arm_R"].rotation_euler = (0.24, 0.0, -1.48 + wave3 * 0.36)
        pb["arm_L"].rotation_euler = (0.18, 0.0, -0.24 + math.sin(w) * 0.08)
        pb["hat_tail"].rotation_euler = (0.06, 0.0, -0.14 - wave3 * 0.12)
        pb["beard_tip"].rotation_euler = (0.06 + bob * 0.08, 0.0, 0.0)

    # 3. spin (60f = 2.0s): 선 자세 그대로 양팔 활짝 펴고 360° 피루엣 뱅글 + 코트 밑단 퍼짐 (04 우상단)
    def pose_spin(t: float) -> None:
        w = 2.0 * math.pi * t
        yaw = w + 0.16 * math.sin(w)
        pb["root"].rotation_euler = (0.0, yaw, 0.0)
        pb["pelvis"].location.y = 0.085 + 0.04 * math.sin(w * 2.0)
        pb["spine"].rotation_euler = (-0.07, 0.0, 0.10 * math.sin(w))
        pb["head"].rotation_euler = (-0.05, 0.10 * math.cos(w), -0.08 * math.sin(w))
        pb["arm_L"].rotation_euler = (0.16, 0.0, 0.78)
        pb["arm_R"].rotation_euler = (0.16, 0.0, -0.78)
        pb["leg_L"].rotation_euler = (-0.42, 0.0, 0.18)
        pb["leg_R"].rotation_euler = (0.10, 0.0, 0.0)
        # coat_flare 본은 아래(-Z) 방향이므로 로컬 X,Z가 반경, Y가 높이
        pb["coat_flare"].scale = (1.16, 0.96, 1.16)
        pb["hat_tail"].rotation_euler = (0.12, -0.28, -0.22)
        pb["beard_tip"].rotation_euler = (0.10, -0.18, 0.0)

    # 4. groove (60f = 2.0s): 무릎 바운스 + 어깨 덩실덩실 리듬 댄스 (04 좌하단)
    def pose_groove(t: float) -> None:
        w = 2.0 * math.pi * t
        sway = math.sin(w * 2.0)
        bounce = abs(math.cos(w * 2.0))
        pb["pelvis"].location.y = -0.065 + bounce * 0.095
        pb["pelvis"].location.x = sway * 0.075
        pb["spine"].rotation_euler = (0.08, sway * 0.18, sway * 0.15)
        pb["head"].rotation_euler = (-0.05, sway * 0.12, -sway * 0.12)
        pb["arm_L"].rotation_euler = (0.48 + sway * 0.28, 0.0, 0.42 + sway * 0.34)
        pb["arm_R"].rotation_euler = (0.48 - sway * 0.28, 0.0, -0.42 + sway * 0.34)
        pb["leg_L"].rotation_euler = (max(0.0, sway) * 0.28, 0.0, 0.12)
        pb["leg_R"].rotation_euler = (max(0.0, -sway) * 0.28, 0.0, -0.12)
        pb["coat_flare"].scale = (1.06 + bounce * 0.05, 0.96, 1.06 + bounce * 0.05)
        pb["hat_tail"].rotation_euler = (0.10, 0.0, -sway * 0.24)
        pb["beard_tip"].rotation_euler = (0.10 + bounce * 0.08, -sway * 0.10, 0.0)

    # 5. manse (60f = 2.0s): 양팔·양다리 활짝 펼치는 점프 만세! (04 우하단)
    def pose_manse(t: float) -> None:
        w = 2.0 * math.pi * t
        phase = (t * 2.0) % 1.0
        jump = math.sin(phase * math.pi)
        air = max(0.0, jump) ** 1.25
        squash = math.sin(phase * 2.0 * math.pi) * 0.05
        pb["pelvis"].location.y = -0.04 + air * 0.32
        pb["spine"].rotation_euler = (-0.10 * air + 0.06 * (1.0 - air), math.sin(w) * 0.06, 0.0)
        pb["head"].rotation_euler = (-0.08 * air, math.sin(w) * 0.08, 0.0)
        pb["arm_L"].rotation_euler = (0.22, 0.0, 1.32 * air + 0.48)
        pb["arm_R"].rotation_euler = (0.22, 0.0, -1.32 * air - 0.48)
        pb["leg_L"].rotation_euler = (0.10 * air, 0.0, 0.38 * air)
        pb["leg_R"].rotation_euler = (0.10 * air, 0.0, -0.38 * air)
        pb["coat_flare"].scale = (1.0 + air * 0.14 - squash, 1.0, 1.0 + air * 0.14 - squash)
        pb["hat_tail"].rotation_euler = (-0.18 * air + 0.10, 0.0, -0.18 * air)
        pb["beard_tip"].rotation_euler = (0.16 * air, 0.0, 0.0)

    push_clip("idle", 60, pose_idle)
    push_clip("wave", 60, pose_wave)
    push_clip("spin", 60, pose_spin)
    push_clip("groove", 60, pose_groove)
    push_clip("manse", 60, pose_manse)

    bpy.ops.object.mode_set(mode="OBJECT")


# ---------------------------------------------------------------------------
# 5. Blender 마스터 씬 구성(배경 레퍼런스 시트 + 스튜디오 조명) & GLB 검증
# ---------------------------------------------------------------------------
def setup_master_blend_references() -> list[bpy.types.Object]:
    """Blender에서 마스터 파일을 열었을 때 정면/측면 레퍼런스와 조명이 바로 보이도록 배치한다."""
    ref_objs: list[bpy.types.Object] = []
    ref_col = bpy.data.collections.new("Reference_Sheets_NoExport")
    bpy.context.scene.collection.children.link(ref_col)

    front_path = CONCEPT_DIR / "01-santa-front-orthographic.png"
    if front_path.exists():
        img = bpy.data.images.load(str(front_path))
        empty = bpy.data.objects.new("Ref_01_Front", None)
        empty.empty_display_type = "IMAGE"
        empty.data = img
        empty.empty_display_size = 2.15
        empty.location = (0.0, 1.6, 1.02)
        empty.rotation_euler = (math.pi * 0.5, 0.0, 0.0)
        empty.use_empty_image_alpha = True
        empty.color = (1.0, 1.0, 1.0, 0.35)
        ref_col.objects.link(empty)
        ref_objs.append(empty)

    side_path = CONCEPT_DIR / "02-santa-side-back-turnaround.png"
    if side_path.exists():
        img2 = bpy.data.images.load(str(side_path))
        empty2 = bpy.data.objects.new("Ref_02_Side_Back", None)
        empty2.empty_display_type = "IMAGE"
        empty2.data = img2
        empty2.empty_display_size = 2.85
        empty2.location = (-2.4, 0.0, 1.02)
        empty2.rotation_euler = (math.pi * 0.5, 0.0, math.pi * 0.5)
        empty2.use_empty_image_alpha = True
        empty2.color = (1.0, 1.0, 1.0, 0.35)
        ref_col.objects.link(empty2)
        ref_objs.append(empty2)

    # 스튜디오 3점 조명
    key = bpy.data.lights.new("KeyLight", type="AREA")
    key.energy = 180.0
    key.size = 2.4
    key.color = (1.0, 0.94, 0.86)
    key_obj = bpy.data.objects.new("KeyLight", key)
    key_obj.location = (2.8, -3.2, 3.6)
    key_obj.rotation_euler = (math.radians(52), 0.0, math.radians(38))
    ref_col.objects.link(key_obj)

    rim = bpy.data.lights.new("RimLight", type="AREA")
    rim.energy = 140.0
    rim.size = 2.2
    rim.color = (0.62, 0.80, 1.0)
    rim_obj = bpy.data.objects.new("RimLight", rim)
    rim_obj.location = (-2.8, 3.0, 3.2)
    rim_obj.rotation_euler = (math.radians(55), 0.0, math.radians(-140))
    ref_col.objects.link(rim_obj)

    return ref_objs


def verify_glb_security_and_stats(glb_path: Path) -> dict[str, object]:
    """생성된 GLB의 JSON 청크를 파싱해 외부 URI 없음·애니메이션·삼각형·용량을 검증한다."""
    raw = glb_path.read_bytes()
    magic, version, total_len = struct.unpack_from("<4sII", raw, 0)
    if magic != b"glTF" or version != 2:
        raise RuntimeError(f"유효하지 않은 glTF 2.0 바이너리 헤더: {magic!r}, v{version}")
    chunk_len, chunk_type = struct.unpack_from("<I4s", raw, 12)
    if chunk_type != b"JSON":
        raise RuntimeError(f"첫 청크가 JSON이 아닙니다: {chunk_type!r}")
    gltf = json.loads(raw[20 : 20 + chunk_len].decode("utf-8"))

    # 외부 URI 보안 체크(외부 네트워크/로컬 경로 참조 차단)
    external_uris: list[str] = []
    for section in ("buffers", "images"):
        for item in gltf.get(section, []):
            uri = item.get("uri")
            if uri:
                external_uris.append(f"{section}:{uri}")
    if external_uris:
        raise RuntimeError(f"보안 검증 실패 — 외부 URI가 포함됨: {external_uris}")

    # 총 삼각형 수 계산
    accessors = gltf.get("accessors", [])
    tris = 0
    for mesh in gltf.get("meshes", []):
        for prim in mesh.get("primitives", []):
            idx_acc = prim.get("indices")
            if idx_acc is not None:
                tris += accessors[idx_acc]["count"] // 3
            else:
                pos_acc = prim.get("attributes", {}).get("POSITION")
                if pos_acc is not None:
                    tris += accessors[pos_acc]["count"] // 3

    return {
        "bytes": total_len,
        "kb": round(total_len / 1024.0, 1),
        "triangles": tris,
        "materials": len(gltf.get("materials", [])),
        "images": len(gltf.get("images", [])),
        "animations": [a.get("name") for a in gltf.get("animations", [])],
        "extensionsUsed": gltf.get("extensionsUsed", []),
        "externalUris": external_uris,
    }


def main() -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    MASTER_BLEND_PATH.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT_GLB_PATH.parent.mkdir(parents=True, exist_ok=True)

    mats = create_material_library()
    tagged_parts = build_santa_character_parts(mats)
    arm_obj, santa_mesh = build_armature_and_skin(tagged_parts)
    build_nla_animations(arm_obj)
    props = build_independent_props(mats)

    # 1) GLB 내보내기 (레퍼런스 시트/조명 추가 전 순수 에셋만 선택 내보내기)
    bpy.ops.object.select_all(action="DESELECT")
    arm_obj.select_set(True)
    santa_mesh.select_set(True)
    for prop in props:
        prop.select_set(True)
    bpy.context.view_layer.objects.active = arm_obj

    bpy.ops.export_scene.gltf(
        filepath=str(OUTPUT_GLB_PATH),
        export_format="GLB",
        use_selection=True,
        export_image_format="WEBP",
        export_materials="EXPORT",
        export_animations=True,
        export_animation_mode="NLA_TRACKS",
        export_bake_animation=True,
        export_optimize_animation_size=True,
        export_anim_slide_to_zero=True,
        export_rest_position_armature=True,
    )

    # 2) Blender 편집용 마스터 .blend 저장(레퍼런스 시트 + 스튜디오 조명 포함)
    setup_master_blend_references()
    bpy.ops.wm.save_as_mainfile(filepath=str(MASTER_BLEND_PATH))

    # 3) GLB 무결성·보안 검증 리포트 출력
    stats = verify_glb_security_and_stats(OUTPUT_GLB_PATH)
    print("SANTA_BUILD_SUCCESS:", json.dumps(stats, ensure_ascii=False))
    print("MASTER_BLEND:", MASTER_BLEND_PATH)
    print("OUTPUT_GLB:", OUTPUT_GLB_PATH)


if __name__ == "__main__":
    main()
