#!/usr/bin/env python3
"""Ko-fi request service for Block4Block (standard library only).

Receives Ko-fi payments, checks the requested text, keeps the queue and serves
the owner's second-monitor dashboard. The Minecraft plugin only reports finished
signs and named animals to /api/plugin/complete. Nothing here runs in game.

Run:  python3 kofi_requests.py /path/to/config.json
"""
import base64
import calendar
import hashlib
import hmac
import http.server
import json
import os
import re
import secrets
import sqlite3
import sys
import threading
import time
import urllib.parse
from outputs import Outputs
from datetime import datetime, timezone

HERE = os.path.dirname(os.path.abspath(__file__))
URL_RE = re.compile(r"(https?://|www\.|\b[a-z0-9-]+\.(com|net|org|gg|io|ly|me|xyz|ru|tv)\b)", re.I)
DEFAULTS = {
    "listen_host": "127.0.0.1",
    "listen_port": 8765,
    "db_path": "requests.db",
    "kofi_token_file": "kofi_token.txt",        # one line: Ko-fi verification token
    "dashboard_password_file": "dashboard_password.txt",
    "plugin_secret_file": "plugin_secret.txt",  # shared with the plugin
    "bad_words_file": "bad_words.txt",           # one word per line
    "threshold_count": 5,
    "threshold_days": 14,
    "sign_lines": 4,
    "sign_line_chars": 15,
    "name_max_chars": 32,
    # days of Supporter cosmetics per membership payment: a month and a few days' grace (SQ101)
    "supporter_days": 35,   # SQ101: a month plus a few days' grace, counted from each payment
    # Ko-fi shop item direct link code -> request type (sign, tree, animal)
    "item_types": {},
    # fallback: words in the item name that give the type
    "type_keywords": {"sign": ["sign"], "tree": ["tree", "cherry"], "animal": ["animal", "name an", "name a"]},
    # Discord channel webhooks, one URL per file (secret). A missing file switches that output off.
    "requests_webhook_file": "discord_requests_webhook.txt",
    "announce_webhook_file": "discord_announce_webhook.txt",
    "markers_file": "markers.jsonl",
    # preferred stream windows (local time of tz_hours), the bot proposes the next two
    "stream_windows": [{"day": "Sat", "time": "20:00"}, {"day": "Sun", "time": "20:00"}],
    "tz_hours": 8,
}


def now():
    return datetime.now(timezone.utc)


def iso(dt=None):
    return (dt or now()).strftime("%Y-%m-%dT%H:%M:%SZ")


def read_secret(path):
    try:
        with open(path, "r", encoding="utf-8") as f:
            return f.read().strip()
    except OSError:
        return ""


class Store:
    def __init__(self, path):
        self.lock = threading.Lock()
        self.db = sqlite3.connect(path, check_same_thread=False)
        self.db.row_factory = sqlite3.Row
        self.db.execute(
            """CREATE TABLE IF NOT EXISTS requests(
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            txn TEXT UNIQUE, buyer TEXT, is_public INTEGER, kind TEXT, text TEXT,
            amount TEXT, currency TEXT, paid_at TEXT, discord TEXT, support_code TEXT,
            status TEXT, flag_reason TEXT, position REAL,
            active INTEGER DEFAULT 0, done_at TEXT, location TEXT, done_by TEXT)"""
        )
        self.db.execute("CREATE TABLE IF NOT EXISTS meta(k TEXT PRIMARY KEY, v TEXT)")
        # Supporter memberships (SQ101): each payment is a grant the plugin picks up; a payment without a code is
        # matched by the Ko-fi email of an earlier one (kept only as a salted hash), else it waits as unmatched.
        self.db.execute(
            """CREATE TABLE IF NOT EXISTS grants(
            id INTEGER PRIMARY KEY AUTOINCREMENT, txn TEXT UNIQUE, buyer TEXT, email_hash TEXT, code TEXT,
            days INTEGER, status TEXT, player TEXT, note TEXT, paid_at TEXT, done_at TEXT)"""
        )
        # The plugin remembers the ids it has applied. A new database must not hand out an id an old one used: the plugin
        # would take that payment for one it has done and give nothing. So ids start at the time, not at 1.
        if not self.db.execute("SELECT 1 FROM sqlite_sequence WHERE name='grants'").fetchone():
            self.db.execute("INSERT INTO sqlite_sequence(name,seq) VALUES('grants',?)", (int(time.time()),))
        self.db.execute("CREATE TABLE IF NOT EXISTS links(email_hash TEXT PRIMARY KEY, code TEXT, player TEXT, at TEXT)")
        self.db.execute("CREATE TABLE IF NOT EXISTS events(id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT, what TEXT)")
        self.db.commit()

    def log(self, what):
        self.db.execute("INSERT INTO events(at,what) VALUES(?,?)", (iso(), what))
        self.db.commit()


