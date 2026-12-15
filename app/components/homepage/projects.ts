import type { Shot } from "./Gallery";
import type { DiscordMessage } from "./DiscordFeed";
import type { Feature, ProjectLink } from "./Project";

/** The screenshots and copy behind the homepage's project sections. */

export const PROGNOSTICATOR_SCREENSHOTS = [
  {
    src: "/prognosticator/04-now-playing.webp",
    label: "Mix",
    bg: "#1a1a2e",
    description: "Live deck state from the VirtualDJ plugin. The library filters to compatible Camelot keys and nearby BPMs for the selected deck.",
  },
  {
    src: "/prognosticator/02-playlist-browser.webp",
    label: "Library",
    bg: "#1a1a2e",
    description: "Playlists sync from the Spotify API. BPM and Camelot key are read from VirtualDJ's database.",
  },
  {
    src: "/prognosticator/03-song-detail.webp",
    label: "Song detail",
    bg: "#1a1a2e",
    description: "Per-track key, BPM, energy, tags and audio preview. The deck buttons send load commands over the plugin socket.",
  },
  {
    src: "/prognosticator/05-song-requests.webp",
    label: "Requests",
    bg: "#1a1a2e",
    description: "Takes a YouTube or Spotify link, or searches the Spotify API.",
  },
  {
    src: "/prognosticator/11-live-board.webp",
    label: "Live board",
    bg: "#1a1a2e",
    description: "Triggered effects are queued and start on the next downbeat. Auto mode picks them from the track's analyzed structure.",
  },
  {
    src: "/prognosticator/12-song-moments.webp",
    label: "Song moments",
    bg: "#1a1a2e",
    description: "Sections found by measuring low, high and full-band power in 100 ms frames. Detected drops can be confirmed, rejected or moved.",
  },
  {
    src: "/prognosticator/13-shows.webp",
    label: "Shows",
    bg: "#1a1a2e",
    description: "Shows are schema-validated JSON files that limit which colors, looks, cameras and effects the auto director can choose.",
  },
  {
    src: "/prognosticator/14-visualizers.webp",
    label: "Visualizers",
    bg: "#1a1a2e",
    description: "Scene controls go to the Godot engines over a WebSocket. Camera changes wait for the downbeat.",
  },
  {
    src: "/prognosticator/08-lights.webp",
    label: "Lights",
    bg: "#1a1a2e",
    description: "Rigs are pools of reusable actions, which resolve to DMX channel values for each fixture.",
  },
  {
    src: "/prognosticator/10-gear-setup.webp",
    label: "Gear",
    bg: "#1a1a2e",
    description: "DMX patch editor built on React Flow, with fixture profiles from the Open Fixture Library.",
  },
];

export const WAREHOUSE_SCENE = {
  title: "Warehouse",
  thumb: "/prognosticator/warehouse/thumb.webp",
  description:
    "A seeded generator builds rooms and halls ahead of the camera and frees them behind it. Light beams are ray-marched volumes with 14 samples per pixel, and up to 16 spotlights cast shadows at once.",
  tags: ["Godot 4", "GDScript", "Shaders", "Procedural generation", "DMX"],
  shots: [
    {
      src: "/prognosticator/warehouse/01-red-beams-wheel-megastructure.webp",
      video: "/prognosticator/warehouse/loop.mp4",
      label: "Red plaza",
      caption: "Beams, lasers and fog all sample one drifting 3D noise field in world space, so they share the same haze.",
      alt: "Red lasers and moving-head beams sweeping across a night plaza, with giant wheel and tower megastructures against a blue dusk.",
    },
    {
      src: "/prognosticator/warehouse/02-red-laser-sweep-gear-wall.webp",
      label: "Gear wall",
      caption: "Lasers are camera-facing ribbons, clipped to the room geometry and broken up by the haze noise.",
      alt: "A red laser fan from a truss tower sweeping across a colossal gear-covered wheel structure at dusk.",
    },
    {
      src: "/prognosticator/warehouse/03-colonnade-gear-dusk.webp",
      label: "Colonnade",
      caption: "Outdoor areas come from the same chunk generator, with their weather chosen by a hash of the seed.",
      alt: "A stone colonnade railing in front of a huge wheel and stepped tower, red lasers rising from a mast.",
    },
    {
      src: "/prognosticator/warehouse/04-red-beam-foreground.webp",
      label: "Beam",
      caption: "The beam shader intersects each view ray with the light cone and integrates scattering along it, so the camera can pass through a beam.",
      alt: "A thick red beam sweeping through haze across the frame, a giant wheel structure behind it.",
    },
    {
      src: "/prognosticator/warehouse/05-red-laser-burst-portal-tower.webp",
      label: "Portal tower",
      caption: "Lens flares scale with the angle between the fixture and the camera.",
      alt: "A red laser bursting from a pylon in front of a dark tower with a glowing oval portal.",
    },
    {
      src: "/prognosticator/warehouse/06-red-pars-crowd-wheels.webp",
      label: "Pars and crowd",
      caption: "Shadow maps go to the 16 highest-scoring spotlights. The crowd, room and fixtures all cast shadows.",
      alt: "Three red par cans lighting the crowd at left, a diagonal red laser and a portal tower behind.",
    },
  ] satisfies Shot[],
};

