# Pringle Bay

Open **Pringle Bay.html** directly in a browser with WebGL2 enabled. All assets are embedded. To run the source with Node 24, use `npm ci` followed by `npm run dev`.

## Four side streets

Enter [Vivian](Pringle%20Bay.html#vivian), [Susan](Pringle%20Bay.html#susan), [Jally](Pringle%20Bay.html#jally) or [Sidney Road](Pringle%20Bay.html#sidney). The [local comparison](Side%20Streets.html) shows 11 matched views. The [building inventory](SIDESTREETS_CORRIDOR_NOTES.md) records the 25 unique mapped footprints, visual estimates and coverage gap on Jally beyond Sidney.

## Hangklip Road

[Start at the approach to the watch booth](Pringle%20Bay.html#hangklip) or use [the local Street View comparison](Hangklip%20Road.html) to inspect ten matched angles from the R44 to James Avenue. The comparison uses the local reference cache. The standalone world runs independently. [Corridor notes](HANGKLIP_CORRIDOR_NOTES.md) list the building groups, evidence gaps and verification commands.

## Anne Road

[Start at Buffels Road](Pringle%20Bay.html#anne) or [open the eleven comparisons](Anne%20Road.html) and enter the world from a particular stretch. The loop returns to the first fork. See [the inventory](ANNE_CORRIDOR_NOTES.md) for mapped footprints and inferred frontages.

Run `node scripts/fetch_anne_streetview.mjs --trace` to regenerate the trace from the local GeoJSON. Omit `--trace` to populate the ignored local Street View cache with a configured Google Maps key. Run `npm run capture -- captures/anne anne` to refresh the eye-level renders. The packaged scene runs without credentials or an image cache.

## Buffels Road

[Enter the northern stretch of Buffels Road](Pringle%20Bay.html#buffels) near the fire station. [Compare ten eye-level views](Buffels%20Road.html) with the local March 2024 Street View cache or read [the frontage inventory](BUFFELS_CORRIDOR_NOTES.md). The updated section ends at the shared Anne Road node.

## Navigation limits and R44 backdrop

The original DEM and map extent remain fixed. Movement and presets stop at 500 m above sea level, the projected R44 centreline, and 50 horizontal metres offshore. The offshore limit follows the mean swash contour on the terrain triangles and samples exposed reef vertices at metre spacing. This keeps the limit stable through the wave cycle. Drag to look past the boundary.

Distant passes are procedural scenery. A depth-writing mesh continues the surveyed perimeter through a 265 m blend using the ground material. Only the backdrop extends beyond the map. It adds no collision surface or navigable roads. The Atlantic uses a single continuous grid with signed seabed depths on both headlands and a feathered R44 mask. Run `npm run capture -- captures/horizon horizon` to check the welded perimeter, mask and underwater slopes, the three portrait views and an overlapping four-direction sweep.

The 21 inland views and four approach views from March 2024 show a broad northern saddle and lighter rock cuttings to the east. Recreate the local reference cache with `node scripts/fetch_r44_mountains_sv.mjs` using a configured Street View key. Run `npm run capture -- captures/r44 r44` for the two ends, the inland panorama and the navigation checks.

## Touch controls

- **Tap** a point in the scene to glide a short distance toward it.
- **Double-tap** to fly continuously in that direction. Aim at the sky to climb or toward the ground to descend. Flight slows near the surface.
- **Drag** to look around or steer while flying. **Tap once** to stop.
- Tap **Viewpoints** to change cameras or adjust the sun. Selecting a preset stops flight and folds the panel away.

## Keyboard and mouse

- Drag on the landscape to look around. Use W and S for forward and reverse, A and D for sideways movement.
- E or Space climbs. Q or Shift descends. The wheel adjusts flight speed between 2 and 280 m/s.
- Use 1–4 for the bay, beach, village and ridge. Select the Viewpoints heading to collapse the controls.
- The sun begins at 12° elevation. Move the slider to change direct light, shadows, the sky and water reflections. The indirect environment map is prefiltered at the starting elevation.

## Geographic model

X increases east and Z south from the DEM centre. The geographic projection uses the bounds and dimensions in `public/terrain/terrain_meta.json`. The WGS84 GeoTIFF spans 5,213.68 × 4,437.15 m along the middle parallel and meridian. Its 204 × 144 sample centres are preserved on an 817 × 577 vertex grid by fourfold shape-preserving cubic interpolation. The peak reaches 439.16 m without vertical exaggeration.

Run `npm run terrain` with Python 3 and Pillow after replacing `assets/pringle_bay_dem.tif`, then `npm run build`. The generator checks every source elevation against the grayscale16 PNG in `public/terrain`. `getTerrainHeightAt(x,z)` interpolates bilinearly and clamps at the edges. `height(x,z)` applies a triangle correction for ground contact. The ocean shader estimates depth from shoreline distance. Fine features below the source resolution may be absent. Buildings and vegetation remain illustrative.

## Mountain relief

`src/terrain/land.ts` decodes both bytes of each 16-bit PNG sample directly into Float32. For exposed mountain slopes, `mountains.ts` filters the source centres with a separable Gaussian (σ 0.46 source cells) and evaluates a bicubic surface. Four subdivisions on each axis give approximately 1.60 × 1.93 m spacing in refined cells. Shared edge vertices join these cells to the original mesh. Sub-grid ridges and tilted beds are procedural interpretations of the sandstone. The original height grid remains the reference for water, static vegetation, roads and buildings.

Run `npm run capture -- captures/mountains mountains` to inspect [the bay](captures/mountains/bay.jpg), [upper cliffs](captures/mountains/cliff.jpg), [raking sunlight](captures/mountains/ridge.jpg) and [nearby sandstone](captures/mountains/detail.jpg). This checks the height sampler at the centre of every rendered terrain triangle and verifies static plant locations against the original DEM.

## Project

- `src/terrain` builds the signed coastal distances, height field and terrain tiles. The camera and building placement sample the same grid. Roads are split at DEM triangle boundaries. OSM structures use merged walls, roofs and foundation skirts with instanced windows. Detailed local shops supplement the supplied footprints where coverage is incomplete.
- `src/materials` and `src/shaders` set up the sky, PMREM environment, ground, shrubs, waves and mist.
- `src/village` generates roads, houses, street details, scrub and rock instances.
- `src/controls` handles presets, pointer input and flight. `src/postprocessing` handles bloom, ACES output, SMAA and adaptive render resolution.

## Residential density

The baseline layout has 682 homes on 1,137 estimated residential plots, leaving 455 open before street-specific updates. The supplied OSM file lacks parcel boundaries. Within the residential area, the model counts 343 existing footprints of at least 55 m² as homes, excluding mapped shops and the central commercial area. All original buildings remain in the scene. The 339 additional homes are illustrative and use the same construction and terrain placement as mapped houses.

`scripts/plots.py` samples both sides of named residential streets at roughly 26 m intervals. It checks road clearance, neighbouring buildings, access, rivers and slope before allocating sites, favouring less developed neighbourhoods. The resulting `src/village/residential.json` is bundled in the HTML. Python is only needed to regenerate or audit the layout.

- Run `python3 scripts/plots.py` with Pillow and Shapely 2.1+ to regenerate the plan, or add `--check` to verify it without writing.
- Run `python3 scripts/setbacks.py` to check the rendered footprints, eaves and porches against road edges and neighbouring structures.
- Run `npm run capture -- captures/housing housing` for [the village](captures/housing/village.jpg), [Hilton Circle](captures/housing/hilton.jpg), [William Avenue](captures/housing/william.jpg) and [Carla Road](captures/housing/carla.jpg).

## Zandra Road

Open the [numbered roof guide](Zandra%20Road.html) or [fly to Zandra Road](Pringle%20Bay.html#zandra). The street study adds eight assumed dwellings and two auxiliary roofs to a section with no houses in the baseline layout. The north bank and the wedge beside the eastern driveway remain open. No other street was rebalanced.

`src/village/zandra.ts` registers the supplied map image to the Diana Road junction and the end of OSM way 43165836 at about 0.198 m per pixel. The model interprets the aerial view as single-storey homes. Footprint areas, roof types, driveways and apparent property divisions are estimates. The separate wings are counted with their parent houses.

Run `npm run capture -- captures/zandra zandra` to refresh the guide views. The street plan is applied after the seeded infill so regenerating the baseline leaves it intact.

## Street name stones

Junctions come from the shared road nodes in the supplied GeoJSON. Each named street at a crossing has its own double-sided stone. The inscriptions follow the photographed WILLIAM example, omitting road types but keeping directional qualifiers. The R44 route number distinguishes Clarence Drive from Clarence Road. At an unlabelled side spur only the known street is marked. Service drives, trails and private tracks do not count as street junctions.

The display corrections in `src/village/streetStones.ts` follow [Google Maps](https://www.google.com/maps/@-34.349,18.833,16z). Two short streets with no matching Google route retain their local names. See [Overstrand's locality map for Henry Road](https://www.overstrand.gov.za/document/meetings-agendas-and-minutes/portfolio-committee/infrastructure-services/april-2023-4/13-item-13-p397-551-investment-infrastructure-portfolio-agenda-5-april-2023/?layout=file#page=152) and [the Pringle Bay street index for Duiker Road](https://geographic.org/streetview/south_africa/western_cape/pringle_bay.html). Placement is procedural and does not represent surveyed marker positions.

Run `npm run capture -- captures/markers markers` to reproduce the marker views and export the names, junctions and world coordinates to [junctions.json](captures/markers/junctions.json).

## Village study

[Compare seven street views](Village%20comparison.html) alongside the original PNG files in `captures/`. The links open the local 3D scene at each corresponding position. The standalone HTML embeds the procedural models and materials. The screenshots stay separate. [Design notes](DESIGN_NOTES.md) describe the architectural references. Roadside fences use approximate plot limits. Run `npm run capture -- captures village` to refresh the comparisons.

## Southern beach and reef

[Beach Road from above](captures/headland/beach-road.jpg) · [Reef at the waterline](captures/headland/reef-edge.jpg)

The shared Beach Road and False Bay Road node fixes the longitude of the transition. The model takes the first 0.32 m swash contour directly north as its shoreline anchor. A local interpolation softens the source DEM steps across the sandy arc, leaving the Susan Road footpath and village streets in place. The low-water ledges, kelp patches and small Pirate Rock cluster are procedural estimates from the satellite reference.

Run `npm run capture -- captures/headland headland` to reproduce both views. The check rejects stray open-beach boulders and exposed rock origins.

## Build and verify

Run `npm run build` for a type check, the Vite build in `dist` and a fresh **Pringle Bay.html**. Use `npm run preview` to serve the production build.

Run `npm run capture -- captures/shoreline shore` for ten fixed shoreline views. Compare the [waterline](captures/shoreline/waterline.jpg) with [retreating water](captures/shoreline/recede.jpg) to see the reflective film left behind after a wave. Check the [bay](captures/shoreline/bay.jpg) for repeated reflections, the [swell](captures/shoreline/swell.jpg) and [rocks](captures/shoreline/rocks.jpg) for foam detail, and the [sand](captures/shoreline/sand.jpg) for ripple scale. The other views show the [high-tide line](captures/shoreline/wrack.jpg), [tideline](captures/shoreline/tideline.jpg), [backlit ledge](captures/shoreline/ledge.jpg) and [strand](captures/shoreline/strand.jpg).

The checks compare ocean height samples with the coastal DEM and verify rock, pebble and kelp placement against the rendered terrain triangles. The kelp and pebbles use a seeded scatter around a nominal 1.04 m contour on the main beach. Open water beyond the last terrain triangle uses estimated depth. Spray, rock shapes and wave timing are procedural.

Run `npm run capture -- captures surfaces` to reproduce the [slope](captures/slope.jpg), [scrub](captures/scrub.jpg), [gravel](captures/gravel.jpg), [asphalt](captures/asphalt.jpg), [beach](captures/surf.jpg), [breakers](captures/breakers.jpg) and [coast](captures/coast.jpg) checks at a fixed wave time. Each view checks the roots of every loaded ground plant against the displaced terrain triangles and fails if any root is less than 12 cm below the surface. Raised planters have their own soil level and are excluded.

Run `npm run capture` after building to start a temporary Vite server and capture four viewpoints and a full top-down map in `captures`. The script uses Playwright Core with Chromium and SwiftShader. Set `CHROME_PATH` to a Chromium executable if the Playwright browser cache is empty. It checks the peak, HUD, sun setting, camera drag, speed indicator and offline WebGL2 initialization. A phone-sized Chromium session also tests taps, double-taps, steering, stopping and preset changes in portrait and landscape. Screenshots are single-stepped. They do not measure sustained GPU frame rate.

| 1 · Bay | 2 · Beach |
| --- | --- |
| ![Aerial view](captures/1.jpg) | ![Surf](captures/2.jpg) |
| **3 · Street** | **4 · Ridge** |
| ![Street view](captures/3.jpg) | ![Ridge](captures/4.jpg) |

## Data and credits

- Elevations come from the supplied GeoTIFF. The roads and building footprints come from the supplied `public/terrain/pringle_bay_osm.geojson` by [© OpenStreetMap contributors](https://www.openstreetmap.org/copyright) under ODbL.
- Poly Haven CC0 assets include [Kloppenheim 06 Pure Sky](https://polyhaven.com/a/kloppenheim_06_puresky), [Aerial Grass Rock](https://polyhaven.com/a/aerial_grass_rock), [Rock Face 03](https://polyhaven.com/a/rock_face_03), [Sandy Gravel](https://polyhaven.com/a/sandy_gravel) and [Gravelly Sand](https://polyhaven.com/a/gravelly_sand).
- Three.js is distributed under the MIT license, included in the offline HTML and the production build.
