# "How did you find Block4Block?" (BIZ33, 17 December)

Nobody knew how the players who joined since 18 November found the server, so no channel could be judged. A newcomer
is now asked once, about 45 seconds after the "This land is yours." title of their first claim, in one chat message:

```
How did you find Block4Block? [A YouTube Short] [A friend] [Lectern] [A search] [Other]
```

One click answers it, and "Thanks! That helps us find more players like you." shows on the action bar, not in chat.
Players never have to type anything, and ignoring the question is fine. A player who already answered can't answer
again. It is one message, once, and well after the claim's own lines, because the owner worried about flooding the
chat (SQ115).

## The log
`plugins/Block4Block/found.csv`, one line per ask and one per answer, with no names:

```
time,event,answer
2026-12-17T14:32:59Z,asked,
2026-12-17T14:32:59Z,answer,friend
```

Answers per week show where players come from. Answers divided by asks gives the answer rate. `found.yml` holds each
player's UUID with `asked` or their answer, only so that nobody is asked twice.

The file is in the daily backup (`C:\B4B-Backups\b4b-<date>_0400.tar.zst`). To read it with Windows tar:

```
tar -xOf C:\B4B-Backups\b4b-2026-12-24_0400.tar.zst plugins/Block4Block/found.csv
```

## Settings
`found-question` in config.yml holds the wording, the answers (the keys are what the CSV counts), the delay and an
on/off switch. The questline that triggers it has `ask_found: true` in its `reveal_on_complete`; today that's only
`claim`.

Limits: a player who never claims is never asked. Players who claimed before this went live aren't asked either.

## Test
`tools/test-server/bots/newcomerbot.js` (with `B4B_SERVER` set) checks the following:
- the question comes after the claim, with the exact wording;
- the answers are on one line;
- an answer gets the thank-you;
- a second click is ignored;
- the CSV has one ask and one answer, with no name.

17 December: 18/18 on the 26.3 test copy.