export const MAINSTAGE_SCENE = {
  title: "Main Stage",
  thumb: "/prognosticator/mainstage/thumb.webp",
  description:
    "A fixed stage modeled by a Blender Python script. It hangs 157 fixtures on 104 DMX slots and draws about 13,600 instanced crowd figures.",
  tags: ["Godot 4", "Blender", "Python", "DMX"],
  shots: [
    {
      src: "/prognosticator/mainstage/01.webp",
      video: "/prognosticator/mainstage/loop.mp4",
      label: "The crown",
      caption: "The wheel's rotation is driven by the beat clock, at one turn every 32 bars.",
      alt: "A huge toothed wheel glowing red inside a dark stepped gate, white spotlights along the stage and a crowd below.",
    },
    {
      src: "/prognosticator/mainstage/02.webp",
      label: "The wheel",
      caption: "The structure's inlaid lines take their color from the current DMX output.",
      alt: "Close view of a red-lit spoked wheel with beams crossing it and small lamps on the gate around it.",
    },
    {
      src: "/prognosticator/mainstage/03.webp",
      label: "DJ booth",
      caption: "LED walls render in the rig's current colors, with a live camera on the booth for the side screens.",
      alt: "A curved red-lit rim of the wheel above an LED wall and a row of white stage lights.",
    },
    {
      src: "/prognosticator/mainstage/04.webp",
      label: "Crowd",
      caption: "Crowd movement runs in a vertex shader, timed to the beat clock.",
      alt: "The wheel and stage from the crowd, beams fanning out from the deck in red.",
    },
    {
      src: "/prognosticator/mainstage/05.webp",
      label: "Low angle",
      caption: "16 moving-head slots and 8 laser slots, with extra fixtures sharing an address.",
      alt: "A low view of the stage with spotlights and laser lines under the toothed rim of the wheel.",
    },
  ] satisfies Shot[],
};

export const STADIUM_SCENE = {
  title: "Stadium",
  thumb: "/prognosticator/stadium/thumb.webp",
  description:
    "Washington-Grizzly Stadium in Missoula, built from USGS 3DEP elevation, USDA NAIP aerial imagery and OpenStreetMap outlines. A Python importer projects all three into one local frame in meters. Map data © OpenStreetMap contributors.",
  tags: ["Godot 4", "Python", "GIS data", "Blender", "DMX"],
  shots: [
    {
      src: "/prognosticator/stadium/01.webp",
      video: "/prognosticator/stadium/loop.mp4",
      label: "Stage",
      caption: "The rig uses the same DMX addresses as the other scenes, so existing lighting programs run here unchanged.",
      alt: "White beams and red laser fans crossing above a crowd in front of a red-lit festival stage.",
    },
    {
      src: "/prognosticator/stadium/02.webp",
      label: "Field",
      caption: "Elevation is stored as 16-bit values split across two 8-bit PNG channels and decoded in the terrain shader.",
      alt: "A festival stage at night seen from the crowd, red beams fanning out from the deck.",
    },
    {
      src: "/prognosticator/stadium/03.webp",
      label: "The M",
      caption: "The hillside M is placed from its OpenStreetMap outline. Its lasers mirror the stage's laser slots.",
      alt: "Red laser fans rising from the hillside letter M on a dark mountain under the stars.",
    },
    {
      src: "/prognosticator/stadium/04.webp",
      label: "The bowl",
      caption: "The sunken bowl is cut into the terrain with a mask shared by the height function and the terrain shader.",
      alt: "A wide night view across the stadium bowl with laser lines rising from the rim.",
    },
    {
      src: "/prognosticator/stadium/05.webp",
      label: "Down the field",
      caption: "Terrain is a 4 km grid at 2 m resolution inside a 40 km grid at 40 m resolution.",
      alt: "Red laser beams raking down a packed field toward a bright stage at the far end.",
    },
  ] satisfies Shot[],
};

export const CATTOWN_SCENE = {
  title: "Cat Town",
  thumb: "/prognosticator/cattown/thumb.webp",
  description:
    "A low-poly town with an autonomous cat and traffic. A post-process shader reduces the frame to a coarse grid and 5 bits per channel with ordered dithering. Models and textures are generated by Python scripts.",
  tags: ["Godot 4", "Shaders", "Blender", "Python", "DMX"],
  shots: [
    {
      src: "/prognosticator/cattown/01.webp",
      video: "/prognosticator/cattown/loop.mp4",
      label: "Night walk",
      caption: "Textures are generated in Python from noise and rules, then point-sampled.",
      alt: "A ginger low-poly cat walking past a laundromat and a lit vending machine at night.",
    },
    {
      src: "/prognosticator/cattown/02.webp",
      label: "Crosswalk",
      caption: "The bus and cars follow fixed loops and stop when the cat is in the road.",
      alt: "A ginger cat crossing a zebra crossing at night with red beams sweeping over the town.",
    },
    {
      src: "/prognosticator/cattown/03.webp",
      label: "Main street",
      caption: "One facade shader draws every building face, with windows and shopfronts set by layout data.",
      alt: "A cat walking along a shopfront under strings of coloured lights and dark apartment blocks.",
    },
    {
      src: "/prognosticator/cattown/04.webp",
      label: "Lasers",
      caption: "The same 104-slot DMX kit, placed along the cat's routes.",
      alt: "Red beams criss-crossing above a pixel-art town square with a Catnap Motel sign.",
    },
    {
      src: "/prognosticator/cattown/05.webp",
      label: "The court",
      caption: "The cat's autopilot can target the spot where the nearest moving-head beam hits the floor.",
      alt: "The cat seen from behind on cobblestones, watching a house and shop lit at night.",
    },
  ] satisfies Shot[],
};

