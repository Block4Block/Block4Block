// A newcomer's first minutes (profitability plan step 4): a player who has never joined walks the claim questline
// from spawn to a placed claim book, and every message the server shows is logged with the time it came. Gathering is
// skipped (items are dropped at the bot's feet, so pickups still count); crafting, writing and placing are real.
// B4B_CONSOLE = the server console input file; B4B_PORT, B4B_VERSION, B4B_NAME optional.
const mineflayer = require("mineflayer");
const fs = require("fs");
const run = c => fs.appendFileSync(process.env.B4B_CONSOLE, c + "\n");
const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, total = 0;
const check = (n, ok, info = "") => { total++; if (ok) pass++; console.log((ok ? "PASS " : "FAIL ") + n + (info !== "" ? "  (" + info + ")" : "")); };
const name = process.env.B4B_NAME || ("Newbie" + Math.floor(Math.random() * 1e4));
const t0 = Date.now();
const seen = [];  // [seconds, kind, text]
const note = (kind, s) => { s = String(s || "").replace(/§./g, "").trim(); if (s) { seen.push([((Date.now() - t0) / 1000).toFixed(0), kind, s]); console.log("  [" + kind + "] " + s); } };

const bot = mineflayer.createBot({ host: "127.0.0.1", port: Number(process.env.B4B_PORT || 25577), username: name,
  auth: "offline", version: process.env.B4B_VERSION || "26.3" });

const text = t => {
  let out = "";
  const walk = v => {
    if (Array.isArray(v)) return v.forEach(x => typeof x === "string" ? (out += x) : walk(x));
    if (!v || typeof v !== "object") return;
    for (const [k, x] of Object.entries(v)) {
      if (k === "text") out += typeof x === "string" ? x : (x && typeof x.value === "string" ? x.value : "");
      else walk(x);
    }
  };
  walk(typeof t === "string" ? (() => { try { return JSON.parse(t); } catch (e) { return { text: t }; } })() : t);
  return out;
};
const bars = new Map();
bot._client.on("boss_bar", p => {
  if (p.action === 0 || p.action === 3) { const s = text(p.title).replace(/§./g, ""); if (bars.get(p.entityUUID) !== s) note("bar", s); bars.set(p.entityUUID, s); }
  else if (p.action === 1) bars.delete(p.entityUUID);
});
bot.on("messagestr", (m, pos) => note(pos === "game_info" ? "actionbar" : "chat", m));
bot.on("title", (t, type) => note(type || "title", text(t)));
bot._client.on("set_title_text", p => note("title", text(p.text)));
bot._client.on("set_title_subtitle", p => note("subtitle", text(p.text)));
bot._client.on("action_bar", p => note("actionbar", text(p.text)));
const barHas = re => [...bars.values()].some(s => re.test(s));
const waitFor = async (pred, ms) => { const end = Date.now() + ms; while (Date.now() < end) { if (pred()) return true; await sleep(250); } return false; };
const drop = async (item, n) => { const had = count(item); run(`execute at ${name} run summon item ~ ~0.5 ~ {Item:{id:"minecraft:${item}",count:${n}},PickupDelay:0}`);
  if (!await waitFor(() => count(item) >= had + n, 6000)) note("bot", "did not pick up " + item + "; has " + bot.inventory.items().map(i => i.name + "x" + i.count).join(", ")); };
const count = item => bot.inventory.items().filter(i => i.name === item).reduce((a, i) => a + i.count, 0);

// minecraft-data's 26.3 recipes point at the wrong item ids (oak_planks from 161; oak_log is 163), so the recipes the
// path needs are written here by item name.
const RECIPES = {
  oak_planks: { ingredients: ["oak_log"], count: 4 },
  crafting_table: { shape: [["oak_planks", "oak_planks"], ["oak_planks", "oak_planks"]], count: 1 },
  paper: { shape: [["sugar_cane", "sugar_cane", "sugar_cane"]], count: 3 },
  book: { ingredients: ["paper", "paper", "paper", "leather"], count: 1 },
  bookshelf: { shape: [["oak_planks", "oak_planks", "oak_planks"], ["book", "book", "book"], ["oak_planks", "oak_planks", "oak_planks"]], count: 1 },
  oak_slab: { shape: [["oak_planks", "oak_planks", "oak_planks"]], count: 6 },
  lectern: { shape: [["oak_slab", "oak_slab", "oak_slab"], [null, "bookshelf", null], [null, "oak_slab", null]], count: 1 },
  writable_book: { ingredients: ["book", "ink_sac", "feather"], count: 1 },
};
async function craft(item, n, table) {
  // mineflayer's own craft silently does nothing for some 3x3 recipes on 26.3, so the grid is filled by hand as a
  // player does: pick up a stack, right-click one into the grid cell, put the stack back; then take the result.
  const r = RECIPES[item];
  const cells = r.shape ? r.shape.flatMap((row, y) => row.map((x, c) => [y * 3 + c + 1, x])) : r.ingredients.map((x, i) => [i + 1, x]);
  for (let k = 0; k < n; k++) {
    const w = await bot.openBlock(table);
    for (const [cell, x] of cells) {
      if (!x) continue;
      let src = -1; for (let t = 0; t < 10 && src < 0; t++) { src = w.slots.findIndex((s, i) => i >= 10 && s && s.name === x); if (src < 0) await sleep(200); }
      if (src < 0) throw new Error("missing " + x + " for " + item);
      await bot.clickWindow(src, 0, 0); await sleep(150); await bot.clickWindow(cell, 1, 0); await sleep(150); await bot.clickWindow(src, 0, 0); await sleep(150);
    }
    await sleep(400);
    await bot.clickWindow(0, 0, 1);  // shift-click the result into the inventory
    await sleep(300);
    bot.closeWindow(w); await sleep(300);
  }
  note("bot", "crafted " + item + " x" + n + (table ? " at table" : "") + "; has " + bot.inventory.items().map(i => i.name + "x" + i.count).join(", "));
}

