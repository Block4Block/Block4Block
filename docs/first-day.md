# A newcomer's first night, first death and first raid (27 December 2026)

Played by bots (`tools/test-server/bots/firstdaybot.js`) on a copy of the live world with the live rules: hard, items
lost on death, one sleeper skips the night. Player numbers come from the live player files (backup of 27 December).

| What | Measured |
|---|---|
| Arrival | 12 of 12 land unhurt |
| First night, using the free bed | 0 of 8 die; 7 of 8 fall asleep within 4 s, and the night is over in 7 s |
| First night, walking about | 7 of 8 die, 22 deaths, the first 68 s after dusk |
| First night, standing still | 5 of 8 die, 66 deaths, the first 18 s after dusk; some die again and again where they wake up |
| Death without a bed set | wakes 19 blocks from the dropped things; the only line is about the next free bed |
| Losing a claim, online or away | told, with the place |
| Real players who stayed 2 to 60 minutes (102) | 61 died, 233 times; 19 ever slept |

## Fixed in 4.27
1. Logging in from the Nether, a claim lost in the Overworld was named as lost in "The Nether".
2. The surprise skeleton came back after killing the player only from the top bar; a newcomer's is on the second one.
3. Ko-fi service: a code retyped as `b4b-7k2q`, `B4B 7K2Q` or `B4B7K2Q` counted as no code. A renewal with a mistyped
   code now goes to the player whose Ko-fi email paid before.

## Counting refused versions (4.28)
The server logs nothing when it turns away a player on another Minecraft version (tested with a newer and an older
client). With PacketEvents, 4.28 counts them per day in `plugins/Block4Block/refused-versions.yml`: Minecraft's protocol
number (26.3 is 777), tries, and how many different players. No names or addresses are saved.

## For the owner (Server queue)
- SQ133 spawn near sugar cane, SQ134 the line after a death, SQ136 what broke in a claim while its members were away.
- The free bed solves the first night, but nothing tells a player to use it.

The bots: `B4B_SCENE=land|night|death|raid`; `B4B_MODE=bed|walk|stand` for the night. `expirybot.js` checks that a
Supporter's look ends with the paid time.
