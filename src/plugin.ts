/**
 * DSH（DeepSeek Harness）插件入口。
 *
 * 安装（bundle 型插件，清单见 package.json 的 dsh.bundle）：
 *   npm install && npm run build
 *   dsh plugin --profile web add <本项目路径>
 * 安装后重启 `dsh web`，memory_* 工具会直接注册进 DSH 的 tools 服务。
 */
import type { Context } from '@deepseek-ai/cordis';

import { installAutoRecall } from './auto-recall.js';
import { downloadModel, getModelStatus, resetEmbedder, startModelLoad } from './embedding.js';
import { MemoryStore } from './memory-store.js';
import { findModel, MODELS } from './models.js';
import { installSessionPrompt } from './prompt.js';
import { resolveRuntimeScope } from './scope.js';
import { getSettings, updateSettings } from './settings.js';
import { memoryTools, toInputJsonSchema } from './tools.js';

/**
 * DSH 注入的服务。@deepseek-ai/dsh-tools 等类型包未随公共 npm 发布对应版本，
 * 因此这里只声明实际用到的成员，生命周期与注入语义交给 cordis 的 Context。
 */
interface DshServices {
  tools: { register(definition: DshToolDefinition): () => void };
  connection: { fetch: { register(route: DshFetchRoute): () => Promise<void> } };
}

interface DshToolDefinition {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
  output: {
    schema: Record<string, unknown>;
    render(args: unknown, value: unknown): Array<{ type: 'text'; text: string }>;
  };
  execute(args: unknown, exec: DshToolExec): Promise<unknown>;
}

/** 工具运行时上下文：agent loop 会注入 agent（内含 session），类型包未发布故只声明所需部分 */
interface DshToolExec {
  signal: AbortSignal;
  agent?: unknown;
}

interface DshFetchRoute {
  path: string;
  methods: ReadonlyArray<'GET' | 'HEAD' | 'POST'>;
  requestBody: 'buffered' | 'streaming';
  fetch(request: Request): Promise<Response>;
}

/** 管理界面与插件共用同一个数据库 */
const API_PATH = '/api/dsh-lite-memory';
const MAX_LIST_LIMIT = 200;

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function positiveInt(raw: string | null, fallback: number, max: number): number {
  const value = Number(raw);
  if (!Number.isFinite(value) || value <= 0) return fallback;
  return Math.min(Math.floor(value), max);
}

/** 解析界面提交的 metadata；非对象直接报错，避免写入脏数据 */
function parseMetadata(value: unknown): Record<string, unknown> | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'object' || Array.isArray(value)) throw new Error('metadata 必须是 JSON 对象');
  return value as Record<string, unknown>;
}

type InjectMode = 'auto' | 'always' | 'never';

/** 解析注入策略：空值返回 undefined，非法值直接报错 */
function parseInjectMode(value: unknown): InjectMode | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  if (value === 'auto' || value === 'always' || value === 'never') return value;
  throw new Error('injectMode 必须是 auto / always / never');
}

type StoreScope = 'global' | 'project';

/** 重建向量的后台任务状态，供设置页轮询 */
interface ReindexState {
  state: 'idle' | 'running' | 'done' | 'error';
  total: number;
  done: number;
  error: string;
}

let reindexState: ReindexState = { state: 'idle', total: 0, done: 0, error: '' };

/** 管理界面只支持全局 / 项目两种作用域 */
function parseStoreScope(value: unknown): StoreScope | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  if (value === 'global' || value === 'project') return value;
  throw new Error('scope 必须是 global 或 project');
}

/** 可选模型清单：转成界面需要的字段 */
function modelList(): Array<Record<string, unknown>> {
  return MODELS.map((model) => ({
    id: model.id,
    label: model.label,
    dim: model.dim,
    pooling: model.pooling,
    approxSizeMB: model.approxSizeMB,
    recommended: model.recommended,
    note: model.note,
  }));
}

/**
 * 设置页的记忆管理接口。
 * GET  ?action=list|search|debug-search|get|stats|model|settings|state
 * POST { action: 'add'|'update'|'delete'|'update-settings'|'download-model'|'reload-model'|'reindex', ... }
 */
