"""2026년 현장 취재로 확인한 공개 공간의 부분 모형을 생성한다.

사진 원문은 앱에서 출처로 연결한다. 이 생성기는 사진 파일을 읽지 않으며
재질·표지·스크린을 도형과 자체 제작한 표시 면으로 구성한다.
"""
import argparse
import importlib
import json
import math
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont


ROOT = Path(__file__).resolve().parents[1]
RECORDS = ROOT / "src/features/subway/data/station-field-observations.json"
Mesh = importlib.import_module("generate-jayang-exterior").Mesh


def title_panel(mesh, images, font, title, width, height, center, background, material="title", foreground="#edf4f2"):
    pixels = 1024, round(1024 * height / width)
    picture = Image.new("RGB", pixels, background)
    draw = ImageDraw.Draw(picture)
    size = min(round(pixels[1] * .47), round(pixels[0] * .85 / len(title)))
    draw.text((pixels[0]/2, pixels[1]/2), title, font=ImageFont.truetype(font, size), anchor="mm", fill=foreground)
    mesh.material(material, "ffffff", len(images))
    images.append(picture)
    x,y,z=center
    mesh.face(material, [(x-width/2,y-height/2,z),(x+width/2,y-height/2,z),
                        (x+width/2,y+height/2,z),(x-width/2,y+height/2,z)], [(0,1),(1,1),(1,0),(0,0)])


def rail(mesh, a, b, radius, finish="metal"):
    start,end=np.array(a,dtype=float),np.array(b,dtype=float)
    axis=(end-start)/np.linalg.norm(end-start)
    normal=np.cross(axis,[0,1,0] if abs(axis[1])<.95 else [0,0,1])
    normal/=np.linalg.norm(normal)
    other=np.cross(axis,normal)
    offsets=[radius*(normal*math.cos(i*math.tau/10)+other*math.sin(i*math.tau/10)) for i in range(10)]
    for left,right in zip(offsets,offsets[1:]+offsets[:1]):
        mesh.face(finish,[start+left,end+left,end+right,start+right])


def munjeong(mesh, images, font):
    mesh.box("stone",0,.05,1,35,.10,22)
    mesh.box("terracotta",0,.12,2,30,.14,10.3)
    for z in (-2.15,.15,2.45,4.75):mesh.box("white",0,.197,z,30,.014,.069)
    for x in np.arange(-16.8,17,1.3):
        mesh.box("paving-joint",x,.113,8.85,.018,.008,4.15)
    for z in (7.5,8.8,10.1):mesh.box("paving-joint",0,.113,z,34,.008,.018)
    # 선큰광장 정면에서 확인되는 상부 보행 데크와 원형 기둥열.
    mesh.box("concrete",0,3.82,-6.82,34,.66,4.3)
    for x in (-14.6,-9.8,-5.1,0,5.2,10.1,14.6):mesh.cylinder("concrete",x,-5.65,.11,3.50,.42,.42)
    for x in (-14.9,-11.8,-8.8,-5.8,-2.8,.2,3.2,6.2,9.2,12.2,15.2):
        mesh.box("glazing",x,1.75,-8.44,2.9,3.20,.12)
        mesh.box("metal",x,1.75,-8.35,.048,3.22,.06)
        mesh.box("metal",x,2.60,-8.35,2.9,.035,.06)
    for x in np.arange(-16.6,17,1.55):
        mesh.box("metal",x,4.62,-4.73,.06,.93,.07)
    for y in (4.45,4.78,5.04):mesh.box("metal",0,y,-4.73,33.4,.055,.055)
    mesh.box("charcoal",0,6.36,-4.53,16.2,5,.28)
    title_panel(mesh,images,font,"문정 운동정원",16,4.8,(0,6.36,-4.376),"#1f3642")
    for side in (-1,1):
        for i in range(5):
            x=side*(11.9+i*.8)
            mesh.box("concrete",x,.20+i*.17,4.6,.84,.40+i*.34,8.5)
            mesh.box("timber",x,.429+i*.34,4.6,.79,.058,8.48)
        rail(mesh,(side*16.05,2.72,.35),(side*16.05,2.72,8.8),.055)
        for z in (.35,3.12,5.88,8.8):rail(mesh,(side*16.05,1.59,z),(side*16.05,2.72,z),.048)
        mesh.box("concrete",side*12.0,.31,9.18,6.6,.50,1.18)
        for i in range(19):
            x=side*12.0-3.0+i*.335
            for j in range(3):
                z=8.84+j*.31
                # 조경 띠의 위치와 색을 보여주는 식재 표본.
                mesh.face("grass",[(x-.13,.55,z),(x+.13,.55,z),(x+.17,.88+.14*math.sin(i+2*j),z+.14)])
                mesh.face("grass",[(x,.55,z-.11),(x,.55,z+.11),(x-.16,.94,z+.12)])


def city_hall(mesh, images, font):
    # 관람객 입구에서 보이는 계단참과 홀 전면 한 구간.
    mesh.box("dark-stone",0,.065,-2.9,8.4,.13,3.7)
    for i in range(10):
        top=.185+i*.153
        mesh.box("dark-stone",0,top-.084,-.92+i*.31,8.4,.168,.32)
        mesh.box("step-edge",0,top+.006,-1.06+i*.31,8.36,.012,.035)
    mesh.box("dark-stone",0,1.50,2.78,8.4,.16,1.85)
    mesh.box("tactile",0,1.595,2.17,8,.03,.31)
    for x in (-4.24,4.24):mesh.box("concrete",x,2.29,-.34,.16,4.58,7.7)
    for z in np.arange(-3.9,3.6,.16):mesh.box("timber",4.13,2.28,z,.065,4.55,.079)
    for x in (-4.00,-.24,.24,4.00):
        rail(mesh,(x,1.05,-.98),(x,2.50,2.04),.044)
        for i in (0,4,9):
            y=.185+i*.153;z=-.92+i*.31
            rail(mesh,(x,y,z),(x,y+.88,z),.04)
    mesh.cylinder("metal",2.12,-.57,.18,4.56,.32,.32)
    mesh.box("charcoal",0,4.56,-1.75,8.65,.17,4.8)
    for z in np.arange(-4.05,.6,.22):mesh.box("ceiling",0,4.44,z,8.6,.075,.085)
    for x in (-2.8,-.85,1.2,3.18):
        for z in (-3,-.6):mesh.box("light",x,4.395,z,.19,.035,.18)
    mesh.box("charcoal",0,3.25,-3.52,7.8,1.25,.20)
    # 안내판 아래로 보이는 밝은 홀의 문턱까지 표현한다.
    mesh.box("stone",0,.07,-5.40,7.9,.14,2.3)
    for x in (-3.35,3.35):
        mesh.box("concrete",x,1.24,-4.64,1.58,2.48,.13)
        mesh.box("metal",x*.76,1.24,-4.53,.095,2.48,.09)
    mesh.box("ceiling",0,2.53,-5.18,5.1,.13,2.8)
    for x in (-1.8,0,1.8):mesh.box("light",x,2.44,-5.27,.80,.045,.16)
    title_panel(mesh,images,font,"K-문화 스테이션",7.56,1.08,(0,3.26,-3.409),"#39344b")


def sinmokdong(mesh, images, font):
    mesh.box("terracotta",0,.055,0,8.4,.11,5.4)
    mesh.box("amber",0,1.43,-1.9,4.65,2.85,.12)
    for side in (-1,1):
        def wall(z, inset=0):
            return side*(2.29+.33*(z+1.9)-inset)
        def wall_panel(material, back, front, low, top, inset):
            mesh.face(material,[(wall(back,inset),low,back),(wall(front,inset),low,front),
                                (wall(front,inset),top,front),(wall(back,inset),top,back)])
        wall_panel("amber",-1.90,1.22,.11,2.87,0)
        wall_panel("bronze",-.76,.80,.11,2.31,.023)
        wall_panel("door-amber",-.72,.76,.14,2.27,.035)
        wall_panel("bronze",-1.90,1.22,.11,.18,.05)
        rail(mesh,(wall(.51,.095),.94,.51),(wall(.51,.095),1.22,.51),.023,"bronze")
        mesh.box("charcoal",side*3.50,1.55,1.20,.42,3.06,.21)
    mesh.box("light",0,2.93,-.34,6.76,.13,3.2)
    mesh.box("forest",0,3.10,1.20,7.38,.42,.22)
    title_panel(mesh,images,font,"신목동 펀스테이션",4.45,.32,(0,3.10,1.323),"#394c3e")
    mesh.box("light",0,3.36,1.18,7.4,.06,.23)
    for z in (-1.63,-1.52,-1.41,-1.30,-1.19):
        mesh.box("timber",0,.51,z,3.46,.065,.083)
    for x in (-1.57,-.54,.54,1.57):mesh.box("metal",x,.27,-1.39,.055,.47,.51)
    mesh.box("white",0,.117,1.36,6.60,.016,.040)
    for x in np.arange(-3.0,3.3,.6):mesh.box("white",x,.118,1.48,.038,.016,.26)


