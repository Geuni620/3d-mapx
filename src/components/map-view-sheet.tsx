export function MapViewSheet({
  trains,
  toggleTrains,
  vehicles,
  toggleVehicles,
  plans,
  togglePlans,
  openXray,
  openOverview,
  overview,
}: {
  trains: boolean;
  toggleTrains: () => void;
  vehicles: boolean;
  toggleVehicles: () => void;
  plans: boolean;
  togglePlans: () => void;
  openXray: () => void;
  openOverview: () => void;
  overview: () => void;
}) {
  return (
    <div className="map-view-sheet">
      <section className="map-view-section" aria-label="지하 3D 보기">
        <h3>지하 3D</h3>
        <div className="map-view-cards">
          <button type="button" className="map-view-card" onClick={openXray}>
            <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true">
              <path d="M3 7.5 10 4l7 3.5-7 3.5-7-3.5Z" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
              <path d="M3 12.5 10 16l7-3.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            <strong>지하 엑스레이</strong>
            <span>터널·심도 단면</span>
          </button>
          <button type="button" className="map-view-card" onClick={openOverview}>
            <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true">
              <circle cx="5.5" cy="6" r="2" fill="none" stroke="currentColor" strokeWidth="1.5" />
              <circle cx="14.5" cy="14" r="2" fill="none" stroke="currentColor" strokeWidth="1.5" />
              <path d="M7.5 6h3.5a2 2 0 0 1 2 2v4M5.5 8v4a2 2 0 0 0 2 2h5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
            </svg>
            <strong>지하 전체 보기</strong>
            <span>1~8호선 지하망</span>
          </button>
        </div>
      </section>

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
      </section>

      <button type="button" className="map-view-reset" onClick={overview}>
        <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true">
          <path d="M2.5 6V2.5H6M13.5 6V2.5H10M2.5 10v3.5H6M13.5 10v3.5H10" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        <span>수도권 전체 지도</span>
      </button>
    </div>
  );
}