export const CEILING_SCENE = {
  title: "Ceiling",
  thumb: "/prognosticator/ceiling/thumb.webp",
  description:
    "Made for a projector aimed at a ceiling. An off-axis camera frustum is computed from the viewer's position, so the opening has correct perspective from that spot.",
  tags: ["Godot 4", "Blender", "DMX"],
  shots: [
    {
      src: "/prognosticator/ceiling/01.webp",
      video: "/prognosticator/ceiling/loop.mp4",
      label: "Space",
      caption: "The opening sits exactly at the ceiling plane. Objects that pass through it cast shadows on the ceiling.",
      alt: "Looking up into a hatch in the ceiling at a starfield, a detailed saucer coming down through it.",
    },
    {
      src: "/prognosticator/ceiling/02.webp",
      label: "The pit",
      caption: "Viewer distance and offset are adjustable, and the frustum is recomputed every frame.",
      alt: "Looking up a ringed shaft at the night sky, two pale bats flying down toward the room.",
    },
    {
      src: "/prognosticator/ceiling/03.webp",
      label: "City",
      caption: "Each environment is a Blender model with its lamps mapped to DMX dimmer channels.",
      alt: "Looking straight up between lit skyscrapers at a small drone hovering in the gap.",
    },
    {
      src: "/prognosticator/ceiling/04.webp",
      label: "Cave",
      caption: "Crystal color comes from the DMX rig.",
      alt: "A cavern opening overhead with red crystals round its rim and bats flying out.",
    },
    {
      src: "/prognosticator/ceiling/05.webp",
      label: "Deep water",
      caption: "Each fish steers toward an offset from a moving leader and picks a new offset every 6 to 16 beats.",
      alt: "A glowing jellyfish drifting down out of a deep-water world, rays and fish above it.",
    },
    {
      src: "/prognosticator/ceiling/06.webp",
      label: "Forest",
      caption: "Fixtures are mounted on the trunks, and every beam ends at the edge of the opening.",
      alt: "An owl gliding down out of a forest clearing seen from below, red beams through the trees.",
    },
  ] satisfies Shot[],
};

export const N64_SCENE = {
  title: "Super Mario 64 and Mario Kart 64",
  short: "N64",
  thumb: "/prognosticator/sm64/thumb.webp",
  description:
    "The games' decompiled PC ports are compiled to libraries with their renderers removed. Each 30 Hz step returns triangles, textures, audio and game state through a GDExtension, and Godot renders them under the 104-slot DMX rig. No ROM is included.",
  tags: ["Godot 4", "GDExtension", "C", "C++", "DMX"],
  shots: [
    {
      src: "/prognosticator/sm64/01-jolly-roger-bay.webp",
      video: "/prognosticator/sm64/loop.mp4",
      label: "Jolly Roger Bay",
      caption: "Level geometry arrives in world space every frame, so DMX lights and scene cameras work on it directly.",
      alt: "Mario seen from behind running across Jolly Roger Bay's sandy ground, with a coin bank glowing at left, a pink star light and a vertical laser.",
    },
    {
      src: "/prognosticator/mk64/01-luigi-spotlight-sweep.webp",
      video: "/prognosticator/mk64/loop.mp4",
      label: "Luigi Raceway",
      caption: "The game's own CPU drivers race. A camera director outside the game cuts on downbeats.",
      alt: "Luigi Raceway at night, white spotlights sweeping down from a truss onto the track, a kart ahead.",
    },
    {
      src: "/prognosticator/sm64/04-castle-grounds-stars.webp",
      label: "Castle grounds",
      caption: "Power Star models act as par lights, each on its own DMX address.",
      alt: "Mario jumping on the castle lawn at night under floating pale stars, with a pink beam fan and a red floor spot.",
    },
    {
      src: "/prognosticator/mk64/05-turnpike-pink-flare.webp",
      label: "Toad's Turnpike",
      caption: "The library also reports active objects such as traffic, so lights can attach to them.",
      alt: "Toad's Turnpike at night, a bus and a truck ahead under an overhead gantry with pink light.",
    },
    {
      src: "/prognosticator/sm64/05-bay-laser-vista.webp",
      label: "Laser vista",
      caption: "The scene camera is independent of the game's camera and can film from any position.",
      alt: "A wide high view of the bay with blue laser lines fanning out, pink stars, coin banks, green pipes and a small Mario in the middle.",
    },
    {
      src: "/prognosticator/mk64/06-thwomps-castle.webp",
      label: "Bowser's Castle",
      caption: "Each of the game's 20 courses has its own lighting plot.",
      alt: "Two Thwomps hovering over a red and checkered floor in Bowser's Castle, lit amber, with a small kart below.",
    },
  ] satisfies Shot[],
};

export interface Scene {
  title: string;
  /** What the scene picker calls it, where the title is too long for a thumbnail. */
  short?: string;
  /** A 320 px still for the scene picker. */
  thumb: string;
  description: string;
  tags: string[];
  shots: Shot[];
}

/** The scenes the homepage's visualizer section shows, in order. */
export const SCENES: Scene[] = [WAREHOUSE_SCENE, MAINSTAGE_SCENE, STADIUM_SCENE, CATTOWN_SCENE, CEILING_SCENE, N64_SCENE];

export const TESTQ = {
  title: "testq",
  tagline: "A job queue daemon for Godot test and capture runs on one Windows PC.",
  description:
    "Test runs from many git worktrees compete for the same CPU and GPU. Each run script requests slots over local HTTP before it starts an engine. The daemon is a single Python file using only the standard library, with Bash and Node clients.",
  features: [
    { label: "Scheduling", text: "Shortest job first, using estimates from each job's run history. Waiting jobs gain priority with age." },
    { label: "Hang detection", text: "Jobs that stop making progress or pass their time limit are killed. Slots held by dead processes are reclaimed in about five seconds." },
    { label: "Live upgrades", text: "A new daemon process takes over the running jobs, the queue and the open listening socket from the old one." },
    { label: "Run history", text: "SQLite stores each run's duration, wait reasons and exit status, which feed the estimates and expose flaky tests." },
  ],
  tags: ["Python", "SQLite", "Win32", "Node", "Bash", "PowerShell"],
  repoUrl: "https://github.com/BigFancyBen/testq",
  image: {
    src: "/testq/page.webp",
    alt: "The testq status page: eight CPU slots and two GPU slots all in use, five running jobs across mfrs and prognosticator worktrees with progress bars, five queued jobs with estimated start times and what each is waiting for, and recent results including one marked killed: stalled",
    width: 1600,
    height: 1166,
  },
};

