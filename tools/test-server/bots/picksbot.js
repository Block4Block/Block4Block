// The five newcomer picks (SQ132, SQ133, SQ134, SQ136, SQ138), on a copy of the live world with the plugin's
// new_player_webhook.txt set to http://127.0.0.1:8099/hook. Moves that copy's spawn. B4B_CONSOLE, B4B_LOG, B4B_PORT.
const mineflayer = require("mineflayer"), fs = require("fs"), http = require("http");
const run = c => fs.appendFileSync(process.env.B4B_CONSOLE, c + "\n"), sleep = ms => new Promise(r => setTimeout(r, ms));
const log = () => fs.readFileSync(process.env.B4B_LOG, "utf8").replace(/\u001b\[[0-9;]*m/g, "");
let pass = 0, total = 0;
const _l = console.log; console.log = (...a) => /Chunk size is/.test(String(a[0])) ? undefined : _l(...a);
const check = (n, ok, i = "") => { total++; if (ok) pass++; console.log((ok ? "PASS " : "FAIL ") + n + (i !== "" ? "  (" + i + ")" : "")); };
const waitFor = async (f, ms) => { const e = Date.now() + ms; while (Date.now() < e) { const v = f(); if (v) return v; await sleep(250); } return null; };
const uniq = p => p + "_" + Math.floor(Math.random() * 1e5);
const join = name => new Promise((ok, no) => { const b = mineflayer.createBot({ host: "127.0.0.1", port: Number(process.env.B4B_PORT || 25578), username: name, auth: "offline", version: "26.3" }); b.said = []; b.on("messagestr", m => b.said.push(m.replace(/§./g, ""))); b.once("spawn", () => ok(b)); b.on("kicked", r => no(new Error(JSON.stringify(r)))); b.on("error", () => {}); });
const has = (b, re, from = 0) => b.said.slice(from).find(m => re.test(m));
const hooks = []; http.createServer((q, r) => { let d = ""; q.on("data", x => d += x); q.on("end", () => { hooks.push(d); r.writeHead(204); r.end(); }); }).listen(8099, "127.0.0.1");

(async () => {
  try {
    // SQ132 and SQ138: the first join
    const name = uniq("New"); let b = await join(name); await sleep(4000);
    let msg = null; try { msg = JSON.parse(hooks[0]); } catch (e) {}
    check("SQ132 the first join sends one message", hooks.length === 1 && msg && msg.content.replace(/\\/g, "") === name + " joined for the first time. Nobody else is on.", hooks.join(" "));
    check("SQ132 the address isn't in the log", !/8099/.test(log()));
    check("SQ138 the first bed says what it's for", !!has(b, /Complimentary Bed #1 collected\. Sleep in it at dusk and the night passes\./), has(b, /Complimentary/));
    // SQ134: a death with things, then one with nothing
    run(`give ${name} oak_log 5`); await sleep(1000); const at = b.entity.position.floored(); let n = b.said.length;
    run(`damage ${name} 1000 minecraft:mob_attack`); await sleep(5000);
    check("SQ134 says where the things are", !!has(b, new RegExp(`^Your things are at ${at.x} ${at.y} ${at.z}, for 5 minutes\\.$`), n), b.said.slice(n).join(" / "));
    check("SQ134 the old line is gone", !has(b, /did not receive/, n));
    n = b.said.length; run(`clear ${name}`); await sleep(500); run(`damage ${name} 1000 minecraft:mob_attack`); await sleep(5000);
    check("SQ134 nothing dropped, nothing about things", !has(b, /Your things/, n), b.said.slice(n).join(" / "));
    b.quit(); await sleep(1500); b = await join(name); await sleep(3000); check("SQ132 a second join sends nothing", hooks.length === 1); b.quit(); await sleep(1000);

    // SQ136: a claim broken into while its member is away
    const [x, z] = [1032, 1032], owner = uniq("Own"), raider = uniq("Raid");
    let o = await join(owner); await sleep(3000); run(`gamemode creative ${owner}`); run(`tp ${owner} ${x} 160 ${z}`); await sleep(6000);
    run(`fill ${x - 3} 158 ${z - 3} ${x + 3} 158 ${z + 3} oak_planks`); run(`fill ${x - 3} 159 ${z - 3} ${x + 3} 162 ${z + 3} air`); await sleep(500);
    run(`tp ${owner} ${x} 159 ${z}`); run(`setblock ${x + 2} 159 ${z} lectern`); run(`gamemode survival ${owner}`); await sleep(1500);
    run(`give ${owner} writable_book[writable_book_content={pages:["claim\\n${owner}"]}] 1`); await sleep(1500);
    await o.equip(o.inventory.items().find(i => i.name === "writable_book"), "hand"); await o.activateBlock(o.blockAt(o.entity.position.offset(2, 0, 0).floored())); await sleep(2000);
    check("(the claim is made)", !!has(o, /has now been claimed/)); o.quit(); await sleep(1500);
    const r = await join(raider); await sleep(3000); run(`gamemode survival ${raider}`); run(`tp ${raider} ${x} 159 ${z}`); await sleep(3000);
    const dig = async (dx, dz) => { try { await Promise.race([r.dig(r.blockAt(r.entity.position.offset(dx, -1, dz).floored()), true), sleep(12000)]); } catch (e) {} await sleep(700); };
    await dig(-1, 0); run(`give ${raider} oak_planks 2`); await sleep(800); await dig(-1, 0); await dig(-1, 1); r.quit(); await sleep(1500);
    o = await join(owner); await sleep(3500); const line = has(o, /While you were away/);
    check("SQ136 counts the two broken blocks, not the refused one", line === `While you were away, 2 blocks were broken in your claim at ${x + 2}, ${z}.`, line || "nothing said");
    check("SQ136 doesn't name the raider", !o.said.some(m => m.includes(raider)));
    o.quit(); await sleep(1500); o = await join(owner); await sleep(3500); check("SQ136 says it once", !has(o, /While you were away/)); o.quit();

    // SQ133: the search, then the move
    let from = log().length; let t = Date.now(); run("b4bspawn next");
    const next = await waitFor(() => (log().slice(from).match(/The next spawn would be in cell .*/) || [])[0], 280000);
    console.log("  search took " + Math.round((Date.now() - t) / 1000) + " s: " + next);
    check("SQ133 finds a next spawn", !!next); from = log().length; run("b4bspawn move");
    const moved = await waitFor(() => log().slice(from).match(/Dynamic spawn moved to cell \S+ at (-?\d+),(-?\d+),(-?\d+)/), 280000);
    const [sx, sy, sz] = moved ? moved.slice(1).map(Number) : []; console.log("  spawn: " + [sx, sy, sz]);
    check("SQ133 moves to the spot it named", !!moved && next.includes(`${sx}, ${sy}, ${sz}`));
    check("SQ133 no lag warning in the log", !/Can't keep up/.test(log().slice(from - 2000)), (log().match(/Can't keep up.*/g) || []).join(" / "));
    b = await join(uniq("Cane")); await sleep(3000); run(`gamemode spectator ${b.username}`); let best = 1e9;
    for (const [dx, dz] of [[0, 0], [70, 0], [-70, 0], [0, 70], [0, -70], [60, 60], [-60, 60], [60, -60], [-60, -60]]) {
      run(`tp ${b.username} ${sx + dx} ${sy + 20} ${sz + dz}`); await sleep(3500);
      for (const p of b.findBlocks({ matching: k => k.name === "sugar_cane", maxDistance: 90, count: 200 })) best = Math.min(best, Math.hypot(p.x - sx, p.z - sz));
      if (best <= 100) break;
    }
    check("SQ133 a player finds cane within 100 blocks of the new spawn", best <= 101, Math.round(best) + " blocks"); b.quit();
  } catch (e) { check("finished without an error", false, e.stack); }
  console.log(`\n${pass}/${total} passed`); setTimeout(() => process.exit(pass === total ? 0 : 1), 500);
})();
