import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

import { config } from './config.js';
import { AgentDb, type AgentDbHandle, type VectorCollection } from './agentdb.js';
import { activeModel, embed } from './embedding.js';
import { vectorCollectionName } from './models.js';
import type { MemoryScope, ScopeKey } from './scope.js';

export interface MemoryMetadata {
  [key: string]: unknown;
}

/** 记忆类型：决定初始牢固度与衰减速度 */
export type MemoryKind = 'preference' | 'fact' | 'decision' | 'event' | 'instruction';

/** 合法的记忆类型，供工具层做参数校验 */
export const MEMORY_KINDS: readonly MemoryKind[] = [
  'preference',
  'fact',
  'decision',
  'event',
  'instruction',
];

/** 自动注入策略：auto 参与相关性召回 / always 每轮优先注入 / never 不自动注入 */
export type MemoryInjectMode = 'auto' | 'always' | 'never';

export const MEMORY_INJECT_MODES: readonly MemoryInjectMode[] = ['auto', 'always', 'never'];

interface KindProfile {
  /** 新记忆的初始牢固度 */
  initialStrength: number;
  /** 半衰期（天）；fact 为 0 表示沿用全局配置 */
  halfLifeDays: number;
}

/** 不同类型记忆的生命周期配置：偏好最持久，事件最短命 */
const KIND_PROFILES: Record<MemoryKind, KindProfile> = {
  preference: { initialStrength: 100, halfLifeDays: 120 },
  fact: { initialStrength: 100, halfLifeDays: 0 },
  decision: { initialStrength: 100, halfLifeDays: 90 },
  event: { initialStrength: 60, halfLifeDays: 7 },
  instruction: { initialStrength: 100, halfLifeDays: 60 },
};

export interface MemoryRecord {
  id: string;
  text: string;
  metadata: MemoryMetadata;
  createdAt: number;
  updatedAt: number;
  /** 当前牢固度 0~100（已按时间衰减） */
  strength: number;
  /** 最近一次被提及/复习的时间 */
  lastReviewedAt: number;
  /** 记忆作用域：全局 / 项目 / 会话 */
  scope: MemoryScope;
  /** 作用域标识：global 为空；project 为项目路径；session 为会话 ID */
  scopeId: string;
  /** 记忆类型 */
  kind: MemoryKind;
  /** 生效时间，默认等于创建时间 */
  validFrom: number;
  /** 失效时间；null 表示永久有效 */
  validUntil: number | null;
  /** 取代该记忆的新记忆 ID；null 表示仍有效 */
  supersededBy: string | null;
  /** 正反馈次数 */
  helpfulCount: number;
  /** 负反馈次数 */
  unhelpfulCount: number;
  /** 自动注入策略 */
  injectMode: MemoryInjectMode;
}

export interface AddMemoryInput {
  text: string;
  metadata?: MemoryMetadata;
  id?: string;
  /** 可选：该记忆取代的旧记忆 ID，旧记忆会被标记为已取代 */
  supersedes?: string;
  /** 记忆类型，默认 fact */
  kind?: MemoryKind;
  /** 可选失效时间：ISO 时间字符串或毫秒时间戳 */
  validUntil?: string | number;
  /** 自动注入策略，写入时默认 never（不注入） */
  injectMode?: MemoryInjectMode;
  /** 作用域，默认 global */
  scope?: MemoryScope;
  /** 作用域标识；project / session 必填 */
  scopeId?: string;
}

/** 写入时命中的相似记忆，供调用方判断是否应改用 update */
export interface SimilarMemoryHint {
  id: string;
  text: string;
  /** 余弦相似度 0~1 */
  score: number;
}

export interface AddMemoryResult {
  memory: MemoryRecord;
  /** true 表示命中已有记忆，未新增记录 */
  deduped: boolean;
  /** 相似但未达去重阈值时的提示 */
  similarTo?: SimilarMemoryHint;
}

export interface UpdateMemoryInput {
  id: string;
  text?: string;
  metadata?: MemoryMetadata;
  /** 可选：该记忆取代的旧记忆 ID，旧记忆会被标记为已取代 */
  supersedes?: string;
}

export interface SearchMemoryOptions {
  limit?: number;
  filter?: Record<string, unknown>;
  /** 覆盖配置中的向量相似度阈值（0~1），0 表示关闭 */
  minSimilarity?: number;
  /** 综合分下限（0~1），低于该值的结果不返回；不传则不做综合分过滤 */
  minFinalScore?: number;
  /** 是否把本次命中记为一次复习（默认 true）；自动召回等后台检索传 false */
  reinforce?: boolean;
  /** 仅在这些作用域内检索；不传则跨所有作用域（管理界面用） */
  scopes?: readonly ScopeKey[];
  /** 是否包含已被取代的记忆，默认 false */
  includeSuperseded?: boolean;
  /** 是否包含已过有效期的记忆，默认 false */
  includeExpired?: boolean;
  /** 仅返回这些自动注入策略的记忆；自动召回用来排除 never / always */
  injectModes?: readonly MemoryInjectMode[];
}

export interface MemorySearchItem {
  id: string;
  text: string;
  /** 余弦相似度 0~1；仅关键词命中时为 null */
  score: number | null;
  /** RRF 融合分，仅用于排序参考 */
  rankScore: number;
  /** 相关性 + 牢固度后的综合分，实际排序依据 */
  finalScore: number;
  /** 本次搜索后刷新过的牢固度 0~100 */
  strength: number;
  metadata: MemoryMetadata;
  createdAt: string;
  scope: MemoryScope;
  scopeId: string;
  kind: MemoryKind;
  helpfulCount: number;
  unhelpfulCount: number;
  injectMode: MemoryInjectMode;
}

export interface MemoryListOptions {
  limit?: number;
  offset?: number;
  /** 按记忆类型过滤 */
  kind?: string;
  /** 仅列出这些作用域；不传则列出全部 */
  scopes?: readonly ScopeKey[];
}

export interface MemoryListItem {
  id: string;
  text: string;
  strength: number;
  metadata: MemoryMetadata;
  createdAt: string;
  updatedAt: string;
  scope: MemoryScope;
  scopeId: string;
  kind: MemoryKind;
  helpfulCount: number;
  unhelpfulCount: number;
  injectMode: MemoryInjectMode;
}

/** 取代链中的一环 */
export interface SupersedeLink {
  id: string;
  text: string;
  createdAt: string;
  supersededBy: string;
}

