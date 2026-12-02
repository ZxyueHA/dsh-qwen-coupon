# 千问卡券 · DSH 插件

在 DeepSeek Harness（DSH）左侧边栏里加一个面板，显示阿里云**费用与成本 → 卡券**中某张代金券的可用余额、面额、已用比例和到期时间。

设计上只做一件事：**登录一次，之后随时点开就能看到余额，不再弹浏览器窗口。**

> 第一次用？看 **[安装与使用指南](INSTALL.md)**（3 分钟，含常见问题与卸载）。

> 非阿里云官方插件，与阿里云无隶属关系。它只读取你自己账号里你本来就能看到的数据。

---

## 特性

- **侧栏入口 + 独立面板**：和 DSH 自带的「插件」「计划任务」并列，点开即用
- **登录一次，长期免登录**：登录态存在本机独立浏览器 profile 里，会话票据会被延长到 30 天
- **平时零窗口**：每次读取临时拉起一个无头（headless）浏览器，读完自动退出，不弹窗、不抢焦点、不留后台进程
- **重启 DSH 不用重新登录**：最后读数落盘，重启后先显示上次结果，后台再刷新
- **只读**：不领取、不核销、不修改任何卡券
- **零第三方依赖**：只用 Node 内置模块 + Chrome DevTools Protocol，不装 puppeteer / playwright
- 约 4 秒读完一次；界面跟随 DSH 主题（`--dsw-alias-*` 设计令牌）

---

## 环境要求

| 要求 | 说明 |
|---|---|
| DeepSeek Harness | 在 `0.2.2-rc.5` 上开发与验证；更低版本不保证可用（用到 `sidebar.panellist` / `main` 插槽与 `ctx.webServer`） |
| 浏览器 | 本机需装 Chrome / Edge / Chromium / Brave / Vivaldi 之一，插件按系统自动探测 |
| 系统 | macOS / Windows / Linux 均可自动探测；装在非标准位置（便携版、自定义目录）时用 `chromePath` 指定可执行文件 |

---

## 安装

**方式一：克隆后应用内安装（推荐）**

```bash
git clone https://github.com/ZxyueHA/dsh-qwen-coupon.git
```

1. 上面这条命令把插件克隆到当前目录（默认文件夹 `dsh-qwen-coupon`），路径记下来
2. 打开 DSH → **设置 → 插件 → 添加插件**，选择这个目录（选到包含 `package.json` 的那一层）
3. 刷新页面（⌘R）；如果侧栏没有出现图标，重启一次 DSH

> 没装 git？在仓库页右上角 **Code → Download ZIP**，解压到任意目录（路径里有空格也没关系），第 2 步选解压出来的目录即可。

**方式二：交给 agent 安装**

把仓库地址（或已克隆的本地路径）交给 DSH 里的 agent，让它用插件管理能力安装这个插件即可（`install_bundle`）。

安装后侧栏会出现「千问卡券」图标。

---

## 首次使用

1. 点侧栏的「千问卡券」
2. 如果显示未登录 → 点 **登录阿里云**
   - 会弹出一个**独立浏览器窗口**（不是你的日常浏览器，是一个专用 profile）
   - 在里面正常登录（支持扫码 / 账密 / 手机号，含滑块验证）
   - 登录成功后，读到余额，**这个窗口会自己关掉**
3. 之后每次点进面板都会自动刷新，**全程没有浏览器窗口**

> 只有在首次使用、或登录票据真的过期（约 30 天）之后，才会再次要求登录一次。

---

## 配置

个人值（券号）**不进仓库**，放在插件目录下的 `coupon.local.json`（已在 `.gitignore` 中）：

```json
{ "couponNo": "YOUR_COUPON_NO" }
```

也可以写进 `cordis.patch.yml` 的 `config`（会进仓库），或在 profile 的 `cordis.patch.yml` 末尾用同名 `id` 覆盖：

```yaml
- insert:
    - id: qwen-coupon
      name: '@local/dsh-qwen-coupon'
      config:
        couponNo: 'YOUR_COUPON_NO'
        cacheTtlMs: 60000
```

| 字段 | 默认 | 含义 |
|---|---|---|
| `couponNo` | 无 | 要看哪张券的编号；未配置时面板提示「未配置」，不会去读 |
| `couponUrl` | 由券号生成 | 登录后打开的页面。换成卡券列表页也能工作（匹配不到券号时取第一张） |
| `cacheTtlMs` | `60000` | 结果缓存时长；面板每次进入仍会强制刷新一次 |
| `headless` | `true` | 后台读取用无头浏览器；设为 `false` 则每次都开可见窗口（排查用） |
| `chromePath` | 空 | 指定浏览器可执行文件，非 macOS 或想固定某个浏览器时使用 |
| `profileDir` | `$DSH_HOME/qwen-coupon/chrome-profile` | 浏览器 profile 目录，登录态存在这里 |

---

## 数据是怎么读到的