async function handleApi(request: Request): Promise<Response> {
  try {
    if (request.method === 'GET') {
      const url = new URL(request.url);
      const action = url.searchParams.get('action') ?? 'list';

      // 设置与模型状态不需要数据库，放在 store 懒加载之前
      if (action === 'settings') return json(getSettings());
      // 一次性返回设置与模型状态，避免设置页两次请求相互独立失败
      if (action === 'state') {
        return json({
          settings: getSettings(),
          model: { ...getModelStatus(), models: modelList(), reindex: reindexState },
        });
      }
      if (action === 'model') {
        return json({ ...getModelStatus(), models: modelList(), reindex: reindexState });
      }
      const store = getStore();

      if (action === 'stats') return json(store.stats());
      if (action === 'projects') return json({ projects: store.listProjects() });
      if (action === 'search') {
        const results = await store.search(url.searchParams.get('q') ?? '', {
          limit: positiveInt(url.searchParams.get('limit'), 20, 50),
        });
        return json({ results });
      }
      if (action === 'debug-search') {
        const debug = await store.debugSearch(url.searchParams.get('q') ?? '', {
          limit: positiveInt(url.searchParams.get('limit'), 20, 50),
        });
        return json(debug);
      }
      if (action === 'get') {
        const memory = store.get(url.searchParams.get('id') ?? '');
        return json(memory ? { found: true, memory } : { found: false });
      }

      return json(
        store.list({
          limit: positiveInt(url.searchParams.get('limit'), 20, MAX_LIST_LIMIT),
          offset: Math.max(Number(url.searchParams.get('offset')) || 0, 0),
          kind: url.searchParams.get('kind') || undefined,
        }),
      );
    }

    if (request.method !== 'POST') return json({ error: 'method not allowed' }, 405);

    const body = (await request.json()) as {
      action?: string;
      id?: string;
      text?: string;
      metadata?: unknown;
      injectMode?: unknown;
      scope?: unknown;
      scopeId?: unknown;
      autoRecall?: unknown;
      modelId?: unknown;
    };
    const store = getStore();

    switch (body.action) {
      case 'add': {
        const result = await store.add({
          text: body.text ?? '',
          metadata: parseMetadata(body.metadata),
          injectMode: parseInjectMode(body.injectMode),
          scope: parseStoreScope(body.scope),
          scopeId: typeof body.scopeId === 'string' ? body.scopeId.trim() : undefined,
        });
        return json({
          ok: true,
          memory: result.memory,
          deduped: result.deduped,
          similarTo: result.similarTo,
        });
      }
      case 'update': {
        if (!body.id) throw new Error('缺少 id');
        const memory = await store.update({
          id: body.id,
          text: body.text,
          metadata: parseMetadata(body.metadata),
        });
        return json({ ok: true, memory });
      }
      case 'delete': {
        if (!body.id) throw new Error('缺少 id');
        return json({ ok: true, deleted: store.delete(body.id) });
      }
      case 'set-inject': {
        if (!body.id) throw new Error('缺少 id');
        const mode = parseInjectMode(body.injectMode);
        if (!mode) throw new Error('缺少 injectMode');
        return json({ ok: true, memory: store.setInjectMode(body.id, mode) });
      }
      case 'update-settings': {
        const patch: { autoRecall?: boolean; modelId?: string } = {};
        if (body.autoRecall !== undefined) {
          if (typeof body.autoRecall !== 'boolean') throw new Error('autoRecall 必须是布尔值');
          patch.autoRecall = body.autoRecall;
        }
        let modelChanged = false;
        if (body.modelId !== undefined) {
          const model = findModel(typeof body.modelId === 'string' ? body.modelId : undefined);
          if (!model) throw new Error('未知的嵌入模型');
          modelChanged = model.id !== getSettings().modelId;
          patch.modelId = model.id;
        }
        if (Object.keys(patch).length === 0) throw new Error('没有可更新的设置');

        const settings = updateSettings(patch);
        // 切换模型后释放旧模型，并按新模型的新维度重建存储；向量需用户触发重建
        if (modelChanged) {
          resetEmbedder();
          resetStore();
          reindexState = { state: 'idle', total: 0, done: 0, error: '' };
        }
        return json({ ok: true, settings, modelChanged });
      }
      case 'download-model': {
        // 仅由用户点击触发：允许联网下载缺失文件，完成后直接加载
        void downloadModel().catch(() => {});
        return json({ ok: true, status: getModelStatus() });
      }
      case 'reload-model': {
        // 仅从本地重新加载，绝不联网下载
        resetEmbedder();
        void startModelLoad().catch(() => {});
        return json({ ok: true, status: getModelStatus() });
      }
      case 'reindex': {
        if (reindexState.state === 'running') return json({ ok: true, reindex: reindexState });
        reindexState = { state: 'running', total: 0, done: 0, error: '' };
        let target: MemoryStore;
        try {
          target = getStore();
        } catch (error) {
          reindexState = { state: 'error', total: 0, done: 0, error: errorMessage(error) };
          return json({ ok: false, error: reindexState.error, reindex: reindexState }, 400);
        }
        void target
          .reindexAll((done, total) => {
            reindexState = { ...reindexState, done, total };
          })
          .then(({ total, done }) => {
            reindexState = { state: 'done', total, done, error: '' };
          })
          .catch((error) => {
            reindexState = { ...reindexState, state: 'error', error: errorMessage(error) };
          });
        return json({ ok: true, reindex: reindexState });
      }
      default:
        return json({ error: `未知操作：${body.action ?? ''}` }, 400);
    }
  } catch (error) {
    return json({ error: errorMessage(error) }, 400);
  }
}


