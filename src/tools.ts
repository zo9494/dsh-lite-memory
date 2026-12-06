import { z } from 'zod';

import type { MemoryStore } from './memory-store.js';
import {
  defaultWriteScope,
  retrievalScopes,
  type MemoryScope,
  type RuntimeScope,
  type ScopeKey,
} from './scope.js';

export interface MemoryTool {
  readonly name: string;
  readonly title: string;
  readonly description: string;
  /** 工具参数定义（zod） */
  readonly inputShape: z.ZodRawShape;
  /**
   * 执行工具并返回规范化 JSON 结果；参数非法时抛出 Error。
   * runtime 提供当前会话的项目/会话标识，用于解析作用域。
   */
  execute(store: MemoryStore, args: unknown, runtime?: RuntimeScope): Promise<unknown>;
}

const metadataSchema = z.record(z.string(), z.unknown());
const scopeSchema = z.enum(['global', 'project', 'session']);
const searchScopeSchema = z.enum(['current', 'global', 'project', 'session']);
const kindSchema = z.enum(['preference', 'fact', 'decision', 'event', 'instruction']);

const addInput = z.object({
  text: z.string().min(1).describe('记忆内容，建议一句话表述一个独立事实'),
  metadata: metadataSchema
    .optional()
    .describe('可选元数据，例如 { "type": "preference", "project": "demo" }'),
  id: z.string().min(1).optional().describe('可选自定义 ID，默认自动生成 UUID'),
  kind: kindSchema
    .optional()
    .describe(
      '记忆类型，默认 fact。preference 偏好（衰减最慢）/ fact 事实 / decision 决策 / event 事件（衰减最快）/ instruction 指令',
    ),
  injectMode: z
    .enum(['always', 'auto', 'never'])
    .optional()
    .describe(
      '自动注入策略，默认 never（不注入）：always 常驻（每轮优先注入）/ auto 按相关性召回 / never 不参与自动召回',
    ),
  supersedes: z
    .string()
    .min(1)
    .optional()
    .describe('可选：该记忆取代的旧记忆 ID，旧记忆会被标记为已取代'),
  validUntil: z
    .union([z.string(), z.number()])
    .optional()
    .describe('可选失效时间：ISO 时间字符串或毫秒时间戳；默认永久有效'),
  scope: scopeSchema
    .optional()
    .describe(
      '记忆作用域：global 全局（跨项目）/ project 当前项目 / session 当前会话。默认 project（当前会话没有项目目录时用 global）',
    ),
});

const searchInput = z.object({
  query: z.string().min(1).describe('要回忆的内容或问题'),
  limit: z
    .number()
    .int()
    .min(1)
    .max(50)
    .optional()
    .describe('返回条数，默认 3'),
  scope: searchScopeSchema
    .optional()
    .describe(
      '检索范围：current 默认（全局 + 当前项目 + 当前会话）/ global 仅全局 / project 仅当前项目 / session 仅当前会话',
    ),
  filter: metadataSchema
    .optional()
    .describe('按元数据等值过滤，例如 { "type": "preference" }'),
  minSimilarity: z
    .number()
    .min(0)
    .max(1)
    .optional()
    .describe('最小语义相似度（0~1），低于该值的向量命中不返回；传 0 关闭阈值，默认取配置值'),
  minFinalScore: z
    .number()
    .min(0)
    .max(1)
    .optional()
    .describe('综合分下限（0~1），低于该值的结果不返回；不传则不过滤'),
  includeSuperseded: z
    .boolean()
    .optional()
    .describe('是否包含已被取代的历史记忆，默认 false；查历史时使用'),
  includeExpired: z
    .boolean()
    .optional()
    .describe('是否包含已过有效期的记忆，默认 false'),
});

const getInput = z.object({
  id: z.string().min(1).describe('记忆 ID'),
});

const updateInput = z.object({
  id: z.string().min(1).describe('记忆 ID'),
  text: z.string().min(1).optional().describe('新的记忆内容，留空则保持原文'),
  metadata: metadataSchema.optional().describe('要合并进原元数据的字段'),
  supersedes: z
    .string()
    .min(1)
    .optional()
    .describe('可选：该记忆取代的旧记忆 ID，旧记忆会被标记为已取代'),
});

const deleteInput = z.object({
  id: z.string().min(1).describe('记忆 ID'),
});

