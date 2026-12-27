// The Supporter path's own faults, found by walking it as a player (27 December). Needs tools/kofi-requests running on
// a NEW database (delete requests.db first) with the plugin's secret, and plugins/Block4Block/supportcodes.yml holding
// grants applied under an older one. B4B_CONSOLE, B4B_LOG, B4B_PORT, B4B_KOFI_TOKEN, B4B_SERVICE as in autograntbot.js.
const mineflayer = require("mineflayer");
const fs = require("fs");
const run = c => fs.appendFileSync(process.env.B4B_CONSOLE, c + "\n");
const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, total = 0;
const check = (n, ok, info = "") => { total++; if (ok) pass++; console.log((ok ? "PASS " : "FAIL ") + n + (info !== "" ? "  (" + info + ")" : "")); };
const service = process.env.B4B_SERVICE || "http://127.0.0.1:8765", tag = String(Date.now() % 1e5);
const month = 30 * 86400000, ago = ms => new Date(Date.now() - ms).toISOString();
const thanks = b => b.said.filter(m => /Thank you for supporting/.test(m)).length;
const waitFor = async (pred, ms) => { const end = Date.now() + ms; while (Date.now() < end) { if (pred()) return true; await sleep(500); } return false; };

async function pay(txn, message, email, timestamp) {
  const d = { verification_token: process.env.B4B_KOFI_TOKEN || "TESTTOK", type: "Subscription", kofi_transaction_id: tag + txn, from_name: "Payer", email: email + tag + "@example.com", message, timestamp };
  const r = await fetch(service + "/hooks/kofi", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: "data=" + encodeURIComponent(JSON.stringify(d)) });
  return r.text();
}
async function join(name) {
  const b = mineflayer.createBot({ host: "127.0.0.1", port: Number(process.env.B4B_PORT || 25577), username: name + tag, auth: "offline", version: process.env.B4B_VERSION || "26.3" });
  b.said = []; b.on("messagestr", m => b.said.push(m));
  await new Promise((r, no) => { b.once("spawn", r); b.once("kicked", no); });
  await sleep(3000);
  b.code = null;
  for (let i = 0; i < 3 && !b.code; i++) { b.chat("/support"); await sleep(1500); b.code = (b.said.join("\n").match(/Your code: (B4B-\w{4})/) || [])[1]; }
  return b;
}

(async () => {
  try {
    const [me, kid, col] = await Promise.all([join("PathMe"), join("PathKid"), join("PathCol")]);
    run(`b4bsupporter grant ${col.username} prefix 3`); await sleep(1500);
    col.chat("/supporter color blue"); await sleep(1500);
    run(`b4bsupporter info ${col.username}`); await sleep(1500);
    const ends = fs.readFileSync(process.env.B4B_LOG, "utf8").match(new RegExp(col.username + ": prefix, until (\\S+?); claim-color blue, until (\\S+?)\\s")) || [];
    check("a chosen colour ends with the star, not after it", ends[1] && ends[1] === ends[2], ends[1] + " / " + ends[2]);

    await pay("1", me.code, "family", ago(month + 86400000)); await pay("2", kid.code, "family", ago(month - 86400000 * 9));
    check("the first payments on a new service database are granted", await waitFor(() => thanks(me) === 1 && thanks(kid) === 1, 75000));
    await sleep(1500);
    await pay("3", null, "family", ago(0));
    check("one email, two players: the renewal goes to the one whose month is up", await waitFor(() => thanks(me) === 2, 75000) && thanks(kid) === 1);
  } catch (e) { check("finished without an error", false, e && e.message || JSON.stringify(e)); }
  console.log(`\n${pass}/${total} passed`); process.exit(pass === total ? 0 : 1);
})();