def classify(cfg, item_code, item_name, message):
    """Return the request type: sign, tree, animal or unknown."""
    if item_code and item_code in cfg["item_types"]:
        return cfg["item_types"][item_code]
    hay = (item_name or "").lower()
    for kind, words in cfg["type_keywords"].items():
        if any(w in hay for w in words):
            return kind
    return "unknown"


STRICT_CODE = re.compile(r"\bB4B-[A-Z0-9]{4}\b")
LOOSE_CODE = re.compile(r"\b[Bb]4[Bb] {0,3}([-\u2010-\u2015_]?) {0,3}([A-Za-z0-9]{4})\b")
BARE_CODE = re.compile(r"\bB4B {0,3}([A-HJ-NP-Z2-9]{4})\b", re.I | re.A)   # the plugin's codes have no 0/O or 1/I
RETYPED = "retyped code"   # a pending grant's note when its code was only a loose match


def retyped_code(message):
    """A /support code as people retype it: lowercase, or a space or nothing for the dash. For memberships only: in a
    sign or a name, "B4B - Best" is what the buyer ordered. "b4b love" is a greeting and "B4BLOCK" the server, so it
    needs a dash or a digit. Plain letters only: the plugin never picks up a code with any other."""
    found = [m for m in LOOSE_CODE.finditer(message or "") if m.group(1) or re.search("[0-9]", m.group(2))]
    # "b4b - best server! code b4b-7k2q": digits and letters together look most like a code
    best = max(found, key=lambda m: bool(re.search("[0-9]", m.group(2)) and re.search("[A-Za-z]", m.group(2))), default=None)
    return "B4B-" + best.group(2).upper() if best else None


def bare_code(message):
    """A code typed with neither dash nor digit ("b4b wxyz"; three codes in ten have no digit). It may as well be a
    word ("b4b team"), so it is only for a payer whose Ko-fi email isn't known yet; the plugin refuses a code nobody has."""
    m = BARE_CODE.search(message or "")
    return "B4B-" + m.group(1).upper() if m else None


def month_after(d):
    """The same day next month (the last day, when next month is shorter): when a Ko-fi membership renews."""
    year, month = d.year + d.month // 12, d.month % 12 + 1
    return d.replace(year=year, month=month, day=min(d.day, calendar.monthrange(year, month)[1]))


def parse_time(s):
    try:
        return datetime.strptime(str(s)[:19], "%Y-%m-%dT%H:%M:%S").replace(tzinfo=timezone.utc)
    except ValueError:
        return None


def parse_message(message):
    """Pull the discord name and /support code out of the buyer's message; the rest is the text."""
    code = None
    m = STRICT_CODE.search(message or "")
    if m:
        code = m.group(0)
        message = message.replace(code, "")
    discord = None
    m = re.search(r"(?im)^\s*discord\s*[:=-]\s*(.+)$", message or "")
    if m:
        discord = m.group(1).strip()
        message = re.sub(r"(?im)^\s*discord\s*[:=-].*$", "", message)
    return message.strip(), discord, code


