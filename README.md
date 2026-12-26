# Margin of Error

A hand-drawn, notebook-themed trick platformer and level editor.

## Run locally

```sh
npm install
npm run dev -- --port 4173
```

| Address | Opens |
| --- | --- |
| [`/`](http://127.0.0.1:4173/) | The homepage, which shows the game off and links to the map and the editor. |
| [`/play`](http://127.0.0.1:4173/play) | The level map, where you travel from one starter level to the next. |
| [`/play/baby-steps`](http://127.0.0.1:4173/play/baby-steps) | One starter level. Each has its own address. |
| [`/editor`](http://127.0.0.1:4173/editor) | The level editor, where you make and play-test your own pages. |
| [`/maps`](http://127.0.0.1:4173/maps) | The gallery of published maps. `/maps/<key>-<title>` plays one. |
| [`/lists`](http://127.0.0.1:4173/lists) | Everyone’s published lists of maps. `/lists?mine=1` shows your own, `/lists/<key>-<name>` opens one, and `/maps/<key>-<title>?list=<key>-<name>` plays a map as part of it. |
| `/players/<key>-<name>` | A player’s name, published maps and published lists. |
| `/editor/<key>-<title>` | A published map in the editor. It’s read-only, unless it’s your own. |
| [`/replays`](http://127.0.0.1:4173/replays) | Recent, starred, public and shared replays. `/replays/<id>` plays one that is kept online, and `/replays#<data>` plays the one that the link carries. |
| [`/privacy`](http://127.0.0.1:4173/privacy) | What gets counted, who keeps it and how to turn it off. |
| [`/admin`](http://127.0.0.1:4173/admin) | [Players, limits and blocking](#run-the-site), for the site’s owner only. |
| [`/editor?example=1`](http://127.0.0.1:4173/editor?example=1) | The editor with **Mind the margin**, a page that uses every kind of tile, alongside your own pages. |

[src/routes.js](src/routes.js) lists what each address opens and the links at the top of every page. In the game and the editor, those links move behind a **Menu** button when the window is narrower than 1600 pixels. [home.html](home.html) is the homepage, [play.html](play.html) is the level map, [maps.html](maps.html) is the gallery, [lists.html](lists.html) shows everyone’s lists, [list.html](list.html) is one list, [player.html](player.html) is a player’s page, [privacy.html](privacy.html) is the privacy page, and [index.html](index.html) is the game and the editor. The build writes an HTML file and a sitemap entry for each one, and [vercel.json](vercel.json) serves those files without the `.html`. `/?play=1`, `/?example=1` and `#replay=…` links open the matching address.

### Addresses with a key

The address of a map, list or player is a key and a readable name, such as `/maps/7WHD2XQ-mind-the-margin`. The server picks the key, which never changes, and only the key is used to look things up. The name follows the current title, list name or player name. If it is missing, out of date or wrong, the page still opens and the address bar changes to the current address. Keys are 7 characters long, leave out lookalikes and vowels, and work in capitals or lower case. Names keep only letters and digits from A to Z and 0 to 9, without accents, up to 40 characters. A name with none of those, such as `🐙`, leaves only the key.

A map has a key from when it is first published. `/maps/<id>` and `/editor/<id>`, with the page’s own 10-character ID, open the same map. `/players/<name>` opens whoever has that name. A player who was linked to by name before they had a key keeps that name in links after a rename, and nobody else can take it.

To add another kind of address, give its table an `addressKey` field and a `by_addressKey` index. [convex/addresses.js](convex/addresses.js) hands out and finds keys, and [src/addresses.js](src/addresses.js) makes and reads the addresses.

The pictures on the homepage are the game itself, playing a recorded replay. To change what they show, finish a level, choose **Share replay**, then **Export replay**, and save the file as [src/demo.moe-replay](src/demo.moe-replay). The close-ups in [src/home.js](src/home.js) name the attempt and the moment each one shows. With reduced motion turned on, the pictures hold still until you choose **Play the demo**.

## Accounts and publishing

Everything works without an account, and a guest's pages stay on their device. Every page of the site has the same links to the others and a **Sign in** button at the top, for Google or an email code. Signing in from the editor offers to move those pages to the account. Any that you leave are listed under **Only on this device** in **Pages**, where **Add to account** moves one at a time. Every change is kept on the device right away. It goes to the account within a minute, or sooner when you choose **Save**, leave the window or close it, and then shows up on every device that is signed in. If two devices change the same page before either one saves, both versions are kept as separate pages.

Pages are private until you publish them, which lists the page in the gallery at `/maps` and gives it a short link. **Share** shows what a page still needs before you can **Publish** it, with a button for the next step: sign in, save it to your account, then beat it in **Play test**. Next to **Share**, the editor shows whether the page is beaten, published, or has changes that aren’t published yet. A change that could affect that means beating it again, and undoing back to a version you beat makes it beaten again. Titles, notes, names, layers and groups don't count.

Changing a published page leaves the published version up until you beat and publish the new one. **Unpublish** takes the page out of the gallery and stops its link.

Each player who has chosen a name has a page at `/players/<key>-<name>` with their published maps and lists, newest first. A maker’s name links to it in the gallery and above a map, and **Your player page** in the account menu opens your own. A player’s page links to their public replays.

### Lists of maps

Choose **Add to list** on any published map, in the gallery, on a player’s page or while playing it, to put it in one of your lists or start a new one. **New list** at `/lists?mine=1` starts a blank one. Each map keeps its own maker’s name. Making a list needs an account.

A list is private until you choose **Publish** on its page. That needs at least one map and a player name. Then everyone can see and play it at `/lists` and on your player page, and later changes show right away. **Unpublish** makes it private again.

**Play** on a list’s page starts with its first map, and you can also pick any map in it. After a win, choose **Next map** or press **Enter**. After the last one, **To the list** goes back. **Esc** or **Start** on a controller leaves a map for the list at any time. The browser remembers which maps you finished in each list, marks them with a red tick, and **Carry on** opens the one after your last win.

**Edit list** on your own list renames it, changes its note, chooses its maps and deletes it. Type part of a title under **Add maps** to find published maps. To change the order, drag a map by its **⠿** handle, or by its picture with a mouse, or use **Earlier** and **Later**. Changes to the maps save right away, and the name and note save when you choose **Done**.

A map that is unpublished leaves the list and comes back to its place once it is published again. The list’s maker sees how many are missing. A deleted map is gone for good.

An account can have up to 50 lists of up to 100 maps each. [convex/lists.js](convex/lists.js) decides who can see and change what.

### Look inside a published map

Choose **View in editor** while playing a published map to see how it was made. You can select things, look through its layers and triggers and play test it, but not change it. **Add to my pages** makes your own private copy and opens it in the editor, in your account if you're signed in and on the device otherwise. Beat the copy yourself before you publish it. Until you add it, nothing is saved, and beating it in **Play test** doesn't count for any of your pages. Your own map opens as your own page, ready to edit.

### Run the site

`/admin` is for the site’s owner. It shows how much everyone has saved, whether or not they have a name or anything published, and who is near a limit. Find a player there to block them, unpublish their maps and lists, or delete a replay. It gives the number and size of someone’s private pages, never their titles or drawings.

- A blocked player can’t save, publish or upload. They can still play, and open, unpublish or delete what they have.
- **Pause all saving** stops saves for everyone. Work stays on each player’s device and is sent once saving resumes.
- The server knows the owner by the ID that Clerk gave their account, in the Convex setting `OWNER_ID`. Set it with `npx convex env set OWNER_ID <id>`. Without it, nobody gets in.

An account holds up to 200 pages, 50 lists, 200 replays and 20 MB in all. It can make 120 changes a minute and 2,000 a day, check 10 replays a minute and 100 a day, and send 20 MB a day. [convex/usage.js](convex/usage.js) sets these limits and counts what each account holds. Anything that adds, replaces or removes something a player owns has to call `track` there. [convex/admin.js](convex/admin.js) answers the page.

### Run accounts locally

[Clerk](https://clerk.com) handles sign-in, and [Convex](https://convex.dev) stores pages, lists and replays and decides who can see them, in [convex/maps.js](convex/maps.js), [convex/lists.js](convex/lists.js) and [convex/replays.js](convex/replays.js). Without the database's address in `.env.local`, the sign-in button and the gallery stay hidden.

1. Run `npx convex dev` and keep it running. It adds the database's address to `.env.local`.
2. Run `npx convex env set CLERK_JWT_ISSUER_DOMAIN https://usable-bengal-4902.clerk.accounts.dev` so the database accepts sign-ins from Clerk's development copy.

[.env.development](.env.development) holds Clerk's publishable key, which is public. Running the site and the account tests needs no secret key. To sign in as a test player, use any address like `name+clerk_test@example.com` with the code `424242`.

Clerk's session token needs the claim `"aud": "convex"`. In Clerk's development copy, **Challenge suspicious sign-ups** stays off under [Protections](https://dashboard.clerk.com/~/protect/protections), because it blocks the account tests.

### Deploy the database

The live database is [`grateful-bandicoot-559`](https://dashboard.convex.dev/t/michaeldrotar/margin-of-error/grateful-bandicoot-559). Run `CONVEX_DEPLOYMENT=prod:grateful-bandicoot-559 npx convex deploy` before merging a change to [convex](convex), so that the site never expects something the database doesn't have. To take down a map without `/admin`, run `npx convex run --deployment grateful-bandicoot-559 maps:takeDown '{"page":"<key>"}'`. To take down a list, run `npx convex run --deployment grateful-bandicoot-559 lists:takeDown '{"address":"<key>"}'`.

`npx convex run --deployment grateful-bandicoot-559 maps:addKeys` gives a key to every player and published map that has none. Run it after the deploy that adds keys, before merging. It changes nothing else, and running it again is harmless. `admin:countEveryone` counts what every account holds from scratch in the same way.

## Count how the game gets played

[PostHog](https://posthog.com) counts visits, tries at each level, editor use, sign-ins, sharing and errors. A production build needs PostHog's public project key in `VITE_POSTHOG_KEY`, and nothing is counted without it. The project needs **Cookieless tracking** turned on in its Web analytics settings, or PostHog throws the events away. [vercel.json](vercel.json) passes `/ingest` on the site to PostHog.

- [src/counting-rules.js](src/counting-rules.js) decides who is counted and what an event may hold. Only `playmarginoferror.com` counts, so local copies, tests and previews send nothing. A browser that sends Do Not Track or Global Privacy Control, or whose player turned counting off at `/privacy`, isn't counted. A property that isn't on the list there is dropped, and addresses lose their names, IDs, queries and everything after the `#`.
- [src/analytics.js](src/analytics.js) sends the events. The rest of the game calls it with one line each.
- Never send email addresses, player names, map contents or replays. When you add something new, update [privacy.html](privacy.html) too.

To watch the events without sending them, run `VITE_SHOW_EVENTS=1 npm run dev`. They're listed at the bottom right of every page.

## Play the starter levels

Travel the map with the left and right arrow keys or **A** and **D** and press **Enter** or **Space** to go through a door. **Home** and **End** go to the first and last open doors. With a controller, use the d-pad or stick and **A**, and the shoulder buttons for the first and last doors. On a touch screen, tap a door to run there and go in, and drag to look around. With reduced motion turned on, the blob moves between doors without the run.

Finishing a level opens the way to the next one. Red ticks mark finished levels, and a red circle marks where to carry on. After the ending, choose **To the map** or press **Enter**. **Esc** or **Start** on a controller leaves a level for the map at any time, and **Y** retries it. The browser remembers which levels are finished.

### Add or change a starter level

- Each file in [src/levels](src/levels) is an ordinary map that **Open** in the editor opens as it is. The file name is the level's ID, which its address and saved progress use. [src/starters.js](src/starters.js) lists the files.
- Each file in [src/zones](src/zones) is one zone of the map. `page` is the scenery, which is also an ordinary map, and `levels` gives the IDs in order from left to right with the cell each door stands in. The blob crosses the page by the game's own rules, with the spikes, springs and gaps that are on it. `jumps` lists where the blob jumps on the way right and on the way left, in cells from the left edge. `npm test` checks that it can get between all the doors. `ZONES` in [src/routes.js](src/routes.js) lists the zones in order.
- [test/starter-runs.json](test/starter-runs.json) holds a winning run of key presses for every level, and `npm test` plays each one through the engine. To record one, finish the level, choose **Share replay**, then **Export replay**. `decodeReplay` in [src/replay-format.js](src/replay-format.js) turns the file into `runs`, and the last run's `inputs` are the key presses.

## Share a map

In the editor, choose **Share**. Once the page is published, **Copy link** copies its short link, and anyone who opens it can play right away. Until then, **Share** shows the steps to [publish it](#accounts-and-publishing). **Save .moe file** saves any page as a file, published or not.

### Open a map or a replay

Choose **Open** in the editor or the game. Paste a link to a map or a replay, or choose a `.moe` or `.moe-replay` file. In the editor, a published map opens [to look inside](#look-inside-a-published-map), and in the game it opens to play. A map file is added as a new page in the editor and keeps your other pages as they were.

Maps and replays that were shared as codes still open. Choose **Have an old code?** in **Open** and paste a code that starts with `MOE:` or `MOE-REPLAY:`. Pasting a link or a code straight into the editor or the game also opens the dialog. [src/old-codes.js](src/old-codes.js) holds the support for these codes.

## Make a page

1. Open **Pages** and choose **Add page**. A new page starts with **Layer 1**. Switch between levels in **Pages** and open **Layers** to work on the current level. Each page has its own undo history while the editor is open. Right-click a page to rename, duplicate or delete it. A duplicate opens right after the original as a separate, unpublished page, and it counts as beaten if the original does. Deleting asks first and can't be undone. A neighboring page opens in its place, or a blank page if it was the only one.
2. Draw a floor, then place the **Ink blob** and **Door**. Use an additional layer for anything that should overlap terrain.
3. Draw a **Trigger**. Use the **Trigger tool (T)** and click a trigger, or double-click a trigger in **Layers** or on the canvas with **Select**. The active trigger is outlined in red, and selections are blue. A faded red outline previews new connections when you hover over an item or group. Drag it to set its destination. You can paint movable tiles in the shaded margin and drag their destinations onto the page.
4. Use the **Cue sheet** under the page to set offsets and speed or to add and remove targets. It lists every trigger from left to right with the items it moves. **Add connection** opens a list of items to add. Type to filter it by name, then click an item or press **Enter** to add the highlighted one, which is also highlighted in red on the page. The list stays open for adding more until you press **Esc** or click elsewhere. With the Trigger tool, pick an item and use the arrow keys to nudge its destination. Set **Repeatable** to run the trigger on reentry. Click another trigger to switch. Click empty space or press **Esc** to return to **Select (V)**. Use **Play test** to try the page.
   - **Speed** has common presets of **3**, **6**, **12** (the default), **25**, **50** and **100** cells per second. Type any whole number from 1 to 100 for a custom speed, or drag the end of a bar. The bars share one ruler, so their lengths compare how long each move takes.
   - **Preview** plays everything a trigger moves on the page. Click anywhere or press a key to stop it and keep editing.
5. Return to editing or choose **Share** to publish the page or save it as a compressed `.moe` file. The notebook saves its pages locally on the device.

Set a **Page title** and an optional **Page note** to write a hint or taunt across the top of the level. **Page music** picks the song that plays with it.

### Select and organize

- Choose a brush or use **1–9** to draw. **0** selects the Buzzsaw and **C** selects Coin. The faded brush shows where the tile will go. **V** selects and **E** erases the top visible item in each cell per stroke. Use **Solo** to erase on one layer. **R** rotates spike and spring brushes or selected spike and spring tiles in quarter turns.
- Drag an item in Select to move it. Drag from empty space to draw a selection box. Use the arrow keys to move the selection one cell at a time. Hold **Shift** or **⌘/Ctrl** to add to the selection. **Alt/Option-click** cycles through items stacked in the same cell, and you can also pick them directly in **Layers**. Selected shapes show in blue above overlapping tiles in the current view.
- Each continuous stroke makes one group. Overlap matching tiles on the same layer to join their groups, or paint over a different type to replace that cell. A trigger stroke extends the first existing trigger it overlaps and keeps that trigger's settings, and any other triggers it overlaps join the same group. **G** groups selected items or ungroups a selected group into single cells. Each cell of an ungrouped trigger keeps that trigger's settings and movements. Groups can include different kinds of items on different layers. Anything that joins a group a trigger already moves will move with it. Select a group and press **Delete** to remove it.
- Press **⌘/Ctrl+A** to select every item on the active layer. In Select, clicking a layer row also selects its contents. Click an item row and **Shift-click** another on the same layer to add the rows between them. Shift-click across layers to add individual items, or **⌘/Ctrl-click** any row to add or remove it.
- Item rows show names like **Block 1** and **Block Group 1**, along with their cell counts. Each layer lists its newest items first. Press **F2** to rename a layer or item. Right-click a layer to rename, add, move or delete layers. Right-click an item row or an item on the paper to rename, group, rotate, copy, paste or delete it. Right-clicking an item in the selection keeps the whole selection. Drag layer rows or use the arrow buttons by the layer list to reorder them. While you drag, the list folds down to layer names so you can drop between layers or at either end.
- To move items to another layer, drag their row in **Layers** onto that layer, or right-click and choose **Bring to front**, **Bring forward**, **Send backward** or **Send to back**. Press **⌘/Ctrl+]** or **⌘/Ctrl+[** to move one layer up or down, and add **Shift** to move to the top or bottom. Dragging a selected row moves the whole selection, and the list folds down to layer names while you drag. Trigger links and names stay with the moved items. A selection that spans layers keeps its spacing between them. If another item already fills a destination cell, nothing moves. An error names that layer, and whatever is in the way shows in red on the page until your next click or key press.
- To move part of a floor, select the floor and press **G** to ungroup it. Box-select the tiles that should move and press **G** again to group them. With the Trigger tool, select the trigger and drag that group to its destination. Arrows show the path and faded tiles show where it lands.
- Use **⌘/Ctrl+C** and **⌘/Ctrl+V** or **Copy** and **Paste** above the page. Copy a trigger and its target groups together to preserve their links in the pasted copy.

The **View** controls change how layers are drawn. **Stack** shows the usual order, **Light table** overlays tinted transparent sheets, and **Solo** isolates the selected layer. Each layer lists its contents and shows a thumbnail. Viewing modes do not change the level or its export.

Use A/D or left/right to move, Space/W/up to jump, and R to retry. Escape returns to editing from a playtest, or to the map from a starter level. Touch and gamepad movement and jumping are also supported. Phones and tablets show a round moving pad at the bottom left and a round **Jump** button at the bottom right, and so does any other touch screen once you touch it. Put a thumb down anywhere on the left half of the level and the pad centers under it, then slide left or right to move. Both controls are see-through, so the level shows wherever they cover it, and they darken while in use. Pressing a movement key or a controller button hides them. On a phone, tablet or narrow window the play screen fits the display upright or sideways.

The ink blob shuffles along the ground and squashes and stretches as it jumps and lands, and tiles wake up while a trigger moves them. With reduced motion turned on, everything holds a still pose. A death leaves a brief ink spill, shaped differently each time, on the discarded sheet, then the next attempt starts on clean paper. Finishing the page stamps it and replays the attempts as translucent ghosts with moving traps and handwritten reactions. All ghosts appear at the start. The winning ghost moves first and finishes last, with the other ghosts starting up to 10 milliseconds apart. The replay skips still moments within each run. Multiple attempts are stapled together. Select **Replay** to watch the ending, **Try again** to restart the level, or **Skip** during the replay to see the finished page.

### Sound

Each page picks one of three songs, which plays quietly behind the game and keeps going between attempts. A page that doesn't pick one plays Tiptoe, and the starter levels take turns with all three. Shared maps and replays keep their song.

Jumps, spring bounces, coins, tripped triggers, deaths, the page tear and the finishing stamp each make a sound. At the top of the screen, the note button mutes the music and the speaker button mutes the sound effects. The slider beside each one sets its volume. The browser remembers all of it. The game and its sound pause while a dialog or the menu is open. Browsers stay silent until the first key press, click or tap. The editor is silent until you choose **Play test**.

While the attempts replay together, you hear each trigger the first time an attempt trips it, the deaths that get a handwritten note and the coins that leave the page. They play at half volume. Deaths and coins that would crowd each other are left out. The homepage demo is silent.

[src/soundtrack.js](src/soundtrack.js) makes the sounds and the music in code, and [src/sound.js](src/sound.js) decides when they play.

### Keep and share replays

Open [Replays](http://127.0.0.1:4173/replays) from the level map, the game or the editor. **Recent** keeps the last 50 finishes in this browser, including play tests. Each replay includes all attempts through the win. Watching a replay adds nothing to the history. Star a finish on the ending screen or in **Recent** to keep it in **Starred** after the next 50. Clearing site data removes local replays, including stars.

To share a starred replay, choose **Share** and sign in. Choose a public player name if you don’t have one. Enter another player’s name and choose **Send** to put the replay in their **Shared with me**, or **Publish** to let anyone find it in [Public](http://127.0.0.1:4173/replays?view=public). A player can choose a name under **Shared with me** to receive replays. Search by level title and filter by attempts or exact player name. **Sent** lets you stop sharing with one player or take down a public listing. Other shares and copies people have saved stay available.

For a link or file, choose **Share replay** on the ending screen. On starred replays, choose **Link or file**. Choose **Copy link** for a link that plays the replay as soon as it opens, or export a `.moe-replay` file. The replay includes the level, each attempt, and moving traps. **Play this map** lets the recipient try the level themselves. They can also [open the link or the file](#open-a-map-or-a-replay) in the editor or the game. **Close replay** returns to their own page or game.

When you're signed in, **Copy link** keeps the replay online and gives it a short `/replays/<id>` link that anyone can open. First the server replays the key presses and confirms that they win, in [convex/replayUploads.js](convex/replayUploads.js). A run on a published map counts for that map if it was played on the version that is published now. An account can keep up to 200 replays online, of up to 128 KB each. To take one down, run `npx convex run --deployment grateful-bandicoot-559 replays:takeDown '{"replay":"<id>"}'`.

For guests, the link holds the whole replay after the `#`, so nothing is uploaded. Many long attempts or a large level make a longer link. The dialog warns when some chat apps may cut it off.

A shared replay stores the level and the keys pressed in each attempt, and the game plays them again when it opens. Raise `PHYSICS` in [src/engine.js](src/engine.js) with any change that makes the same key presses play out differently. Replaying inputs from another physics version shows an error. [Local replays](src/replay-history.js) also store the recorded poses so they can play without rerunning those inputs.

### Movement reference

A regular jump has a fixed arc. On flat ground it rises **1.14 cells** and travels **2.98 cells** at full run speed. The engine offers about **0.11 s** of coyote time and jump buffering. One-way platforms catch the player on descent and allow passage from below. Springs have solid bodies and bounce the player from the face they point toward. An upright spring launches the player **3.8 cells** above that face.

A **Small Spike** is half the height and width of a standard spike. A **Spike Line** packs three short teeth into one cell. A spike's flat base is solid. Point it downward to make the base walkable. The point and sloped sides are deadly. A **Buzzsaw** occupies one cell and is lethal around the entire blade.

The player's collision box is **0.72 × 0.76 cells**. Touch a coin to collect it. Collecting every coin unlocks the door, and each retry restores the coins. An unlocked door completes the page once it stops moving and at least 90% of the player's collision box is inside its cell. Triggers fire as soon as the box overlaps a marked cell.

## Level format and architecture

[Foundation milestone and retained ideas](docs/foundation.html). Map files use the versioned `MOE1` envelope with gzip-compressed tile runs and shared movement offsets. The portable level schema and envelope are implemented in [src/format.js](src/format.js). The authored model, simulation, and renderer are separate modules.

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