export const RADIANCE_SCREENSHOTS = [
  { src: "/radiance/lights.webp", label: "Smart light controls", bg: "#161616" },
  { src: "/radiance/games-idle.webp", label: "TV launcher", bg: "#161616" },
  { src: "/radiance/games-visualizer.webp", label: "Music visualizer", bg: "#161616" },
  { src: "/radiance/games-playing.webp", label: "Game touchpad", bg: "#161616" },
  { src: "/radiance/games-kodi.webp", label: "Kodi remote", bg: "#161616" },
  { src: "/radiance/tunes.webp", label: "Music queue", bg: "#161616" },
  { src: "/radiance/wifi.webp", label: "Guest Wi-Fi and gamepad", bg: "#161616" },
  { src: "/radiance/settings-system.webp", label: "System settings", bg: "#080808" },
  { src: "/radiance/settings-stats.webp", label: "System stats", bg: "#080808" },
];

export const SCRANDLE_SHOTS: Shot[] = [
  {
    src: "/scrandle/site-01-pick.webp",
    label: "Pick a plate",
    caption: "Each round shows two photos. The answer is whichever has the higher Glicko rating from Discord votes.",
    alt: "Scrandle round 1 of 10: two plates side by side, a breaded cutlet with sweet potato and a seared steak, with the question of which the channel rated higher",
  },
  {
    src: "/scrandle/site-02-reveal.webp",
    label: "The reveal",
    caption: "Ratings are fixed when the puzzle is generated, so every player gets the same answers.",
    alt: "After the pick, both plates show their channel ratings, 1429 and 1571, and the cook's name. The higher plate is outlined green and the page says Right, 142 points in it",
  },
  {
    src: "/scrandle/site-03-midgame.webp",
    label: "Midway through",
    caption: "Ten rounds per puzzle. Picks are stored in localStorage, so a reload resumes the game.",
    alt: "Round 6 of 10 revealed, with a progress strip of green and red squares along the top and a running score of 5 of 10",
  },
  {
    src: "/scrandle/site-04-score.webp",
    label: "Your score",
    caption: "The end screen lists all ten pairs and copies a text score for Discord.",
    alt: "End screen showing a 7 of 10 score, a Copy score button, and a list of all ten pairs with ratings and thumbnails",
  },
];

/** The cards Scranbot posts, in the order a week produces them. */
export const SCRANBOT_SHOTS: Shot[] = [
  {
    src: "/scranbot/01-matchup.webp",
    label: "Matchup",
    caption: "Votes arrive as Discord button interactions and stay hidden until the matchup closes.",
    alt: "Bot card with two numbered food photos side by side, a Detroit-style pizza and fried chicken with fries, each with its name underneath and the matchup number in the corner",
  },
  {
    src: "/scranbot/02-result.webp",
    label: "Result",
    caption: "Closing a matchup updates both ratings and posts the vote split.",
    alt: "Result card: the same two photos with vote shares of 67 and 33 percent, vote counts, and each cook's name, with the winner outlined in green and the loser dimmed",
  },
  {
    src: "/scranbot/03-ballot.webp",
    label: "Ranking",
    caption: "Ranking rounds put up to five photos on one card. Photos are cropped around a focal point found by the classifier.",
    alt: "Ranking card with five numbered food photos in a grid under the header Rank the plates",
  },
  {
    src: "/scranbot/04-ballot-result.webp",
    label: "Ranking result",
    caption: "The finishing order from all ballots, with each photo's rating change.",
    alt: "The five photos in finishing order, from 1st to 5th, each with its rating change and the number of ballots in the corner",
  },
  {
    src: "/scranbot/05-standings.webp",
    label: "Standings",
    caption: "Weekly standings by cook, with rank and rating changes since the previous week.",
    alt: "Chef standings card: a ranked table with places gained or lost, a NEW tag, the rating, and the rating change for each cook",
  },
];

/** The post Yut Hut opens every day with. */
export const YUT_POST: DiscordMessage = {
  id: "morning-post",
  timestamp: "10/04/2026 8:00 AM",
  embed: {
    color: "#c9a227",
    lines: [
      "**Act 1 · Week 3 · Day 17** in Lumbridge",
      "**Did you work out in the last 24 hours?**",
      "Yesterday: Bramble (verified by Odo), Odo, Tamsin. 3 of 6.",
      "Week so far: 4 in form, 1 with one to go.",
      "Quest: Rune Mysteries, supplies 2/3.",
      "🌿 Bryophyta ██████░░░░░░ 46%. Every check-in takes a swing.",
      "🎁 Today's spoils: Magpie impling jar (rare) is on the table for every full-value check-in.",
      "✅ Bramble, Odo · 😴 Marlowe · 3 still to answer",
    ],
  },
  buttons: ["💪 Yes", "😴 No, rest day", "Join the campaign", "📋 My to-do"],
};

