export function MapViewSheet({
  trains,
  toggleTrains,
  vehicles,
  toggleVehicles,
  plans,
  togglePlans,
  xray,
  toggleXray,
  christmas = false,
  toggleChristmas,
}: {
  trains: boolean;
  toggleTrains: () => void;
  vehicles: boolean;
  toggleVehicles: () => void;
  plans: boolean;
  togglePlans: () => void;
  xray: boolean;
  toggleXray: () => void;
  christmas?: boolean;
  toggleChristmas?: () => void;
}) {
  return (
    <div className="map-view-sheet">
      <section className="map-view-section" aria-label="지도 표시 레이어">
        <h3>지도 표시</h3>
        <button type="button" className="vehicle-toggle" aria-pressed={trains} onClick={toggleTrains}>
          열차 운행 <b>{trains ? "켜짐" : "꺼짐"}</b>
        </button>
        <button type="button" className="vehicle-toggle" aria-pressed={vehicles} onClick={toggleVehicles}>
          버스 운행 <b>{vehicles ? "켜짐" : "꺼짐"}</b>
        </button>
        <button type="button" className="vehicle-toggle" aria-pressed={plans} onClick={togglePlans}>
          장래 철도 계획선 <b>{plans ? "켜짐" : "꺼짐"}</b>
        </button>
        <button type="button" className="vehicle-toggle" aria-pressed={xray} onClick={toggleXray}>
          지하 X-ray <b>{xray ? "켜짐" : "꺼짐"}</b>
        </button>
        {toggleChristmas && (
          <button type="button" className="vehicle-toggle" aria-pressed={christmas} onClick={toggleChristmas}>
            크리스마스 열차 <b>{christmas ? "켜짐" : "꺼짐"}</b>
          </button>
        )}
      </section>
    </div>
  );
}