/** 检索调试用的单条候选明细 */
export interface DebugCandidateInfo {
  id: string;
  text: string;
  kind: MemoryKind;
  scope: MemoryScope;
  scopeId: string;
  /** 向量路名次，未命中为 null */
  vectorRank: number | null;
  /** 关键词路名次，未命中为 null */
  keywordRank: number | null;
  similarity: number | null;
  rrf: number;
  relevance: number;
  strength: number;
  finalScore: number;
  /** 是否通过全部过滤 */
  passed: boolean;
  /** 未通过时的原因 */
  reason?: string;
}

export interface SearchDebugResult {
  query: string;
  limit: number;
  /** 相对时间解析出的绝对日期短语 */
  temporalTerms: string[];
  thresholds: {
    minSimilarity: number;
    minFinalScore: number;
    strengthWeight: number;
  };
  counts: {
    vectorHits: number;
    keywordHits: number;
    fused: number;
    passed: number;
    returned: number;
  };
  candidates: DebugCandidateInfo[];
}

export interface MemoryStats {
  dbPath: string;
  total: number;
  vectorCount: number;
  agentDb: Record<string, number>;
  byScope: Record<string, number>;
  byKind: Record<string, number>;
}

/** 管理界面用的项目作用域摘要 */
export interface ProjectSummary {
  scopeId: string;
  count: number;
  updatedAt: string;
}

const CREATE_TABLE_SQL = `CREATE TABLE IF NOT EXISTS memories (
  id TEXT PRIMARY KEY,
  text TEXT NOT NULL,
  metadata TEXT NOT NULL DEFAULT '{}',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  strength REAL NOT NULL DEFAULT 100,
  last_reviewed_at INTEGER NOT NULL DEFAULT 0,
  superseded_by TEXT,
  scope TEXT NOT NULL DEFAULT 'global',
  scope_id TEXT NOT NULL DEFAULT '',
  kind TEXT NOT NULL DEFAULT 'fact',
  valid_from INTEGER NOT NULL DEFAULT 0,
  valid_until INTEGER,
  helpful_count INTEGER NOT NULL DEFAULT 0,
  unhelpful_count INTEGER NOT NULL DEFAULT 0,
  inject_mode TEXT NOT NULL DEFAULT 'auto'
)`;

const CREATE_INDEX_SQL =
  'CREATE INDEX IF NOT EXISTS idx_memories_updated_at ON memories(updated_at DESC)';
const CREATE_SCOPE_INDEX_SQL =
  'CREATE INDEX IF NOT EXISTS idx_memories_scope ON memories(scope, scope_id)';

/** 自建关键词索引表：AgentDB 内置 FTS 使用 unicode61，无法切分中文，这里改用 trigram */
const FTS_TABLE = 'memories_fts';
const CREATE_FTS_SQL = `CREATE VIRTUAL TABLE IF NOT EXISTS ${FTS_TABLE} USING fts5(id UNINDEXED, text, tokenize='trigram')`;

// 触发器让 FTS 索引随 memories 的增删改自动同步，避免每次写入都要手工维护
const CREATE_FTS_TRIGGERS_SQL = [
  `CREATE TRIGGER IF NOT EXISTS memories_fts_ai AFTER INSERT ON memories BEGIN
    INSERT INTO ${FTS_TABLE}(id, text) VALUES (new.id, new.text);
  END`,
  `CREATE TRIGGER IF NOT EXISTS memories_fts_ad AFTER DELETE ON memories BEGIN
    DELETE FROM ${FTS_TABLE} WHERE id = old.id;
  END`,
  `CREATE TRIGGER IF NOT EXISTS memories_fts_au AFTER UPDATE OF text ON memories BEGIN
    DELETE FROM ${FTS_TABLE} WHERE id = old.id;
    INSERT INTO ${FTS_TABLE}(id, text) VALUES (new.id, new.text);
  END`,
];

/** 回填升级前已存在、但尚未进入新索引表的记忆 */
const BACKFILL_FTS_SQL = `INSERT INTO ${FTS_TABLE}(id, text)
  SELECT id, text FROM memories WHERE id NOT IN (SELECT id FROM ${FTS_TABLE})`;

const RRF_K = 60;
const PREVIEW_LENGTH = 300;
const DEFAULT_LIMIT = 3;
const MAX_LIMIT = 50;
const DEFAULT_LIST_LIMIT = 20;
const MAX_LIST_LIMIT = 200;
const MAX_STRENGTH = 100;
const INITIAL_STRENGTH = 100;
const SEARCH_BOOST = 10;
const GET_BOOST = 10;
const UPDATE_BOOST = 20;
const FEEDBACK_BOOST = 10;
const MS_PER_DAY = 86_400_000;
/** 去重找最近邻时多取一些候选，再按作用域挑选 */
const NEAREST_CANDIDATES = 20;
/** 取代链最多追溯的跳数 */
const MAX_SUPERSEDE_HOPS = 10;
/** 调试结果最多返回的候选条数，避免响应过大 */
const DEBUG_MAX_CANDIDATES = 50;

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

/** 归一化 0~1 的比例参数；非法值回退到 fallback */
function resolveRatio(value: number | undefined, fallback: number): number {
  if (value === undefined || !Number.isFinite(value)) return clamp(fallback, 0, 1);
  return clamp(value, 0, 1);
}

/** 数据库里的 kind 只接受已知类型，异常数据按 fact 处理 */
function normalizeKind(value: unknown): MemoryKind {
  return typeof value === 'string' && value in KIND_PROFILES ? (value as MemoryKind) : 'fact';
}

/** 数据库里的 inject_mode 只接受三种合法值；非法值回退到 fallback */
function normalizeInjectMode(
  value: unknown,
  fallback: MemoryInjectMode = 'auto',
): MemoryInjectMode {
  return value === 'always' || value === 'auto' || value === 'never' ? value : fallback;
}

/** 某类记忆的半衰期（天）；fact 沿用全局配置，保证旧数据行为不变 */
function kindHalfLife(kind: MemoryKind): number {
  if (kind === 'fact') {
    return config.strengthHalfLifeDays > 0 ? config.strengthHalfLifeDays : 30;
  }
  const halfLife = KIND_PROFILES[kind].halfLifeDays;
  return halfLife > 0 ? halfLife : 30;
}

/** 新记忆的初始牢固度 */
function initialStrength(kind: MemoryKind): number {
  return KIND_PROFILES[kind].initialStrength;
}

/** 解析失效时间：支持 ISO 字符串与毫秒时间戳，未传入返回 null */
function parseValidUntil(value: string | number | undefined): number | null {
  if (value === undefined || value === null) return null;
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new Error('validUntil 必须是合法的时间');
    return Math.trunc(value);
  }
  const parsed = Date.parse(value);
  if (Number.isNaN(parsed)) throw new Error('validUntil 需为 ISO 时间字符串或毫秒时间戳');
  return parsed;
}

