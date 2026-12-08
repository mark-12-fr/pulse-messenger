"""
Pulse Messenger — Flask backend (deploy to Render).

  - REST API (auth, friends, search, conversations, upload)
  - Socket.IO real-time messaging, presence, typing, read receipts
  - SQLAlchemy storage (SQLite locally, Supabase Postgres in production)
"""

import os

# Decide the async mode from the OS environment and, when using eventlet/gevent,
# monkey-patch the standard library BEFORE importing anything else (otherwise
# locks created by other modules are not "greened"). Production (Render) sets
# SOCKETIO_ASYNC_MODE as a real environment variable; local dev stays "threading".
os.environ.setdefault("EVENTLET_NO_GREENDNS", "yes")  # native DNS; greendns can't reach some hosts
ASYNC_MODE = os.environ.get("SOCKETIO_ASYNC_MODE", "threading")
if ASYNC_MODE == "eventlet":
    import eventlet
    eventlet.monkey_patch()
elif ASYNC_MODE == "gevent":
    from gevent import monkey
    monkey.patch_all()

from dotenv import load_dotenv

load_dotenv()  # load .env for local development

# Make psycopg2 cooperative with the chosen green-thread library.
if ASYNC_MODE == "eventlet":
    try:
        from psycogreen.eventlet import patch_psycopg
        patch_psycopg()
    except Exception:
        pass
elif ASYNC_MODE == "gevent":
    try:
        from psycogreen.gevent import patch_psycopg
        patch_psycopg()
    except Exception:
        pass

import json
import re
import os
import time
import random
import secrets
import threading
import functools
import ipaddress
import xml.etree.ElementTree as ET
from urllib.parse import urlparse
from html import unescape as _html_unescape
from datetime import datetime, timedelta, timezone

import requests

import jwt
from flask import Flask, request, jsonify, g, send_from_directory
from flask_cors import CORS
from flask_socketio import SocketIO, join_room, ConnectionRefusedError
from werkzeug.security import generate_password_hash, check_password_hash

# eventlet's greendns fails to resolve some external hosts on Render
# (NameResolutionError for web.push.apple.com, Supabase Storage, …), and Render's
# free tier has no outbound IPv6. Resolve through the ORIGINAL (native) getaddrinfo
# — bypassing greendns — and keep only IPv4 results, so requests/urllib3 can
# connect. (gunicorn's eventlet worker monkey-patches before app code runs, so
# setting EVENTLET_NO_GREENDNS here is too late; we patch getaddrinfo directly.)
import socket as _socket
try:
    import eventlet as _ev
    _native_getaddrinfo = _ev.patcher.original("socket").getaddrinfo
except Exception:
    _native_getaddrinfo = _socket.getaddrinfo
def _ipv4_getaddrinfo(*args, **kwargs):
    res = _native_getaddrinfo(*args, **kwargs)
    v4 = [r for r in res if r[0] == _socket.AF_INET]
    return v4 or res
_socket.getaddrinfo = _ipv4_getaddrinfo

import db
import storage
import push

# ---------------------------------------------------------------------------
# Config
# ---------------------------------------------------------------------------
db.init_db()

# Fetch trending YouTube Shorts and seed as reels so the feed is never empty.
# YouTube RSS feeds don't require an API key — they return the latest videos
# from a channel in a simple Atom feed.
_SHORTS_CHANNELS = [
    # Cartoon Network official
    "UCdaH1qMx7IB7TO0frB_E7jQ",  # Cartoon Network
    "UCkWx9zg6CyiSt6UtM9F7O-Q",  # Cartoon Network Shorts
    "UCGydrkfIhUDNCotYQI8TJhA",  # Cartoon Network UK
    # Disney
    "UC6GTU8qHl6JV9KCHSG3G41A",  # Disney Channel
    "UCaC15mavCtkHIBwRA4v9cEg",  # Disney Junior
    "UC7Zx2uI2rF0V8u4q6m4FwVg",  # Disney Shorts
    # Nickelodeon
    "UC9Z9kPRMd_8V3BwTzDHLG4g",  # Nickelodeon
    "UCp3jqA2w1KvSbwq0MWGLr8w",  # Nick Jr.
    # Kids Cartoons  
    "UCbCmjCuTUZos6Inko4u57UQ",  # Cocomelon
    "UCjRkW6i3tLMOkE4_0N9JpXw",  # Peppa Pig Official
    "UCiK3FQGBnu2zht8sqxMau4A",  # Sesame Street
    "UC-ViaOGvNQy6lYwVgKCpEMw",  # Masha and the Bear
    "UCyOEm6gDZEH4SpBfMXdA3iw",  # Super Simple Songs
    "UCvnQzY7sM3EODSKZfkS7_zg",  # Bluey
    "UCUjjyX5kKYfHIUKV5X5NSCw",  # Thomas & Friends
    "UC5Y3MVQzPf2yVwPmBYCq1vg",  # BabyBus
    "UCJh_SMpDYOqmdQLAMg7vukg",  # Summer Camp Island
    # Anime / Animation Creators
    "UCo8bcnLyZH8tBIH9V1mLgqQ",  # TheOdd1sOut
    "UCGwu0nbY2wSkW8N-cghnLpA",  # JaidenAnimations
    "UCf6XG2KbD1fR2vFRnzm6M_A",  # RubberRoss
    "UCZGYJFUizSax-yElQaFDp5Q",  # FlashGitz
    "UCbH5UZ8gDppw0G1sZ8lTX5A",  # MeatCanyon
    # Classic Cartoons
    "UCpbpfcZfo1h7g5t7yA8cG8A",  # Looney Tunes
    "UCt3svxXpKL6iEdqWrYLIRpA",  # Tom & Jerry
    "UCw2D1e7QD4_X95k5X14VD0g",  # The Amazing World of Gumball
    "UCY2Gnxuk7FZGqsn-A7E26Gw",  # Craig of the Creek
    "UCQy_J4HcxKexxCO0qZhg5IQ",  # Big City Greens
    "UCVnSr4SJ6tRMgLPHxgh-6DA",  # Teen Titans Go!
    "UC3fbbyfFgvxhqkDgjVBfzSQ",  # We Bare Bears]
]

MAX_REEL_SECONDS = 80    # keep only short clips ("reels")
MAX_SEEDED_REELS = 250   # total new reels added per server start


def _fetch_and_seed_shorts():
    """Pull the latest videos from the channels and seed the SHORT ones as
    reels. Only newly-created reels count toward the cap, so every channel
    keeps contributing across restarts instead of the first few hogging it."""
    ns = {"atom": "http://www.w3.org/2005/Atom"}
    seeded = 0
    for cid in _SHORTS_CHANNELS:
        if seeded >= MAX_SEEDED_REELS:
            break
        try:
            resp = requests.get(
                f"https://www.youtube.com/feeds/videos.xml?channel_id={cid}",
                timeout=15,
                headers={"User-Agent": "Mozilla/5.0 (compatible; TeaBot/1.0)"},
            )
            if resp.status_code != 200:
                print(f"[reels] channel {cid}: HTTP {resp.status_code}")
                continue
            root = ET.fromstring(resp.content)
            for entry in list(root.findall("atom:entry", ns)):
                if seeded >= MAX_SEEDED_REELS:
                    break
                link_el = entry.find("atom:link", ns)
                href = (link_el.get("href") or "") if link_el is not None else ""
                m = re.search(r'(?:v=|youtu\.be/|shorts/)([\w-]{11})', href)
                if not m:
                    id_el = entry.find("atom:id", ns)
                    if id_el is not None and id_el.text:
                        parts = id_el.text.split(":")
                        m = parts[-1] if len(parts) >= 3 else None
                    else:
                        m = None
                vid = m if isinstance(m, str) else (m.group(1) if m else None)
                if not vid:
                    continue
                title_el = entry.find("atom:title", ns)
                caption = (title_el.text or "")[:200] if title_el is not None else ""
                embed = f"https://www.youtube.com/embed/{vid}?autoplay=1&mute=1&loop=1&playlist={vid}&rel=0&playsinline=1&controls=0&enablejsapi=1"
                try:
                    if db.reel_url_exists(embed):
                        continue  # already seeded — doesn't count toward the cap
                    # RSS lists uploads of ANY length; only seed actual shorts.
                    # Unknown duration (scrape blocked) gets the benefit of the
                    # doubt — the cleanup pass below prunes it later if long.
                    secs = _yt_duration(vid)
                    if secs is not None and secs > MAX_REEL_SECONDS:
                        continue
                    db.ensure_reel_exists(embed, caption)
                    seeded += 1
                except Exception as e:
                    print(f"[reels] seed {vid} failed: {e}")
                    continue
        except Exception as e:
            print(f"[reels] channel {cid} failed: {e}")
            continue
    print(f"[reels] seeded {seeded} new videos from {len(_SHORTS_CHANNELS)} channels")


def _yt_duration(vid):
    """Best-effort video length in seconds, scraped from the watch page
    (get_video_info was retired by YouTube). Returns None if unknown."""
    try:
        resp = requests.get(
            f"https://www.youtube.com/watch?v={vid}",
            timeout=6, headers={"User-Agent": "Mozilla/5.0 (compatible; TeaBot/1.0)"},
        )
        dm = re.search(r'"lengthSeconds":"(\d+)"', resp.text) or re.search(r'length_seconds=(\d+)', resp.text)
        return int(dm.group(1)) if dm else None
    except Exception:
        return None


def _cleanup_long_reels():
    """Prune seeded reels that aren't short clips, so the feed stays reel-like."""
    try:
        tid = db.get_or_create_tea_user()
        with db.session_scope() as s:
            rows = s.execute(db.select(db.Reel).where(db.Reel.user_id == tid)).scalars().all()
        for r in rows:
            m = re.search(r'/embed/([\w-]{11})', r.video_url)
            v = m.group(1) if m else None
            if not v:
                continue
            secs = _yt_duration(v)
            if secs is not None and secs > MAX_REEL_SECONDS:
                try:
                    with db.session_scope() as s2:
                        r2 = s2.get(db.Reel, r.id)
                        if r2:
                            s2.delete(r2)
                except Exception:
                    pass
    except Exception:
        pass

def _seed_then_cleanup():
    """Seed fresh cartoon shorts, then prune long videos — all in the
    background so server startup (and Render's health check) is never blocked
    by dozens of slow YouTube fetches. Existing reels are KEPT (deduped by
    URL) so the feed never empties if a fetch returns few."""
    _fetch_and_seed_shorts()
    _cleanup_long_reels()