export const name = 'dsh-lite-memory';
export const inject = ['tools'];

/**
 * 懒加载存储：数据库异常时只在首次工具调用报错，不拖垮 DSH 启动。
 * 插件与管理界面共用 MEMORY_DB_PATH，默认 ~/.dsh-lite-memory/memory.agentdb
 */
let store: MemoryStore | undefined;

function getStore(): MemoryStore {
  store ??= new MemoryStore();
  return store;
}

/** 模型切换后重置存储单例，使新集合按新维度创建 */
function resetStore(): void {
  store = undefined;
}

function stringify(value: unknown): string {
  return typeof value === 'string' ? value : JSON.stringify(value, null, 2);
}

export function apply(ctx: Context): void {
  const { tools } = ctx as Context & DshServices;

  for (const tool of memoryTools) {
    tools.register({
      name: tool.name,
      description: tool.description,
      parameters: toInputJsonSchema(tool.inputShape),
      output: {
        // 结果统一是对象；具体字段由各工具保证
        schema: { type: 'object', additionalProperties: true },
        render: (_args, value) => [{ type: 'text', text: stringify(value) }],
      },
      async execute(args, exec) {
        // 协作式取消：模型请求中断时不再启动新工作
        exec.signal.throwIfAborted();
        // 从会话读取项目路径与会话 ID，用于解析记忆作用域
        const result = await tool.execute(getStore(), args, resolveRuntimeScope(exec.agent));
        exec.signal.throwIfAborted();
        return result;
      },
    });
  }

  // 会话提示词：每个新会话注入一次记忆使用说明，插件关闭后不再注入
  installSessionPrompt(ctx);

  // 自动召回：每轮用户发言后检索相关记忆，是否启用由设置页开关决定
  installAutoRecall(ctx, getStore);

  // 设置页「记忆」的读写接口；connection 只在 Web/桌面版存在，其它形态自动跳过
  ctx.inject(['connection'], (connected) => {
    (connected as Context & DshServices).connection.fetch.register({
      path: API_PATH,
      methods: ['GET', 'POST'],
      requestBody: 'buffered',
      fetch: handleApi,
    });
  });

  // 后台预热当前模型：仅从本地缓存加载，文件缺失时只记录错误，不会联网下载
  void startModelLoad()
    .then(() => console.error('[dsh-lite-memory] 嵌入模型已就绪'))
    .catch((error) =>
      console.error(
        '[dsh-lite-memory] 嵌入模型加载失败：',
        error instanceof Error ? error.message : error,
      ),
    );
}
