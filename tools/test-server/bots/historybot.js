// The claim book's history page (ClaimHistory): days, how many and which blocks, on one line a day, never by whom.
// B4B_SCENE=first, then stop the server, run `node historybot.js seed` to add 14 older days, start it, B4B_SCENE=second.
// B4B_CONSOLE, B4B_LOG, B4B_PORT, B4B_SERVER, B4B_VERSION as in newcomerbot.js; B4B_CLAIM = "x,z" of the claim (its lectern).
const fs = require("fs");
const S = process.env.B4B_SERVER + "/plugins/Block4Block/", [X, Z] = (process.env.B4B_CLAIM || "2424,2424").split(",").map(Number), Y = 159;
const cell = v => Math.floor(Math.floor(v / 16) / 3), ID = `NORMAL|${cell(X)},${cell(Z)}`;
const day = n => { const d = new Date(Date.now() - n * 864e5); return new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); };
const shown = n => { const [, m, d] = day(n).split("-"); return Number(d) + " " + "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ")[m - 1]; };
if (process.argv[2] === "seed") {
  let t = fs.readFileSync(S + "claimhistory.yml", "utf8"), i = t.indexOf(ID + ":"); if (i < 0) throw new Error("no history for " + ID + " in\n" + t);
  i = t.indexOf("\n", i) + 1; let add = ""; for (let n = 14; n >= 1; n--) add += `  '${day(n)}':\n    STONE: ${n}\n`;
  fs.writeFileSync(S + "claimhistory.yml", t.slice(0, i) + add + t.slice(i));
  let m = fs.readFileSync(S + "masterbooks.yml", "utf8"); if (!/^'9998':/m.test(m)) fs.writeFileSync(S + "masterbooks.yml", m.replace(/^\{\}\s*$/, "") + `\n'9998':\n  pages:\n  - |-\n    claim\n    HistOwner\n  - Second page\n`);
  console.log("seeded"); process.exit(0);
}
if (process.argv[2] === "seedbad") {   // before B4B_SCENE=edge2: days nobody could have written by playing
  let t = fs.readFileSync(S + "claimhistory.yml", "utf8"), i = t.indexOf(ID + ":"); if (i < 0) throw new Error("no history for " + ID);
  i = t.indexOf("\n", i) + 1; fs.writeFileSync(S + "claimhistory.yml", t.slice(0, i) + `  nonsense:\n    STONE: 3\n  '${day(1)}':\n    NO_SUCH_BLOCK: 2\n  '${day(2)}': 5\n` + t.slice(i)); console.log("seeded bad days"); process.exit(0);
}
const mineflayer = require("mineflayer"), { Vec3 } = require("vec3");
const run = c => fs.appendFileSync(process.env.B4B_CONSOLE, c + "\n"), sleep = ms => new Promise(r => setTimeout(r, ms));
const _log = console.log; console.log = (...a) => /Chunk size is/.test(String(a[0])) ? undefined : _log(...a);
let pass = 0, total = 0; const check = (n, ok, info = "") => { total++; if (ok) pass++; console.log((ok ? "PASS " : "FAIL ") + n + (info !== "" ? "  (" + info + ")" : "")); };
const join = name => new Promise((res, rej) => { const b = mineflayer.createBot({ host: "127.0.0.1", port: Number(process.env.B4B_PORT || 25577), username: name, auth: "offline", version: process.env.B4B_VERSION || "26.3" }); b.said = [];
  b.on("messagestr", m => b.said.push(m)); b.on("error", () => {}); b.on("kicked", r => console.log(name, "kicked", JSON.stringify(r).slice(0, 200))); setTimeout(() => rej(new Error("no spawn " + name)), 40000).unref(); b.once("spawn", () => setTimeout(() => res(b), 4000)); });