threading.Thread(target=_seed_then_cleanup, daemon=True).start()
print("[reels] background seed + cleanup thread started")

# Keep JWT_SECRET stable across restarts so logins persist forever (until the user
# logs out). Prefer the env var; otherwise load — or generate once and store — it
# in the database. Without this, a fresh random secret on each restart would
# invalidate everyone's token and silently log them out.
JWT_SECRET = os.environ.get("JWT_SECRET")
if not JWT_SECRET:
    try:
        JWT_SECRET = db.get_config("jwt_secret")
        if not JWT_SECRET:
            JWT_SECRET = secrets.token_hex(32)
            db.set_config("jwt_secret", JWT_SECRET)
    except Exception:
        JWT_SECRET = secrets.token_hex(32)
        print("[warn] could not persist JWT_SECRET; logins may reset on restart.")

_origin_env = os.environ.get("FRONTEND_ORIGIN", "*")
ORIGINS = "*" if _origin_env.strip() == "*" else [o.strip() for o in _origin_env.split(",") if o.strip()]

app = Flask(__name__)
app.config["MAX_CONTENT_LENGTH"] = 100 * 1024 * 1024  # 100 MB uploads (videos)
CORS(app, resources={r"/api/*": {"origins": ORIGINS}})
socketio = SocketIO(
    app,
    cors_allowed_origins=ORIGINS,
    async_mode=ASYNC_MODE,
    max_http_buffer_size=2 * 1024 * 1024,
    ping_interval=30,
    ping_timeout=15,
)


# ---------------------------------------------------------------------------
# Security headers (see also the CSP <meta> in frontend/index.html, which
# covers the static page since GitHub Pages can't set response headers)
# ---------------------------------------------------------------------------
@app.after_request
def _security_headers(resp):
    resp.headers["X-Content-Type-Options"] = "nosniff"
    resp.headers["X-Frame-Options"] = "DENY"
    resp.headers["Referrer-Policy"] = "no-referrer"
    resp.headers["Permissions-Policy"] = (
        "geolocation=(), camera=(self), microphone=(self), payment=(), usb=(), "
        "magnetometer=(), gyroscope=()"
    )
    resp.headers["Content-Security-Policy"] = (
        "default-src 'self'; "
        "script-src 'self' 'unsafe-inline' https://cdn.socket.io https://cdn.jsdelivr.net; "
        "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; "
        "font-src 'self' https://fonts.gstatic.com; "
        "img-src 'self' data: blob: https:; "
        "media-src 'self' blob: https:; "
        "connect-src 'self' https: wss: ws:; "
        "object-src 'none'; base-uri 'self'; form-action 'self'; "
        "frame-ancestors 'none'"
    )
    # Behind a reverse proxy (Railway/Vercel) Flask sees plain HTTP, so check
    # the forwarded proto instead of request.is_secure.
    fwd_proto = (request.headers.get("X-Forwarded-Proto") or "").split(",")[0].strip()
    if fwd_proto == "https" or request.is_secure:
        resp.headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains"
    return resp


AVATAR_COLORS = [
    "#0084ff", "#7646ff", "#ff5e3a", "#13b955", "#ff9500",
    "#e0457b", "#00b8d4", "#8e44ad", "#16a085", "#d35400",
]
USERNAME_RE = re.compile(r"^[a-z0-9_.]{3,20}$")

# ---------------------------------------------------------------------------
# Auth helpers
# ---------------------------------------------------------------------------
def sign_token(user):
    payload = {
        "id": user["id"],
        "username": user["username"],
        "tv": db.get_token_version(user["id"]),
        "exp": datetime.now(timezone.utc) + timedelta(days=365),
    }
    return jwt.encode(payload, JWT_SECRET, algorithm="HS256")


def user_from_token(token):
    try:
        payload = jwt.decode(token, JWT_SECRET, algorithms=["HS256"])
    except Exception:
        return None
    info = db.auth_user(payload.get("id"))
    if not info:
        return None
    # token_version mismatch -> token was revoked (password change / logout-others)
    if int(payload.get("tv", 0)) != info["tv"]:
        return None
    return info["user"]


def auth_required(fn):
    @functools.wraps(fn)
    def wrapper(*args, **kwargs):
        header = request.headers.get("Authorization", "")
        token = header[7:] if header.startswith("Bearer ") else None
        user = user_from_token(token) if token else None
        if not user:
            return jsonify(error="Not authenticated"), 401
        g.user = user
        return fn(*args, **kwargs)
    return wrapper


# ---------------------------------------------------------------------------
# Presence (in-memory; run a single worker, see render.yaml)
# ---------------------------------------------------------------------------
online = {}        # user_id -> set(sid)
sid_user = {}      # sid -> user_id
active_sids = set()  # sids whose app is currently in the foreground


def is_online(uid):
    return uid in online and len(online[uid]) > 0


def is_active(uid):
    """True if any of the user's sessions has the app in the foreground."""
    return any(sid in active_sids for sid in online.get(uid, ()))


def emit_to_user(uid, event, data):
    socketio.emit(event, data, room=f"user:{uid}")


def emit_conv(conv, event, data, exclude=None):
    """Emit to everyone in a conversation (both 1-to-1 parties or all group members)."""
    for mid in db.conversation_member_ids(conv):
        if mid and mid != exclude:
            emit_to_user(mid, event, data)


def broadcast_presence(uid, up):
    me = db.get_user_by_id(uid)
    last_seen = me["lastSeen"] if me else None
    for f in db.list_friends(uid):
        emit_to_user(f["id"], "presence", {"userId": uid, "online": up, "lastSeen": last_seen})


def notify_friend_accepted(a, b):
    conv = db.get_or_create_conversation(a, b)
    ua, ub = db.get_user_by_id(a), db.get_user_by_id(b)
    if ub:
        emit_to_user(a, "friend:accepted", {"friend": {**ub, "online": is_online(b), "conversationId": conv["id"]}})
    if ua:
        emit_to_user(b, "friend:accepted", {"friend": {**ua, "online": is_online(a), "conversationId": conv["id"]}})


# ---------------------------------------------------------------------------
# Health / root
# ---------------------------------------------------------------------------
@app.get("/")
def root():
    return jsonify(name="Pulse Messenger API", status="ok", storage="supabase" if storage.using_supabase() else "local")


@app.get("/api/health")
def health():
    return jsonify(status="ok")


# Privacy auto-clear for media files (photos/videos/voice). Called on a schedule
# by pg_cron. Token-protected so only the scheduler can trigger it. The backend
# holds the Supabase service-role key, so it can delete via the Storage API.
@app.route("/api/maintenance/clear-media", methods=["GET", "POST"])
def maintenance_clear_media():
    token = db.get_config("maint_token")
    if not token or request.args.get("token") != token:
        return jsonify(error="Forbidden."), 403
    result = storage.clear_old_media(24)
    return jsonify(result)


# ---------------------------------------------------------------------------
# Link previews (server-side fetch with SSRF guards + small cache)
# ---------------------------------------------------------------------------
_PREVIEW_CACHE = {}  # url -> (ts, data)


def _url_is_safe(url):
    """Allow only public http(s) hosts (blocks localhost / private / metadata IPs)."""
    try:
        p = urlparse(url)
        if p.scheme not in ("http", "https") or not p.hostname:
            return False
        for info in _socket.getaddrinfo(p.hostname, p.port or (443 if p.scheme == "https" else 80)):
            ip = ipaddress.ip_address(info[4][0])
            if (ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_reserved
                    or ip.is_multicast or ip.is_unspecified):
                return False
        return True
    except Exception:
        return False


def _meta(html, prop):
    for pat in (
        r'<meta[^>]+(?:property|name)=["\']%s["\'][^>]*content=["\']([^"\']*)["\']',
        r'<meta[^>]+content=["\']([^"\']*)["\'][^>]*(?:property|name)=["\']%s["\']',
    ):
        m = re.search(pat % re.escape(prop), html, re.I)
        if m:
            return _html_unescape(m.group(1)).strip()
    return None


def _parse_og(html, url):
    title = _meta(html, "og:title")
    if not title:
        t = re.search(r"<title[^>]*>([^<]+)</title>", html, re.I)
        title = _html_unescape(t.group(1)).strip() if t else None
    desc = _meta(html, "og:description") or _meta(html, "description")
    image = _meta(html, "og:image") or _meta(html, "og:image:url")
    site = _meta(html, "og:site_name")
    if image:
        if image.startswith("//"):
            image = "https:" + image
        elif image.startswith("/"):
            p = urlparse(url)
            image = f"{p.scheme}://{p.netloc}{image}"
    out = {"url": url}
    if title:
        out["title"] = title[:200]
    if desc:
        out["description"] = desc[:300]
    if image and image.startswith(("http://", "https://")):
        out["image"] = image[:700]
    if site:
        out["siteName"] = site[:100]
    return out


@app.get("/api/link-preview")
@auth_required
def link_preview():
    url = (request.args.get("url") or "").strip()
    if not url or len(url) > 2048 or not _url_is_safe(url):
        return jsonify(error="Invalid URL."), 400
    now = time.time()
    hit = _PREVIEW_CACHE.get(url)
    if hit and now - hit[0] < 3600:
        return jsonify(hit[1])
    data = {"url": url}
    try:
        resp = requests.get(
            url, timeout=5, allow_redirects=True, stream=True,
            headers={"User-Agent": "Mozilla/5.0 (compatible; TeaLinkPreview/1.0)"},
        )
        if "text/html" in resp.headers.get("Content-Type", ""):
            raw = resp.raw.read(262144, decode_content=True) or b""
            data = _parse_og(raw.decode(resp.encoding or "utf-8", "ignore"), url)
        resp.close()
    except Exception:
        pass
    if len(_PREVIEW_CACHE) > 500:
        _PREVIEW_CACHE.clear()
    _PREVIEW_CACHE[url] = (now, data)
    return jsonify(data)


# ---------------------------------------------------------------------------
# Auth routes
# ---------------------------------------------------------------------------
@app.post("/api/register")
def register():
    data = request.get_json(silent=True) or {}
    username = str(data.get("username", "")).strip().lower()
    display_name = str(data.get("displayName", "")).strip()
    password = str(data.get("password", ""))

    if not USERNAME_RE.match(username):
        return jsonify(error="Username must be 3-20 characters (letters, numbers, _ or . only)."), 400
    if not (1 <= len(display_name) <= 40):
        return jsonify(error="Display name must be 1-40 characters."), 400
    if len(password) < 6:
        return jsonify(error="Password must be at least 6 characters."), 400
    if db.username_exists(username):
        return jsonify(error="That username is already taken."), 409

    password_hash = generate_password_hash(password, method="pbkdf2:sha256")
    avatar_color = secrets.choice(AVATAR_COLORS)
    user = db.create_user(username, display_name, password_hash, avatar_color)
    return jsonify(token=sign_token(user), user=user)