function parseMetadata(raw: unknown): MemoryMetadata {
  if (typeof raw !== 'string' || raw.length === 0) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as MemoryMetadata)
      : {};
  } catch {
    return {};
  }
}

function truncate(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max)}…`;
}

function round(value: number, digits: number): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

/** trigram 至少要 3 个字符才能命中索引，更短的查询走 LIKE */
const MIN_FTS_LENGTH = 3;

/** 把用户输入变成 FTS5 安全的短语，内部双引号需转义 */
function toFtsPhrase(query: string): string {
  return `"${query.replace(/"/g, '""')}"`;
}

/** LIKE 模式转义：% _ \ 需要按 ESCAPE '\' 规则转义 */
function toLikePattern(query: string): string {
  return query.replace(/[\\%_]/g, (char) => `\\${char}`);
}

/** 最多宽松召回多少个中文二元组/英文单词，避免查询过长拖慢 LIKE */
const MAX_LOOSE_TOKENS = 12;

/** 相对时间词与天数偏移 */
const RELATIVE_DAY_OFFSETS: ReadonlyArray<{ words: readonly string[]; offset: number }> = [
  { words: ['今天', '今日'], offset: 0 },
  { words: ['昨天', '昨日'], offset: -1 },
  { words: ['前天'], offset: -2 },
  { words: ['明天', '明日'], offset: 1 },
  { words: ['后天'], offset: 2 },
];

interface TemporalExpansion {
  /** 追加了绝对日期的向量查询文本 */
  queryText: string;
  /** 用于关键词召回的绝对日期短语 */
  terms: string[];
}

/**
 * 把查询中的相对时间词解析成绝对日期短语。
 * 例如查询「昨天做了什么」会得到「2026年12月5日」等变体，
 * 用于弥合「昨天」与记忆文本里「2026年12月5日」之间的语义差。
 */
function expandTemporalQuery(query: string, now = new Date()): TemporalExpansion {
  const terms = new Set<string>();

  for (const rule of RELATIVE_DAY_OFFSETS) {
    if (!rule.words.some((word) => query.includes(word))) continue;
    const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() + rule.offset);
    const year = date.getFullYear();
    const month = date.getMonth() + 1;
    const day = date.getDate();
    const pad = (value: number) => String(value).padStart(2, '0');
    // 同时覆盖中文日期、ISO 日期与省略年份的写法
    terms.add(`${year}年${month}月${day}日`);
    terms.add(`${year}-${pad(month)}-${pad(day)}`);
    terms.add(`${month}月${day}日`);
  }

  const list = [...terms];
  return {
    queryText: list.length > 0 ? `${query} ${list.join(' ')}` : query,
    terms: list,
  };
}

/** 提取宽松关键词：中文二元组（trigram 无法覆盖 2 字词）与英文单词 */
function queryTokens(query: string): string[] {
  const tokens = new Set<string>();

  for (const run of query.match(/[\u4e00-\u9fff]+/g) ?? []) {
    for (let index = 0; index + 2 <= run.length; index += 1) {
      tokens.add(run.slice(index, index + 2));
    }
  }
  for (const word of query.match(/[a-zA-Z0-9_]{3,}/g) ?? []) {
    tokens.add(word.toLowerCase());
  }

  return [...tokens].slice(0, MAX_LOOSE_TOKENS);
}

function matchesFilter(metadata: MemoryMetadata, filter?: Record<string, unknown>): boolean {
  if (!filter) return true;
  return Object.entries(filter).every(([key, expected]) => {
    const actual = metadata[key];
    if (actual === expected) return true;
    if (actual === undefined || actual === null || expected === undefined || expected === null) {
      return false;
    }
    return String(actual) === String(expected);
  });
}

/** 数据库里的 scope 只接受三种合法值，异常数据按 global 处理 */
function normalizeScope(value: unknown): MemoryScope {
  return value === 'project' || value === 'session' ? value : 'global';
}

/** 记录是否落在给定检索范围内；未指定范围时全部命中 */
function matchesScopes(record: MemoryRecord, scopes?: readonly ScopeKey[]): boolean {
  if (!scopes || scopes.length === 0) return true;
  return scopes.some((key) => {
    if (key.scope !== record.scope) return false;
    return key.scope === 'global' || key.scopeId === record.scopeId;
  });
}

/** 生成 SQL 作用域条件；table 为带列名的表引用，参数按出现顺序返回 */
function scopeClause(
  scopes: readonly ScopeKey[] | undefined,
  table: string,
): { sql: string; params: string[] } {
  if (!scopes || scopes.length === 0) return { sql: '', params: [] };

  const parts: string[] = [];
  const params: string[] = [];
  for (const key of scopes) {
    if (key.scope === 'global') {
      parts.push(`${table}.scope = 'global'`);
    } else {
      parts.push(`(${table}.scope = ? AND ${table}.scope_id = ?)`);
      params.push(key.scope, key.scopeId);
    }
  }
  return { sql: `(${parts.join(' OR ')})`, params };
}

interface FusedHit {
  rrf: number;
  similarity: number | null;
  keywordHit: boolean;
  vectorRank: number | null;
  keywordRank: number | null;
}

interface RankedCandidate {
  record: MemoryRecord;
  hit: FusedHit;
  relevance: number;
  finalScore: number;
}

interface RankOutcome {
  limit: number;
  candidates: RankedCandidate[];
  details: DebugCandidateInfo[];
  vectorHitCount: number;
  keywordHitCount: number;
  fusedCount: number;
  minSimilarity: number;
  minFinalScore: number;
  strengthWeight: number;
  temporalTerms: string[];
}

export class MemoryStore {
  private readonly db: AgentDbHandle;
  private readonly vectors: VectorCollection;
  /** trigram 索引是否可用；不可用时关键词召回退化为 LIKE */
  private ftsReady = false;
  readonly dbPath: string;

  constructor() {
    this.dbPath = config.dbPath;
    if (this.dbPath !== ':memory:') {
      fs.mkdirSync(path.dirname(this.dbPath), { recursive: true });
    }

    this.db = AgentDb.open(this.dbPath);
    this.db.execute(CREATE_TABLE_SQL);
    this.migrateSchema();
    this.db.execute(CREATE_INDEX_SQL);
    this.db.execute(CREATE_SCOPE_INDEX_SQL);
    this.initFts();
    // 每个模型独立集合：切换模型后维度与语义都不兼容，需要重建向量
    const model = activeModel();
    this.vectors = this.db.collection(vectorCollectionName(model), model.dim);
  }

