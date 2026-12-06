# TakeALL 回收平台

[English](README.md) | **简体中文**

一个前后端一体的回收预约平台：客户下单回收 → 骑手接单取件 → 中心定价结算 → 管理员管控。

- **后端**：Python Flask（单文件 `app.py` + SQLite，同时托管前端构建产物）
- **前端**：React 18 + Vite + Electron
- **数据库**：`reloop.db`（SQLite，首次启动自动建表 + 种子数据，无需手动建库）

---

## 一、目录结构

```
recycling-react/
├── app.py                 # 后端全部逻辑（API + 状态机 + 数据库）
├── reloop.db              # SQLite 数据库（首次运行自动生成）
├── requirements.txt       # 后端依赖清单（pip 安装）
└── webui/                 # ★ 前端工程（前端改动都在这里）
    ├── package.json
    ├── vite.config.js     # 开发端口 5173，将 /api 代理到 5000
    ├── index.html
    ├── electron/          # 桌面端壳（main.js / preload.js）
    ├── dist/              # 构建产物（后端会托管这个目录）
    └── src/               # ★ 前端源码入口
        ├── main.jsx           # React 挂载入口
        ├── App.jsx            # 角色路由（登录后按角色切视图）
        ├── api.js             # 所有后端接口封装（带 token）
        ├── styles.css         # 全局样式
        └── components/
            ├── LoginPage.jsx      # 账号登录 / 注册
            ├── Shell.jsx          # 顶部导航壳
            ├── CustomerView.jsx   # 客户：下单 / 我的回收 / 同意价格 / 免费寄回
            ├── RiderView.jsx      # 骑手：接单 / 拒单 / 取件 / 送达
            ├── CentreView.jsx     # 中心：收货 / 定价 / 寄回处理
            └── AdminView.jsx      # 管理员：用户 / 分类价格 / 审计
```

---

## 二、环境要求

| 依赖 | 推荐版本 |
|---|---|
| Python | **3.10**（开发时使用 3.10.0，兼容 3.10+） |
| Node.js | **20 LTS**（最低 18+） |
| npm | 随 Node 20 自带（10.x） |
| 操作系统 | macOS 12 Monterey 及以上（Windows / Linux 亦可运行，仅路径命令略有差异） |

后端 Python 依赖只有 `Flask`（会自动带上 `werkzeug` / `itsdangerous` / `jinja2` 等），已写进 `requirements.txt`。

---

## 三、启动后端（从虚拟环境开始）

> 项目不带虚拟环境，请先自己建一个（跨平台通用）。

### 1) 创建并激活虚拟环境

macOS / Linux：

```bash
cd recycling-react
python3 -m venv .venv
source .venv/bin/activate
```

Windows（PowerShell）：

```powershell
cd recycling-react
py -3 -m venv .venv
.venv\Scripts\activate
```

### 2) 安装后端依赖

```bash
pip install -r requirements.txt
```

### 3) 启动后端

```bash
python app.py
```

启动成功后看到：

```
 * Running on http://127.0.0.1:5000
```

**首次启动会自动创建 `reloop.db` 并写入种子数据**（演示账号 + 分类价格）。后端同时托管了前端 `webui/dist`，所以此时直接浏览器打开 http://127.0.0.1:5000 就能用完整界面。

---

## 四、启动前端

> 两种方式二选一。若只是体验/验收，用方式 1 更省事；若要**改前端代码看热更新**，用方式 2。

### 方式 1：直接用后端托管的前端（无需单独起前端）

前提：`webui/dist` 已存在（仓库里已带构建产物）。

```bash
# 后端跑着即可直接访问
# http://127.0.0.1:5000
```

如果前端代码改了，需要重新构建一次再刷新：

```bash
cd webui
npm install
npm run build     # 产物输出到 webui/dist，后端自动读到
```

### 方式 2：前端开发模式（Vite 热更新 + Electron 桌面窗口）

```bash
cd recycling-react/webui
npm install
npm run dev
```

- Vite 跑在 http://127.0.0.1:5173（改代码自动热更新）
- `/api` 请求会代理到 `http://127.0.0.1:5000`，所以**后端必须先跑起来**
- 会同时弹出 Electron 桌面窗口

---

## 五、从哪里进入/修改前端代码

前端源码全部在 **`webui/src/`**（详见上方目录结构）。按需求对号入座：

| 你想改什么 | 改哪个文件 |
|---|---|
| 某个角色的页面交互 / 按钮 / 状态展示 | `webui/src/components/*.jsx`（对应角色视图） |
| 调用后端哪个接口、传参、token 处理 | `webui/src/api.js` |
| 登录后如何切到哪个角色视图、鉴权跳转 | `webui/src/App.jsx` |
| 配色 / 全局样式 / 组件样式 | `webui/src/styles.css` |
| React 挂载入口 / 引入全局样式 | `webui/src/main.jsx` |
| 页面 `<head>` / 标题 | `webui/index.html` |

改动后生效方式：

- **开发模式（`npm run dev`）**：保存即热更新，刷新 5173 页面即可。
- **生产模式（后端托管）**：`cd webui && npm run build`，然后刷新 http://127.0.0.1:5000。

---

## 六、默认演示账号

| 角色 | 账号 | 密码 |
|---|---|---|
| 管理员 | `0001` | `admin123` |
| 客户甲 | `0002` | `123456` |
| 骑手甲 | `0003` | `123456` |
| 中心操作员 | `0004` | `123456` |
| 骑手乙 | `0005` | `123456` |

管理员账号受保护，**不能被禁用**（接口返回 403），因此不会出现把所有管理员锁在系统外面的问题。

预置回收分类（单价按「整数分」存）：手机数码 ¥20、大家电 ¥5、小家电 ¥3、废旧金属 ¥8、纸类 ¥1、交通工具 ¥1。

---

## 七、后端 API 概览

后端入口是 [app.py](app.py)，统一在 `/api/v1/` 下（`GET/POST`）：

- 认证：`/auth/login`、`/auth/register`、`/auth/me`、`/auth/logout`
- 客户：`/requests`、`/requests/<id>`、`/requests/<id>/cancel`、`/requests/<id>/approve`、`/requests/<id>/request-return`、`/categories`
- 骑手：`/rider/jobs`、`/requests/<id>/accept`、`/requests/<id>/reject`、`/requests/<id>/pickup`、`/requests/<id>/arrive`
- 中心：`/centre/incoming`、`/centre/receipts`、`/centre/settlement-queue`、`/centre/returns`、`/centre/returns/<id>/complete`、`/settlements`
- 管理员：`/admin/users`、`/admin/users/<id>/status`、`/admin/categories`、`/admin/audit`

请求头统一携带 `Authorization: Bearer <token>`。

**订单生命周期 —— 11 个状态：**

```
PENDING → ASSIGNED → ACCEPTED → PICKED_UP → AT_CENTRE → PRICED → SETTLED
                                                          │
                                     （客户不同意）         ↓
                                          RETURN_REQUESTED → RETURNED
终态：CANCELLED / EXPIRED
```

中心定价后（`AT_CENTRE → PRICED`），客户可以选择：**同意** → 订单结算并自动签发回收证书；**不同意** → 发起免费寄回，由中心完成寄回。各接口、角色与合法状态流转的对应关系都在 `app.py` 里，可直接对照。
