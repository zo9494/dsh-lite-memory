# dsh-lite-memory

面向 **DeepSeek Harness（DSH）** 的本地长期记忆插件。它把记忆写入、语义检索、读取、更新和删除注册成原生 `memory_*` 工具，供 DSH 中的模型直接调用。

插件只需要 Node.js 环境：数据保存在一个 `.agentdb` 文件里，向量由本地模型生成，不需要外部数据库或推理服务，也不会启动额外进程。

- 当前版本：`0.0.1`
- 包入口：`dist/plugin.js`（由 `src/` 编译生成）

**阅读建议**

- 只想安装和使用：看「快速开始」「工具 API」「配置」。


# 快速开始

```bash
git clone <项目仓库>
cd <项目根目录>
npm install
npm run build
npm run download-model   # 可选
dsh plugin --profile web add .
# 重启 dsh web 后生效
```

---

## 1. 特性

- **单文件存储**：所有记忆保存在一个 `.agentdb` 文件（SQLite）中，无需部署数据库。
- **本地生成向量**：使用 `Xenova/paraphrase-multilingual-MiniLM-L12-v2`（384 维）在本地把文本转成向量，支持中英文及跨语言检索；首次下载后可离线运行。
- **混合检索**：向量语义检索 + FTS5 trigram 关键词检索，用 RRF（倒数排名融合）合并排序。
- **记忆牢固度与类型**：每条记忆有 0~100 的牢固度，随时间衰减；被搜索、查看、更新或收到正反馈会提升。记忆分 `preference / fact / decision / event / instruction` 五类，不同类型有各自的初始牢固度与半衰期（事件衰减最快，偏好最慢）。
- **时间有效性与取代链**：可设置记忆的失效时间；被新事实取代后，旧记忆默认不再召回，但仍可通过参数查看历史与取代链。
- **作用域隔离**：记忆区分全局 / 项目 / 会话三种作用域，默认按「全局 + 当前项目 + 当前会话」检索，不同项目之间不会串味。
- **自动召回注入（可选）**：开启后，每轮用户发言都会自动检索相关记忆并附到消息旁，无需模型主动调用工具；可在设置页逐条选择「自动 / 常驻 / 不注入」，总开关默认关闭。
- **每会话使用提示词**：新会话开始时注入一次记忆使用说明，告诉模型何时检索、何时写入、不要臆造；插件关闭后不再注入，已开启的会话历史不受影响。
- **原生 DSH 插件**：以 DSH 插件包（bundle）形式安装，`memory_*` 工具直接注册进 `ctx.tools`，不经过 MCP；`@deepseek-ai/cordis` 只作为 peer 依赖并用于类型检查。
- **Web 管理界面**：DSH 设置 → 记忆，可搜索、新增、编辑、删除记忆，按类型筛选，查看牢固度、反馈计数与元数据，并使用检索调试面板查看召回与过滤明细；还可选择嵌入模型、手动下载模型并重建向量索引。

## 2. 技术栈

- Node.js
- TypeScript
- @deepseek-ai/cordis
- @datacules/agentdb
- @huggingface/transformers
- zod

---

## 3. 目录结构

```text
memory/
├── src/
│   ├── plugin.ts          # DSH 插件入口
│   ├── tools.ts           # memory_* 工具定义
│   ├── memory-store.ts    # 存储和检索逻辑
│   ├── auto-recall.ts     # 自动召回注入（pre-step 监听）
│   ├── prompt.ts          # 每会话注入一次的记忆使用提示词
│   ├── scope.ts           # 记忆作用域（全局 / 项目 / 会话）
│   ├── settings.ts        # 设置文件读写（自动召回开关、模型选择）
│   ├── embedding.ts       # 本地嵌入模型
│   ├── config.ts          # 环境变量与默认路径
│   └── agentdb.ts         # 处理 AgentDB 类型不一致
├── scripts/
│   └── download-model.mjs # 模型手动下载脚本
├── locale/
│   ├── zh.json            # 包描述（中文）
│   └── en.json            # 包描述（英文）
├── docs/
│   └── ROADMAP.md         # 功能规划
├── client.js              # 设置页「记忆」界面
├── cordis.patch.yml       # DSH bundle patch
├── icon.svg               # 插件图标
├── package.json           # 包清单、脚本、dsh.bundle 配置
├── tsconfig.json          # TypeScript 配置（src → dist）
└── README.md
```


