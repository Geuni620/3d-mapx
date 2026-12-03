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
            "unjeong-jungang-exit-two-sign":unjeong_exit_two_sign,"daegok-gtx-wall-sign":daegok_wall_sign}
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
