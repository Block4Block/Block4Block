// The /b4bhelp menu: the Supporters item is there with its text (SQ146), the other 19 items stay, and it can't be taken.
// B4B_PORT, B4B_VERSION as in the other bots.
const mineflayer = require("mineflayer");
const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, total = 0;
const check = (n, ok, info = "") => { total++; if (ok) pass++; console.log((ok ? "PASS " : "FAIL ") + n + (info !== "" ? "  (" + info + ")" : "")); };
const bot = mineflayer.createBot({ host: "127.0.0.1", port: Number(process.env.B4B_PORT || 25577), username: "Help" + Date.now() % 1e5, auth: "offline", version: process.env.B4B_VERSION || "26.3" });
const said = []; bot.on("messagestr", m => said.push(m));
bot.once("spawn", async () => {
  await sleep(4000);
  const opened = new Promise(r => bot.once("windowOpen", r)); bot.chat("/b4bhelp");
  const w = await Promise.race([opened, sleep(8000)]);
  check("the menu opens", !!w);
  if (w) {
    const items = w.slots.slice(0, 36).filter(Boolean), s = w.slots[35], text = JSON.stringify(s || "");
    check("20 items: the 19 from before and this one", items.length === 20, items.length);
    check("the last one is the star", s && s.name === "nether_star", s && s.name);
    for (const t of ["Supporters", "A Ko-fi membership gives a gold star in chat", "and a colour for your name and claims.", "Cosmetic only. Type /support."]) check("it says: " + t, text.includes(t));
    const n = said.length;
    try { await bot.clickWindow(35, 0, 0); } catch (e) { /* the server refuses the click */ }
    await sleep(1500);
    check("clicking it posts nothing in chat", said.length === n, said.slice(n).join(" / "));
    bot.closeWindow(w); await sleep(1000);
    check("nobody can take it", !bot.inventory.items().some(i => i.name === "nether_star"));
    bot.chat("/b4bhelp"); const w2 = await Promise.race([new Promise(r => bot.once("windowOpen", r)), sleep(8000)]);
    check("it is still in the menu", w2 && w2.slots[35] && w2.slots[35].name === "nether_star");
  }
  console.log(`\n${pass}/${total} passed`); bot.quit(); setTimeout(() => process.exit(pass === total ? 0 : 1), 500);
});