---

## 4. 快速开始

### 4.1 前提

- 已安装 Node.js 18+ 与 npm。
- 已安装 DSH，并能运行 `dsh` 命令。
- 嵌入模型不会在后台自动下载：首次使用需在「DSH 设置 → 记忆 → 嵌入模型」中点击「下载模型」（默认 MiniLM 约 113 MB；推荐模型 Qwen3-Embedding 0.6B 约 640 MB），也可提前用脚本下载。

### 4.2 进入项目根目录

项目根目录是包含 `package.json` 的目录。先 `cd` 到你自己机器上的实际路径：

```bash
cd <项目根目录>
```

后续命令都默认在项目根目录执行。

### 4.3 安装依赖、构建、准备模型

```bash
npm install
npm run build            # 编译到 dist/，生成 dist/plugin.js
npm run download-model   # 可选：提前下载默认模型（MiniLM）
# 或提前下载推荐的 Qwen3-Embedding 0.6B：
npm run download-model -- onnx-community/Qwen3-Embedding-0.6B-ONNX
```

也可以不执行下载命令：安装后在「DSH 设置 → 记忆 → 嵌入模型」中选择模型并点击「下载模型」，
下载完成后点击「重建向量索引」，用新模型重新生成已有记忆的向量。

### 4.4 安装为 DSH 插件

本项目本身就是一个 DSH bundle（见 `package.json` 的 `dsh.bundle`），安装时把当前目录加入 profile 即可：

```bash
dsh plugin --profile web add .
```

也可以传绝对路径（注意替换成自己的实际路径）：

```bash
dsh plugin --profile web add "<项目根目录的绝对路径>"
```

安装后重启 `dsh web`。确认安装成功：

- 新会话的工具列表中出现 `memory_add`、`memory_search`、`memory_get`、`memory_update`、`memory_delete`、`memory_list`、`memory_stats`、`memory_feedback`。
- 设置页出现「记忆」入口。
- 可选：执行 `dsh --profile web --dump-config`，确认组合配置中出现 `dsh-lite-memory` 层。

### 4.5 卸载

```bash
dsh plugin --profile web remove dsh-lite-memory
```

> 安装/卸载会写 profile 的 `package.json`。如果 `dsh web` 正在运行，可能偶发「拒绝访问」，重试即可，或先退出 `dsh web` 再操作。

---

## 5. 工具 API

工具由 DSH 直接注册给模型，不需要 MCP。所有工具的参数非法时会返回可读的中文错误。

### 5.1 memory_add

保存一条长期记忆。文本会转成向量，并同时建立关键词索引。写入前会做语义去重：与已有记忆高度相似时不重复写入，直接返回已有记忆。

| 参数 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `text` | string | 是 | 记忆内容，建议一句话描述一个独立事实 |
| `metadata` | object | 否 | 附加元数据，如 `{ "type": "preference", "project": "demo" }` |
| `id` | string | 否 | 自定义 ID，默认自动生成 UUID；重复 ID 会报错，提示改用 `memory_update` |
| `kind` | string | 否 | 记忆类型：`preference` / `fact`（默认）/ `decision` / `event` / `instruction`；不同类型初始牢固度与衰减半衰期不同 |
| `injectMode` | string | 否 | 自动注入策略：`never`（默认，不注入）/ `auto`（按相关性召回）/ `always`（常驻，每轮优先注入） |
| `supersedes` | string | 否 | 被该记忆取代的旧记忆 ID，旧记忆会被标记为已取代 |
| `validUntil` | string \| number | 否 | 失效时间，支持 ISO 时间字符串或毫秒时间戳；省略表示永久有效 |
| `scope` | string | 否 | 作用域：`global` 全局 / `project` 当前项目 / `session` 当前会话；省略时默认 `project`，当前会话没有项目目录时用 `global` |

