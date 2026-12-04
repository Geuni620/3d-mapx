import { createContext } from "react";
import type { Matrix4, Scene } from "three";

// 개별 레이어는 모형의 로딩·애니메이션을 소유한다. 녹화 시 같은 프레임과 섀도맵에서 그리기 위한 참조만 공유한다.
export type ModelSources = Map<Scene, Matrix4>;
export const CinematicSources = createContext<ModelSources | undefined>(undefined);
