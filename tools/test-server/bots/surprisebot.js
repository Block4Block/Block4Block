// The skeleton surprise: started while the claim steps are on the top bar, it must still send its skeleton (4.26).
// The claim step must read the same as ever, with no arrow or distance (the owner, SQ128, 27 December 2026).
// B4B_CONSOLE, B4B_LOG, B4B_PORT, B4B_SERVER (server folder, for questprogress.yml) as in newcomerbot.js.
const mineflayer = require("mineflayer");
const fs = require("fs");
const run = c => fs.appendFileSync(process.env.B4B_CONSOLE, c + "\n");
const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, total = 0;
const check = (n, ok, info = "") => { total++; if (ok) pass++; console.log((ok ? "PASS " : "FAIL ") + n + (info !== "" ? "  (" + info + ")" : "")); };
const name = "Surp" + Math.floor(Math.random() * 1e5);
const bot = mineflayer.createBot({ host: "127.0.0.1", port: Number(process.env.B4B_PORT || 25577), username: name, auth: "offline", version: process.env.B4B_VERSION || "26.3" });
const bars = new Map();
const text = t => { let o = ""; const w = v => { if (Array.isArray(v)) return v.forEach(x => typeof x === "string" ? (o += x) : w(x)); if (!v || typeof v !== "object") return; for (const [k, x] of Object.entries(v)) { if (k === "text") o += typeof x === "string" ? x : (x && typeof x.value === "string" ? x.value : ""); else w(x); } }; w(t); return o.replace(/§./g, ""); };
bot._client.on("boss_bar", p => { if (p.action === 0 || p.action === 3) bars.set(p.entityUUID, text(p.title)); else if (p.action === 1) bars.delete(p.entityUUID); });
const cane = () => [...bars.values()].find(s => /sugar cane/i.test(s)) || "";
const waitFor = async (f, ms) => { const end = Date.now() + ms; while (Date.now() < end) { const v = f(); if (v) return v; await sleep(200); } return null; };

bot.once("spawn", async () => {
  try {
    await sleep(3000);
    run(`gamemode creative ${name}`); run(`effect give ${name} resistance 900 5 true`); await sleep(500);
    bot.creative.startFlying();
    check("the claim step has no arrow or distance (SQ128)", /^Collect sugar cane \(0\/12\)$/.test(cane().trim()), cane());
    // The skeleton surprise, on the second bar
    run(`time set 18000`); run(`gamemode survival ${name}`); run(`execute at ${name} run spreadplayers ~ ~ 0 1 false ${name}`); await sleep(3000);
    run(`execute at ${name} run setblock ~ ~-1 ~ stone`); await sleep(1000);
    bot.creative.stopFlying();
    const st = bot.blockAt(bot.entity.position.offset(0, -0.5, 0));
    try { await bot.dig(st, true); } catch (e) { console.log("  dig " + (st && st.name) + ": " + e.message); }
    check("breaking stone without any starts \"Kill a skeleton\" under the claim step", !!await waitFor(() => { const b = [...bars.values()]; return b.length > 1 && /cane/i.test(b[0]) && /skeleton/i.test(b[1]); }, 6000), [...bars.values()].join(" | "));
    const q = process.env.B4B_SERVER + "/plugins/Block4Block/questprogress.yml";
    const spawned = await waitFor(() => { const y = fs.readFileSync(q, "utf8"); const u = y.slice(y.indexOf(bot.player.uuid)); const m = u.match(/surprise_stone:[\s\S]*?spawns: (\d+)/); return m && Number(m[1]) > 0; }, 75000);
    check("and the skeleton is sent (spawns > 0)", !!spawned);
    // It kills the player. Waking up beside it: no second one (4.30). Waking up far from it: it comes back, also from
    // the second bar (4.27). Counted in the server log: questprogress.yml is only saved now and then.
    const count = () => (fs.readFileSync(process.env.B4B_LOG, "utf8").match(new RegExp(name + " surprise_stone directed spawn", "g")) || []).length;
    const before = count(); run(`effect clear ${name}`); run(`execute at ${name} run spawnpoint ${name} ~ ~ ~`);
    run(`execute at ${name} run tag @e[type=skeleton,sort=nearest,limit=1] add mine_${name}`); await sleep(1000);
    const die = () => run(`damage ${name} 1000 minecraft:arrow by @e[tag=mine_${name},limit=1]`);
    die(); await sleep(9000);
    check("waking up beside the skeleton brings no second one", count() === before, before + " then " + count());
    die(); run(`execute as @e[tag=mine_${name}] at @s run tp @s ~60 ~ ~`);
    const again = await waitFor(() => count() > before, 30000);
    check("waking up far from it, it comes back", !!again && count() === before + 1, before + " then " + count());
  } catch (e) { check("finished without an error", false, e.stack); }
  console.log(`\n${pass}/${total} passed`);
  bot.quit(); setTimeout(() => process.exit(pass === total ? 0 : 1), 500);
});
bot.on("kicked", r => { console.log("kicked: " + JSON.stringify(r)); process.exit(2); });
const _log = console.log; console.log = (...a) => /Chunk size is/.test(String(a[0])) ? undefined : _log(...a);
bot.on("error", e => console.log("error: " + e.message));