@app.post("/api/login")
def login():
    data = request.get_json(silent=True) or {}
    username = str(data.get("username", "")).strip().lower()
    password = str(data.get("password", ""))

    user = db.get_auth_user(username)
    if not user or not check_password_hash(user["passwordHash"], password):
        return jsonify(error="Wrong username or password."), 401
    user.pop("passwordHash", None)
    return jsonify(token=sign_token(user), user=user)


@app.get("/api/me")
@auth_required
def me():
    return jsonify(user=g.user)


@app.post("/api/me/update")
@auth_required
def update_me():
    data = request.get_json(silent=True) or {}
    me_id = g.user["id"]
    display_name = str(data.get("displayName", "")).strip()
    username = str(data.get("username", "")).strip().lower()
    if not (1 <= len(display_name) <= 40):
        return jsonify(error="Display name must be 1-40 characters."), 400
    if not USERNAME_RE.match(username):
        return jsonify(error="Username must be 3-20 characters (letters, numbers, _ or . only)."), 400
    if username != g.user["username"] and db.username_exists(username):
        return jsonify(error="That username is already taken."), 409
    user = db.update_user(
        me_id, display_name, username,
        avatar_url=data.get("avatarUrl"),
        set_avatar=("avatarUrl" in data),
    )
    return jsonify(user=user)


_FRAMES = {"", "gold", "cyan", "pink", "green", "violet", "fire", "rainbow"}


@app.post("/api/me/style")
@auth_required
def update_style():
    data = request.get_json(silent=True) or {}
    frame = data.get("frame")
    mood = data.get("mood")
    if frame is not None:
        frame = str(frame)[:24]
        if frame not in _FRAMES:
            frame = ""
    if mood is not None:
        mood = str(mood)[:16]
    me = db.set_user_style(g.user["id"],
                           frame=None if frame is None else frame,
                           mood=None if mood is None else mood)
    if not me:
        return jsonify(error="Not found"), 404
    return jsonify(ok=True, me=me)


_BDAY_RE = re.compile(r"^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$")
# max day per month (Feb allows 29 so leap-day birthdays work; no year is stored)
_DAYS_IN_MONTH = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]


def _valid_bday(bday):
    if not _BDAY_RE.match(bday):
        return False
    mm, dd = int(bday[:2]), int(bday[3:])
    return 1 <= dd <= _DAYS_IN_MONTH[mm - 1]


@app.post("/api/me/birthday")
@auth_required
def update_birthday():
    """Set (or clear, with "") the user's birthday as "MM-DD" — no year, so
    nobody's age is stored or shown."""
    data = request.get_json(silent=True) or {}
    bday = str(data.get("birthday") or "").strip()
    if bday and not _valid_bday(bday):
        return jsonify(error="That date doesn't exist."), 400
    me = db.set_user_birthday(g.user["id"], bday)
    if not me:
        return jsonify(error="Not found"), 404
    return jsonify(ok=True, me=me)


@app.post("/api/messages/<int:mid>/star")
@auth_required
def star_message(mid):
    meta = db.get_message_meta(mid)
    if not meta:
        return jsonify(error="Message not found."), 404
    conv = db.get_conversation_by_id(meta["conversationId"])
    if not db.is_conversation_member(conv, g.user["id"]):
        return jsonify(error="Message not found."), 404
    starred = db.toggle_star(g.user["id"], mid)
    if starred is None:
        return jsonify(error="That message can't be starred."), 400
    return jsonify(ok=True, starred=starred)


@app.get("/api/starred")
@auth_required
def get_starred():
    return jsonify(messages=db.list_starred(g.user["id"]))


@app.get("/api/starred/ids")
@auth_required
def get_starred_ids():
    return jsonify(ids=db.starred_ids(g.user["id"]))


@app.post("/api/me/password")
@auth_required
def change_password():
    data = request.get_json(silent=True) or {}
    current = str(data.get("currentPassword", ""))
    newpw = str(data.get("newPassword", ""))
    me_id = g.user["id"]
    full = db.get_auth_user(g.user["username"])
    if not full or not check_password_hash(full["passwordHash"], current):
        return jsonify(error="Current password is incorrect."), 400
    if len(newpw) < 6:
        return jsonify(error="New password must be at least 6 characters."), 400
    db.set_password(me_id, generate_password_hash(newpw, method="pbkdf2:sha256"))
    # password change revokes other sessions; reissue THIS device a fresh token
    token = sign_token({"id": me_id, "username": g.user["username"]})
    return jsonify(ok=True, token=token)


@app.post("/api/me/logout-others")
@auth_required
def logout_others():
    me_id = g.user["id"]
    db.bump_token_version(me_id)
    token = sign_token({"id": me_id, "username": g.user["username"]})
    return jsonify(ok=True, token=token)


# ---------------------------------------------------------------------------
# Search
# ---------------------------------------------------------------------------
@app.get("/api/users/search")
@auth_required
def search():
    q = str(request.args.get("q", "")).strip()
    if not q:
        return jsonify(users=[])
    rows = db.search_users(g.user["id"], q)
    users = [
        {**u, "online": is_online(u["id"]), "relationship": db.relationship(g.user["id"], u["id"])}
        for u in rows
    ]
    return jsonify(users=users)


# ---------------------------------------------------------------------------
# Friends
# ---------------------------------------------------------------------------
@app.post("/api/friends/request")
@auth_required
def friend_request():
    data = request.get_json(silent=True) or {}
    target_id = int(data.get("userId") or 0)
    me_id = g.user["id"]
    if not target_id or target_id == me_id:
        return jsonify(error="Invalid user."), 400
    if not db.get_user_by_id(target_id):
        return jsonify(error="User not found."), 404
    if db.is_blocked_either(me_id, target_id):
        return jsonify(error="You can't add this person."), 403

    existing = db.find_friendship(me_id, target_id)
    if existing:
        if existing["status"] == "accepted":
            return jsonify(error="You are already friends."), 409
        # They already requested me -> accept instead of duplicating.
        if existing["addressee_id"] == me_id:
            db.accept_friendship(existing["id"])
            notify_friend_accepted(me_id, target_id)
            return jsonify(ok=True, status="accepted")
        return jsonify(error="Friend request already sent."), 409

    db.create_friend_request(me_id, target_id)
    emit_to_user(target_id, "friend:request", {"from": {**g.user, "online": is_online(me_id)}})
    return jsonify(ok=True, status="pending")


@app.post("/api/friends/respond")
@auth_required
def friend_respond():
    data = request.get_json(silent=True) or {}
    request_id = int(data.get("requestId") or 0)
    action = str(data.get("action", ""))
    fr = db.get_friendship_by_id(request_id)
    if not fr or fr["addressee_id"] != g.user["id"] or fr["status"] != "pending":
        return jsonify(error="Request not found."), 404

    if action == "accept":
        db.accept_friendship(request_id)
        notify_friend_accepted(fr["requester_id"], fr["addressee_id"])
        return jsonify(ok=True, status="accepted")
    if action == "decline":
        db.delete_friendship(request_id)
        return jsonify(ok=True, status="declined")
    return jsonify(error="Invalid action."), 400


@app.post("/api/friends/remove")
@auth_required
def friend_remove():
    data = request.get_json(silent=True) or {}
    other_id = int(data.get("userId") or 0)
    me_id = g.user["id"]
    if not other_id:
        return jsonify(error="Invalid user."), 400
    db.remove_friend(me_id, other_id)
    emit_to_user(other_id, "friend:removed", {"userId": me_id})
    return jsonify(ok=True)


@app.get("/api/friends")
@auth_required
def friends():
    me_id = g.user["id"]
    rows = db.list_friends(me_id)
    nicks = db.get_nicknames(me_id)
    out = []
    for u in rows:
        conv = db.get_or_create_conversation(me_id, u["id"])
        out.append({**u, "online": is_online(u["id"]), "conversationId": conv["id"],
                    "nickname": nicks.get(u["id"])})
    return jsonify(friends=out)


@app.post("/api/friends/nickname")
@auth_required
def friend_nickname():
    data = request.get_json(silent=True) or {}
    friend_id = int(data.get("userId") or 0)
    nickname = str(data.get("nickname", "")).strip()[:40]
    if not friend_id:
        return jsonify(error="Invalid user."), 400
    db.set_nickname(g.user["id"], friend_id, nickname)
    return jsonify(ok=True, nickname=nickname or None)


@app.post("/api/friends/block")
@auth_required
def friend_block():
    data = request.get_json(silent=True) or {}
    other_id = int(data.get("userId") or 0)
    me_id = g.user["id"]
    if not other_id or other_id == me_id:
        return jsonify(error="Invalid user."), 400
    db.block_user(me_id, other_id)
    # let the other side refresh (they can no longer message me)
    emit_to_user(other_id, "user:blocked", {"userId": me_id})
    return jsonify(ok=True, blocked=True)


@app.post("/api/friends/unblock")
@auth_required
def friend_unblock():
    data = request.get_json(silent=True) or {}
    other_id = int(data.get("userId") or 0)
    me_id = g.user["id"]
    if not other_id:
        return jsonify(error="Invalid user."), 400
    db.unblock_user(me_id, other_id)
    emit_to_user(other_id, "user:unblocked", {"userId": me_id})
    return jsonify(ok=True, blocked=False)


@app.get("/api/friends/requests")
@auth_required
def friend_requests():
    me_id = g.user["id"]
    incoming = [{**r, "online": is_online(r["id"])} for r in db.incoming_requests(me_id)]
    outgoing = db.outgoing_requests(me_id)
    return jsonify(incoming=incoming, outgoing=outgoing)


# ---------------------------------------------------------------------------
# Conversations & messages
# ---------------------------------------------------------------------------
@app.get("/api/conversations")
@auth_required
def conversations():
    return jsonify(conversations=db.list_conversations(g.user["id"]))


@app.get("/api/conversations/<int:cid>/read-settings")
@auth_required
def conversation_read_settings(cid):
    me_id = g.user["id"]
    conv = db.get_conversation_by_id(cid)
    if not db.is_conversation_member(conv, me_id):
        return jsonify(error="Conversation not found."), 404
    return jsonify(hideRead=db.get_hide_read(cid, me_id))


