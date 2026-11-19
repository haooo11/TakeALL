# app.py — TakeALL 回收平台后端（React 版：同时托管前端 dist）
#
# 按《TakeALL 功能大纲》实现：
#   四个角色：customer / rider / centre / admin
#   状态流转：PENDING / ASSIGNED / ACCEPTED / PICKED_UP / AT_CENTRE / PRICED / SETTLED / RETURN_REQUESTED / RETURNED / CANCELLED / EXPIRED
#   金额一律用「整数分」存储，不用 float。
import os
import json
import sqlite3
import functools
import datetime
from flask import Flask, request, jsonify, g, send_from_directory
from werkzeug.security import generate_password_hash, check_password_hash
from itsdangerous import URLSafeTimedSerializer, BadSignature, SignatureExpired

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DIST = os.path.join(BASE_DIR, "webui", "dist")
DB = os.path.join(BASE_DIR, "reloop.db")

app = Flask(__name__, static_folder=DIST, static_url_path="")
app.secret_key = os.environ.get("RELOOP_SECRET") or "reloop-dev-secret-change-me"

TOKEN_MAX_AGE = 60 * 60 * 24 * 7  # 7 天
serializer = URLSafeTimedSerializer(app.secret_key, salt="reloop-auth")

STATES = ("PENDING", "ASSIGNED", "ACCEPTED", "PICKED_UP",
          "AT_CENTRE", "PRICED", "SETTLED", "RETURN_REQUESTED", "RETURNED",
          "CANCELLED", "EXPIRED")
ROLES = ("customer", "rider", "centre", "admin")

# ---------------------------------------------------------------------------
# 数据库
# ---------------------------------------------------------------------------
def get_db():
    if "db" not in g:
        g.db = sqlite3.connect(DB)
        g.db.row_factory = sqlite3.Row
        g.db.execute("PRAGMA foreign_keys = ON")
    return g.db


@app.teardown_appcontext
def close_db(exc):
    db = g.pop("db", None)
    if db:
        db.close()


def _migrate_recycle_requests(db):
    """升级 recycle_requests：加入 PRICED / RETURN_REQUESTED / RETURNED 状态与 returned_at 列。"""
    row = db.execute(
        "SELECT sql FROM sqlite_master WHERE type='table' AND name='recycle_requests'"
    ).fetchone()
    if not row or "RETURN_REQUESTED" in (row["sql"] or ""):
        return
    db.execute("PRAGMA foreign_keys = OFF")
    try:
        db.execute("""
        CREATE TABLE recycle_requests_new(
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          customer_id INTEGER NOT NULL REFERENCES users(id),
          rider_id INTEGER REFERENCES users(id),
          status TEXT NOT NULL DEFAULT 'PENDING'
            CHECK(status IN ('PENDING','ASSIGNED','ACCEPTED','PICKED_UP','AT_CENTRE','PRICED','SETTLED','RETURN_REQUESTED','RETURNED','CANCELLED','EXPIRED')),
          address TEXT NOT NULL,
          slot_start TEXT,
          slot_end TEXT,
          est_weight_kg REAL,
          est_amount INTEGER,
          accepted_at TEXT,
          delivered_at TEXT,
          returned_at TEXT,
          created_at TEXT DEFAULT (datetime('now')))
        """)
        db.execute("""
        INSERT INTO recycle_requests_new
          (id, customer_id, rider_id, status, address, slot_start, slot_end,
           est_weight_kg, est_amount, accepted_at, delivered_at, returned_at, created_at)
        SELECT id, customer_id, rider_id, status, address, slot_start, slot_end,
           est_weight_kg, est_amount, accepted_at, delivered_at, NULL, created_at
        FROM recycle_requests
        """)
        db.execute("DROP TABLE recycle_requests")
        db.execute("ALTER TABLE recycle_requests_new RENAME TO recycle_requests")
        db.commit()
    finally:
        db.execute("PRAGMA foreign_keys = ON")