  /** 建 trigram 索引表与同步触发器，并回填历史数据；失败时退化为纯 LIKE */
  private initFts(): void {
    try {
      this.db.execute(CREATE_FTS_SQL);
      for (const sql of CREATE_FTS_TRIGGERS_SQL) this.db.execute(sql);
      this.db.execute(BACKFILL_FTS_SQL);
      this.ftsReady = true;
    } catch {
      this.ftsReady = false;
    }
  }

  /**
   * 为当前模型重建全部向量：切换嵌入模型后调用。
   * 逐条重新嵌入并写入当前模型的向量集合，进度通过回调上报给设置页。
   */
  async reindexAll(
    onProgress?: (done: number, total: number) => void,
  ): Promise<{ total: number; done: number }> {
    const rows = this.db.query('SELECT id, text, metadata FROM memories');
    const total = rows.length;
    let done = 0;
    for (const row of rows) {
      const text = typeof row.text === 'string' ? row.text : '';
      if (!text) continue;
      const vector = await embed(text);
      this.vectors.upsert(String(row.id), vector, parseMetadata(row.metadata));
      done += 1;
      onProgress?.(done, total);
    }
    return { total, done };
  }

  async add(input: AddMemoryInput): Promise<AddMemoryResult> {
    const text = input.text?.trim();
    if (!text) throw new Error('text 不能为空');

    const id = input.id?.trim() || randomUUID();
    if (this.get(id)) throw new Error(`记忆 ${id} 已存在，请使用 memory_update 更新`);

    const scope = normalizeScope(input.scope);
    const scopeId = scope === 'global' ? '' : (input.scopeId ?? '').trim();
    if (scope !== 'global' && !scopeId) {
      throw new Error(`${scope} 作用域必须提供 scopeId`);
    }

    const kind = normalizeKind(input.kind);
    // 写入时默认「不注入」，由调用方显式标记为常驻或自动召回
    const injectMode = normalizeInjectMode(input.injectMode, 'never');
    const now = Date.now();
    const validUntil = parseValidUntil(input.validUntil);
    if (validUntil !== null && validUntil <= now) {
      throw new Error('validUntil 必须晚于当前时间');
    }

    const metadata = input.metadata ?? {};
    const vector = await embed(text);

    // 写入前先查最近邻：只在同一作用域内去重，避免跨项目合并
    const nearest = this.nearestMemory(vector, scope, scopeId);
    if (nearest && config.dedupeThreshold > 0 && nearest.score >= config.dedupeThreshold) {
      let memory = this.mergeMetadata(nearest.record, metadata, vector);
      // 命中重复时，若调用方显式指定了注入策略，则同步到已有记忆
      if (input.injectMode !== undefined && memory.injectMode !== injectMode) {
        this.db.queryParams('UPDATE memories SET inject_mode = ?1 WHERE id = ?2', [
          injectMode,
          memory.id,
        ]);
        memory = { ...memory, injectMode };
      }
      return { memory, deduped: true };
    }

    if (input.supersedes) {
      if (input.supersedes === id) throw new Error('supersedes 不能指向自身');
      if (!this.findById(input.supersedes, now)) {
        throw new Error(`被取代的记忆 ${input.supersedes} 不存在`);
      }
    }

    const metadataJson = JSON.stringify(metadata);
    const strength = initialStrength(kind);

    // 关系表是数据源；关键词索引由触发器同步，这里只单独写入向量索引
    this.vectors.upsert(id, vector, metadata);
    this.db.queryParams(
      `INSERT INTO memories
        (id, text, metadata, created_at, updated_at, strength, last_reviewed_at, scope, scope_id,
         kind, valid_from, valid_until, inject_mode)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, NULLIF(?12, ''), ?13)`,
      [
        id,
        text,
        metadataJson,
        String(now),
        String(now),
        String(strength),
        String(now),
        scope,
        scopeId,
        kind,
        String(now),
        validUntil === null ? '' : String(validUntil),
        injectMode,
      ],
    );

    // 显式取代：仅标记关系，检索过滤由「时间有效性与取代链」统一处理
    if (input.supersedes) {
      this.db.queryParams('UPDATE memories SET superseded_by = ?1 WHERE id = ?2', [
        id,
        input.supersedes,
      ]);
    }

    return {
      memory: {
        id,
        text,
        metadata,
        createdAt: now,
        updatedAt: now,
        strength,
        lastReviewedAt: now,
        scope,
        scopeId,
        kind,
        validFrom: now,
        validUntil,
        supersededBy: null,
        helpfulCount: 0,
        unhelpfulCount: 0,
        injectMode,
      },
      deduped: false,
      similarTo: this.similarHint(nearest),
    };
  }

  /** 取同一作用域内与给定向量最相似的记忆，用于写入去重；跳过已失效项 */
  private nearestMemory(
    vector: number[],
    scope: MemoryScope,
    scopeId: string,
  ): { record: MemoryRecord; score: number } | null {
    const now = Date.now();
    // 向量索引不区分作用域，这里多取一些候选再按记录过滤
    const hits = this.vectors.search(vector, { topK: NEAREST_CANDIDATES });
    for (const hit of hits) {
      const record = this.findById(hit.id, now);
      if (!record) continue;
      if (record.scope !== scope || record.scopeId !== scopeId) continue;
      if (record.supersededBy) continue;
      if (record.validUntil !== null && record.validUntil <= now) continue;
      return { record, score: clamp(1 - hit.score, 0, 1) };
    }
    return null;
  }

  /** 相似但未达去重阈值时给出提示；提示阈值为 0 时关闭 */
  private similarHint(
    nearest: { record: MemoryRecord; score: number } | null,
  ): SimilarMemoryHint | undefined {
    if (!nearest || config.similarityHintThreshold <= 0) return undefined;
    if (nearest.score < config.similarityHintThreshold) return undefined;
    return {
      id: nearest.record.id,
      text: truncate(nearest.record.text, PREVIEW_LENGTH),
      score: round(nearest.score, 4),
    };
  }

  /** 去重命中时按需合并元数据；无新字段则原样返回 */
  private mergeMetadata(
    record: MemoryRecord,
    extra: MemoryMetadata,
    vector: number[],
  ): MemoryRecord {
    if (Object.keys(extra).length === 0) return record;

    const metadata = { ...record.metadata, ...extra };
    const now = Date.now();
    this.db.queryParams('UPDATE memories SET metadata = ?1, updated_at = ?2 WHERE id = ?3', [
      JSON.stringify(metadata),
      String(now),
      record.id,
    ]);
    // 向量索引里的 metadata 同步更新，保持两套存储一致
    this.vectors.upsert(record.id, vector, metadata);
    return { ...record, metadata, updatedAt: now };
  }