@app.post("/api/conversations/<int:cid>/read-settings")
@auth_required
def set_conversation_read_settings(cid):
    me_id = g.user["id"]
    conv = db.get_conversation_by_id(cid)
    if not db.is_conversation_member(conv, me_id):
        return jsonify(error="Conversation not found."), 404
    data = request.get_json(silent=True) or {}
    hide = bool(data.get("hideRead"))
    if not db.set_hide_read(cid, me_id, hide):
        return jsonify(error="Cannot update read settings for this conversation."), 400
    return jsonify(ok=True, hideRead=hide)


@app.post("/api/conversations/<int:cid>/prefs")
@auth_required
def conversation_prefs(cid):
    me_id = g.user["id"]
    conv = db.get_conversation_by_id(cid)
    if not db.is_conversation_member(conv, me_id):
        return jsonify(error="Conversation not found."), 404
    data = request.get_json(silent=True) or {}
    pinned = data.get("pinned")
    muted = data.get("muted")
    archived = data.get("archived")
    prefs = db.set_conversation_pref(
        me_id, cid,
        pinned=bool(pinned) if pinned is not None else None,
        muted=bool(muted) if muted is not None else None,
        archived=bool(archived) if archived is not None else None,
    )
    return jsonify(ok=True, **prefs)


@app.get("/api/conversations/<int:cid>/messages")
@auth_required
def conversation_messages(cid):
    me_id = g.user["id"]
    conv = db.get_conversation_by_id(cid)
    if not db.is_conversation_member(conv, me_id):
        return jsonify(error="Conversation not found."), 404

    PAGE = 40
    before = request.args.get("before", type=int)
    # lazy-load an older page (no read-marking / no friend payload)
    if before:
        older = db.get_messages(cid, before_id=before, limit=PAGE)
        return jsonify(messages=older, hasMore=len(older) == PAGE)

    messages = db.get_messages(cid, limit=PAGE)
    has_more = len(messages) == PAGE
    if messages:
        last_id = messages[-1]["id"]
        db.mark_read(cid, me_id, last_id)

    pinned = db.get_pinned_message(cid)

    # --- group conversation ---
    if conv.get("is_group"):
        return jsonify(messages=messages, hasMore=has_more, pinnedMessage=pinned,
                       group=db.public_conversation_meta(conv, me_id))

    # --- 1-to-1 conversation ---
    partner_id = db.conversation_partner_id(conv, me_id)
    partner = db.get_user_by_id(partner_id) or {}
    if messages and not db.get_hide_read(cid, me_id):
        emit_to_user(partner_id, "message:read",
                     {"conversationId": cid, "byUserId": me_id, "lastReadMessageId": messages[-1]["id"]})
    return jsonify(
        messages=messages,
        hasMore=has_more,
        pinnedMessage=pinned,
        friend={**partner, "online": is_online(partner_id),
                "iBlocked": db.i_blocked(me_id, partner_id),
                "blockedMe": db.i_blocked(partner_id, me_id)},
        partnerLastRead=db.get_last_read(cid, partner_id),
        partnerLastDelivered=db.get_last_delivered(cid, partner_id),
    )


# ---------------------------------------------------------------------------
# Group chats
# ---------------------------------------------------------------------------
def _group_entry(conv, me_id):
    return {
        "id": conv["id"], "isGroup": True,
        "group": db.public_conversation_meta(conv, me_id),
        "lastMessage": None, "unread": 0, "pinned": False, "muted": False,
    }


@app.post("/api/groups")
@auth_required
def create_group():
    me_id = g.user["id"]
    data = request.get_json(silent=True) or {}
    name = str(data.get("name") or "").strip()
    member_ids = data.get("memberIds") or []
    try:
        member_ids = [int(x) for x in member_ids]
    except (ValueError, TypeError):
        return jsonify(error="Invalid members."), 400
    friend_ids = {f["id"] for f in db.list_friends(me_id)}
    member_ids = [m for m in member_ids if m in friend_ids]
    if len(member_ids) < 2:
        return jsonify(error="Pick at least 2 friends for a group."), 400
    conv = db.create_group(me_id, name, member_ids)
    # tell every member (including me) so their chat list gains the group
    for mid in db.conversation_member_ids(conv):
        emit_to_user(mid, "conversation:new", {"conversation": _group_entry(conv, mid)})
    return jsonify(conversation=_group_entry(conv, me_id))


@app.post("/api/groups/<int:cid>/rename")
@auth_required
def rename_group(cid):
    me_id = g.user["id"]
    conv = db.get_conversation_by_id(cid)
    if not conv or not conv.get("is_group") or not db.is_conversation_member(conv, me_id):
        return jsonify(error="Group not found."), 404
    name = str((request.get_json(silent=True) or {}).get("name") or "").strip()
    if not name:
        return jsonify(error="Name required."), 400
    db.update_group(cid, name=name)
    conv = db.get_conversation_by_id(cid)
    meta = db.public_conversation_meta(conv, me_id)
    emit_conv(conv, "group:updated", {"group": meta})
    return jsonify(ok=True, group=meta)


@app.post("/api/groups/<int:cid>/photo")
@auth_required
def group_photo(cid):
    me_id = g.user["id"]
    conv = db.get_conversation_by_id(cid)
    if not conv or not conv.get("is_group") or not db.is_conversation_member(conv, me_id):
        return jsonify(error="Group not found."), 404
    data = request.get_json(silent=True) or {}
    db.update_group(cid, avatar_url=data.get("avatarUrl"), set_avatar=True)
    conv = db.get_conversation_by_id(cid)
    meta = db.public_conversation_meta(conv, me_id)
    emit_conv(conv, "group:updated", {"group": meta})
    return jsonify(ok=True, group=meta)


@app.post("/api/groups/<int:cid>/members")
@auth_required
def add_members(cid):
    me_id = g.user["id"]
    conv = db.get_conversation_by_id(cid)
    if not conv or not conv.get("is_group") or not db.is_conversation_member(conv, me_id):
        return jsonify(error="Group not found."), 404
    data = request.get_json(silent=True) or {}
    try:
        ids = [int(x) for x in (data.get("memberIds") or [])]
    except (ValueError, TypeError):
        return jsonify(error="Invalid members."), 400
    friend_ids = {f["id"] for f in db.list_friends(me_id)}
    ids = [i for i in ids if i in friend_ids]
    added = db.add_group_members(cid, ids)
    conv = db.get_conversation_by_id(cid)
    meta = db.public_conversation_meta(conv, me_id)
    emit_conv(conv, "group:updated", {"group": meta})
    for mid in added:
        emit_to_user(mid, "conversation:new", {"conversation": _group_entry(conv, mid)})
    return jsonify(ok=True, group=meta)


@app.post("/api/groups/<int:cid>/leave")
@auth_required
def leave_group(cid):
    me_id = g.user["id"]
    conv = db.get_conversation_by_id(cid)
    if not conv or not conv.get("is_group") or not db.is_conversation_member(conv, me_id):
        return jsonify(error="Group not found."), 404
    db.remove_group_member(cid, me_id)
    emit_to_user(me_id, "group:removed", {"conversationId": cid})
    conv = db.get_conversation_by_id(cid)
    meta = db.public_conversation_meta(conv, me_id)
    emit_conv(conv, "group:updated", {"group": meta})
    return jsonify(ok=True)


@app.post("/api/groups/<int:cid>/members/<int:uid>/remove")
@auth_required
def group_member_remove(cid, uid):
    conv = db.get_conversation_by_id(cid)
    if not conv or not conv.get("is_group"):
        return jsonify(error="Not a group."), 404
    members = db.conversation_member_ids(conv)
    if g.user["id"] not in members:
        return jsonify(error="Not a member."), 403
    owner_id = conv.get("owner_id")
    if owner_id and owner_id != g.user["id"]:
        return jsonify(error="Only the admin can remove members."), 403
    db.remove_group_member(cid, uid)
    group = db.public_conversation_meta(conv, g.user["id"])
    emit_conv(conv, "group:updated", {"group": group})
    return jsonify(group=group)


@app.post("/api/groups/<int:cid>/transfer")
@auth_required
def group_transfer(cid):
    data = request.get_json(silent=True) or {}
    new_owner = int(data.get("userId") or 0)
    conv = db.get_conversation_by_id(cid)
    if not conv or not conv.get("is_group"):
        return jsonify(error="Not a group."), 404
    if conv.get("owner_id") != g.user["id"]:
        return jsonify(error="Only the admin can transfer."), 403
    db.transfer_group(cid, new_owner)
    group = db.public_conversation_meta(conv, g.user["id"])
    emit_conv(conv, "group:updated", {"group": group})
    return jsonify(group=group)


@app.post("/api/groups/<int:cid>/description")
@auth_required
def group_description(cid):
    data = request.get_json(silent=True) or {}
    desc = str(data.get("description") or "").strip()[:500]
    conv = db.get_conversation_by_id(cid)
    if not conv or not conv.get("is_group"):
        return jsonify(error="Not a group."), 404
    members = db.conversation_member_ids(conv)
    if g.user["id"] not in members:
        return jsonify(error="Not a member."), 403
    db.set_group_description(cid, desc)
    group = db.public_conversation_meta(conv, g.user["id"])
    emit_conv(conv, "group:updated", {"group": group})
    return jsonify(group=group)


@app.get("/api/messages/<int:mid>/seen")
@auth_required
def message_seen(mid):
    meta = db.get_message_meta(mid)
    if not meta:
        return jsonify(error="Message not found."), 404
    seen_by = db.get_read_by(meta["conversationId"])
    return jsonify(seenBy=seen_by)


@app.get("/api/conversations/<int:cid>/media")
@auth_required
def conversation_media(cid):
    conv = db.get_conversation_by_id(cid)
    if not conv or not db.is_conversation_member(conv, g.user["id"]):
        return jsonify(error="Not found."), 404
    media = db.get_conversation_media(cid)
    return jsonify(media=media)


@app.post("/api/me/privacy")
@auth_required
def me_privacy():
    data = request.get_json(silent=True) or {}
    for key, val in data.items():
        store_key = {"hideLastSeen": "lastSeen", "hideReadReceipts": "readReceipts"}.get(key, key)
        if store_key in ("lastSeen", "readReceipts", "online"):
            db.set_user_privacy(g.user["id"], store_key, bool(val))
    me = db.get_user_by_id(g.user["id"])
    return jsonify(me=me)