/** The cards Yut Hut posts back. */
export const YUT_SHOTS: Shot[] = [
  {
    src: "/yut-hut/01-checkin-report.webp",
    label: "Check-in",
    caption: "One check-in simulates a combat session: kills, loot, XP and level-ups.",
    alt: "Old School RuneScape style progress card for a check-in: loot icons, XP gained in seven skills, two level-ups and the current Slayer task",
  },
  {
    src: "/yut-hut/03-spoils.webp",
    label: "Spoils",
    caption: "Reward containers use the game's published loot tables and item prices.",
    alt: "Card for a magpie impling jar opened from a check-in spoils pick, with a rare blue frame and the gems, rings and coins inside",
  },
  {
    src: "/yut-hut/04-clue-casket.webp",
    label: "Clue casket",
    caption: "Clue scroll rewards are added to the same session card.",
    alt: "Check-in card showing a clue casket, an antique lamp, a Robin hood hat unique and 21.3k coins alongside the session's drops and XP",
  },
  {
    src: "/yut-hut/02-level-up.webp",
    label: "Level-up",
    caption: "Levels use the game's exact XP table.",
    alt: "RuneScape level-up scroll reading Congratulations, Bramble! Your Slayer level is now 60.",
  },
  {
    src: "/yut-hut/05-character-sheet.webp",
    label: "Stats",
    caption: "Player stats read from D1 and rendered as a PNG by a Next.js route.",
    alt: "Stats sheet in the RuneScape skills-tab style for Bramble: nine skill levels with progress bars, total level 483, combat 78, Dragon tier frame, form dots and clue progress",
  },
  {
    src: "/yut-hut/07-gear.webp",
    label: "Gear",
    caption: "Equipment bonuses come from the OSRS Wiki and feed the combat formulas.",
    alt: "Gear card for Bramble showing ten worn slots from a Dragon mace to a Kurask head, 21 of 89 pieces collected, chasing an Abyssal whip",
  },
  {
    src: "/yut-hut/06-standings.webp",
    label: "Standings",
    caption: "Weekly standings, generated when the week closes on the Monday cron run.",
    alt: "Week 14 standings table for six players, ranked by combat level with armour tier, form weeks and units",
  },
];

export const MFRS = {
  kicker: "In development",
  title: "Middle Fork Rafting Simulator",
  tagline: "A multiplayer whitewater game in Godot 4.7 with a procedural river and host-authoritative netcode.",
  description:
    "One seeded data structure drives the terrain mesh, the water mesh and the current. Every peer builds the same river from the shared seed, so only moving objects are sent over the network.",
  features: [
    { label: "River model", text: "Current speed comes from continuity (Q = width × depth × velocity). The Froude number decides where rapids form, and the hydraulic jump equation sets wave height and spacing." },
    { label: "Boat physics", text: "Buoyancy and drag are sampled at eight points on the hull against the local water velocity. Paddle force is applied at each blade." },
    { label: "Netcode", text: "Clients send input at 30 Hz and receive transform snapshots at 20 Hz, extrapolating between them." },
    { label: "Host migration", text: "If the host disconnects, every peer runs the same election function on the replicated roster, and the new host resumes from its latest snapshot." },
    { label: "Testing", text: "A headless physics suite runs in eight parallel processes. Two-process tests check host and client sync, late joins and host migration." },
  ],
  tags: ["Godot 4.7", "GDScript", "Shaders", "ENet", "Steamworks", "Blender", "Python"],
  shots: [
    { src: "/mfrs/loop-poster.webp", video: "/mfrs/loop.mp4", label: "On the water", caption: "Hull probes sample the same water surface that is drawn, so the raft pitches over waves with no scripted motion.", alt: "Six otters paddling a raft through white water between two boulders, with a merit badge and a near-miss card on screen" },
    { src: "/mfrs/01-wave.webp", label: "Big water", caption: "Standing wave height and spacing are computed from water depth and current speed.", alt: "A raft launching off a standing wave with two otters thrown over the stern, an inner tube floating in the foreground" },
    { src: "/mfrs/02-cargo.webp", label: "Jobs", caption: "Cargo takes a share of the hull's collision damage. The tag shows remaining distance and cargo condition.", alt: "Six otters paddling a raft with a wedding cake aboard, a tag above reading take-out 450 m, wedding cake 69%" },
    { src: "/mfrs/03-takeout.webp", label: "The take-out", caption: "Jobs end at a take-out at a set distance down the generated river.", alt: "A raft with its cargo aboard coming in toward the take-out sign on a gravel beach, rubber ducks floating by" },
    { src: "/mfrs/04-trip-board.webp", label: "Trip board", caption: "Job selection, crew list and the join code for the session.", alt: "The trip board listing the day's jobs, the party of four, and a three-word trip code" },
    { src: "/mfrs/05-rope-rescue.webp", label: "Rope rescue", caption: "Ropes use Verlet integration with position constraints and are replicated at 20 Hz.", alt: "Two otters on a rock holding a rope out to a raft pinned in the current, a golden rubber duck floating past" },
    { src: "/mfrs/06-hats.webp", label: "The crew", caption: "Characters are defined as signed distance shapes in Python, then meshed and skinned through Blender.", alt: "Otters in life jackets paddling a raft wearing a wizard hat, top hat, traffic cone, viking helm and sombrero" },
    { src: "/mfrs/07-ledge-drop.webp", label: "Ledge drop", caption: "Thrown crew become eight-point Verlet ragdolls. Below a ledge, the flow field recirculates upstream.", alt: "A flipped raft in the pour below a ledge, its crew in the water around it and one otter on a rock holding a rope out to the boat" },
  ] satisfies Shot[],
};

