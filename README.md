# TakeALL — Second-hand Recycling Platform

**English** | [简体中文](README.zh-CN.md)

An end-to-end recycling booking platform: customers place pickup requests → riders accept and collect → the centre prices and settles → admins govern users, categories and audit logs.

- **Backend**: Python Flask (single file `app.py` + SQLite, also serves the built front-end)
- **Frontend**: React 18 + Vite + Electron
- **Database**: `reloop.db` (SQLite — tables and seed data are created automatically on first start, no manual setup)

---

## 1. Project Structure

```
recycling-react/
├── app.py                 # All backend logic (API + state machine + database)
├── reloop.db              # SQLite database (auto-generated on first run)
├── requirements.txt       # Backend dependencies (install with pip)
└── webui/                 # ★ Front-end project (front-end work happens here)
    ├── package.json
    ├── vite.config.js     # Dev port 5173, proxies /api to port 5000
    ├── index.html
    ├── electron/          # Desktop shell (main.js / preload.js)
    ├── dist/              # Build output (served by the backend)
    └── src/               # ★ Front-end source entry
        ├── main.jsx           # React mount point
        ├── App.jsx            # Role routing (switches view by role after login)
        ├── api.js             # All API wrappers (attaches Bearer token)
        ├── styles.css         # Global styles
        └── components/
            ├── LoginPage.jsx      # Account-number login / registration
            ├── Shell.jsx          # Top navigation shell
            ├── CustomerView.jsx   # Customer: new request / my requests / approve price / free return
            ├── RiderView.jsx      # Rider: accept / decline / pickup / arrival
            ├── CentreView.jsx     # Centre: receipts / pricing / returns
            └── AdminView.jsx      # Admin: users / category pricing / audit logs
```

---

## 2. Requirements

| Dependency | Recommended version |
|---|---|
| Python | **3.10** (developed on 3.10.0, compatible with 3.10+) |
| Node.js | **20 LTS** (minimum 18+) |
| npm | Bundled with Node 20 (10.x) |
| OS | macOS 12 Monterey or later (Windows / Linux also work; only path commands differ slightly) |

The only Python dependency is `Flask` (which pulls in `werkzeug` / `itsdangerous` / `jinja2`, etc.), pinned in `requirements.txt`.

---

## 3. Running the Backend (from a clean virtual environment)

> The project does not ship a virtual environment — create your own first (works on all platforms).

### 1) Create and activate a virtual environment

macOS / Linux:

```bash
cd recycling-react
python3 -m venv .venv
source .venv/bin/activate
```

Windows (PowerShell):

```powershell
cd recycling-react
py -3 -m venv .venv
.venv\Scripts\activate
```

### 2) Install backend dependencies

```bash
pip install -r requirements.txt
```

### 3) Start the backend

```bash
python app.py
```

On success you will see:

```
 * Running on http://127.0.0.1:5000
```

**On first start the app automatically creates `reloop.db` and seeds it** (demo accounts + category prices). The backend also serves the front-end build in `webui/dist`, so opening http://127.0.0.1:5000 in a browser gives you the full application immediately.

---

## 4. Running the Frontend

> Two options — pick one. For a quick demo use option 1; to modify front-end code with hot reload use option 2.

### Option 1: Use the front-end served by the backend (no dev server needed)

Requires `webui/dist` to exist (a pre-built copy is included in the repository).

```bash
# With the backend running, just open:
# http://127.0.0.1:5000
```

If the front-end code changes, rebuild once and refresh:

```bash
cd webui
npm install
npm run build     # outputs to webui/dist, picked up by the backend automatically
```

### Option 2: Front-end dev mode (Vite hot reload + Electron desktop window)

```bash
cd recycling-react/webui
npm install
npm run dev
```

- Vite runs at http://127.0.0.1:5173 (hot reload on save)
- `/api` requests are proxied to `http://127.0.0.1:5000`, so **the backend must be running first**
- An Electron desktop window opens alongside

---

## 5. Where to Modify Front-end Code

All front-end source lives in **`webui/src/`** (see the structure above). Find your target:

| What you want to change | File |
|---|---|
| A role's page interactions / buttons / status display | `webui/src/components/*.jsx` (matching role view) |
| Which API is called, parameters, token handling | `webui/src/api.js` |
| Role routing after login / auth redirects | `webui/src/App.jsx` |
| Colors / global styles / component styles | `webui/src/styles.css` |
| React mount point / global style imports | `webui/src/main.jsx` |
| Page `<head>` / title | `webui/index.html` |

How changes take effect:

- **Dev mode (`npm run dev`)**: hot reload on save, refresh the 5173 page.
- **Production mode (served by backend)**: `cd webui && npm run build`, then refresh http://127.0.0.1:5000.

---

## 6. Default Demo Accounts

| Role | Account | Password |
|---|---|---|
| Admin | `0001` | `admin123` |
| Customer A | `0002` | `123456` |
| Rider A | `0003` | `123456` |
| Centre Operator | `0004` | `123456` |
| Rider B | `0005` | `123456` |

Admin accounts are protected and **cannot be disabled** (the API rejects it with 403), so you can never lock yourself out of the system.

Preloaded recycling categories (unit prices stored as integer cents): Phones & Digital ¥20, Major Appliances ¥5, Small Appliances ¥3, Scrap Metal ¥8, Paper & Cardboard ¥1, Vehicles ¥1.

---

## 7. Backend API Overview

The backend entry point is [app.py](app.py); all endpoints live under `/api/v1/` (`GET`/`POST`):

- **Auth**: `/auth/login`, `/auth/register`, `/auth/me`, `/auth/logout`
- **Customer**: `/requests`, `/requests/<id>`, `/requests/<id>/cancel`, `/requests/<id>/approve`, `/requests/<id>/request-return`, `/categories`
- **Rider**: `/rider/jobs`, `/requests/<id>/accept`, `/requests/<id>/reject`, `/requests/<id>/pickup`, `/requests/<id>/arrive`
- **Centre**: `/centre/incoming`, `/centre/receipts`, `/centre/settlement-queue`, `/centre/returns`, `/centre/returns/<id>/complete`, `/settlements`
- **Admin**: `/admin/users`, `/admin/users/<id>/status`, `/admin/categories`, `/admin/audit`

All requests carry `Authorization: Bearer <token>`.

**Request lifecycle — 11 states:**

```
PENDING → ASSIGNED → ACCEPTED → PICKED_UP → AT_CENTRE → PRICED → SETTLED
                                                          │
                                     (customer disagrees) ↓
                                          RETURN_REQUESTED → RETURNED
terminal states: CANCELLED / EXPIRED
```

After the centre prices a request (`AT_CENTRE → PRICED`), the customer chooses: **agree** → the request settles and a recycling certificate is issued, or **disagree** → a free return is requested and the centre completes it. The mapping between endpoints, roles and valid transitions is all in `app.py`.
