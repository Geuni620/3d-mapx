export interface SubwayLayerVisibility {
  isRouteLayerVisible: boolean;
  isStationCircleLayerVisible: boolean;
  isTrainLayerVisible: boolean;
}

export function createInitialSubwayLayerVisibility(): SubwayLayerVisibility {
  return {
    isRouteLayerVisible: true,
    isStationCircleLayerVisible: true,
    isTrainLayerVisible: true,
  };
}
