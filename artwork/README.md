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

## Chassis references

The silhouettes exaggerate selected details from 2026 cars so the teams are recognisable at garage scale. The models, badges and sponsors are original. See the [unpainted Baku profiles](previews/chassis.png), [finished cars](previews/liveries.png) and [driving camera comparison](previews/driving-cameras.png).

| Team | Reference | Design cues |
| --- | --- | --- |
| Crownwell | [Cadillac MAC-26](https://www.autosport.com/f1/news/cadillacs-f1-updates-show-improved-pace-but-hot-austrian-gp-will-be-the-litmus-test/10834318/) | Stepped engine fin and cooling slots across a broad deck |
| Hartmere | [Aston Martin AMR26](https://motorsport.tech/formula-1/whats-up-at-aston-martin-we-evaluate-the-new-honda-driven-amr26) | Compact intakes and a deep cut beneath the sidepods |
| Scuderia Vespardi | [Ferrari SF-26](https://www.gpblog.com/en/tech/f1-tech-whats-behind-the-new-ferrari-sf-26s-intriguing-design) | Rounded inlets, short shoulders and an overhanging fin |
| Eisenhardt | [Mercedes W17](https://www.formula1.com/en/latest/article/tech-analysis-have-mercedes-pioneered-a-left-field-solution-with-their-new.6fpytwTL29cap2mrQuAEdc) | Flat sidepod tops and a kink ahead of the rear wheels |
| Voltfox Racing | [Red Bull RB22](https://www.autosport.com/f1/news/the-intrigue-sparked-by-red-bulls-miami-sidepod-design/10818430/) | Recessed channels between raised shoulders |

The Baku outlines are stored as metre coordinates in `tools/build_cars.py`. The generator keeps the wheel pivots, suspension connections and moving rear flap compatible with the game. Change the fixed wing profiles independently of the three flap parts that `src/scene/RearWing.ts` animates.
