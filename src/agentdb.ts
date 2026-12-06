import { createRequire } from 'node:module';

/**
 * @datacules/agentdb 自带的 index.d.ts 与实际运行时不一致：
 * 类型声明导出 `AgentDB`，运行时实际导出 `AgentDb`。
 * 这里用 createRequire 加载 CJS 原生模块，并只声明本项目用到的接口。
 */
const require = createRequire(import.meta.url);

export interface VectorSearchHit {
  id: string;
  /** 余弦距离：0 表示完全相同，越大越不相似 */
  score: number;
  metadata: Record<string, unknown> | null;
}

export interface VectorCollection {
  upsert(id: string, vector: number[], metadata?: Record<string, unknown> | null): void;
  search(query: number[], options?: { topK?: number; filter?: Record<string, unknown> }): VectorSearchHit[];
  delete(id: string): void;
  count(): number;
}

export interface AgentDbHandle {
  execute(sql: string): number;
  query(sql: string): Record<string, unknown>[];
  queryParams(sql: string, params: string[]): Record<string, unknown>[];
  collection(name: string, dim: number): VectorCollection;
  stats(): Record<string, number>;
}

interface AgentDbModule {
  AgentDb: { open(path: string): AgentDbHandle };
}

const module = require('@datacules/agentdb') as AgentDbModule;

export const AgentDb = module.AgentDb;
