#!/usr/bin/env node
/**
 * 手动下载嵌入模型到本地缓存。
 *
 * 插件运行时不会联网下载模型，本脚本需要用户显式执行，例如：
 *   npm run download-model -- onnx-community/Qwen3-Embedding-0.6B-ONNX
 *   npm run download-model                      # 使用环境变量或默认模型
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

const host = process.env.MEMORY_MODEL_HOST || process.env.HF_ENDPOINT || 'https://hf-mirror.com';
const cacheDir = process.env.MEMORY_MODEL_CACHE || path.join(os.homedir(), '.dsh-lite-memory', 'models');

/** 与 src/models.ts 中的模型清单保持一致；文件按 q8 量化加载所需最小集合 */
const MODELS = {
  'onnx-community/Qwen3-Embedding-0.6B-ONNX': {
    label: 'Qwen3-Embedding 0.6B',
    files: [
      { name: 'config.json', minBytes: 1 },
      { name: 'tokenizer_config.json', minBytes: 1 },
      { name: 'tokenizer.json', minBytes: 1024 },
      { name: 'onnx/model_quantized.onnx', minBytes: 1024 * 1024 },
    ],
  },
  'Xenova/paraphrase-multilingual-MiniLM-L12-v2': {
    label: 'Multilingual MiniLM-L12',
    files: [
      { name: 'config.json', minBytes: 1 },
      { name: 'tokenizer_config.json', minBytes: 1 },
      { name: 'tokenizer.json', minBytes: 1024 },
      { name: 'onnx/model_quantized.onnx', minBytes: 1024 * 1024 },
    ],
  },
};

const modelId = process.argv[2] || process.env.MEMORY_MODEL_ID || 'Xenova/paraphrase-multilingual-MiniLM-L12-v2';
const model = MODELS[modelId];
if (!model) {
  console.error(`未知模型：${modelId}`);
  console.error('可用模型：');
  for (const id of Object.keys(MODELS)) console.error(`  - ${id}`);
  process.exit(1);
}

const MAX_ATTEMPTS = 5;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function download(file) {
  const dest = path.join(cacheDir, modelId, file.name);
  const url = `${host.replace(/\/+$/, '')}/${modelId}/resolve/main/${file.name}`;

  if (fs.existsSync(dest) && fs.statSync(dest).size >= file.minBytes) {
    console.error(`[skip] ${file.name} 已存在`);
    return;
  }

  fs.mkdirSync(path.dirname(dest), { recursive: true });
  const temp = `${dest}.download`;

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    try {
      console.error(`[get ] ${file.name}（第 ${attempt} 次）`);
      const response = await fetch(url, {
        redirect: 'follow',
        signal: AbortSignal.timeout(600_000),
      });
      if (!response.ok || !response.body) {
        const error = new Error(`HTTP ${response.status}`);
        const retryAfter = response.headers.get('retry-after');
        if (retryAfter) error.retryAfter = Number(retryAfter) * 1000;
        throw error;
      }
      await pipeline(Readable.fromWeb(response.body), fs.createWriteStream(temp));

      const size = fs.statSync(temp).size;
      if (size < file.minBytes) throw new Error(`文件过小（${size} 字节）`);
      fs.renameSync(temp, dest);
      console.error(`[ok  ] ${file.name}（${(size / 1024 / 1024).toFixed(1)} MB）`);
      return;
    } catch (error) {
      fs.rmSync(temp, { force: true });
      if (attempt === MAX_ATTEMPTS) {
        throw new Error(`下载 ${file.name} 失败：${error.message}`);
      }
      // 镜像偶发 429 限流，指数退避后重试
      const delay = Number(error.retryAfter ?? 0) || 1000 * 2 ** (attempt - 1);
      console.error(`[retry] ${file.name}：${error.message}，${delay}ms 后重试`);
      await sleep(delay);
    }
  }
}

console.error(`模型：${modelId}（${model.label}）`);
console.error(`镜像：${host}`);
console.error(`目录：${path.join(cacheDir, modelId)}`);

for (const file of model.files) {
  await download(file);
  await sleep(300); // 降低连续请求触发镜像限流的概率
}

console.error(`模型准备完成，请在 DSH 设置 → 记忆 → 嵌入模型中选择「${model.label}」。`);