def init_db():
    db = sqlite3.connect(DB)
    db.row_factory = sqlite3.Row
    db.execute("PRAGMA foreign_keys = ON")
    db.executescript("""
    CREATE TABLE IF NOT EXISTS users(
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      phone TEXT UNIQUE NOT NULL,
      name TEXT,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('customer','rider','centre','admin')),
      status TEXT NOT NULL DEFAULT 'active',
      failed_attempts INTEGER NOT NULL DEFAULT 0,
      locked_until TEXT,
      created_at TEXT DEFAULT (datetime('now')));

    CREATE TABLE IF NOT EXISTS riders(
      user_id INTEGER PRIMARY KEY REFERENCES users(id),
      vehicle TEXT,
      area TEXT,
      on_duty INTEGER NOT NULL DEFAULT 1,
      rating REAL NOT NULL DEFAULT 5.0);

    CREATE TABLE IF NOT EXISTS categories(
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT UNIQUE NOT NULL,
      unit_price INTEGER NOT NULL,
      hazardous INTEGER NOT NULL DEFAULT 0);

    CREATE TABLE IF NOT EXISTS recycle_requests(
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      customer_id INTEGER NOT NULL REFERENCES users(id),
      rider_id INTEGER REFERENCES users(id),
      status TEXT NOT NULL DEFAULT 'PENDING'
        CHECK(status IN ('PENDING','ASSIGNED','ACCEPTED','PICKED_UP','AT_CENTRE','PRICED','SETTLED','RETURN_REQUESTED','RETURNED','CANCELLED','EXPIRED')),
      address TEXT NOT NULL,
      slot_start TEXT,
      slot_end TEXT,
      est_weight_kg REAL,
      est_amount INTEGER,
      accepted_at TEXT,
      delivered_at TEXT,
      returned_at TEXT,
      created_at TEXT DEFAULT (datetime('now')));

    CREATE TABLE IF NOT EXISTS request_items(
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      request_id INTEGER NOT NULL REFERENCES recycle_requests(id),
      category_id INTEGER REFERENCES categories(id),
      quantity INTEGER NOT NULL DEFAULT 1);

    CREATE TABLE IF NOT EXISTS pickups(
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      request_id INTEGER NOT NULL UNIQUE REFERENCES recycle_requests(id),
      rider_id INTEGER NOT NULL,
      weight_kg REAL NOT NULL,
      photo_url TEXT,
      picked_at TEXT DEFAULT (datetime('now')));

    CREATE TABLE IF NOT EXISTS settlements(
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      request_id INTEGER NOT NULL UNIQUE REFERENCES recycle_requests(id),
      final_amount INTEGER NOT NULL,
      settled_by INTEGER NOT NULL,
      settled_at TEXT DEFAULT (datetime('now')));

    CREATE TABLE IF NOT EXISTS certificates(
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      settlement_id INTEGER NOT NULL UNIQUE REFERENCES settlements(id),
      cert_no TEXT UNIQUE NOT NULL,
      issued_at TEXT DEFAULT (datetime('now')));

    CREATE TABLE IF NOT EXISTS audit_logs(
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      actor_id INTEGER,
      action TEXT,
      entity TEXT,
      entity_id INTEGER,
      before TEXT,
      after TEXT,
      at TEXT DEFAULT (datetime('now')));
    """)

    _migrate_recycle_requests(db)

    def add_user(phone, name, password, role):
        db.execute(
            "INSERT OR IGNORE INTO users(phone,name,password_hash,role) VALUES(?,?,?,?)",
            (phone, name, generate_password_hash(password, method="pbkdf2:sha256"), role))

    def add_category(name, unit_price, hazardous=0):
        db.execute(
            "INSERT OR IGNORE INTO categories(name,unit_price,hazardous) VALUES(?,?,?)",
            (name, unit_price, hazardous))

    # 兼容既有库：把旧版 11 位手机号账号改成短账号 0001…0005（幂等）
    for old, new in (
        ("13800000000", "0001"),
        ("13800000001", "0002"),
        ("13800000002", "0003"),
        ("13800000003", "0004"),
        ("13800000004", "0005"),
    ):
        db.execute("UPDATE users SET phone=? WHERE phone=?", (new, old))

    add_user("0001", "Admin", "admin123", "admin")
    add_user("0002", "Customer One", "123456", "customer")
    add_user("0003", "Rider One", "123456", "rider")
    add_user("0004", "Centre Operator", "123456", "centre")
    add_user("0005", "Rider Two", "123456", "rider")

    for uid, vehicle, area in ((3, "E-scooter", "Kowloon"), (5, "Motorcycle", "Hong Kong Island")):
        db.execute("INSERT OR IGNORE INTO riders(user_id,vehicle,area,on_duty) VALUES(?,?,?,1)",
                   (uid, vehicle, area))

    # 兼容既有库：先重命名旧中文分类，再补插缺失的英文分类（幂等，无 UNIQUE 冲突）
    for old, new in (
        ("手机数码", "Phones & Digital Devices"),
        ("大家电", "Major Appliances"),
        ("小家电", "Small Appliances"),
        ("废旧金属", "Scrap Metal"),
        ("纸类", "Paper & Cardboard"),
        ("交通工具", "Vehicles"),
    ):
        db.execute("UPDATE categories SET name=? WHERE name=?", (new, old))

    add_category("Phones & Digital Devices", 2000)  # ¥20.00
    add_category("Major Appliances", 500)           # ¥5.00
    add_category("Small Appliances", 300)           # ¥3.00
    add_category("Scrap Metal", 800)                # ¥8.00
    add_category("Paper & Cardboard", 100)          # ¥1.00
    add_category("Vehicles", 100)                   # ¥1.00

    # 兼容既有库：把已存在的种子账号/骑手刷新为英文（幂等）
    for account, name in (
        ("0001", "Admin"),
        ("0002", "Customer One"),
        ("0003", "Rider One"),
        ("0004", "Centre Operator"),
        ("0005", "Rider Two"),
    ):
        db.execute("UPDATE users SET name=? WHERE phone=?", (name, account))
    for uid, vehicle, area in ((3, "E-scooter", "Kowloon"), (5, "Motorcycle", "Hong Kong Island")):
        db.execute("UPDATE riders SET vehicle=?, area=? WHERE user_id=?", (vehicle, area, uid))

    db.commit()
    db.close()