export const OATHKEEP = {
  kicker: "Testing on Android",
  title: "Oathkeep",
  tagline: "An Android guild chat app with an asynchronous co-op RPG, built in Godot on a Cloudflare Workers backend.",
  description:
    "Combat is a pure function of the character, the enemies and a random seed. A replay stores only those inputs and a hash of the result, and any client can recompute the fight from them.",
  features: [
    { label: "Server authority", text: "The app predicts each action locally. A headless Godot process runs the same rules on the server, and the save is written to D1 with a compare-and-swap." },
    { label: "Deterministic math", text: "Power, exponential, log and trig functions are reimplemented with basic IEEE operations, because platform math libraries differ in the last bit." },
    { label: "Over-the-air patches", text: "The app downloads RSA-signed resource packs from R2, so script, art and data changes need no new APK." },
    { label: "Backend", text: "A Worker handles the API and scheduled jobs. D1 holds state, R2 holds media, and Durable Objects run live presence and the WebSocket link to the game server." },
  ],
  tags: ["Godot 4.7", "GDScript", "Android", "TypeScript", "Cloudflare Workers", "D1", "R2", "Durable Objects"],
  fights: [
    {
      src: "/oathkeep/01-unlit-hall.webp",
      video: "/oathkeep/unlit-hall.mp4",
      label: "The Unlit Hall",
      caption: "The fight is simulated first. This view plays back its event log.",
      alt: "A swarm of skeleton minions surrounds the Unlit Hall's boss on a purple stone arena, huge damage numbers bursting over them, until the Victory card appears.",
    },
    {
      src: "/oathkeep/02-court-of-bones.webp",
      video: "/oathkeep/court-of-bones.mp4",
      label: "Court of Bones",
      caption: "A minion build. Units are simulated in fixed 0.1 second ticks.",
      alt: "A crowd of skeleton minions overwhelms a caped, crowned boss in a torchlit arena, ending on a Victory card with no damage taken.",
    },
    {
      src: "/oathkeep/03-thunderclap-loop.webp",
      video: "/oathkeep/thunderclap-loop.mp4",
      label: "Thunderclap Loop",
      caption: "A trigger build, where one skill's hits cast another.",
      alt: "A lone hero chains spell blasts through three waves and a crowned boss in a torchlit arena, then a Victory card shows.",
    },
  ] satisfies Shot[],
  screens: [
    {
      src: "/oathkeep/town.webp",
      label: "Town",
      caption: "The town is the app's navigation: each building opens a feature.",
      alt: "A pixel-art town square with an observatory, bell tower, war room, dormitory and road gate around a campfire, and an I kept my oath seal at the bottom.",
    },
    {
      src: "/oathkeep/oath-kept.webp",
      label: "Oath kept",
      caption: "Rewards are rolled from a seed tied to the player and the event, so a retry returns the same result.",
      alt: "The Oath kept sheet listing Mettle, this week's oaths, Vigil, patrol yield, caskets waiting and the guild hearth bonus.",
    },
    {
      src: "/oathkeep/skills.webp",
      label: "Skills",
      caption: "Skill and support gems are data tables compiled into one set of combat stats, which also gives the DPS figures.",
      alt: "The Skills screen: Cinderbolt, Cleave, Raise Oathbones and Rimeburst, each with support gem sockets and a DPS figure.",
    },
    {
      src: "/oathkeep/constellation.webp",
      label: "Constellation",
      caption: "The passive tree's graph and layout are generated from a data table with six branches.",
      alt: "A radial star map with six branches named Iron, Blood, Shadow, Storm, Arcane and Command, and a glowing allocated path.",
    },
    {
      src: "/oathkeep/guild-chat.webp",
      label: "Guild chat",
      caption: "Guild channels with photo and video uploads stored in R2.",
      alt: "The #oaths channel: a guildmate's check-in reading bike commute counts, with a sunset photo and five boon buttons.",
    },
  ] satisfies Shot[],
};

/**
 * One paragraph per project. The homepage renders these and /llms.txt lists
 * them, so a crawler reads the same copy a visitor does.
 */
export const SUMMARIES = {
  prognosticator:
    "A desktop app that runs DMX lights, OBS and Godot visualizers from VirtualDJ's live beat data, with a searchable music library.",
  hobbitHouse:
    "A phone-first web app and Node service that control a Linux mini PC: game streaming, Kodi, Zigbee lights, Spotify and a TV music visualizer.",
  scrandle:
    "A photo-guessing web game. A Cloudflare Worker draws ten pairs twice a week and publishes them as a JSON file that the Next.js page reads.",
  scranbot:
    "A Discord bot on Cloudflare Workers that collects food photos from a channel, runs daily votes on them and keeps the ratings.",
  yutHut:
    "A Discord bot that converts workout check-ins into simulated Old School RuneScape combat sessions.",
  commander:
    "Tracks life, poison and commander damage for four players. State persists in localStorage, and the Screen Wake Lock API keeps the display on.",
  tutorHelper:
    "Imports an Archidekt decklist through a server route and filters it by mana cost and card type, using cached Scryfall card data.",
  tokenHelper:
    "Finds every token a deck can make from Scryfall's related-card data, removes duplicates and tracks them during play.",
  floatwise:
    "Loads hourly Open-Meteo forecasts for several locations in parallel, with live Yellowstone River flow from the USGS API and a Leaflet map of saved waypoints.",
  dotaRandomizer:
    "Two canvas wheels filled from the OpenDota API, with sound effects synthesized in Web Audio.",
  irlscape:
    "Old School RuneScape's interface composited over a live camera feed, with Twitch chat and Joy-Con input.",
  osrsProgress:
    "A Nitro API that builds Old School RuneScape progress reports as SVG and rasterizes them to PNG with resvg.",
};

/**
 * Titles, tags and links. The homepage renders these and the museum's details panel
 * (museum/projectDetails.ts) reads the same objects.
 */
export const PROGNOSTICATOR_CARD = {
  title: "Prognosticator",
  features: [
    { label: "Beat clock", text: "A C++ VirtualDJ plugin streams timestamped beat frames over TCP at about 40 Hz. Visualizers estimate the clock offset from the timestamps, which cut average beat lag from 7.7 ms to 0.7 ms in a simulated feed." },
    { label: "DMX output", text: "Art-Net, ENTTEC USB and virtual universes. All changes on a beat are batched into one frame per universe." },
    { label: "Audio analysis", text: "Band-power analysis labels each track's intro, builds, breakdowns and drops. A MAEST model tags genre through ONNX Runtime in a low-priority process." },
    { label: "App state", text: "The main process owns a Zustand store and syncs it to the React renderer over IPC. The library database is SQLite compiled to WebAssembly." },
    { label: "Agent access", text: "A local MCP server exposes the library, lights, mixer and OBS controls as tools." },
  ],
  tags: ["Electron", "React", "TypeScript", "C++", "Zustand", "SQLite", "ONNX Runtime", "Art-Net", "OBS WebSocket", "Tailwind"],
};

