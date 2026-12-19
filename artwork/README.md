# Racers Go artwork

The original transparent PNGs are grouped by team. The garage uses the emblems in `public/images/teams/`, and the Blender exporter uses those same emblems and the WebP files in `tools/sponsors/`. Vite leaves this artwork directory out of the game build.

| Car | Team | Sidepods | Rear wing | Nose and engine cover |
| --- | --- | --- | --- | --- |
| Retro Force | Crownwell | Mavero | KLYT | Orsail |
| E-Modern | Hartmere | BRAMWICK | OXREN | Lunivo |
| Rosso Corsa | Scuderia Vespardi | VANTELLI | OCTARO | Zivola |
| Silver Arc | Eisenhardt | VECTRAIL | TQX | nuvvi |
| Blue Shift | Voltfox Racing | FIZZIQ | bitloft | KOVX |

- `teams/` contains the full team logos with lettering.
- `sponsors/` contains the three sponsor logos for each car. The folder name matches the team PNG filename.
- `previews/` contains the sponsor lineup, the first desktop and mobile garage layouts, and the finished liveries in the studio, garage and chase camera.

After updating the WebP artwork, follow the [vehicle rebuild instructions](../README.md#vehicle-and-circuit-art) to embed it in the five GLBs.
