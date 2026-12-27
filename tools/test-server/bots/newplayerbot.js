// SQ132: one Discord message on a first join. Needs the test copy's plugins/Block4Block/new_player_webhook.txt set to
// http://127.0.0.1:8099/hook and nobody else online. B4B_LOG, B4B_PORT.
const mineflayer = require("mineflayer"), fs = require("fs"), http = require("http");
const sleep = ms => new Promise(r => setTimeout(r, ms));
const log = () => fs.readFileSync(process.env.B4B_LOG, "utf8").replace(/\u001b\[[0-9;]*m/g, "");
let pass = 0, total = 0;
const _l = console.log; console.log = (...a) => /Chunk size is/.test(String(a[0])) ? undefined : _l(...a);
const check = (n, ok, i = "") => { total++; if (ok) pass++; console.log((ok ? "PASS " : "FAIL ") + n + (i !== "" ? "  (" + i + ")" : "")); };
const uniq = p => p + "_" + Math.floor(Math.random() * 1e5);
const join = name => new Promise((ok, no) => { const b = mineflayer.createBot({ host: "127.0.0.1", port: Number(process.env.B4B_PORT || 25578), username: name, auth: "offline", version: "26.3" }); b.said = []; b.on("messagestr", m => b.said.push(m.replace(/§./g, ""))); b.once("spawn", () => ok(b)); b.on("kicked", r => no(new Error(JSON.stringify(r)))); b.on("error", () => {}); });
const hooks = []; http.createServer((q, r) => { let d = ""; q.on("data", x => d += x); q.on("end", () => { hooks.push(d); r.writeHead(204); r.end(); }); }).listen(8099, "127.0.0.1");

(async () => {
  try {
    // the first join
    const name = uniq("New"); let b = await join(name); await sleep(4000);
    let msg = null; try { msg = JSON.parse(hooks[0]); } catch (e) {}
    check("SQ132 the first join sends one message", hooks.length === 1 && msg && msg.content.replace(/\\/g, "") === name + " joined for the first time. Nobody else is on.", hooks.join(" "));
    check("SQ132 the address isn't in the log", !/8099/.test(log()));
    b.quit(); await sleep(1500); b = await join(name); await sleep(3000); check("SQ132 a second join sends nothing", hooks.length === 1); b.quit(); await sleep(1000);
  } catch (e) { check("finished without an error", false, e.stack); }
  console.log(`\n${pass}/${total} passed`); setTimeout(() => process.exit(pass === total ? 0 : 1), 500);
})();
