// A Supporter's look ends when the paid time does, and the player can find out why. Start the server with
// supporters.yml holding B4B_NAME (offline UUID) with prefix and claim-color until B4B_UNTIL (epoch ms), a minute or two
// ahead. B4B_CONSOLE, B4B_LOG, B4B_PORT as in autograntbot.js.
const mineflayer = require("mineflayer");
const fs = require("fs");
const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, total = 0;
const check = (n, ok, info = "") => { total++; if (ok) pass++; console.log((ok ? "PASS " : "FAIL ") + n + (info !== "" ? "  (" + info + ")" : "")); };
const name = process.env.B4B_NAME, until = Number(process.env.B4B_UNTIL), said = [];
const log = () => fs.readFileSync(process.env.B4B_LOG, "utf8");
const line = t => (log().split("\n").reverse().find(l => l.includes("> " + t)) || "").replace(/\u001b\[[0-9;]*m/g, "").trim();
const bot = mineflayer.createBot({ host: "127.0.0.1", port: Number(process.env.B4B_PORT || 25577), username: name, auth: "offline", version: process.env.B4B_VERSION || "26.3" });
bot.on("messagestr", m => said.push(m));
bot.once("spawn", async () => {
  await sleep(4000);
  check("the look is on while paid", Date.now() < until);
  bot.chat("while paid"); await sleep(1500); check("star in chat while paid", /✦ <|. <\w/.test(line("while paid")) && !/INFO\]: <|INFO\]: \[Not Secure\] </.test(line("while paid")), line("while paid"));
  await sleep(Math.max(0, until - Date.now()) + 3000); const n = said.length;
  bot.chat("after the end"); await sleep(1500); check("no star once the time is up", /INFO\]: (\[Not Secure\] )?</.test(line("after the end")), line("after the end"));
  bot.chat("/support"); await sleep(2000); check("/support no longer says Supporter until", !said.slice(n).some(m => /You're a Supporter/.test(m)));
  bot.chat("/supporter color cyan"); await sleep(1500); check("choosing a colour is off again", said.slice(n).some(m => /part of the Supporter membership/.test(m)));
  console.log("  told at the end without asking: " + (said.slice(n).filter(m => /ended|expired|ran out/i.test(m)).join(" / ") || "nothing"));
  console.log(`\n${pass}/${total} passed`); bot.quit(); setTimeout(() => process.exit(pass === total ? 0 : 1), 500);
});