# ---------------------------------------------------------------------------
# 鉴权 / 权限
# ---------------------------------------------------------------------------
def make_token(uid, role):
    return serializer.dumps({"uid": uid, "role": role})


def current_user():
    return getattr(g, "user", None)


def auth_required(fn):
    @functools.wraps(fn)
    def wrapper(*a, **kw):
        h = request.headers.get("Authorization", "") or ""
        token = h[7:] if h.lower().startswith("bearer ") else None
        if not token:
            return jsonify(code="unauthorized"), 401
        try:
            data = serializer.loads(token, max_age=TOKEN_MAX_AGE)
        except (BadSignature, SignatureExpired):
            return jsonify(code="unauthorized"), 401
        u = get_db().execute(
            "SELECT id,phone,name,role,status FROM users WHERE id=?", (data["uid"],)
        ).fetchone()
        if not u or u["status"] != "active":
            return jsonify(code="unauthorized"), 401
        g.user = u
        return fn(*a, **kw)
    return wrapper


def require_role(*roles):
    def deco(fn):
        @functools.wraps(fn)
        def wrapper(*a, **kw):
            if not current_user():
                return jsonify(code="unauthorized"), 401
            if current_user()["role"] not in roles:
                return jsonify(code="forbidden"), 403
            return fn(*a, **kw)
        return wrapper
    return deco


def log_audit(action, entity, entity_id, before=None, after=None):
    db = get_db()
    actor = current_user()["id"] if current_user() else None
    db.execute(
        "INSERT INTO audit_logs(actor_id,action,entity,entity_id,before,after) "
        "VALUES(?,?,?,?,?,?)",
        (actor, action, entity, entity_id,
         json.dumps(before, ensure_ascii=False) if before is not None else None,
         json.dumps(after, ensure_ascii=False) if after is not None else None))


def get_request_or_404(req_id):
    return get_db().execute(
        "SELECT * FROM recycle_requests WHERE id=?", (req_id,)).fetchone()


def can_view(req, user):
    return (user["role"] in ("admin", "centre")
            or req["customer_id"] == user["id"]
            or req["rider_id"] == user["id"])


# ---------------------------------------------------------------------------
# 认证接口
# ---------------------------------------------------------------------------
@app.post("/api/v1/auth/register")
def register():
    d = request.get_json(silent=True) or {}
    phone = (d.get("phone") or "").strip()
    password = d.get("password") or ""
    name = (d.get("name") or "").strip() or None
    if not phone or not password:
        return jsonify(code="validation_failed",
                       fields={"phone": "required", "password": "required"}), 422
    db = get_db()
    if db.execute("SELECT 1 FROM users WHERE phone=?", (phone,)).fetchone():
        return jsonify(code="phone_taken"), 409
    cur = db.execute(
        "INSERT INTO users(phone,name,password_hash,role) VALUES(?,?,?,?)",
        (phone, name, generate_password_hash(password, method="pbkdf2:sha256"), "customer"))
    db.commit()
    uid = cur.lastrowid
    return jsonify(token=make_token(uid, "customer"), role="customer",
                   uid=uid, phone=phone), 201


@app.post("/api/v1/auth/login")
def login():
    d = request.get_json(silent=True) or {}
    phone = (d.get("phone") or "").strip()
    password = d.get("password") or ""
    db = get_db()
    u = db.execute("SELECT * FROM users WHERE phone=?", (phone,)).fetchone()
    if not u:
        return jsonify(code="invalid_credentials"), 401
    if u["status"] != "active":
        return jsonify(code="locked"), 423
    if u["locked_until"] and u["locked_until"] > _now():
        return jsonify(code="locked"), 423
    if not check_password_hash(u["password_hash"], password):
        attempts = u["failed_attempts"] + 1
        if attempts >= 5:
            db.execute("UPDATE users SET failed_attempts=0, locked_until=? WHERE id=?",
                       (_now(+15 * 60), u["id"]))
        else:
            db.execute("UPDATE users SET failed_attempts=? WHERE id=?", (attempts, u["id"]))
        db.commit()
        return jsonify(code="invalid_credentials"), 401
    db.execute("UPDATE users SET failed_attempts=0, locked_until=NULL WHERE id=?", (u["id"],))
    db.commit()
    return jsonify(token=make_token(u["id"], u["role"]), role=u["role"],
                   uid=u["id"], phone=u["phone"], name=u["name"])