插件不依赖任何私有接口文档，而是复现你手动查看的过程：

1. 用同一个 profile 启动无头浏览器，打开卡券页（此时带着登录态）
2. **优先**收集页面自己发出的 JSON 响应 —— 其中 `_fetcher_=BssOpenAPI-V3__DescribeCoupon` 就是费用中心卡券页在用的数据源，字段为 `RemainAmount` / `Amount` / `CouponNo` / `EndTime` 等，命中即返回
3. **兜底**读渲染后的页面文本，用「可用余额 / 面值 / 有效期」这类标签抓数字
4. 两者都失败时，面板显示失败原因，并可展开**页面原文**，方便判断是登录失效、券不在该账号下，还是页面改版

读到余额后会把 `.aliyun.com` 域下的**会话级 cookie 重写为 30 天有效**——阿里云的登录票据默认是会话 cookie，浏览器一退就丢，不重写的话每次关窗都要重新登录。

---

## 本机存储了什么

| 路径 | 内容 | 权限 |
|---|---|---|
| `$DSH_HOME/qwen-coupon/chrome-profile/` | 专用浏览器 profile，含阿里云登录态 cookie | 目录私有 |
| `$DSH_HOME/qwen-coupon/last.json` | 上一次的读数（余额、面额、到期、券号） | `0600` |

- **不保存账号密码**。登录完全发生在阿里云自己的页面里，插件只复用那个 profile 的会话。
- 会话 cookie 只在本机、只在 Host 进程访问的那个 profile 里；面板（浏览器半边）只拿到余额数字和脱敏券号。
- 删除 `chrome-profile/` 目录等同于退出登录。

---

## 本机接口

仅回环地址可访问，拒绝带代理转发头的请求：

| 方法 | 路径 | 用途 |
|---|---|---|
| `GET` | `/api/qwen-coupon/state` | 当前状态快照（不触发读取） |
| `POST` | `/api/qwen-coupon/login` | 打开可见登录窗口并开始等待登录 |
| `POST` | `/api/qwen-coupon/refresh` | 立即读取一次（无头，无窗口） |

状态字段里的 `phase` 取值：

| phase | 含义 | 面板表现 |
|---|---|---|
| `idle` | 本次进程还没读过 | 自动发起一次读取 |
| `reading` | 正在读取 | 「正在读取…」 |
| `ok` | 读到数据 | 显示余额 |
| `needs-login` | 页面被重定向到登录页 | 显示「登录阿里云」 |
| `no-browser` | 没找到 Chromium 系浏览器 | 提示安装或配 `chromePath` |
| `closed` | 登录窗口被手动关闭 | 停止登录，等用户重新发起 |
| `error` | 其他失败 | 显示原因 + 页面原文 |

---

## 已知限制

- 必须在本机装有 Chromium 系浏览器；没有则显示「缺浏览器」，不会静默失败。
- 读取依赖卡券页当前的页面结构与数据接口，**阿里云改版后可能读不到**（届时会有页面原文可供排查，而不是编一个数字）。
- 无头模式可能被风控拦截；如果某次一直卡在「未登录」，把 `headless` 设为 `false` 用可见窗口确认一次即可。
- 一次只显示配置里指定的那一张券；账号下有多张时需要分别配置。
- 需要用**能看到这张券的账号**登录（主账号或其 RAM 子用户）。

---

## 目录结构

```
.
├── package.json          # bundle 清单：dsh.bundle.patch + dsh.client
├── cordis.patch.yml      # 插入的插件行与默认配置
├── index.js              # Host 半边：路由、状态机、缓存、浏览器生命周期
├── client.js             # 浏览器半边：侧栏图标 + 主面板
├── lib/
│   ├── browser.js        # 探测并启动浏览器（可见 / 无头），复用已开实例
│   ├── cdp.js            # 极简 Chrome DevTools Protocol 客户端（WebSocket）
│   └── read.js           # 打开卡券页、判断登录态、抓 JSON / 文本、持久化会话
├── locale/{zh,en}.json   # 插件标题与描述
├── icon.svg              # 侧栏图标
└── docs/DETAIL.md        # 应用内详情页文档
```

---

## 调试

改完 `client.js` / `index.js` 后需要让插件重新加载（在 DSH 的插件页禁用再启用，或重启 DSH）；只改 `client.js` 时刷新页面即可。

自查两个接口：

```bash
curl -s http://127.0.0.1:<DSH 端口>/api/qwen-coupon/state | python3 -m json.tool
curl -s -X POST http://127.0.0.1:<DSH 端口>/api/qwen-coupon/refresh | python3 -m json.tool
```

`state` 里出现 `"phase": "ok"` 且 `summary.remaining` 有值，就说明整条链路是通的。

---

## 说明

本项目为个人使用而写，按现状提供，不保证对阿里云页面改版的长期兼容。使用前请确认它符合你所在组织对第三方工具访问云账号的规范。

---

## 许可证

MIT，见 [LICENSE](LICENSE)。
