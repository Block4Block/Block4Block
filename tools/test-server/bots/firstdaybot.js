// A newcomer's first night, deaths, first raid and second day, on a copy of the live world set to the live rules (hard,
// items lost on death). Measures; it only fails on things a player must be told or given. Scenarios, B4B_SCENE:
//   land   B4B_N bots join for the first time: where they land against the spawn point, and what that costs in health
//   night  one bot at each B4B_SPOTS "x,z;x,z" from dusk: B4B_MODE=stand (no shelter), walk, or bed (uses the free bed)
//   death  a new player dies before using the bed: what is kept, where they wake, what they are told
//   raid   a member's claim is taken while they are away; what they hear when they come back (also with them online)
// B4B_CONSOLE, B4B_PORT, B4B_SERVER, B4B_VERSION as in newcomerbot.js.
const mineflayer = require("mineflayer");
const fs = require("fs");
const run = c => fs.appendFileSync(process.env.B4B_CONSOLE, c + "\n");
const sleep = ms => new Promise(r => setTimeout(r, ms));
const _log = console.log; console.log = (...a) => /Chunk size is/.test(String(a[0])) ? undefined : _log(...a);
let pass = 0, total = 0;
const check = (n, ok, info = "") => { total++; if (ok) pass++; console.log((ok ? "PASS " : "FAIL ") + n + (info !== "" ? "  (" + info + ")" : "")); };
const text = t => { let o = ""; const w = v => { if (Array.isArray(v)) return v.forEach(x => typeof x === "string" ? (o += x) : w(x)); if (!v || typeof v !== "object") return; for (const [k, x] of Object.entries(v)) { if (k === "text") o += typeof x === "string" ? x : (x && typeof x.value === "string" ? x.value : ""); else w(x); } }; w(t); return o.replace(/§./g, ""); };
const waitFor = async (f, ms) => { const end = Date.now() + ms; while (Date.now() < end) { const v = f(); if (v) return v; await sleep(200); } return null; };
const uniq = p => p + Math.floor(Math.random() * 1e6);

function join(name) {
  return new Promise((res, rej) => {
    const bot = mineflayer.createBot({ host: "127.0.0.1", port: Number(process.env.B4B_PORT || 25578), username: name, auth: "offline", version: process.env.B4B_VERSION || "26.3", respawn: true, viewDistance: "short" });
    bot.said = []; bot.deaths = []; bot.t0 = Date.now(); bot.bars = new Map(); bot.hurt = [];
    // mineflayer's own death event doesn't fire on 26.3: the death line in chat is the count
    bot.on("messagestr", (m, pos) => { m = m.replace(/§./g, ""); bot.said.push([Date.now() - bot.t0, pos, m]); if (m.startsWith(name + " ") && !/joined the game|left the game|has made the advancement/.test(m)) bot.deaths.push(Date.now()); });
    bot._client.on("action_bar", p => bot.said.push([Date.now() - bot.t0, "actionbar", text(p.text)]));
    bot._client.on("boss_bar", p => { if (p.action === 0 || p.action === 3) bot.bars.set(p.entityUUID, text(p.title)); else if (p.action === 1) bot.bars.delete(p.entityUUID); });
    bot.on("health", () => { if (bot.last !== undefined && bot.health < bot.last) bot.hurt.push([Date.now(), bot.last - bot.health]); bot.last = bot.health; });
    bot.on("error", () => {}); bot.on("kicked", r => console.log(name + " kicked " + JSON.stringify(r).slice(0, 200)));
    const t = setTimeout(() => rej(new Error("no spawn " + name)), 40000);
    bot.once("spawn", () => { clearTimeout(t); res(bot); });
  });
}
const has = (bot, re) => bot.said.some(s => re.test(s[2]));
const items = bot => bot.inventory.items().map(i => i.name + "x" + i.count).join(", ") || "nothing";