@app.get("/api/v1/auth/me")
@auth_required
def me():
    u = current_user()
    return jsonify(uid=u["id"], phone=u["phone"], name=u["name"], role=u["role"])


@app.get("/api/v1/categories")
@auth_required
def public_categories():
    rows = get_db().execute("SELECT * FROM categories ORDER BY id").fetchall()
    return jsonify(categories=[dict(r) for r in rows])


def _now(offset_seconds=0):
    dt = datetime.datetime.now() + datetime.timedelta(seconds=offset_seconds)
    return dt.strftime("%Y-%m-%d %H:%M:%S")


# ---------------------------------------------------------------------------
# 客户接口
# ---------------------------------------------------------------------------
@app.get("/api/v1/requests")
@auth_required
@require_role("customer")
def list_my_requests():
    rows = get_db().execute(
        "SELECT * FROM recycle_requests WHERE customer_id=? ORDER BY id DESC",
        (current_user()["id"],)).fetchall()
    return jsonify(requests=[_request_summary(r) for r in rows])


@app.post("/api/v1/requests")
@auth_required
@require_role("customer")
def create_request():
    d = request.get_json(silent=True) or {}
    address = (d.get("address") or "").strip()
    items = d.get("items") or []
    if not address:
        return jsonify(code="validation_failed", fields={"address": "required"}), 422
    if not isinstance(items, list) or not items:
        return jsonify(code="validation_failed", fields={"items": "required"}), 422

    est_weight = _as_float(d.get("estWeight"))
    if est_weight is not None and est_weight <= 0:
        return jsonify(code="validation_failed", fields={"estWeight": "must be > 0"}), 422

    db = get_db()
    est_amount = 0
    for it in items:
        if not isinstance(it, dict):
            return jsonify(code="validation_failed", fields={"items": "invalid"}), 422
        qty = _as_int(it.get("quantity"))
        if qty is None or qty <= 0:
            return jsonify(code="validation_failed", fields={"quantity": "must be > 0"}), 422
        cat = None
        if it.get("categoryId"):
            cat = db.execute("SELECT * FROM categories WHERE id=?",
                             (it["categoryId"],)).fetchone()
        est_amount += (cat["unit_price"] if cat else 0) * qty

    # 派单：随机挑一个在岗骑手 -> ASSIGNED，否则 PENDING
    rider = db.execute("SELECT r.user_id FROM riders r JOIN users u ON u.id=r.user_id "
                       "WHERE r.on_duty=1 AND u.status='active' ORDER BY RANDOM() LIMIT 1").fetchone()
    status = "ASSIGNED" if rider else "PENDING"
    rider_id = rider["user_id"] if rider else None

    slot = (d.get("slot") or "").strip()
    slot_start = d.get("slotStart") or (slot.split("-")[0].strip() if "-" in slot else slot)
    slot_end = d.get("slotEnd") or (slot.split("-")[1].strip() if "-" in slot else None)

    cur = db.execute(
        "INSERT INTO recycle_requests(customer_id,rider_id,status,address,slot_start,"
        "slot_end,est_weight_kg,est_amount) VALUES(?,?,?,?,?,?,?,?)",
        (current_user()["id"], rider_id, status, address, slot_start, slot_end,
         est_weight, est_amount))
    req_id = cur.lastrowid
    for it in items:
        db.execute("INSERT INTO request_items(request_id,category_id,quantity) VALUES(?,?,?)",
                   (req_id, it.get("categoryId"), _as_int(it.get("quantity")) or 1))
    log_audit("create", "request", req_id, after={"status": status})
    db.commit()
    return jsonify(requestId=req_id, status=status, riderId=rider_id), 201


@app.get("/api/v1/requests/<int:req_id>")
@auth_required
def get_request(req_id):
    req = get_request_or_404(req_id)
    if not req:
        return jsonify(code="not_found"), 404
    if not can_view(req, current_user()):
        return jsonify(code="forbidden"), 403
    return jsonify(_request_detail(req))


