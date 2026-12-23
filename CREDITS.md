# Credits

## Vehicle models — CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/)

All by **DanielZhabotinsky** on Sketchfab. Optimized for the web (textures resized to 1K WebP, meshopt compression); otherwise unchanged. Body paint is recolored at runtime.

| In game | Model | Source |
|---|---|---|
| Tow truck | "Lightbody '90 MD Tow Truck - Low poly model" | https://sketchfab.com/3d-models/lightbody-90-md-tow-truck-low-poly-model-5cba208001c64e8ea164f89e4dde91e7 |
| Police car | "Illinois '90 Police cruiser - Low poly model" | https://sketchfab.com/3d-models/illinois-90-police-cruiser-low-poly-model-dc81625478a744649b210c7f248b0b6a |
| Sedan | "Carter '98 - Low poly model" | https://sketchfab.com/3d-models/carter-98-low-poly-model-3af773617c7f481da2ba5d307412ce35 |
| Pickup | "Conquer '89 Pickup - Low poly model" | https://sketchfab.com/3d-models/conquer-89-pickup-low-poly-model-6c48c94be8974dc7a5932f697c0ba68f |
| SUV | "Urban '10 - Low poly model" | https://sketchfab.com/3d-models/urban-10-low-poly-model-2866efdfa943484391ef8313768e074d |
| Hatchback | "Compact '07 - Low poly model" | https://sketchfab.com/3d-models/compact-07-low-poly-model-25c6874d173a4f6ca63e150bbd505686 |
| Sports coupe | "Tiara GT '83 - Low poly model" | https://sketchfab.com/3d-models/tiara-gt-83-low-poly-model-8918b07a427443cd8d1b334d9ad213a5 |
| Van | "Shvan '92 - Low poly model" | https://sketchfab.com/3d-models/shvan-92-low-poly-model-09d718c9cf72401b8534d265a06a803f |

## Plane model — CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/)

| In game | Model | Author | Source |
|---|---|---|---|
| Castell Sojourner, the four-seat high-wing (`public/models/plane.glb`) | "Cessna172" | **KOG_THORNS** (@ioai25312) on Sketchfab | https://sketchfab.com/3d-models/cessna172-d1b15841c29c43d0862667300bad55a4 |

Modified for the game by `scripts/build-plane.mjs`: scaled to real size, most cockpit detail removed and the rest simplified, parts regrouped with hinge pivots, textures resized to 1K WebP, meshopt compression. Tail numbers are painted at runtime.

The other aircraft (and their paint schemes) are original models built in code (`src/planebuild.js`); no third-party assets.

## Textures, skies and props — CC0 (no attribution required, credited anyway)
- Poly Haven (https://polyhaven.com): textures `asphalt_02`, `concrete_pavement`, `sparse_grass`, `gravel_road`, `red_brick`, `weathered_plank_siding`; HDRIs `kloofendal_48d_partly_cloudy_puresky`, `qwantani_dusk_2_puresky`; models `street_lamp_02`, `covered_car`.
- ambientCG (https://ambientcg.com): `RoofingTiles009`.

## Characters — CC0
- Quaternius (https://quaternius.com): "Ultimate Modular Men" and "Ultimate Modular Women" packs (you, townspeople, debtors; walk/run/idle/wave/punch animations). Changed at load time: parts are mixed between characters, smoothed, merged and recoloured, and the pistol is dropped. Caps, glasses, the radio, keys, jacket lettering and idle poses are ours (`src/characters/`).

## Sounds (`public/sounds/`) — CC0 (no attribution required, credited anyway)

The long recordings are cut short (whole Ogg pages, not re-encoded); Freesound files are its Ogg preview copies.

| Files | Recording | By | Source |
|---|---|---|---|
| `truck_idle` | diesel truck idling outside | ibirdfilm | https://freesound.org/people/ibirdfilm/sounds/128160/ |
| `truck_drive` | diesel engine idle and gas | Iridiuss | https://freesound.org/people/Iridiuss/sounds/399773/ |
| `brake` | tyres squeaking | RutgerMuller | https://freesound.org/people/RutgerMuller/sounds/104026/ |
| `truck_door` | car door open and close | DCPoke | https://freesound.org/people/DCPoke/sounds/387982/ |
| `winch` | electric motor | kentspublicdomain | https://freesound.org/people/kentspublicdomain/sounds/476943/ |
| `chain` | metal chain | sethlind | https://freesound.org/people/sethlind/sounds/332838/ |
| `birds` | dawn chorus | squashy555 | https://freesound.org/people/squashy555/sounds/269244/ |
| `crickets` | late summer night | Sclolex | https://freesound.org/people/Sclolex/sounds/210540/ |
| `water` | water against a boat launch dock | richardemoore | https://freesound.org/people/richardemoore/sounds/260263/ |
| `phone_ring` | 1960s office phone | knufds | https://freesound.org/people/knufds/sounds/345805/ |
| `knock` | knocks on wood | sukondi | https://freesound.org/people/sukondi/sounds/553297/ |
| `siren` | police siren loop | vlammenos | https://freesound.org/people/vlammenos/sounds/52906/ |
| `owner_shout_m` | "ayy" | Sadiquecat | https://freesound.org/people/Sadiquecat/sounds/802501/ |
| `owner_shout_f` | "hey" | Roses1401 | https://freesound.org/people/Roses1401/sounds/432241/ |
| `tension` | orchestral suspense loop | awrmacd | https://freesound.org/people/awrmacd/sounds/387223/ |
| `boat_motor` | outboard, on board | kyles | https://freesound.org/people/kyles/sounds/637744/ |
| `plane_engine` | Cessna 172 start and idle | JLWSound | https://freesound.org/people/JLWSound/sounds/322321/ |
| `stall_horn` | buzzer | 77Pacer | https://freesound.org/people/77Pacer/sounds/425272/ |
| `hook_clunk`, `step_hard_*`, `step_grass_*`, `step_wood_*` | "Impact Sounds" | Kenney (https://kenney.nl) | https://github.com/Boyquotes/kenney-impact-sounds-for-godot |
| `tap` | "Interface Sounds" | Kenney (https://kenney.nl) | https://github.com/Calinou/kenney-interface-sounds |

## Libraries
- three.js — MIT License
- EZ-Tree by Daniel Greenheck (https://github.com/dgreenheck/ez-tree) — MIT License (procedural trees, bark and leaf textures)
