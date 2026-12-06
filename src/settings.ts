import fs from 'node:fs';
import path from 'node:path';

import { config } from './config.js';
import { findModel, resolveModel } from './models.js';

/** 用户可在设置页调整的持久化设置 */
export interface MemorySettings {
  /** 是否在每轮对话自动召回并注入相关长期记忆 */
  autoRecall: boolean;
  /** 当前使用的嵌入模型 ID */
  modelId: string;
}

/** 未保存过设置文件时使用的默认值（来自环境变量） */
function defaults(): MemorySettings {
  return { autoRecall: config.autoRecallDefault, modelId: resolveModel(config.modelId).id };
}

/** 读取并校验设置文件；文件缺失或损坏时回退默认值 */
function readSettings(): MemorySettings {
  const fallback = defaults();
  let raw: string;
  try {
    raw = fs.readFileSync(config.settingsPath, 'utf8');
  } catch {
    return fallback;
  }

  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return fallback;
    const { autoRecall, modelId } = parsed as { autoRecall?: unknown; modelId?: unknown };
    // 只接受清单内的模型，避免配置文件被改成无法加载的 ID
    return {
      autoRecall: typeof autoRecall === 'boolean' ? autoRecall : fallback.autoRecall,
      modelId: findModel(typeof modelId === 'string' ? modelId : undefined)?.id ?? fallback.modelId,
    };
  } catch {
    return fallback;
  }
}

/** 进程内缓存：设置接口与自动召回读取同一份，写入后立即更新 */
let cached: MemorySettings | undefined;

function load(): MemorySettings {
  cached ??= readSettings();
  return cached;
}

/** 读取当前设置（返回副本，避免调用方修改缓存） */
export function getSettings(): MemorySettings {
  return { ...load() };
}

/** 保存设置并立即生效；写入失败时抛出错误由接口返回给界面 */
export function updateSettings(patch: Partial<MemorySettings>): MemorySettings {
  const next: MemorySettings = { ...load(), ...patch };
  fs.mkdirSync(path.dirname(config.settingsPath), { recursive: true });
  fs.writeFileSync(config.settingsPath, `${JSON.stringify(next, null, 2)}\n`, 'utf8');
  cached = next;
  return { ...next };
}