@app.post("/api/v1/requests/<int:req_id>/cancel")
@auth_required
@require_role("customer")
def cancel_request(req_id):
    req = get_request_or_404(req_id)
    if not req:
        return jsonify(code="not_found"), 404
    if req["customer_id"] != current_user()["id"]:
        return jsonify(code="forbidden"), 403
    if req["status"] not in ("PENDING", "ASSIGNED", "ACCEPTED"):
        return jsonify(code="invalid_transition"), 409
    d = request.get_json(silent=True) or {}
    db = get_db()
    db.execute("UPDATE recycle_requests SET status='CANCELLED' WHERE id=? "
               "AND status IN ('PENDING','ASSIGNED','ACCEPTED')", (req_id,))
    log_audit("cancel", "request", req_id, before={"status": req["status"]},
              after={"status": "CANCELLED", "reason": d.get("reason")})
    db.commit()
    return jsonify(status="CANCELLED")


# ---------------------------------------------------------------------------
# 骑手接口
# ---------------------------------------------------------------------------
@app.get("/api/v1/rider/jobs")
@auth_required
@require_role("rider")
def rider_jobs():
    rows = get_db().execute(
        "SELECT * FROM recycle_requests WHERE rider_id=? "
        "AND status IN ('ASSIGNED','ACCEPTED','PICKED_UP') ORDER BY id DESC",
        (current_user()["id"],)).fetchall()
    return jsonify(jobs=[_request_summary(r) for r in rows])


@app.post("/api/v1/requests/<int:req_id>/accept")
@auth_required
@require_role("rider")
def accept_request(req_id):
    db = get_db()
    cur = db.execute(
        "UPDATE recycle_requests SET status='ACCEPTED', accepted_at=datetime('now') "
        "WHERE id=? AND status='ASSIGNED' AND rider_id=?",
        (req_id, current_user()["id"]))
    if cur.rowcount == 0:
        return jsonify(code="already_taken"), 409
    log_audit("accept", "request", req_id, before={"status": "ASSIGNED"},
              after={"status": "ACCEPTED"})
    db.commit()
    return jsonify(status="ACCEPTED")


@app.post("/api/v1/requests/<int:req_id>/decline")
@auth_required
@require_role("rider")
def decline_request(req_id):
    db = get_db()
    cur = db.execute(
        "UPDATE recycle_requests SET status='PENDING', rider_id=NULL "
        "WHERE id=? AND status='ASSIGNED' AND rider_id=?",
        (req_id, current_user()["id"]))
    if cur.rowcount == 0:
        return jsonify(code="invalid_transition"), 409
    d = request.get_json(silent=True) or {}
    log_audit("decline", "request", req_id, before={"status": "ASSIGNED"},
              after={"status": "PENDING", "reason": d.get("reason")})
    db.commit()
    return jsonify(status="PENDING")


@app.post("/api/v1/requests/<int:req_id>/pickup")
@auth_required
@require_role("rider")
def pickup_request(req_id):
    req = get_request_or_404(req_id)
    if not req:
        return jsonify(code="not_found"), 404
    if req["status"] != "ACCEPTED" or req["rider_id"] != current_user()["id"]:
        return jsonify(code="invalid_transition"), 409
    d = request.get_json(silent=True) or {}
    weight = _as_float(d.get("weightKg"))
    photo = (d.get("photoUrl") or "").strip()
    fields = {}
    if weight is None or weight <= 0:
        fields["weightKg"] = "must be > 0"
    if not photo:
        fields["photoUrl"] = "required"
    if fields:
        return jsonify(code="validation_failed", fields=fields), 422
    db = get_db()
    db.execute("INSERT INTO pickups(request_id,rider_id,weight_kg,photo_url) VALUES(?,?,?,?)",
               (req_id, current_user()["id"], weight, photo))
    db.execute("UPDATE recycle_requests SET status='PICKED_UP' WHERE id=?", (req_id,))
    log_audit("pickup", "request", req_id, before={"status": "ACCEPTED"},
              after={"status": "PICKED_UP"})
    db.commit()
    return jsonify(status="PICKED_UP")


@app.post("/api/v1/requests/<int:req_id>/arrive")
@auth_required
@require_role("rider")
def arrive_request(req_id):
    req = get_request_or_404(req_id)
    if not req:
        return jsonify(code="not_found"), 404
    if req["status"] != "PICKED_UP" or req["rider_id"] != current_user()["id"]:
        return jsonify(code="invalid_transition"), 409
    db = get_db()
    db.execute("UPDATE recycle_requests SET delivered_at=datetime('now') WHERE id=?", (req_id,))
    log_audit("arrive", "request", req_id, before={"status": "PICKED_UP"},
              after={"status": "PICKED_UP", "delivered": True})
    db.commit()
    return jsonify(deliveredAt=datetime_now_str())


