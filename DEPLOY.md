# 部署指南

把网页放到公网上，让学生用自己的电脑/手机打开链接就能一起改。

---

## 前提：你要的是「静态托管」

构建产物是几个静态文件，**不需要服务器、不需要数据库**：

```
dist/index.html
dist/assets/index-xxxx.js        ← 应用本体
dist/assets/index-xxxx.js.map    ← sourcemap（见「常见坑」第 4 条）
dist/assets/index-xxxx.css
dist/llms.txt                    ← 给 Agent 看的说明（可选）
```

Agent 接口是另外的 Cloudflare Pages Functions（仓库根目录 `functions/`），
不属于静态产物，但会跟同一个 Pages 项目一起部署。

三件好事：

1. **不需要配任何路由重写规则。** 房间号在 URL 的 `#` 后面（`#/b/xxx`），
   `#` 之后由浏览器自己处理，服务器永远只返回 `index.html`，所以**刷新页面不会 404**。
   （这是静态托管最常见的一类麻烦，本项目天然绕开了。）
2. **必须 HTTPS。** 「复制链接」用的剪贴板 API、清空口令的哈希都要求安全上下文。
   下面推荐的平台都免费提供 HTTPS。
3. **免费。** 课堂用量远低于任何平台的免费额度。

---

## 一、部署前必做（本地）

```bash
cd D:\历史纲要\history-timeline-v1.0.0
npm run build
```

然后**确认 Liveblocks key 打进去了**：

```bash
grep -c "pk_dev" dist/assets/*.js
```

应该输出 `1`。如果输出 `0`，部署上去会是**单机模式**（顶栏不会有「在线 N」和「复制链接」）。

> ⚠️ **这是最容易踩的坑**：`.env.local` 在 `.gitignore` 里（正确做法，key 不该提交），
> 所以**托管平台自动构建时拿不到这个文件**。必须在平台后台配一个环境变量，
> 见下面第 3 步。这条路径已经验证过：把 `.env.local` 挪走后只用环境变量构建，
> key 照样能打进产物。

---

## 二、推荐方案：Git 仓库 + 平台自动构建