# ---------------------------------------------------------------------------
# Upload
# ---------------------------------------------------------------------------
@app.post("/api/upload/sign")
@auth_required
def upload_sign():
    """Return a signed URL so the client can upload directly to Supabase."""
    data = request.get_json(silent=True) or {}
    name = str(data.get("name") or "file")[:200]
    kind = data.get("kind")
    prefix = "avatars" if kind == "avatar" else ("reels" if kind == "reel" else "")
    info = storage.create_signed_upload(name, prefix=prefix)
    if not info:
        return jsonify(error="Direct upload unavailable."), 503
    return jsonify(info)


@app.post("/api/upload")
@auth_required
def upload():
    f = request.files.get("file")
    if not f:
        return jsonify(error="No file uploaded."), 400
    # Avatars go to a permanent sub-folder so the privacy auto-clear (which only
    # sweeps the bucket root) never deletes them.
    _k = request.form.get("kind")
    prefix = "avatars" if _k == "avatar" else ("reels" if _k == "reel" else "")
    try:
        info = storage.save_file(f, prefix=prefix)
    except storage.TooLarge:
        return jsonify(error="File is too large (max 100 MB)."), 400
    except Exception:
        return jsonify(error="Upload failed."), 400
    return jsonify(info)


@app.errorhandler(413)
def too_large(_e):
    return jsonify(error="File is too large (max 100 MB)."), 413


# Serve locally-stored uploads (only used when Supabase Storage is not configured).
@app.get("/uploads/<path:filename>")
def serve_upload(filename):
    return send_from_directory(storage.LOCAL_DIR, filename)


# ---------------------------------------------------------------------------
# Music / Notes
# ---------------------------------------------------------------------------
def _sanitize_music(m):
    """Keep only the safe fields of an attached song; require https URLs."""
    if not isinstance(m, dict):
        return None
    url = str(m.get("url") or "")
    art = str(m.get("art") or "")
    if not url.startswith("https://"):
        return None
    return {
        "title": str(m.get("title") or "")[:120],
        "artist": str(m.get("artist") or "")[:120],
        "art": art[:300] if art.startswith("https://") else "",
        "url": url[:400],
    }


_MUSIC_SEEDS = [
    "Taylor Swift", "The Weeknd", "Bruno Mars", "Ed Sheeran", "Billie Eilish",
    "BTS", "Olivia Rodrigo", "Coldplay", "Dua Lipa", "Adele", "Lady Gaga",
    "SB19", "Ben&Ben", "Moira Dela Torre", "Arthur Nery", "Juan Karlos",
    "Sarah Geronimo", "December Avenue", "Cup of Joe", "Bini",
]

_TRENDING_CACHE = {"time": 0, "results": []}

def _get_trending():
    now = time.time()
    if now - _TRENDING_CACHE["time"] < 3600 and _TRENDING_CACHE["results"]:
        return _TRENDING_CACHE["results"]
    seen, out = set(), []
    genres = ["pop", "hip hop", "rnb", "rock", "k pop", "opm", "indie", "latin", "reggae", "jazz", "electronic", "folk"]
    terms = random.sample(_MUSIC_SEEDS, 4) + random.sample(genres, 3)
    for term in terms:
        try:
            for s in _itunes_songs(term, 10):
                if s["url"] in seen:
                    continue
                seen.add(s["url"])
                out.append(s)
        except Exception:
            continue
    random.shuffle(out)
    _TRENDING_CACHE["results"] = out[:50]
    _TRENDING_CACHE["time"] = now
    return _TRENDING_CACHE["results"]


def _itunes_songs(term, limit):
    r = requests.get(
        "https://itunes.apple.com/search",
        params={"term": term, "media": "music", "entity": "song", "limit": limit},
        headers={"User-Agent": "Mozilla/5.0 (compatible; TeaApp/1.0)"},
        timeout=8,
    )
    out = []
    for it in (r.json().get("results") or []):
        prev = it.get("previewUrl")
        if not prev:
            continue
        art = it.get("artworkUrl100") or ""
        out.append({
            "title": (it.get("trackName") or "")[:120],
            "artist": (it.get("artistName") or "")[:120],
            "art": art.replace("100x100bb", "200x200bb") if art else "",
            "url": prev,
        })
    return out


@app.get("/api/music/search")
@auth_required
def music_search():
    q = str(request.args.get("q", "")).strip()
    if not q:
        return jsonify(results=_get_trending(), trending=True)
    try:
        return jsonify(results=_itunes_songs(q, 30))
    except Exception:
        return jsonify(results=[])


@app.get("/api/note")
@auth_required
def get_note():
    note = db.get_user_note(g.user["id"])
    return jsonify(note=note)


@app.post("/api/note")
@auth_required
def set_note():
    data = request.get_json(silent=True) or {}
    text = str(data.get("text") or "").strip()[:60]
    music = _sanitize_music(data.get("music")) if data.get("music") else None
    if not text and not music:
        db.clear_note(g.user["id"])
        return jsonify(ok=True, cleared=True)
    db.set_note(g.user["id"], text, music)
    return jsonify(ok=True)


@app.delete("/api/note")
@auth_required
def clear_note():
    db.clear_note(g.user["id"])
    return jsonify(ok=True)


# ---------------------------------------------------------------------------
# Reels (short videos)
# ---------------------------------------------------------------------------
LINK_PATTERNS = [
    (r'(?:youtube\.com/watch\?.*v=|youtu\.be/|youtube\.com/shorts/)([\w-]{11})', 'youtube'),
    (r'tiktok\.com/@[\w.]+/video/(\d+)', 'tiktok'),
]


def _parse_video_link(url):
    for pattern, platform in LINK_PATTERNS:
        m = re.search(pattern, url)
        if m:
            vid = m.group(1)
            if platform == 'youtube':
                return f"https://www.youtube.com/embed/{vid}?autoplay=1&mute=1&loop=1&playlist={vid}&rel=0&playsinline=1&controls=0&enablejsapi=1", platform
            elif platform == 'tiktok':
                return f"https://www.tiktok.com/embed/v2/{vid}", platform
    return None, None


@app.post("/api/reels")
@auth_required
def create_reel():
    data = request.get_json(silent=True) or {}
    video_url = str(data.get("videoUrl") or "").strip()
    caption = str(data.get("caption") or "").strip()[:500]
    if not video_url:
        return jsonify(error="No video."), 400
    reel = db.create_reel(g.user["id"], video_url, caption)
    return jsonify(reel=reel)


@app.post("/api/reels/link")
@auth_required
def create_reel_from_link():
    """Create a reel from a YouTube Shorts or TikTok link."""
    data = request.get_json(silent=True) or {}
    url = str(data.get("url") or "").strip()
    caption = str(data.get("caption") or "").strip()[:500]
    if not url:
        return jsonify(error="No link."), 400
    embed_url, platform = _parse_video_link(url)
    if not embed_url:
        return jsonify(error="Unsupported. Paste a YouTube Shorts or TikTok link."), 400
    reel = db.create_reel(g.user["id"], embed_url, caption)
    return jsonify(reel=reel)


@app.get("/api/reels")
@auth_required
def get_reels():
    before = request.args.get("before", type=int)
    following = request.args.get("following") in ("1", "true")
    # fetch one extra row so hasMore is exact (a page of exactly 10 used to
    # report a phantom next page)
    reels = db.list_reels(g.user["id"], before_id=before, limit=11, following_only=following)
    has_more = len(reels) > 10
    return jsonify(reels=reels[:10], hasMore=has_more)


@app.post("/api/reels/<int:rid>/like")
@auth_required
def like_reel(rid):
    return jsonify(db.toggle_reel_like(rid, g.user["id"]))


@app.post("/api/reels/<int:rid>/view")
@auth_required
def view_reel(rid):
    return jsonify(views=db.increment_reel_views(rid, g.user["id"]))


@app.get("/api/reels/<int:rid>/comments")
@auth_required
def get_reel_comments(rid):
    return jsonify(comments=db.list_reel_comments(rid))


@app.post("/api/reels/<int:rid>/comments")
@auth_required
def add_reel_comment(rid):
    data = request.get_json(silent=True) or {}
    text = str(data.get("text") or "").strip()[:500]
    if not text:
        return jsonify(error="Empty comment."), 400
    c = db.add_reel_comment(rid, g.user["id"], text)
    if not c:
        return jsonify(error="Reel not found."), 404
    return jsonify(comment=c)


@app.delete("/api/reels/comments/<int:cid>")
@auth_required
def remove_reel_comment(cid):
    ok = db.delete_reel_comment(cid, g.user["id"])
    if not ok:
        return jsonify(error="Not found."), 404
    return jsonify(ok=True)


@app.post("/api/users/<int:uid>/follow")
@auth_required
def follow_user(uid):
    return jsonify(db.toggle_follow(g.user["id"], uid))


@app.delete("/api/reels/<int:rid>")
@auth_required
def remove_reel(rid):
    ok = db.delete_reel(rid, g.user["id"])
    if not ok:
        return jsonify(error="Not found."), 404
    return jsonify(ok=True)


# ---------------------------------------------------------------------------
# Status / Story feed (legacy /api/status endpoints for the frontend)
# ---------------------------------------------------------------------------
@app.get("/api/status")
@auth_required
def status_feed():
    return jsonify(feed=db.status_feed(g.user["id"]))


@app.post("/api/status")
@auth_required
def create_status():
    data = request.get_json(silent=True) or {}
    media_url = str(data.get("mediaUrl") or "").strip() or None
    media_type = str(data.get("mediaType") or "").strip() or None
    text = str(data.get("text") or "").strip()[:700] or None
    bg = str(data.get("bgColor") or "").strip()[:32] or None
    if not media_url and not text:
        return jsonify(error="Empty status."), 400
    st = db.create_story(g.user["id"], media_url=media_url, media_type=media_type, text=text, bg_color=bg)
    return jsonify(status=st)


@app.get("/api/status/<int:sid>")
@auth_required
def status_detail(sid):
    story = db.get_story_by_id(sid)
    if not story:
        return jsonify(error="Not found."), 404
    viewers = db.get_story_viewers(sid)
    story["viewers"] = viewers
    return jsonify(story=story)


@app.post("/api/status/<int:sid>/view")
@auth_required
def view_status(sid):
    db.view_story(sid, g.user["id"])
    return jsonify(ok=True)


@app.get("/api/status/<int:sid>/viewers")
@auth_required
def status_viewers(sid):
    story = db.get_story_by_id(sid)
    if not story or story.get("userId") != g.user["id"]:
        return jsonify(error="Not found."), 404
    viewers = db.get_story_viewers(sid)
    return jsonify(viewers=viewers)


@app.delete("/api/status/<int:sid>")
@auth_required
def remove_status(sid):
    ok = db.delete_story(sid, g.user["id"])
    if not ok:
        return jsonify(error="Not found."), 404
    return jsonify(ok=True)


