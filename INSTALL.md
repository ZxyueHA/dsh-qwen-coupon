# 安装与使用指南

> 给第一次用这个插件的人。全程约 3 分钟，只需要你亲手做两件事：**装到 DSH 里**、**登录一次阿里云**。
> 仓库主说明见 [README.md](README.md)。

---

## 0. 你会得到什么

DSH 左侧边栏多一个「千问卡券」面板，点开就能看到阿里云某张代金券的：

- 可用余额 / 面额 / 已用比例
- 到期时间

点进去就自动刷新，**不会再弹浏览器窗口**（除了第一次登录那一下）。

---

## 1. 开始之前，确认三件事

| 检查项 | 怎么确认 |
|---|---|
| **DSH 已安装** | 能打开 DSH 并使用；本插件在 `0.2.2-rc.5` 上开发验证 |
| **有 Chromium 系浏览器** | Chrome / Edge / Chromium / Brave / Vivaldi 任意一个即可，插件会自己找（Windows 一般自带 Edge） |
| **能看到你的券** | 浏览器打开 [费用与成本 → 卡券](https://billing-cost.console.aliyun.com/coupons)，用你自己的账号能看到目标券 |

顺手记下**券号**：点开那张券，页面地址里 `couponNo=` 后面的一串数字就是（例如 `...&couponNo=123456789012&...`）。

---

## 2. 安装

**第 1 步：把目录放到本机任意位置**

```bash
git clone https://github.com/ZxyueHA/dsh-qwen-coupon.git
```

> Windows 上同样用 `git clone`，或直接下载 ZIP 解压到任意目录（路径里有空格也没关系）。

**第 2 步：装进 DSH**

打开 DSH → **设置 → 插件 → 添加插件**，选择刚才那个目录（选到包含 `package.json` 的那一层）。

**第 3 步：让它生效**

回到界面刷新页面（macOS 上 ⌘R）。如果侧栏没出现图标，重启一次 DSH。

装好后：左侧栏面板列表里会多一个「千问卡券」。

---

## 3. 改成你自己的券（最重要的一步）

插件不知道你要看哪张券，**必须给它一个券号**，否则面板会显示「未配置」。

**推荐做法**：在插件目录下新建一个 `coupon.local.json`（这个文件已经在 `.gitignore` 里，不会被提交）：

```json
{ "couponNo": "YOUR_COUPON_NO" }
```

把 `YOUR_COUPON_NO` 换成你的券号，然后去 **设置 → 插件** 把它禁用再启用（或重启 DSH）。

**其他位置**（任选其一，优先级从上到下）：

1. 插件目录的 `cordis.patch.yml`：

```yaml
- insert:
    - id: qwen-coupon
      name: '@local/dsh-qwen-coupon'
      config:
        couponNo: 'YOUR_COUPON_NO'
        cacheTtlMs: 60000
```

2. 你 profile 的 `cordis.patch.yml` 末尾加一行同名 `id` 的覆盖（同名覆盖整个 `config`）：

```yaml
- id: qwen-coupon
  name: '@local/dsh-qwen-coupon'
  config:
    couponNo: 'YOUR_COUPON_NO'
```

这个文件在哪：

| 系统 | 路径 |
|---|---|
| macOS / Linux | `~/.dsh/profiles/desktop/cordis.patch.yml` |
| Windows | `%USERPROFILE%\.dsh\profiles\desktop\cordis.patch.yml` |

（web 端把 `desktop` 换成 `web`。）

**怎么确认改对了**：面板上的「券号」应该显示你自己的号码（中间几位会打码）。还是提示「未配置」，说明文件没被读到——检查文件名是否是 `coupon.local.json`、是否和 `package.json` 在同一层、以及是否已重载插件。

## 4. 第一次登录

1. 点侧栏的「千问卡券」
2. 面板会提示未登录 → 点 **登录阿里云**
3. 会弹出一个**独立的浏览器窗口**（不是你的日常浏览器，是个专用 profile）
4. 在里面正常登录 —— 扫码 / 账密 / 手机号都行，滑块验证照常
5. 登录成功后，读到你那张券的余额，**这个窗口会自己关掉**

这一步之后，登录态会存在本机，**约 30 天内不需要再登录**。

---

## 5. 日常使用

点一下侧栏的「千问卡券」——约 4 秒后余额出来。没有窗口、没有残留进程、不抢焦点。

DSH 重启后也不用重新登录：面板会先显示上次的读数（标「上次结果」），随后自动刷新成最新值。

---

## 6. 换账号 / 退出登录

登录态存在一个专用浏览器 profile 里，删掉即退出：

```bash
# macOS / Linux
rm -rf ~/.dsh/qwen-coupon

# Windows（PowerShell 或 CMD）
rmdir /s /q "%USERPROFILE%\.dsh\qwen-coupon"
```

删完下次点面板会重新要求登录。想换账号，就是删掉之后用另一个账号登录一次。

---

## 7. 常见问题

| 现象 | 原因 | 处理 |
|---|---|---|
| 侧栏没有「千问卡券」图标 | 安装后还没重载 | 刷新页面（⌘R）；仍没有就重启 DSH |
| 一直显示「缺浏览器」 | 本机没有 Chromium 系浏览器，或装在非标准路径 | 装一个 Chrome/Edge；或在配置里用 `chromePath` 指定 exe（Windows 示例见下） |
| 点了「登录阿里云」没反应 | 浏览器启动失败 | 看面板提示；确认浏览器能正常手动打开 |
| 登录窗口被自己关了 | 插件会停止等待，不会反复弹窗 | 重新点「登录阿里云」即可 |
| 刚登录过又显示「未登录」 | 30 天票据真的过期，或被风控判为无头访问 | 重新登录一次；若反复出现，把配置里 `headless` 改成 `false` 用可见窗口排查 |
| 「没读到卡券数据」 | 券号不对 / 券不在这个账号下 / 页面改版 | 展开「查看页面原文」确认；核对券号与账号 |
| 余额和官网页面对不上 | 有 60 秒缓存，或页面本身延迟 | 点「刷新」强制重读 |
| 有多张券，只想看一张 | 一次只显示配置的那一张 | 给每张券各配一个插件实例（复制一份目录、改 `id` 与券号），或改 `couponNo` 切换 |
| 不想用无头浏览器 | — | 配置里设 `headless: false`，每次都开可见窗口 |

---

### Windows 上找不到浏览器？

插件会自动找这些位置（64/32 位与用户级安装都覆盖）：

- `C:\Program Files\Google\Chrome\Application\chrome.exe`
- `C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe`
- `%LOCALAPPDATA%\Google\Chrome\Application\chrome.exe`
- 以及 Chromium / Brave / Vivaldi 的标准目录

装在别处（便携版、绿色版）时，在 `cordis.patch.yml` 里显式指定（注意用正斜杠或转义反斜杠）：

```yaml
      config:
        chromePath: 'D:/Portable/Chrome/Application/chrome.exe'
```

---

## 8. 卸载

1. DSH → **设置 → 插件**，找到「千问卡券」→ 移除
2. 可选：清掉本机残留

```bash
rm -rf ~/.dsh/qwen-coupon
```

---

## 9. 它在本机存了什么

- **不保存账号密码**。登录完全发生在阿里云自己的页面里。
- `~/.dsh/qwen-coupon/chrome-profile/` —— 专用浏览器 profile，内含阿里云登录态（等同于你浏览器里的登录状态，别人拿到这个目录等于拿到你的会话，注意保护）。
- `~/.dsh/qwen-coupon/last.json` —— 上一次的读数（余额、面额、到期、券号），权限 `0600`。
- 插件只读：不领取、不核销、不修改任何卡券。

---

## 10. 已知限制

- 必须本机装有 Chromium 系浏览器。macOS / Windows / Linux 都会按标准安装路径自动探测；装在非标准位置时需要配 `chromePath`。
- 读取依赖阿里云卡券页当前的页面结构与数据接口，**改版后可能失效**（会显示页面原文供排查，不会编造数字）。
- 需要登录**能看到这张券的账号**（主账号或其 RAM 子用户）。
- 非阿里云官方插件，按现状提供，不保证长期兼容。