def datetime_now_str():
    return get_db().execute("SELECT datetime('now') AS n").fetchone()["n"]


# ---------------------------------------------------------------------------
# 中心接口
# ---------------------------------------------------------------------------
@app.get("/api/v1/centre/incoming")
@auth_required
@require_role("centre", "admin")
def centre_incoming():
    rows = get_db().execute(
        "SELECT * FROM recycle_requests WHERE status='PICKED_UP' AND delivered_at IS NOT NULL "
        "ORDER BY delivered_at ASC").fetchall()
    return jsonify(requests=[_request_summary(r) for r in rows])


@app.get("/api/v1/centre/settlement-queue")
@auth_required
@require_role("centre", "admin")
def centre_settlement_queue():
    rows = get_db().execute(
        "SELECT * FROM recycle_requests WHERE status='AT_CENTRE' ORDER BY id ASC").fetchall()
    return jsonify(requests=[_request_summary(r) for r in rows])


@app.post("/api/v1/centre/receipts")
@auth_required
@require_role("centre", "admin")
def centre_receive():
    d = request.get_json(silent=True) or {}
    req_id = _as_int(d.get("requestId"))
    if req_id is None:
        return jsonify(code="validation_failed", fields={"requestId": "required"}), 422
    req = get_request_or_404(req_id)
    if not req:
        return jsonify(code="not_found"), 404
    if req["status"] != "PICKED_UP" or not req["delivered_at"]:
        return jsonify(code="invalid_transition"), 409
    db = get_db()
    db.execute("UPDATE recycle_requests SET status='AT_CENTRE' "
               "WHERE id=? AND status='PICKED_UP' AND delivered_at IS NOT NULL", (req_id,))
    log_audit("receive", "request", req_id, before={"status": "PICKED_UP"},
              after={"status": "AT_CENTRE"})
    db.commit()
    return jsonify(status="AT_CENTRE")


@app.post("/api/v1/settlements")
@auth_required
@require_role("centre", "admin")
def create_settlement():
    d = request.get_json(silent=True) or {}
    req_id = _as_int(d.get("requestId"))
    amount = _as_int(d.get("finalAmount"))
    fields = {}
    if req_id is None:
        fields["requestId"] = "required"
    if amount is None or amount <= 0:
        fields["finalAmount"] = "must be > 0"
    if fields:
        return jsonify(code="validation_failed", fields=fields), 422
    req = get_request_or_404(req_id)
    if not req:
        return jsonify(code="not_found"), 404
    if req["status"] != "AT_CENTRE":
        return jsonify(code="invalid_transition"), 409
    db = get_db()
    if db.execute("SELECT COUNT(*) FROM categories").fetchone()[0] == 0:
        return jsonify(code="no_price_rule"), 422
    cur = db.execute("INSERT INTO settlements(request_id,final_amount,settled_by) VALUES(?,?,?)",
                     (req_id, amount, current_user()["id"]))
    settlement_id = cur.lastrowid
    db.execute("UPDATE recycle_requests SET status='PRICED' WHERE id=?", (req_id,))
    log_audit("price", "request", req_id, before={"status": "AT_CENTRE"},
              after={"status": "PRICED", "final_amount": amount})
    db.commit()
    return jsonify(status="PRICED", settlementId=settlement_id, finalAmount=amount), 201


@app.post("/api/v1/requests/<int:req_id>/approve")
@auth_required
@require_role("customer")
def approve_price(req_id):
    req = get_request_or_404(req_id)
    if not req:
        return jsonify(code="not_found"), 404
    if req["customer_id"] != current_user()["id"]:
        return jsonify(code="forbidden"), 403
    if req["status"] != "PRICED":
        return jsonify(code="invalid_transition"), 409
    db = get_db()
    settlement = db.execute("SELECT * FROM settlements WHERE request_id=?", (req_id,)).fetchone()
    if not settlement:
        return jsonify(code="invalid_transition"), 409
    cert_no = "RL-%06d" % settlement["id"]
    db.execute("UPDATE recycle_requests SET status='SETTLED' WHERE id=?", (req_id,))
    db.execute("INSERT INTO certificates(settlement_id,cert_no) VALUES(?,?)",
               (settlement["id"], cert_no))
    log_audit("approve_price", "request", req_id, before={"status": "PRICED"},
              after={"status": "SETTLED", "cert_no": cert_no})
    db.commit()
    return jsonify(status="SETTLED", certNo=cert_no)


