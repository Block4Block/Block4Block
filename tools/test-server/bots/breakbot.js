// Block for Block: breaking stone costs one stone from the hotbar, outside a claim and inside the player's own claim,
// and is refused without one. On 26.1 and later also the Golden Dandelion (Free in Claims). Each run starts on fresh
// land far out. B4B_CONSOLE = the server console input file, B4B_SERVER = the server folder (to read claimdata.yml);
// B4B_LOG = the server log (for console replies); B4B_PORT and B4B_VERSION are optional.
const mineflayer = require("mineflayer");
const fs = require("fs");
const path = require("path");
const run = c => fs.appendFileSync(process.env.B4B_CONSOLE, c + "\n");
const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, total = 0;
const check = (name, ok, info = "") => { total++; if (ok) pass++; console.log((ok ? "PASS " : "FAIL ") + name + (info !== "" ? "  (" + info + ")" : "")); };

const bot = mineflayer.createBot({ host: "127.0.0.1", port: Number(process.env.B4B_PORT || 25570), username: "VetBot",
  auth: "offline", version: process.env.B4B_VERSION || "1.21.10" });
const bar = [];
bot.on("actionBar", m => bar.push(m.toString()));
bot._client.on("system_chat", d => { if (d.isActionBar) bar.push(JSON.stringify(d.content).slice(0, 200)); });
bot.on("message", m => { const s = m.toString(); if (s.trim()) console.log("chat: " + s); });

const count = name => bot.inventory.items().filter(i => i.name === name).reduce((a, i) => a + i.count, 0);

// Golden Dandelion (26.1, SQ53: Free in Claims like the redstone objects): breaks with an empty hand, on dirt.
const golden = !/^1\./.test(process.env.B4B_VERSION || "1.21.10");
// Whether a dropped Golden Dandelion lies at that spot, asked through the console (needs B4B_LOG); it's then removed.
async function droppedAt(at) {
  const n = fs.statSync(process.env.B4B_LOG).size;
  run(`execute positioned ${at.x + 0.5} ${at.y} ${at.z + 0.5} if entity @e[type=item,distance=..2,nbt={Item:{id:"minecraft:golden_dandelion"}}]`);
  await sleep(1500);
  const reply = fs.readFileSync(process.env.B4B_LOG).slice(n).toString("utf8");
  run(`execute positioned ${at.x + 0.5} ${at.y} ${at.z + 0.5} run kill @e[type=item,distance=..2]`);
  return /Test passed/.test(reply);
}
async function breakDandelion(at) {
  run(`setblock ${at.x} ${at.y - 1} ${at.z} dirt`); run(`setblock ${at.x} ${at.y} ${at.z} golden_dandelion`);
  for (let i = 0; i < 50 && bot.blockAt(at)?.name !== "golden_dandelion"; i++) await sleep(100);
  await bot.unequip("hand").catch(() => {});
  bar.length = 0;
  try { await bot.dig(bot.blockAt(at), true); } catch (e) { console.log("dig: " + e.message); }
  await sleep(2000);
  // Ask the server: the bot's own view of a flower can lag after a refused break.
  const n = fs.statSync(process.env.B4B_LOG).size;
  run(`execute if block ${at.x} ${at.y} ${at.z} minecraft:golden_dandelion`);
  await sleep(1200);
  return /Test passed/.test(fs.readFileSync(process.env.B4B_LOG).slice(n).toString("utf8")) ? "golden_dandelion" : "air";
}

// The 26.2 blocks (SQ58, SQ59, SQ61, SQ64): sulfur, potent sulfur and the spike cost one and drop nothing; natural
// cinnabar is Free in Claims. Placed with commands, broken with the pickaxe; the block and drops asked from the server.
const v262 = !/^1\./.test(process.env.B4B_VERSION || "1.21.10") && !/^26\.1/.test(process.env.B4B_VERSION || "");
const v263 = v262 && !/^26\.2/.test(process.env.B4B_VERSION || "");
async function serverHas(test) {
  const n = fs.statSync(process.env.B4B_LOG).size;
  run(test); await sleep(1200);
  return /Test passed/.test(fs.readFileSync(process.env.B4B_LOG).slice(n).toString("utf8"));
}
// The 26.3 blocks (SQ68-SQ71 and the ones that follow an existing rule): what each needs under or beside it to stay.
const SUPPORT = { red_shrub: "grass_block", poplar_sapling: "grass_block" };
const STATE = { sulfur_spike: "[vertical_direction=up,thickness=tip]", shelf_mushroom: "[facing=north]",
  straw_bed: "[part=foot,facing=north]" };