# ---------------------------------------------------------------------------
# Stories (My Day)
# ---------------------------------------------------------------------------
@app.post("/api/stories")
@auth_required
def create_story():
    data = request.get_json(silent=True) or {}
    media_url = str(data.get("mediaUrl") or "").strip()
    media_type = str(data.get("mediaType") or "").strip()
    caption = str(data.get("caption") or "").strip()[:500] or None
    if not media_url or media_type not in ("image", "video"):
        return jsonify(error="mediaUrl and mediaType (image|video) required."), 400
    story = db.create_story(g.user["id"], media_url, media_type, caption)
    # Notify friends via socket so their story tray updates
    for fid in [f["id"] for f in db.list_friends(g.user["id"])]:
        emit_to_user(fid, "story:new", {"story": story})
    return jsonify(story=story)


@app.get("/api/stories/tray")
@auth_required
def stories_tray():
    stories = db.get_friends_stories(g.user["id"])
    return jsonify(stories=stories)


@app.get("/api/stories/me")
@auth_required
def my_stories():
    stories = db.get_user_stories(g.user["id"])
    return jsonify(stories=stories)


@app.get("/api/stories/<int:story_id>")
@auth_required
def get_story(story_id):
    story = db.get_story_by_id(story_id)
    if not story:
        return jsonify(error="Story not found."), 404
    viewers = db.get_story_viewers(story_id)
    story["viewers"] = viewers
    return jsonify(story=story)


@app.post("/api/stories/<int:story_id>/view")
@auth_required
def view_story(story_id):
    is_new = db.view_story(story_id, g.user["id"])
    return jsonify(viewed=True, newView=is_new)


@app.delete("/api/stories/<int:story_id>")
@auth_required
def delete_story(story_id):
    ok = db.delete_story(story_id, g.user["id"])
    if not ok:
        return jsonify(error="Not found or not yours."), 404
    for fid in [f["id"] for f in db.list_friends(g.user["id"])]:
        emit_to_user(fid, "story:delete", {"storyId": story_id})
    return jsonify(ok=True)


# Maintenance: clean expired stories (called by pg_cron)
@app.route("/api/maintenance/clear-stories", methods=["GET", "POST"])
def maintenance_clear_stories():
    token = db.get_config("maint_token")
    if not token or request.args.get("token") != token:
        return jsonify(error="Forbidden."), 403
    count = db.cleanup_expired_stories()
    return jsonify(deleted=count)


# ---------------------------------------------------------------------------
# Push notifications (content-free: "X sent you a message")
# ---------------------------------------------------------------------------
@app.get("/api/push/key")
def push_key():
    return jsonify(key=push.public_key())


@app.post("/api/push/subscribe")
@auth_required
def push_subscribe():
    data = request.get_json(silent=True) or {}
    endpoint = str(data.get("endpoint") or "")
    keys = data.get("keys") or {}
    p256dh = str(keys.get("p256dh") or "")
    auth = str(keys.get("auth") or "")
    if not endpoint or not p256dh or not auth:
        return jsonify(error="Invalid subscription."), 400
    db.save_push_subscription(g.user["id"], endpoint, p256dh, auth)
    return jsonify(ok=True)


@app.post("/api/push/unsubscribe")
@auth_required
def push_unsubscribe():
    data = request.get_json(silent=True) or {}
    endpoint = str(data.get("endpoint") or "")
    if endpoint:
        db.delete_push_subscription(endpoint)
    return jsonify(ok=True)


@app.post("/api/push/test")
@auth_required
def push_test():
    return jsonify(push.send_to_user(g.user["id"], "Tea 🍵", "Test notification — it works!", force=True))


# ---------------------------------------------------------------------------
# Socket.IO
# ---------------------------------------------------------------------------
@socketio.on("connect")
def on_connect(auth):
    token = auth.get("token") if isinstance(auth, dict) else None
    user = user_from_token(token) if token else None
    if not user:
        raise ConnectionRefusedError("unauthorized")  # reject the connection
    uid = user["id"]
    sid = request.sid
    sid_user[sid] = uid
    was_offline = not is_online(uid)
    online.setdefault(uid, set()).add(sid)
    join_room(f"user:{uid}")
    if was_offline:
        db.set_last_seen(uid)
        broadcast_presence(uid, True)
    # Now that this user is connected, mark messages waiting for them as
    # delivered and let the senders' ticks turn to ✓✓.
    socketio.start_background_task(_deliver_pending, uid)


def _deliver_pending(uid):
    for d in db.deliver_all_pending(uid):
        emit_to_user(d["partnerId"], "message:delivered", {
            "conversationId": d["conversationId"],
            "byUserId": uid,
            "lastDeliveredMessageId": d["lastDeliveredMessageId"],
        })


@socketio.on("disconnect")
def on_disconnect():
    sid = request.sid
    active_sids.discard(sid)
    uid = sid_user.pop(sid, None)
    if uid is None:
        return
    sids = online.get(uid)
    if sids and sid in sids:
        sids.discard(sid)
        if not sids:
            online.pop(uid, None)
            db.set_last_seen(uid)
            broadcast_presence(uid, False)


@socketio.on("presence:active")
def on_presence_active(payload):
    sid = request.sid
    if sid not in sid_user:
        return
    if (payload or {}).get("active"):
        active_sids.add(sid)
    else:
        active_sids.discard(sid)


def _push_message(recipient_id, title, body, conversation_id):
    """Background task: push to one recipient with deep-link + app-badge data."""
    data = {"conversationId": conversation_id, "badge": db.total_unread(recipient_id)}
    push.send_to_user(recipient_id, title, body, data=data)


@socketio.on("message:send")
def on_message_send(payload):
    uid = sid_user.get(request.sid)
    if not uid:
        return {"error": "Not authenticated."}
    payload = payload or {}
    to_user_id = int(payload.get("toUserId") or 0)
    conv_id = int(payload.get("conversationId") or 0)
    body = str(payload.get("body") or "")[:5000]
    attachment = payload.get("attachment")
    reply_to_id = int(payload.get("replyToId") or 0) or None

    if not body and not attachment:
        return {"error": "Empty message."}

    sender = db.get_user_by_id(uid)

    # --- group message (client passes conversationId of a group) ---
    if conv_id:
        conv = db.get_conversation_by_id(conv_id)
        if not conv or not conv.get("is_group"):
            return {"error": "Conversation not found."}
        if not db.is_conversation_member(conv, uid):
            return {"error": "You are not in this group."}
    else:
        # --- 1-to-1 message ---
        if not to_user_id:
            return {"error": "Missing recipient."}
        fr = db.find_friendship(uid, to_user_id)
        if not fr or fr["status"] != "accepted":
            return {"error": "You can only message your friends."}
        if db.is_blocked_either(uid, to_user_id):
            return {"error": "You can't message this person."}
        conv = db.get_or_create_conversation(uid, to_user_id)

    if reply_to_id:
        rmeta = db.get_message_meta(reply_to_id)
        if not rmeta or rmeta["conversationId"] != conv["id"]:
            reply_to_id = None
    msg = db.create_message(
        conv["id"], uid, body,
        attachment.get("url") if attachment else None,
        attachment.get("type") if attachment else None,
        attachment.get("name") if attachment else None,
        reply_to_id=reply_to_id,
    )
    client_id = payload.get("clientId")
    if client_id:
        msg["clientId"] = client_id
    db.mark_read(conv["id"], uid, msg["id"])

    is_group = bool(conv.get("is_group"))
    # a new message revives the chat: bump the 🔥 streak and un-archive it
    streak = db.bump_streak(conv["id"], uid) if not is_group else None
    try:
        db.clear_conversation_archived(conv["id"])
    except Exception:
        pass
    envelope = {"message": msg, "conversationId": conv["id"], "isGroup": is_group, "sender": sender}
    if streak is not None:
        envelope["streak"] = streak
    if not is_group:
        recipient = db.get_user_by_id(db.conversation_partner_id(conv, uid))
        envelope["participants"] = {str(uid): sender, str(recipient["id"]): recipient} if recipient else {str(uid): sender}

    emit_conv(conv, "message:new", envelope)

    # Work out who was @mentioned (group only) so they're notified even if muted.
    mentioned = set()
    if is_group and body:
        tokens = set(re.findall(r"(?:^|\s)@(\w{2,32})", body.lower()))
        if tokens:
            for mem_id in db.conversation_member_ids(conv):
                u = db.get_user_by_id(mem_id)
                if u and u["username"].lower() in tokens:
                    mentioned.add(mem_id)

    # Push to recipients who aren't actively in the app and haven't muted this chat
    # (mentions override mute).
    sender_name = sender["displayName"] if sender else "Someone"
    title = (conv.get("name") or "Group") if is_group else sender_name
    preview = body or ""
    if attachment:
        atype = attachment.get("type", "")
        aname = attachment.get("name", "")
        if atype == "image": preview = "📷 Photo"
        elif atype == "video": preview = "🎥 Video"
        elif atype == "voice": preview = "🎤 Voice message"
        elif atype == "location": preview = "📍 Location"
        elif aname: preview = f"📎 {aname[:40]}"
        else: preview = "📎 Attachment"
    for mid in db.conversation_member_ids(conv):
        if not mid or mid == uid or is_active(mid):
            continue
        is_mention = mid in mentioned
        if not is_mention and db.is_muted(mid, conv["id"]):
            continue
        body_for = (f"{sender['displayName']} mentioned you") if is_mention else ((f"{sender_name}: {preview}") if is_group else preview)
        socketio.start_background_task(_push_message, mid, title, body_for[:120], conv["id"])
    return {"ok": True, "message": msg}


@socketio.on("typing")
def on_typing(payload):
    uid = sid_user.get(request.sid)
    if not uid:
        return
    payload = payload or {}
    conv_id = int(payload.get("conversationId") or 0)
    to_user_id = int(payload.get("toUserId") or 0)
    if conv_id:
        conv = db.get_conversation_by_id(conv_id)
        if not db.is_conversation_member(conv, uid):
            return
    elif to_user_id:
        fr = db.find_friendship(uid, to_user_id)
        if not fr or fr["status"] != "accepted":
            return
        conv = db.get_or_create_conversation(uid, to_user_id)
    else:
        return
    me = db.get_user_by_id(uid)
    emit_conv(conv, "typing", {
        "conversationId": conv["id"],
        "fromUserId": uid,
        "fromName": me["displayName"] if me else "",
        "isTyping": bool(payload.get("isTyping")),
    }, exclude=uid)


