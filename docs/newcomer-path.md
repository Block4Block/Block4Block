# A newcomer's first 10 minutes (profitability plan step 4, 17 December)

The path a new player takes, as `tools/test-server/bots/newcomerbot.js` walks it on the 26.3 test copy.
Gathering is skipped: the bot gets items dropped at its feet, so pickups still count. Crafting, writing the book and
placing the lectern are real.

| # | The player sees | They do |
|---|---|---|
| 0 | Welcome to Block4Block, a free bed, a Lectern game link; the bar says "Collect sugar cane (0/12)" | join at spawn |
| 1 | "Collect sugar cane" | pick up 12 sugar cane |
| 2 | "Kill a cow" | pick up 4 leather |
| 3 | "Craft 4 books" (counts up) | craft 12 paper, then 4 books |
| 4 | "Craft a bookshelf" | 6 planks + 3 books |
| 5 | "Craft a lectern" | 4 slabs + the bookshelf |
| 6 | "Kill a squid" | have an ink sac |
| 7 | "Kill a chicken" | have a feather |
| 8 | "Craft a book and quill" | book + ink sac + feather |
| 9 | "Write \"claim\" and your name in it" | write `claim <name>` |
| 10 | "Place the book on the lectern", then the title "This land is yours." | place the lectern, use the book on it |

Run: `B4B_CONSOLE=<server>/console-in.txt B4B_PORT=25577 B4B_VERSION=26.3 node newcomerbot.js`; `B4B_NOPUNCH=1` skips
the first punch, to follow the claim questline alone. With `B4B_NOPUNCH=1` all 11 checks pass (4.18 and 4.19) when the bot stands on
solid ground.

## What it tripped on
1. **Fixed in 4.19:** breaking a block that costs one said "Spend GRASS_BLOCK from your hotbar to break this!"; now
   "Spend 1 Grass Block from your hotbar to break this!".
2. **Fixed in 4.19:** the lectern hint read "followed by a list members"; now "a list of members".
3. **For the owner (Server queue):** a newcomer's first punch at dirt starts the "Kill a pig" surprise, which takes
   the boss bar; the claim questline is hidden until a pig is killed.
4. **For the owner (Server queue):** new players land up to 10 blocks from the plugin's safe spawn spot
   (`respawn_radius` 10, the vanilla default), often on tree tops; on spruce leaves there was nowhere to place the
   lectern.

## Bot notes
minecraft-data's 26.3 recipes point at the wrong item ids, and mineflayer's craft silently does nothing for some 3x3
recipes, so the bot fills the crafting grid by hand. The crafting table is set by the server (it isn't a quest step).

## 4.25: where step 1 lost the two newest players (27 December 2026)

From the 27 December 04:00 backup (player files, `questprogress.yml`, the saved world), not the server's log:

| | i_roboctopus, 18 December | timegame2, 21 December |
|---|---|---|
| Time played | 10 min, then 39 s an hour later | about 3.5 min, then 11 min |
| Nearest sugar cane | about 210 blocks from where they stood | 43 blocks from their bed, 35 from where they left |
| Cane picked up | none | none |
| What they did | cut 3 birch logs, fell a lot, left on half a heart | looted a village (41 chests), harvested 56 wheat |

The bar says "Collect sugar cane" and, after 5 minutes, only "near water". For the first player the water beside them had
none. Why each one quit isn't recorded; that step 1 gave them no way to find it is.

- `point_to: { block: SUGAR_CANE, radius: 256 }` on a step adds an arrow and a distance to the bar. It turns with the
  player, reads only chunks that already exist, and never points at a plant on claimed land.
- The "Kill a skeleton" surprise sends its skeleton again. Since 4.19 put surprises on the second bar, it never did
  (timegame2: started, `spawns: 0`).

Test: `tools/test-server/bots/pointerbot.js`, on a copy of the live world with a bot put where each player stood.
