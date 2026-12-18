// The supporter star explains itself (the owner, 18 December): hovering shows what it means, a click runs /support.
// Two bots: Starry gets the star and cyan, Plain has nothing. Both chat; a third view (Plain's) reads the raw lines.
// B4B_CONSOLE, B4B_LOG, B4B_PORT, B4B_VERSION.
const mineflayer = require("mineflayer");
const fs = require("fs");
const run = c => fs.appendFileSync(process.env.B4B_CONSOLE, c + "\n");
const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, total = 0;
const check = (n, ok, info = "") => { total++; if (ok) pass++; console.log((ok ? "PASS " : "FAIL ") + n + (info !== "" ? "  (" + info + ")" : "")); };
const tag = Math.floor(Math.random() * 1e4);
const opts = u => ({ host: "127.0.0.1", port: Number(process.env.B4B_PORT || 25577), username: u, auth: "offline", version: process.env.B4B_VERSION || "26.3" });
const star = mineflayer.createBot(opts("Starry" + tag));
const plain = mineflayer.createBot(opts("Plain" + tag));
const lines = [];   // what Plain receives: [text, json]
// A real client shows a player_chat packet's unsignedChatContent (Paper's rendered line) when it's there; mineflayer's
// own "message" event shows only the signed text, so read the packet and render what a client would.
const ChatMessage = require("prismarine-chat")(process.env.B4B_VERSION || "26.3");
plain.once("login", () => plain._client.on("player_chat", pk => {
  const raw = pk.unsignedChatContent ?? pk.unsignedContent;
  if (raw === undefined || raw === null) { lines.push(["vanilla: " + pk.plainMessage, JSON.stringify(pk)]); return; }   // the client draws <name> message itself
  const json = typeof raw === "string" ? JSON.parse(raw) : (raw.value !== undefined && raw.type ? require("prismarine-nbt").simplify(raw) : raw);
  lines.push([new ChatMessage(json).toString(), JSON.stringify(json)]);
}));
plain.on("message", (m, pos) => { if (pos !== "chat") lines.push([m.toString(), JSON.stringify(m.json)]); });
const find = re => lines.find(l => re.test(l[0]));

let spawned = 0;
const go = async () => {
  if (++spawned < 2) return;
  try {
    await sleep(2000);
    run(`b4bsupporter grant ${star.username} prefix`); run(`b4bsupporter grant ${star.username} claimcolor cyan`); await sleep(1500);
    star.chat("hello with a star"); await sleep(1500);
    plain.chat("hello without one"); await sleep(1500);
    const s = find(/hello with a star/), p = find(/hello without one/);
    check("a supporter's line starts with the star and keeps <name> message", !!s && new RegExp("^✦ <" + star.username + "> hello with a star$").test(s[0]), s && s[0]);
    check("the star's hover says what it means", !!s && /Supporter: backs Block4Block on Ko-fi\. Cosmetic only, no advantages\./.test(s[1]), s && s[1].slice(0, 300));
    check("clicking the star runs /support", !!s && /run_command[^}]*\/support|\/support[^}]*run_command/.test(s[1]));
    check("the name is in the supporter's colour", !!s && /#[0-9A-Fa-f]{6}/.test(s[1]) && s[1].includes(star.username));
    check("a player without perks chats as before (the client's own <name> message)", !!p && /^vanilla: hello without one$/.test(p[0]) && !/support/.test(p[1]), p && p[0]);
    run(`b4bsupporter remove ${star.username} all`); await sleep(1500);
    star.chat("star gone"); await sleep(1500);
    const g = find(/star gone/);
    check("after remove, the supporter chats as before", !!g && /^vanilla: star gone$/.test(g[0]), g && g[0]);
  } catch (e) { check("finished without an error", false, e.message); }
  console.log(`\n${pass}/${total} passed`);
  star.quit(); plain.quit(); setTimeout(() => process.exit(pass === total ? 0 : 1), 500);
};
star.once("spawn", go); plain.once("spawn", go);
for (const b of [star, plain]) b.on("kicked", r => { console.log("kicked: " + JSON.stringify(r)); process.exit(2); });