@socketio.on("message:read")
def on_message_read(payload):
    uid = sid_user.get(request.sid)
    if not uid:
        return
    payload = payload or {}
    cid = int(payload.get("conversationId") or 0)
    conv = db.get_conversation_by_id(cid)
    if not db.is_conversation_member(conv, uid):
        return
    last = db.get_last_message(cid)
    if not last:
        return
    db.mark_read(cid, uid, last["id"])
    # Reading implies delivered too — keep the delivered marker in step.
    db.mark_conversation_delivered(cid, uid)
    # Per-message seen ticks are only shown in 1-to-1 chats.
    if not conv.get("is_group") and not db.get_hide_read(cid, uid):
        partner_id = db.conversation_partner_id(conv, uid)
        emit_to_user(partner_id, "message:read",
                     {"conversationId": cid, "byUserId": uid, "lastReadMessageId": last["id"]})


@socketio.on("message:delivered")
def on_message_delivered(payload):
    uid = sid_user.get(request.sid)
    if not uid:
        return
    cid = int((payload or {}).get("conversationId") or 0)
    if not cid:
        return
    conv = db.get_conversation_by_id(cid)
    if not db.is_conversation_member(conv, uid):
        return
    last_id = db.mark_conversation_delivered(cid, uid)
    if not last_id or conv.get("is_group"):
        return
    partner_id = db.conversation_partner_id(conv, uid)
    emit_to_user(partner_id, "message:delivered",
                 {"conversationId": cid, "byUserId": uid, "lastDeliveredMessageId": last_id})


ALLOWED_REACTIONS = {"👍", "❤️", "😂", "😮", "😢", "😡"}


@socketio.on("message:react")
def on_message_react(payload):
    uid = sid_user.get(request.sid)
    if not uid:
        return {"error": "Not authenticated."}
    payload = payload or {}
    message_id = int(payload.get("messageId") or 0)
    emoji = str(payload.get("emoji") or "").strip()
    if not message_id or not emoji or len(emoji) > 12:
        return {"error": "Invalid reaction."}
    meta = db.get_message_meta(message_id)
    if not meta:
        return {"error": "Message not found."}
    conv = db.get_conversation_by_id(meta["conversationId"])
    if not db.is_conversation_member(conv, uid):
        return {"error": "Not allowed."}
    reactions = db.toggle_reaction(message_id, uid, emoji)
    data = {"messageId": message_id, "conversationId": meta["conversationId"], "reactions": reactions}
    emit_conv(conv, "message:reaction", data)
    return {"ok": True, "reactions": reactions}


@socketio.on("message:edit")
def on_message_edit(payload):
    uid = sid_user.get(request.sid)
    if not uid:
        return {"error": "Not authenticated."}
    payload = payload or {}
    message_id = int(payload.get("messageId") or 0)
    body = str(payload.get("body") or "").strip()[:5000]
    if not message_id or not body:
        return {"error": "Empty message."}
    meta = db.get_message_meta(message_id)
    if not meta:
        return {"error": "Message not found."}
    if meta["senderId"] != uid:
        return {"error": "You can only edit your own messages."}
    db.edit_message(message_id, body)
    conv = db.get_conversation_by_id(meta["conversationId"])
    data = {"messageId": message_id, "conversationId": meta["conversationId"], "body": body, "edited": True}
    emit_conv(conv, "message:edited", data)
    return {"ok": True}


@socketio.on("message:delete")
def on_message_delete(payload):
    uid = sid_user.get(request.sid)
    if not uid:
        return {"error": "Not authenticated."}
    payload = payload or {}
    message_id = int(payload.get("messageId") or 0)
    meta = db.get_message_meta(message_id)
    if not meta:
        return {"error": "Message not found."}
    if meta["senderId"] != uid:
        return {"error": "You can only unsend your own messages."}
    conv = db.get_conversation_by_id(meta["conversationId"])
    db.unsend_message(message_id)
    data = {"messageId": message_id, "conversationId": meta["conversationId"]}
    emit_conv(conv, "message:unsent", data)
    return {"ok": True}


@socketio.on("message:pin")
def on_message_pin(payload):
    uid = sid_user.get(request.sid)
    if not uid:
        return {"error": "Not authenticated."}
    payload = payload or {}
    cid = int(payload.get("conversationId") or 0)
    message_id = int(payload.get("messageId") or 0) or None
    conv = db.get_conversation_by_id(cid)
    if not db.is_conversation_member(conv, uid):
        return {"error": "Conversation not found."}
    pinned = db.set_pinned_message(cid, message_id)
    emit_conv(conv, "conversation:pin", {"conversationId": cid, "message": pinned})
    return {"ok": True, "message": pinned}


@socketio.on("conversation:delete")
def on_conversation_delete(payload):
    uid = sid_user.get(request.sid)
    if not uid:
        return {"error": "Not authenticated."}
    payload = payload or {}
    cid = int(payload.get("conversationId") or 0)
    conv = db.get_conversation_by_id(cid)
    if not db.is_conversation_member(conv, uid):
        return {"error": "Not allowed."}
    db.delete_conversation_messages(cid)
    data = {"conversationId": cid}
    emit_conv(conv, "conversation:cleared", data)
    return {"ok": True}


# ---------------------------------------------------------------------------
# Stories (My Day) — Socket.IO
# ---------------------------------------------------------------------------
@socketio.on("story:view")
def on_story_view(payload):
    uid = sid_user.get(request.sid)
    if not uid:
        return {"error": "Not authenticated."}
    payload = payload or {}
    story_id = int(payload.get("storyId") or 0)
    if not story_id:
        return {"error": "storyId required."}
    is_new = db.view_story(story_id, uid)
    # Notify story owner of new view
    story = db.get_story_by_id(story_id)
    if story and is_new:
        emit_to_user(story["userId"], "story:viewed", {"storyId": story_id, "viewerId": uid})
    return {"ok": True, "newView": is_new}


# ---------------------------------------------------------------------------
# WebRTC call signaling — relay to the other peer (frontend uses different
# event names for outbound vs inbound, so we translate here).
# ---------------------------------------------------------------------------
_CALL_RELAY = {
    "call:invite": "call:incoming",   # caller → callee
    "call:answer": "call:answered",   # callee → caller
    "call:reject": "call:rejected",   # callee → caller
    "call:cancel": "call:canceled",   # caller → callee
    "call:end":    "call:ended",      # either side → the other
    "call:ice":    "call:ice",        # same name both ways
    "call:busy":   "call:busy",
    "call:dismiss":"call:dismiss",
}


# In-memory store for pending call offers (keyed by callee user_id).
# When a callee opens the app after receiving a push, they can claim the offer.
_pending_calls = {}

# Live/ringing calls keyed by callId, so the server can write an Instagram-style
# call log line into the chat ("Video chat · 1h 2m", "Missed voice call") with a
# duration it measured itself. There is deliberately NO maximum call length.
_calls = {}
_CALLS_MAX_AGE = 48 * 3600  # only to drop entries orphaned by a crash/disconnect


def fmt_call_duration(secs):
    secs = max(0, int(secs))
    h, rem = divmod(secs, 3600)
    m, sec = divmod(rem, 60)
    if h:
        return f"{h}h {m}m {sec}s" if sec else f"{h}h {m}m"
    if m:
        return f"{m}m {sec}s" if sec else f"{m}m"
    return f"{sec}s"


def _call_log_text(media, outcome, secs=0):
    video = media == "video"
    if outcome == "ended":
        return f"{'📹 Video chat' if video else '📞 Voice call'} · {fmt_call_duration(secs)}"
    if outcome == "declined":
        return f"{'📹' if video else '📞'} {'Video' if video else 'Voice'} call declined"
    return f"{'📹' if video else '📞'} Missed {'video' if video else 'voice'} call"


def _log_call(call, outcome):
    """Post the call log message into the 1-to-1 conversation (never raises)."""
    try:
        caller, callee = call["caller"], call["callee"]
        conv = db.get_or_create_conversation(caller, callee)
        secs = (time.time() - call["answered"]) if call.get("answered") else 0
        if outcome == "ended" and not call.get("answered"):
            outcome = "missed"
        body = _call_log_text(call["media"], outcome, secs)
        msg = db.create_message(conv["id"], caller, body)
        db.mark_read(conv["id"], caller, msg["id"])
        sender = db.get_user_by_id(caller)
        other = db.get_user_by_id(callee)
        envelope = {"message": msg, "conversationId": conv["id"], "isGroup": False, "sender": sender,
                    "participants": {str(caller): sender, str(callee): other} if other else {str(caller): sender}}
        emit_conv(conv, "message:new", envelope)
    except Exception as e:  # logging a call must never break signalling
        print(f"[call] log failed: {e}")


def _finish_call(call_id, outcome):
    call = _calls.pop(call_id, None) if call_id else None
    if call:
        _log_call(call, outcome)


def _make_call_handler(ev, out_ev):
    def handler(payload):
        uid = sid_user.get(request.sid)
        if not uid:
            return {"error": "Not authenticated."}
        payload = payload or {}
        to_uid = int(payload.get("toUserId") or 0)
        if not to_uid:
            return {"ok": True}
        if ev == "call:invite":
            caller = db.get_user_by_id(uid)
            caller_name = caller["displayName"] if caller else "Someone"
            media = payload.get("media", "audio")
            is_video = media == "video"
            # Store the pending offer so the callee can claim it after opening via push
            _pending_calls[to_uid] = {
                "callId": payload.get("callId"),
                "fromUserId": uid,
                "fromUser": caller,
                "media": media,
                "sdp": payload.get("sdp"),
                "ts": time.time(),
            }
            now_ts = time.time()
            for k in [k for k, v in _calls.items() if now_ts - v["ts"] > _CALLS_MAX_AGE]:
                _calls.pop(k, None)
            if payload.get("callId"):
                _calls[str(payload["callId"])] = {"caller": uid, "callee": to_uid, "media": media,
                                                  "ts": now_ts, "answered": None}
            emit_to_user(to_uid, out_ev, {**payload, "fromUserId": uid})
            online = is_online(to_uid)
            if not online:
                title = f"{caller_name} is calling"
                body = f"Incoming {'video' if is_video else 'voice'} call"
                data = {
                    "callId": payload.get("callId"),
                    "fromUserId": uid,
                    "media": media,
                    "type": "call",
                }
                socketio.start_background_task(push.send_to_user, to_uid, title, body, force=True, data=data)
            return {"ok": True, "awaitingPeer": not online}
        cid = str(payload.get("callId") or "")
        known = _calls.get(cid)
        if known and uid in (known["caller"], known["callee"]):
            if ev == "call:answer":
                known["answered"] = time.time()
            elif ev == "call:reject":
                _finish_call(cid, "declined")
            elif ev in ("call:cancel", "call:busy"):
                _finish_call(cid, "missed")
            elif ev == "call:end":
                _finish_call(cid, "ended")
        if ev == "call:answer":
            _pending_calls.pop(uid, None)
        if ev == "call:cancel" or ev == "call:end":
            _pending_calls.pop(to_uid, None)
            _pending_calls.pop(uid, None)
        emit_to_user(to_uid, out_ev, {**payload, "fromUserId": uid})
        return {"ok": True}
    handler.__name__ = f"on_{ev.replace(':', '_')}"
    return handler


