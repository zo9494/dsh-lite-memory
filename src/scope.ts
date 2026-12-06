import path from 'node:path';

/** 记忆作用域：全局 / 项目 / 会话 */
export type MemoryScope = 'global' | 'project' | 'session';

/** 一条具体的检索或写入范围 */
export interface ScopeKey {
  scope: MemoryScope;
  scopeId: string;
}

/** 当前运行环境可用的作用域标识 */
export interface RuntimeScope {
  /** 项目标识：DSH 会话创建时的工作目录（绝对路径） */
  projectId?: string;
  /** 会话标识：DSH 会话 ID */
  sessionId?: string;
}

/**
 * 从 DSH 的 agent 对象读取会话标识。
 * 字段来自 @deepseek-ai/dsh-agent / dsh-session：agent.session.id 与
 * agent.session.header.cwd（会话创建时的绝对工作目录）。
 */
export function resolveRuntimeScope(agent: unknown): RuntimeScope {
  const session = (agent as { session?: { id?: unknown; header?: { cwd?: unknown } } } | null)
    ?.session;
  if (!session) return {};

  const sessionId =
    typeof session.id === 'string' && session.id.length > 0 ? session.id : undefined;
  const rawCwd = session.header?.cwd;
  const projectId =
    typeof rawCwd === 'string' && rawCwd.trim().length > 0
      ? normalizeProjectPath(rawCwd)
      : undefined;
  return { projectId, sessionId };
}

/** 统一路径形式：Windows 盘符转小写，避免 D:\ 与 d:\ 被当成两个项目 */
function normalizeProjectPath(input: string): string {
  const resolved = path.resolve(input);
  return process.platform === 'win32'
    ? `${resolved.charAt(0).toLowerCase()}${resolved.slice(1)}`
    : resolved;
}

/** 默认检索范围：全局 + 当前项目 + 当前会话（有哪层就取哪层） */
export function retrievalScopes(runtime: RuntimeScope): ScopeKey[] {
  const scopes: ScopeKey[] = [{ scope: 'global', scopeId: '' }];
  if (runtime.projectId) scopes.push({ scope: 'project', scopeId: runtime.projectId });
  if (runtime.sessionId) scopes.push({ scope: 'session', scopeId: runtime.sessionId });
  return scopes;
}

/** 默认写入范围：有项目目录时写项目，否则写全局（会话级需显式指定） */
export function defaultWriteScope(runtime: RuntimeScope): ScopeKey {
  return runtime.projectId
    ? { scope: 'project', scopeId: runtime.projectId }
    : { scope: 'global', scopeId: '' };
}
