/**
 * 可选嵌入模型清单。
 *
 * 插件本身不下载模型：这里只声明模型元信息与本地必需文件，
 * 由用户在设置页选择，模型文件由用户自行下载到缓存目录。
 */
export interface ModelOption {
  /** HuggingFace 模型 ID，同时作为缓存子目录名 */
  id: string;
  /** 界面展示名 */
  label: string;
  /** 输出向量维度，必须与向量集合维度一致 */
  dim: number;
  /** 池化方式：编码器模型用 mean，Qwen3 解码器模型用 last_token */
  pooling: 'mean' | 'last_token';
  /** 量化后的大致体积（MB），用于界面提示 */
  approxSizeMB: number;
  /** 是否标记为推荐 */
  recommended: boolean;
  /** 本地缓存中必须存在的文件（相对模型目录） */
  files: readonly string[];
  /** 指定向量集合名；省略时按模型 ID 生成，MiniLM 沿用旧版集合名以兼容升级 */
  collection?: string;
  /** 界面补充说明 */
  note: string;
}

const MINILM: ModelOption = {
  id: 'Xenova/paraphrase-multilingual-MiniLM-L12-v2',
  label: 'Multilingual MiniLM-L12',
  dim: 384,
  pooling: 'mean',
  approxSizeMB: 113,
  recommended: false,
  // 旧版本使用固定集合名，沿用后升级用户无需重建向量
  collection: 'memories_vec',
  files: [
    'config.json',
    'tokenizer_config.json',
    'tokenizer.json',
    'onnx/model_quantized.onnx',
  ],
  note: '体积小、加载快，适合低配机器；中文检索能力一般。',
};

const QWEN3_EMBEDDING: ModelOption = {
  id: 'onnx-community/Qwen3-Embedding-0.6B-ONNX',
  label: 'Qwen3-Embedding 0.6B',
  dim: 1024,
  pooling: 'last_token',
  approxSizeMB: 640,
  recommended: true,
  files: [
    'config.json',
    'tokenizer_config.json',
    'tokenizer.json',
    'onnx/model_quantized.onnx',
  ],
  note: '中文与多语言检索更强；内存占用约 1GB 以上，首次响应较慢。',
};

/** 顺序即界面顺序：推荐模型置顶 */
export const MODELS: readonly ModelOption[] = [QWEN3_EMBEDDING, MINILM];

/** 未指定或指定了未知模型时使用的默认模型 */
export const DEFAULT_MODEL_ID = MINILM.id;

/** 按 ID 查找模型；未知 ID 返回 undefined */
export function findModel(id: string | undefined): ModelOption | undefined {
  if (!id) return undefined;
  return MODELS.find((model) => model.id === id);
}

/** 解析模型；未知 ID 回退默认模型，保证运行时始终有可用配置 */
export function resolveModel(id: string | undefined): ModelOption {
  return findModel(id) ?? findModel(DEFAULT_MODEL_ID)!;
}

/** 每个模型使用独立向量集合，避免切换模型后维度冲突与语义串味 */
export function vectorCollectionName(model: ModelOption): string {
  if (model.collection) return model.collection;
  const slug = model.id.replace(/[^a-z0-9]+/gi, '_').toLowerCase();
  return `memories_vec_${slug}`;
}
