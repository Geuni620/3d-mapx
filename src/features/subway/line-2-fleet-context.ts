import { createContext, useContext } from "react";
import { getScheduledFleet } from "./line-2-timetable";

export const Line2FleetContext = createContext(getScheduledFleet);
export const useLine2Fleet = () => useContext(Line2FleetContext);
