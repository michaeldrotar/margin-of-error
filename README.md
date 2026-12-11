# Margin of Error

A hand-drawn, notebook-themed trick platformer and level editor.

## Run locally

```sh
npm install
npm run dev -- --port 4173
```

Open [the standalone game](http://127.0.0.1:4173/?play=1) to play the bundled page with two concealed traps. Open [the level editor](http://127.0.0.1:4173/) to make or play-test your own page.

## Make a page

1. Choose **New page**, select a layer, and draw a floor. A continuous brush stroke makes one selectable group.
2. Place the **Ink blob** and **Door**. Use an additional layer for anything that should overlap terrain.
3. Draw a **Trigger** on a layer. In Selection, choose **Set destinations**, select an object or group, and drag it to its new position. Shift or Multi-select combines groups. Each destination is absolute; it does not change the starting arrangement.
4. Set movement speed and repeatability, finish the trigger, then **Play test**. The editor is unchanged by gameplay.
5. Return to editing or export a compressed `.moe` file. Open it to restore the layer order, groups, movement settings and exact destinations. Drafts also save locally on the device.

Set a **Page title** and an optional **Page note** to write a hint or taunt across the top of the level.

The **Layer view** controls are available in both editors. **Stack** shows the usual order, **Light table** overlays tinted transparent sheets, and **Solo** isolates the selected layer. Each layer lists its contents and shows a thumbnail. Viewing modes do not change the level or its export.

Use A/D or left/right to move, Space/W/up to jump, and R to retry. Escape returns to editing from a playtest. Touch and gamepad movement and jumping are also supported.

A death leaves a brief splat on the discarded sheet, then the next attempt starts on clean paper. Finishing the page stamps it and replays the attempts as translucent ghosts with moving traps and handwritten reactions. Multiple attempts are stapled together. Select **Replay** to watch the ending, **Try again** to restart the level, or **Skip** during the replay to see the finished page. Attempts stay in the current play session.

## Motion Studio

[Open Motion Studio](http://127.0.0.1:4173/?studio=1) to experiment with animation sequences. The classic editor and Studio keep independent local drafts.

- Draw a trigger and choose whether the **player**, a **moving object**, or **either** activates it.
- Add movements to the Animation pane. **On trigger** starts the sequence, **With previous** runs concurrently, and **After previous** waits for the preceding group of movements to finish.
- Click a movement row to edit its path visually. Later paths use preceding completed destinations as their starting arrangement.
- Use the **Chain reaction** example and play-test it to see a moving block activate another trigger that moves spikes, the door and a platform. The live motion log shows the activation order.

Studio exports format v2. Opening a classic file in Studio creates an upgraded copy; classic format v1 drafts and files remain supported by the classic editor. Studio files are not silently downgraded. Repeatable sequences can reactivate after their current sequence completes.

## Level format and architecture

[Foundation milestone and retained ideas](docs/foundation.html). The portable level schema and gzip envelope are implemented in [src/format.js](src/format.js). The authored model, simulation and renderer are separate modules. Neither game nor editor requires a backend for local use.

## Tests

```sh
npm test
npm run build
```

For browser-based authoring and gameplay tests, install the Chromium test browser and run Playwright. On macOS/Linux, use a project-local browser cache:

```sh
PLAYWRIGHT_BROWSERS_PATH=.pw-browsers npx playwright install chromium
PLAYWRIGHT_BROWSERS_PATH=.pw-browsers npm run test:e2e
```

The browser tests reuse the local development server on port 4173 when it is already running.

Handwritten lettering uses [Caveat](https://fontsource.org/fonts/caveat/about), distributed under the [SIL Open Font License](public/licenses/caveat.txt).