返回（新增成功，存在相近记忆时附带提示）：

```json
{
  "ok": true,
  "id": "a1b2c3",
  "deduped": false,
  "strength": 100,
  "scope": "project",
  "message": "记忆已添加",
  "similarTo": { "id": "d4e5f6", "text": "用户偏好使用 TypeScript", "score": 0.87 },
  "hint": "存在相似记忆；若属同一事实建议改用 memory_update"
}
```

返回（命中重复，未新增）：

```json
{
  "ok": true,
  "id": "d4e5f6",
  "deduped": true,
  "strength": 100,
  "scope": "project",
  "message": "已存在相同或高度相似的记忆，未重复写入；如需修改请使用 memory_update"
}
```

- 相似度 ≥ `MEMORY_DEDUPE_THRESHOLD`（默认 `0.92`）视为重复，返回已有记忆并合并本次传入的元数据；若本次显式传入 `injectMode`，会同步更新已有记忆的注入策略。
- 相似度介于 `MEMORY_SIMILARITY_HINT_THRESHOLD`（默认 `0.8`）与去重阈值之间时允许写入，并返回 `similarTo` 提示。
- 去重只在同一作用域内进行：项目 A 的“项目使用 pnpm”和项目 B 的同一句话会分别保存，不会合并。

### 5.2 memory_search

按语义检索记忆，默认只返回 3 条以节省上下文。低于相关性阈值的结果不会返回；没有相关记忆时返回空集，并提示模型不要臆造。

| 参数 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `query` | string | 是 | 要回忆的内容或问题 |
| `limit` | number | 否 | 返回条数，默认 3，范围 1~50 |
| `filter` | object | 否 | 按 metadata 中的字段值过滤，如 `{ "type": "preference" }` |
| `minSimilarity` | number | 否 | 最小语义相似度（0~1），低于该值的语义命中不返回；传 0 关闭阈值，默认取 `MEMORY_MIN_SIMILARITY` |
| `minFinalScore` | number | 否 | 综合分下限（0~1），不传则不过滤 |
| `includeSuperseded` | boolean | 否 | 是否包含已被取代的历史记忆，默认 `false` |
| `includeExpired` | boolean | 否 | 是否包含已过有效期的记忆，默认 `false` |
| `scope` | string | 否 | 检索范围：`current`（默认，全局 + 当前项目 + 当前会话）/ `global` 仅全局 / `project` 仅当前项目 / `session` 仅当前会话 |

返回示例：

```json
{
  "found": true,
  "count": 1,
  "results": [
    {
      "id": "a1b2c3",
      "text": "用户偏好使用 TypeScript 进行后端开发",
      "score": 0.676,
      "rankScore": 0.016393,
      "finalScore": 0.9768,
      "strength": 100,
      "metadata": { "type": "preference" },
      "createdAt": "2026-12-05T11:09:26.216Z"
    }
  ]
}
```

未命中任何记忆（或全部低于阈值）时返回：

```json
{
  "found": false,
  "count": 0,
  "results": [],
  "message": "未找到相关记忆，请勿臆造"
}
```

返回字段说明：

| 字段 | 含义 |
|---|---|
| `text` | 预览文本，最多 300 字符；完整内容用 `memory_get` |
| `score` | 余弦相似度 0~1，越大越相关；仅关键词命中时为 `null` |
| `rankScore` | RRF 合并分，仅用于排序参考 |
| `finalScore` | 相关性 + 牢固度的综合分，实际排序依据 |
| `strength` | 本次搜索后刷新过的牢固度（0~100） |
| `kind` | 记忆类型 |
| `helpfulCount` / `unhelpfulCount` | 正 / 负反馈次数 |

补充规则：

