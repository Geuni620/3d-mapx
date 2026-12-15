import { useEffect, useRef, useState, type CSSProperties, type UIEvent } from "react";
import { capitalStations } from "../subway/capital-network";
import { findMapEntries, type AtlasSelection } from "./map-search-data";
import { guideStations, photographedStations } from "../subway/station-photographs";
import { observationByStation } from "../subway/station-field-observations";
import { hasPhotographedFloor } from "../subway/station-facilities";
import { siteForStation } from "../subway/station-sites";

export type { AtlasSelection } from "./map-search-data";

const SCOPE_OPTIONS = [
  { id: "", label: "전체" },
  { id: "station", label: "역" },
  { id: "rail", label: "장래 철도" },
] as const;

const INITIAL_LIMIT = 30;
const PAGE_SIZE = 30;
const SCROLL_LOAD_THRESHOLD_PX = 80;

const photos = new Set([...photographedStations, ...observationByStation.keys()]);
const imageGroups = [
  { label: "실사 외관", ids: new Set(siteForStation.keys()) },
  { label: "실사 바닥", ids: new Set(capitalStations.filter(s => hasPhotographedFloor(s.id)).map(s => s.id)) },
  { label: "현장 사진", ids: photos },
  { label: "안내도만", ids: new Set([...guideStations].filter(id => !photos.has(id))) },
  { label: "이미지 미확보", ids: new Set(capitalStations.filter(s => !photos.has(s.id) && !guideStations.has(s.id)).map(s => s.id)) },
];
const badgeStyle = (color?: string) => (color ? ({ "--line-color": color } as CSSProperties) : undefined);

// 좌상단 철도 찾기 패널 안에서 역과 장래 철도 검색을 담당한다.
export default function MapSearch({ choose }: { choose: (selection: AtlasSelection) => void }) {
  const [query, setQuery] = useState("");
  const [group, setGroup] = useState("");
  const [imageGroup, setImageGroup] = useState("");
  const [limit, setLimit] = useState(INITIAL_LIMIT);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    input.current?.focus();
  }, []);

  const showResults = query.trim().length > 0 || group !== "";
  const filter = group === "station" ? imageGroups.find(f => f.label === imageGroup) : undefined;
  const results = findMapEntries(query, group, filter?.ids).filter(entry => entry.kind !== "operating");
  const visibleResults = showResults ? results.slice(0, limit) : [];
  const hasMore = showResults && results.length > limit;

  function resetList() {
    setLimit(INITIAL_LIMIT);
    if (list.current) list.current.scrollTop = 0;
  }

  function handleScroll(event: UIEvent<HTMLDivElement>) {
    if (!hasMore) return;
    const element = event.currentTarget;
    if (element.scrollTop + element.clientHeight >= element.scrollHeight - SCROLL_LOAD_THRESHOLD_PX) {
      setLimit(previous => previous + PAGE_SIZE);
    }
  }

  return (
    <div className="map-search-body">
      <div className="map-search-input-wrap">
        <svg className="map-search-icon" viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
          <circle cx="7" cy="7" r="4.8" fill="none" stroke="currentColor" strokeWidth="1.6" />
          <path d="M10.7 10.7 14 14" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
        </svg>
        <input
          ref={input}
          type="search"
          aria-label="지도 검색"
          placeholder="역·장래 철도 검색"
          value={query}
          onChange={e => {
            setQuery(e.target.value);
            resetList();
          }}
          onKeyDown={e => {
            if (e.key === "Enter" && !e.nativeEvent.isComposing && showResults && results[0]) {
              e.preventDefault();
              choose(results[0]);
            }
          }}
        />
        {query && (
          <button
            type="button"
            className="map-search-clear"
            aria-label="검색어 지우기"
            onClick={() => {
              setQuery("");
              resetList();
              input.current?.focus();
            }}
          >
            ×
          </button>
        )}
      </div>

      <div className="map-search-scope">
        <div className="map-search-chips" role="group" aria-label="검색 범위">
          {SCOPE_OPTIONS.map(option => (
            <button
              key={option.id || "all"}
              type="button"
              className="map-search-chip"
              aria-pressed={group === option.id}
              onClick={() => {
                setGroup(option.id);
                setImageGroup("");
                resetList();
              }}
            >
              {option.label}
            </button>
          ))}
        </div>
        {showResults && <small>{results.length.toLocaleString("ko-KR")}건</small>}
      </div>

      {group === "station" && (
        <div className="map-search-subchips" role="group" aria-label="2026년 이미지 범위">
          <button
            type="button"
            className="map-search-subchip"
            aria-pressed={imageGroup === ""}
            onClick={() => {
              setImageGroup("");
              resetList();
            }}
          >
            전체
          </button>
          {imageGroups.map(f => (
            <button
              key={f.label}
              type="button"
              className="map-search-subchip"
              aria-pressed={imageGroup === f.label}
              onClick={() => {
                setImageGroup(imageGroup === f.label ? "" : f.label);
                resetList();
              }}
            >
              {f.label} <span>{f.ids.size}</span>
            </button>
          ))}
        </div>
      )}

      {showResults ? (
        <div ref={list} className="map-search-results" onScroll={handleScroll}>
          {visibleResults.map(e => (
            <button key={e.kind + e.id} type="button" onClick={() => choose(e)}>
              <span>{e.name}</span>
              <span className="line-badge" data-kind={e.kind === "rail" ? "rail" : undefined} style={badgeStyle(e.color)}>
                {e.detail}
              </span>
            </button>
          ))}
          {!results.length && <p className="map-search-empty" role="status">검색 결과가 없습니다.</p>}
          {hasMore && (
            <button
              type="button"
              className="map-search-more"
              onClick={() => setLimit(previous => previous + PAGE_SIZE)}
            >
              더 보기 ({visibleResults.length.toLocaleString("ko-KR")} / {results.length.toLocaleString("ko-KR")})
            </button>
          )}
        </div>
      ) : (
        <p className="map-search-hint">예: 2호선 구의, GTX-C처럼 역·장래 철도를 검색해 보세요.</p>
      )}
    </div>
  );
}
