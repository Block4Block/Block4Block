# Supporter auto-grant (SQ101-SQ103, 17 December)

A Ko-fi membership (USD 5 a month) gives a player the cosmetic Supporter perks without the owner typing
/b4bsupporter. Cosmetic only (BIZ8): a gold star before the name in chat, and the name and claims on the map in a
colour the player picks.

## For players
- `/support` shows the approved text (SQ103), the player's own code (for example `B4B-7K2Q`) and the Ko-fi link.
  Clicking the code copies it, and clicking the link opens Ko-fi. The code never changes.
- The player pastes the code into the Ko-fi message when they join. Within a minute the star is on; a player who
  is online is thanked in game (an offline player just has the star when they next log in).
- `/supporter color <colour>` (SQ102: the player chooses) works while the membership runs and ends with it.

## Renewals and mistakes
- Each payment keeps the look on until 35 days after that payment (`supporter_days` in the service's config.json):
  a month plus a few days' grace, as SQ101 said. It is counted from the payment, not added to the old end, so the
  grace doesn't pile up and the look ends about 5 days after a cancelled membership's last month. A permanent grant
  stays permanent.
- Renewals need no code: after the first matched payment, the service remembers which player belongs to the Ko-fi
  email. It stores only a hash of the email, keyed with the plugin secret.
- A retyped code (`b4b-7k2q`, `B4B 7K2Q`) counts in a membership, not in shop orders: there, "B4B - Best" is the
  buyer's own text.
- `b4b wxyz` (no dash, no digit) counts too, but only when the Ko-fi email isn't known yet and nobody's word is
  mistaken for a code: the plugin refuses a code nobody has, and the payment goes to the owner.
- One Ko-fi email can pay for two players: a renewal without a code goes to the one whose month is up.
- A payment with no code, a mistyped code or an unknown code waits under "Supporters without a code" on the owner's
  dashboard. The player is told what to do in two places (SQ112): a line in /support, and the Ko-fi tier's thank-you
  message. Both say to send the code to HasJamOn on Ko-fi, and Ko-fi emails the owner for each new message. The owner types the player's code (from the player, who reads it with /support) and presses Grant; the
  plugin applies it within a minute. Later renewals then match by email.

## How it works
1. Ko-fi sends a `Subscription` webhook to the request service (`/hooks/kofi`, already live since SQ26).
2. The service stores a grant: `pending` with a code, or `unmatched` without one.
3. The plugin asks `GET /api/plugin/grants` every minute (header `X-B4B-Secret`, the same secret file as the
   request reporter). It adds the days to the star (and to the colour, if one is set). It then reports back with
   `POST /api/plugin/grants/done`. Grant ids already applied are kept in `supportcodes.yml`, so a report lost on the
   way is never applied twice.
4. `/api/plugin/*` is reachable only from the server itself. Apache passes only the webhook, the login and the
   dashboard.

Files: `plugins/Block4Block/supportcodes.yml` (codes and applied grants) and `supporters.yml` (the perks, as before).
Config: `supporters.auto-grant` (true) and `supporters.kofi-url`. The service address and secret come from
`kofi-requests.url` and `kofi-requests.secret-file`. Auto-grant does not depend on `kofi-requests.enabled`.

Note: Bukkit ignores the jar's defaults when code passes its own fallback (`getString(path, "")`). A server with no
`config.yml` (the live one only has `default.yml`) therefore got `""`. The auto-grant falls back to the jar's
defaults explicitly.

Grant ids: the plugin skips an id it has applied, so a new `requests.db` starts its ids at the current time and never
repeats an old one (a payment on a recreated database used to be marked as done and give nothing).

What Ko-fi doesn't send: its webhook reports payments only, never that a membership has ended (its help page "Does Ko-fi
have an API or webhook?"). After a refund, the owner types `/b4bsupporter remove <player> all`; else the look runs to its end.

## Test
`tools/test-server/bots/supporterpathbot.js` checks the faults found on 27 December (4.33): the colour ends with the
star, payments on a new service database, one email for two players.

`tools/test-server/bots/autograntbot.js` runs against the test copy, with the service running locally on the same
secret. It sends fake Ko-fi payments and checks the following:
- the code and the text;
- a grant within a minute and the thank-you;
- the colour;
- the star in chat;
- a renewal by email;
- an unknown code granting nothing;
- a duplicate payment being ignored.

17 December: 17/17 passed. The owner's fix through the dashboard was checked by hand: a lowercase code was accepted
and applied within a minute, and a malformed code was refused with 400.