> **当前 history-tree.xyz 是 Cloudflare Worker + 静态资源，不是 Pages。**
> Worker 不会自动识别 `functions/`，请直接看 [第九节](#九部署成-cloudflare-worker当前-history-treexyz)。
> 下面的 Pages 步骤只适用于新建 Pages 项目。

好处：以后改了内容只要 `git push`，平台自动重新构建部署，不用手动上传。

### 第 1 步：推到 GitHub

本地 git 仓库**已经初始化好了**（`git init` + 首次提交已完成，工作区干净）。

1. 打开 [github.com/new](https://github.com/new) 新建一个仓库
   - **不要**勾选 "Add a README file" / ".gitignore" / "license"
     （勾了会产生冲突，因为本地已经有这些文件）
   - 仓库名随意，比如 `history-timeline`
   - 可以选 Public（公开）也可以选 Private，都行
2. 在项目目录里执行（把地址换成你自己的）：

```bash
cd D:\历史纲要\history-timeline-v1.0.0
git remote add origin https://github.com/<你的用户名>/history-timeline.git
git push -u origin main
```

3. 推送时会要求登录：
   - **命令行方式**：用户名填 GitHub 用户名，密码要填 **Personal Access Token**
     （在 GitHub → Settings → Developer settings → Personal access tokens 生成，
     勾 `repo` 权限），不能用账号密码
   - **更省事的做法**：装个 [GitHub Desktop](https://desktop.github.com/)，
     用它把本地仓库 Publish 上去，不用折腾 token

### 第 2 步：在 Cloudflare Pages 里接上这个仓库

1. 打开 [dash.cloudflare.com](https://dash.cloudflare.com) 注册/登录（免费）
2. 左侧 **Workers & Pages** → **Create** → **Pages** → **Connect to Git**
3. 授权 Cloudflare 访问 GitHub，选中刚才推的仓库
4. 构建设置填：

   | 项目 | 值 |
   |---|---|
   | Framework preset | `None`（或 `Vite`，都可以） |
   | Build command | `npm run build` |
   | Build output directory | `dist` |

5. **先别点 Deploy**，先做下一步

### 第 3 步（最关键）：配置环境变量

在同一个页面往下找 **Environment variables**（有的界面叫 "Advanced" 里展开），加这几条：

| 名称 | 值 | 说明 |
|---|---|---|
| `VITE_LIVEBLOCKS_PUBLIC_KEY` | `pk_dev_...`（从 `.env.local` 里整串复制） | 前端协同连接用 |
| `LIVEBLOCKS_SECRET_KEY` | `sk_dev_...`（Liveblocks 后台 → API keys） | **只给 Pages Functions 用**，不是 `VITE_` 变量 |
| `AGENT_ROOM_TOKENS` | 推荐：JSON，例如 `{"房间号":"token"}` | 按房间发钥匙，只对对应房间有效 |
| `AGENT_API_TOKEN` | 可选：自己生成的一长串随机字符 | 管理员 Token，能访问所有房间并列出/创建房间 |
| `AGENT_ALLOWED_ORIGIN` | 可选，例如 `https://你的域名` | 不填默认 `*` |
| `AGENT_READONLY` | 可选，填 `1` 表示只读 | 不填表示可写 |

**Production 和 Preview 两个环境都勾上**，然后保存并部署。

> ⚠️ `LIVEBLOCKS_SECRET_KEY` 绝对不能写成 `VITE_LIVEBLOCKS_SECRET_KEY`，
> 也不能放进 `.env.local`——Vite 会把 `VITE_` 开头的变量打进前端产物。
> 它只属于 Cloudflare 环境变量（本地开发放 `.dev.vars`，已被 `.gitignore`）。

**至少配一种 Agent Token**：只给一个房间用就配 `AGENT_ROOM_TOKENS`；要管理所有房间再配 `AGENT_API_TOKEN`。

生成 Token 的两种方式（任选）：

```bash
# macOS / Linux / Git Bash
openssl rand -hex 32

# Node
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

按房间发钥匙示例（房间号是网页 `#/b/` 后面那串）：

```text
AGENT_ROOM_TOKENS={"abc123":"token-for-abc123","def456":["old-token","new-token"]}
```

只配 `AGENT_ROOM_TOKENS` 时，房间 Token 不能 `GET/POST /rooms`；列房间、建房间要用管理员 Token
或在网页端操作。两种都配也可以，管理员 Token 仍能访问所有房间。

### 第 3.5 步：确认 Pages Functions 会被部署

仓库根目录的 `functions/` 会被 Cloudflare Pages 自动识别，部署后提供 `/api/agent/*`。
**不需要改构建命令**，仍然是 `npm run build`、输出目录 `dist`。
第一次部署完成后打开：

```
https://<项目名>.pages.dev/api/agent/health
```

应该看到 `configured.liveblocksSecretKey` 为 `true`，并且 `configured.agentToken` 为 `true`
或 `configured.roomTokens` 大于 0；`ok` 应为 `true`。
如果这里 404，说明当前平台不是 Cloudflare Pages（或 Functions 目录没被识别）；
如果 500 且提示 `MISSING_CONFIG` / `INVALID_CONFIG`，回去检查环境变量。

### 第 4 步：拿到地址

构建完成后会给你一个 `https://<项目名>.pages.dev` 的地址。

---

## 三、其他平台（配置项大同小异）

| 平台 | 入口 | 需要的设置 |
|---|---|---|
| **Netlify** | Add new site → Import an existing project | Build command `npm run build`；Publish directory `dist`；Site settings → Environment variables 加 key |
| **Vercel** | Add New → Project → Import Git Repository | Framework Preset 选 `Vite`；Environment Variables 加 key（输出目录会自动填 `dist`） |

三个平台都要注意同一件事：**环境变量里必须加 `VITE_LIVEBLOCKS_PUBLIC_KEY`**。

> ⚠️ **Agent 接口只跟 Cloudflare Pages Functions 一起工作。**
> Netlify / Vercel / GitHub Pages 只会部署静态站点，`/api/agent/*` 不存在。
> 如果既要换平台又要 Agent 接口，需要把 `functions/` 改造成对应平台的 Serverless Function
> （逻辑可以直接复用 `functions/_lib`）。

---

## 四、部署后自检清单

打开部署好的地址，依次确认：

1. 页面正常显示树状图（21 个节点、7 条国家分支）
2. 顶栏有 **「在线 N」和「复制链接」**
   → 有 = key 生效；没有 = 单机模式，回去检查第 3 步的环境变量
3. 点「复制链接」，确认复制出来的是**部署后的域名**（不是 localhost）
4. 把那个链接**用手机（用流量，不用 WiFi）或另一台电脑打开**，两边各改一下，
   确认能看到对方的改动、顶栏显示「在线 2」
5. 刷新页面，内容还在
6. **手机验收**：顶栏按钮是横向文字（不是竖排）；图打开时主干在屏幕中间；
   点节点弹出底部详情抽屉；双指捏合能缩放，`− / ＋ / 全宽 / 居中` 都能用。
7. **Agent 验收**：

```bash
curl https://<项目名>.pages.dev/api/agent/health

curl -H "Authorization: Bearer $AGENT_API_TOKEN" \
  https://<项目名>.pages.dev/api/agent/rooms/<roomId>/snapshot?format=markdown
```

第 4 步是协同的验收；第 6 步是手机端验收；第 7 步同时验证 Functions、secret key 和 token。

---

## 五、常见坑

### 1. 托管在「子路径」下会白屏

`dist/index.html` 里引用资源用的是**绝对路径**（`/assets/...`）。
托管在**域名根目录**没问题（上面三个平台都是根目录），
但如果放在**子路径**下（典型例子：GitHub Pages 的项目站点，地址形如
`https://用户名.github.io/仓库名/`），就会找不到资源。

修法：在 `vite.config.ts` 里加一行 `base: './'`，让资源走相对路径。
（本项目默认没加，因为根目录托管不需要；如果你要部署到子路径，告诉我。）

### 2. 房间跟域名无关，但「记住房间」跟域名有关

- **房间数据**存在 Liveblocks 上，**按房间号索引，跟域名没关系**。
  所以把链接里的域名换掉、`#/b/xxx` 保留，在新域名下打开的是**同一个房间、同样的内容**。
  本地已有的内容不用重新录入。
- 但**「记住上次在哪个房间」存在浏览器 localStorage 里，按域名隔离**。
  所以新域名第一次访问要用**带房间号的完整链接**；直接打开裸域名会开一个新房间。

**实际影响**：部署完成后你第一次访问会生成一个**新房间号**。
把它复制下来存进收藏夹，以后发给学生都用这个链接。

### 3. 忘了配环境变量

症状：部署成功，但顶栏没有「在线 N」，或者两台电脑打开是两块互不相干的板子。
原因：构建时没读到 key，降级成了单机模式。
处理：补上环境变量，然后在平台里**触发一次重新部署**（改了环境变量不会自动重构建）。

### 4. sourcemap 会把源码公开

`vite.config.ts` 里开了 `sourcemap: true`，所以 `dist/assets/*.js.map` 有 **2.3 MB**
（比 JS 本体 573 kB 还大），内容是源码原文。

**先澄清一点**（这条文档早先写错了，特此更正）：这个 map 文件**不会**给普通用户带来流量开销。
浏览器只在**打开了开发者工具**时才会去请求 sourcemap，正常访问页面根本不会下载它。
所以「学生用手机加载会多花流量」这个说法是**错的**。

真正的影响只有一个：**源码是公开可读的**。教学项目没什么可保密的，
但如果你不想公开，把 `vite.config.ts` 里的 `sourcemap: true` 改成 `false` 即可
（顺带部署上传的体积和时间也会小一点）。

### 5. 构建机 Node 版本太老

本地验证用的是 Node **v24.17.0**。Vite 6 要求 Node ≥ 18。
如果平台构建报 Node 相关的错，在平台的环境变量里加一条
`NODE_VERSION` = `22`（或 `20`），重新部署。

### 6. 报「Vite 版本太低，无法自动配置」

**已经遇到过的报错**：

```
The version of Vite used in the project ("5.4.21") cannot be automatically configured.
Please update the Vite version to at least "6.0.0" and try again.
```

原因：Cloudflare 的**框架自动配置**（Framework preset 选了 `Vite`）要求 Vite ≥ 6.0.0。

**已经修好了**：项目现在是 **Vite 6.4.5**（`@vitejs/plugin-react` 保持 4.7.0，
它的 peer 范围覆盖 `^6.0.0`）。所以正常走 Git 自动部署不会再报这个。

如果以后又碰到类似的「框架版本不支持」：

- **办法一**：把 Framework preset 改成 **`None`**，然后手动填
  Build command `npm run build`、Output directory `dist`。
  这样平台就不做框架自动配置，只按你给的两条命令跑，对版本没有要求。
- **办法二**：升级依赖。注意 **不要盲目升到 Vite 8**——
  `@vitejs/plugin-react@4.7.0` 只支持到 Vite 7，升 8 必须同时升 plugin-react 到 6.x，
  会额外引入 `oxc-transform-react`、`@rolldown/plugin-babel`、`babel-plugin-react-compiler` 三个 peer 依赖。

### 7. `/api/agent` 返回 404 / HTML

- 当前托管平台不是 Cloudflare Pages，也不是配置了 `worker/index.ts` 的 Worker。GitHub Pages / 纯静态空间没有这个接口。
- 如果是 **Worker**（例如 history-tree.xyz）：`functions/` 不会自动生效，必须用 `worker/index.ts` + `wrangler.jsonc`，见第九节。
- 如果是 Pages：仓库根目录的 `functions/` 没被推上去，或者部署的不是最新 commit。
- 访问的是 `/api/agent/`（带尾斜杠）也应该可以；如果还是 404，先看 `/api/agent/health`。

### 8. `/api/agent/health` 显示 configured 为 false / 500

- `LIVEBLOCKS_SECRET_KEY` 没配，或者 `AGENT_API_TOKEN` 和 `AGENT_ROOM_TOKENS` 都没配。
- `AGENT_ROOM_TOKENS` 不是合法 JSON，或写成了数组/字符串而不是对象。
- 把 secret key 写成了 `VITE_LIVEBLOCKS_SECRET_KEY`——它会被打进前端，等于泄露；删掉重建。
- 改了环境变量不会自动重构建，需要手动触发一次部署。

---

## 六、以后怎么更新内容

**方式一：改种子数据（适合批量补历史事件）**

1. 编辑 `src/data/seed.ts`
2. `git add -A && git commit -m "补充世界事件" && git push`
3. 平台自动重新构建部署

> ⚠️ **注意**：种子数据只在**房间还是空的时候**写入一次（靠共享文档里的 `meta.seeded` 标记）。
> 所以改了 `seed.ts` 对**已经用过的房间没有影响**。要看到新种子，得新开一个房间。

**方式二：直接在界面上改（推荐，适合日常）**

点「＋ 添加节点」加的事件会**立即同步给同房间的所有人**，不需要重新部署。
日常补充内容用这个更直接。

**方式三：Agent / 脚本通过 `/api/agent` 写**

适合批量补世界事件、或让 AI 读完整棵树再补缺。前提是已经按第 3 步配好
`LIVEBLOCKS_SECRET_KEY` 和至少一种 Agent Token，并且部署在 Cloudflare Pages（有 Functions）。

```bash
# 管理员 Token 用 $AGENT_API_TOKEN；按房间发钥匙时换成该房间的 token
curl -X POST -H "Authorization: Bearer $AGENT_API_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"title":"示例事件","countryId":"china","time":"2012-11-08","detail":"用 Markdown 写详情"}' \
  "https://<项目名>.pages.dev/api/agent/rooms/<roomId>/events"
```

Agent 写入的事件会标记 `source: "agent"`，网页端显示紫色「Agent」徽标；
走的是 Yjs 增量合并，和正在编辑的同学不会互相覆盖。

---

## 七、Agent 接口（Pages / Worker）

### 它是什么

- **Pages**：`functions/` 目录会被自动编译成 `/api/agent/*`。
- **Worker**（当前 history-tree.xyz）：`worker/index.ts` 把 `/api/agent*` 转给同一套 Functions 路由，其余请求交给静态资源。部署见第九节。

- 用 Liveblocks **secret key** 调官方 REST 的 Yjs 接口
  （`GET /v2/rooms/:id/ydoc-binary` 读、`PUT /v2/rooms/:id/ydoc` 写增量）。
- 写入只发送本次新增的 Yjs 结构，所以和浏览器实时协同兼容。
- 鉴权独立于网页端匿名链接：`AGENT_API_TOKEN` 是管理员，`AGENT_ROOM_TOKENS` 按房间发钥匙。

### 本地怎么跑

`npm run dev` 只启动 Vite，**不包含** Functions。要连 Functions 一起跑：

```bash
cp .dev.vars.example .dev.vars
# 编辑 .dev.vars，填 LIVEBLOCKS_SECRET_KEY=sk_... 和至少一种 Agent Token
npm run build
npx wrangler pages dev dist
```

`.dev.vars` 已在 `.gitignore`，不会提交。`wrangler` 首次会提示安装，按提示 `y` 即可。

### 端点速查

| 方法 | 路径 | 作用 |
|---|---|---|
| GET | `/api/agent` | 自描述（公开） |
| GET | `/api/agent/health` | 配置检查（公开） |
| GET | `/api/agent/openapi.json` | OpenAPI 3.1（公开） |
| GET | `/api/agent/llms.txt` | 给 LLM 的说明（公开） |
| GET | `/api/agent/rooms` | 房间列表 |
| POST | `/api/agent/rooms` | 创建房间 |
| GET | `/api/agent/rooms/{roomId}/snapshot` | 完整快照；`?format=markdown` |
| GET | `/api/agent/rooms/{roomId}/markdown` | Markdown 视图 |
| GET/POST | `/api/agent/rooms/{roomId}/events` | 搜索 / 新增 |
| POST | `/api/agent/rooms/{roomId}/events/batch` | 批量新增（≤50） |
| GET/PATCH/DELETE | `/api/agent/rooms/{roomId}/events/{eventId}` | 读取 / 修改 / 软删除 |
| GET/POST | `/api/agent/rooms/{roomId}/countries` | 国家分支 |
| GET/PATCH/DELETE | `/api/agent/rooms/{roomId}/countries/{countryId}` | 单个分支 |
| POST | `/api/agent/rooms/{roomId}/seed` | 写入教材骨架（可 `force`） |

### 测试

```bash
npm run test:agent
```

不需要网络：测试脚本用内存里的 `Y.Doc` 模拟 Liveblocks 的
`ydoc-binary` / `ydoc` 接口，覆盖鉴权、按房间 Token、读写、批量、并发合并、软删除、教材骨架等 15 组场景；
另有 1 组 Worker 入口路由测试（API 走 Functions，其余走 ASSETS）。

### 安全

- `AGENT_API_TOKEN` 是管理员，对所有房间都有写权限；泄露影响整站。生成 32 字节随机串，只放服务端。
- 更安全的做法是用 `AGENT_ROOM_TOKENS` 按房间发钥匙：每个人只拿到自己房间的 Token，
  泄露只影响一个房间。同一房间可以配多个 Token，方便先加新再删旧。
- 要停用某人的房间 Token，改 `AGENT_ROOM_TOKENS` 并重新部署即可；管理员 Token 不受影响。
- `LIVEBLOCKS_SECRET_KEY` 权限更大，**绝不能**出现在前端产物或仓库里。
- CORS 默认 `*`，真正的门是 Bearer Token；生产建议配 `AGENT_ALLOWED_ORIGIN`。
- 建议在 Cloudflare 后台对 `/api/agent/*` 加一条速率限制规则。
- 想临时只读：把 `AGENT_READONLY` 设为 `1` 再重新部署。

---

## 八、不想部署？局域网方案

如果只是**同一个教室、同一个 WiFi** 用，不需要任何托管服务：

```bash
npm run dev -- --host
```

终端会多打印一行 `Network: http://192.168.x.x:5173/`，
把带这个 IP 的地址（记得带上 `#/b/xxx` 房间号）发给学生即可。

或者用生产构建：

```bash
npm run build
npx vite preview --host
```

唯一的限制是**你的电脑得一直开着**，你一关大家就都打不开了。

---

## 九、部署成 Cloudflare Worker（当前 history-tree.xyz）

`functions/` 是 Pages 的约定，Worker 不会自动把它变成路由。仓库里已经加好了：

- `worker/index.ts`：`/api/agent` 和 `/api/agent/*` 交给 `functions/api/agent/[[path]].ts`，
  其余请求交给 `ASSETS`（`dist/`，带 SPA 回退）。
- `wrangler.jsonc`：Worker 名称、入口、静态资源目录、`ASSETS` 绑定、
  `not_found_handling: "single-page-application"`，以及只让 API 进 Worker 的
  `run_worker_first: ["/api/agent", "/api/agent/*"]`。

### 方式 A：Workers Builds 连 GitHub（推荐，当前线上）

1. 确认 `wrangler.jsonc` 里的 `name` 就是现有 Worker 名。截图里的 Worker URL 是
   `history-tree.yxw3096374817.workers.dev`，所以应该是 `history-tree`。
   名字不一致会新建一个 Worker，而不是更新 `history-tree.xyz`。
2. Worker → Settings → Build：
   - Build command：`npm run build`
   - Deploy command：`npx wrangler deploy`
3. Worker → Settings → Variables and Secrets（Production 和 Preview 都加）：
   - `LIVEBLOCKS_SECRET_KEY`：`sk_...`
   - `AGENT_ROOM_TOKENS`：`{"房间号":"token"}`
   - `VITE_LIVEBLOCKS_PUBLIC_KEY`：`pk_...`（构建时要用；没有它前端会退回单机模式）
   - 可选：`AGENT_API_TOKEN`、`AGENT_ALLOWED_ORIGIN`、`AGENT_READONLY`
4. push 后 Workers Builds 会自动构建；没触发就在 Deployments 里手动重试。
5. 打开 `https://history-tree.xyz/api/agent/health`，应该返回 JSON，
   `configured.liveblocksSecretKey` 为 `true`，且 `roomTokens > 0` 或 `agentToken` 为 `true`。

> `wrangler.jsonc` 已设置 `keep_vars: true`：否则每次 Wrangler 部署都会删掉 dashboard 里的
> **普通变量**。Secret 不会被部署删除，但它只属于你保存的那个环境和版本；保存后要再部署一次。
> 所以「dashboard 里能看到变量」不等于「当前线上版本读到了变量」。

### 方式 B：本地 Wrangler 部署

```bash
npm install
npx wrangler login      # 你本人浏览器授权
npm run deploy          # npm run build && wrangler deploy
```

自定义域名 `history-tree.xyz` 和 `*.history-tree.xyz` 会继续挂在同名 Worker 上；
Liveblocks 数据在云端房间里，不受重新部署影响。

### 本地验证

```bash
npm run worker:dev              # 构建 + wrangler dev（带 ASSETS）
npm run test:agent              # API 15 组 + Worker 入口路由测试
npx wrangler deploy --dry-run   # 只打包，不上传
```

### 如果 health 里 `configured` 全是 false

先看 Worker 名字和当前环境：

- 变量加在了 **Preview**，但 `history-tree.xyz` 走的是 **Production**；切回 Production 再检查一遍。
- 加完变量只保存了，没有点 **Deploy** / **Deploy latest changes**。保存不等于部署。
- 你在另一个 Worker 或 Pages 项目里加的变量；确认页面顶部的 Worker 是
  `history-tree.yxw3096374817.workers.dev` 这一个。
- 最稳的办法是用 Wrangler 直接写到同名 Worker：

```bash
npx wrangler secret put LIVEBLOCKS_SECRET_KEY --name history-tree
npx wrangler secret put AGENT_ROOM_TOKENS --name history-tree
npm run deploy
```

`wrangler secret put` 会提示你输入值，值不要写进仓库。

### 如果 `/api/agent` 还是返回 HTML

- `wrangler.jsonc` 的 `name` 不是 `history-tree`，`wrangler deploy` 新建了另一个 Worker。
- Deploy command 不是 `npx wrangler deploy`，配置没被使用。
- `run_worker_first` 没匹配到 API，检查是否是 `["/api/agent", "/api/agent/*"]`。
- 线上还是旧部署，去 Deployments 看 commit 是不是最新。
- 域名上配了 `/* → /index.html` 的 Redirect Rules / Transform Rules，把 `/api/agent/*` 也吞了。