bot.once("spawn", async () => {
  try {
    await sleep(4000);
    const sp = bot.entity.position.floored();
    note("bot", "spawned at " + sp);
    check("questline shows on join: Collect sugar cane", await waitFor(() => barHas(/sugar cane/i), 10000), [...bars.values()].join(" | "));
    run(`gamemode survival ${name}`); run(`effect give ${name} resistance 600 5 true`); run(`time set 1000`);
    await sleep(1000);

    // A newcomer's first instinct: punch the ground. B4B_NOPUNCH=1 skips it, to follow the claim questline alone.
    // Spawn can be on leaves (respawn_radius 10, kept: SQ107). A player steps down onto ground; the bot gets a
    // 3x3 of grass under it instead, so the punch below hits a block that costs one and the lectern has room.
    run(`execute at ${name} run fill ~-1 ~-1 ~-1 ~1 ~-1 ~1 grass_block`); await sleep(1000);
    if (!process.env.B4B_NOPUNCH) {
    // Stand on grass (spawn can be on leaves, which break for free) so the punch hits a block that costs one.
    const ground = bot.blockAt(bot.entity.position.offset(0, -1, 0));
    note("bot", "tries to break " + (ground && ground.name) + " by hand");
    try { await bot.dig(ground, true); } catch (e) { note("bot", "dig: " + e.message); }
    await sleep(2000);
    const after = bot.blockAt(ground.position);
    const said = seen.find(s => s[1] === "actionbar" && /from your hotbar/i.test(s[2]));
    const broke = !after || after.name === "air";
    check("punching the ground either breaks it (a free block) or says in words what it costs",
      broke || (said && !/[A-Z]+_[A-Z]+/.test(said[2])), broke ? ground.name + " broke for free" : (said ? said[2] : "no message"));
    }

    await drop("sugar_cane", 12); await sleep(2000);
    if (!process.env.B4B_NOPUNCH) {
      const order = [...bars.values()];
      check("after the punch the claim step is on top and the surprise under it (SQ106)",
        order.length >= 2 && !/pig/i.test(order[0]) && /pig/i.test(order[1]), order.join(" | "));
    }
    check("step 1 sugar cane -> next step Kill a cow", await waitFor(() => barHas(/cow/i), 8000), [...bars.values()].join(" | "));
    await drop("leather", 4); await sleep(2000);
    check("step 2 leather -> Craft 4 books", await waitFor(() => barHas(/books/i), 8000), [...bars.values()].join(" | "));

    // Planks and a crafting table aren't questline steps: dropped ready-made (gathered wood stands in for them).
    await drop("oak_planks", 16);
    run(`execute at ${name} run setblock ~2 ~ ~ crafting_table`); await sleep(1500);
    const table = bot.findBlock({ matching: bot.registry.blocksByName.crafting_table.id, maxDistance: 4 });
    if (!table) throw new Error("no crafting table next to the bot");
    await craft("paper", 4, table);           // 12 cane -> 12 paper
    await craft("book", 4, table);
    check("step 3 books -> Craft a bookshelf", await waitFor(() => barHas(/bookshelf/i), 8000), [...bars.values()].join(" | "));
    await craft("bookshelf", 1, table);
    check("step 4 bookshelf -> Craft a lectern", await waitFor(() => barHas(/lectern/i), 8000), [...bars.values()].join(" | "));
    await craft("oak_slab", 1, table);
    await craft("lectern", 1, table);
    check("step 5 lectern -> Kill a squid", await waitFor(() => barHas(/squid/i), 8000), [...bars.values()].join(" | "));
    await drop("ink_sac", 1); await sleep(2000);
    check("step 6 ink sac -> Kill a chicken", await waitFor(() => barHas(/chicken/i), 8000), [...bars.values()].join(" | "));
    await drop("feather", 1); await sleep(2000);
    check("step 7 feather -> Craft a book and quill", await waitFor(() => barHas(/quill/i), 8000), [...bars.values()].join(" | "));
    await craft("writable_book", 1, table);
    check("step 8 book and quill -> Write claim and your name", await waitFor(() => barHas(/write/i), 8000), [...bars.values()].join(" | "));

    const book = bot.inventory.items().find(i => i.name === "writable_book");
    await bot.writeBook(book.slot, ["claim " + name]);
    check("step 9 written -> Place the book on the lectern", await waitFor(() => barHas(/place the book/i), 8000), [...bars.values()].join(" | "));

    await bot.equip(bot.inventory.items().find(i => i.name === "lectern"), "hand");
    // Place it on solid ground next to the bot; try each side, as a player would look for a free spot.
    for (const [dx, dz] of [[-1, 0], [0, -1], [0, 1], [1, 1], [-1, -1]]) {
      const spot = bot.blockAt(bot.entity.position.offset(dx, -1, dz).floored());
      const above = spot && bot.blockAt(spot.position.offset(0, 1, 0));
      if (!spot || spot.boundingBox !== "block" || !above || above.name !== "air") continue;
      await bot.equip(bot.inventory.items().find(i => i.name === "lectern"), "hand");
      await bot.lookAt(spot.position.offset(0.5, 1, 0.5), true);
      try { await bot.placeBlock(spot, { x: 0, y: 1, z: 0 }); break; } catch (e) { note("bot", "place lectern: " + e.message); await sleep(500); }
    }
    await sleep(800);
    if (!bot.findBlock({ matching: bot.registry.blocksByName.lectern.id, maxDistance: 4 })) {
      note("bot", "couldn't place the lectern itself; the server sets one beside it");
      run(`execute at ${name} run setblock ~-2 ~ ~ lectern`); await sleep(1000);
    }
    const lec = bot.findBlock({ matching: bot.registry.blocksByName.lectern.id, maxDistance: 4 });
    await bot.equip(bot.inventory.items().find(i => i.name === "writable_book"), "hand");
    await bot.activateBlock(lec);
    check("step 10 claim made: This land is yours.", await waitFor(() => seen.some(s => /land is yours/i.test(s[2])), 8000));
    // "How did you find Block4Block?" once, a few seconds after the title; one click answers it (BIZ33)
    if (process.env.B4B_SERVER) {
      const csv = process.env.B4B_SERVER + "/plugins/Block4Block/found.csv";
      const rows = () => fs.existsSync(csv) ? fs.readFileSync(csv, "utf8").trim().split("\n").slice(1) : [];
      const r0 = rows().length;
      check("the found question comes after the claim", await waitFor(() => seen.some(s => /^One quick question: how did you find Block4Block\?$/.test(s[2])), 15000));
      check("its answers are on one line", seen.some(s => /\[A YouTube Short\] \[A friend\] \[Block4Block Lectern\] \[A search\] \[Somewhere else\]/.test(s[2])));
      bot.chat("/b4bfound friend");
      check("answering thanks the player", await waitFor(() => seen.some(s => /Thanks! That helps us find more players/.test(s[2])), 4000));
      bot.chat("/b4bfound shorts"); await sleep(1500);
      const r = rows().slice(r0);
      check("found.csv logs one ask and one answer, no name", r.length === 2 && /,asked,$/.test(r[0]) && /,answer,friend$/.test(r[1]) && !r.join().includes(name), r.join(" | "));
    }
    if (!process.env.B4B_NOPUNCH) {
      // Ops keep the code name they type in commands (SQ104). Outside the new claim, so the block costs one.
      run(`op ${name}`); run(`execute at ${name} run tp ${name} ~60 ~ ~`); await sleep(2500);
      run(`execute at ${name} run fill ~-1 ~-1 ~-1 ~1 ~-1 ~1 grass_block`); await sleep(1000);
      const n0 = seen.length;
      try { await bot.dig(bot.blockAt(bot.entity.position.offset(0, -1, 0)), true); } catch (e) { note("bot", "dig: " + e.message); }
      await sleep(1500);
      const opSaid = seen.slice(n0).find(s => s[1] === "actionbar" && /from your hotbar/i.test(s[2]));
      check("an op sees the code name (GRASS_BLOCK)", !!opSaid && /GRASS_BLOCK/.test(opSaid[2]), opSaid ? opSaid[2] : "no message");
      run(`deop ${name}`);
    }
    await sleep(3000);
  } catch (e) {
    check("path finished without an error", false, e.message);
  }
  console.log("\nTIMELINE (seconds since join, kind, text):");
  for (const s of seen) console.log(s.join("\t"));
  console.log(`\n${pass}/${total} passed`);
  bot.quit(); setTimeout(() => process.exit(pass === total ? 0 : 1), 500);
});
bot.on("kicked", r => { console.log("kicked: " + JSON.stringify(r)); process.exit(2); });
bot.on("error", e => { console.log("error: " + e.message); });