def auto_check(cfg, bad_words, kind, text):
    """Return None when fine, otherwise the reason it needs the owner."""
    if kind == "unknown":
        return "Could not tell what was ordered"
    if not text:
        return "No text or name in the message"
    low = text.lower()
    if URL_RE.search(text):
        return "Contains a link"
    for w in bad_words:
        if w and re.search(r"\b" + re.escape(w) + r"\b", low):
            return "Contains a word on the block list"
    if kind == "sign":
        lines = text.splitlines()
        if len(lines) > cfg["sign_lines"]:
            return "More than %d lines" % cfg["sign_lines"]
        for ln in lines:
            if len(ln) > cfg["sign_line_chars"]:
                return "A line is longer than %d characters" % cfg["sign_line_chars"]
    elif kind == "animal":
        if len(text) > cfg["name_max_chars"] or "\n" in text:
            return "Name is longer than %d characters or has several lines" % cfg["name_max_chars"]
    return None


def norm(s):
    return re.sub(r"\s+", " ", (s or "").strip()).lower()


class Service:
    def __init__(self, cfg):
        self.cfg = cfg
        self.store = Store(cfg["db_path"])
        self.kofi_token = read_secret(cfg["kofi_token_file"])
        self.dash_password = read_secret(cfg["dashboard_password_file"])
        self.plugin_secret = read_secret(cfg["plugin_secret_file"])
        self.bad_words = [w.strip().lower() for w in read_secret(cfg["bad_words_file"]).splitlines()]
        self.sessions = {}
        self.notifier = Outputs(self).on_event
        self.outputs = self.notifier.__self__

    # ---- intake -------------------------------------------------------
    def intake(self, payload):
        if not self.kofi_token or not hmac.compare_digest(str(payload.get("verification_token", "")), self.kofi_token):
            return 403, "bad token"
        ptype = payload.get("type")
        if ptype not in ("Commission", "Shop Order", "Donation", "Subscription"):
            self.store.log("Ignored a Ko-fi payment of type %s from %s" % (str(ptype)[:40], payload.get("from_name")))
            return 200, "ignored"
        if ptype == "Subscription":
            return self.membership(payload)
        if ptype == "Donation":
            self.store.log("%s from %s (not a request)" % (ptype, payload.get("from_name")))
            return 200, "noted"
        txn = payload.get("kofi_transaction_id") or payload.get("message_id")
        if not txn:
            return 400, "no transaction id"
        text, discord, code = parse_message(payload.get("message") or "")
        # One request per ordered item and per quantity; a payload with no items still makes one.
        units = []
        for item in (payload.get("shop_items") or [{}]):
            try:
                qty = max(1, min(int(item.get("quantity") or 1), 10))
            except (TypeError, ValueError):
                qty = 1
            kind = classify(self.cfg, item.get("direct_link_code"), item.get("variation_name") or item.get("name") or payload.get("tier_name") or "", payload.get("message"))
            units.extend([kind] * qty)
        with self.store.lock:
            if self.store.db.execute("SELECT 1 FROM requests WHERE txn=? OR txn LIKE ?", (txn, txn + "#%")).fetchone():
                return 200, "duplicate"
            # Keep the payload's shape (never the email) so the first real Commission can be read back.
            safe = {k: v for k, v in payload.items() if k not in ("email", "verification_token", "shipping")}
            self.store.log("payload " + json.dumps(safe)[:2000])
            for i, kind in enumerate(units):
                reason = auto_check(self.cfg, self.bad_words, kind, text)
                self.store.db.execute(
                    "INSERT INTO requests(txn,buyer,is_public,kind,text,amount,currency,paid_at,discord,support_code,status,flag_reason,position)"
                    " VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)",
                    (txn if len(units) == 1 else "%s#%d" % (txn, i + 1), payload.get("from_name") or "Someone", 1 if payload.get("is_public", True) else 0, kind, text,
                     str(payload.get("amount") or ""), payload.get("currency") or "", payload.get("timestamp") or iso(),
                     discord, code, "flagged" if reason else "queued", reason, time.time() + i * 1e-3),
                )
                self.store.log("Request %s from %s: %s" % (txn, payload.get("from_name"), "flagged: " + reason if reason else "queued"))
            self.store.db.commit()
        if self.notifier:
            self.notifier("intake", txn)
        return 200, "ok"

    # ---- queue --------------------------------------------------------
    # ---- Supporter memberships ------------------------------------------
    def email_hash(self, email):
        email = (email or "").strip().lower()
        if not email:
            return None
        return hashlib.sha256((self.plugin_secret + "|" + email).encode("utf-8")).hexdigest()

    def membership(self, payload):
        """A Ko-fi membership payment: becomes a pending grant for the plugin, or unmatched when no code is known."""
        txn = payload.get("kofi_transaction_id") or payload.get("message_id")
        if not txn:
            return 400, "no transaction id"
        _, _, code = parse_message(payload.get("message") or "")
        retyped = None if code else retyped_code(payload.get("message"))
        code = code or retyped
        eh = self.email_hash(payload.get("email"))
        with self.store.lock:
            db = self.store.db
            if db.execute("SELECT 1 FROM grants WHERE txn=?", (txn,)).fetchone():
                return 200, "duplicate"
            if not code and eh:
                code = self._renewed_code(eh, parse_time(payload.get("timestamp")) or now())
            if not code:
                code = retyped = bare_code(payload.get("message"))
            status = "pending" if code else "unmatched"
            db.execute("INSERT INTO grants(txn,buyer,email_hash,code,days,status,note,paid_at) VALUES(?,?,?,?,?,?,?,?)",
                       (txn, payload.get("from_name") or "Someone", eh, code, int(self.cfg["supporter_days"]), status,
                        RETYPED if retyped else None if code else "no B4B- code in the message and no earlier payment from this Ko-fi email",
                        payload.get("timestamp") or iso()))
            db.commit()
            # The message is what the owner needs to find the player behind an unmatched payment. Never the email.
            safe = {k: v for k, v in payload.items() if k not in ("email", "verification_token", "shipping")}
            self.store.log("payload " + json.dumps(safe)[:2000])
            self.store.log("Membership %s from %s: %s" % (txn, payload.get("from_name"), status))
        return 200, status

    def _renewed_code(self, eh, paid):
        """Whose membership this payment renews, by Ko-fi email. One email can pay for two players: then it is the one
        whose month is up, not simply the last one paid for."""
        last = {}
        for r in self.store.db.execute("SELECT code, paid_at FROM grants WHERE email_hash=? AND status='applied' ORDER BY id", (eh,)):
            at = parse_time(r["paid_at"])
            if at:
                last[r["code"]] = max(at, last.get(r["code"], at))
        off = {code: abs((paid - month_after(at)).total_seconds()) for code, at in last.items()}
        if len(off) > 1 and min(off.values()) < 10 * 86400:
            return min(off, key=off.get)
        row = self.store.db.execute("SELECT code FROM links WHERE email_hash=?", (eh,)).fetchone()
        return row["code"] if row else None

    def pending_grants(self):
        with self.store.lock:
            return [{"id": r["id"], "code": r["code"], "days": r["days"]}
                    for r in self.store.db.execute("SELECT * FROM grants WHERE status='pending' ORDER BY id")]

    def grant_done(self, body):
        """The plugin reports a grant: applied to a player, or the code is unknown."""
        try:
            gid = int(body.get("id"))
        except (TypeError, ValueError):
            return False
        with self.store.lock:
            db = self.store.db
            row = db.execute("SELECT * FROM grants WHERE id=? AND status='pending'", (gid,)).fetchone()
            if not row:
                return False
            if body.get("ok"):
                player = str(body.get("player") or "")[:16]
                db.execute("UPDATE grants SET status='applied', player=?, done_at=? WHERE id=?", (player, iso(), gid))
                if row["email_hash"]:
                    db.execute("INSERT OR REPLACE INTO links(email_hash,code,player,at) VALUES(?,?,?,?)", (row["email_hash"], row["code"], player, iso()))
            elif self._code_by_email(row):
                # What looked like a retyped code wasn't one: go by the Ko-fi email, as for a message without a code.
                code = self._code_by_email(row)
                db.execute("UPDATE grants SET code=?, note=? WHERE id=?", (code, "code %s is unknown; matched by Ko-fi email" % row["code"], gid))
                db.commit()
                self.store.log("Grant %s: code %s unknown, matched by Ko-fi email" % (gid, row["code"]))
                return True
            else:
                db.execute("UPDATE grants SET status='unmatched', note=?, done_at=? WHERE id=?", (str(body.get("reason") or "unknown code")[:200], iso(), gid))
            db.commit()
            self.store.log("Grant %s: %s" % (gid, "applied to " + str(body.get("player")) if body.get("ok") else "unmatched"))
        return True

    def _code_by_email(self, row):
        """The code of the player this payment's Ko-fi email paid for before. Only for a loose match: a code in full
        that nobody has may be a gift or a new account, so the owner decides."""
        if row["note"] != RETYPED:
            return None
        link = self.store.db.execute("SELECT code FROM links WHERE email_hash=?", (row["email_hash"],)).fetchone() if row["email_hash"] else None
        return link["code"] if link and link["code"] != row["code"] else None

    def resolve(self, gid, code):
        """The owner fixes an unmatched membership from the dashboard: give it the player's /support code."""
        code = (code or "").strip().upper()
        if not re.fullmatch(r"B4B-[A-Z0-9]{4}", code):
            return False
        with self.store.lock:
            cur = self.store.db.execute("UPDATE grants SET status='pending', code=?, note=NULL WHERE id=? AND status='unmatched'", (code, gid))
            self.store.db.commit()
            return cur.rowcount == 1

    def rows(self, where, args=()):
        return [dict(r) for r in self.store.db.execute("SELECT * FROM requests WHERE " + where + " ORDER BY position", args)]

    def state(self):
        with self.store.lock:
            active = self.rows("active=1 AND status='queued'")
            queued = self.rows("status='queued' AND active=0")
            flagged = self.rows("status='flagged'")
            done = [dict(r) for r in self.store.db.execute("SELECT * FROM requests WHERE status='done' ORDER BY done_at DESC LIMIT 10")]
            open_rows = self.rows("status IN ('queued')")
        oldest = min((r["paid_at"] for r in open_rows), default=None)
        age_days = None
        if oldest:
            try:
                age_days = (now() - datetime.strptime(oldest[:19], "%Y-%m-%dT%H:%M:%S").replace(tzinfo=timezone.utc)).total_seconds() / 86400
            except ValueError:
                age_days = None
        due = len(open_rows) >= self.cfg["threshold_count"] or (age_days is not None and age_days >= self.cfg["threshold_days"] - 2)
        return {
            "active": active[0] if active else None,
            "queued": queued,
            "flagged": flagged,
            "done": done,
            "open_count": len(open_rows),
            "threshold_count": self.cfg["threshold_count"],
            "oldest_age_days": age_days,
            "stream_due": due,
            "stream_at": self.outputs._meta_get("stream_at"),
            "proposals": self.outputs.proposals() if due else [],
            "unmatched_members": [dict(id=r["id"], buyer=r["buyer"], note=r["note"], paid_at=r["paid_at"]) for r in
                                  self.store.db.execute("SELECT * FROM grants WHERE status='unmatched' ORDER BY id")],
            "now": iso(),
        }

    def action(self, name, rid, slot=None):
        with self.store.lock:
            db = self.store.db
            row = db.execute("SELECT * FROM requests WHERE id=?", (rid,)).fetchone() if rid else None
            if name == "next":
                db.execute("UPDATE requests SET active=0 WHERE active=1")
                nxt = db.execute("SELECT id FROM requests WHERE status='queued' ORDER BY position LIMIT 1").fetchone()
                if nxt:
                    db.execute("UPDATE requests SET active=1 WHERE id=?", (nxt["id"],))
            elif name == "done" and row:
                db.execute("UPDATE requests SET status='done', active=0, done_at=?, done_by='button' WHERE id=?", (iso(), rid))
            elif name == "skip" and row:
                db.execute("UPDATE requests SET active=0, position=? WHERE id=?", (time.time() + 1e6, rid))
            elif name == "flag" and row:
                db.execute("UPDATE requests SET status='flagged', active=0, flag_reason=COALESCE(flag_reason,'Flagged by owner') WHERE id=?", (rid,))
            elif name == "schedule":
                pass  # handled below, outside the queue lock
            elif name == "approve" and row:
                db.execute("UPDATE requests SET status='queued', flag_reason=NULL WHERE id=?", (rid,))
            elif name == "refund" and row:
                db.execute("UPDATE requests SET status='refund', active=0 WHERE id=?", (rid,))
            else:
                return False
            db.commit()
            self.store.log("%s %s" % (name, rid or ""))
        if name == "schedule":
            return self.outputs.schedule(slot or "")
        if name == "done" and self.notifier:
            self.notifier("done", rid)
        return True

    def plugin_complete(self, body):
        """The plugin reports a finished sign or named animal."""
        kind = body.get("kind")
        text = norm(body.get("text"))
        loc = "%s %s,%s,%s" % (body.get("world", ""), body.get("x"), body.get("y"), body.get("z"))
        with self.store.lock:
            row = self.store.db.execute("SELECT * FROM requests WHERE active=1 AND status='queued'").fetchone()
            if not row or row["kind"] != kind or norm(row["text"]) != text:
                return False
            self.store.db.execute("UPDATE requests SET status='done', active=0, done_at=?, location=?, done_by='plugin' WHERE id=?", (iso(), loc, row["id"]))
            self.store.db.commit()
            self.store.log("detected %s for %s at %s" % (kind, row["id"], loc))
            rid = row["id"]
        if self.notifier:
            self.notifier("done", rid)
        return True


