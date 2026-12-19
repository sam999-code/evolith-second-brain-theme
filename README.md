# Evolith Second Brain Theme

Turn any Obsidian vault into a **living 3D glass brain**.

![Evolith Second Brain in Obsidian](screenshots/in-obsidian.jpg)

Every note sits on the surface of a real human cortex, every link is a glowing synapse, and each main part of your vault gets its own brain region. Slow-motion electricity travels between the regions, the whole scene beats with a calm heartbeat, and the background flies forward like time travel.

New here? Read the plain-language guide: **[How it works](docs/HOW-IT-WORKS.md)**.

## What you get

| Feature | What it does |
|---|---|
| Real brain anatomy | Notes are placed on a real cortex scan (gyri, sulci, both hemispheres), plus cerebellum and brainstem |
| Regions = vault structure | Top folders (or sub-folders, when one folder holds most of the vault) map to prefrontal, frontal/motor, somatosensory, parietal, occipital, temporal, cerebellum and brainstem. Root notes become the **Core hub** in the prefrontal cortex |
| Glass tissue | See-through cortex: you see notes and links deep inside and on the far side |
| Synapses | Your links, arched over the cortex, with fast sparks inside each region |
| Nerve pathways | Links between regions become glowing tracts with slow comets; a region lights up when one arrives |
| Heartbeat | Black + red neon background that beats (lub-dub, 40 BPM); the brain swells in sync, in its own colours |
| Time travel | ~750 slow-motion meteors fly out from behind the brain; they vanish behind it and reappear past its edge |
| Search & fly-to | Type a note name, pick it, the camera flies to it and lights it up with its links |
| Controls | Auto-rotate · Slow motion · Region labels · Lite mode · Reset view · Rebuild. Hover = name, click = open note |
| Smooth on any PC | Lite mode (fewer meteors, lower resolution); switches on automatically if the view stays slow |

![Glass brain](screenshots/glass-brain.png)
![Search and fly-to](screenshots/search-fly-to.png)

## Install

1. Copy the `plugin/` folder into your vault as `.obsidian/plugins/evolith-second-brain/` (it must contain `main.js`, `manifest.json`, `styles.css`).
2. In Obsidian: **Settings → Community plugins → Turn on community plugins** (exit Restricted mode), then enable **Evolith Second Brain**.
3. Click the brain icon in the left ribbon, or run the command **Open Evolith Second Brain**.

Optional glass UI for the rest of Obsidian: copy `snippet/evolith-glass.css` to `.obsidian/snippets/` and switch it on under **Settings → Appearance → CSS snippets**.

> If Obsidian ever reloads in Restricted mode, the brain disappears. Exit Restricted mode again and click the brain icon.

## Build from source

```bash
npm install          # three.js r128
npm run build        # bundles src/ + three.js into plugin/main.js
```

`src/brain.js` is the plugin, `src/brainmesh.js` is the cortex mesh. To regenerate the mesh: `python scripts/make_brainmesh.py` (needs `nilearn`, `nibabel`).

## Credits

- 3D engine: [three.js](https://threejs.org) r128 (MIT), with UnrealBloomPass and OrbitControls.
- Brain surface: FreeSurfer **fsaverage5** pial surface and sulcal depth, as bundled with [nilearn](https://nilearn.github.io). FreeSurfer data © Massachusetts General Hospital, under the [FreeSurfer license](https://surfer.nmr.mgh.harvard.edu/fswiki/FreeSurferSoftwareLicense).
- Design & idea: Salim Abo Jamra — part of the Evolith project.