const listInput = z.object({
  limit: z.number().int().min(1).max(50).optional().describe('返回条数，默认 10'),
  offset: z.number().int().min(0).optional().describe('分页偏移，默认 0'),
  kind: kindSchema.optional().describe('按记忆类型过滤'),
  scope: z
    .enum(['all', 'global', 'project', 'session'])
    .optional()
    .describe('按作用域过滤：all（默认）/ global / project / session'),
});

const statsInput = z.object({});

const feedbackInput = z.object({
  id: z.string().min(1).describe('记忆 ID'),
  helpful: z
    .number()
    .int()
    .min(-1)
    .max(1)
    .describe('反馈：1 有帮助（提升牢固度）/ -1 没帮助（降低牢固度）/ 0 取消本次反馈'),
});

/** 统一的参数校验入口，把 zod 错误转成可读的中文提示 */
function parseArgs<T>(schema: z.ZodType<T>, args: unknown): T {
  const result = schema.safeParse(args ?? {});
  if (result.success) return result.data;
  const detail = result.error.issues
    .map((issue) => `${issue.path.join('.') || 'arguments'}: ${issue.message}`)
    .join('; ');
  throw new Error(`参数校验失败：${detail}`);
}

/** 解析写入作用域；未显式指定时按当前环境选择 project / global */
function resolveWriteScope(explicit: MemoryScope | undefined, runtime: RuntimeScope): ScopeKey {
  if (!explicit) return defaultWriteScope(runtime);
  if (explicit === 'global') return { scope: 'global', scopeId: '' };
  if (explicit === 'project') {
    if (!runtime.projectId) {
      throw new Error('当前会话没有项目目录，无法使用 project 作用域；请改用 global');
    }
    return { scope: 'project', scopeId: runtime.projectId };
  }
  if (!runtime.sessionId) {
    throw new Error('无法获取当前会话标识，无法使用 session 作用域；请改用 global');
  }
  return { scope: 'session', scopeId: runtime.sessionId };
}

/** 解析检索范围；默认取当前上下文的全局 + 项目 + 会话 */
function resolveSearchScopes(
  explicit: z.infer<typeof searchScopeSchema> | undefined,
  runtime: RuntimeScope,
): ScopeKey[] {
  switch (explicit) {
    case 'global':
      return [{ scope: 'global', scopeId: '' }];
    case 'project':
      if (!runtime.projectId) throw new Error('当前会话没有项目目录，无法按 project 检索');
      return [{ scope: 'project', scopeId: runtime.projectId }];
    case 'session':
      if (!runtime.sessionId) throw new Error('无法获取当前会话标识，无法按 session 检索');
      return [{ scope: 'session', scopeId: runtime.sessionId }];
    default:
      return retrievalScopes(runtime);
  }
}

/** 列表工具的输出预览长度：只用于盘点，完整内容走 memory_get */
const TOOL_PREVIEW_LENGTH = 200;

function preview(text: string, max = TOOL_PREVIEW_LENGTH): string {
  return text.length <= max ? text : `${text.slice(0, max)}…`;
}

/** 解析列表工具的作用域过滤；all 或未指定表示不过滤 */
function resolveListScopes(
  explicit: 'all' | 'global' | 'project' | 'session' | undefined,
  runtime: RuntimeScope,
): ScopeKey[] | undefined {
  if (!explicit || explicit === 'all') return undefined;
  if (explicit === 'global') return [{ scope: 'global', scopeId: '' }];
  if (explicit === 'project') {
    if (!runtime.projectId) throw new Error('当前会话没有项目目录，无法按 project 过滤');
    return [{ scope: 'project', scopeId: runtime.projectId }];
  }
  if (!runtime.sessionId) throw new Error('无法获取当前会话标识，无法按 session 过滤');
  return [{ scope: 'session', scopeId: runtime.sessionId }];
}

/**
 * DSH 插件工具定义：每个工具只负责「校验参数 + 调 MemoryStore + 返回 JSON 结果」。
 */
