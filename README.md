# Margin of Error

A hand-drawn, notebook-themed trick platformer and level editor.

## Run locally

```sh
npm install
npm run dev -- --port 4173
```

Open [the standalone game](http://127.0.0.1:4173/?play=1) to play the bundled page with two concealed traps. Open [the level editor](http://127.0.0.1:4173/) to make or play-test your own page.

## Play and share offline

Run `npm run build:offline` and open [margin-of-error.html](dist-offline/margin-of-error.html) directly in a browser. You can send someone that one HTML file so they can play and edit maps offline.

In the editor, open **Copy / paste map** and choose **Copy this map**. Send the copied text to someone with the HTML file. They open **Copy / paste map**, paste it, select **Open map**, and choose **Play test**. **Open map** and **Open file** add the map as a new page and keep the current page as it was. Pasting a map code directly into the editor also opens the dialog. Open Motion Studio first for a Studio map.

The editor and code dialog show a live progress bar for the 1,900-character chat budget. The dialog also shows the paste limit for longer codes.

## Make a page

1. Open **Pages** and choose **Add page**. A new page starts with **Layer 1**. Switch between levels in **Pages** and open **Layers** to work on the current level. Each page has its own undo history while the editor is open. Right-click a page to rename or delete it. Deleting asks first and can't be undone. A neighboring page opens in its place, or a blank page if it was the only one.
2. Draw a floor, then place the **Ink blob** and **Door**. Use an additional layer for anything that should overlap terrain.
3. Draw a **Trigger**. Use the **Trigger tool (T)** and click a trigger, or double-click a trigger in **Layers** or on the canvas with **Select**. The active trigger is outlined in red, and selections are blue. A faded red outline previews new connections when you hover over an item or group. Drag it to set its destination. You can paint movable tiles in the shaded margin and drag their destinations onto the page.
4. Use **Connections** to set offsets and speed or to add and remove targets. With the Trigger tool, pick an item and use the arrow keys to nudge its destination. Set **Repeatable** to run the trigger on reentry. Click another trigger to switch. Click empty space or press **Esc** to return to **Select (V)**. Use **Play test** to try the page.
5. Return to editing or export the current page as a compressed `.moe` file or map code. The notebook saves its pages locally on the device.

Set a **Page title** and an optional **Page note** to write a hint or taunt across the top of the level.

### Select and organize

- Choose a brush or use **1–9** to draw. **0** selects the Buzzsaw and **C** selects Coin. The faded brush shows where the tile will go. **V** selects and **E** erases the top visible item in each cell per stroke. Use **Solo** to erase on one layer. **R** rotates spike and spring brushes or selected spike and spring tiles in quarter turns.
- Drag an item in Select to move it. Drag from empty space to draw a selection box. Use the arrow keys to move the selection one cell at a time. Hold **Shift** or **⌘/Ctrl** to add to the selection. **Alt/Option-click** cycles through items stacked in the same cell, and you can also pick them directly in **Layers**. Selected shapes show in blue above overlapping tiles in the current view.
- Each continuous stroke makes one group. Overlap matching tiles on the same layer to join their groups, or paint over a different type to replace that cell. A trigger stroke extends the first existing trigger it overlaps and keeps that trigger's settings, and any other triggers it overlaps join the same group. **G** groups selected items or ungroups a selected group into single cells. Each cell of an ungrouped trigger keeps that trigger's settings and movements. Groups can include different kinds of items on different layers. Select a group and press **Delete** to remove it.
- Press **⌘/Ctrl+A** to select every item on the active layer. In Select, clicking a layer row also selects its contents. Click an item row and **Shift-click** another on the same layer to add the rows between them. Shift-click across layers to add individual items, or **⌘/Ctrl-click** any row to add or remove it.
- Item rows show names like **Block 1** and **Block Group 1**, along with their cell counts. Each layer lists its newest items first. A trigger lists its connections underneath, newest first. Choose a connection to edit it. Press **F2** to rename a layer or item. Right-click a layer to rename, add, move or delete layers. Right-click an item row or an item on the paper to rename, group, rotate, copy, paste or delete it. Right-clicking an item in the selection keeps the whole selection. Drag layer rows or use the arrow buttons by the layer list to reorder them. While you drag, the list folds down to layer names so you can drop between layers or at either end.
- To move items to another layer, drag their row in **Layers** onto that layer, or right-click and choose **Bring to front**, **Bring forward**, **Send backward** or **Send to back**. Press **⌘/Ctrl+]** or **⌘/Ctrl+[** to move one layer up or down, and add **Shift** to move to the top or bottom. Dragging a selected row moves the whole selection, and the list folds down to layer names while you drag. Trigger links and names stay with the moved items. A selection that spans layers keeps its spacing between them. If another item already fills a destination cell, nothing moves. An error names that layer, and whatever is in the way shows in red on the page until your next click or key press.
- To move part of a floor, select the floor and press **G** to ungroup it. Box-select the tiles that should move and press **G** again to group them. With the Trigger tool, select the trigger and drag that group to its destination. Arrows show the path and faded tiles show where it lands.
- Use **⌘/Ctrl+C** and **⌘/Ctrl+V** or **Copy selection** and **Paste selection**. Copy a trigger and its target groups together to preserve their links in the pasted copy.

The **Layer view** controls are available in both editors. **Stack** shows the usual order, **Light table** overlays tinted transparent sheets, and **Solo** isolates the selected layer. Each layer lists its contents and shows a thumbnail. Viewing modes do not change the level or its export.

Use A/D or left/right to move, Space/W/up to jump, and R to retry. Escape returns to editing from a playtest. Touch and gamepad movement and jumping are also supported. Phones and tablets show the arrows at the bottom left of the level and **Jump** at the bottom right, and so does any other touch screen once you touch it. Pressing a movement key or a controller button hides them. On a phone, tablet or narrow window the play screen fits the display upright or sideways.

A death leaves a brief splat on the discarded sheet, then the next attempt starts on clean paper. Finishing the page stamps it and replays the attempts as translucent ghosts with moving traps and handwritten reactions. All ghosts appear at the start. The winning ghost moves first and finishes last, with the other ghosts starting up to 10 milliseconds apart. The replay skips still moments within each run. Multiple attempts are stapled together. Select **Replay** to watch the ending, **Try again** to restart the level, or **Skip** during the replay to see the finished page. Attempts stay in the current play session.

### Share a replay

Finish a level and choose **Share replay**. Copy its code or export a `.moe-replay` file. The replay includes the level, each attempt, and moving traps. A recipient can choose **Open replay** in the editor or standalone game, then paste the code and select **Watch replay** or choose **Open file**. **Close replay** returns to their own page or game. Both formats work in the offline HTML.

### Movement reference

A regular jump has a fixed arc. On flat ground it rises **1.14 cells** and travels **2.98 cells** at full run speed. The engine offers about **0.11 s** of coyote time and jump buffering. One-way platforms catch the player on descent and allow passage from below. Springs have solid bodies and bounce the player from the face they point toward. An upright spring launches the player **3.8 cells** above that face.

A **Small Spike** is half the height and width of a standard spike. A **Spike Line** packs three short teeth into one cell. A spike's flat base is solid. Point it downward to make the base walkable. The point and sloped sides are deadly. A **Buzzsaw** occupies one cell and is lethal around the entire blade.

The player's collision box is **0.72 × 0.76 cells**. Touch a coin to collect it. Collecting every coin unlocks the door, and each retry restores the coins. An unlocked door completes the page once it stops moving and at least 90% of the player's collision box is inside its cell. Triggers fire as soon as the box overlaps a marked cell. Studio object triggers use the same overlap rule with the moving tile.

## Motion Studio

[Open Motion Studio](http://127.0.0.1:4173/?studio=1) to experiment with animation sequences. The classic editor and Studio keep independent local drafts.

- Draw a trigger and choose whether the **player**, a **moving object**, or **either** activates it.
- Select a trigger to see the whole sequence on the paper. In **Trigger movements**, choose a movement to edit its targets. **On trigger** starts the sequence, **With previous** runs concurrently, and **After previous** waits for the preceding group of movements to finish.
- Click a movement row to edit its path visually. Later paths use preceding completed destinations as their starting arrangement.
- Use the **Chain reaction** example and play-test it to see a moving block activate another trigger that moves spikes, the door and a platform. The live motion log shows the activation order.

Studio uses level schema v2. Opening a classic map in Studio creates a v2 copy. The classic editor opens schema v1 maps. Repeatable sequences can reactivate after their current sequence completes.

## Level format and architecture

[Foundation milestone and retained ideas](docs/foundation.html). Exports and map codes use the versioned `MOE1` envelope with gzip-compressed tile runs and shared movement offsets. The portable level schema and envelope are implemented in [src/format.js](src/format.js). The authored model, simulation, and renderer are separate modules.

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