  async search(query: string, options: SearchMemoryOptions = {}): Promise<MemorySearchItem[]> {
    const outcome = await this.rank(query, options);
    const results: MemorySearchItem[] = [];
    const reinforce = options.reinforce !== false;
    const now = Date.now();

    for (const candidate of outcome.candidates.slice(0, outcome.limit)) {
      // 被召回即视为一次提及，提升牢固度；后台自动召回不涨牢固度，避免虚增
      const strength = reinforce
        ? this.review(candidate.record.id, SEARCH_BOOST, now)
        : candidate.record.strength;
      results.push({
        id: candidate.record.id,
        text: truncate(candidate.record.text, PREVIEW_LENGTH),
        score: candidate.hit.similarity === null ? null : round(candidate.hit.similarity, 4),
        rankScore: round(candidate.hit.rrf, 6),
        finalScore: round(candidate.finalScore, 4),
        strength,
        metadata: candidate.record.metadata,
        createdAt: new Date(candidate.record.createdAt).toISOString(),
        scope: candidate.record.scope,
        scopeId: candidate.record.scopeId,
        kind: candidate.record.kind,
        helpfulCount: candidate.record.helpfulCount,
        unhelpfulCount: candidate.record.unhelpfulCount,
        injectMode: candidate.record.injectMode,
      });
    }

    return results;
  }

  /** 调试模式检索：不改变牢固度，返回完整排序与过滤明细 */
  async debugSearch(
    query: string,
    options: SearchMemoryOptions = {},
  ): Promise<SearchDebugResult> {
    const outcome = await this.rank(query, options);
    return {
      query: (query ?? '').trim(),
      limit: outcome.limit,
      temporalTerms: outcome.temporalTerms,
      thresholds: {
        minSimilarity: outcome.minSimilarity,
        minFinalScore: outcome.minFinalScore,
        strengthWeight: outcome.strengthWeight,
      },
      counts: {
        vectorHits: outcome.vectorHitCount,
        keywordHits: outcome.keywordHitCount,
        fused: outcome.fusedCount,
        passed: outcome.candidates.length,
        returned: Math.min(outcome.candidates.length, outcome.limit),
      },
      candidates: outcome.details,
    };
  }

  /**
   * 排序与过滤的公共实现：向量 + 关键词 RRF 融合，
   * 再按作用域、有效性、元数据、阈值过滤，最后用牢固度加权。
   */
  private async rank(query: string, options: SearchMemoryOptions): Promise<RankOutcome> {
    const keyword = query?.trim();
    if (!keyword) throw new Error('query 不能为空');

    const limit = Math.min(Math.max(options.limit ?? DEFAULT_LIMIT, 1), MAX_LIMIT);
    // 向量索引不区分作用域，按作用域检索时多取候选，避免过滤后数量不足
    const candidateK = options.scopes
      ? Math.max(limit * 10, 50)
      : Math.max(limit * 4, 12);
    // 相对时间词先解析成绝对日期，再同时用于向量与关键词召回
    const temporal = expandTemporalQuery(keyword);
    const queryVector = await embed(temporal.queryText);

    // AgentDB 的 score 是余弦距离（0 最相似），这里转换为相似度
    const vectorHits = this.vectors.search(queryVector, { topK: candidateK });

    const keywordIds = this.keywordHitsMulti(
      [
        { query: keyword, loose: true },
        ...temporal.terms.map((term) => ({ query: term, loose: false })),
      ],
      candidateK,
      options.scopes,
    );

    // RRF（倒数排名融合）：把向量与关键词两路结果按名次融合
    const fused = new Map<string, FusedHit>();
    vectorHits.forEach((hit, index) => {
      fused.set(hit.id, {
        rrf: 1 / (RRF_K + index + 1),
        similarity: clamp(1 - hit.score, 0, 1),
        keywordHit: false,
        vectorRank: index + 1,
        keywordRank: null,
      });
    });
    keywordIds.forEach((id, index) => {
      const contribution = 1 / (RRF_K + index + 1);
      const current = fused.get(id);
      if (current) {
        current.rrf += contribution;
        current.keywordHit = true;
        current.keywordRank = index + 1;
      } else {
        fused.set(id, {
          rrf: contribution,
          similarity: null,
          keywordHit: true,
          vectorRank: null,
          keywordRank: index + 1,
        });
      }
    });

    const ordered = [...fused.entries()].sort((a, b) => b[1].rrf - a[1].rrf);
    const maxRrf = ordered.length > 0 ? ordered[0][1].rrf : 1;
    const strengthWeight = clamp(config.strengthWeight, 0, 1);
    // 语义阈值默认来自配置，可通过调用参数覆盖；0 表示关闭
    const minSimilarity = resolveRatio(options.minSimilarity, config.minSimilarity);
    const minFinalScore = resolveRatio(options.minFinalScore, 0);
    const now = Date.now();

    const candidates: RankedCandidate[] = [];
    const details: DebugCandidateInfo[] = [];

    for (const [id, hit] of ordered) {
      const record = this.findById(id, now);
      const relevance = maxRrf > 0 ? hit.rrf / maxRrf : 0;
      const strength = record ? record.strength : 0;
      const finalScore =
        relevance * (1 - strengthWeight) + (strength / MAX_STRENGTH) * strengthWeight;

      // 逐层判断过滤原因，便于调试面板直接展示
      let reason: string | undefined;
      if (!record) reason = 'not-found';
      else if (!hit.keywordHit && (hit.similarity ?? 0) < minSimilarity) reason = 'similarity';
      else if (!matchesScopes(record, options.scopes)) reason = 'scope';
      else if (!matchesFilter(record.metadata, options.filter)) reason = 'filter';
      else if (options.injectModes && !options.injectModes.includes(record.injectMode)) {
        reason = 'inject-mode';
      } else if (!options.includeSuperseded && record.supersededBy) reason = 'superseded';
      else if (!options.includeExpired && record.validUntil !== null && record.validUntil <= now) {
        reason = 'expired';
      } else if (finalScore < minFinalScore) reason = 'final-score';

      if (record && details.length < DEBUG_MAX_CANDIDATES) {
        details.push({
          id,
          text: truncate(record.text, PREVIEW_LENGTH),
          kind: record.kind,
          scope: record.scope,
          scopeId: record.scopeId,
          vectorRank: hit.vectorRank,
          keywordRank: hit.keywordRank,
          similarity: hit.similarity === null ? null : round(hit.similarity, 4),
          rrf: round(hit.rrf, 6),
          relevance: round(relevance, 4),
          strength: record.strength,
          finalScore: round(finalScore, 4),
          passed: !reason,
          ...(reason ? { reason } : {}),
        });
      }

      if (!reason && record) {
        candidates.push({ record, hit, relevance, finalScore });
      }
    }

    candidates.sort((a, b) => b.finalScore - a.finalScore);

    return {
      limit,
      candidates,
      details,
      vectorHitCount: vectorHits.length,
      keywordHitCount: keywordIds.length,
      fusedCount: ordered.length,
      minSimilarity,
      minFinalScore,
      strengthWeight,
      temporalTerms: temporal.terms,
    };
  }

