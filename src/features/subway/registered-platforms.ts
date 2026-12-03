import platformRaw from "./data/registered-platforms.json?raw";

interface PlatformRegister {
  levels:number[]; count:number; confirmedScreenRefs:string[]; allScreens:boolean; sources:number[];
}
export const registeredPlatforms: {asOf:string; stations:Record<string,PlatformRegister | undefined>} = JSON.parse(platformRaw);
export function platformLevelText(id: string) {
  return registeredPlatforms.stations[id]?.levels.map(level=>`${level<0 ? "지하" : "지상"} ${Math.abs(level)}층`).join(" · ");
}
