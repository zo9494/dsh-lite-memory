import fs from 'node:fs';
import path from 'node:path';

import { config } from './config.js';
import { MODELS, type ModelOption } from './models.js';
import { getSettings } from './settings.js';

type FeatureExtractionOutput = { data: Float32Array | number[] };
type FeatureExtractor = ((
  text: string,
  options?: { pooling?: 'mean' | 'cls' | 'last_token'; normalize?: boolean },
) => Promise<FeatureExtractionOutput>) & { dispose?: () => Promise<void> };

export type ModelState = 'idle' | 'loading' | 'downloading' | 'ready' | 'error';

export interface ModelStatus {
  /** 当前选中的模型 ID */
  modelId: string;
  label: string;
  dim: number;
  pooling: 'mean' | 'last_token';
  note: string;
  recommended: boolean;
  /** 本地缓存目录，缺失文件时提示用户下载到该目录 */
  cacheDir: string;
  /** 本地文件是否齐全；不齐全时需用户在设置页手动点击下载 */
  cached: boolean;
  state: ModelState;
  /** 最近一次加载失败的原因，成功或未加载时为空 */
  error: string;
  /** 缓存目录当前占用字节数 */
  cacheBytes: number;
}

let embedderPromise: Promise<FeatureExtractor> | null = null;
/** 当前加载中的模型 ID，用于设置变化后自动重建 */
let loadedModelId = '';
let modelState: ModelState = 'idle';
let modelError = '';

/** 当前生效的模型：以设置页保存的选择为准 */
export function activeModel(): ModelOption {
  const id = getSettings().modelId;
  return MODELS.find((model) => model.id === id) ?? MODELS[MODELS.length - 1];
}

/** 本地模型文件是否齐全；插件只会在用户显式点击下载后联网 */
export function isModelCached(model: ModelOption = activeModel()): boolean {
  const dir = path.join(config.modelCacheDir, model.id);
  return model.files.every((file) => fs.existsSync(path.join(dir, file)));
}

/** 递归统计模型缓存大小；目录不存在时返回 0 */
function directorySize(dir: string): number {
  let total = 0;
  try {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      total += entry.isDirectory() ? directorySize(full) : fs.statSync(full).size;
    }
  } catch {
    // 目录尚不存在或不可读
  }
  return total;
}

/** 供管理界面查询模型加载状态 */
export function getModelStatus(): ModelStatus {
  const model = activeModel();
  const cacheDir = path.join(config.modelCacheDir, model.id);
  return {
    modelId: model.id,
    label: model.label,
    dim: model.dim,
    pooling: model.pooling,
    note: model.note,
    recommended: model.recommended,
    cacheDir,
    cached: isModelCached(model),
    state: modelState,
    error: modelError,
    cacheBytes: directorySize(cacheDir),
  };
}

async function createEmbedder(model: ModelOption, allowDownload: boolean): Promise<FeatureExtractor> {
  modelState = allowDownload ? 'downloading' : 'loading';
  modelError = '';

  try {
    // 普通加载只读本地；仅在用户显式点击下载时才允许联网补齐文件
    if (!allowDownload && !isModelCached(model)) {
      throw new Error(
        `本地未找到完整的 ${model.label} 模型文件，请在设置页点击「下载模型」，或手动下载到 ${path.join(
          config.modelCacheDir,
          model.id,
        )}。`,
      );
    }

    const { pipeline, env, LogLevel } = await import('@huggingface/transformers');

    env.cacheDir = config.modelCacheDir;
    env.remoteHost = config.modelHost;
    env.allowLocalModels = true;
    env.allowRemoteModels = allowDownload;
    // 静默库日志，避免输出噪音
    env.logLevel = LogLevel.ERROR;

    const instance = await pipeline('feature-extraction', model.id, {
      // 量化版体积小、加载快；与下载脚本保持一致
      dtype: 'q8',
      progress_callback: () => {},
    } as Record<string, unknown>);

    loadedModelId = model.id;
    modelState = 'ready';
    return instance as unknown as FeatureExtractor;
  } catch (error) {
    modelState = 'error';
    modelError = error instanceof Error ? error.message : String(error);
    throw error;
  }
}

/** 懒加载模型；并发调用共享同一个 Promise，模型切换后自动重建 */
export function getEmbedder(allowDownload = false): Promise<FeatureExtractor> {
  const model = activeModel();
  if (embedderPromise && loadedModelId !== model.id) resetEmbedder();

  if (!embedderPromise) {
    loadedModelId = model.id;
    embedderPromise = createEmbedder(model, allowDownload).catch((error) => {
      embedderPromise = null; // 失败后允许下次重试
      loadedModelId = '';
      throw error;
    });
  }
  return embedderPromise;
}

/** 用户点击下载：允许联网补齐缺失文件并加载；失败后再次调用即重试 */
export function downloadModel(): Promise<FeatureExtractor> {
  resetEmbedder();
  return getEmbedder(true);
}

/** 仅从本地加载当前模型；失败后再次调用即为重试（不会联网下载） */
export function startModelLoad(): Promise<FeatureExtractor> {
  return getEmbedder(false);
}

/** 释放已加载模型并清空状态，用于切换模型时回收内存 */
export function resetEmbedder(): void {
  const previous = embedderPromise;
  embedderPromise = null;
  loadedModelId = '';
  modelState = 'idle';
  modelError = '';
  if (previous) {
    void previous.then((instance) => instance.dispose?.()).catch(() => {});
  }
}

export async function embed(text: string): Promise<number[]> {
  const model = activeModel();
  const embedder = await getEmbedder();
  const output = await embedder(text, { pooling: model.pooling, normalize: true });
  const vector = Array.from(output.data);

  if (vector.length !== model.dim) {
    throw new Error(
      `嵌入维度不匹配：${model.label} 输出 ${vector.length} 维，模型清单声明 ${model.dim} 维。`,
    );
  }
  return vector;
}