- 默认只检索全局、当前项目、当前会话三层，其他项目的记忆不会出现；用 `scope` 可以只看其中一层。
- 已被取代（`superseded_by`）或已过有效期（`valid_until`）的记忆默认不返回；需要查看历史时传 `includeSuperseded` / `includeExpired`。
- 查询中的「今天 / 昨天 / 前天 / 明天 / 后天」会解析成绝对日期（如 `2026年12月5日`、`2026-12-05`）并同时参与向量与关键词召回。
- 整句关键词未命中时，会用中文二元组（如「昨天」「爬山」）做宽松兜底，避免短词被 trigram 索引漏掉。
- 关键词命中的结果不受相似度阈值限制，避免被阈值误杀。
- `filter` 的值按严格相等比较；类型不同时再按字符串比较，因此数字/布尔元数据也能匹配。
- 搜索命中会为对应记忆增加牢固度。
- 结果中的 `scope` / `scopeId` 标明这条记忆属于哪一层（`scopeId` 为项目路径或会话 ID）。

### 5.3 memory_get

按 ID 获取完整内容、元数据、时间信息、类型与牢固度。查看会视为一次复习，提升牢固度。返回值额外包含 `validFrom`、`validUntil`、`supersededBy` 与 `supersededChain`（沿取代关系向前最多 10 跳）。

| 参数 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `id` | string | 是 | 记忆 ID |

不存在时返回 `{ "found": false, "id": "...", "message": "记忆不存在" }`。

### 5.4 memory_update

更新已有记忆。`text` 变化时会重新生成向量与关键词索引；`metadata` 只覆盖传入的字段，其余保留。更新会视为一次复习，提升牢固度。

| 参数 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `id` | string | 是 | 记忆 ID |
| `text` | string | 否 | 新内容，省略则保持原文 |
| `metadata` | object | 否 | 要合并进原元数据的字段 |
| `supersedes` | string | 否 | 要标记为已被本条取代的旧记忆 ID |

返回 `ok`、`id`、`strength`、`updatedAt` 与提示信息；ID 不存在时抛出错误。

### 5.5 memory_delete

按 ID 删除记忆，同时清理向量索引与关键词索引。重复删除返回 `deleted: false`，不会报错。

| 参数 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `id` | string | 是 | 记忆 ID |

### 5.6 memory_list

按更新时间倒序分页浏览记忆，用于盘点。返回精简字段与 200 字预览，完整内容用 `memory_get`。

| 参数 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `limit` | number | 否 | 返回条数，默认 10，范围 1~50 |
| `offset` | number | 否 | 分页偏移，默认 0 |
| `kind` | string | 否 | 按记忆类型过滤 |
| `scope` | string | 否 | `all`（默认）/ `global` / `project` / `session` |

### 5.7 memory_stats

无参数。返回记忆总数、向量数量，以及 `byScope` / `byKind` 分组计数。

### 5.8 memory_feedback

对一条记忆给出显式反馈，用于修正牢固度。

| 参数 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `id` | string | 是 | 记忆 ID |
| `helpful` | number | 是 | `1` 有帮助（+10 牢固度）/ `-1` 没帮助（-10 牢固度）/ `0` 不调整 |

正 / 负反馈次数会写入 `helpful_count` / `unhelpful_count`，并随 `memory_list`、`memory_search`、`memory_get` 返回。

### 5.9 自动召回注入

开启后，插件会监听 `agent/pre-step`：在每次用户发言进入模型前，用这条用户消息检索长期记忆，把命中结果以一条带固定前缀的上下文消息追加到本轮输入。

- **开关位置**：设置 → 记忆 → 「自动召回注入」。切换后立即生效并写入设置文件，无需重启。
- **单条注入策略**：每条记忆可在列表中单独选择：
  - `自动`：参与相关性召回，受冷却限制（存量记忆与旧数据默认）；
  - `常驻`：每轮优先注入，不受冷却限制，仍受字符上限约束；
  - `不注入`：不参与自动召回，但仍可通过 `memory_search` / `memory_get` 访问（新写入默认）。
