window.__ModuleLoader__.load({
  id: 'dsh-lite-memory',
  factory(require) {
    const React = require('react');
    const { useEffect, useState } = React;
    const h = React.createElement;
    const NS = 'settings.memory';
    const LIMIT = 20;

    // 接口未返回模型清单时的兜底，保证下拉框始终可操作
    const FALLBACK_MODELS = [
      {
        id: 'onnx-community/Qwen3-Embedding-0.6B-ONNX',
        label: 'Qwen3-Embedding 0.6B',
        dim: 1024,
        pooling: 'last_token',
        approxSizeMB: 640,
        recommended: true,
        note: '中文与多语言检索更强；内存占用约 1GB 以上，首次响应较慢。',
      },
      {
        id: 'Xenova/paraphrase-multilingual-MiniLM-L12-v2',
        label: 'Multilingual MiniLM-L12',
        dim: 384,
        pooling: 'mean',
        approxSizeMB: 113,
        recommended: false,
        note: '体积小、加载快，适合低配机器；中文检索能力一般。',
      },
    ];

    const zh = {
      nav: '记忆',
      title: '长期记忆',
      subtitle:
        '查看、搜索和维护 DSH 记住的内容。数据保存在本机 AgentDB 文件中。',
      searchPlaceholder: '按语义或关键词搜索记忆…',
      search: '搜索',
      back: '返回列表',
      refresh: '刷新',
      total: '共 {n} 条记忆',
      searchResult: '找到 {n} 条相关记忆',
      loading: '加载中…',
      empty: '还没有任何记忆',
      noResult: '没有匹配的记忆',
      addTitle: '添加记忆',
      addPlaceholder: '要记住的内容，例如：用户偏好使用 TypeScript 编写后端',
      metadataPlaceholder: '元数据 JSON（可选），例如 {"type":"preference"}',
      add: '添加',
      edit: '编辑',
      del: '删除',
      save: '保存',
      cancel: '取消',
      confirmDelete: '确认删除',
      strength: '牢固度',
      similarity: '相似度',
      scopeLabel: '作用域',
      noProjects: '暂无项目记忆，请选择全局',
      scopeGlobal: '全局',
      scopeProject: '项目',
      scopeSession: '会话',
      kindAll: '全部类型',
      kindPreference: '偏好',
      kindFact: '事实',
      kindDecision: '决定',
      kindEvent: '事件',
      kindInstruction: '指令',
      feedbackHelpful: '有帮助',
      feedbackUnhelpful: '无帮助',
      debug: '调试检索',
      debugTitle: '检索调试',
      debugExpanded: '时间解析',
      debugLoading: '调试中…',
      debugCounts: '向量命中 {v} · 关键词命中 {k} · 通过过滤 {p}',
      debugRelevance: '相关性',
      debugFinal: '综合分',
      debugPassed: '通过',
      reasonSimilarity: '低于相关性阈值',
      reasonSuperseded: '已被取代',
      reasonExpired: '已过期',
      reasonScope: '作用域不符',
      reasonFilter: '元数据过滤',
      reasonNotFound: '记录不存在',
      reasonFinalScore: '低于综合分下限',
      reasonUnknown: '已过滤',
      updatedAt: '更新于',
      prev: '上一页',
      next: '下一页',
      errMeta: '元数据必须是合法的 JSON 对象',
      errText: '内容不能为空',
      added: '已添加',
      duplicate: '已存在相似记忆，未重复添加',
      saved: '已保存',
      deleted: '已删除',
      modelTitle: '嵌入模型',
      modelIdLabel: '模型',
      modelDirLabel: '缓存目录',
      modelSelectLabel: '模型',
      modelRecommended: '推荐',
      modelDim: '维度',
      modelCached: '本地已就绪',
      modelMissing: '本地缺失',
      modelIdle: '未加载',
      modelLoading: '加载中…',
      modelReady: '已就绪',
      modelFailed: '加载失败',
      modelReload: '重新加载',
      modelRetry: '重试加载',
      modelDownload: '下载模型',
      modelDownloading: '下载中…',
      modelRetryDownload: '重试下载',
      modelCheck: '检查状态',
      modelReindex: '重建向量索引',
      modelReindexing: '重建中',
      modelReindexDone: '索引重建完成',
      cachedSize: '已缓存',
      modelSwitched: '模型已切换，请点击「重建向量索引」恢复语义检索',
      modelManualHint: '本地尚未下载，点击「下载模型」即可获取。',
      modelHint:
        '模型只从本地缓存加载，点击「下载模型」才会联网；切换模型后需要重建向量索引。',
      autoRecallTitle: '自动召回注入',
      autoRecallHint:
        '开启后，每轮对话都会自动检索相关长期记忆并附加到用户消息旁；可在每条记忆上选择「自动 / 常驻 / 不注入」。常驻项每轮优先注入，自动项按相关性召回，不注入项仅能手动搜索。',
      autoRecallOn: '已开启',
      autoRecallOff: '已关闭',
      injectLabel: '注入',
      injectAuto: '自动',
      injectAlways: '常驻',
      injectNever: '不注入',
      injectSaved: '注入策略已保存',
      settingsSaved: '设置已保存',
    };

    const en = {
      nav: 'Memory',
      title: 'Long-term memory',
      subtitle:
        'Browse, search and maintain what DSH remembers. Data stays in a local AgentDB file.',
      searchPlaceholder: 'Search memories by meaning or keyword…',
      search: 'Search',
      back: 'Back to list',
      refresh: 'Refresh',
      total: '{n} memories',
      searchResult: '{n} matches',
      loading: 'Loading…',
      empty: 'No memories yet',
      noResult: 'No matching memories',
      addTitle: 'Add a memory',
      addPlaceholder:
        'What should DSH remember? e.g. The user prefers TypeScript for backend work',
      metadataPlaceholder:
        'Metadata JSON (optional), e.g. {"type":"preference"}',
      add: 'Add',
      edit: 'Edit',
      del: 'Delete',
      save: 'Save',
      cancel: 'Cancel',
      confirmDelete: 'Confirm delete',
      strength: 'Strength',
      similarity: 'Similarity',
      scopeLabel: 'Scope',
      noProjects: 'No project memories yet; choose Global',
      scopeGlobal: 'Global',
      scopeProject: 'Project',
      scopeSession: 'Session',
      kindAll: 'All types',
      kindPreference: 'Preference',
      kindFact: 'Fact',
      kindDecision: 'Decision',
      kindEvent: 'Event',
      kindInstruction: 'Instruction',
      feedbackHelpful: 'Helpful',
      feedbackUnhelpful: 'Not helpful',
      debug: 'Debug search',
      debugTitle: 'Search diagnostics',
      debugExpanded: 'Time expansion',
      debugLoading: 'Debugging…',
      debugCounts: 'Vector hits {v} · keyword hits {k} · passed {p}',
      debugRelevance: 'Relevance',
      debugFinal: 'Final score',
      debugPassed: 'Passed',
      reasonSimilarity: 'Below similarity threshold',
      reasonSuperseded: 'Superseded',
      reasonExpired: 'Expired',
      reasonScope: 'Scope mismatch',
      reasonFilter: 'Metadata filter',
      reasonNotFound: 'Record not found',
      reasonFinalScore: 'Below final score floor',
      reasonUnknown: 'Filtered',
      updatedAt: 'Updated',
      prev: 'Previous',
      next: 'Next',
      errMeta: 'Metadata must be a JSON object',
      errText: 'Text cannot be empty',
      added: 'Added',
      duplicate: 'A similar memory already exists',
      saved: 'Saved',
      deleted: 'Deleted',
      modelTitle: 'Embedding model',
      modelIdLabel: 'Model',
      modelDirLabel: 'Cache directory',
      modelSelectLabel: 'Model',
      modelRecommended: 'Recommended',
      modelDim: 'Dimension',
      modelCached: 'Available locally',
      modelMissing: 'Missing locally',
      modelIdle: 'Not loaded',
      modelLoading: 'Loading…',
      modelReady: 'Ready',
      modelFailed: 'Load failed',
      modelReload: 'Reload',
      modelRetry: 'Retry loading',
      modelDownload: 'Download model',
      modelDownloading: 'Downloading…',
      modelRetryDownload: 'Retry download',
      modelCheck: 'Check status',
      modelReindex: 'Rebuild vector index',
      modelReindexing: 'Rebuilding',
      modelReindexDone: 'Index rebuilt',
      cachedSize: 'Cached',
      modelSwitched:
        'Model switched. Click "Rebuild vector index" to restore semantic search.',
      modelManualHint:
        'Not downloaded yet. Click "Download model" to fetch it.',
      modelHint:
        'Models are loaded from the local cache; network access happens only when you click "Download model". Rebuild the vector index after switching models.',
      autoRecallTitle: 'Automatic recall',
      autoRecallHint:
        'When on, each turn automatically retrieves relevant long-term memories and attaches them to the user message. Per memory, choose Auto / Always / Never: Always is injected first every turn, Auto is recalled by relevance, Never is only available through manual search.',
      autoRecallOn: 'On',
      autoRecallOff: 'Off',
      injectLabel: 'Inject',
      injectAuto: 'Auto',
      injectAlways: 'Always',
      injectNever: 'Never',
      injectSaved: 'Injection mode saved',
      settingsSaved: 'Settings saved',
    };

    const css = `
.am-page{display:flex;flex-direction:column;gap:16px;color:var(--dsw-alias-label-primary);font-size:13px;max-width:960px}
.am-title{font-size:18px;font-weight:600;margin:0}
.am-sub{margin:6px 0 0;color:var(--dsw-alias-label-secondary);line-height:1.5}
.am-card{background:var(--dsw-alias-settings-card-fill);border:1px solid var(--dsw-alias-settings-card-stroke);border-radius:10px;padding:16px;display:flex;flex-direction:column;gap:10px}
.am-row{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
.am-input,.am-textarea{background:var(--dsw-alias-bg-layer-1);border:1px solid var(--dsw-alias-border-l2);border-radius:8px;color:var(--dsw-alias-label-primary);padding:7px 10px;font:inherit;outline:none;flex:1;min-width:0;box-sizing:border-box}
.am-input:focus,.am-textarea:focus{border-color:var(--dsw-alias-border-l3)}
.am-textarea{resize:vertical;min-height:64px;width:100%;line-height:1.6}
.am-btn{border:1px solid var(--dsw-alias-border-l3);background:transparent;color:var(--dsw-alias-label-primary);border-radius:8px;padding:6px 12px;font:inherit;cursor:pointer;white-space:nowrap}
.am-btn:hover{background:var(--dsw-alias-interactive-bg-hover)}
.am-btn:disabled{opacity:.5;cursor:default}
.am-btn-primary{background:var(--dsw-alias-button-primary-fill);border-color:transparent;color:var(--dsw-alias-label-primary-foreground)}
.am-btn-primary:hover{background:var(--dsw-alias-button-primary-hover)}
.am-btn-danger:hover{background:var(--dsw-alias-interactive-bg-hover-danger);color:var(--dsw-alias-state-error-primary)}
.am-muted{color:var(--dsw-alias-label-tertiary);font-size:12px}
.am-error{color:var(--dsw-alias-state-error-primary);font-size:12px}
.am-notice{color:var(--dsw-alias-state-success-primary);font-size:12px}
.am-list{display:flex;flex-direction:column;gap:10px}
.am-item{border:1px solid var(--dsw-alias-border-l2);border-radius:10px;padding:12px;background:var(--dsw-alias-bg-layer-1)}
.am-text{white-space:pre-wrap;line-height:1.6;word-break:break-word}
.am-meta{display:flex;gap:10px;flex-wrap:wrap;margin-top:8px;color:var(--dsw-alias-label-tertiary);font-size:12px;align-items:center}
.am-badge{padding:1px 8px;border-radius:999px;border:1px solid var(--dsw-alias-border-l2);color:var(--dsw-alias-label-secondary)}
.am-code{display:block;margin:8px 0 0;padding:6px 8px;border-radius:6px;background:var(--dsw-alias-bg-module-platform);color:var(--dsw-alias-label-secondary);font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:12px;white-space:pre-wrap;word-break:break-all}
.am-actions{display:flex;gap:8px;margin-top:10px;flex-wrap:wrap}
.am-pager{display:flex;gap:8px;align-items:center;justify-content:flex-end;margin-top:12px}
.am-toggle{display:flex;gap:6px;align-items:center;cursor:pointer;color:var(--dsw-alias-label-secondary);font-size:12px;user-select:none}
.am-toggle input{accent-color:var(--dsw-alias-button-primary-fill);cursor:pointer}
`;

    async function requestJson(url, init) {
      const response = await fetch(url, init);
      const data = await response.json().catch(() => ({}));
      if (!response.ok || data.error)
        throw new Error(data.error || `HTTP ${response.status}`);
      return data;
    }

    function post(body) {
      return requestJson('/api/dsh-lite-memory', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
    }

    function parseMetadata(text, t) {
      const raw = text.trim();
      if (!raw) return undefined;
      let value;
      try {
        value = JSON.parse(raw);
      } catch {
        throw new Error(t('errMeta'));
      }
      if (!value || typeof value !== 'object' || Array.isArray(value))
        throw new Error(t('errMeta'));
      return value;
    }

    /** 作用域显示文案：未知值按全局展示 */
    function scopeLabel(value) {
      if (value === 'project') return 'scopeProject';
      if (value === 'session') return 'scopeSession';
      return 'scopeGlobal';
    }

    /** 项目路径只显示最后一段，完整路径放在 title */
    function projectLabel(scopeId) {
      const parts = String(scopeId)
        .split(/[\\/]+/)
        .filter(Boolean);
      return parts.length > 0 ? parts[parts.length - 1] : String(scopeId);
    }

    const KIND_LABELS = {
      preference: 'kindPreference',
      fact: 'kindFact',
      decision: 'kindDecision',
      event: 'kindEvent',
      instruction: 'kindInstruction',
    };

    /** 记忆类型显示文案：未知值按事实展示 */
    function kindLabel(value) {
      return KIND_LABELS[value] || 'kindFact';
    }

    /** 把调试接口返回的过滤原因映射为界面文案 */
    function reasonLabel(reason) {
      switch (reason) {
        case 'similarity':
          return 'reasonSimilarity';
        case 'superseded':
          return 'reasonSuperseded';
        case 'expired':
          return 'reasonExpired';
        case 'scope':
          return 'reasonScope';
        case 'filter':
          return 'reasonFilter';
        case 'not-found':
          return 'reasonNotFound';
        case 'final-score':
          return 'reasonFinalScore';
        default:
          return 'reasonUnknown';
      }
    }

    function strengthColor(value) {
      if (value >= 70) return 'var(--dsw-alias-state-success-primary)';
      if (value >= 40) return 'var(--dsw-alias-label-secondary)';
      return 'var(--dsw-alias-state-warn-label)';
    }

    function formatTime(iso) {
      if (!iso) return '';
      const date = new Date(iso);
      return Number.isNaN(date.getTime()) ? String(iso) : date.toLocaleString();
    }

    function MemorySection({ t }) {
      const [mode, setMode] = useState('list');
      const [items, setItems] = useState([]);
      const [total, setTotal] = useState(0);
      const [offset, setOffset] = useState(0);
      const [query, setQuery] = useState('');
      const [searchedQuery, setSearchedQuery] = useState('');
      const [kindFilter, setKindFilter] = useState('');
      const [debug, setDebug] = useState(null);
      const [debugError, setDebugError] = useState('');
      const [debugLoading, setDebugLoading] = useState(false);
      const [reloadKey, setReloadKey] = useState(0);
      const [loading, setLoading] = useState(true);
      const [error, setError] = useState('');
      const [notice, setNotice] = useState('');
      const [draftText, setDraftText] = useState('');
      const [draftMeta, setDraftMeta] = useState('');
      const [draftInject, setDraftInject] = useState('never');
      const [projects, setProjects] = useState([]);
      const [draftScope, setDraftScope] = useState('');
      const [draftProject, setDraftProject] = useState('');
      const [editing, setEditing] = useState(null);
      const [confirmId, setConfirmId] = useState('');
      const [model, setModel] = useState(null);
      const [modelError, setModelError] = useState('');
      const [modelTick, setModelTick] = useState(0);
      const [settings, setSettings] = useState(null);
      const [savingSettings, setSavingSettings] = useState(false);

      useEffect(() => {
        let cancelled = false;
        setLoading(true);
        setError('');
        const url =
          mode === 'search'
            ? `/api/dsh-lite-memory?action=search&q=${encodeURIComponent(searchedQuery)}&limit=${LIMIT}`
            : `/api/dsh-lite-memory?action=list&limit=${LIMIT}&offset=${offset}${kindFilter ? `&kind=${encodeURIComponent(kindFilter)}` : ''}`;
        requestJson(url)
          .then((data) => {
            if (cancelled) return;
            setItems((mode === 'search' ? data.results : data.memories) || []);
            setTotal(
              mode === 'search' ? (data.results || []).length : data.total || 0,
            );
          })
          .catch((err) => {
            if (!cancelled) setError(err.message);
          })
          .finally(() => {
            if (!cancelled) setLoading(false);
          });
        return () => {
          cancelled = true;
        };
      }, [mode, offset, searchedQuery, kindFilter, reloadKey]);

      useEffect(() => {
        if (!notice) return undefined;
        const timer = setTimeout(() => setNotice(''), 2500);
        return () => clearTimeout(timer);
      }, [notice]);

      // 一次请求同时取设置与模型状态；加载/下载/重建期间每 2 秒刷新进度
      useEffect(() => {
        let cancelled = false;
        let timer;
        const poll = async () => {
          try {
            const data = await requestJson('/api/dsh-lite-memory?action=state');
            if (cancelled) return;
            setSettings(data.settings || null);
            const info = { ...(data.model || {}) };
            info.models =
              info.models && info.models.length > 0
                ? info.models
                : FALLBACK_MODELS;
            setModel(info);

            const reindexRunning =
              info.reindex && info.reindex.state === 'running';
            if (
              info.state === 'loading' ||
              info.state === 'downloading' ||
              reindexRunning
            ) {
              timer = setTimeout(poll, 2000);
            }
          } catch (err) {
            if (!cancelled) {
              setModelError(err.message);
            }
          }
        };
        setModelError('');
        poll();
        return () => {
          cancelled = true;
          clearTimeout(timer);
        };
      }, [modelTick]);

      // 读取已有项目作用域：新增记忆时默认选最近使用的项目，没有项目时退回全局
      useEffect(() => {
        let cancelled = false;
        requestJson('/api/dsh-lite-memory?action=projects')
          .then((data) => {
            if (cancelled) return;
            const list = data.projects || [];
            setProjects(list);
            setDraftProject(
              (current) => current || (list[0] && list[0].scopeId) || '',
            );
            setDraftScope(
              (current) => current || (list.length > 0 ? 'project' : 'global'),
            );
          })
          .catch(() => {});
        return () => {
          cancelled = true;
        };
      }, []);

      const refreshModel = () => setModelTick((tick) => tick + 1);

      // 切换自动召回：先乐观更新，保存失败时回滚
      const toggleAutoRecall = async (enabled) => {
        setError('');
        const previous = settings;
        setSettings({ ...(settings || {}), autoRecall: enabled });
        setSavingSettings(true);
        try {
          const data = await post({
            action: 'update-settings',
            autoRecall: enabled,
          });
          if (data.settings) setSettings(data.settings);
          setNotice(t('settingsSaved'));
        } catch (err) {
          setSettings(previous);
          setError(err.message);
        } finally {
          setSavingSettings(false);
        }
      };

      // 切换嵌入模型：保存后需重建向量索引才能恢复语义检索
      const changeModel = async (modelId) => {
        if (!modelId || (settings && settings.modelId === modelId)) return;
        setError('');
        const previous = settings;
        setSettings({ ...(settings || {}), modelId });
        setSavingSettings(true);
        try {
          const data = await post({ action: 'update-settings', modelId });
          if (data.settings) setSettings(data.settings);
          setNotice(
            data.modelChanged ? t('modelSwitched') : t('settingsSaved'),
          );
          refreshModel();
        } catch (err) {
          setSettings(previous);
          setError(err.message);
        } finally {
          setSavingSettings(false);
        }
      };

      // 用户点击下载：由插件联网补齐模型文件，下载期间轮询缓存大小作为进度
      const downloadModelRequest = async () => {
        setModelError('');
        try {
          const data = await post({ action: 'download-model' });
          if (data.status) setModel(data.status);
          refreshModel();
        } catch (err) {
          setModelError(err.message);
        }
      };

      // 仅从本地缓存重新加载，插件不会联网下载模型
      const reloadModel = async () => {
        setModelError('');
        try {
          const data = await post({ action: 'reload-model' });
          setModel(data.status);
          refreshModel();
        } catch (err) {
          setModelError(err.message);
        }
      };

      // 用当前模型重新生成全部记忆的向量（后台执行，轮询进度）
      const startReindex = async () => {
        setModelError('');
        try {
          const data = await post({ action: 'reindex' });
          if (data.reindex)
            setModel((current) => ({
              ...(current || {}),
              reindex: data.reindex,
            }));
          refreshModel();
        } catch (err) {
          setModelError(err.message);
        }
      };

      const refresh = () => setReloadKey((key) => key + 1);

      const backToList = () => {
        setMode('list');
        setSearchedQuery('');
        setOffset(0);
        setEditing(null);
        setConfirmId('');
        setDebug(null);
        setDebugError('');
      };

      const submitSearch = (event) => {
        event.preventDefault();
        const keyword = query.trim();
        if (!keyword) return;
        setMode('search');
        setSearchedQuery(keyword);
        setOffset(0);
        setEditing(null);
        setConfirmId('');
        setDebug(null);
        setDebugError('');
      };

      // 调试检索：只读，不提升牢固度，返回每条候选的召回与过滤明细
      const runDebug = async () => {
        if (!searchedQuery) return;
        setDebugError('');
        setDebugLoading(true);
        try {
          const data = await requestJson(
            `/api/dsh-lite-memory?action=debug-search&q=${encodeURIComponent(searchedQuery)}&limit=${LIMIT}`,
          );
          setDebug(data);
        } catch (err) {
          setDebugError(err.message);
        } finally {
          setDebugLoading(false);
        }
      };

      const addMemory = async () => {
        setError('');
        if (!draftText.trim()) return setError(t('errText'));
        try {
          const metadata = parseMetadata(draftMeta, t);
          const data = await post({
            action: 'add',
            text: draftText.trim(),
            metadata,
            injectMode: draftInject,
            scope: draftScope || 'global',
            scopeId: draftScope === 'project' ? draftProject : '',
          });
          setDraftText('');
          setDraftMeta('');
          setDraftInject('never');
          setNotice(data && data.deduped ? t('duplicate') : t('added'));
          setMode('list');
          setSearchedQuery('');
          setOffset(0);
          refresh();
        } catch (err) {
          setError(err.message);
        }
      };

      const startEdit = async (item) => {
        let text = item.text;
        let metadata = item.metadata || {};
        if (mode === 'search') {
          // 搜索结果是截断后的预览，编辑前取回完整内容
          try {
            const data = await requestJson(
              `/api/dsh-lite-memory?action=get&id=${encodeURIComponent(item.id)}`,
            );
            if (data.found) {
              text = data.memory.text;
              metadata = data.memory.metadata || {};
            }
          } catch {
            // 取不到完整内容时退回使用预览
          }
        }
        setEditing({
          id: item.id,
          text,
          meta: JSON.stringify(metadata, null, 2),
        });
      };

      const saveEdit = async () => {
        setError('');
        if (!editing.text.trim()) return setError(t('errText'));
        try {
          const metadata = parseMetadata(editing.meta, t);
          await post({
            action: 'update',
            id: editing.id,
            text: editing.text.trim(),
            metadata,
          });
          setEditing(null);
          setNotice(t('saved'));
          refresh();
        } catch (err) {
          setError(err.message);
        }
      };

      const removeItem = async (id) => {
        setError('');
        try {
          await post({ action: 'delete', id });
          setConfirmId('');
          setNotice(t('deleted'));
          if (items.length === 1 && offset > 0)
            setOffset(Math.max(offset - LIMIT, 0));
          else refresh();
        } catch (err) {
          setError(err.message);
        }
      };

      // 切换单条记忆的自动注入策略：先乐观更新，失败时回滚
      const changeInject = async (id, injectMode) => {
        setError('');
        const previous = items;
        setItems((list) =>
          list.map((item) => (item.id === id ? { ...item, injectMode } : item)),
        );
        try {
          await post({ action: 'set-inject', id, injectMode });
          setNotice(t('injectSaved'));
        } catch (err) {
          setItems(previous);
          setError(err.message);
        }
      };

      const renderEditor = () =>
        h(
          'div',
          null,
          h('textarea', {
            className: 'am-textarea',
            value: editing.text,
            onChange: (event) =>
              setEditing({ ...editing, text: event.target.value }),
          }),
          h('textarea', {
            className: 'am-textarea',
            style: {
              minHeight: 52,
              marginTop: 8,
              fontFamily: 'ui-monospace,SFMono-Regular,Consolas,monospace',
              fontSize: 12,
            },
            value: editing.meta,
            onChange: (event) =>
              setEditing({ ...editing, meta: event.target.value }),
          }),
          h(
            'div',
            { className: 'am-actions' },
            h(
              'button',
              {
                className: 'am-btn am-btn-primary',
                type: 'button',
                onClick: saveEdit,
              },
              t('save'),
            ),
            h(
              'button',
              {
                className: 'am-btn',
                type: 'button',
                onClick: () => setEditing(null),
              },
              t('cancel'),
            ),
          ),
        );

      const renderItem = (item) => {
        const hasMeta = item.metadata && Object.keys(item.metadata).length > 0;
        return h(
          'article',
          { className: 'am-item', key: item.id },
          editing && editing.id === item.id
            ? renderEditor()
            : [
                h('div', { className: 'am-text', key: 'text' }, item.text),
                h(
                  'div',
                  { className: 'am-meta', key: 'meta' },
                  h(
                    'span',
                    {
                      className: 'am-badge',
                      style: { color: strengthColor(item.strength) },
                    },
                    `${t('strength')} ${Math.round(item.strength)}`,
                  ),
                  h('span', { className: 'am-badge' }, t(kindLabel(item.kind))),
                  h(
                    'span',
                    { className: 'am-badge' },
                    t(scopeLabel(item.scope)),
                  ),
                  item.score != null &&
                    h(
                      'span',
                      null,
                      `${t('similarity')} ${Math.round(item.score * 100)}%`,
                    ),
                  (item.helpfulCount || item.unhelpfulCount) > 0 &&
                    h(
                      'span',
                      null,
                      `${t('feedbackHelpful')} ${item.helpfulCount || 0} · ${t('feedbackUnhelpful')} ${item.unhelpfulCount || 0}`,
                    ),
                  h(
                    'span',
                    null,
                    `${t('updatedAt')} ${formatTime(item.updatedAt || item.createdAt)}`,
                  ),
                ),
                hasMeta &&
                  h(
                    'code',
                    { className: 'am-code', key: 'json' },
                    JSON.stringify(item.metadata),
                  ),
                h(
                  'div',
                  { className: 'am-actions', key: 'actions' },
                  h(
                    'label',
                    { className: 'am-toggle', key: 'inject' },
                    h('span', null, t('injectLabel')),
                    h(
                      'select',
                      {
                        className: 'am-input',
                        style: {
                          flex: '0 0 auto',
                          width: 100,
                          padding: '4px 8px',
                        },
                        value: item.injectMode || 'auto',
                        onChange: (event) =>
                          changeInject(item.id, event.target.value),
                      },
                      h('option', { value: 'auto' }, t('injectAuto')),
                      h('option', { value: 'always' }, t('injectAlways')),
                      h('option', { value: 'never' }, t('injectNever')),
                    ),
                  ),
                  h(
                    'button',
                    {
                      className: 'am-btn',
                      type: 'button',
                      onClick: () => startEdit(item),
                    },
                    t('edit'),
                  ),
                  confirmId === item.id
                    ? [
                        h(
                          'button',
                          {
                            className: 'am-btn am-btn-danger',
                            type: 'button',
                            key: 'ok',
                            onClick: () => removeItem(item.id),
                          },
                          t('confirmDelete'),
                        ),
                        h(
                          'button',
                          {
                            className: 'am-btn',
                            type: 'button',
                            key: 'no',
                            onClick: () => setConfirmId(''),
                          },
                          t('cancel'),
                        ),
                      ]
                    : h(
                        'button',
                        {
                          className: 'am-btn am-btn-danger',
                          type: 'button',
                          onClick: () => setConfirmId(item.id),
                        },
                        t('del'),
                      ),
                ),
              ],
        );
      };

      const busy = loading && items.length === 0;
      const showPager = mode === 'list' && total > LIMIT;
      const modelStateText = !model
        ? t('loading')
        : model.state === 'ready'
          ? t('modelReady')
          : model.state === 'downloading'
            ? t('modelDownloading')
            : model.state === 'loading'
              ? t('modelLoading')
              : model.state === 'error'
                ? t('modelFailed')
                : t('modelIdle');
      const modelStateColor = !model
        ? 'var(--dsw-alias-label-tertiary)'
        : model.state === 'ready'
          ? 'var(--dsw-alias-state-success-primary)'
          : model.state === 'loading' || model.state === 'downloading'
            ? 'var(--dsw-alias-state-business-primary)'
            : model.state === 'error'
              ? 'var(--dsw-alias-state-error-primary)'
              : 'var(--dsw-alias-label-tertiary)';

      const reindex = model && model.reindex;
      const reindexRunning = !!(reindex && reindex.state === 'running');
      const modelOptions =
        model && model.models && model.models.length > 0
          ? model.models
          : FALLBACK_MODELS;
      const reindexLabel = reindexRunning
        ? `${t('modelReindexing')} ${reindex.done}/${reindex.total || '?'}`
        : reindex && reindex.state === 'done'
          ? t('modelReindexDone')
          : t('modelReindex');

      return h(
        'div',
        { className: 'am-page' },
        h('style', null, css),
        h(
          'header',
          null,
          h('h2', { className: 'am-title' }, t('title')),
          h('p', { className: 'am-sub' }, t('subtitle')),
        ),
        h(
          'section',
          { className: 'am-card' },
          h(
            'div',
            { className: 'am-row', style: { justifyContent: 'space-between' } },
            h('strong', null, t('modelTitle')),
            h(
              'span',
              { className: 'am-badge', style: { color: modelStateColor } },
              modelStateText,
            ),
          ),
          h(
            'div',
            { className: 'am-row' },
            h(
              'label',
              { className: 'am-toggle', style: { flex: '1 1 320px' } },
              h('span', null, t('modelSelectLabel')),
              h(
                'select',
                {
                  className: 'am-input',
                  style: { flex: '1 1 240px' },
                  value:
                    (model && model.modelId) ||
                    (settings && settings.modelId) ||
                    '',
                  disabled: !model || savingSettings,
                  onChange: (event) => changeModel(event.target.value),
                },
                modelOptions.map((option) =>
                  h(
                    'option',
                    {
                      value: option.id,
                      key: option.id,
                    },
                    `${option.label}${option.recommended ? ` · ${t('modelRecommended')}` : ''} · ${option.dim}D · ${option.approxSizeMB}MB`,
                  ),
                ),
              ),
            ),
          ),
          model && h('div', { className: 'am-muted' }, model.note),
          model &&
            h(
              'div',
              { className: 'am-meta' },
              h(
                'span',
                null,
                `${t('modelDim')} ${model.dim} · ${model.pooling}`,
              ),
              h(
                'span',
                null,
                `${t('cachedSize')} ${(model.cacheBytes / 1048576).toFixed(1)} MB`,
              ),
              h(
                'span',
                {
                  style: {
                    color: model.cached
                      ? 'var(--dsw-alias-state-success-primary)'
                      : 'var(--dsw-alias-state-warn-label)',
                  },
                },
                model.cached ? t('modelCached') : t('modelMissing'),
              ),
            ),
          model &&
            h(
              'code',
              { className: 'am-code' },
              `${t('modelDirLabel')}: ${model.cacheDir}`,
            ),
          model &&
            !model.cached &&
            h('div', { className: 'am-muted' }, t('modelManualHint')),
          model &&
            model.error &&
            h('div', { className: 'am-error' }, model.error),
          modelError && h('div', { className: 'am-error' }, modelError),
          reindexRunning &&
            h(
              'div',
              { className: 'am-muted' },
              `${t('modelReindexing')} ${reindex.done}/${reindex.total}`,
            ),
          h(
            'div',
            { className: 'am-actions' },
            model &&
              !model.cached &&
              h(
                'button',
                {
                  className: 'am-btn am-btn-primary',
                  type: 'button',
                  disabled:
                    model.state === 'loading' || model.state === 'downloading',
                  onClick: downloadModelRequest,
                },
                model.state === 'downloading'
                  ? t('modelDownloading')
                  : model.state === 'error'
                    ? t('modelRetryDownload')
                    : t('modelDownload'),
              ),
            (!model || model.cached) &&
              h(
                'button',
                {
                  className: 'am-btn',
                  type: 'button',
                  disabled:
                    !model ||
                    model.state === 'loading' ||
                    model.state === 'downloading',
                  onClick: reloadModel,
                },
                model && model.state === 'error'
                  ? t('modelRetry')
                  : t('modelReload'),
              ),
            h(
              'button',
              {
                className: 'am-btn',
                type: 'button',
                disabled:
                  !model ||
                  !model.cached ||
                  model.state === 'loading' ||
                  model.state === 'downloading' ||
                  reindexRunning,
                onClick: startReindex,
              },
              reindexLabel,
            ),
            h(
              'button',
              { className: 'am-btn', type: 'button', onClick: refreshModel },
              t('modelCheck'),
            ),
          ),
          h('div', { className: 'am-muted' }, t('modelHint')),
        ),
        h(
          'section',
          { className: 'am-card' },
          h(
            'div',
            { className: 'am-row', style: { justifyContent: 'space-between' } },
            h('strong', null, t('autoRecallTitle')),
            h(
              'label',
              { className: 'am-toggle' },
              h('input', {
                type: 'checkbox',
                checked: !!(settings && settings.autoRecall),
                disabled: !settings || savingSettings,
                onChange: (event) => toggleAutoRecall(event.target.checked),
              }),
              h(
                'span',
                null,
                settings && settings.autoRecall
                  ? t('autoRecallOn')
                  : t('autoRecallOff'),
              ),
            ),
          ),
          h('div', { className: 'am-muted' }, t('autoRecallHint')),
        ),
        h(
          'section',
          { className: 'am-card' },
          h(
            'form',
            { className: 'am-row', onSubmit: submitSearch },
            h('input', {
              className: 'am-input',
              placeholder: t('searchPlaceholder'),
              value: query,
              onChange: (event) => setQuery(event.target.value),
            }),
            h(
              'button',
              { className: 'am-btn am-btn-primary', type: 'submit' },
              t('search'),
            ),
            mode === 'search' &&
              h(
                'button',
                {
                  className: 'am-btn',
                  type: 'button',
                  onClick: runDebug,
                  disabled: debugLoading,
                },
                debugLoading ? t('debugLoading') : t('debug'),
              ),
            mode === 'search' &&
              h(
                'button',
                { className: 'am-btn', type: 'button', onClick: backToList },
                t('back'),
              ),
            h(
              'button',
              {
                className: 'am-btn',
                type: 'button',
                onClick: refresh,
                disabled: loading,
              },
              t('refresh'),
            ),
          ),
          debugError && h('div', { className: 'am-error' }, debugError),
        ),
        debug &&
          h(
            'section',
            { className: 'am-card' },
            h(
              'div',
              {
                className: 'am-row',
                style: { justifyContent: 'space-between' },
              },
              h('strong', null, t('debugTitle')),
              h(
                'button',
                {
                  className: 'am-btn',
                  type: 'button',
                  onClick: () => setDebug(null),
                },
                t('cancel'),
              ),
            ),
            h(
              'div',
              { className: 'am-muted' },
              t('debugCounts')
                .replace('{v}', String(debug.counts.vectorHits))
                .replace('{k}', String(debug.counts.keywordHits))
                .replace('{p}', String(debug.counts.passed)),
            ),
            debug.temporalTerms &&
              debug.temporalTerms.length > 0 &&
              h(
                'div',
                { className: 'am-muted' },
                `${t('debugExpanded')}: ${debug.temporalTerms.join(' / ')}`,
              ),
            h(
              'div',
              { className: 'am-list' },
              (debug.candidates || []).map((candidate) =>
                h(
                  'article',
                  {
                    className: 'am-item',
                    key: candidate.id,
                  },
                  h('div', { className: 'am-text' }, candidate.text),
                  h(
                    'div',
                    { className: 'am-meta' },
                    h(
                      'span',
                      { className: 'am-badge' },
                      t(kindLabel(candidate.kind)),
                    ),
                    h(
                      'span',
                      { className: 'am-badge' },
                      t(scopeLabel(candidate.scope)),
                    ),
                    candidate.vectorRank != null &&
                      h('span', null, `V#${candidate.vectorRank}`),
                    candidate.keywordRank != null &&
                      h('span', null, `K#${candidate.keywordRank}`),
                    candidate.similarity != null &&
                      h(
                        'span',
                        null,
                        `${t('similarity')} ${Math.round(candidate.similarity * 100)}%`,
                      ),
                    h(
                      'span',
                      null,
                      `${t('debugRelevance')} ${candidate.relevance.toFixed(2)}`,
                    ),
                    h(
                      'span',
                      null,
                      `${t('debugFinal')} ${candidate.finalScore.toFixed(2)}`,
                    ),
                    h(
                      'span',
                      {
                        className: 'am-badge',
                        style: {
                          color: candidate.passed
                            ? 'var(--dsw-alias-state-success-primary)'
                            : 'var(--dsw-alias-state-warn-label)',
                        },
                      },
                      candidate.passed
                        ? t('debugPassed')
                        : t(reasonLabel(candidate.reason)),
                    ),
                  ),
                ),
              ),
            ),
          ),
        h(
          'section',
          { className: 'am-card' },
          h('strong', null, t('addTitle')),
          h('textarea', {
            className: 'am-textarea',
            placeholder: t('addPlaceholder'),
            value: draftText,
            onChange: (event) => setDraftText(event.target.value),
          }),
          h(
            'div',
            { className: 'am-row' },
            h(
              'label',
              { className: 'am-toggle' },
              h('span', null, t('scopeLabel')),
              h(
                'select',
                {
                  className: 'am-input',
                  style: { flex: '0 0 auto', width: 100 },
                  value: draftScope || 'global',
                  onChange: (event) => setDraftScope(event.target.value),
                },
                h('option', { value: 'project' }, t('scopeProject')),
                h('option', { value: 'global' }, t('scopeGlobal')),
              ),
            ),
            (draftScope || 'global') === 'project' &&
              h(
                'select',
                {
                  className: 'am-input',
                  style: { flex: '1 1 220px' },
                  value: draftProject,
                  onChange: (event) => setDraftProject(event.target.value),
                },
                projects.length === 0 &&
                  h('option', { value: '' }, t('noProjects')),
                projects.map((project) =>
                  h(
                    'option',
                    {
                      value: project.scopeId,
                      key: project.scopeId,
                      title: project.scopeId,
                    },
                    projectLabel(project.scopeId),
                  ),
                ),
              ),
          ),
          h(
            'div',
            { className: 'am-row' },
            h('input', {
              className: 'am-input',
              placeholder: t('metadataPlaceholder'),
              value: draftMeta,
              onChange: (event) => setDraftMeta(event.target.value),
            }),
            h(
              'label',
              { className: 'am-toggle' },
              h('span', null, t('injectLabel')),
              h(
                'select',
                {
                  className: 'am-input',
                  style: { flex: '0 0 auto', width: 110 },
                  value: draftInject,
                  onChange: (event) => setDraftInject(event.target.value),
                },
                h('option', { value: 'never' }, t('injectNever')),
                h('option', { value: 'auto' }, t('injectAuto')),
                h('option', { value: 'always' }, t('injectAlways')),
              ),
            ),
            h(
              'button',
              {
                className: 'am-btn am-btn-primary',
                type: 'button',
                disabled:
                  !draftText.trim() ||
                  ((draftScope || 'global') === 'project' && !draftProject),
                onClick: addMemory,
              },
              t('add'),
            ),
          ),
        ),
        error && h('div', { className: 'am-error' }, error),
        notice && h('div', { className: 'am-notice' }, notice),
        h(
          'section',
          null,
          h(
            'div',
            {
              className: 'am-row',
              style: { justifyContent: 'space-between', marginBottom: 8 },
            },
            h(
              'div',
              { className: 'am-muted' },
              mode === 'search'
                ? t('searchResult').replace('{n}', String(items.length))
                : t('total').replace('{n}', String(total)),
            ),
            mode === 'list' &&
              h(
                'select',
                {
                  className: 'am-input',
                  style: { flex: '0 0 auto', width: 150 },
                  value: kindFilter,
                  onChange: (event) => {
                    setKindFilter(event.target.value);
                    setOffset(0);
                  },
                },
                h('option', { value: '' }, t('kindAll')),
                ['preference', 'fact', 'decision', 'event', 'instruction'].map(
                  (value) =>
                    h('option', { value, key: value }, t(kindLabel(value))),
                ),
              ),
          ),
          busy && h('div', { className: 'am-muted' }, t('loading')),
          !busy &&
            items.length === 0 &&
            h(
              'div',
              { className: 'am-muted' },
              mode === 'search' ? t('noResult') : t('empty'),
            ),
          h('div', { className: 'am-list' }, items.map(renderItem)),
          showPager &&
            h(
              'div',
              { className: 'am-pager' },
              h(
                'button',
                {
                  className: 'am-btn',
                  type: 'button',
                  disabled: offset === 0 || loading,
                  onClick: () => setOffset(Math.max(offset - LIMIT, 0)),
                },
                t('prev'),
              ),
              h(
                'span',
                { className: 'am-muted' },
                `${offset + 1}-${Math.min(offset + items.length, total)} / ${total}`,
              ),
              h(
                'button',
                {
                  className: 'am-btn',
                  type: 'button',
                  disabled: offset + items.length >= total || loading,
                  onClick: () => setOffset(offset + LIMIT),
                },
                t('next'),
              ),
            ),
        ),
      );
    }

    function MemoryPage({ t }) {
      return h(MemorySection, { t });
    }

    // 设置页「记忆」导航图标：由设置壳传入 size 与 active，颜色跟随导航文字
    function MemoryNavIcon({ size }) {
      return h(
        'svg',
        {
          width: size,
          height: size,
          viewBox: '0 0 1024 1024',
          fill: 'currentColor',
          'aria-hidden': 'true',
          focusable: 'false',
        },
        h('path', {
          d: 'M303.5392 51.2C387.9168 51.2 457.6 115.1488 468.0448 197.888a18.5344 18.5344 0 0 1 1.3824 6.8096v653.7216a19.6096 19.6096 0 0 1-3.7888 11.4688c-16.384 75.5712-82.7392 132.1472-162.0992 132.1472-91.5968 0-165.888-75.3664-165.888-168.3456l0.256-7.0656a165.2224 165.2224 0 0 1-14.8992-3.328C34.5344 799.232-17.9456 706.8672 5.76 616.96c8.704-32.8704 26.5728-61.2864 50.4832-82.688A169.8816 169.8816 0 0 1 5.7088 364.4416a166.8608 166.8608 0 0 1 133.4272-122.6752 166.0416 166.0416 0 0 1-1.536-22.1696C137.7024 126.5664 211.9936 51.2 303.5904 51.2z m0 84.1728c-45.7728 0-82.944 37.6832-82.944 84.224 0 16.0256 4.4032 31.2832 12.5952 44.544l-1.536-2.9184a42.5472 42.5472 0 0 1 7.5776 30.208l-0.7168 3.7376 0.3072-1.0752-0.256 1.0752-0.256 1.0752-0.1024 0.6656a43.3664 43.3664 0 0 1-1.3824 4.4032l-0.9216 2.1504a41.0624 41.0624 0 0 1-52.6336 22.3232 82.688 82.688 0 0 0-97.4336 60.416A84.3264 84.3264 0 0 0 144.4608 489.4208c12.2368 3.328 24.6784 3.7888 36.7104 1.4848l8.96-2.2528 4.6592-1.1776a41.4208 41.4208 0 0 1 47.104 29.0816 42.24 42.24 0 0 1-27.4944 52.6336 162.6112 162.6112 0 0 1-56.6784 7.168l-4.864 1.1264-6.3488 1.28c-29.1328 7.168-52.6848 29.8496-60.672 60.1088A84.3264 84.3264 0 0 0 144.4608 741.888c7.7824 2.0992 15.6672 3.072 23.552 2.8672l-5.2736-0.1536 0.1024-0.1536a41.1136 41.1136 0 0 1 57.1904-13.3632 42.496 42.496 0 0 1 15.4624 53.6576l-2.304 4.352a84.48 84.48 0 0 0-12.544 44.544c0 46.4896 37.12 84.1728 82.944 84.1728 45.7728 0 82.944-37.6832 82.944-84.1728v-256.3072c0-58.112-46.4384-105.2672-103.7312-105.2672a41.7792 41.7792 0 0 1-41.472-42.0864c0-23.2448 18.5856-42.0864 41.472-42.0864 38.4 0 74.0864 11.776 103.7312 31.9488V219.5968c0-46.5408-37.1712-84.224-82.944-84.224zM720.6144 51.2c-84.3776 0-154.0608 63.9488-164.5056 146.688a18.5344 18.5344 0 0 0-1.3824 6.8096v653.7216c0 4.1984 1.3824 8.0384 3.7888 11.4688 16.384 75.5712 82.7392 132.1472 162.0992 132.1472 91.5968 0 165.888-75.3664 165.888-168.3456l-0.256-7.0656c4.9664-0.8704 9.984-1.9968 14.8992-3.328 88.4736-24.064 140.9536-116.4288 117.248-206.2848a168.5504 168.5504 0 0 0-50.4832-82.688c45.6704-40.96 67.328-105.984 50.4832-169.8816a166.8608 166.8608 0 0 0-133.4272-122.6752c1.024-7.2704 1.536-14.6944 1.536-22.1696 0-93.0304-74.2912-168.3968-165.888-168.3968z m0 84.1728c45.7728 0 82.944 37.6832 82.944 84.224 0 16.0256-4.4032 31.2832-12.5952 44.544l1.536-2.9184a42.5472 42.5472 0 0 0-7.5776 30.208l0.7168 3.7376-0.3072-1.0752 0.256 1.0752 0.256 1.0752 0.1024 0.6656a43.3664 43.3664 0 0 0 1.3824 4.4032l0.9216 2.1504a41.0624 41.0624 0 0 0 52.6336 22.3232 82.688 82.688 0 0 1 97.4336 60.416 84.3264 84.3264 0 0 1-58.624 103.168 81.2032 81.2032 0 0 1-36.7104 1.4848l-8.96-2.2528-4.6592-1.1776a41.4208 41.4208 0 0 0-47.104 29.0816c-6.656 22.272 5.632 45.824 27.4944 52.6336 18.3808 5.6832 37.5296 8.1408 56.6784 7.168l4.864 1.1264 6.3488 1.28c29.1328 7.168 52.6848 29.8496 60.672 60.1088a84.3264 84.3264 0 0 1-58.624 103.1168c-7.7824 2.0992-15.6672 3.072-23.552 2.8672l5.2736-0.1536-0.1024-0.1536a41.1136 41.1136 0 0 0-57.1904-13.3632 42.496 42.496 0 0 0-15.4624 53.6576l2.304 4.352c8.192 13.2096 12.544 28.5184 12.544 44.544 0 46.4896-37.12 84.1728-82.944 84.1728-45.7728 0-82.944-37.6832-82.944-84.1728v-256.3072c0-58.112 46.4384-105.2672 103.7312-105.2672 22.8864 0 41.472-18.8416 41.472-42.0864a41.7792 41.7792 0 0 0-41.472-42.0864c-38.4 0-74.0864 11.776-103.7312 31.9488V219.5968c0-46.5408 37.1712-84.224 82.944-84.224z',
        }),
      );
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        ctx.effect(
          () => ctx.locale.register(NS, { zh, en }),
          'dsh-lite-memory: locale',
        );
        const t = ctx.locale.bind(NS);
        ctx.slots.inject('settings.section', () =>
          ctx.slots.register(
            {
              name: 'settings.section',
              id: 'memory',
              order: 60,
              label: () => t('nav'),
              locale: NS,
            },
            function MemorySectionPage() {
              return h(MemoryPage, { t });
            },
          ),
        );
        // 用自定义 SVG 替换设置导航的默认齿轮图标，id 必须与 section 一致
        ctx.slots.inject('settings.section.icon', () =>
          ctx.slots.register(
            {
              name: 'settings.section.icon',
              id: 'memory',
              order: 60,
              label: () => t('nav'),
            },
            function MemorySectionIcon(props) {
              return h(MemoryNavIcon, props);
            },
          ),
        );
      },
    };
  },
});