export const HOBBIT_HOUSE = {
  title: "hobbit.house",
  href: "https://github.com/BigFancyBen/hobbit-ccp",
  features: [
    { label: "Lights", text: "Zigbee2MQTT state is pushed to clients over server-sent events. Each snapshot has a revision number, so clients discard stale updates." },
    { label: "Phone gamepad", text: "A QR code opens a controller page that sends input over a WebSocket at about 60 Hz. A Python service exposes each phone as an Xbox 360 controller through Linux uinput." },
    { label: "TV visualizer", text: "Butterchurn renders in WebGL in a kiosk browser, using the system's audio output as its input." },
    { label: "Deployment", text: "Ansible configures the machine and deploys updates. Nginx, Mosquitto and Zigbee2MQTT run in Docker Compose." },
  ],
  tags: ["React", "TypeScript", "Node", "Python", "MQTT", "Docker", "Ansible", "Linux"],
};

export const VISUALIZER_SCENES = {
  title: "Visualizer scenes",
  tagline: "Native Godot scenes driven by the same DMX data as the physical lights.",
  description:
    "Each scene runs in its own engine process and sends frames to OBS over Spout.",
  features: [
    { label: "Shared DMX kit", text: "Fixtures render only what their DMX channels say. All scenes use the same 104 slots at fixed addresses, so one lighting program runs in any scene." },
    { label: "Shared beat clock", text: "Animation phase is computed from the absolute beat position, so it cannot drift or jump when a track loops." },
  ],
};

export const MFRS_LINKS = {
  river: { label: "Game page", href: "/river" },
};

export const TESTQ_LINK = { label: "Source on GitHub", href: TESTQ.repoUrl };

export const HOBBIT_HOUSE_LINK = { label: "Source on GitHub", href: HOBBIT_HOUSE.href };

export const SCRANDLE = {
  title: "Scrandle",
  href: "/scrandle/play",
  links: [
    { label: "Play this week's round", href: "/scrandle/play" },
    { label: "Build plan", href: "/scrandle" },
  ],
  features: [
    { label: "Pair selection", text: "No photo repeats within a puzzle, two photos by the same person are never paired, and ratings must differ by at least 15 points." },
    { label: "Delivery", text: "The puzzle is one JSON file in R2, revalidated every five minutes. Playing it makes no API or database calls." },
  ],
  tags: ["Next.js", "TypeScript", "Tailwind", "Cloudflare R2"],
};

export const SCRANBOT = {
  title: "Scranbot",
  features: [
    { label: "Ratings", text: "Glicko-1, which stores a rating deviation per photo. New photos move quickly and established ones stay stable." },
    { label: "Image classification", text: "Claude Haiku returns a category, a dish type and a bounding box for each photo. The box sets the crop on the cards." },
    { label: "Card rendering", text: "Next.js routes render the cards as PNGs behind HMAC-signed URLs, because the Workers free tier allows 10 ms of CPU per request." },
    { label: "Interactions", text: "Discord requests are verified with Ed25519. Votes are upserts, so changing a pick replaces the old one." },
  ],
  tags: ["Cloudflare Workers", "D1", "R2", "Claude API", "Discord API", "TypeScript"],
};

export const YUT_HUT = {
  title: "Yut Hut",
  features: [
    { label: "Game data", text: "A script converts monster stats, drop tables and gear bonuses from the OSRS Wiki into JSON used by the Worker." },
    { label: "Combat model", text: "Max hit, accuracy and XP follow the game's published formulas. Drops are rolled from a seeded generator, so a retried check-in returns the same loot." },
    { label: "Balance testing", text: "A test harness runs six simulated players through a year of play against a local D1 database and a mock Discord server." },
    { label: "Scheduling", text: "One hourly cron run handles the daily rollover, the morning post, reminders and the weekly reset." },
  ],
  tags: ["Cloudflare Workers", "D1", "R2", "Discord API", "Next.js", "TypeScript"],
  rulesLink: { label: "Read the rules", href: "/yut-hut" },
};

export const MTG_GROUP = {
  title: "Magic: The Gathering",
  tags: ["Next.js", "React", "Scryfall API"],
  apps: [
    { title: "MTG Commander Scorekeeper", description: SUMMARIES.commander, href: "/commander" },
    { title: "Magic Tutor Helper", description: SUMMARIES.tutorHelper, href: "/tutor-helper" },
    { title: "MTG Token Helper", description: SUMMARIES.tokenHelper, href: "/token-helper" },
  ],
};

export const FLOATWISE = {
  title: "FloatWise",
  href: "/floatwise",
  tags: ["Next.js", "Leaflet", "Open-Meteo", "USGS"],
};

export const DOTA_RANDOMIZER = {
  title: "Dota 2 Randomizer",
  href: "/dota-randomizer",
  tags: ["Next.js", "Canvas", "Web Audio", "OpenDota"],
};

export const IRLSCAPE = {
  title: "IRLScape",
  href: "https://www.youtube.com/watch?v=gCofVhR5HUQ",
};

/** The line under the name at the top of the homepage. */
export interface SmallProject {
  /** Anchor for /#id links. */
  id: string;
  title: string;
  description: string;
  href?: string;
  linkLabel?: string;
  tags: string[];
  image: { src: string; alt: string; width: number; height: number };
}

