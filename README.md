# 3d-mapx

English · [한국어](docs/readme-ko.md)

This started as a small side project to explore the buses and trains of the Seoul Capital Area in 3D. Follow a bus on its route, look beneath a subway interchange, or see how a planned railway could change your commute.

![Seoul’s bus and rail network on both sides of the Han River](docs/transit-motion/wide-day.webp)

| Beneath Dongdaemun History & Culture Park | A weekday morning commute in 2040 |
| --- | --- |
| ![Trains and tunnels on Lines 2, 4 and 5, with Line 2 at a recorded depth of 15.1 metres](docs/transit-motion/overview-night.webp) | ![The map estimates 30 minutes from Sanggye to Samseong via Line 4 and GTX-C in the 2040 scenario](docs/transit-motion/timeline-2040.webp) |

## Demo

See the map in motion, from buses and trains above ground to the tunnels below a transfer station.

<details>
<summary>Play the 32-second map walkthrough</summary>

![Recorded app walkthrough showing bus and train movements, a future commute and an underground train](docs/transit-motion/map-walkthrough.webp)

</details>

[Watch the original MP4](https://github.com/Geuni620/x-media/blob/main/2026-12/3d-mapx-viral.mp4) · [View from a Line 2 carriage crossing Dangsan Railway Bridge (27 seconds)](docs/dangsan-window/week-ending-v2/week-ending-v2.mp4)

## Cheat Sheet

The map controls are in Korean. These labels will help you find each view.

| To… | Use these controls |
| --- | --- |
| Follow a bus | Open **탐색** (Explore), turn on **버스·열차 운행**, zoom in and select a bus. Its route and stops appear for the selected direction. |
| Look inside an interchange | Open **탐색 → 지하 전체 보기** and choose **동대문역사문화공원** (Dongdaemun History & Culture Park) to see the tunnels for Lines 2, 4 and 5. Close the view to return to the surface. |
| Compare a commute | Open **소요시간**, select your origin and destination, then switch between 2026, 2030, 2035 and 2040. **계산 근거** explains the estimate for your route. |

## About Data

The map covers **24 rail lines and 800 station entries**, counting interchanges once per line. Rail movements use published timetables, with optional live station-level corrections on Line 2. Bus routes and stops come from Seoul and Gyeonggi public records. Moving bus positions are estimated from service intervals and average speeds. Streets and tracks use OpenStreetMap geometry. Future travel times depend on which planned lines open in each scenario.

The [data catalogue](docs/data-sources.md) lists the provider, edition, processing steps, terms of use and known gaps for each dataset. [Station coverage](docs/station-coverage-2026.md) lists available photos, official guides and platform records. Both documents are in Korean.

## How to Build

Use Node.js 22.13 or later and pnpm 11.9.0. From the project directory, install dependencies and start the development server.

```sh
pnpm install
pnpm dev
```

Open the local address printed in the terminal. Append `/?timeline=play` to replay the Sanggye–Samseong commute across the scenarios. The map and timetable replay work without an API key. Optional live corrections for Line 2 use a [Seoul Open Data API key](VISION.md#2호선-실시간-위치-연동).

To build the production bundle in `dist/` and preview it locally, run the following commands.

```sh
pnpm build
pnpm preview
```

## License

You are welcome to fork 3d-mapx and use its code to build your own maps, analyses or commercial services. The project's original application code and data processing scripts are available under the [MIT License](LICENSE). Include the copyright and license notices when you distribute copies or substantial portions of the code.

To build with the data, start with the [data catalogue](docs/data-sources.md). For example, you can reuse the [Line 2 station and track data](src/features/subway/data/osm-subway-line-2.json) under [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/) (© OpenStreetMap contributors). The adapted train exteriors use [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). Public agency datasets, station photos, photo-derived textures, other media and third-party libraries each retain their own terms.

[Train model credits](public/rolling-stock/credits.txt) · [Station photo credits](public/station-photos-2026/credits.txt) · [Station texture credits](public/station-surfaces-2026/credits.txt)
