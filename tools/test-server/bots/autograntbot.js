// Supporter auto-grant end to end (SQ101-SQ103): a player reads their code from /support, a fake Ko-fi membership
// payment with that code reaches the request service, the plugin picks it up within a minute, the player gets the
// star and picks a colour; a renewal without a code matches by Ko-fi email; an unknown code stays unmatched.
// Needs tools/kofi-requests running locally with the same secret as plugins/Block4Block/kofi_plugin_secret.txt.
// B4B_CONSOLE, B4B_LOG (server log), B4B_SERVICE (default http://127.0.0.1:8765), B4B_KOFI_TOKEN, B4B_PORT, B4B_VERSION.
const mineflayer = require("mineflayer");
const fs = require("fs");
const run = c => fs.appendFileSync(process.env.B4B_CONSOLE, c + "\n");
const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, total = 0;
const check = (n, ok, info = "") => { total++; if (ok) pass++; console.log((ok ? "PASS " : "FAIL ") + n + (info !== "" ? "  (" + info + ")" : "")); };
const name = "Fan" + Math.floor(Math.random() * 1e4);
const service = process.env.B4B_SERVICE || "http://127.0.0.1:8765";
const chat = [];
const waitFor = async (pred, ms) => { const end = Date.now() + ms; while (Date.now() < end) { if (pred()) return true; await sleep(500); } return false; };
const logHas = re => re.test(fs.readFileSync(process.env.B4B_LOG, "utf8"));

async function membership(txn, message, email) {
  const d = { verification_token: process.env.B4B_KOFI_TOKEN || "TESTTOK", type: "Subscription", kofi_transaction_id: txn,
    from_name: "Ko-fi " + name, email, message, amount: "5.00", currency: "USD", timestamp: new Date().toISOString() };
  const r = await fetch(service + "/hooks/kofi", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: "data=" + encodeURIComponent(JSON.stringify(d)) });
  return r.text();
}

const bot = mineflayer.createBot({ host: "127.0.0.1", port: Number(process.env.B4B_PORT || 25577), username: name,
  auth: "offline", version: process.env.B4B_VERSION || "26.3" });
bot.on("messagestr", m => { chat.push(m); console.log("  [chat] " + m); });

bot.once("spawn", async () => {
  try {
    await sleep(3000);
    bot.chat("/support");
    await waitFor(() => chat.some(m => /Your code: B4B-/.test(m)), 8000);
    const line = chat.find(m => /Your code: B4B-/.test(m)) || "";
    const code = (line.match(/B4B-[A-Z0-9]{4}/) || [])[0];
    check("/support shows the approved text", chat.some(m => /paid for by its players/.test(m)) && chat.some(m => /no help in raids/.test(m)));
    check("/support shows the player's code", !!code, line);
    check("/support shows the Ko-fi link", chat.some(m => /ko-fi\.com\/hasjamon/.test(m)));
    check("/support says how to fix a wrong code (SQ112)", chat.some(m => /Paid without your code, or typed it wrong\? Send this code to HasJamOn on Ko-fi/.test(m)));
    const again = chat.length; bot.chat("/support"); await sleep(1500);
    check("the code stays the same", chat.slice(again).some(m => m.includes(code)));
    bot.chat("/supporter color cyan"); await sleep(1500);
    check("colour is for supporters only", chat.some(m => /part of the Supporter membership/.test(m)));

    const email = name.toLowerCase() + "@example.com";
    check("membership with the code, retyped in lowercase with a space, is accepted", (await membership("T-" + name + "-1", "Love the server! " + code.toLowerCase().replace("-", " "), email)) === "pending");
    check("the plugin grants it within a minute and thanks the player", await waitFor(() => chat.some(m => /Thank you for supporting/.test(m)), 75000));
    check("the server log names the grant", logHas(new RegExp("Supporter grant \\d+: " + name + " \\(" + code + "\\) \\+35 days")));
    bot.chat("/supporter color"); await sleep(1500);
    check("a supporter is offered the colours", chat.some(m => /Pick a colour: .*cyan/.test(m)));
    bot.chat("/supporter color cyan"); await sleep(1500);
    check("a supporter picks cyan", chat.some(m => /now cyan/.test(m)));
    bot.chat("hello from a supporter"); await sleep(1500);
    // mineflayer hands over only the message text, so read the line as the server printed it: a gold star (38;5;3),
    // then the name in the chosen colour (cyan is 38;5;80)
    check("chat shows the gold star and the cyan name", logHas(new RegExp("\\[38;5;3m.\\u001b\\[0m <\\u001b\\[38;5;80m" + name + "\\u001b\\[0m> hello from a supporter")));
    run(`b4bsupporter info ${name}`); await sleep(1500);
    check("info lists the star and cyan", logHas(new RegExp(name + ": .*prefix.*cyan|" + name + ": .*cyan.*prefix", "i")));

    check("renewal without a code is accepted by Ko-fi email", (await membership("T-" + name + "-2", "", email)) === "pending");
    check("the renewal is applied too", await waitFor(() => chat.filter(m => /Thank you for supporting/.test(m)).length >= 2, 75000));
    // 35 days from each payment, never piled on top of the old end (SQ101's "a month plus a few days' grace")
    run(`b4bsupporter info ${name}`); await sleep(1500);
    const ends = [...fs.readFileSync(process.env.B4B_LOG, "utf8").matchAll(new RegExp(name + ": prefix, until (\\S+?);", "g"))];
    const days = ends.length ? (Date.parse(ends[ends.length - 1][1]) - Date.now()) / 86400000 : -1;
    check("the renewal keeps the end at 35 days from now", days > 34.9 && days < 35.1, days.toFixed(2) + " days");
    const thanks = chat.filter(m => /Thank you for supporting/.test(m)).length;
    // a full code nobody has may be a gift, so the owner decides (test_service.py says the same); it must not go to the payer
    check("a renewal with a wrong full code is accepted", (await membership("T-" + name + "-4", "B4B-QQQQ", email)) === "pending");
    check("unknown code is accepted, then left for the owner", (await membership("T-" + name + "-3", "B4B-ZZZZ", "other@example.com")) === "pending");
    await sleep(70000);
    check("an unknown code grants nothing", !logHas(/\(B4B-(ZZZZ|QQQQ)\)/) && chat.filter(m => /Thank you for supporting/.test(m)).length === thanks);
    check("the duplicate payment is ignored", (await membership("T-" + name + "-1", code, email)) === "duplicate");
  } catch (e) {
    check("finished without an error", false, e.message);
  }
  console.log(`\n${pass}/${total} passed`);
  bot.quit(); setTimeout(() => process.exit(pass === total ? 0 : 1), 500);
});
bot.on("kicked", r => { console.log("kicked: " + JSON.stringify(r)); process.exit(2); });