  /**
   * 关键词召回：≥3 字优先走 trigram 索引（支持中文子串），
   * 整句未命中时退化为 LIKE，最后用中文二元组做宽松兜底。
   */
  private keywordHits(
    query: string,
    limit: number,
    scopes?: readonly ScopeKey[],
    allowLoose = true,
  ): string[] {
    // 作用域条件在 SQL 中过滤，避免其他范围的命占据候选名额
    const scope = scopeClause(scopes, 'memories');

    // 整句 FTS 命中优先；返回空时继续尝试 LIKE，避免整句短语过严导致漏召回
    if (this.ftsReady && [...query].length >= MIN_FTS_LENGTH) {
      try {
        const rows = this.db.queryParams(
          `SELECT ${FTS_TABLE}.id FROM ${FTS_TABLE}
           JOIN memories ON memories.id = ${FTS_TABLE}.id
           WHERE ${FTS_TABLE} MATCH ?${scope.sql ? ` AND ${scope.sql}` : ''}
           ORDER BY rank LIMIT ${limit}`,
          [toFtsPhrase(query), ...scope.params],
        );
        if (rows.length > 0) return rows.map((row) => String(row.id));
      } catch {
        // 特殊字符导致 FTS 语法错误时走 LIKE
      }
    }

    const exactRows = this.db.queryParams(
      `SELECT id FROM memories WHERE text LIKE '%' || ? || '%' ESCAPE '\\'
       ${scope.sql ? `AND ${scope.sql}` : ''}
       ORDER BY instr(text, ?) ASC, updated_at DESC LIMIT ${limit}`,
      [toLikePattern(query), ...scope.params, query],
    );
    if (exactRows.length > 0) return exactRows.map((row) => String(row.id));

    // 最后一层兜底：中文二元组 / 英文单词 OR 匹配，解决「昨天」这类 2 字词
    if (!allowLoose) return [];
    const tokens = queryTokens(query);
    if (tokens.length === 0) return [];

    const conditions = tokens.map(() => "text LIKE '%' || ? || '%' ESCAPE '\\'").join(' OR ');
    const looseRows = this.db.queryParams(
      `SELECT id FROM memories WHERE (${conditions})
       ${scope.sql ? `AND ${scope.sql}` : ''}
       ORDER BY updated_at DESC LIMIT ${limit}`,
      [...tokens.map(toLikePattern), ...scope.params],
    );
    return looseRows.map((row) => String(row.id));
  }

  /** 合并多路关键词查询结果：按名次轮流取，避免某一路占满候选名额 */
  private keywordHitsMulti(
    queries: ReadonlyArray<{ query: string; loose?: boolean }>,
    limit: number,
    scopes?: readonly ScopeKey[],
  ): string[] {
    const unique: Array<{ query: string; loose?: boolean }> = [];
    const seenQueries = new Set<string>();
    for (const item of queries) {
      const key = `${item.loose === false ? '0' : '1'}:${item.query}`;
      if (seenQueries.has(key)) continue;
      seenQueries.add(key);
      unique.push(item);
    }

    const lists = unique.map((item) =>
      this.keywordHits(item.query, limit, scopes, item.loose !== false),
    );
    const seen = new Set<string>();
    const ids: string[] = [];

    for (let rank = 0; ids.length < limit; rank += 1) {
      let advanced = false;
      for (const list of lists) {
        if (rank >= list.length) continue;
        advanced = true;
        const id = list[rank];
        if (seen.has(id)) continue;
        seen.add(id);
        ids.push(id);
        if (ids.length >= limit) break;
      }
      if (!advanced) break;
    }

    return ids;
  }

  get(id: string, reinforce = false): MemoryRecord | null {
    const now = Date.now();
    const record = this.findById(id, now);
    if (!record) return null;
    if (!reinforce) return record;

    // 主动查看算一次复习
    const strength = this.review(id, GET_BOOST, now);
    return { ...record, strength, lastReviewedAt: now };
  }

  private findById(id: string, now: number): MemoryRecord | null {
    const rows = this.db.queryParams(
      `SELECT id, text, metadata, created_at, updated_at, strength, last_reviewed_at,
              superseded_by, scope, scope_id, kind, valid_from, valid_until,
              helpful_count, unhelpful_count, inject_mode
       FROM memories WHERE id = ?1`,
      [id],
    );
    if (rows.length === 0) return null;
    return this.rowToRecord(rows[0], now);
  }

  /** 沿 superseded_by 向前追溯取代链，最多 10 跳 */
  supersedeChain(id: string, maxHops = MAX_SUPERSEDE_HOPS): SupersedeLink[] {
    const chain: SupersedeLink[] = [];
    const seen = new Set<string>();
    let current = id;

    for (let hop = 0; hop < maxHops; hop += 1) {
      if (seen.has(current)) break;
      seen.add(current);
      const rows = this.db.queryParams(
        'SELECT id, text, created_at, superseded_by FROM memories WHERE id = ?1',
        [current],
      );
      if (rows.length === 0) break;
      const next = rows[0].superseded_by ? String(rows[0].superseded_by) : null;
      if (!next) break;
      chain.push({
        id: String(rows[0].id),
        text: truncate(String(rows[0].text), PREVIEW_LENGTH),
        createdAt: new Date(Number(rows[0].created_at)).toISOString(),
        supersededBy: next,
      });
      current = next;
    }

    return chain;
  }

  /** 修改某条记忆的自动注入策略 */
  setInjectMode(id: string, mode: MemoryInjectMode): MemoryRecord {
    const existing = this.get(id);
    if (!existing) throw new Error(`记忆 ${id} 不存在`);

    const injectMode = normalizeInjectMode(mode);
    const now = Date.now();
    this.db.queryParams('UPDATE memories SET inject_mode = ?1, updated_at = ?2 WHERE id = ?3', [
      injectMode,
      String(now),
      id,
    ]);
    return { ...existing, injectMode, updatedAt: now };
  }

