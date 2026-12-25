import { useSyncExternalStore } from "react";

// 바닥 재질 시험이 바닥을 깔았는지와 다시 놓은 출입구를 역사 모형·출입구·열차 쪽에 알린다.
// 바닥이 실제 지면처럼 보이는 곳에서는 지표에 펼친 지하 절개 모형과 땅속 열차가 길 위에 놓인 것으로 읽힌다.
// 그리는 쪽이 이 상태를 보고 감춘다. 바닥 레이어가 없으면 상태도 없어 기존 화면 그대로다.

/** 바닥에 맞춰 다시 놓은 출입구. */
export interface GroundEntrance {
  /** 출입구 상자의 중심 경위도. */
  point: [number, number];
  /** 역 방위각을 따르던 계단 변(4.8m)이 놓일 방위각(도, 북에서 시계 방향). */
  bearing: number;
}

/** 바닥이 올라와 있는 동안의 상태. 바닥은 수도권 어디서나 깔리므로 자리를 따로 묻지 않는다. */
export interface GroundState {
  /** 다시 놓은 출입구. 열쇠는 시설의 OSM id다. 둘레 칸이 구워지는 대로 늘어난다. */
  entrances: ReadonlyMap<string, GroundEntrance>;
}

/** 바닥이 절반쯤 올라온 줌(나타나는 구간 14.8~15.6의 가운데). 이때부터 지하 구조물을 내린다. */
export const GROUND_SOLID_ZOOM = 15.2;

let current: GroundState | null = null;
const listeners = new Set<() => void>();

export function setGroundState(next: GroundState | null) {
  if (current === next) return;
  current = next;
  for (const listener of listeners) listener();
}

/** 매 프레임 그리는 쪽(열차)이 구독 없이 읽는다. */
export function getGroundState() {
  return current;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function useGroundState() {
  return useSyncExternalStore(subscribe, getGroundState);
}