async function breakNew(name, at) {
  const state = STATE[name] || "";
  run(`setblock ${at.x} ${at.y - 1} ${at.z} ${SUPPORT[name] || "stone_bricks"}`);
  if (name === "shelf_mushroom") run(`setblock ${at.x} ${at.y} ${at.z + 1} stone_bricks`);   // it hangs on the block behind it
  run(`setblock ${at.x} ${at.y} ${at.z} ${name}${state}`);
  if (name === "straw_bed") run(`setblock ${at.x} ${at.y} ${at.z - 1} straw_bed[part=head,facing=north]`);
  for (let i = 0; i < 50 && bot.blockAt(at)?.name !== name; i++) await sleep(100);
  const pick = bot.inventory.items().find(i => i.name === "iron_pickaxe");
  if (pick) await bot.equip(pick, "hand");
  bar.length = 0;
  try { await bot.dig(bot.blockAt(at), true); } catch (e) { console.log("dig: " + e.message); }
  await sleep(1800);
  const still = await serverHas(`execute if block ${at.x} ${at.y} ${at.z} minecraft:${name}`);
  const dropped = await serverHas(`execute positioned ${at.x + 0.5} ${at.y} ${at.z + 0.5} if entity @e[type=item,distance=..2,nbt={Item:{id:"minecraft:${name}"}}]`);
  run(`execute positioned ${at.x + 0.5} ${at.y} ${at.z + 0.5} run kill @e[type=item,distance=..2]`);
  return { left: still ? name : "air", dropped };
}

async function breakStone(at) {
  run(`setblock ${at.x} ${at.y} ${at.z} stone`);
  for (let i = 0; i < 50 && bot.blockAt(at)?.name !== "stone"; i++) await sleep(100);
  const pick = bot.inventory.items().find(i => i.name === "iron_pickaxe");
  if (pick) await bot.equip(pick, "hand");
  bar.length = 0;
  try { await bot.dig(bot.blockAt(at), true); } catch (e) { console.log("dig: " + e.message); }
  await sleep(1500);
  return bot.blockAt(at)?.name;
}