PAGE = open(os.path.join(HERE, "dashboard.html"), encoding="utf-8").read() if os.path.exists(os.path.join(HERE, "dashboard.html")) else "<p>dashboard.html missing</p>"


def make_handler(svc):
    class H(http.server.BaseHTTPRequestHandler):
        server_version = "b4b-requests"

        def log_message(self, fmt, *a):
            pass

        def send(self, code, body, ctype="text/plain; charset=utf-8", headers=None):
            data = body if isinstance(body, bytes) else body.encode("utf-8")
            self.send_response(code)
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(len(data)))
            self.send_header("Cache-Control", "no-store")
            for k, v in (headers or {}).items():
                self.send_header(k, v)
            self.end_headers()
            self.wfile.write(data)

        def body(self):
            n = int(self.headers.get("Content-Length") or 0)
            if n > 6000000:
                return b""
            return self.rfile.read(n)

        def authed(self):
            c = self.headers.get("Cookie") or ""
            m = re.search(r"b4bdash=([A-Za-z0-9_-]+)", c)
            return bool(m and svc.sessions.get(m.group(1), 0) > time.time())

        def do_GET(self):
            path = urllib.parse.urlparse(self.path).path
            if path == "/dashboard":
                if not self.authed():
                    return self.send(200, LOGIN, "text/html; charset=utf-8")
                return self.send(200, PAGE, "text/html; charset=utf-8")
            if path == "/api/state":
                if not self.authed():
                    return self.send(401, "login")
                return self.send(200, json.dumps(svc.state()), "application/json")
            if path == "/api/plugin/grants":
                if not svc.plugin_secret or not hmac.compare_digest(self.headers.get("X-B4B-Secret", ""), svc.plugin_secret):
                    return self.send(403, "bad secret")
                return self.send(200, json.dumps(svc.pending_grants()), "application/json")
            if path == "/health":
                return self.send(200, "ok")
            self.send(404, "not found")

        def do_POST(self):
            path = urllib.parse.urlparse(self.path).path
            raw = self.body()
            if path == "/hooks/kofi":
                form = urllib.parse.parse_qs(raw.decode("utf-8", "replace"))
                try:
                    payload = json.loads((form.get("data") or ["{}"])[0])
                except ValueError:
                    return self.send(400, "bad data")
                code, msg = svc.intake(payload)
                return self.send(code, msg)
            if path == "/login":
                form = urllib.parse.parse_qs(raw.decode("utf-8", "replace"))
                pw = (form.get("password") or [""])[0]
                if svc.dash_password and hmac.compare_digest(pw, svc.dash_password):
                    tok = secrets.token_urlsafe(24)
                    svc.sessions[tok] = time.time() + 12 * 3600
                    return self.send(303, "", headers={"Location": "/dashboard", "Set-Cookie": "b4bdash=%s; Path=/; HttpOnly; SameSite=Strict; Max-Age=43200" % tok})
                time.sleep(1)
                return self.send(303, "", headers={"Location": "/dashboard"})
            if path == "/api/action":
                if not self.authed():
                    return self.send(401, "login")
                try:
                    j = json.loads(raw or b"{}")
                except ValueError:
                    return self.send(400, "bad json")
                if j.get("action") == "resolve":
                    ok = svc.resolve(j.get("id"), j.get("code"))
                else:
                    ok = svc.action(j.get("action"), j.get("id"), j.get("slot"))
                return self.send(200 if ok else 400, json.dumps({"ok": ok}), "application/json")
            if path == "/api/screenshot":
                if not self.authed():
                    return self.send(401, "login")
                try:
                    j = json.loads(raw or b"{}")
                    png = base64.b64decode(j.get("png", ""), validate=True)
                    rid = int(j.get("id"))
                except (ValueError, TypeError):
                    return self.send(400, "bad json")
                if not png.startswith(b"\x89PNG") or len(png) > 4000000:
                    return self.send(400, "not a png")
                svc.outputs.send_screenshot(rid, png)
                return self.send(200, "{}", "application/json")
            if path == "/api/plugin/grants/done":
                if not svc.plugin_secret or not hmac.compare_digest(self.headers.get("X-B4B-Secret", ""), svc.plugin_secret):
                    return self.send(403, "bad secret")
                try:
                    j = json.loads(raw or b"{}")
                except ValueError:
                    return self.send(400, "bad json")
                return self.send(200, json.dumps({"ok": svc.grant_done(j)}), "application/json")
            if path == "/api/plugin/complete":
                if not svc.plugin_secret or not hmac.compare_digest(self.headers.get("X-B4B-Secret", ""), svc.plugin_secret):
                    return self.send(403, "bad secret")
                try:
                    j = json.loads(raw or b"{}")
                except ValueError:
                    return self.send(400, "bad json")
                return self.send(200, json.dumps({"matched": svc.plugin_complete(j)}), "application/json")
            self.send(404, "not found")

    return H


