// The claim questline's arrow to sugar cane (4.25). A new player joins and is put at each spot in B4B_SPOTS
// ("name:x,y,z;name:x,y,z", from real newcomers' player files on a copy of the live world); the bar must point at cane
// that is there, unclaimed, and the arrow must turn with the player. Following it must reach the cane.
// Then the skeleton surprise: started while the claim steps are on top, it must still send its skeleton.
// B4B_CONSOLE, B4B_PORT, B4B_SERVER (server folder, for claimdata.yml) as in newcomerbot.js.
const mineflayer = require("mineflayer");
const fs = require("fs");
const run = c => fs.appendFileSync(process.env.B4B_CONSOLE, c + "\n");
const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, total = 0;
const check = (n, ok, info = "") => { total++; if (ok) pass++; console.log((ok ? "PASS " : "FAIL ") + n + (info !== "" ? "  (" + info + ")" : "")); };
const name = "Point" + Math.floor(Math.random() * 1e5);
const bot = mineflayer.createBot({ host: "127.0.0.1", port: Number(process.env.B4B_PORT || 25577), username: name, auth: "offline", version: process.env.B4B_VERSION || "26.3" });
const bars = new Map();
const text = t => { let o = ""; const w = v => { if (Array.isArray(v)) return v.forEach(x => typeof x === "string" ? (o += x) : w(x)); if (!v || typeof v !== "object") return; for (const [k, x] of Object.entries(v)) { if (k === "text") o += typeof x === "string" ? x : (x && typeof x.value === "string" ? x.value : ""); else w(x); } }; w(t); return o.replace(/§./g, ""); };
bot._client.on("boss_bar", p => { if (p.action === 0 || p.action === 3) bars.set(p.entityUUID, text(p.title)); else if (p.action === 1) bars.delete(p.entityUUID); });
const cane = () => [...bars.values()].find(s => /sugar cane/i.test(s)) || "";
const ARROWS = "↑↗→↘↓↙←↖";
const read = () => { const m = cane().match(/([↑↗→↘↓↙←↖]) (\d+) blocks/); return m ? { arrow: ARROWS.indexOf(m[1]), d: Number(m[2]) } : null; };
const waitFor = async (f, ms) => { const end = Date.now() + ms; while (Date.now() < end) { const v = f(); if (v) return v; await sleep(200); } return null; };
const face = async (yaw) => { run(`execute as ${name} at @s run tp @s ~ ~ ~ ${yaw} 0`); await sleep(1500); };

bot.once("spawn", async () => {
  try {
    await sleep(3000);
    run(`gamemode creative ${name}`); run(`effect give ${name} resistance 900 5 true`); await sleep(500);
    bot.creative.startFlying();
    for (const s of (process.env.B4B_SPOTS || "").split(";").filter(Boolean)) {
      const [label, xyz] = s.split(":"), [x, y, z] = xyz.split(",").map(Number);
      const far = read()?.d, t0 = Date.now();
      run(`tp ${name} ${x} ${y} ${z} 0 0`);
      const r = await waitFor(() => { const v = read(); return v && v.d !== far ? v : null; }, 30000);
      check(`${label}: the bar points to sugar cane`, !!r, `"${cane()}" after ${((Date.now() - t0) / 1000).toFixed(1)} s`);
      if (!r) continue;
      await sleep(2000);
      const seen = [];
      for (const yaw of [0, 90, 180, -90]) { await face(yaw); seen.push(read()?.arrow); }
      check(`${label}: a quarter turn right moves the arrow a quarter left`, seen.every((a, i) => i === 0 || (seen[i - 1] - a + 8) % 8 === 2), seen.map(a => ARROWS[a]).join(" "));
      // follow it: face along the arrow, go most of the way, read again
      let yaw = 0, px = x, pz = z, last = null;
      for (let k = 0; k < 25; k++) {
        await face(yaw); last = read();
        if (!last || last.d <= 6) break;
        const deg = yaw + last.arrow * 45, go = Math.max(2, last.d * 0.6), rad = deg * Math.PI / 180;
        px += -Math.sin(rad) * go; pz += Math.cos(rad) * go; yaw = deg % 360;
        run(`tp ${name} ${px.toFixed(1)} 90 ${pz.toFixed(1)} ${yaw} 0`); await sleep(2500);
      }
      await sleep(1500);
      run(`tp ${name} ${px.toFixed(1)} 66 ${pz.toFixed(1)}`); await sleep(2500);
      const id = bot.registry.blocksByName.sugar_cane.id;
      const b = bot.findBlock({ matching: id, maxDistance: 24 });
      check(`${label}: following the arrow reaches real sugar cane`, !!b, b ? `cane at ${b.position}, bar "${cane()}"` : `at ${px.toFixed(0)},${pz.toFixed(0)}, bar "${cane()}"`);
      if (b && process.env.B4B_SERVER) {
        const cell = v => Math.floor(Math.floor(v / 16) / 3);
        const claims = fs.readFileSync(process.env.B4B_SERVER + "/plugins/Block4Block/claimdata.yml", "utf8");
        const key = `NORMAL|${cell(b.position.x)},${cell(b.position.z)}`;
        check(`${label}: that cane isn't in a claim`, !claims.split("\n").some(l => l.replace(/['":]/g, "") === key), key);
      }
    }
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
    if (process.env.B4B_CLAIMTEST) {
      // cane in a claim next to the player, wild cane further off: the bar must show the wild one
      const [x, z] = process.env.B4B_CLAIMTEST.split(",").map(Number);
      run(`gamemode creative ${name}`); run(`tp ${name} ${x} 152 ${z}`); await sleep(3000);
      run(`fill ${x - 2} 149 ${z - 2} ${x + 2} 149 ${z + 2} stone`); run(`fill ${x - 2} 150 ${z - 2} ${x + 2} 150 ${z + 2} grass_block`);
      run(`setblock ${x + 1} 150 ${z} water`); await sleep(500); run(`setblock ${x} 151 ${z} sugar_cane`); await sleep(500);
      run(`tp ${name} ${x} 153 ${z + 200}`); await sleep(4000); run(`tp ${name} ${x + 1} 152 ${z + 1}`); await sleep(8000);
      const planted = bot.blockAt(bot.entity.position.floored().offset(x - Math.floor(bot.entity.position.x), 151 - Math.floor(bot.entity.position.y), z - Math.floor(bot.entity.position.z)));
      check("(setup) cane stands in the claim beside the player", planted && planted.name === "sugar_cane", planted && planted.name);
      check("claimed cane next to the player isn't pointed at", (read()?.d ?? 999) > 20, cane() || "no bar");
    }
  } catch (e) { check("finished without an error", false, e.stack); }
  console.log(`\n${pass}/${total} passed`);
  bot.quit(); setTimeout(() => process.exit(pass === total ? 0 : 1), 500);
});
bot.on("kicked", r => { console.log("kicked: " + JSON.stringify(r)); process.exit(2); });
const _log = console.log; console.log = (...a) => /Chunk size is/.test(String(a[0])) ? undefined : _log(...a);
bot.on("error", e => console.log("error: " + e.message));