@app.post("/api/v1/requests/<int:req_id>/request-return")
@auth_required
@require_role("customer")
def request_return(req_id):
    req = get_request_or_404(req_id)
    if not req:
        return jsonify(code="not_found"), 404
    if req["customer_id"] != current_user()["id"]:
        return jsonify(code="forbidden"), 403
    if req["status"] != "PRICED":
        return jsonify(code="invalid_transition"), 409
    d = request.get_json(silent=True) or {}
    db = get_db()
    db.execute("UPDATE recycle_requests SET status='RETURN_REQUESTED' WHERE id=?", (req_id,))
    log_audit("request_return", "request", req_id, before={"status": "PRICED"},
              after={"status": "RETURN_REQUESTED", "reason": d.get("reason")})
    db.commit()
    return jsonify(status="RETURN_REQUESTED")


@app.get("/api/v1/centre/returns")
@auth_required
@require_role("centre", "admin")
def centre_returns():
    rows = get_db().execute(
        "SELECT * FROM recycle_requests WHERE status='RETURN_REQUESTED' ORDER BY id ASC").fetchall()
    return jsonify(requests=[_request_summary(r) for r in rows])


@app.post("/api/v1/centre/returns/<int:req_id>/complete")
@auth_required
@require_role("centre", "admin")
def centre_complete_return(req_id):
    req = get_request_or_404(req_id)
    if not req:
        return jsonify(code="not_found"), 404
    if req["status"] != "RETURN_REQUESTED":
        return jsonify(code="invalid_transition"), 409
    db = get_db()
    db.execute("UPDATE recycle_requests SET status='RETURNED', returned_at=datetime('now') WHERE id=?", (req_id,))
    log_audit("complete_return", "request", req_id,
              before={"status": "RETURN_REQUESTED"}, after={"status": "RETURNED", "free_return": True})
    db.commit()
    return jsonify(status="RETURNED")


# ---------------------------------------------------------------------------
# 管理员接口
# ---------------------------------------------------------------------------
@app.get("/api/v1/admin/users")
@auth_required
@require_role("admin")
def admin_users():
    rows = get_db().execute(
        "SELECT id,phone,name,role,status,created_at FROM users ORDER BY id").fetchall()
    return jsonify(users=[dict(r) for r in rows])


@app.patch("/api/v1/admin/users/<int:uid>")
@auth_required
@require_role("admin")
def admin_update_user(uid):
    d = request.get_json(silent=True) or {}
    status = d.get("status")
    if status not in ("active", "disabled"):
        return jsonify(code="validation_failed", fields={"status": "active|disabled"}), 422
    db = get_db()
    u = db.execute("SELECT * FROM users WHERE id=?", (uid,)).fetchone()
    if not u:
        return jsonify(code="not_found"), 404
    # 保护管理员账号：不允许禁用 admin 角色，避免锁死所有管理员
    if u["role"] == "admin" and status == "disabled":
        return jsonify(code="forbidden", message="Admin accounts cannot be disabled"), 403
    db.execute("UPDATE users SET status=? WHERE id=?", (status, uid))
    log_audit("update_user", "user", uid, before={"status": u["status"]}, after={"status": status})
    db.commit()
    return jsonify(ok=True)


@app.get("/api/v1/admin/categories")
@auth_required
@require_role("admin")
def admin_categories():
    rows = get_db().execute("SELECT * FROM categories ORDER BY id").fetchall()
    return jsonify(categories=[dict(r) for r in rows])


@app.post("/api/v1/admin/categories")
@auth_required
@require_role("admin")
def admin_create_category():
    d = request.get_json(silent=True) or {}
    name = (d.get("name") or "").strip()
    price = _as_int(d.get("unit_price"))
    if not name or price is None or price <= 0:
        return jsonify(code="validation_failed",
                       fields={"name": "required", "unit_price": "must be > 0"}), 422
    db = get_db()
    try:
        cur = db.execute("INSERT INTO categories(name,unit_price,hazardous) VALUES(?,?,?)",
                         (name, price, 1 if d.get("hazardous") else 0))
        db.commit()
    except sqlite3.IntegrityError:
        return jsonify(code="duplicate"), 409
    log_audit("create_category", "category", cur.lastrowid)
    db.commit()
    return jsonify(categoryId=cur.lastrowid), 201


@app.patch("/api/v1/admin/categories/<int:cid>")
@auth_required
@require_role("admin")
def admin_update_category(cid):
    d = request.get_json(silent=True) or {}
    price = _as_int(d.get("unit_price"))
    if price is None or price <= 0:
        return jsonify(code="validation_failed", fields={"unit_price": "must be > 0"}), 422
    db = get_db()
    c = db.execute("SELECT * FROM categories WHERE id=?", (cid,)).fetchone()
    if not c:
        return jsonify(code="not_found"), 404
    db.execute("UPDATE categories SET unit_price=? WHERE id=?", (price, cid))
    log_audit("update_price_rule", "category", cid,
              before={"unit_price": c["unit_price"]}, after={"unit_price": price})
    db.commit()
    return jsonify(ok=True)