LOGIN = """<!doctype html><meta charset=utf-8><title>Requests</title>
<body style="font:18px sans-serif;background:#111;color:#eee;padding:40px">
<form method=post action=/login><input type=password name=password autofocus placeholder=Password style="font-size:18px;padding:8px">
<button style="font-size:18px;padding:8px">Open</button></form></body>"""


def load_config(path):
    cfg = dict(DEFAULTS)
    base = os.path.dirname(os.path.abspath(path))
    with open(path, "r", encoding="utf-8") as f:
        cfg.update(json.load(f))
    for k in ("db_path", "kofi_token_file", "dashboard_password_file", "plugin_secret_file", "bad_words_file", "requests_webhook_file", "announce_webhook_file", "markers_file"):
        if not os.path.isabs(cfg[k]):
            cfg[k] = os.path.join(base, cfg[k])
    return cfg


def main():
    if len(sys.argv) != 2:
        print(__doc__)
        sys.exit(2)
    cfg = load_config(sys.argv[1])
    svc = Service(cfg)
    srv = http.server.ThreadingHTTPServer((cfg["listen_host"], cfg["listen_port"]), make_handler(svc))
    print("Ko-fi request service listening on %s:%s" % (cfg["listen_host"], cfg["listen_port"]))
    srv.serve_forever()


if __name__ == "__main__":
    main()
