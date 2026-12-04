import type { Meta, StoryObj } from "@storybook/react-vite";
import MapView from "react-map-gl/maplibre";
import "maplibre-gl/dist/maplibre-gl.css";
import "../../index.css";
import "../subway/subway-map-theme.css";
import "../night-pulse/replay-dock.css";
import { SEOUL_TRANSIT_STYLES } from "../../app/map-style";
import { fixtureDestination, fixtureOrigin, fixtureRoute } from "./bus-ride-fixture";
import { compareAccessModes } from "./travel-route";
import { formatEndpoint } from "./travel-url";
import TravelTimeMode from "./travel-time-mode";
import type { BusLoadStatus } from "./bus-ride-display";

const origin = formatEndpoint({ kind: "point", coordinate: fixtureOrigin });
const destination = formatEndpoint({ kind: "point", coordinate: fixtureDestination });

function Preview({ busStatus }: { busStatus: BusLoadStatus }) {
  const compare: typeof compareAccessModes = (network, from, to) => {
    const choices = compareAccessModes(network, from, to);
    if (formatEndpoint(from) !== origin || formatEndpoint(to) !== destination) return choices;
    return choices.map(choice => choice.mode === "bus"
      ? { ...choice, route: busStatus === "ready" ? fixtureRoute : null } : choice);
  };
  return <div className="subway-map" data-map-theme="light" style={{ height: "100dvh" }}>
    <MapView mapStyle={SEOUL_TRANSIT_STYLES.light} initialViewState={{ longitude: 126.977, latitude: 37.574, zoom: 14 }}>
      <TravelTimeMode theme="light" settingsOpen={false} onClose={() => {}} compareModes={compare} busStatus={busStatus} />
    </MapView>
  </div>;
}

const meta = {
  title: "Travel/Bus ride fixture",
  component: Preview,
  beforeEach() {
    const url = new URL(location.href);
    url.searchParams.set("od", `${origin},${destination}`);
    url.searchParams.set("access", "bus");
    history.replaceState(null, "", url);
  },
} satisfies Meta<typeof Preview>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Ready: Story = { args: { busStatus: "ready" } };
export const Loading: Story = { args: { busStatus: "loading" } };
export const ErrorState: Story = { args: { busStatus: "error" } };