@app.get("/api/v1/admin/audit")
@auth_required
@require_role("admin")
def admin_audit():
    rows = get_db().execute(
        "SELECT a.id, a.actor_id, u.name AS actor_name, a.action, a.entity, a.entity_id, "
        "a.before, a.after, a.at FROM audit_logs a LEFT JOIN users u ON u.id=a.actor_id "
        "ORDER BY a.id DESC LIMIT 200").fetchall()
    return jsonify(logs=[dict(r) for r in rows])


# ---------------------------------------------------------------------------
# 序列化辅助
# ---------------------------------------------------------------------------
def _request_summary(r):
    return {
        "id": r["id"], "customerId": r["customer_id"], "riderId": r["rider_id"],
        "status": r["status"], "address": r["address"],
        "slotStart": r["slot_start"], "slotEnd": r["slot_end"],
        "estWeightKg": r["est_weight_kg"], "estAmount": r["est_amount"],
        "acceptedAt": r["accepted_at"], "deliveredAt": r["delivered_at"],
        "createdAt": r["created_at"],
    }


def _request_detail(req):
    db = get_db()
    detail = _request_summary(req)
    items = db.execute(
        "SELECT ri.quantity, ri.category_id, c.name AS category_name, c.unit_price "
        "FROM request_items ri LEFT JOIN categories c ON c.id=ri.category_id "
        "WHERE ri.request_id=?", (req["id"],)).fetchall()
    detail["items"] = [dict(i) for i in items]
    pickup = db.execute("SELECT * FROM pickups WHERE request_id=?", (req["id"],)).fetchone()
    detail["pickup"] = dict(pickup) if pickup else None
    settlement = db.execute("SELECT * FROM settlements WHERE request_id=?",
                            (req["id"],)).fetchone()
    detail["settlement"] = dict(settlement) if settlement else None
    if settlement:
        cert = db.execute("SELECT * FROM certificates WHERE settlement_id=?",
                          (settlement["id"],)).fetchone()
        detail["certificate"] = dict(cert) if cert else None
    else:
        detail["certificate"] = None
    detail["timeline"] = _build_timeline(req, pickup, settlement, detail.get("certificate"))
    return detail


def _build_timeline(req, pickup, settlement, cert):
    steps = [{"at": req["created_at"], "label": "PENDING", "note": "Request submitted"}]
    if req["accepted_at"]:
        steps.append({"at": req["accepted_at"], "label": "ACCEPTED", "note": "Rider accepted"})
    if pickup:
        steps.append({"at": pickup["picked_at"], "label": "PICKED_UP", "note": "Picked up",
                      "weightKg": pickup["weight_kg"]})
    if req["delivered_at"]:
        steps.append({"at": req["delivered_at"], "label": "AT_CENTRE", "note": "Delivered to centre"})
    if settlement and req["status"] in ("PRICED", "SETTLED", "RETURN_REQUESTED", "RETURNED"):
        steps.append({"at": settlement["settled_at"], "label": "PRICED",
                      "note": "Centre offered this price", "amount": settlement["final_amount"]})
    if cert:
        steps.append({"at": cert["issued_at"], "label": "SETTLED",
                      "note": "Settled & certified", "amount": settlement["final_amount"] if settlement else None})
    if req["status"] == "RETURN_REQUESTED":
        steps.append({"at": _now(), "label": "RETURN_REQUESTED", "note": "You requested a free return"})
    if req["status"] == "RETURNED":
        steps.append({"at": req["returned_at"], "label": "RETURNED", "note": "Free return shipped back"})
    if req["status"] == "CANCELLED":
        steps.append({"at": req["created_at"], "label": "CANCELLED", "note": "Cancelled"})
    if req["status"] == "EXPIRED":
        steps.append({"at": req["created_at"], "label": "EXPIRED", "note": "Expired"})
    return steps


def _as_int(v):
    try:
        return int(v)
    except (TypeError, ValueError):
        return None


def _as_float(v):
    try:
        return float(v)
    except (TypeError, ValueError):
        return None


# ---------------------------------------------------------------------------
# SPA 兜底
# ---------------------------------------------------------------------------
@app.get("/")
@app.get("/<path:path>")
def spa(path=""):
    if path.startswith("api/"):
        return jsonify(error="not found"), 404
    full = os.path.join(DIST, path)
    if path and os.path.isfile(full):
        return send_from_directory(DIST, path)
    return send_from_directory(DIST, "index.html")


if __name__ == "__main__":
    init_db()
    app.run(host="127.0.0.1", port=5000, debug=False)