  /**
   * 自动召回用：取指定注入策略下仍然有效的记忆。
   * 已取代、已过期的记录不返回；常驻项由调用方直接注入。
   */
  listByInjectMode(
    mode: MemoryInjectMode,
    scopes?: readonly ScopeKey[],
  ): MemoryRecord[] {
    const now = Date.now();
    const where = [
      'inject_mode = ?',
      'superseded_by IS NULL',
      '(valid_until IS NULL OR valid_until > ?)',
    ];
    const params: string[] = [normalizeInjectMode(mode), String(now)];
    const scope = scopeClause(scopes, 'memories');
    if (scope.sql) {
      where.push(scope.sql);
      params.push(...scope.params);
    }

    const rows = this.db.queryParams(
      `SELECT id, text, metadata, created_at, updated_at, strength, last_reviewed_at,
              superseded_by, scope, scope_id, kind, valid_from, valid_until,
              helpful_count, unhelpful_count, inject_mode
       FROM memories
       WHERE ${where.join(' AND ')}
       ORDER BY updated_at DESC`,
      params,
    );
    return rows.map((row) => this.rowToRecord(row, now));
  }

  async update(input: UpdateMemoryInput): Promise<MemoryRecord> {
    const existing = this.get(input.id);
    if (!existing) throw new Error(`记忆 ${input.id} 不存在`);

    if (input.supersedes) {
      if (input.supersedes === input.id) throw new Error('supersedes 不能指向自身');
      if (!this.get(input.supersedes)) throw new Error(`被取代的记忆 ${input.supersedes} 不存在`);
    }

    const text = input.text === undefined ? existing.text : input.text.trim();
    if (!text) throw new Error('text 不能为空');

    const metadata = input.metadata ? { ...existing.metadata, ...input.metadata } : existing.metadata;
    const metadataJson = JSON.stringify(metadata);
    const vector = await embed(text);
    const now = Date.now();
    const strength = Math.min(MAX_STRENGTH, existing.strength + UPDATE_BOOST);

    // 文本未变时也重写向量，保证 metadata 与索引一致
    this.vectors.upsert(input.id, vector, metadata);
    this.db.queryParams(
      'UPDATE memories SET text = ?1, metadata = ?2, updated_at = ?3, strength = ?4, last_reviewed_at = ?5 WHERE id = ?6',
      [text, metadataJson, String(now), String(strength), String(now), input.id],
    );

    // 更新时也可声明取代关系：把目标旧记忆标记为已取代
    if (input.supersedes) {
      this.db.queryParams('UPDATE memories SET superseded_by = ?1 WHERE id = ?2', [
        input.id,
        input.supersedes,
      ]);
    }

    return {
      ...existing,
      text,
      metadata,
      updatedAt: now,
      strength: round(strength, 1),
      lastReviewedAt: now,
    };
  }

  /** 记录一次显式反馈：+1 提升牢固度，-1 降低牢固度，0 不调整 */
  feedback(id: string, value: -1 | 0 | 1): MemoryRecord {
    const existing = this.get(id);
    if (!existing) throw new Error(`记忆 ${id} 不存在`);
    if (value === 0) return existing;

    const now = Date.now();
    const delta = value > 0 ? FEEDBACK_BOOST : -FEEDBACK_BOOST;
    const strength = clamp(existing.strength + delta, 0, MAX_STRENGTH);
    const helpfulCount = existing.helpfulCount + (value > 0 ? 1 : 0);
    const unhelpfulCount = existing.unhelpfulCount + (value < 0 ? 1 : 0);

    this.db.queryParams(
      `UPDATE memories SET strength = ?1, last_reviewed_at = ?2,
              helpful_count = ?3, unhelpful_count = ?4
       WHERE id = ?5`,
      [
        String(strength),
        String(now),
        String(helpfulCount),
        String(unhelpfulCount),
        id,
      ],
    );

    return { ...existing, strength: round(strength, 1), lastReviewedAt: now, helpfulCount, unhelpfulCount };
  }

  delete(id: string): boolean {
    const existing = this.get(id);
    if (!existing) return false;

    this.db.queryParams('DELETE FROM memories WHERE id = ?1', [id]);
    this.vectors.delete(id);
    return true;
  }

  stats(): MemoryStats {
    const rows = this.db.query('SELECT COUNT(*) AS count FROM memories');
    const groupCount = (column: 'scope' | 'kind'): Record<string, number> => {
      const grouped = this.db.query(
        `SELECT ${column} AS key, COUNT(*) AS count FROM memories GROUP BY ${column}`,
      );
      const result: Record<string, number> = {};
      for (const row of grouped) result[String(row.key ?? '')] = Number(row.count ?? 0);
      return result;
    };

    return {
      dbPath: this.dbPath,
      total: Number(rows[0]?.count ?? 0),
      vectorCount: this.vectors.count(),
      agentDb: this.db.stats(),
      byScope: groupCount('scope'),
      byKind: groupCount('kind'),
    };
  }

  /** 管理界面用：列出已有项目作用域及记忆数量，按最近更新排序 */
  listProjects(): ProjectSummary[] {
    const rows = this.db.query(
      `SELECT scope_id, COUNT(*) AS count, MAX(updated_at) AS updated_at
       FROM memories
       WHERE scope = 'project' AND scope_id <> ''
       GROUP BY scope_id
       ORDER BY updated_at DESC`,
    );
    return rows.map((row) => ({
      scopeId: String(row.scope_id),
      count: Number(row.count ?? 0),
      updatedAt: new Date(Number(row.updated_at ?? 0)).toISOString(),
    }));
  }