export const memoryTools: readonly MemoryTool[] = [
  {
    name: 'memory_add',
    title: '添加记忆',
    description:
      '保存一条需要长期保留的记忆（用户偏好、事实、约定、事件等）。文本会在本地向量化并建立关键词索引，供 memory_search 召回。写入前会在同一作用域内做语义去重：与已有记忆高度相似时不重复写入，返回已有记忆（deduped=true）；相似但未达去重阈值时允许写入，并返回 similarTo 提示，若属同一事实应改用 memory_update。可用 kind 指定记忆类型（不同类型衰减速度不同）；用 injectMode 指定自动注入策略（默认 never 不注入，always 常驻每轮注入，auto 按相关性召回）；用 validUntil 设置失效时间；用 supersedes 标记被取代的旧记忆。作用域：global 跨项目长期有效；project 仅当前项目（默认）；session 仅当前会话。',
    inputShape: addInput.shape,
    async execute(store, args, runtime = {}) {
      const { text, metadata, id, supersedes, kind, injectMode, validUntil, scope } = parseArgs(
        addInput,
        args,
      );
      const target = resolveWriteScope(scope, runtime);
      const result = await store.add({
        text,
        metadata,
        id,
        supersedes,
        kind,
        injectMode,
        validUntil,
        ...target,
      });
      const { memory } = result;

      if (result.deduped) {
        return {
          ok: true,
          id: memory.id,
          deduped: true,
          strength: memory.strength,
          kind: memory.kind,
          injectMode: memory.injectMode,
          scope: memory.scope,
          scopeId: memory.scopeId,
          message: '已存在相同或高度相似的记忆，未重复写入；如需修改请使用 memory_update',
        };
      }

      return {
        ok: true,
        id: memory.id,
        deduped: false,
        strength: memory.strength,
        kind: memory.kind,
        injectMode: memory.injectMode,
        scope: memory.scope,
        scopeId: memory.scopeId,
        ...(memory.validUntil !== null
          ? { validUntil: new Date(memory.validUntil).toISOString() }
          : {}),
        message: '记忆已添加',
        ...(supersedes ? { supersedes } : {}),
        ...(result.similarTo
          ? { similarTo: result.similarTo, hint: '存在相似记忆；若属同一事实建议改用 memory_update' }
          : {}),
      };
    },
  },
  {
    name: 'memory_search',
    title: '搜索记忆',
    description:
      '按语义检索相关记忆，默认只返回 3 条以节省上下文。默认检索范围是「全局 + 当前项目 + 当前会话」，不会返回其他项目的记忆；可用 scope 指定只看某一层。查询中的「今天/昨天/前天/明天/后天」等相对时间会自动解析成绝对日期参与召回。排序同时考虑语义相关性与记忆牢固度（经常被提及、较新的记忆更靠前）。低于相关性阈值的结果会被过滤；已被取代或已过期的记忆默认不返回，可用 includeSuperseded / includeExpired 查看历史。未找到相关记忆时返回空集（found=false），此时不要臆造记忆内容。结果包含预览文本、相似度、牢固度、类型与作用域，完整内容请用 memory_get 获取。',
    inputShape: searchInput.shape,
    async execute(store, args, runtime = {}) {
      const {
        query,
        limit,
        filter,
        minSimilarity,
        minFinalScore,
        includeSuperseded,
        includeExpired,
        scope,
      } = parseArgs(searchInput, args);
      const results = await store.search(query, {
        limit,
        filter,
        minSimilarity,
        minFinalScore,
        includeSuperseded,
        includeExpired,
        scopes: resolveSearchScopes(scope, runtime),
      });
      return {
        found: results.length > 0,
        count: results.length,
        results,
        ...(results.length === 0 ? { message: '未找到相关记忆，请勿臆造' } : {}),
      };
    },
  },
  {
    name: 'memory_get',
    title: '获取记忆详情',
    description:
      '按 ID 获取一条记忆的完整内容、元数据、时间信息、类型与牢固度（0~100），并返回取代链（若该记忆已被更新的事实取代）。查看会视为一次复习，提升牢固度。',
    inputShape: getInput.shape,
    async execute(store, args) {
      const { id } = parseArgs(getInput, args);
      const record = store.get(id, true);
      if (!record) return { found: false, id, message: '记忆不存在' };
      const chain = store.supersedeChain(id);
      return {
        found: true,
        memory: {
          ...record,
          createdAt: new Date(record.createdAt).toISOString(),
          updatedAt: new Date(record.updatedAt).toISOString(),
          lastReviewedAt: new Date(record.lastReviewedAt).toISOString(),
          validFrom: new Date(record.validFrom).toISOString(),
          validUntil: record.validUntil === null ? null : new Date(record.validUntil).toISOString(),
          supersededChain: chain,
        },
      };
    },
  },
  {
    name: 'memory_update',
    title: '更新记忆',
    description:
      '更新已有记忆的文本或元数据。文本变化时会重新生成向量与关键词索引；metadata 会与原有字段浅合并。传入 supersedes 可把另一条旧记忆标记为已被本条取代。更新会视为一次复习，提升牢固度。',
    inputShape: updateInput.shape,
    async execute(store, args) {
      const { id, text, metadata, supersedes } = parseArgs(updateInput, args);
      const record = await store.update({ id, text, metadata, supersedes });
      return {
        ok: true,
        id: record.id,
        strength: record.strength,
        updatedAt: new Date(record.updatedAt).toISOString(),
        message: '记忆已更新',
        ...(supersedes ? { supersedes } : {}),
      };
    },
  },
  {
    name: 'memory_delete',
    title: '删除记忆',
    description: '按 ID 删除一条记忆，同时清理向量索引与关键词索引。',
    inputShape: deleteInput.shape,
    async execute(store, args) {
      const { id } = parseArgs(deleteInput, args);
      const deleted = store.delete(id);
      return {
        ok: true,
        id,
        deleted,
        message: deleted ? '记忆已删除' : '记忆不存在，未执行删除',
      };
    },
  },
  {
    name: 'memory_list',
    title: '列出记忆',
    description:
      '按更新时间倒序分页浏览记忆，可按类型或作用域过滤，用于盘点已有记忆。返回精简字段与 200 字预览，完整内容请用 memory_get。默认返回 10 条，最多 50 条。',
    inputShape: listInput.shape,
    async execute(store, args, runtime = {}) {
      const { limit, offset, kind, scope } = parseArgs(listInput, args);
      const result = store.list({
        limit: limit ?? 10,
        offset,
        kind,
        scopes: resolveListScopes(scope, runtime),
      });
      return {
        total: result.total,
        offset: result.offset,
        limit: result.limit,
        count: result.memories.length,
        memories: result.memories.map((memory) => ({
          ...memory,
          text: preview(memory.text),
        })),
      };
    },
  },
  {
    name: 'memory_stats',
    title: '记忆统计',
    description: '查看记忆总数、向量数量，以及按作用域和类型分组的计数。',
    inputShape: statsInput.shape,
    async execute(store) {
      return store.stats();
    },
  },
  {
    name: 'memory_feedback',
    title: '记忆反馈',
    description:
      '对一条记忆给出显式反馈：helpful=1 表示有用（提升牢固度），-1 表示没用（降低牢固度），0 不调整。反馈次数可帮助后续判断记忆质量。',
    inputShape: feedbackInput.shape,
    async execute(store, args) {
      const { id, helpful } = parseArgs(feedbackInput, args);
      const record = store.feedback(id, helpful as -1 | 0 | 1);
      return {
        ok: true,
        id,
        helpful,
        strength: record.strength,
        helpfulCount: record.helpfulCount,
        unhelpfulCount: record.unhelpfulCount,
        message:
          helpful > 0 ? '已记录为有帮助' : helpful < 0 ? '已记录为没帮助' : '未做调整',
      };
    },
  },
];