const scenes = {
  async land() {
    const st = fs.readFileSync(process.env.B4B_SERVER + "/plugins/Block4Block/spawn-state.yml", "utf8"), cur = st.slice(st.indexOf("current:"));
    const [sx, sy, sz] = ["x", "y", "z"].map(k => Number(cur.match(new RegExp("\\n  " + k + ": (-?\\d+)"))[1]));
    console.log(`spawn point ${sx},${sy},${sz}`);
    const rows = [];
    for (let i = 0; i < Number(process.env.B4B_N || 12); i++) {
      const bot = await join(uniq("Land")); await sleep(5000);
      const p = bot.entity.position, below = bot.blockAt(p.offset(0, -0.6, 0));
      rows.push({ d: Math.hypot(p.x - sx, p.z - sz), dy: p.y - sy, hp: bot.health, on: below && below.name, leaves: /leaves/.test(below && below.name) });
      console.log(`  landed ${p.floored()} on ${below && below.name}, ${Math.round(p.y - sy)} up/down, health ${bot.health}, bar "${[...bot.bars.values()].join(" | ")}", has ${items(bot)}`);
      if (!i) console.log("  told: " + bot.said.map(s => s[2]).join(" / "));
      bot.quit(); await sleep(600);
    }
    check("every newcomer lands unhurt", rows.every(r => r.hp >= 20), rows.map(r => r.hp).join(","));
    console.log(`  on leaves ${rows.filter(r => r.leaves).length}/${rows.length}; more than 3 blocks above or below the spawn point ${rows.filter(r => Math.abs(r.dy) > 3).length}/${rows.length}`);
  },
  async night() {
    const spots = process.env.B4B_SPOTS.split(";").map(s => s.split(",").map(Number)), mode = process.env.B4B_MODE || "stand";
    run("time set 6000"); run("weather clear");
    const bots = [];
    for (const [x, z] of spots) {
      const b = await join(uniq("Night")); b.spot = [x, z]; bots.push(b); await sleep(1500);
      run(`effect give ${b.username} resistance 20 255 true`); run(`spreadplayers ${x} ${z} 0 6 false ${b.username}`); await sleep(1500);
    }
    await sleep(6000); run("time set 12600"); const t0 = Date.now();
    for (const b of bots) {
      b.hurt = []; b.deaths = []; b.start = b.entity.position.clone();
      if (mode === "walk") { b.walk = setInterval(() => { if (b.health <= 0) return; b.look(Math.random() * 6.28, 0, true).catch(() => {}); b.setControlState("forward", true); b.setControlState("jump", true); }, 4000); }
      if (mode === "bed") (async () => {
        const bed = b.inventory.items().find(i => /bed/.test(i.name)); if (!bed) { b.bed = "no bed"; return; }
        try {
          await b.equip(bed, "hand"); b.bed = "no room to place it";
          for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            const g = b.blockAt(b.entity.position.offset(dx, -0.6, dz)); if (!g || g.boundingBox !== "block") continue;
            await b.lookAt(g.position.offset(0.5, 1, 0.5), true);
            try { await b.placeBlock(g, { x: 0, y: 1, z: 0 }); } catch (e) {}
            await sleep(500); const pb = b.findBlock({ matching: k => /_bed$/.test(k.name), maxDistance: 4 });
            if (pb) { b.bed = "placed"; const t = Date.now(); while (Date.now() - t < 90000 && b.health > 0 && !b.isSleeping) { try { await b.sleep(pb); } catch (e) { b.bed = "placed; " + e.message; await sleep(3000); } } if (b.isSleeping) { b.bed = "slept after " + Math.round((Date.now() - t0) / 1000) + " s"; } break; }
          }
        } catch (e) { b.bed += " " + e.message; }
      })();
    }
    const len = Number(process.env.B4B_SECONDS || 540); let day = null;
    while ((Date.now() - t0) / 1000 < len) { await sleep(1000); const tod = bots[0].time.timeOfDay; if (tod < 12000 && Date.now() - t0 > 5000) { day = (Date.now() - t0) / 1000; break; } }
    for (const b of bots) {
      if (b.walk) clearInterval(b.walk);
      const f = b.hurt.length ? Math.round((b.hurt[0][0] - t0) / 1000) : null, d = b.deaths.map(t => Math.round((t - t0) / 1000));
      const by = [b.said.map(s => s[2]).filter(m => m.startsWith(b.username) && !/joined|left/.test(m)).map(m => m.replace(b.username, "").trim())[0]].filter(Boolean);
      console.log(`  ${b.spot}: first hurt ${f === null ? "never" : f + " s"}, deaths ${d.length ? d.length + ", first at " + d[0] + " s" : "none"}${by.length ? " [" + by.join("; ") + "]" : ""}${b.bed ? ", bed: " + b.bed : ""}`);
      b.d = d;
    }
    const died = bots.filter(b => b.d.length);
    console.log(`  mode ${mode}: ${died.length}/${bots.length} died, ${bots.reduce((a, b) => a + b.d.length, 0)} deaths, first at ${died.map(b => b.d[0]).sort((a, b) => a - b).join(",")} s after dusk${day ? "; the night ended after " + Math.round(day) + " s" : ""}`);
    bots.forEach(b => b.quit());
  },
  async death() {
    const b = await join(uniq("Death")); await sleep(5000); run("time set 1000");
    run(`give ${b.username} oak_log 10`); await sleep(1000);
    const at = b.entity.position.clone(), before = items(b), n = b.said.length;
    run(`damage ${b.username} 1000 minecraft:mob_attack`); await waitFor(() => b.deaths.length, 8000); await waitFor(() => b.health > 0, 8000); await sleep(4000);
    const after = items(b), told = b.said.slice(n).map(s => `[${s[1]}] ${s[2]}`);
    console.log(`  had ${before}; wakes ${Math.round(b.entity.position.distanceTo(at))} blocks away with ${after}`); console.log("  told: " + told.join(" / "));
    check("after a death without a bed set, the player is told where their things are", told.some(s => /items|things|died at|lie at/i.test(s)));
    const m = b.said.length; run(`damage ${b.username} 1000 minecraft:mob_attack`); await sleep(9000);
    console.log("  second death told: " + b.said.slice(m).map(s => `[${s[1]}] ${s[2]}`).join(" / ")); b.quit();
  },
  async raid() {
    const [x, z] = (process.env.B4B_CLAIM || "72,-456").split(",").map(Number), owner = uniq("Own"), raider = uniq("Raid");
    const claim = async b => {
      run(`gamemode creative ${b.username}`); run(`effect give ${b.username} slow_falling 20 0 true`); run(`tp ${b.username} ${x} 160 ${z}`); await sleep(2500);
      run(`fill ${x - 3} 158 ${z - 3} ${x + 3} 158 ${z + 3} stone`); run(`fill ${x - 3} 159 ${z - 3} ${x + 3} 162 ${z + 3} air`); await sleep(500);
      run(`tp ${b.username} ${x} 159 ${z}`); run(`setblock ${x + 2} 159 ${z} lectern`); run(`gamemode survival ${b.username}`); await sleep(1000);
      run(`give ${b.username} writable_book[writable_book_content={pages:["claim\\n${owner}"]}] 1`); await sleep(1500);
      await b.equip(b.inventory.items().find(i => i.name === "writable_book"), "hand"); await b.activateBlock(b.blockAt(b.entity.position.offset(2, 0, 0).floored())); await sleep(2000);
    };
    const attack = async r => { run(`tp ${r.username} ${x} 159 ${z}`); await sleep(2500); const l = r.blockAt(r.entity.position.offset(2, 0, 0).floored()); console.log("  raider sees " + (l && l.name)); try { await r.dig(l, true); } catch (e) { console.log("  dig " + e.message); } await sleep(2000); };
    for (const online of [true, false]) {
      const o = await join(owner); await sleep(4000); await claim(o);
      check(`(${online ? "online" : "offline"}) the claim is made`, has(o, /has now been claimed/));
      run(`tp ${owner} ${x + 200} 200 ${z}`); run(`effect give ${owner} slow_falling 60`); await sleep(1500);
      if (!online) { o.quit(); await sleep(2000); }
      const n = o.said.length, r = await join(raider); await sleep(3000); await attack(r);
      check(`(${online ? "online" : "offline"}) the raider is told`, has(r, /removed this claim/), r.said.filter(s => /claim/i.test(s[2])).map(s => s[2]).join(" / ")); r.quit();
      let b = o, m = n; if (!online) { b = await join(owner); m = 0; await sleep(6000); }
      const told = b.said.slice(m).map(s => `[${s[1]}] ${s[2]}`);
      check(`(${online ? "online" : "offline"}) the owner hears that the claim is lost and where`, told.some(s => new RegExp(`lost a claim! Location: ${x + 2}, 159, ${z} in the Overworld`, "i").test(s)), told.filter(s => /claim|intruder/i.test(s)).join(" / "));
      console.log("  bars after: " + [...b.bars.values()].join(" | ")); b.quit(); await sleep(2000);
    }
    // the lost-claim line names the world the claim was in, not the one the player logs in to
    const o = await join(owner); await sleep(3000); await claim(o); run(`execute in minecraft:the_nether run tp ${owner} 0 200 0`); run(`effect give ${owner} slow_falling 100`); run(`effect give ${owner} resistance 100 255`); await sleep(3000); o.quit(); await sleep(2000);
    const r = await join(raider); await sleep(3000); await attack(r); r.quit(); await sleep(1000);
    const b = await join(owner); await sleep(6000); const l = b.said.map(s => s[2]).find(s => /lost a claim/i.test(s));
    check("logging in from the Nether, a claim lost in the Overworld is named as in the Overworld", !!l && /overworld/i.test(l), l || "nothing said"); run(`execute in minecraft:overworld run tp ${owner} 0 200 0`); await sleep(1000); b.quit();
  },
};
(async () => {
  for (const s of (process.env.B4B_SCENE || "land").split(",")) { console.log("== " + s); try { await scenes[s](); } catch (e) { check(s + " finished without an error", false, e.stack); } }
  console.log(`\n${pass}/${total} passed`); await sleep(500); process.exit(pass === total ? 0 : 1);
})();