def gajeong(mesh, images, font):
    mesh.material("canopy", "ccd1d2")
    mesh.material("clear-glass", "a8c3c5")
    glass = mesh.colors["clear-glass"]
    glass["alphaMode"] = "BLEND"
    glass["pbrMetallicRoughness"]["baseColorFactor"][3] = .22
    glass["pbrMetallicRoughness"]["roughnessFactor"] = .18

    # 사진의 앞계단과 양옆 보도, 유리 차양이 보이는 범위만 구성한다.
    mesh.box("stone", 0, .04, .1, 7.2, .08, 9.8)
    for row in range(6):
        for col in range(16):
            material = ("stone", "concrete", "paving-joint")[(col * 3 + row * 5 + col // 3) % 3]
            mesh.box(material, -3.36 + col * .45, .085, 2.45 + row * .46, .442, .018, .45)
    mesh.box("tactile", -.02, .102, 3.24, 3.15, .022, .26)
    for index in range(3):
        top = .24 + index * .15
        z = 2.89 - index * .31
        mesh.box("concrete", 0, top / 2, z, 3.46, top, .315)
        mesh.box("step-edge", 0, top + .008, z + .12, 3.44, .015, .04)
    mesh.box("stone", 0, .27, 1.18, 3.46, .54, 1.9)
    mesh.box("tactile", 0, .547, 1.77, 3.35, .016, .26)
    mesh.box("canopy", 0, 3.38, -.53, 4.18, .45, 6.55)
    for z in (-2.70, -1.58, -.46, .66, 1.78):
        mesh.box("metal", 0, 3.151, z, 4.06, .012, .018)
    for side in (-1, 1):
        x = side * 1.91
        mesh.box("stone", x, .51, -.53, .30, 1.02, 6.48)
        mesh.box("metal", x, 1.035, -.53, .31, .045, 6.48)
        for z in (-3.69, -2.10, -.51, 1.08, 2.67):
            mesh.box("canopy", x, 2.09, z, .09, 2.10, .10)
        for z in (-2.895, -1.305, .285, 1.875):
            mesh.box("clear-glass", x, 2.09, z, .028, 2.04, 1.50)
    # 오른편 출구 표지는 현장의 번호와 역명으로 새로 식자한다.
    x, z = 2.84, 3.44
    mesh.box("metal", x, 1.76, z, .39, 3.52, .37)
    mesh.box("charcoal", x, 2.26, z + .19, .32, 2.40, .025)
    sign = Image.new("RGB", (160, 740), "#394148")
    draw = ImageDraw.Draw(sign)
    draw.rectangle((0, 0, 159, 90), fill="#d88328")
    for text, y, size, color in (("2", 176, 106, "#ffe172"), ("가", 320, 72, "white"),
                                 ("정", 420, 72, "white"), ("Gajeong", 545, 31, "white")):
        draw.text((80, y), text, font=ImageFont.truetype(font, size), anchor="mm", fill=color)
    mesh.material("exit-sign", "ffffff", len(images))
    images.append(sign)
    mesh.face("exit-sign", [(x-.151,1.22,z+.206),(x+.151,1.22,z+.206),
                            (x+.151,3.43,z+.206),(x-.151,3.43,z+.206)], [(0,1),(1,1),(1,0),(0,0)])


def seohaegucheong(mesh, images, font):
    mesh.material("wall-tile", "d7d8d0")
    mesh.material("piano-body", "514964")
    mesh.material("piano-case", "775747")
    mesh.material("seat", "764e41")
    mesh.box("stone", 0, .045, .25, 4.8, .09, 2.85)
    mesh.box("charcoal", 0, .095, .96, 4.8, .013, .13)
    mesh.box("charcoal", 1.84, .095, .25, .12, .013, 2.85)
    mesh.box("paving-joint", 0, 1.5, -.88, 4.8, 3, .09)
    for col in range(4):
        for row in range(4):
            mesh.box("wall-tile", -1.8 + col * 1.2, .37 + row * .75, -.825, 1.19, .74, .035)
    mesh.box("charcoal", 0, .12, -.79, 4.8, .16, .06)
    mesh.box("stone", -.51, .83, -.75, 2.68, 1.45, .065)
    title_panel(mesh, images, font, "누구나 피아노", 2.66, .37, (-.51, 1.36, -.713), "#79969e")
    upright_piano(mesh)


def upright_piano(mesh):
    mesh.box("piano-body", 0, .55, -.22, 1.55, .85, .42)
    mesh.box("piano-case", 0, 1.01, -.34, 1.55, .57, .25)
    mesh.box("piano-case", 0, .815, .06, 1.59, .07, .41)
    mesh.box("timber", 0, 1.30, -.34, 1.58, .045, .28)
    keyboard_width = 1.35
    white_key = keyboard_width / 52
    for index in range(52):
        x = -keyboard_width / 2 + (index + .5) * white_key
        mesh.box("white", x, .86, .103, white_key * .94, .028, .24)
        # 흰건반은 A부터 시작하고 B–C와 E–F 사이에는 검은건반이 없다.
        if index < 51 and index % 7 not in (1, 4):
            mesh.box("charcoal", x + white_key / 2, .888, .055, white_key * .58, .04, .14)
    for x in (-.75, .75):
        mesh.box("piano-case", x, .87, .105, .076, .11, .35)
        mesh.box("piano-case", x, .48, .17, .066, .69, .075)
    mesh.box("seat", .14, .54, .69, .92, .10, .37)
    for x in (-.24, .52):
        for z in (.55, .83):
            mesh.box("piano-case", x, .29, z, .044, .42, .05)


def unjeong_jungang_lobby(mesh, images, font):
    mesh.material("lobby-tile", "aaa797")
    mesh.material("ceiling-panel", "ceccc1")
    mesh.material("event-blue", "3986b6")
    mesh.material("event-orange", "df8053")
    mesh.material("display-frame", "333338")
    mesh.material("office-glass", "c5d8d0")
    # 회색 포장과 그 위 행사 매트를 분리한다. 정면의 빈 패널은 원본 사진·전시 작품을 복제하지 않는다.
    mesh.box("paving-joint", 0,.04,0, 8.8,.08,6.15)
    for col in range(10):
        for row in range(7):
            mesh.box("lobby-tile", -3.96+col*.88,.085,-2.64+row*.88,.869,.018,.869)
    for z in (-.93, 1.71):
        mesh.box("event-blue", -.5,.103,z, 5.8,.016,1.31)
        for x in (-2.68,-1.05,.58,2.21):
            mesh.face("event-orange", [(x-.32,.114,z-.63),(x+.15,.114,z-.63),
                                       (x+.80,.114,z+.63),(x+.33,.114,z+.63)])
        for x in (-2.64,-1.22,.20,1.62):
            # 두 다리가 벌어진 입간판. 종이면은 앞쪽 프레임의 기울기와 일치시킨다.
            for side in (-.47,.47):
                for foot in (-.30,.30):
                    rail(mesh,(x+side,.12,z+foot),(x+side,1.33,z),.029,"display-frame")
            for y,dz in ((.24,.27),(1.30,.01)):
                rail(mesh,(x-.47,y,z+dz),(x+.47,y,z+dz),.029,"display-frame")
            mesh.face("white", [(x-.44,.25,z+.268),(x+.44,.25,z+.268),
                                (x+.44,1.285,z+.015),(x-.44,1.285,z+.015)])
            mesh.face("event-blue", [(x-.40,1.09,z+.068),(x+.40,1.09,z+.068),
                                     (x+.40,1.20,z+.042),(x-.40,1.20,z+.042)])
    mesh.box("white", -.85,1.61,-2.65,6.15,3.04,.15)
    title_panel(mesh,images,font,"THE PIECES OF PAJU",4.5,.43,(-.88,2.80,-2.554),"#5d8291","event-title")
    for x in (-2.80,-1.09,.62):
        mesh.box("metal",x,1.86,-2.54,1.07,.77,.045)
        mesh.box("office-glass",x,1.86,-2.51,1.02,.72,.027)
        mesh.box("event-orange",x,.51,-2.10,1.28,.05,.67)
        for dx in (-.58,.58):
            mesh.box("metal",x+dx,.30,-2.10,.044,.40,.57)
    mesh.box("display-frame",3.20,1.68,-2.62,1.92,3.17,.15)
    mesh.box("office-glass",3.20,1.68,-2.529,1.78,3.02,.025)
    title_panel(mesh,images,font,"관광안내소",1.58,.34,(3.20,2.47,-2.507),"#546967")
    mesh.box("paving-joint",0,3.38,-.49,8.80,.12,4.87)
    for col in range(8):
        for row in range(5):
            x=-3.85+col*1.10
            z=-2.45+row*.98
            mesh.box("ceiling-panel",x,3.305,z,1.088,.028,.965)
            if col%3==1 and row%2==0:
                mesh.box("light",x,3.281,z,.47,.022,.46)


def hoeryong_open_stage(mesh, images, font):
    mesh.material("piano-body","5e443c")
    mesh.material("piano-case","5f4235")
    mesh.material("seat","644735")
    mesh.material("floor-slab","c6c6bf")
    mesh.material("gallery-green","a5b968")
    mesh.material("easel","33373a")
    mesh.material("daylight-glass","cee3e5")
    # 바닥의 밝은 석재 질감은 직접 만든 미세 입자로 표현한다.
    grain=np.random.default_rng(606).normal(0,3.5,(128,128,1))
    tile=np.clip(np.array([196,195,190])+grain,0,255).astype(np.uint8)
    mesh.material("stone-grain","ffffff",len(images))
    mesh.colors["stone-grain"].pop("extensions",None)
    mesh.colors["stone-grain"]["pbrMetallicRoughness"]["roughnessFactor"]=.35
    images.append(Image.fromarray(tile))
    mesh.box("paving-joint",0,.035,1.15,8,.07,6.2)
    for col in range(8):
        for row in range(6):
            x,z=-3.5+col,-1.43+row*1.03
            mesh.box("floor-slab",x,.08,z,.986,.024,1.015)
            mesh.face("stone-grain",[(x-.491,.094,z+.506),(x+.491,.094,z+.506),
                                     (x+.491,.094,z-.506),(x-.491,.094,z-.506)],[(0,1),(1,1),(1,0),(0,0)])
    mesh.box("gallery-green",0,1.08,-1.16,7.4,1.98,.12)
    mesh.box("gallery-green",-3.64,1.08,.12,.12,1.98,2.66)
    mesh.box("daylight-glass",-3.82,2.78,.73,.055,5.36,5.15)
    for z in (-1.82,-.54,.74,2.02,3.30):
        mesh.box("metal",-3.78,2.78,z,.12,5.36,.072)
    for y in np.arange(4.02,5.40,.088):
        mesh.box("ceiling",-3.72,y,.73,.09,.042,5.16)
    for z in (-1.63,.72,3.08):
        mesh.sloped_box("charcoal",-3.82,5.09,3.70,5.73,z,.19,.12)
    mesh.box("white",.32,3.28,-1.32,5.45,2.01,.06)
    for y in (2.255,4.305):
        mesh.box("metal",.32,y,-1.32,5.53,.053,.08)
    for x in (-2.19,2.82):
        rail(mesh,(x,4.33,-1.32),(x,5.08+(x+3.82)*.085,-1.63),.012)
    for i in range(4):
        for j in range(3):
            mesh.box("white",1.22+i*.47,1.78-j*.29,-1.085,.39,.20,.03)
    upright_piano(mesh)
    # 피아노 주변의 검은 삼발이와 전시 보드. 개별 포스터 이미지는 싣지 않는다.
    for x,z in [(-3.12,2.98),(-3.05,2.1),(-2.92,1.22),(-2.75,.35),(-2.46,-.42),
                (1.18,-.40),(2.02,-.41),(2.90,-.43)]:
        for dx,dz in ((-.30,.20),(.30,.20),(0,-.30)):
            rail(mesh,(x+dx,.10,z+dz),(x,1.45,z-.05),.022,"easel")
        mesh.box("easel",x,.92,z+.02,.61,.48,.028)
        mesh.box("white",x,.92,z+.045,.56,.43,.018)


def seongnam_platform(mesh, images, font):
    mesh.material("granite", "a8a8a2")
    mesh.material("violet", "ad77b2")
    mesh.material("window", "394649")
    mesh.material("rubber", "343a3a")
    mesh.material("queue", "debc46")
    mesh.material("ceiling-panel", "c3c2b9")
    mesh.box("paving-joint",0,.05,-1.9,6.16,.10,8.40)
    for col in range(8):
        for row in range(12):
            x,z=-2.69+col*.77,-5.75+row*.70
            mesh.box("granite",x,.11,z,.758,.032,.688)
    # 승차 대기 표시는 바닥에, 유리문과 창틀은 수직면에 배치한다.
    for z in (-4.64,-1.82,1.00):
        for dz in (-.48,.48):
            mesh.box("queue",1.60,.137,z+dz,.38,.016,.18)
            for dx in (-.07,.07):
                mesh.box("rubber",1.60+dx,.150,z+dz,.13,.010,.05)
        mesh.box("queue",2.29,.139,z,.26,.020,.88)
        for side in (-1,1):
            center=z+side*.68
            mesh.box("white",2.84,1.38,center,.14,2.52,1.36)
            mesh.box("rubber",2.748,1.45,center,.07,2.19,1.23)
            mesh.box("window",2.700,1.44,center,.04,2.04,1.12)
            mesh.box("paving-joint",2.672,1.33,center,.015,.10,1.12)
            mesh.box("queue",2.667,.42,center,.015,.065,.92)
    mesh.box("white",2.84,2.98,-1.82,.32,.70,8.49)
    mesh.box("violet",2.657,2.68,-1.82,.045,.13,8.49)
    for z in (-4.85,-1.75):
        mesh.box("white",-2.20,1.75,z,.49,3.25,.63)
        mesh.box("metal",-2.20,.24,z,.52,.22,.66)
    mesh.box("paving-joint",0,3.50,-1.82,6.15,.125,8.50)
    for col in range(6):
        for row in range(7):
            x,z=-2.55+col*1.02,-5.45+row*1.21
            mesh.box("ceiling-panel",x,3.431,z,1.008,.018,1.20)
            if col in (1,4):
                mesh.box("light",x,3.405,z,.15,.029,1.07)
    for x in (-.80,.50):
        mesh.cylinder("rubber",x,.82,2.95,3.42,.030,.030)
    mesh.box("charcoal",-.15,2.70,.82,1.93,.52,.13)
    title_panel(mesh,images,font,"←  엘리베이터",1.84,.43,(-.15,2.70,.890),"#212429")


def hongik_platform_board(mesh, images, font):
    mesh.material("tile", "b2a79b")
    mesh.material("panel", "c8c2b8")
    mesh.material("housing", "363c3b")
    mesh.material("display", "718787")
    mesh.box("paving-joint",0,.06,-1.35,5.8,.12,7.8)
    for col in range(7):
        for row in range(10):
            mesh.box("tile",-2.48+col*.83,.129,-4.86+row*.78,.821,.019,.771)
    mesh.box("panel",0,3.48,-1.50,5.78,.20,7.50)
    for x in (-1.85,1.18):
        mesh.box("metal",x,3.34,-1.50,.31,.065,7.40)
        for z in (-4.48,-2.98,-1.48,.02,1.52):
            mesh.box("light",x,3.295,z,.20,.028,1.36)
    for z in (-4.40,-2.88):
        mesh.box("white",-2.16,1.77,z,.48,3.21,.48)
    # 2호선 촬영면에 보이는 비스듬한 안내 화면과 돌출 테두리.
    for z in (-3.90,-1.98,-.06):
        mesh.box("metal",2.60,2.86,z,.22,.51,1.77)
        corners=[(2.47,2.43,z-.84),(2.47,2.43,z+.84),(2.28,3.17,z+.84),(2.28,3.17,z-.84)]
        mesh.face("housing",corners)
        mesh.face("display",[(2.44,2.46,z-.81),(2.44,2.46,z+.81),
                             (2.26,3.14,z+.81),(2.26,3.14,z-.81)])
    x,y,z=-.65,2.64,.14
    for dx in (-.71,.71):
        mesh.box("housing",x+dx,3.22,z,.051,.32,.064)
    width,height=2.23,1.02
    mesh.box("housing",x,y,z,width+.08,height+.08,.17)
    # 글씨와 도형은 자체 식자하며 사진 속 인물·광고 이미지는 사용하지 않는다.
    board=Image.new("RGB",(890,410),"#171d1c")
    draw=ImageDraw.Draw(board)
    for line,baseline,size,color in (("신촌역 방향",105,80,"#ebdf69"),("당역 도착",235,76,"#f4f5ec")):
        draw.text((445,baseline),line,font=ImageFont.truetype(font,size),anchor="mm",fill=color)
    draw.rectangle((58,333,831,346),fill="#54ba80")
    for px in (132,322,538,730):
        draw.ellipse((px-6,332,px+6,345),fill="#f0f1d5")
    mesh.material("arrivals","ffffff",len(images))
    images.append(board)
    mesh.face("arrivals",[(x-width/2,y-height/2,z+.092),(x+width/2,y-height/2,z+.092),
                          (x+width/2,y+height/2,z+.092),(x-width/2,y+height/2,z+.092)],[(0,1),(1,1),(1,0),(0,0)])


def daegok_gtx_platform(mesh, images, font):
    mesh.material("platform-tile","c3c2ba")
    mesh.material("mauve-band","c389aa")
    mesh.material("door-recess","354145")
    mesh.material("door-glass","56666a")
    mesh.material("glass-stripe","ac665f")
    mesh.material("bay-marker","e5ba58")
    mesh.material("indicator-rim","75aa91")
    mesh.material("tile-finish","ffffff",len(images))
    mesh.colors["tile-finish"].pop("extensions",None)
    grain=np.random.default_rng(505).normal(0,2,(96,96,1))
    images.append(Image.fromarray(np.clip(np.array([195,194,186])+grain,0,255).astype(np.uint8)))
    mesh.box("paving-joint",0,.045,.10,8.16,.09,4.0)
    for col in range(12):
        for row in range(6):
            cx,cz=-3.74+col*.68,-1.57+row*.668
            mesh.box("platform-tile",cx,.10,cz,.670,.022,.659)
            mesh.face("tile-finish",[(cx-.333,.112,cz+.328),(cx+.333,.112,cz+.328),
                                     (cx+.333,.112,cz-.328),(cx-.333,.112,cz-.328)],[(0,1),(1,1),(1,0),(0,0)])
    # 사진에 보이는 문틀, 유리, 문 위 띠의 앞뒤 단차를 각각 만든다.
    for x in (-2.72,0,2.72):
        mesh.box("metal",x,1.37,-1.44,2.70,2.52,.19)
        for side in (-1,1):
            cx=x+side*.665
            mesh.box("door-recess",cx,1.38,-1.332,1.27,2.39,.046)
            mesh.box("door-glass",cx,1.39,-1.294,1.18,2.26,.043)
            if x<0:
                mesh.box("glass-stripe",cx,1.06,-1.263,1.17,.073,.018)
            else:
                mesh.box("metal",cx,1.54,-1.261,1.17,.092,.024)
        mesh.box("mauve-band",x-1.28,1.37,-1.28,.16,2.53,.19)
        mesh.box("bay-marker",x,.129,-.89,1.20,.022,.34)
        for sign in (-1,1):
            px=x+sign*.43
            mesh.face("charcoal",[(px-sign*.09,.145,-1.035),(px+sign*.09,.145,-.885),(px-sign*.09,.145,-.735)])
    mesh.box("white",0,3.03,-1.43,8.18,.82,.32)
    mesh.box("mauve-band",0,2.69,-1.252,8.18,.17,.052)
    mesh.box("indicator-rim",.2,3.02,-1.245,.94,.27,.085)
    mesh.box("charcoal",.2,3.02,-1.195,.86,.19,.021)
    mesh.box("concrete",0,3.52,-.96,8.20,.13,1.18)
    for x in (-2.72,0,2.72):
        mesh.box("light",x,3.439,-1.07,1.05,.023,.17)


def gyeyang_frontage(mesh, images, font):
    mesh.material("cladding","d2d2cd")
    mesh.material("windows","729c9b")
    mesh.material("door-pane","526866")
    mesh.box("stone",0,.045,.15,11.8,.09,4.7)
    mesh.box("cladding",0,4.01,-1.22,11.0,7.88,.35)
    for x in (-2.39,0,2.39):
        mesh.box("charcoal",x,1.45,-.99,2.29,2.68,.15)
        for dx in (-.55,.55):
            mesh.box("door-pane",x+dx,1.46,-.89,1.02,2.48,.07)
        mesh.box("metal",x,1.52,-.84,2.21,.07,.06)
    mesh.box("cladding",0,3.02,.01,11.52,.50,2.84)
    for x in (-2.05,2.05):
        mesh.cylinder("cladding",x,.81,.1,2.82,.315,.315)
        for y in (.8,1.53,2.26):mesh.cylinder("metal",x,.81,y,y+.022,.32,.32)
    for j in range(9):
        x=(j-4)*.93
        for i in range(3):
            mesh.box("windows",x,3.58+i*.62,-.995,.90,.594,.08)
        mesh.box("metal",x-.454,4.20,-.936,.04,1.88,.052)
    for side in (-1,1):
        x=side*4.47
        mesh.cylinder("cladding",x,-.86,3.26,6.62,.54,.54)
        mesh.cylinder("windows",x,-.86,6.62,7.83,.54,.54)
        for y in (4.1,4.92,5.74,6.56,7.27):mesh.cylinder("metal",x,-.86,y,y+.027,.548,.548)
    for j in range(14):
        x=(j-6.5)*.53
        bottom=5.13+.49*(abs(x)/3.5)**2
        mesh.box("cladding",x,(bottom+7.74)/2,-.79,.527,7.74-bottom,.39)
    pic=Image.new("RGBA",(960,330),(0,0,0,0))
    draw=ImageDraw.Draw(pic)
    for title,y,size in (("계양역",95,142),("Gyeyang Station",242,75)):
        draw.text((480,y),title,font=ImageFont.truetype(font,size),anchor="mm",fill="#567b8d")
    mesh.material("nameboard","ffffff",len(images))
    mesh.colors["nameboard"].update(alphaMode="MASK",alphaCutoff=.4)
    images.append(pic)
    mesh.face("nameboard",[(-1.85,5.65,-.576),(1.85,5.65,-.576),
                           (1.85,6.93,-.576),(-1.85,6.93,-.576)],[(0,1),(1,1),(1,0),(0,0)])


def imae_platform_edge(mesh, floor_color, line_color):
    mesh.material("platform-stone", floor_color)
    mesh.material("line-band", line_color)
    mesh.material("door-glass", "354046")
    mesh.material("safety-red", "a94443")
    mesh.material("silver", "c4c9ca")
    mesh.box("platform-stone", 0, .05, 0, 9.6, .10, 5.6)
    for x in np.arange(-4.0, 4.1, .8):
        mesh.box("paving-joint", x, .101, 0, .009, .003, 5.6)
    for z in np.arange(-2.0, 2.1, .8):
        mesh.box("paving-joint", 0, .101, z, 9.6, .003, .009)
    mesh.box("tactile", 0, .111, -2.20, 9.6, .019, .28)
    for bay in (-3.6, -1.2, 1.2, 3.6):
        for offset in (-.60, .60):
            x = bay + offset
            mesh.box("silver", x, 1.27, -2.61, 1.195, 2.34, .14)
            mesh.box("charcoal", x, 1.29, -2.532, 1.088, 2.17, .025)
            mesh.box("door-glass", x, 1.29, -2.511, 1.035, 2.11, .025)
            mesh.box("metal", x, 1.16, -2.49, 1.035, .072, .02)
            mesh.box("safety-red", x, 1.02, -2.49, 1.035, .036, .02)
    mesh.box("silver", 0, 2.91, -2.61, 9.6, .94, .22)
    mesh.box("line-band", 0, 2.48, -2.489, 9.6, .052, .016)


def imae_suin_bundang_platform(mesh, images, font):
    imae_platform_edge(mesh, "aaa59e", "e4b936")
    mesh.material("column-tile", "e3e3de")
    mesh.material("wall-tile", "d8d4c8")
    mesh.box("wall-tile", 0, 1.73, 2.72, 9.6, 3.26, .16)
    mesh.box("line-band", 0, 1.87, 2.629, 9.6, .25, .018)
    mesh.box("charcoal", 0, .16, 2.626, 9.6, .12, .024)
    for x in (-2.4, .8, 4.0):
        mesh.cylinder("column-tile", x, -.90, .10, 3.34, .39, .39)
        for y, height in ((.10, .085), (1.21, .016), (2.29, .016), (3.28, .06)):
            mesh.cylinder("charcoal", x, -.90, y, y + height, .395, .395)
    mesh.box("tactile", 0, .111, .94, 9.6, .019, .30)
    for z in (.84, .91, .98, 1.05):
        mesh.box("step-edge", 0, .125, z, 9.6, .009, .015)

    # 촬영 방향으로 보이는 두 천장 걸이와 전광판을 중심으로 단면을 잘랐다.
    mesh.box("concrete", 1.0, 3.40, 0, 7.6, .12, 5.6)
    for x in (-2.25, -.60, 1.05, 2.70, 4.35):
        for z in (-1.72, 1.36):
            mesh.box("light", x, 3.325, z, .34, .035, 1.02)
    for z in (-.34, .94):
        for dz in (-.31, .31):
            mesh.box("charcoal", .32, 3.21, z + dz, .042, .25, .042)
        mesh.box("charcoal", .32, 2.78, z, .19, .65, .97)
    board = Image.new("RGB", (450, 290), "#1d2023")
    draw = ImageDraw.Draw(board)
    draw.rectangle((8, 10, 441, 58), fill="#a65624")
    lettering = ImageFont.truetype(font, 31)
    draw.text((19, 13), "인천·고색·죽전 방면", font=lettering, fill="#fff0bf")
    for row, (destination, status) in enumerate((("죽전", "당역 접근"), ("고색", "전역 접근"), ("죽전", "전전역 도착"))):
        y = 78 + row * 63
        draw.text((28, y), destination, font=lettering, fill="#f3d7a8")
        draw.text((172, y), status, font=lettering, fill="#e59c54")
    mesh.material("arrival-board", "ffffff", len(images))
    images.append(board)
    mesh.face("arrival-board", [(.219, 2.49, .49), (.219, 2.49, 1.39),
                                (.219, 3.07, 1.39), (.219, 3.07, .49)], [(0,1), (1,1), (1,0), (0,0)])


def imae_gyeonggang_platform(mesh, images, font):
    imae_platform_edge(mesh, "c4c1b8", "31568a")
    mesh.material("lift-glass", "4b9286")
    glass = mesh.colors["lift-glass"]
    glass["alphaMode"] = "BLEND"
    glass["pbrMetallicRoughness"]["baseColorFactor"][3] = .73
    glass["pbrMetallicRoughness"]["roughnessFactor"] = .22
    mesh.material("lift-frame", "486863")
    # 삼동 쪽 승강장 역명판과 맞은편 승강기가 함께 보이는 구간이다.
    title_panel(mesh, images, font, "← 삼동     이매     성남", 3.05, .33,
                (1.32, 2.70, -2.487), "#eeefeb", "station-name", "#253649")
    mesh.box("paving-joint", -.62, .11, 0, .19, .016, 5.60)
    mesh.box("tactile", -2.20, .115, -.62, .28, .022, 3.02)
    for x in (-2.30, -2.23, -2.16, -2.09):
        mesh.box("step-edge", x, .130, -.62, .012, .008, 3.02)

    cx, cz = -2.12, 1.70
    for z in (cz - .80, cz + .80):
        mesh.box("lift-glass", cx, 1.71, z, 1.95, 3.14, .026)
        for y, height, material in ((.17, .12, "metal"), (1.64, .17, "line-band"), (3.21, .12, "metal")):
            mesh.box(material, cx, y, z, 1.99, height, .054)
    for x in (cx - .97, cx + .97):
        mesh.box("lift-glass", x, 1.71, cz, .026, 3.14, 1.60)
        for z in (cz - .80, cz + .80):
            mesh.box("lift-frame", x, 1.71, z, .082, 3.20, .082)
        for y, height, material in ((.17, .12, "metal"), (1.64, .17, "line-band"), (3.21, .12, "metal")):
            mesh.box(material, x, y, cz, .055, height, 1.60)
    mesh.box("concrete", -1.20, 3.43, 0, 7.20, .14, 5.60)
    for x in (-4.08, -2.64, -1.20, .24, 1.68):
        mesh.box("light", x, 3.34, -.28, .58, .04, .58)
        mesh.box("light", x, 3.34, -2.08, 1.35, .04, .12)


def sign_texture(mesh, images, name, picture):
    mesh.material(name, "ffffff", len(images))
    images.append(picture)


def unjeong_exit_two_sign(mesh, images, font):
    mesh.material("exit-paving", "a6a5a1")
    mesh.material("exit-post", "50565a")
    mesh.material("exit-cap", "634d66")
    mesh.material("cycle-stand", "424747")

    mesh.box("paving-joint", -.59, .02, 0, 2.97, .04, 1.92)
    for row in range(6):
        for col in range(9):
            x, z = -1.91 + .33*col, -.80 + .32*row
            mesh.box("exit-paving", x, .044, z, .325, .012, .315)
    # 표지 옆 거치대에서 보이는 굽은 금속 프레임 몇 칸만 표현한다.
    for x in (-1.77, -1.34, -.91):
        path = [(x, .055, .26), (x, .98, -.12), (x, 1.045, -.20),
                (x, 1.04, -.30), (x, .97, -.37), (x, .055, -.59)]
        for start, end in zip(path, path[1:]):
            rail(mesh, start, end, .024, "cycle-stand")
    mesh.box("metal", 0, .46, 0, .315, .82, .315)
    mesh.box("exit-post", 0, 2.035, 0, .33, 2.33, .33)
    mesh.box("exit-cap", 0, 3.49, 0, .54, .58, .54)

    # 정면의 세로 역명과 양면에서 판독되는 노란 2번 표지를 직접 식자한다.
    face = Image.new("RGB", (140, 980), "#454d50")
    draw = ImageDraw.Draw(face)
    draw.rounded_rectangle((39, 24, 101, 90), radius=9, outline="white", width=4)
    draw.rounded_rectangle((49, 36, 91, 69), radius=4, outline="white", width=4)
    draw.line([(54, 73), (48, 81)], fill="white", width=3)
    draw.line([(86, 73), (92, 81)], fill="white", width=3)
    draw.rectangle((35, 119, 105, 181), fill="#ecc354")
    draw.text((70, 149), "2", font=ImageFont.truetype(font, 61), anchor="mm", fill="#242626")
    draw.text((70, 202), "출입구", font=ImageFont.truetype(font, 24), anchor="mm", fill="white")
    side = face.copy()
    for i, char in enumerate("운정중앙"):
        draw.text((70, 313+i*76), char, font=ImageFont.truetype(font, 72), anchor="mm", fill="white")
    draw.line([(14, 625), (126, 625)], fill="#aeb5b5", width=3)
    draw.rounded_rectangle((40, 730, 100, 785), radius=7, outline="white", width=3)
    draw.rectangle((48, 740, 92, 763), outline="white", width=3)
    for x in (53, 85):
        draw.ellipse((x-4, 770, x+4, 778), fill="white")

    cap = Image.new("RGB", (256, 275), "#634d66")
    draw = ImageDraw.Draw(cap)
    draw.text((128, 96), "GTX", font=ImageFont.truetype(font, 90), anchor="mm", fill="white")
    draw.text((128, 179), "A", font=ImageFont.truetype(font, 65), anchor="mm", fill="white")
    for name, image, side_image, half, low, high in (
        ("exit-two-lettering", face, side, .165, .87, 3.20),
        ("gtx-cap-lettering", cap, cap, .27, 3.20, 3.78),
    ):
        sign_texture(mesh, images, name, image)
        outward = half + .001
        uv = [(0, 1), (1, 1), (1, 0), (0, 0)]
        mesh.face(name, [(-half, low, outward), (half, low, outward),
                         (half, high, outward), (-half, high, outward)], uv)
        if side_image is not image:
            name = "exit-two-side"
            sign_texture(mesh, images, name, side_image)
        mesh.face(name, [(outward, low, half), (outward, low, -half),
                         (outward, high, -half), (outward, high, half)], uv)


def daegok_wall_sign(mesh, images, font):
    mesh.material("wall-panel", "bcbcb3")
    mesh.material("wall-joint", "676760")
    mesh.material("sign-backing", "383936")
    mesh.material("plum-rim", "795e70")
    mesh.box("wall-joint", 0, 1.17, -.05, 3.14, 2.34, .10)
    for left, right in ((-1.57, -.70), (-.70, .72), (.72, 1.57)):
        for low, high in ((0, .40), (.40, 1.07), (1.07, 1.79), (1.79, 2.34)):
            mesh.box("wall-panel", (left+right)/2, (low+high)/2, .012,
                     right-left-.009, high-low-.008, .024)

    mesh.box("sign-backing", 0, 1.43, .046, 2.94, .74, .044)
    wings = Image.new("RGB", (1470, 370), "#343533")
    draw = ImageDraw.Draw(wings)
    for x, code, korean, english in ((237, "X102", "킨텍스", "Kintex"),
                                      (1254, "X105", "연신내", "Yeonsinnae")):
        draw.rounded_rectangle((x-51, 86, x+51, 126), radius=6, fill="#efeee9")
        draw.text((x, 106), code, font=ImageFont.truetype(font, 34), anchor="mm", fill="#272826")
        draw.text((x, 182), korean, font=ImageFont.truetype(font, 61), anchor="mm", fill="white")
        draw.text((x, 238), english, font=ImageFont.truetype(font, 28), anchor="mm", fill="white")
    draw.text((1388, 182), "→", font=ImageFont.truetype(font, 71), anchor="mm", fill="white")
    sign_texture(mesh, images, "neighbor-stations", wings)
    mesh.face("neighbor-stations", [(-1.47, 1.06, .069), (1.47, 1.06, .069),
                                    (1.47, 1.80, .069), (-1.47, 1.80, .069)],
              [(0, 1), (1, 1), (1, 0), (0, 0)])

    center = Image.new("RGB", (680, 395), "#f3f1e7")
    draw = ImageDraw.Draw(center)
    draw.rounded_rectangle((260, 27, 420, 90), radius=12, fill="#262723")
    for y, label, size, color in ((58, "X103", 48, "white"), (174, "대 곡", 105, "#20211e"),
                                  (263, "Daegok", 39, "#20211e")):
        draw.text((340, y), label, font=ImageFont.truetype(font, size), anchor="mm", fill=color)
    sign_texture(mesh, images, "daegok-name", center)

    # 돌출된 중앙 판의 오른쪽 아래 꼬리까지 입체 테두리가 이어진다.
    def plaque(material, half, low, high, elbow, tip, back, front):
        outline = [(-half, low), (elbow, low), (half, tip), (half, high), (-half, high)]
        for (x, y), (xx, yy) in zip(outline, outline[1:] + outline[:1]):
            mesh.face("plum-rim", [(x, y, back), (xx, yy, back), (xx, yy, front), (x, y, front)])
        mesh.face(material, [(-half, low, front), (half, low, front),
                             (half, high, front), (-half, high, front)], [(0, 1), (1, 1), (1, 0), (0, 0)])
        mesh.face(material, [(elbow, low, front), (half, tip, front), (half, low, front)],
                  [(.88, 1), (1, 1), (1, 1)])
    plaque("plum-rim", .69, 1.025, 1.85, .455, .765, .07, .12)
    plaque("daegok-name", .66, 1.053, 1.822, .468, .839, .12, .123)


def gwanaksan_reception(mesh, images, font):
    mesh.material("counter-stone", "bbb8af")
    mesh.material("wood-batten", "a68160")
    mesh.material("foliage-wall", "33503b")
    mesh.material("leaf-highlight", "47634a")
    mesh.material("brochure-blue", "85a4ba")
    mesh.box("stone", 0, .04, -.2, 7.2, .08, 4.0)
    mesh.box("white", 0, 1.65, -1.95, 7.2, 3.24, .12)
    mesh.box("foliage-wall", 0, 1.65, -1.79, 2.83, 3.16, .16)
    rng = np.random.default_rng(323)
    for _ in range(195):
        x, y = rng.uniform(-1.36, 1.36), rng.uniform(.20, 3.17)
        mesh.face("leaf-highlight", [(x-.025,y,-1.704),(x+.018,y+.065,-1.70),(x+.025,y+.015,-1.695)])
    title_panel(mesh, images, font, "HIKE SEOUL", 1.12, .26, (0,1.93,-1.68), "#314839")
    mesh.box("counter-stone", -.18, .60, .06, 4.08, 1.04, .91)
    mesh.box("white", -.18, 1.135, .06, 4.12, .04, .94)
    # 원본 화소 대신 카운터 전면에 관찰된 회색 사선 결을 그린다.
    stone = Image.new("RGB", (760,190), "#c5c3ba")
    draw = ImageDraw.Draw(stone)
    for _ in range(170):
        x, y = rng.integers(-90, 760), rng.integers(-20, 215)
        draw.line([(x,y),(x+17,y-11),(x+25,y-22),(x+48,y-34)],fill=("#b8b7af","#bfbcb3","#cfccc3")[rng.integers(3)],width=int(rng.integers(1,4)))
    mesh.material("counter-veins","ffffff",len(images))
    images.append(stone)
    mesh.face("counter-veins",[(-2.22,.08,.52),(1.86,.08,.52),(1.86,1.12,.52),(-2.22,1.12,.52)],[(0,1),(1,1),(1,0),(0,0)])
    for y in (.67,.92):
        mesh.box("metal",-1.51,y-.03,.57,1.26,.045,.095)
        for column in range(6):
            mesh.box("brochure-blue",-2.02+column*.202,y+.075,.576,.18,.19,.018)
    for x in (-3.35,3.35):
        mesh.cylinder("wood-batten",x,-.23,.08,3.37,.51,.51)
        for i in range(36):
            angle=math.tau*i/36
            mesh.cylinder("timber",x+.51*math.cos(angle),-.23+.51*math.sin(angle),.08,3.37,.015,.015)
    # 가느다란 매달림과 아래로 휘어진 조명은 카운터와 독립된 입체 부재다.
    xs=np.linspace(-2.65,2.65,21)
    for a,b in zip(xs,xs[1:]):
        rail(mesh,(a,2.64+.038*a*a,.12),(b,2.64+.038*b*b,.12),.042,"charcoal")
    for x in (-2.34,1.92):
        rail(mesh,(x,2.64+.038*x*x,.12),(x,3.40,.12),.009)


def gimyujeong_entrance(mesh, images, font):
    mesh.material("ochre-post", "b58546")
    mesh.material("wood-beam", "986e3d")
    mesh.material("roof-tile", "535760")
    mesh.material("tile-cap", "737680")
    mesh.material("plaster", "e3ded0")
    for step in range(3):
        depth = 3.2 - .34*step
        mesh.box("stone", 0, .075+.15*step, -1.32+depth/2, 7.55, .15, depth)
    for x in (-2.88,-.99,.99,2.88):
        mesh.cylinder("stone", x, -.05, .45, .59, .245, .245)
        mesh.cylinder("ochre-post", x, -.05, .59, 3.05, .164, .15)
        mesh.box("wood-beam", x, 3.08, -.04, .42, .22, .48)
    # 가운데 출입문을 비워 두고 양쪽 유리문과 벽체를 돌출 처마 뒤에 놓는다.
    for side in (-1,1):
        mesh.box("plaster", side*2.20, 1.54, -1.19, 2.57, 2.18, .22)
        mesh.box("metal", side*1.84, 1.48, -1.04, .98, 2.04, .11)
        mesh.box("glazing", side*1.84, 1.48, -.97, .82, 1.91, .03)
    mesh.box("plaster", 0, 2.85, -1.19, 7.03, .63, .22)
    mesh.box("wood-beam", 0, 3.16, -.15, 7.40, .24, .46)
    for i in range(-15,16):
        x = i*.273
        mesh.box("ochre-post", x, 3.29+.49*(x/4.23)**2, .06, .11, .14, 1.75)

    def eave(x,z):
        return 3.59+.46*(x/4.24)**2+.24*(.99-z)

    for i in range(34):
        left, right = -4.24+i*8.48/34, -4.24+(i+1)*8.48/34
        mesh.face("roof-tile", [(x,eave(x,z),z) for x,z in
                  ((left,-.85),(right,-.85),(right,1.03),(left,1.03))])
        rail(mesh,(left,eave(left,-.85),-.85),(left,eave(left,1.03),1.03),.043,"tile-cap")
    # 돌출 박공 아래의 역명은 자체 조판한다.
    def ridge(x):
        return 4.01+1.38*max(0,1-abs(x)/2.03)**1.35
    for i in range(20):
        left, right = -2.03+i*.203, -2.03+(i+1)*.203
        mesh.face("ochre-post", [(left,3.91,-.47),(right,3.91,-.47),
                                 (right,ridge(right),-.47),(left,ridge(left),-.47)])
        mesh.face("roof-tile", [(x,ridge(x)+.035,z) for x,z in
                  ((left,-1.28),(right,-1.28),(right,-.38),(left,-.38))])
        rail(mesh,(left,ridge(left),-.38),(right,ridge(right),-.38),.060,"roof-tile")
    letters = Image.new("RGBA",(768,170),(0,0,0,0))
    draw = ImageDraw.Draw(letters)
    for label,y,size in [("김유정역",54,94),("Gimyujeong Station",134,30)]:
        draw.text((384,y),label,font=ImageFont.truetype(font,size),anchor="mm",fill="#678ca5",
                  stroke_width=1,stroke_fill="#3d5365")
    mesh.material("station-name", "ffffff", len(images))
    mesh.colors["station-name"]["alphaMode"] = "BLEND"
    images.append(letters)
    mesh.face("station-name",[(-1.43,4.02,-.36),(1.43,4.02,-.36),(1.43,4.66,-.36),(-1.43,4.66,-.36)],
              [(0,1),(1,1),(1,0),(0,0)])


def bukhansan_ui_exit_two(mesh, images, font):
    mesh.material("canopy-frame", "696b67")
    mesh.material("entrance-post", "b1aea5")
    mesh.material("rail-glass", "7e9998")
    glass = mesh.colors["rail-glass"]
    glass["alphaMode"] = "BLEND"
    glass["pbrMetallicRoughness"]["baseColorFactor"][3] = .38
    mesh.box("paving-joint", 0,.05,0,4.8,.10,4.5)
    for step,depth in enumerate((1.05,.75,.45)):
        mesh.box("stone",.20,.15+step*.10,1.65-(1.05-depth)/2,3.42,.10,depth)
    mesh.box("stone",.20,.26,.90,3.42,.16,.47)
    for side in (-1,1):
        x=.2+side*1.65
        for z in (.86,-1.75):
            mesh.box("entrance-post",x,1.62,z,.27,2.84,.34)
        mesh.box("canopy-frame",x,3.09,-.43,.26,.25,3.06)
        mesh.box("rail-glass",x,1.66,-.45,.055,2.54,2.62)
        # 정면에서 보이는 에스컬레이터 손잡이와 유리 칸막이의 윗선.
        inner_x=.20+side*.94
        rail(mesh,(inner_x,1.23,.75),(inner_x,1.23,.10),.043,"charcoal")
        rail(mesh,(inner_x,1.23,.10),(inner_x,.52,-1.15),.043,"charcoal")
        mesh.face("rail-glass",[(inner_x,.35,.75),(inner_x,1.20,.75),
                                (inner_x,1.20,.10),(inner_x,.35,.10)])
        mesh.face("rail-glass",[(inner_x,.35,.10),(inner_x,1.20,.10),
                                (inner_x,.50,-1.15),(inner_x,.35,-1.15)])
    mesh.box("canopy-frame",.20,3.13,-.43,3.66,.19,3.11)
    mesh.box("charcoal",.20,3.03,1.10,3.36,.10,.08)
    for x in (-.92,.02,.94):
        mesh.box("light",x,3.018,.76,.13,.03,.19)
    title_panel(mesh,images,font,"2",.36,.50,(.2,2.71,.79),"#292726",foreground="#ebc052")
    mesh.box("charcoal",-1.91,1.85,1.14,.29,3.50,.27)
    face=Image.new("RGB",(144,960),"#373435")
    drawing=ImageDraw.Draw(face)
    drawing.rectangle((10,18,134,106),fill="#f0c448")
    drawing.text((72,166),"2",font=ImageFont.truetype(font,110),anchor="mm",fill="#f0c448")
    for i,char in enumerate("북한산우이"):
        drawing.text((72,292+i*95),char,font=ImageFont.truetype(font,82),anchor="mm",fill="#f2efdd")
    sign_texture(mesh,images,"ui-exit-pylon",face)
    mesh.face("ui-exit-pylon",[(-2.055,.10,1.278),(-1.765,.10,1.278),
                               (-1.765,3.60,1.278),(-2.055,3.60,1.278)],[(0,1),(1,1),(1,0),(0,0)])


def hwagye_exit_two(mesh, images, font):
    mesh.material("door-metal","84878a")
    mesh.material("door-glass","718986")
    pane=mesh.colors["door-glass"]
    pane["alphaMode"]="BLEND"
    pane["pbrMetallicRoughness"]["baseColorFactor"][3]=.44
    mesh.material("transom","adc0bd")
    mesh.box("stone",0,.035,-.15,4.65,.07,2.0)
    mesh.box("ceiling",0,1.35,-1.08,4.46,2.6,.08)
    mesh.box("tactile",0,.076,.61,2.42,.013,.27)
    mesh.box("tactile",0,.079,-.55,.28,.013,1.02)
    # 세 짝의 문을 독립된 프레임과 반투명 면으로 만든다.
    for i,x in enumerate((-.92,0,.92)):
        mesh.box("door-glass",x,1.23,.13,.84,2.29,.035)
        for edge in (-.44,.44):
            mesh.box("door-metal",x+edge,1.23,.14,.053,2.32,.10)
        for y in (.115,2.36):
            mesh.box("door-metal",x,y,.14,.92,.09,.10)
        hx=x+(.29 if i!=2 else -.29)
        rail(mesh,(hx,1.02,.27),(hx,1.41,.27),.019)
        for y in (1.02,1.41):
            rail(mesh,(hx,y,.16),(hx,y,.27),.018)
    for side in (-1,1):
        x=1.81*side
        mesh.box("transom",x,1.48,.05,.85,2.80,.08)
        for y in (.12,.56,1.12,1.69,2.28,2.89):
            mesh.box("door-metal",x,y,.12,.88,.044,.07)
    for x in (-1.68,-.56,.56,1.68):
        mesh.box("transom",x,3.13,.04,1.095,.43,.08)
    mesh.box("door-metal",0,3.48,.01,4.5,.23,.20)
    sign=Image.new("RGB",(1080,180),"#49474a")
    draw=ImageDraw.Draw(sign)
    draw.ellipse((70,51,148,129),fill="#a5c35f")
    for x in (93,109):draw.line((x,107,x+15,73),fill="white",width=9)
    for label,x,y,size,color in [("화계",464,98,82,"white"),("Hwagye",672,83,42,"white"),("2",961,87,73,"#e9bf4f")]:
        draw.text((x,y),label,font=ImageFont.truetype(font,size),anchor="mm",fill=color)
    sign_texture(mesh,images,"hwagye-nameboard",sign)
    mesh.box("charcoal",0,2.64,.14,2.8,.48,.12)
    mesh.face("hwagye-nameboard",[(-1.4,2.40,.205),(1.4,2.40,.205),(1.4,2.88,.205),(-1.4,2.88,.205)],[(0,1),(1,1),(1,0),(0,0)])
    for x in (1.60,1.96):
        mesh.box("charcoal",x,1.62,.145,.31,.40,.04)
        mesh.box("white",x,1.62,.17,.28,.375,.012)


def ungilsan_exit_two(mesh, images, font):
    mesh.material("porch-cladding", "d9dcdc")
    mesh.material("panel-joint", "959ca1")
    mesh.material("plaza-tile", "b9b7ae")
    # way/1156295066 돌출부 네 모서리. 2번 출구 점을 기준으로 남서향 정면에 투영한 미터 좌표다.
    outline=[(-1.19,0),(3.31,0),(2.85,-11.24),(-2.93,-12.02)]
    cx=(outline[0][0]+outline[1][0])/2
    def layer(y):
        return [(x,y,z) for x,z in outline]
    mesh.face("plaza-tile",layer(.07))
    mesh.box("plaza-tile",cx,.035,1.08,5.25,.07,2.16)
    for x in (-2,-1,0,1,2):
        mesh.box("paving-joint",cx+x,.073,1.08,.016,.008,2.16)
    for z in (.55,1.35,2.15):
        mesh.box("paving-joint",cx,.073,z,5.25,.008,.016)
    mesh.box("tactile",cx+.31,.079,1.08,.27,.013,2.16)
    mesh.face("tactile",[(cx+.175,.084,0),(cx+.445,.084,0),(.435,.084,-11.59),(.165,.084,-11.63)])

    # 두 기둥 사이를 비우고, 차양 앞단과 표지판을 별도 부재로 둔다.
    for x in (cx-1.67,cx+1.67):
        mesh.cylinder("charcoal",x,-.25,.07,.15,.266,.266)
        mesh.cylinder("porch-cladding",x,-.25,.15,2.89,.26,.26)
        for y in (.90,1.81,2.70):
            mesh.cylinder("panel-joint",x,-.25,y,y+.013,.262,.262)
    bottom,top=layer(2.87),layer(3.45)
    mesh.face("porch-cladding",bottom)
    mesh.face("metal",top)
    for i in range(4):
        j=(i+1)%4
        mesh.face("porch-cladding",[bottom[i],bottom[j],top[j],top[i]])
    mesh.box("metal",cx,3.14,.035,4.24,.44,.09)

    sign = Image.new("RGB",(1024,110),"#355c91")
    draw = ImageDraw.Draw(sign)
    draw.ellipse((31,24,92,85),outline="white",width=2)
    for label,x,y,size in [("K129",62,55,19),("운길산",283,55,67),("Ungilsan",511,58,30),
                            ("2",711,55,41),("출입구",829,52,37)]:
        draw.text((x,y),label,font=ImageFont.truetype(font,size),anchor="mm",fill="#f1f3f0")
    draw.rectangle((682,24,739,85),outline="white",width=2)
    sign_texture(mesh,images,"ungilsan-exit-sign",sign)
    mesh.face("ungilsan-exit-sign",[(cx-2.08,2.934,.083),(cx+2.08,2.934,.083),
                                    (cx+2.08,3.346,.083),(cx-2.08,3.346,.083)],[(0,1),(1,1),(1,0),(0,0)])


def unjeong_concourse_atm(mesh, images, font):
    mesh.material("green-case","147363")
    mesh.material("ivory-case","e8e5db")
    mesh.material("concourse-wall","b8b9b8")
    mesh.material("display","607e8d")
    mesh.box("stone", 0,.04,-.12,3.8,.08,2.4)
    mesh.box("tactile",0,.087,.78,3.8,.014,.2)
    for x in (-1.40,-.46,.48):
        for row in range(4):
            mesh.box("concourse-wall",x,.40+row*.65,-1.12,.927,.638,.10)
    mesh.box("metal",1.39,1.18,-1.12,.86,2.23,.12)
    mesh.box("glazing",1.39,1.18,-1.043,.75,2.12,.025)

    mesh.box("green-case",-.18,1.04,-.64,.90,1.92,.64)
    mesh.box("ivory-case",-.18,1.02,-.303,.80,1.85,.09)
    mesh.box("green-case",-.18,1.93,-.28,.88,.30,.19)
    title_panel(mesh,images,font,"하나은행",.79,.23,(-.18,1.93,-.179),"#156955",material="bank-lettering")
    mesh.box("metal",-.18,1.16,-.234,.64,.96,.12)
    mesh.box("charcoal",-.18,1.19,-.161,.55,.36,.035)
    mesh.box("display",-.18,1.20,-.139,.46,.25,.015)
    mesh.box("ivory-case",-.18,.43,-.15,.77,.67,.42)
    mesh.box("metal",-.18,.80,-.025,.74,.09,.45)
    mesh.box("charcoal",-.18,.849,-.018,.59,.015,.27)


def gyeongbokgung_gate(mesh, images, font):
    mesh.material("granite","d0cec1")
    mesh.material("stone-base","aaa99e")
    mesh.material("corridor-panel","7c8180")
    mesh.material("mosaic","b2aea2")
    mesh.material("mosaic-band","c4b79f")
    mesh.box("mosaic",0,.045,0,5.7,.09,4.65)
    for x in (-1.86,0,1.86):
        for z in (-1.48,0,1.48):
            for inner,outer in ((.27,.34),(.51,.60)):
                for i in range(28):
                    a,b=math.tau*i/28,math.tau*(i+1)/28
                    mesh.face("mosaic-band",[(x+r*math.cos(t),.096,z+r*math.sin(t))
                                           for r,t in ((inner,a),(outer,a),(outer,b),(inner,b))])
    mesh.box("tactile",1.96,.105,0,.27,.018,4.65)
    for side in (-1,1):
        mesh.box("stone-base",side*1.265,.278,0,.78,.375,.82)
        for row in range(5):
            mesh.box("corridor-panel",side*2.83,.38+row*.57,-.24,.09,.555,4.16)
        mesh.box("corridor-panel",side*2.02,1.52,-2.34,1.51,2.86,.10)
    for step in range(5):
        rise=(step+1)*.13
        mesh.box("dark-stone",0,.09+rise/2,-1.61-step*.20,2.48,rise,.205)
    mesh.box("ceiling",0,2.99,-2.22,5.56,.12,.58)
    mesh.box("light",0,2.92,-2.04,4.85,.022,.04)

    # 앞·뒷면 사이에 바깥 테두리와 개구부 안쪽 면을 연결해 관통하는 석문을 만든다.
    rng=np.random.default_rng(325)
    grains=rng.normal(0,7,(192,192,1))+np.array([207,206,198])
    sign_texture(mesh,images,"granite-grain",Image.fromarray(np.clip(grains,0,255).astype(np.uint8)))
    mesh.colors["granite-grain"].pop("extensions",None)
    sections=[((-1.52,.465),(-1.01,.465))]
    for side in (-1,1):
        for i in range(9):
            angle=math.pi-i*math.pi/16 if side<0 else math.pi/2-i*math.pi/16
            sections.append(((side*1.24+.28*math.cos(angle),2.68+.28*math.sin(angle)),
                             (side*.95+.06*math.cos(angle),2.40+.06*math.sin(angle))))
    sections.append(((1.52,.465),(1.01,.465)))
    for (outside,inside),(next_out,next_in) in zip(sections,sections[1:]):
        for z in (-.205,.205):
            edge=[outside,next_out,next_in,inside]
            uv=[((x+1.52)/3.04,(y-.465)/2.495) for x,y in edge]
            mesh.face("granite-grain",[(x,y,z) for x,y in edge],uv)
        for a,b in ((outside,next_out),(inside,next_in)):
            mesh.face("granite",[(a[0],a[1],-.205),(b[0],b[1],-.205),(b[0],b[1],.205),(a[0],a[1],.205)])
    letters=Image.new("RGBA",(720,196),(0,0,0,0))
    ImageDraw.Draw(letters).text((360,98),"門 老 不",font=ImageFont.truetype(font,142),anchor="mm",fill="#424541")
    sign_texture(mesh,images,"gate-inscription",letters)
    mesh.colors["gate-inscription"]["alphaMode"]="BLEND"
    mesh.face("gate-inscription",[(-.54,2.52,.21),(.54,2.52,.21),(.54,2.88,.21),(-.54,2.88,.21)],[(0,1),(1,1),(1,0),(0,0)])
    mesh.box("charcoal",-1.265,.67,.216,.39,.35,.020)


def jangam_tactile_strip(mesh, start, finish):
    mesh.box("tactile",0,.112,(start+finish)/2,.30,.024,finish-start)
    for x in (-.095,0,.095):
        mesh.box("tactile",x,.133,(start+finish)/2,.027,.018,finish-start)


def jangam_exit_passage(mesh, images, font):
    mesh.material("exit-steel","717b77")
    mesh.material("paver-bed","777976")
    mesh.material("roof-sheet","727c7e")
    mesh.box("paver-bed",0,.045,-1.4,3.16,.09,6.8)
    # 보도블록 줄눈과 색은 원본 사진의 화소를 쓰지 않고 다시 그린다.
    floor=Image.new("RGB",(480,960),"#71756d")
    draw=ImageDraw.Draw(floor)
    shades=("#a69e97","#9e9892","#ad9390","#938e83","#aaa298")
    for row in range(32):
        for col in range(-1,9):
            x=col*60+(row%2)*30
            draw.rectangle((x,row*30,x+58,row*30+28),fill=shades[(row*3+col*7+row//3)%len(shades)])
    sign_texture(mesh,images,"exit-pavers",floor)
    mesh.face("exit-pavers",[(-1.58,.094,2),(1.58,.094,2),(1.58,.094,-4.8),(-1.58,.094,-4.8)],
              [(0,1),(1,1),(1,0),(0,0)])
    jangam_tactile_strip(mesh,-4.8,2)
    mesh.box("roof-sheet",0,3.08,-1.40,3.36,.12,6.88)
    for side in (-1,1):
        x=side*1.50
        mesh.box("exit-steel",x,2.91,-1.4,.12,.20,6.8)
        for z in (-4.55,-2.48,-.41,1.66):
            mesh.box("exit-steel",x,1.49,z,.085,2.80,.10)
        for y in (.48,1.0):
            rail(mesh,(x,y,-4.72),(x,y,1.86),.032)
    for i in range(41):
        mesh.box("metal",-1.50,.64,-4.65+i*.16,.018,.69,.018)
    for z in (-4.55,-2.48,-.41,1.66):
        mesh.box("exit-steel",0,2.91,z,3.15,.14,.12)
    mesh.box("charcoal",0,2.56,1.40,2.48,.42,.09)
    board=Image.new("RGB",(1000,160),"#efb83f")
    draw=ImageDraw.Draw(board)
    draw.text((295,81),"나가는 곳",font=ImageFont.truetype(font,84),anchor="mm",fill="#272421")
    draw.text((551,78),"Exit",font=ImageFont.truetype(font,50),anchor="mm",fill="#272421")
    draw.rectangle((722,31,794,126),fill="#352d20")
    draw.text((758,78),"1",font=ImageFont.truetype(font,72),anchor="mm",fill="#f1bf4a")
    draw.text((896,77),"↑",font=ImageFont.truetype(font,95),anchor="mm",fill="#272421")
    sign_texture(mesh,images,"exit-one-sign",board)
    mesh.face("exit-one-sign",[(-1.21,2.37,1.45),(1.21,2.37,1.45),(1.21,2.75,1.45),(-1.21,2.75,1.45)],
              [(0,1),(1,1),(1,0),(0,0)])


def jangam_lift_passage(mesh, images, font):
    mesh.material("russet-deck","a8614e")
    mesh.material("red-frame","874e49")
    mesh.material("pale-roof","c1b8b1")
    mesh.box("russet-deck",0,.05,-1.65,2.95,.10,7.5)
    jangam_tactile_strip(mesh,-5.4,2.1)
    mesh.box("pale-roof",0,2.92,-1.65,3.05,.11,7.56)
    # 사진에서 바깥이 비쳐 보이는 푸른 망은 반투명 면으로 표현한다.
    weave=Image.new("RGBA",(192,128),(82,117,172,88))
    draw=ImageDraw.Draw(weave)
    for x in range(0,192,4):
        draw.line((x,0,x,128),fill=(68,101,156,194),width=1)
    for y in range(0,128,4):
        draw.line((0,y,192,y),fill=(78,112,170,175),width=1)
    sign_texture(mesh,images,"blue-mesh",weave)
    mesh.colors["blue-mesh"]["alphaMode"]="BLEND"
    for side in (-1,1):
        x=side*1.44
        mesh.face("blue-mesh",[(x,.12,-5.4),(x,2.55,-5.4),(x,2.55,2.1),(x,.12,2.1)],
                  [(0,1),(0,0),(4,0),(4,1)])
        for y in (.43,.98):
            rail(mesh,(x-side*.068,y,-5.37),(x-side*.068,y,2.06),.025,"metal")
        mesh.box("red-frame",x,2.76,-1.65,.074,.16,7.5)
        for z in (-5.3,-3.5,-1.7,.1,1.9):
            mesh.box("red-frame",x,1.44,z,.065,2.69,.075)
    for z in (-5.3,-3.5,-1.7,.1,1.9):
        mesh.box("red-frame",0,2.77,z,2.96,.10,.09)
    mesh.box("light",0,2.70,-2.4,.06,.035,4.8)
    for x in (-.66,.66):
        rail(mesh,(x,2.54,1.43),(x,2.82,1.43),.013,"charcoal")
    mesh.box("charcoal",0,2.40,1.43,1.86,.33,.076)
    board=Image.new("RGB",(940,160),"#37363a")
    draw=ImageDraw.Draw(board)
    for text,x,y,size in [("←",105,80,95),("엘리베이터",378,81,64),("Elevator",660,94,39)]:
        draw.text((x,y),text,font=ImageFont.truetype(font,size),anchor="mm",fill="#efefea")
    draw.rounded_rectangle((800,50,876,122),radius=6,outline="#efefea",width=4)
    draw.text((838,30),"↑↓",font=ImageFont.truetype(font,37),anchor="mm",fill="#efefea")
    for x in (824,850):
        draw.ellipse((x-5,63,x+5,73),fill="#efefea")
        draw.rounded_rectangle((x-6,78,x+6,106),radius=3,fill="#efefea")
    sign_texture(mesh,images,"lift-direction",board)
    mesh.face("lift-direction",[(-.9,2.26,1.471),(.9,2.26,1.471),(.9,2.54,1.471),(-.9,2.54,1.471)],
              [(0,1),(1,1),(1,0),(0,0)])


def kkachisan_platform_wayfinding(mesh, images, font):
    mesh.material("wall-tile", "d9cdbd")
    mesh.material("vault", "b6ad94")
    mesh.material("line-purple", "6245a4")
    mesh.material("line-green", "12a877")
    mesh.material("door-glass", "7a9393")
    mesh.material("guide-tile", "aca69b")
    mesh.box("stone", 0, -.07, -1.8, 5.6, .14, 8.4)
    for joint in range(-7, 4):
        mesh.box("paving-joint", 0, .001, joint*.80, 5.6, .002, .009)
    for joint in range(-3, 4):
        mesh.box("paving-joint", joint*.80, .001, -1.8, .009, .002, 8.4)
    # 왼쪽 벽을 두 구간으로 나누어 안내 화살표가 가리키는 통로를 연다.
    for start, end in [(-6.0, -1.5), (.1, 2.4)]:
        length = end - start
        z = (start + end) / 2
        mesh.box("wall-tile", -2.55, 1.55, z, .32, 3.1, length)
        for y, h, finish in [(.065, .13, "charcoal"), (2.07, .22, "line-purple"), (2.30, .12, "line-green")]:
            mesh.box(finish, -2.385, y, z, .025, h, length)
        for y in (.78, 1.4, 2.67):
            mesh.box("paving-joint", -2.38, y, z, .006, .012, length)
    for i in range(4):
        z = -4.95 + i * 2.1
        mesh.box("door-glass", 2.49, 1.20, z, .08, 2.30, 2.08)
        for dz in (-1.025, 0):
            mesh.box("metal", 2.44, 1.18, z + dz, .10, 2.36, .05)
        mesh.box("metal", 2.44, .16, z, .10, .18, 2.08)
        mesh.box("metal", 2.44, 2.33, z, .10, .09, 2.08)
        mesh.box("white", 2.46, 2.53, z, .17, .38, 2.10)
    mesh.box("timber", -2.12, .49, -4.20, .43, .09, 1.60)
    for z in (-4.80, -3.60):
        mesh.box("charcoal", -2.12, .24, z, .32, .48, .08)
    mesh.box("tactile", 2.08, .015, -1.8, .28, .03, 8.4)
    mesh.box("guide-tile", -.31, .016, -1.8, .28, .032, 8.4)
    for x in (-.40, -.31, -.22):
        mesh.box("stone", x, .036, -1.8, .026, .014, 8.4)
    mesh.box("tactile", -1.49, .041, -.66, 2.39, .03, .26)
    # 종단이 열린 완만한 곡면으로 사진 속 천장과 양옆 조명열을 표현한다.
    for i in range(10):
        x1 = -2.65 + i * .53
        x2 = x1 + .53
        y1, y2 = (3.57 - .072 * x * x for x in (x1, x2))
        mesh.face("vault", [(x1,y1,2.4),(x2,y2,2.4),(x2,y2,-6.),(x1,y1,-6.)])
    for x in (-2.23, 2.23):
        mesh.box("light", x, 3.18, -1.8, .10, .036, 8.4)
    for x in (-1.13, .13):
        rail(mesh, (x,2.83,-.68), (x,3.57-.072*x*x,-.68), .014, "charcoal")
    mesh.box("charcoal", -.50, 2.67, -.68, 1.76, .34, .076)
    panel = Image.new("RGB", (880, 165), "#35363b")
    draw = ImageDraw.Draw(panel)
    for label, x, y, size in [("←", 80, 77, 104), ("엘리베이터", 341, 79, 68), ("Elevator", 627, 92, 44)]:
        draw.text((x,y), label, font=ImageFont.truetype(font,size), anchor="mm", fill="#f5f4ef")
    draw.rounded_rectangle((773,55,838,132), radius=5, outline="#f5f4ef", width=5)
    draw.text((805,29), "↑↓", font=ImageFont.truetype(font,40), anchor="mm", fill="#f5f4ef")
    for x in (793,818):
        draw.ellipse((x-5,67,x+5,77), fill="#f5f4ef")
        draw.rounded_rectangle((x-6,80,x+6,111), radius=3, fill="#f5f4ef")
    sign_texture(mesh, images, "lift-panel", panel)
    mesh.face("lift-panel", [(-1.36,2.515,-.638),(.36,2.515,-.638),(.36,2.825,-.638),(-1.36,2.825,-.638)],
              [(0,1),(1,1),(1,0),(0,0)])


def daeseong_ri_entrance(mesh, images, font):
    mesh.material("front-glass", "526673")
    mesh.material("lift-steel", "a78a40")
    mesh.material("lift-glass", "879e9e")
    glass = mesh.colors["lift-glass"]
    glass["pbrMetallicRoughness"]["baseColorFactor"][3] = .33
    glass["alphaMode"] = "BLEND"

    mesh.box("stone", .5, .04, 4.25, 17.2, .08, 8.5)
    for x in range(-7, 9):
        mesh.box("paving-joint", x, .083, 6.85, .02, .006, 3.3)
    for z in (5.3, 6.4, 7.5):
        mesh.box("paving-joint", .5, .083, z, 17.2, .006, .02)
    mesh.box("tactile", 1.7, .093, 5.48, 9.0, .018, .28)
    mesh.box("tactile", 6.06, .093, 4.07, .28, .018, 2.82)
    for i in range(15):
        height = .08 + (i + 1) * .15
        z = 5.18 - i * .28
        mesh.box("dark-stone", -1, height/2, z, 9.50, height, .28)
        mesh.box("step-edge", -1, height+.003, z+.12, 9.48, .008, .025)
    mesh.box("dark-stone", -1, 1.165, .55, 9.5, 2.33, 1.10)
    for x in (-5.92, 3.92):
        for i in range(15):
            height = .74 + (i+1)*.15
            mesh.box("stone", x, height/2, 5.18-i*.28, .27, height, .28)
        rail(mesh, (x,.98,5.30), (x,3.22,1.12), .036)

    # 사진에서 확인한 지붕 곡선을 광장 쪽 정면에 맞춘다.
    def eave(x):
        return 9.55 - .020 * x*x
    for i in range(12):
        x = -8.4 + i * 1.4
        nx = x + 1.4
        h, nh = eave(x), eave(nx)
        mesh.face("front-glass", [(x,.10,0),(nx,.10,0),(nx,nh,0),(x,h,0)])
        mesh.box("metal", x, h/2, .03, .055, h, .085)
        mesh.face("metal", [(x,h,.24),(nx,nh,.24),(nx,nh+.34,.24),(x,h+.34,.24)])
        mesh.face("metal", [(x,h+.34,.24),(nx,nh+.34,.24),(nx,nh+.34,-.30),(x,h+.34,-.30)])
        rail(mesh, (x,h+.68,.23), (nx,nh+.68,.23), .065)
        if i%2 == 0:
            rail(mesh, (x,h+.32,.10), (x,h+.68,.23), .035)
    for y in (2.75,4.2,5.65,7.1):
        mesh.box("metal", 0, y, .035, 16.8, .055, .075)
    lettering = Image.new("RGBA", (1024, 288))
    draw = ImageDraw.Draw(lettering)
    for text, y, size in [("대성리역", 79, 148), ("Daeseong-ri Station   大成里驛", 229, 49)]:
        draw.text((512,y), text, font=ImageFont.truetype(font,size), anchor="mm",
                  fill="#e6e7e5", stroke_width=2, stroke_fill="#343c40")
    sign_texture(mesh,images,"facade-letters",lettering)
    mesh.colors["facade-letters"]["alphaMode"] = "BLEND"
    mesh.face("facade-letters", [(-3.5,7.47,.12),(3.5,7.47,.12),(3.5,9.43,.12),(-3.5,9.43,.12)],
              [(0,1),(1,1),(1,0),(0,0)])
    mesh.box("charcoal", -1, 3.39, .095, 4.2, 2.12, .13)
    for x in (-2.99,-1.99,-.99,.01,1.01):
        mesh.box("metal", x, 3.39, .18, .065, 2.12, .08)
    mesh.box("metal", -1, 4.77, .45, 4.8, .12, .9)
    title_panel(mesh,images,font,"P131  대성리   1 출입구",4.26,.46,(-1,4.49,.91),"#184b91","entrance-sign")

    # 오른쪽 승강기는 광장 바닥에서 바로 들어가는 유리 구조다.
    for x in (4.62,7.48):
        for z in (.26,2.65):
            mesh.box("lift-steel", x, 3.43, z, .095, 6.70, .095)
        mesh.box("lift-glass", x, 3.46, 1.45, .034, 6.65, 2.33)
    for y in (1.91,3.26,5.03,6.79):
        mesh.box("lift-steel", 6.05, y, 2.65, 2.96, .10, .105)
        for x in (4.62,7.48):
            mesh.box("lift-steel", x, y, 1.45, .105, .10, 2.49)
    mesh.box("lift-glass", 6.05, 4.41, 2.63, 2.78, 4.65, .032)
    mesh.box("lift-glass", 6.05, 6.83, 1.45, 2.98, .07, 2.54)
    for x in (5.05,7.05):
        mesh.box("metal", x, 3.34, .56, .055, 6.45, .065)
    for y in (2.00,4.15):
        mesh.box("metal", 6.05, y, 1.38, 1.93, .13, 1.42)
    mesh.box("glazing", 6.05, 3.07, .71, 1.90, 2.0, .08)
    mesh.box("charcoal", 6.05, 1.15, 2.66, 1.70, 2.14, .09)
    for x in (5.65,6.45):
        mesh.box("metal", x, 1.12, 2.72, .78, 2.06, .06)


def generate(font):
    styles={"concrete":"b5b6ae","stone":"a6aaa7","terracotta":"b6674e","white":"eeece2",
            "metal":"a5aba9","glazing":"506c70","charcoal":"333936","timber":"957657",
            "dark-stone":"686966","step-edge":"9b9a93","tactile":"d8ac48","ceiling":"707470",
            "light":"f7f3df","amber":"e49360","door-amber":"ce7950","bronze":"635747","forest":"4b5c48",
            "paving-joint":"898a83","grass":"728645"}
    shapes={"munjeong-sunken-plaza":munjeong,"city-hall-culture-entrance":city_hall,"sinmokdong-runner-foyer":sinmokdong,
            "gajeong-exit-two":gajeong,"seohaegucheong-piano":seohaegucheong,
            "unjeong-jungang-tourist-lobby":unjeong_jungang_lobby,"hoeryong-open-piano-stage":hoeryong_open_stage,
            "seongnam-gtx-platform":seongnam_platform,"hongik-line-two-platform":hongik_platform_board,
            "daegok-gtx-platform":daegok_gtx_platform,"gyeyang-shared-frontage":gyeyang_frontage,
            "imae-suin-bundang-platform":imae_suin_bundang_platform,"imae-gyeonggang-platform":imae_gyeonggang_platform,
            "unjeong-jungang-exit-two-sign":unjeong_exit_two_sign,"daegok-gtx-wall-sign":daegok_wall_sign,
            "gwanaksan-hiking-reception":gwanaksan_reception, "gimyujeong-hanok-entrance":gimyujeong_entrance,
            "bukhansan-ui-exit-two":bukhansan_ui_exit_two, "hwagye-exit-two":hwagye_exit_two,
            "ungilsan-exit-two-portico":ungilsan_exit_two, "unjeong-jungang-concourse-atm":unjeong_concourse_atm,
            "gyeongbokgung-bullomun":gyeongbokgung_gate,
            "jangam-temporary-exit-passage":jangam_exit_passage, "jangam-temporary-lift-passage":jangam_lift_passage,
            "kkachisan-platform-lift-wayfinding":kkachisan_platform_wayfinding,
            "daeseong-ri-plaza-entrance":daeseong_ri_entrance}
    for record in json.loads(RECORDS.read_text()):
        mesh=Mesh();images=[]
        for name,color in styles.items():mesh.material(name,color)
        mesh.colors["light"]["emissiveFactor"]=[.48,.46,.40]
        shapes[record["key"]](mesh,images,font)
        dest=ROOT/"public/station-models"/record["file"]
        dest.parent.mkdir(parents=True,exist_ok=True)
        credit = "3d-mapx geometry and lettering. Observation: " + record["source"]
        if record.get("photoSource"):
            credit += f" · {record['author']} · {record['dated']} · {record['photoSource']}"
        mesh.write(dest,images,title=record["label"],credit=credit)


if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--font",default="/System/Library/Fonts/AppleSDGothicNeo.ttc",help="표지 제작용 한글 글꼴 경로")
    generate(parser.parse_args().font)