/** The projects that need a picture and a sentence, not a section. */
export const SMALL_PROJECTS: SmallProject[] = [
  {
    id: "commander",
    ...MTG_GROUP.apps[0],
    linkLabel: "Open the scorekeeper",
    tags: ["Next.js", "React", "Screen Wake Lock API"],
    image: {
      src: "/magic/commander.webp",
      alt: "The Commander scorekeeper: four players' life totals in a two-by-two grid, each with plus and minus buttons",
      width: 960,
      height: 720,
    },
  },
  {
    id: "tutor-helper",
    ...MTG_GROUP.apps[1],
    linkLabel: "Open Tutor Helper",
    tags: MTG_GROUP.tags,
    image: {
      src: "/magic/tutor-helper.webp",
      alt: "Tutor Helper filtered to four-mana creatures: nine of a deck's hundred cards, shown as card art",
      width: 960,
      height: 720,
    },
  },
  {
    id: "token-helper",
    ...MTG_GROUP.apps[2],
    linkLabel: "Open Token Helper",
    tags: MTG_GROUP.tags,
    image: {
      src: "/magic/token-helper.webp",
      alt: "Token Helper showing a deck's tokens as a grid of card art, with buttons to add counters and buff them all",
      width: 960,
      height: 720,
    },
  },
  {
    id: "floatwise",
    title: FLOATWISE.title,
    description: SUMMARIES.floatwise,
    href: FLOATWISE.href,
    linkLabel: "Open FloatWise",
    tags: FLOATWISE.tags,
    image: {
      src: "/floatwise/forecast.webp",
      alt: "FloatWise forecast table with hourly temperature, wind, and precipitation for eight Yellowstone River towns, plus the live river flow",
      width: 1280,
      height: 720,
    },
  },
  {
    id: "dota-randomizer",
    title: DOTA_RANDOMIZER.title,
    description: SUMMARIES.dotaRandomizer,
    href: DOTA_RANDOMIZER.href,
    linkLabel: "Spin the wheels",
    tags: DOTA_RANDOMIZER.tags,
    image: {
      src: "/dota-randomizer/wheels.webp",
      alt: "Dota 2 Randomizer showing the hero and item wheels with Phantom Lancer and Urn of Shadows selected",
      width: 1280,
      height: 720,
    },
  },
  {
    id: "irlscape",
    title: IRLSCAPE.title,
    description: SUMMARIES.irlscape,
    href: IRLSCAPE.href,
    linkLabel: "Watch on YouTube",
    tags: [],
    image: { src: "/irlscape/thumbnail.webp", alt: "IRLScape YouTube video thumbnail", width: 1280, height: 720 },
  },
  {
    id: "osrs-progress",
    title: "OSRS Progress Generator",
    description: SUMMARIES.osrsProgress,
    tags: ["Node", "Nitro", "SQLite", "resvg"],
    image: { src: "/osrsprogs/progresspic.webp", alt: "OSRS progress report", width: 330, height: 285 },
  },
];

/**
 * The homepage's project sections, top to bottom: the page's index is built from it, and the museum
 * hangs its exhibits in the same order (museum-lite/exhibits.ts).
 */
export const PROJECT_ORDER = ["mfrs", "prognosticator", "warehouse", "testq", "scrandle", "scranbot", "yut-hut", "hobbit-house", "more", "oathkeep"] as const;

export type SectionId = (typeof PROJECT_ORDER)[number];

/** What a project section says in words: its heading, and the text under its pictures. */
export interface SectionCopy {
  title: string;
  /** Where the project stands, when that is worth saying: "In development". */
  status?: string;
  /** One sentence: what it is. */
  lede: string;
  description?: string;
  features?: readonly Feature[];
  tags?: readonly string[];
  links?: readonly ProjectLink[];
}

/** The heading over the smaller projects (SMALL_PROJECTS), which have a card each and no section. */
export const SMALL_PROJECTS_TITLE = "Smaller projects";

/**
 * Every project section's words, by section id. This is the one place they are chosen: the homepage
 * renders each section from its entry (app/page.tsx), and the museum's details panel is built from
 * the same entry (museum/projectDetails.ts). A field left out here is on neither.
 */
export const SECTION_COPY: Record<Exclude<SectionId, "more">, SectionCopy> = {
  mfrs: { title: MFRS.title, status: MFRS.kicker, lede: MFRS.tagline, description: MFRS.description, features: MFRS.features, tags: MFRS.tags, links: [MFRS_LINKS.river] },
  prognosticator: { title: PROGNOSTICATOR_CARD.title, lede: SUMMARIES.prognosticator, features: PROGNOSTICATOR_CARD.features, tags: PROGNOSTICATOR_CARD.tags },
  /* The scenes keep the id the museum's exhibit links to: /#warehouse. */
  warehouse: { title: VISUALIZER_SCENES.title, lede: VISUALIZER_SCENES.tagline, description: VISUALIZER_SCENES.description, features: VISUALIZER_SCENES.features },
  testq: { title: TESTQ.title, lede: TESTQ.tagline, description: TESTQ.description, features: TESTQ.features, tags: TESTQ.tags, links: [TESTQ_LINK] },
  scrandle: { title: SCRANDLE.title, lede: SUMMARIES.scrandle, features: SCRANDLE.features, tags: SCRANDLE.tags, links: SCRANDLE.links },
  scranbot: { title: SCRANBOT.title, lede: SUMMARIES.scranbot, features: SCRANBOT.features, tags: SCRANBOT.tags },
  "yut-hut": { title: YUT_HUT.title, lede: SUMMARIES.yutHut, features: YUT_HUT.features, tags: YUT_HUT.tags, links: [YUT_HUT.rulesLink] },
  "hobbit-house": { title: HOBBIT_HOUSE.title, lede: SUMMARIES.hobbitHouse, features: HOBBIT_HOUSE.features, tags: HOBBIT_HOUSE.tags, links: [HOBBIT_HOUSE_LINK] },
  oathkeep: { title: OATHKEEP.title, status: OATHKEEP.kicker, lede: OATHKEEP.tagline, description: OATHKEEP.description, features: OATHKEEP.features, tags: OATHKEEP.tags },
};