- **默认值**：关闭；首次运行时的默认值也可用 `MEMORY_AUTO_RECALL` 预置。
- **注入内容**：先注入当前作用域内的 `常驻` 记忆，再用剩余名额（`MEMORY_AUTO_RECALL_TOP_K` 默认 2，减去常驻条数）做相关性召回；总长度不超过 `MEMORY_AUTO_RECALL_MAX_CHARS`（默认 600 字符），并按 ID 去重。
- **冷却去重**：`自动` 记忆在 `MEMORY_AUTO_RECALL_COOLDOWN_MIN` 分钟内（默认 30）不会重复注入到同一个会话；`常驻` 记忆不受冷却限制。
- **模型未就绪时**：只注入 `常驻` 记忆，跳过相关性召回，避免拖慢首轮；就绪后的轮次自动恢复。
- **不影响牢固度**：自动召回属于后台检索，不会像 `memory_search` 那样提升牢固度。
- **异常隔离**：检索或注入失败时直接放行原对话，不会阻塞回复。

### 5.10 记忆作用域

记忆按三层作用域隔离，避免不同项目之间串味：

| 作用域 | 标识来源 | 适用内容 | 默认可见范围 |
|---|---|---|---|
| `global` | 无 | 跨项目的用户偏好 | 所有项目、所有会话 |
| `project` | 会话创建时的工作目录 `agent.session.header.cwd` | 当前项目的约定、架构决策 | 同一项目下的所有会话 |
| `session` | 会话 ID `agent.session.id` | 临时信息 | 仅当前会话 |

- **默认写入**：`memory_add` 省略 `scope` 且当前会话有项目目录时写 `project`，否则写 `global`；`session` 需要显式指定。
- **默认检索**：`memory_search` 和自动召回默认检索「全局 + 当前项目 + 当前会话」，通过 `scope` 参数可只看某一层。
- **去重范围**：语义去重只在同一作用域内进行。
- **管理界面**：新增记忆时可选择「项目 / 全局」；存在项目记忆时默认最近使用的项目，否则默认全局。项目从已有项目作用域中选择。列表会显示作用域标记，并可逐条切换「自动 / 常驻 / 不注入」。
- **旧数据兼容**：升级前已存在的记忆自动视为 `global`，行为不变；新增 `scope` / `scope_id` 两列由 `migrateSchema()` 幂等补齐。
- **取不到标识时**：会话没有工作目录（例如纯聊天）时项目作用域不可用，写入与检索自动退化为全局。

### 5.11 每会话使用提示词

插件监听 DSH 的 `agent/created` 事件，在会话开始时通过 `agent.inject()` 注入一条 user 角色上下文，内容为记忆工具的使用说明


注入时机与生命周期：

| 会话来源 | 是否注入 | 说明 |
|---|---|---|
| `startup` 新会话 | 是 | 每个新会话注入一次 |
| `clear` 清空上下文 | 是 | 历史被清空，需要重新说明 |
| `compact` 压缩上下文 | 是 | 压缩后重新说明，避免说明被摘要丢弃 |
| `resume` 恢复会话 | 否 | 历史中已有注入记录，不重复 |

- 注入内容随会话保存，只出现一次，不会每轮重复占用上下文。
- 提示词由插件生命周期管理：禁用或卸载插件后，新会话不再注入；已存在的会话保留历史中的旧说明。
- 注入失败只记录日志，不影响会话创建和正常对话。

---

## 6. 配置

环境变量在插件启动时读取，修改后需要重启 `dsh web`。自动召回开关例外：它在设置页保存后会写入设置文件并立即生效，之后以设置文件为准。

