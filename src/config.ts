import os from 'node:os';
import path from 'node:path';

import { DEFAULT_MODEL_ID } from './models.js';

/** 支持 ~ 与相对路径，:memory: 原样返回 */
function normalizePath(input: string): string {
  if (input === ':memory:') return input;
  if (input === '~') return os.homedir();
  if (input.startsWith('~/') || input.startsWith('~\\')) {
    return path.join(os.homedir(), input.slice(2));
  }
  return path.resolve(input);
}

/** 解析 0~1 的阈值；非法值回退默认值，显式 0 表示关闭阈值 */
function normalizeThreshold(raw: string | undefined, fallback: number): number {
  const value = Number.parseFloat(raw ?? '');
  if (!Number.isFinite(value)) return fallback;
  return Math.min(Math.max(value, 0), 1);
}

/** 解析布尔开关：1/true/yes/on 为真，0/false/no/off 为假；空值或非法值回退默认 */
function normalizeFlag(raw: string | undefined, fallback: boolean): boolean {
  const value = raw?.trim().toLowerCase();
  if (value === '1' || value === 'true' || value === 'yes' || value === 'on') return true;
  if (value === '0' || value === 'false' || value === 'no' || value === 'off' || value === '') {
    return false;
  }
  return fallback;
}

/** 解析整数并限制在 [min, max]；非法值回退默认 */
function normalizeInt(
  raw: string | undefined,
  fallback: number,
  min: number,
  max: number,
): number {
  const value = Number.parseInt(raw ?? '', 10);
  if (!Number.isFinite(value)) return fallback;
  return Math.min(Math.max(value, min), max);
}

const defaultRoot = path.join(os.homedir(), '.dsh-lite-memory');

export const config = {
  /** 记忆数据库文件位置 */
  dbPath: normalizePath(process.env.MEMORY_DB_PATH ?? path.join(defaultRoot, 'memory.agentdb')),
  /** 嵌入模型缓存目录：与下载脚本保持一致 */
  modelCacheDir: normalizePath(process.env.MEMORY_MODEL_CACHE ?? path.join(defaultRoot, 'models')),
  /** 默认模型 ID；用户可在设置页覆盖，实际维度与池化由 models.ts 决定 */
  modelId: process.env.MEMORY_MODEL_ID ?? DEFAULT_MODEL_ID,
  /** 手动下载脚本使用的镜像；运行时不访问远端 */
  modelHost: process.env.MEMORY_MODEL_HOST ?? 'https://hf-mirror.com',
  /** 记忆牢固度半衰期（天）：多久不复习会降为原来的一半 */
  strengthHalfLifeDays: Number.parseFloat(process.env.MEMORY_STRENGTH_HALF_LIFE_DAYS ?? '30'),
  /** 牢固度在搜索排序中的权重（0~1），其余权重给语义相关性 */
  strengthWeight: Number.parseFloat(process.env.MEMORY_STRENGTH_WEIGHT ?? '0.3'),
  /** 检索相关性阈值（余弦相似度 0~1）：低于该值的向量命中不返回；设为 0 关闭阈值 */
  minSimilarity: normalizeThreshold(process.env.MEMORY_MIN_SIMILARITY, 0.35),
  /** 写入去重阈值（余弦相似度 0~1）：达到即视为重复，不新增；设为 0 关闭去重 */
  dedupeThreshold: normalizeThreshold(process.env.MEMORY_DEDUPE_THRESHOLD, 0.92),
  /** 相似提示阈值（0~1）：介于该值与去重阈值之间时允许写入，但返回相似记忆提示；设为 0 关闭 */
  similarityHintThreshold: normalizeThreshold(process.env.MEMORY_SIMILARITY_HINT_THRESHOLD, 0.8),
  /** 自动召回的默认开关；设置页保存后会覆盖该默认值 */
  autoRecallDefault: normalizeFlag(process.env.MEMORY_AUTO_RECALL, false),
  /** 自动召回每轮最多注入的记忆条数 */
  autoRecallTopK: normalizeInt(process.env.MEMORY_AUTO_RECALL_TOP_K, 2, 1, 10),
  /** 自动召回注入文本的总字符上限（含固定前缀） */
  autoRecallMaxChars: normalizeInt(process.env.MEMORY_AUTO_RECALL_MAX_CHARS, 600, 100, 4000),
  /** 同一条记忆的注入冷却时间（分钟）；0 表示不限制 */
  autoRecallCooldownMinutes: normalizeInt(process.env.MEMORY_AUTO_RECALL_COOLDOWN_MIN, 30, 0, 1440),
  /** 用户设置文件位置（自动召回开关、模型选择等） */
  settingsPath: normalizePath(
    process.env.MEMORY_SETTINGS_PATH ?? path.join(defaultRoot, 'settings.json'),
  ),
} as const;