  /** 管理用途：按更新时间倒序列出记忆，不触发复习、不影响牢固度 */
  list(options: MemoryListOptions = {}): {
    total: number;
    offset: number;
    limit: number;
    memories: MemoryListItem[];
  } {
    const limit = Math.min(Math.max(options.limit ?? DEFAULT_LIST_LIMIT, 1), MAX_LIST_LIMIT);
    const offset = Math.max(options.offset ?? 0, 0);
    const now = Date.now();

    // kind / 作用域都可能缺省，按需拼接 WHERE，避免出现空条件
    const where: string[] = [];
    const params: string[] = [];
    if (options.kind) {
      where.push('kind = ?');
      params.push(options.kind);
    }
    const scope = scopeClause(options.scopes, 'memories');
    if (scope.sql) {
      where.push(scope.sql);
      params.push(...scope.params);
    }
    const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';

    const totalRows = this.db.queryParams(
      `SELECT COUNT(*) AS count FROM memories ${whereSql}`,
      params,
    );
    const total = Number(totalRows[0]?.count ?? 0);

    // limit/offset 已在上面校验为整数，可安全内联
    const rows = this.db.queryParams(
      `SELECT id, text, metadata, created_at, updated_at, strength, last_reviewed_at,
              superseded_by, scope, scope_id, kind, valid_from, valid_until,
              helpful_count, unhelpful_count, inject_mode
       FROM memories ${whereSql}
       ORDER BY updated_at DESC LIMIT ${limit} OFFSET ${offset}`,
      params,
    );

    return {
      total,
      offset,
      limit,
      memories: rows.map((row) => {
        const record = this.rowToRecord(row, now);
        return {
          id: record.id,
          text: record.text,
          strength: record.strength,
          metadata: record.metadata,
          createdAt: new Date(record.createdAt).toISOString(),
          updatedAt: new Date(record.updatedAt).toISOString(),
          scope: record.scope,
          scopeId: record.scopeId,
          kind: record.kind,
          helpfulCount: record.helpfulCount,
          unhelpfulCount: record.unhelpfulCount,
          injectMode: record.injectMode,
        };
      }),
    };
  }

  private rowToRecord(row: Record<string, unknown>, now: number): MemoryRecord {
    const lastReviewedAt = Number(row.last_reviewed_at ?? row.updated_at ?? now);
    const baseStrength = Number(row.strength ?? INITIAL_STRENGTH);
    const kind = normalizeKind(row.kind);
    const createdAt = Number(row.created_at);
    const validFromRaw = Number(row.valid_from ?? createdAt);
    const validFrom = Number.isFinite(validFromRaw) && validFromRaw > 0 ? validFromRaw : createdAt;
    const validUntilRaw = row.valid_until;
    const validUntil =
      validUntilRaw === null || validUntilRaw === undefined || validUntilRaw === ''
        ? null
        : Number(validUntilRaw);

    return {
      id: String(row.id),
      text: String(row.text),
      metadata: parseMetadata(row.metadata),
      createdAt,
      updatedAt: Number(row.updated_at),
      strength: round(this.computeStrength(baseStrength, lastReviewedAt, now, kind), 1),
      lastReviewedAt,
      scope: normalizeScope(row.scope),
      scopeId: String(row.scope_id ?? ''),
      kind,
      validFrom,
      validUntil: validUntil !== null && Number.isFinite(validUntil) ? validUntil : null,
      supersededBy: row.superseded_by ? String(row.superseded_by) : null,
      helpfulCount: Number(row.helpful_count ?? 0),
      unhelpfulCount: Number(row.unhelpful_count ?? 0),
      injectMode: normalizeInjectMode(row.inject_mode),
    };
  }

  /** 指数遗忘曲线：每过半个半衰期周期，牢固度减半；半衰期由记忆类型决定 */
  private computeStrength(
    baseStrength: number,
    lastReviewedAt: number,
    now: number,
    kind: MemoryKind,
  ): number {
    const halfLife = kindHalfLife(kind);
    const elapsedDays = Math.max(0, now - lastReviewedAt) / MS_PER_DAY;
    return clamp(baseStrength * Math.pow(0.5, elapsedDays / halfLife), 0, MAX_STRENGTH);
  }

  /** 记一次「提及/复习」，返回更新后的牢固度 */
  private review(id: string, boost: number, now: number): number {
    const rows = this.db.queryParams(
      'SELECT strength, last_reviewed_at, kind FROM memories WHERE id = ?1',
      [id],
    );
    if (rows.length === 0) return 0;

    const baseStrength = Number(rows[0].strength ?? INITIAL_STRENGTH);
    const lastReviewedAt = Number(rows[0].last_reviewed_at ?? now);
    const kind = normalizeKind(rows[0].kind);
    const next = Math.min(
      MAX_STRENGTH,
      this.computeStrength(baseStrength, lastReviewedAt, now, kind) + boost,
    );

    this.db.queryParams(
      'UPDATE memories SET strength = ?1, last_reviewed_at = ?2 WHERE id = ?3',
      [String(next), String(now), id],
    );
    return round(next, 1);
  }

  /** 兼容旧库：补齐新列并回填有效期，保证升级后行为不变 */
  private migrateSchema(): void {
    const columns = new Set(
      this.db.query('PRAGMA table_info(memories)').map((row) => String(row.name)),
    );
    if (!columns.has('strength')) {
      this.db.execute('ALTER TABLE memories ADD COLUMN strength REAL NOT NULL DEFAULT 100');
    }
    if (!columns.has('last_reviewed_at')) {
      this.db.execute('ALTER TABLE memories ADD COLUMN last_reviewed_at INTEGER NOT NULL DEFAULT 0');
      this.db.execute('UPDATE memories SET last_reviewed_at = updated_at WHERE last_reviewed_at = 0');
    }
    if (!columns.has('superseded_by')) {
      this.db.execute('ALTER TABLE memories ADD COLUMN superseded_by TEXT');
    }
    // 旧数据统一视为全局记忆，保证升级后仍能被所有项目检索到
    if (!columns.has('scope')) {
      this.db.execute("ALTER TABLE memories ADD COLUMN scope TEXT NOT NULL DEFAULT 'global'");
    }
    if (!columns.has('scope_id')) {
      this.db.execute("ALTER TABLE memories ADD COLUMN scope_id TEXT NOT NULL DEFAULT ''");
    }
    // 旧数据没有类型，按 fact 处理，衰减规则与升级前一致
    if (!columns.has('kind')) {
      this.db.execute("ALTER TABLE memories ADD COLUMN kind TEXT NOT NULL DEFAULT 'fact'");
    }
    if (!columns.has('valid_from')) {
      this.db.execute('ALTER TABLE memories ADD COLUMN valid_from INTEGER');
      this.db.execute('UPDATE memories SET valid_from = created_at WHERE valid_from IS NULL');
    }
    if (!columns.has('valid_until')) {
      this.db.execute('ALTER TABLE memories ADD COLUMN valid_until INTEGER');
    }
    if (!columns.has('helpful_count')) {
      this.db.execute('ALTER TABLE memories ADD COLUMN helpful_count INTEGER NOT NULL DEFAULT 0');
    }
    if (!columns.has('unhelpful_count')) {
      this.db.execute(
        'ALTER TABLE memories ADD COLUMN unhelpful_count INTEGER NOT NULL DEFAULT 0',
      );
    }
    // 旧数据默认参与自动召回，行为与升级前一致
    if (!columns.has('inject_mode')) {
      this.db.execute("ALTER TABLE memories ADD COLUMN inject_mode TEXT NOT NULL DEFAULT 'auto'");
    }
  }
}