| 变量 | 默认值 | 说明 |
|---|---|---|
| `MEMORY_DB_PATH` | `~/.dsh-lite-memory/memory.agentdb` | 数据库文件路径，支持 `:memory:` |
| `MEMORY_MODEL_CACHE` | `~/.dsh-lite-memory/models` | 模型缓存目录 |
| `MEMORY_MODEL_ID` | `Xenova/paraphrase-multilingual-MiniLM-L12-v2` | 嵌入模型 ID |
| `MEMORY_EMBED_DIM` | `384` | 嵌入维度，必须与模型输出一致 |
| `MEMORY_MODEL_HOST` | `https://hf-mirror.com` | 模型下载镜像；预下载脚本同时兼容 `HF_ENDPOINT` |
| `MEMORY_STRENGTH_HALF_LIFE_DAYS` | `30` | 牢固度半衰期（天），多久不复习降为一半 |
| `MEMORY_STRENGTH_WEIGHT` | `0.3` | 牢固度在搜索排序中的权重（0~1），其余给相关性 |
| `MEMORY_DEDUPE_THRESHOLD` | `0.92` | 写入去重阈值（余弦相似度 0~1），达到即不新增；设为 0 关闭去重 |
| `MEMORY_SIMILARITY_HINT_THRESHOLD` | `0.8` | 相似提示阈值（0~1），介于该值与去重阈值之间时允许写入但提示相似记忆；设为 0 关闭 |
| `MEMORY_MIN_SIMILARITY` | `0.35` | 检索相关性阈值（余弦相似度 0~1），低于该值的语义命中不返回；设为 0 关闭阈值 |
| `MEMORY_AUTO_RECALL` | `0` | 自动召回的初始开关（`1/true/yes/on` 为开）；设置页保存过开关后以后者为准 |
| `MEMORY_AUTO_RECALL_TOP_K` | `2` | 自动召回每轮最多注入的记忆条数（1~10） |
| `MEMORY_AUTO_RECALL_MAX_CHARS` | `600` | 自动召回注入文本的总字符上限（含固定前缀，100~4000） |
| `MEMORY_AUTO_RECALL_COOLDOWN_MIN` | `30` | 同一记忆的注入冷却时间（分钟，0~1440）；0 表示不限制 |
| `MEMORY_SETTINGS_PATH` | `~/.dsh-lite-memory/settings.json` | 设置文件路径（自动召回开关等） |

路径规则：