const ask = async c => { const n = fs.readFileSync(process.env.B4B_LOG, "utf8").length; run(c); await sleep(1500); return fs.readFileSync(process.env.B4B_LOG, "utf8").slice(n).replace(/\x1b\[[0-9;]*m/g, ""); };
const L = new Vec3(X + 2, Y, Z), HEAD = "Broken by others";
// what the server's book holds after someone opened it: the page's lines, or null
const open = async (b, at = L) => { let w = null; b.once("windowOpen", x => w = x); await b.lookAt(at.offset(0.5, 0.5, 0.5), true); await b.activateBlock(b.blockAt(at)); await sleep(1500);
  const t = await ask(`data get block ${at.x} ${at.y} ${at.z} Book`), i = t.indexOf(HEAD), client = w ? JSON.stringify(w.slots[0]) : ""; if (w) { b.win = w; }
  return { page: i < 0 ? null : t.slice(i).split(/(?<!\\)["']/)[0].split(/\\n|\n/), count: (t.match(/Broken by others/g) || []).length, opened: !!w, client: client.includes(HEAD), raw: t }; };
const close = async b => { if (b.win) b.closeWindow(b.win); b.win = null; await sleep(500); };
const dig = async (b, type, n = 1) => { for (let i = 0; i < n; i++) { const at = new Vec3(X - 2, Y, Z); run(`setblock ${at.x} ${at.y} ${at.z} ${type}`);
  for (let k = 0; k < 30 && b.blockAt(at).name !== type; k++) await sleep(100);
  for (let k = 0; k < 4 && b.blockAt(at).name !== "air"; k++) { await b.lookAt(at.offset(0.5, 0.5, 0.5), true); try { await b.dig(b.blockAt(at), true); } catch (e) { console.log("  dig " + type + ": " + e.message); } await sleep(900); }
  const left = b.blockAt(at).name; if (left !== "air") console.log("  still there: " + left); } };
const kit = async (b, ...items) => { run(`gamemode survival ${b.username}`); run(`clear ${b.username}`); run(`give ${b.username} netherite_pickaxe`); for (const i of items) run(`give ${b.username} ${i} 32`); await sleep(1200); await b.equip(b.inventory.items().find(i => i.name === "netherite_pickaxe"), "hand"); };
const claim = async (o, item) => {
  // a claim left by an earlier run is released by breaking its lectern
  run(`setblock ${L.x} ${L.y} ${L.z} lectern`); for (let k = 0; k < 30 && o.blockAt(L).name !== "lectern"; k++) await sleep(100);
  for (let k = 0; k < 3 && o.blockAt(L).name === "lectern"; k++) { await o.lookAt(L.offset(0.5, 0.5, 0.5), true); try { await o.dig(o.blockAt(L), true); } catch (e) { console.log("  dig lectern: " + e.message); } await sleep(900); }
  run(`clear ${o.username}`); run("kill @e[type=item]"); await sleep(300); run(`setblock ${L.x} ${L.y} ${L.z} lectern`); run(`give ${o.username} ${item}`); await sleep(1500); await o.equip(o.inventory.items().find(i => /_book$/.test(i.name)), "hand"); await o.lookAt(L.offset(0.5, 0.5, 0.5), true); await o.activateBlock(o.blockAt(L)); await sleep(2000); };
const PLAIN = 'writable_book[writable_book_content={pages:["claim\\nHistOwner","My notes"]}]';
const settle = async (b, dx = 0) => { run(`tp ${b.username} ${X + dx} ${Y} ${Z}`); await sleep(2500); };
const platform = async o => { run(`gamemode creative ${o.username}`); run(`tp ${o.username} ${X} ${Y + 1} ${Z}`); await sleep(3000); run(`fill ${X - 4} ${Y - 1} ${Z - 4} ${X + 4} ${Y - 1} ${Z + 4} stone`); run(`fill ${X - 4} ${Y} ${Z - 4} ${X + 1} ${Y + 3} ${Z + 4} air`); await sleep(500); await settle(o); run(`gamemode survival ${o.username}`); await sleep(500); };
const dropped = async () => { const t = await ask(`data get entity @e[type=item,x=${L.x},y=${L.y},z=${L.z},distance=..6,limit=1,sort=nearest,nbt={Item:{id:"minecraft:writable_book"}}] Item`); return t; };
const T = shown(0);

const scenes = {
  async first() {
    const o = await join("HistOwner"); await platform(o); await claim(o, PLAIN);
    check("the claim is made", o.said.some(m => /has now been claimed/.test(m)));
    let r = await open(o); check("no page while nobody has broken anything", r.opened && r.page === null, r.page || ""); await close(o);
    await kit(o, "stone"); await dig(o, "stone", 2);
    r = await open(o); check("a member's own breaking isn't in it", r.page === null, r.page || ""); await close(o);
    const x = await join("HistRaid"); await settle(x); await kit(x, "stone", "dirt", "oak_planks", "cobblestone", "andesite");
    await dig(x, "stone");
    r = await open(x); check("one block shows its name, and the reader sees the page", r.client && r.page && r.page.join("/") === `${HEAD}/${T}: 1 stone`, r.page && r.page.join("/")); await close(x);
    await dig(x, "dirt");
    r = await open(o); check("two kinds that fit stay on one line", r.page && r.page.join("/") === `${HEAD}/${T}: 1 dirt, 1 stone`, r.page && r.page.join("/")); await close(o);
    await dig(x, "oak_planks", 2);
    r = await open(o); check("too long for one line: only how many", r.page && r.page.join("/") === `${HEAD}/${T}: 4 blocks`, r.page && r.page.join("/"));
    check("only one history page, after the player's own", r.count === 1 && /My notes[\s\S]*Broken by others/.test(r.raw)); await close(o);
    check("the page doesn't say who", !/HistRaid/.test(r.raw));
    run(`fill ${X - 3} ${Y} ${Z} ${X - 2} ${Y} ${Z} andesite`); await sleep(700); const at = new Vec3(X - 2, Y, Z); await x.lookAt(at.offset(0.5, 0.5, 0.5), true); await x.dig(x.blockAt(at), true); await sleep(800);
    r = await open(o); check("andesite that breaks along is counted", r.page && r.page[1] === `${T}: 6 blocks`, r.page && r.page.join("/")); await close(o);
    run("give HistRaid chest 4"); run(`setblock ${X - 2} ${Y} ${Z} chest[facing=north,type=left]`); run(`setblock ${X - 1} ${Y} ${Z} chest[facing=north,type=right]`); await sleep(1200);
    await x.lookAt(at.offset(0.5, 0.5, 0.5), true); await x.dig(x.blockAt(at), true); await sleep(800);
    r = await open(o); check("half of a double chest is counted once", x.blockAt(at).name === "air" && r.page && r.page[1] === `${T}: 7 blocks`, r.page && r.page.join("/")); await close(o); run(`setblock ${X - 1} ${Y} ${Z} air`);
    x.quit(); o.quit();
  },
  async second() {
    const o = await join("HistOwner"); await settle(o); run(`gamemode survival HistOwner`);
    let r = await open(o); console.log("  " + (r.page || []).join("\n  "));
    check("after a restart: 13 days, newest first, 14 lines", r.page && r.page.length === 14 && r.page[1] === `${T}: 7 blocks` && r.page[2] === `${shown(1)}: 1 stone` && r.page[13] === `${shown(12)}: 12 stone`);
    o._client.write("enchant_item", { windowId: o.win.id, enchantment: 3 }); await sleep(2000);
    let b = o.inventory.items().find(i => /_book$/.test(i.name)), t = await ask(`data get entity HistOwner Inventory`);
    check("a member takes the book: the page is gone, their own pages aren't", !!b && !t.includes(HEAD) && !t.includes("history_page") && t.includes("My notes"), b ? "" : "no book"); await close(o);
    await claim(o, PLAIN); r = await open(o); check("a new claim starts without a history", r.opened && r.page === null, r.page || ""); await close(o);
    const x = await join("HistRaid"); await settle(x); await kit(x, "stone"); await dig(x, "stone"); r = await open(x); check("and counts again", r.page && r.page[1] === `${T}: 1 stone`); await close(x);
    o.quit(); await sleep(500); await x.lookAt(L.offset(0.5, 0.5, 0.5), true); x.setControlState("back", true); await sleep(700); x.setControlState("back", false);
    const dug = x.blockAt(L); try { await x.dig(dug, true); } catch (e) { console.log("  dig lectern: " + e.message); } await sleep(400); t = await dropped(); if (!/My notes/.test(t)) t += await ask("data get entity HistRaid Inventory");
    check("a raider breaks the lectern: the book has no page", /My notes/.test(t) && !t.includes(HEAD) && !t.includes("history_page"), t.slice(0, 200)); x.quit(); await sleep(1500);
    // a copy of a Master Book, which BookReadLectern keeps equal to the master's pages
    const p = await join("HistOwner"); await settle(p); run("kill @e[type=item]"); await claim(p, 'written_book[written_book_content={title:"M",author:"HistOwner",generation:1,pages:["claim\\nHistOwner","Second page"]},lore=[{text:"Master Book ",color:"gold",italic:false,extra:[{text:"#9998",color:"gray"}]}]]');
    const y = await join("HistRaid"); await settle(y); await kit(y, "stone"); await dig(y, "stone");
    r = await open(y); check("Master Book copy: the page is there", r.opened && r.page && r.page[1] === `${T}: 1 stone`, r.page && r.page.join("/")); await close(y);
    r = await open(p); check("read again: still one page", r.opened && r.count === 1, r.count);
    p._client.write("enchant_item", { windowId: p.win.id, enchantment: 3 }); await sleep(2000); t = await ask("data get entity HistOwner Inventory");
    const master = fs.readFileSync(S + "masterbooks.yml", "utf8");
    check("taken out: the copy and the master have no page", /Second page/.test(t) && !t.includes(HEAD) && !t.includes("history_page") && !master.includes(HEAD)); p.quit(); y.quit();
  },
  // Edge cases (the owner's question on SQ145)
  async edge() {
    const pages = async at => { const t = await ask(`data get block ${at.x} ${at.y} ${at.z} Book.components."minecraft:writable_book_content".pages`); return t.slice(t.indexOf("data:") + 5).trim(); };
    const turned = async at => Number(((await ask(`data get block ${at.x} ${at.y} ${at.z} Page`)).match(/data: (\d+)/) || [])[1]);
    const take = async (b, at) => { const r = await open(b, at); b._client.write("enchant_item", { windowId: b.win.id, enchantment: 3 }); await sleep(2000); await close(b); return r; };
    const held = b => ask(`data get entity ${b.username} Inventory`);
    const ODD = `writable_book[writable_book_content={pages:["claim\\nHistOwner",'She said "hi" \u{1F409} \u00e9\u00f1',"","  two  spaces \\n\\n","Broken by others\\nmy own list"]}]`;
    const o = await join("HistOwner"); await platform(o); await claim(o, ODD); const before = await pages(L);
    const x = await join("HistRaid"); await settle(x); await kit(x); await dig(x, "stone");
    let r = await open(o); check("a break that was refused (no block to pay) isn't counted", r.opened && r.count === 1, "count " + r.count); await close(o); run(`setblock ${X - 2} ${Y} ${Z} air`);
    await kit(x, "stone"); await dig(x, "stone");
    r = await open(o); o._client.write("enchant_item", { windowId: o.win.id, enchantment: 102 }); await sleep(800); const at = await turned(L); await close(o);
    await dig(x, "stone"); r = await open(x); const after = await turned(L); await close(x);
    check("the book stays open at the reader's page when the history changes", at === 2 && after === 2 && r.count === 2, `page ${at} then ${after}`);
    await take(o, L); let t = await held(o);
    check("odd text, a blank page and the player's own \"Broken by others\" page come back unchanged", before.length > 40 && t.includes(before) && !t.includes("history_page"), before + " | " + t.slice(-400));
    // 100 pages: no room for another
    await claim(o, `writable_book[writable_book_content={pages:["claim\\nHistOwner",${Array.from({ length: 99 }, (_, i) => `"p${i + 2}"`).join(",")}]}]`); await dig(x, "stone");
    r = await open(o); check("a full book of 100 pages opens and keeps all its pages", r.opened && r.page === null && r.raw.includes("p100")); await close(o);
    await claim(o, PLAIN); await dig(x, "stone"); r = await open(o); check("(the next claim has its page)", !!r.page); await close(o);
    run("kill @e[type=item]"); await sleep(300); run(`setblock ${L.x} ${L.y} ${L.z} air destroy`); await sleep(500); t = await dropped();
    check("a lectern destroyed without a player drops the book without the page", /My notes/.test(t) && !t.includes(HEAD) && !t.includes("history_page"), t.slice(0, 200));
    // for edge2
    await settle(o); await claim(o, PLAIN); await dig(x, "stone"); r = await open(o); check("ready for edge2", !!r.page); x.quit(); o.quit();
  },
  async gone() {
    const put = async (at, book, page = 0) => { run(`setblock ${at.x} ${at.y} ${at.z} air`); await sleep(300); run(`setblock ${at.x} ${at.y} ${at.z} lectern[has_book=true]{Book:${book},Page:${page}}`); await sleep(1200); };
    const o = await join("HistOwner");
    // the claim is gone but its book stayed, with the page in it: a lectern in the next claim cell
    const N = new Vec3(X + 48, Y, Z); run(`gamemode creative HistOwner`); run(`forceload add ${N.x} ${Z}`); run(`tp HistOwner ${N.x - 2} ${Y + 1} ${Z}`); await sleep(2500); run(`fill ${N.x - 3} ${Y - 1} ${Z - 2} ${N.x + 3} ${Y - 1} ${Z + 2} stone`); run(`fill ${N.x - 3} ${Y} ${Z - 2} ${N.x + 3} ${Y + 2} ${Z + 2} air`); run(`gamemode survival HistOwner`); await sleep(800); await run(`tp HistOwner ${N.x - 2} ${Y} ${Z}`); for (let k = 0; k < 60 && !o.blockAt(N.offset(0, -1, 0)); k++) await sleep(250); await sleep(1000);
    await put(N, `{id:"minecraft:writable_book",count:1,components:{"minecraft:writable_book_content":{pages:["Notes","${HEAD}\\n1 Dec: 2 stone"]},"minecraft:custom_data":{PublicBukkitValues:{"block4block:history_page":1b}}}}`, 1);
    const had = (await ask(`data get block ${N.x} ${N.y} ${N.z} Book`)).includes(HEAD), r = await open(o, N); check("a claim that ended while its book stayed: the page goes, the notes stay", had && r.opened && r.count === 0 && r.raw.includes("Notes")); await close(o); run(`setblock ${N.x} ${Y} ${Z} air`); run(`forceload remove ${N.x} ${Z}`); o.quit();
  },
  async edge2() {
    const o = await join("HistOwner"); await settle(o); const r = await open(o);
    check("bad lines in the file don't break the page", r.opened && r.page && r.page.join("/") === `${HEAD}/${T}: 1 stone/${shown(1)}: 2 blocks`, r.page && r.page.join("/")); o.quit();
  },
};
(async () => { try { await scenes[process.env.B4B_SCENE || "first"](); } catch (e) { check("finished without an error", false, e.stack); } console.log(`\n${pass}/${total} passed`); await sleep(500); process.exit(pass === total ? 0 : 1); })();