for _ev, _out in _CALL_RELAY.items():
    socketio.on(_ev)(_make_call_handler(_ev, _out))


@app.get("/api/call/pending")
@auth_required
def get_pending_call():
    """Return any pending call offer. Used after the app opens from a push."""
    call = _pending_calls.get(g.user["id"])
    if not call:
        return jsonify(call=None)
    # Expire after 60 seconds
    if time.time() - call.get("ts", 0) > 60:
        _pending_calls.pop(g.user["id"], None)
        return jsonify(call=None)
    return jsonify(call=call)


# ICE/TURN servers for WebRTC. A TURN relay lets calls connect even when both
# users are behind strict NATs / mobile carriers (no direct peer-to-peer path).
#
# Reliability order:
#   1. Metered.ca — set METERED_APP + METERED_API_KEY (free 50GB/mo tier). The
#      server fetches fresh, time-limited credentials so the API key never
#      reaches the browser. THIS is the recommended way to make calls connect
#      from any network.
#   2. A dedicated relay via TURN_URL / TURN_USERNAME / TURN_CREDENTIAL.
#   3. Best-effort free public relay (may be slow/unavailable).
_TURN_URL = os.environ.get("TURN_URL", "").strip()
_TURN_USER = os.environ.get("TURN_USERNAME", "").strip()
_TURN_CRED = os.environ.get("TURN_CREDENTIAL", "").strip()
_METERED_APP = os.environ.get("METERED_APP", "").strip()
_METERED_KEY = os.environ.get("METERED_API_KEY", "").strip()

_GOOGLE_STUN = {"urls": [
    "stun:stun.l.google.com:19302",
    "stun:stun1.l.google.com:19302",
    "stun:stun2.l.google.com:19302",
    "stun:stun3.l.google.com:19302",
]}
_metered_cache = {"servers": None, "ts": 0.0}


def _metered_ice():
    """Fresh TURN credentials from Metered's free tier (cached ~30 min so we
    don't hammer their API). Returns a list of iceServer dicts or None."""
    if not (_METERED_APP and _METERED_KEY):
        return None
    now = time.time()
    if _metered_cache["servers"] and now - _metered_cache["ts"] < 1800:
        return _metered_cache["servers"]
    try:
        resp = requests.get(
            f"https://{_METERED_APP}.metered.live/api/v1/turn/credentials",
            params={"apiKey": _METERED_KEY}, timeout=6,
        )
        if resp.status_code == 200:
            data = resp.json()
            if isinstance(data, list) and data:
                _metered_cache["servers"] = data
                _metered_cache["ts"] = now
                return data
        else:
            print(f"[ice] metered returned HTTP {resp.status_code}")
    except Exception as e:
        print(f"[ice] metered fetch failed: {e}")
    return _metered_cache["servers"]  # a slightly stale list beats none


def _ice_servers():
    # 1) Metered.ca (free tier) — its list already bundles STUN + TURN on
    #    80/443/tcp/tls, which is what punches through strict networks.
    metered = _metered_ice()
    if metered:
        return [_GOOGLE_STUN] + metered
    # 2) a dedicated static relay
    if _TURN_URL and _TURN_USER and _TURN_CRED:
        urls = [u.strip() for u in _TURN_URL.split(",") if u.strip()]
        return [_GOOGLE_STUN, {"urls": urls, "username": _TURN_USER, "credential": _TURN_CRED}]
    # 3) best-effort free public relay (Open Relay)
    servers = [_GOOGLE_STUN]
    for url in ("turn:openrelay.metered.ca:80",
                "turn:openrelay.metered.ca:443",
                "turn:openrelay.metered.ca:443?transport=tcp"):
        servers.append({"urls": url, "username": "openrelayproject", "credential": "openrelayproject"})
    return servers


@app.get("/api/ice-servers")
@auth_required
def get_ice_servers():
    return jsonify(iceServers=_ice_servers())


# ---------------------------------------------------------------------------
# Poll — create as message, vote updates in-place
# ---------------------------------------------------------------------------
@socketio.on("poll:create")
def on_poll_create(payload):
    uid = sid_user.get(request.sid)
    if not uid:
        return {"error": "Not authenticated."}
    payload = payload or {}
    cid = int(payload.get("conversationId") or 0)
    to_uid = int(payload.get("toUserId") or 0)
    if cid:
        conv = db.get_conversation_by_id(cid)
    elif to_uid:
        conv = db.get_or_create_conversation(uid, to_uid)
    else:
        return {"error": "No target."}
    if not conv or not db.is_conversation_member(conv, uid):
        return {"error": "Conversation not found."}
    question = str(payload.get("question") or "").strip()[:200]
    options = payload.get("options", [])
    if not question or not isinstance(options, list) or len(options) < 2:
        return {"error": "Question and at least 2 options required."}
    options = [str(o).strip()[:80] for o in options if o and str(o).strip()]
    if len(options) < 2:
        return {"error": "At least 2 non-empty options required."}
    poll_data = {"question": question, "options": options, "votes": []}
    body_json = json.dumps(poll_data)
    msg = db.create_message(conv["id"], uid, body=body_json, attachment_type="poll")
    # The sender is in the conversation, so emit_conv includes them.
    emit_conv(conv, "message:new", {"message": msg, "conversationId": conv["id"], "isGroup": bool(conv.get("is_group")), "sender": db.get_user_by_id(uid)})
    return {"ok": True, "message": msg}


@socketio.on("poll:vote")
def on_poll_vote(payload):
    uid = sid_user.get(request.sid)
    if not uid:
        return {"error": "Not authenticated."}
    payload = payload or {}
    mid = int(payload.get("messageId") or 0)
    opt_idx = int(payload.get("optionIndex") or -1)
    meta = db.get_message_meta(mid)
    if not meta:
        return {"error": "Message not found."}
    conv = db.get_conversation_by_id(meta["conversationId"])
    if not conv or not db.is_conversation_member(conv, uid):
        return {"error": "Conversation not found."}
    if meta["senderId"] == uid:
        return {"error": "Cannot vote on your own poll."}
    updated = db.update_poll_vote(mid, uid, opt_idx)
    if not updated:
        return {"error": "Could not update poll."}
    emit_conv(conv, "poll:update", {"messageId": mid, "conversationId": conv["id"], "poll": updated})
    return {"ok": True}


# ---------------------------------------------------------------------------
# Tic-Tac-Toe 🎮 — created as a message (like polls), moves update in-place
# ---------------------------------------------------------------------------
@socketio.on("game:create")
def on_game_create(payload):
    uid = sid_user.get(request.sid)
    if not uid:
        return {"error": "Not authenticated."}
    payload = payload or {}
    cid = int(payload.get("conversationId") or 0)
    to_uid = int(payload.get("toUserId") or 0)
    if cid:
        conv = db.get_conversation_by_id(cid)
    elif to_uid:
        conv = db.get_or_create_conversation(uid, to_uid)
    else:
        return {"error": "No target."}
    if not conv or not db.is_conversation_member(conv, uid):
        return {"error": "Conversation not found."}
    # 1-to-1: the peer is O right away. Groups: first challenger claims O.
    opponent = None
    if not conv.get("is_group"):
        opponent = db.conversation_partner_id(conv, uid)
    game = {"board": ["", "", "", "", "", "", "", "", ""],
            "x": uid, "o": opponent, "turn": "x", "winner": None}
    msg = db.create_message(conv["id"], uid, body=json.dumps(game), attachment_type="game")
    sender = db.get_user_by_id(uid)
    envelope = {"message": msg, "conversationId": conv["id"],
                "isGroup": bool(conv.get("is_group")), "sender": sender}
    if not conv.get("is_group"):
        recipient = db.get_user_by_id(opponent) if opponent else None
        envelope["participants"] = {str(uid): sender}
        if recipient:
            envelope["participants"][str(recipient["id"])] = recipient
    emit_conv(conv, "message:new", envelope)
    return {"ok": True, "message": msg}


@socketio.on("game:move")
def on_game_move(payload):
    uid = sid_user.get(request.sid)
    if not uid:
        return {"error": "Not authenticated."}
    payload = payload or {}
    mid = int(payload.get("messageId") or 0)
    try:
        cell = int(payload.get("cell"))
    except (TypeError, ValueError):
        return {"error": "Bad move."}
    meta = db.get_message_meta(mid)
    if not meta:
        return {"error": "Game not found."}
    conv = db.get_conversation_by_id(meta["conversationId"])
    if not conv or not db.is_conversation_member(conv, uid):
        return {"error": "Conversation not found."}
    updated = db.update_game_move(mid, uid, cell)
    if isinstance(updated, str):
        return {"error": updated}
    emit_conv(conv, "game:update", {"messageId": mid, "conversationId": conv["id"], "game": updated})
    return {"ok": True}


@socketio.on("message:view-once")
def on_message_view_once(payload):
    uid = sid_user.get(request.sid)
    if not uid:
        return {"error": "Not authenticated."}
    payload = payload or {}
    mid = int(payload.get("messageId") or 0)
    meta = db.get_message_meta(mid)
    if not meta or meta["senderId"] == uid:
        return {"error": "Not allowed."}
    db.mark_message_consumed(mid)
    emit_to_user(meta["senderId"], "message:consumed", {"messageId": mid, "byUserId": uid})
    return {"ok": True}


# ---------------------------------------------------------------------------
# Local dev entrypoint
# ---------------------------------------------------------------------------
if __name__ == "__main__":
    port = int(os.environ.get("PORT", 5000))
    print(f"\n  Pulse Messenger API (async_mode={ASYNC_MODE}, "
          f"storage={'supabase' if storage.using_supabase() else 'local'})")
    print(f"  -> http://localhost:{port}\n")
    socketio.run(app, host="0.0.0.0", port=port, allow_unsafe_werkzeug=True)