/** DSH 工具 JSON Schema 允许保留的关键字（与 @deepseek-ai/dsh-tools 的强制子集对齐） */
const KEPT_SCHEMA_KEYS = new Set([
  'type',
  'properties',
  'required',
  'additionalProperties',
  'items',
  'enum',
  'const',
  'oneOf',
  'description',
  'title',
  'default',
  'examples',
]);

/** 递归剔除 DSH 子集不支持的校验关键字（如 minLength、minimum、propertyNames） */
function sanitizeSchema(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(sanitizeSchema);
  if (typeof node !== 'object' || node === null) return node;

  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(node)) {
    if (!KEPT_SCHEMA_KEYS.has(key)) continue;
    if (key === 'properties' && typeof value === 'object' && value !== null) {
      result[key] = Object.fromEntries(
        Object.entries(value).map(([name, child]) => [name, sanitizeSchema(child)]),
      );
    } else if (key === 'items' || key === 'oneOf') {
      result[key] = sanitizeSchema(value);
    } else if (key === 'additionalProperties') {
      // DSH 子集只接受布尔值；z.record 生成的 schema 形式统一按开放对象处理
      if (typeof value === 'boolean') result[key] = value;
      else if (typeof value === 'object' && value !== null) result[key] = true;
    } else {
      result[key] = value;
    }
  }
  return result;
}

/**
 * 把 zod 参数定义转换成模型可见的 JSON Schema。
 * 参数校验仍由 zod 负责，这里只保留 DSH 与模型 API 都能接受的描述性子集。
 */
export function toInputJsonSchema(shape: z.ZodRawShape): Record<string, unknown> {
  return sanitizeSchema(z.toJSONSchema(z.object(shape), { io: 'input' })) as Record<string, unknown>;
}