- 支持 `~`、`~/`、`~\`，会展开到当前用户主目录。
- 相对路径按 DSH 进程启动时的工作目录解析，不是按项目目录解析。
- 父目录不存在时会自动创建。

默认数据位置：

| 内容 | 默认路径 | Windows 实际位置 |
|---|---|---|
| 数据库 | `~/.dsh-lite-memory/memory.agentdb` | `%USERPROFILE%\.dsh-lite-memory\memory.agentdb` |
| 模型缓存 | `~/.dsh-lite-memory/models` | `%USERPROFILE%\.dsh-lite-memory\models` |
| 设置文件 | `~/.dsh-lite-memory/settings.json` | `%USERPROFILE%\.dsh-lite-memory\settings.json` |

数据库、模型缓存与设置文件统一放在 `.dsh-lite-memory` 下。

---

## 7. 存储与检索细节

### 7.1 存了哪些表和数据

- `memories` 表：`id`、`text`、`metadata`（JSON 字符串）、`created_at`、`updated_at`、`strength`、`last_reviewed_at`、`scope`、`scope_id`、`superseded_by`、`kind`、`valid_from`、`valid_until`、`helpful_count`、`unhelpful_count`、`inject_mode`。
- `memories_fts` 表：FTS5 trigram 关键词索引，只索引 `id` 和 `text`。
- 三个触发器：`memories_fts_ai`、`memories_fts_ad`、`memories_fts_au`，在增删改时自动更新关键词索引。
- 向量集合 `memories_vec`：维度由 `MEMORY_EMBED_DIM` 决定。
- 兼容旧数据库：旧库缺少 `strength` / `last_reviewed_at` 列时会自动补上，并用 `updated_at` 作为复习时间。

### 7.2 牢固度规则

- 新记忆的初始牢固度与半衰期由类型决定：

| 类型 | 初始牢固度 | 半衰期（天） |
|---|---|---|
| `preference` 偏好 | 100 | 120 |
| `fact` 事实（默认） | 100 | 30（沿用 `MEMORY_STRENGTH_HALF_LIFE_DAYS`） |
| `decision` 决策 | 100 | 90 |
| `event` 事件 | 60 | 7 |
| `instruction` 指令 | 100 | 60 |

- 随着时间按指数衰减：每过一个半衰期减半。
- 搜索命中 +10，`memory_get` +10，`memory_update` +20，正反馈 +10，负反馈 -10，封顶 100。
- 搜索综合分：`相关性 × (1 - w) + 牢固度 / 100 × w`，其中 `w` 为牢固度权重，默认 `0.3`，可通过 `MEMORY_STRENGTH_WEIGHT` 调整。
- 牢固度只在相关性接近时影响顺序，不会让无关记忆排到前面。
- 已被 `superseded_by` 标记或被 `valid_until` 判定过期的记忆默认不参与召回，避免旧结论持续干扰。

### 7.3 类型与有效性

- `kind` 为旧数据默认补 `fact`，衰减行为与升级前一致。
- `valid_from` 默认为创建时间；`valid_until` 为空表示永久有效。
- 取代关系通过 `superseded_by` 表达：`memory_add` / `memory_update` 的 `supersedes` 参数会把旧记忆标记为已取代。
- `memory_get` 返回的 `supersededChain` 会沿取代方向最多追溯 10 跳。
- `inject_mode` 记录自动注入策略：`auto` / `always` / `never`；旧数据默认 `auto`，新写入默认 `never`（不注入）。

### 7.4 关键词检索

- AgentDB 内置 FTS 使用 unicode61 分词，无法切分中文，因此项目自建 `trigram` 索引。
- 中文 ≥3 字可按子串命中。
- 1~2 字或查询含 FTS5 特殊语法时，会自动改用 `LIKE` 查询。
- 启动时会把还没进入新索引表的旧记忆补进去。
- trigram 索引体积约为原文的 2~3 倍；旧版内置索引表 `_adb_fts_memory_fts` 已不再使用，保留在库中不影响功能。

---



## 8. 注意事项与常见问题

1. **换模型必须同步维度**：`MEMORY_MODEL_ID` 与 `MEMORY_EMBED_DIM` 要匹配。例如 `paraphrase-multilingual-MiniLM-L12-v2` 是 384 维，`bge-small-zh-v1.5` 是 512 维。已有数据库的向量集合维度固定，换维度需要换新的 `.agentdb` 文件。

2. **不要直接依赖 AgentDB 的类型声明**：`@datacules/agentdb` 自带的 `index.d.ts` 声明类名为 `AgentDB`，但运行时实际导出 `AgentDb`；`upsertWithText` 的签名也与类型声明不一致。项目已在 [src/agentdb.ts](src/agentdb.ts) 中处理这一差异，升级该依赖时需要重新核对。

3. **相似度的含义**：AgentDB 原生 `search()` 返回的 `score` 是余弦距离（0 表示完全相同），本项目会先转换成相似度再返回。

4. **并发写入**：底层是 SQLite，单文件同一时间只允许一个写者。多个 DSH 实例或管理界面同时写同一个库可能冲突，建议按 agent/项目拆分数据库，或保持单实例。

5. **首次加载较慢**：模型首次加载需要读取并初始化 ONNX 运行时；预下载模型后通常 1 秒内完成，未预下载时会尝试联网下载，可能较慢。

6. **npm 安装 sharp 失败**：如果因证书问题下载失败，先在当前终端设置系统证书再重试：

   PowerShell：

   ```powershell
   $env:NODE_OPTIONS = "--use-system-ca"
   npm install
   ```

   bash：

   ```bash
   export NODE_OPTIONS=--use-system-ca
   npm install
   ```

7. **返回内容会占用上下文**：`memory_search` 默认只返回 3 条，每条最多 300 字，避免一次返回太多内容；需要完整内容时再调用 `memory_get`。

8. **记忆管理**：支持按类型衰减、手动设置失效时间与取代旧记忆，但暂未提供自动 GC 与容量上限；长期使用建议在设置 → 记忆中定期清理。

9. **管理界面与插件共用数据库**：界面接口和 `memory_*` 工具读取的是同一个 `MEMORY_DB_PATH`。排查数据不一致时，先确认 DSH 进程启动时的环境变量。

10. **隐私**：记忆和模型缓存在本机；管理接口只有已登录页面能访问。不要把密钥、证件号等敏感信息写入记忆。

---

## 9. 许可证

MIT