bot.once("spawn", async () => {
  await sleep(2000);
  run("gamemode survival VetBot"); run("clear VetBot"); run("effect give VetBot haste 600 5 true"); await sleep(800);
  // Fresh land, away from claims made by earlier runs: a spread can fail over the ocean, so try a few places and
  // make sure the claim cell (3x3 chunks) the bot lands in is unclaimed.
  const claimed = () => fs.readFileSync(path.join(process.env.B4B_SERVER, "plugins/Block4Block/claimdata.yml"), "utf8");
  const cellOf = v => "NORMAL|" + Math.floor(Math.floor(v.x) / 48) + "," + Math.floor(Math.floor(v.z) / 48) + ":";
  for (let tries = 0; tries < 8; tries++) {
    const X = 3000 + Math.floor(Math.random() * 40) * 480, Z = -3000 - Math.floor(Math.random() * 40) * 480;
    const before = bot.entity.position.clone();
    // X and Z are cell centres (3000 and 480 are 24 and 0 mod 48). Land within a block of the centre: the lectern
    // (2 west) and the test blocks (up to 3 away) must share the claim cell. A spread of 40 once put them in two cells.
    run(`execute in minecraft:overworld run spreadplayers ${X} ${Z} 0 1 false VetBot`);
    for (let i = 0; i < 60 && bot.entity.position.distanceTo(before) < 100; i++) await sleep(100);
    if (bot.entity.position.distanceTo(before) >= 100 && !claimed().includes(cellOf(bot.entity.position))) break;
  }
  await sleep(2000);
  const p = bot.entity.position.floored();
  console.log("starting at " + p + " (" + cellOf(p) + " unclaimed: " + !claimed().includes(cellOf(p)) + ")");
  run(`fill ${p.x - 4} ${p.y - 1} ${p.z - 4} ${p.x + 4} ${p.y - 1} ${p.z + 4} stone_bricks`);
  run(`fill ${p.x - 4} ${p.y} ${p.z - 4} ${p.x + 4} ${p.y + 3} ${p.z + 4} air`);
  run("give VetBot iron_pickaxe"); await sleep(600);
  run("give VetBot stone 5"); await sleep(1200);

  // Outside a claim.
  let left = await breakStone(p.offset(2, 0, 0));
  check("outside a claim: the stone breaks", left === "air", left);
  check("outside a claim: it costs one stone", count("stone") === 4, "stone in inventory: " + count("stone"));

  run("clear VetBot stone"); await sleep(800);
  left = await breakStone(p.offset(2, 0, 1));
  check("outside a claim, no stone: the break is refused", left === "stone", left + "; " + bar.join(" | "));

  if (golden) {
    run("give VetBot golden_dandelion 2"); await sleep(1200);
    let g = await breakDandelion(p.offset(-2, 0, 2));
    const dropOut = await droppedAt(p.offset(-2, 0, 2));
    check("Golden Dandelion outside a claim: costs one and drops nothing", g === "air" && count("golden_dandelion") === 1 && !dropOut, g + "; in inventory: " + count("golden_dandelion") + "; dropped: " + dropOut);
    run("clear VetBot golden_dandelion"); await sleep(800);
    g = await breakDandelion(p.offset(-2, 0, 3));
    check("Golden Dandelion outside a claim, none in the hotbar: refused", g === "golden_dandelion", g + "; " + bar.join(" | "));
  }

  if (v262) {
    const NEW = ["sulfur", "cinnabar", "sulfur_spike", "potent_sulfur"];
    for (const [i, name] of NEW.entries()) {
      run(`give VetBot ${name} 2`); await sleep(1200);
      const r = await breakNew(name, p.offset(-3, 0, -3 + i));
      check(`${name} outside a claim: costs one and drops nothing`, r.left === "air" && count(name) === 1 && !r.dropped, r.left + "; in inventory: " + count(name) + "; dropped: " + r.dropped);
      run(`clear VetBot ${name}`); await sleep(800);
    }
    for (const [i, name] of ["sulfur", "cinnabar"].entries()) {
      const r = await breakNew(name, p.offset(-4, 0, -3 + i));
      check(`${name} outside a claim, none in the hotbar: refused`, r.left === name, r.left + "; " + bar.join(" | "));
    }
  }

  // The 26.3 checks all use one spot two blocks away: farther ones, past other test blocks, were ignored by 26.3.
  const spot = p.offset(1, 0, -2);
  if (v263) {
    // Exempt, like pale oak's logs and leaves and the other saplings: free to break with none in the hotbar.
    for (const [i, name] of ["poplar_log", "red_poplar_leaves", "poplar_sapling", "straw_bed"].entries()) {
      run(`clear VetBot ${name}`); await sleep(600);
      const r = await breakNew(name, spot);
      check(`${name} outside a claim: free to break`, r.left === "air", r.left + "; " + bar.join(" | "));
      // Since 4.18 the straw bed is free to break and drops nothing (the owner, 10 December).
      if (name === "straw_bed") check("straw_bed: drops nothing", !r.dropped && count("straw_bed") === 0, "dropped: " + r.dropped + "; in inventory: " + count("straw_bed"));
    }
    // Sleeping in a straw bed leaves it standing: the datapack turns off 26.3's destroy_on_leave (the owner, 10 December).
    {
      const foot = p.offset(-1, 0, 3), head = foot.offset(0, 0, -1);   // within reach of the bed
      run("difficulty peaceful"); run("kill @e[type=!player]");
      run(`setblock ${foot.x} ${foot.y} ${foot.z} straw_bed[part=foot,facing=north]`);
      run(`setblock ${head.x} ${head.y} ${head.z} straw_bed[part=head,facing=north]`);
      run("time set 13000"); await sleep(1500);
      // A right-click, as mineflayer's bot.sleep doesn't know the straw bed is a bed. The bot alone sleeping skips the
      // night, and it gets up when morning comes: then vanilla 26.3 would take the bed away.
      try { await bot.activateBlock(bot.blockAt(foot)); } catch (e) { console.log("sleep: " + e.message); }
      let morning = false;
      for (let i = 0; i < 30 && !morning; i++) { await sleep(1000); morning = bot.time.timeOfDay < 12000; }
      await sleep(1500);
      const stands = await serverHas(`execute if block ${foot.x} ${foot.y} ${foot.z} minecraft:straw_bed if block ${head.x} ${head.y} ${head.z} minecraft:straw_bed`);
      check("straw_bed: still there after a night's sleep", morning && stands, "slept through the night: " + morning + "; bed stands: " + stands);
      run("time set 1000"); run("difficulty easy"); await sleep(600);
    }
    // What they dropped would fill the hotbar, which the next checks pay from.
    for (const drop of ["poplar_log", "poplar_sapling", "straw_bed", "stick", "apple"]) run(`clear VetBot ${drop}`);
    await sleep(800);
    // Cost one, drop nothing: poplar's crafted forms, the wool and concrete slabs and stairs, the red shrub (SQ69),
    // and the shelf mushroom outside claims (SQ70).
    for (const [i, name] of ["poplar_planks", "white_wool_stairs", "white_concrete_slab", "red_shrub", "shelf_mushroom"].entries()) {
      run(`give VetBot ${name} 2`); await sleep(1200);
      const r = await breakNew(name, spot);
      check(`${name} outside a claim: costs one and drops nothing`, r.left === "air" && count(name) === 1 && !r.dropped, r.left + "; in inventory: " + count(name) + "; dropped: " + r.dropped);
      run(`clear VetBot ${name}`); await sleep(800);
    }
    const r = await breakNew("red_shrub", spot);
    check("red_shrub outside a claim, none in the hotbar: refused", r.left === "red_shrub", r.left + "; " + bar.join(" | "));
  }

  // Claim the area: a lectern with a claim book.
  const lec = p.offset(-2, 0, 0);
  run(`setblock ${lec.x} ${lec.y} ${lec.z} lectern`);
  run('give VetBot written_book[written_book_content={title:"Claim",author:"VetBot",pages:["claim\\nVetBot"]}]');
  run("give VetBot stone 5"); await sleep(1500);
  const book = bot.inventory.items().find(i => i.name === "written_book");
  if (book) await bot.equip(book, "hand");
  await bot.lookAt(lec.offset(0.5, 0.9, 0.5)); await sleep(300);
  try { await bot.activateBlock(bot.blockAt(lec)); } catch (e) { console.log("lectern: " + e.message); }
  await sleep(2000);
  // The claim this run made: the landing cell was unclaimed, so its entry must exist now with VetBot as a member
  // (an old VetBot claim elsewhere in the file used to pass this check).
  const claims = claimed();
  const at = claims.indexOf(cellOf(p));
  const entry = at < 0 ? "" : claims.slice(at, at + 400).split(/\n(?=\S)/)[0];
  check("the lectern with the claim book claims this run's cell", /members: VetBot/.test(entry), cellOf(p) + " " + entry.replace(/\s+/g, " ").slice(0, 120));
  const cells = [lec, p.offset(1, 0, -2), p.offset(2, 0, 2), p.offset(2, 0, 3), p.offset(3, 0, -3), p.offset(3, 0, -2)].map(cellOf);
  check("the lectern and every test block inside the claim share one cell", cells.every(c => c === cellOf(p)), cells.join(" "));

  // Inside the bot's own claim: stone isn't Free in Claims, so it still costs one.
  left = await breakStone(p.offset(2, 0, 2));
  check("inside your own claim: the stone breaks", left === "air", left);
  check("inside your own claim: it costs one stone", count("stone") === 4, "stone in inventory: " + count("stone"));

  if (golden) {
    run("clear VetBot golden_dandelion"); await sleep(800);
    const g = await breakDandelion(p.offset(2, 0, 3));
    const dropIn = await droppedAt(p.offset(2, 0, 3));
    check("Golden Dandelion inside your own claim: free, and it drops itself", g === "air" && dropIn, g + "; dropped: " + dropIn + "; " + bar.join(" | "));
  }

  if (v262) {
    run("give VetBot cinnabar 2"); await sleep(1200);
    let r = await breakNew("cinnabar", p.offset(3, 0, -3));
    check("cinnabar inside your own claim: free, and it drops itself", r.left === "air" && count("cinnabar") === 2 && r.dropped, r.left + "; in inventory: " + count("cinnabar") + "; dropped: " + r.dropped);
    run("give VetBot sulfur 2"); await sleep(1200);
    r = await breakNew("sulfur", p.offset(3, 0, -2));
    check("sulfur inside your own claim: still costs one and drops nothing", r.left === "air" && count("sulfur") === 1 && !r.dropped, r.left + "; in inventory: " + count("sulfur") + "; dropped: " + r.dropped);
  }

  if (v263) {
    // Free in Claims: the shelf mushroom (SQ70), since 4.16 the raw ore blocks and resin (SQ74-SQ77), and since 4.17
    // the plain and exposed lightning rods, which a typo had left out (SQ82).
    for (const [i, name] of ["shelf_mushroom", "raw_copper_block", "raw_iron_block", "raw_gold_block", "resin_block",
                             "lightning_rod", "exposed_lightning_rod"].entries()) {
      run(`give VetBot ${name} 2`); await sleep(1200);
      const r = await breakNew(name, spot);
      check(`${name} inside your own claim: free, and it drops itself`, r.left === "air" && count(name) === 2 && r.dropped, r.left + "; in inventory: " + count(name) + "; dropped: " + r.dropped);
      run(`clear VetBot ${name}`); await sleep(800);
    }
    // Not Free in Claims since 4.16 (SQ78): the concrete slabs and stairs cost one and drop nothing in your claim too.
    run("give VetBot white_concrete_slab 2"); await sleep(1200);
    const c = await breakNew("white_concrete_slab", spot);
    check("white_concrete_slab inside your own claim: costs one and drops nothing", c.left === "air" && count("white_concrete_slab") === 1 && !c.dropped, c.left + "; in inventory: " + count("white_concrete_slab") + "; dropped: " + c.dropped);
    run("clear VetBot white_concrete_slab"); await sleep(800);
  }

  console.log(pass + " of " + total + " checks passed.");
  bot.quit(); setTimeout(() => process.exit(0), 500);
});
