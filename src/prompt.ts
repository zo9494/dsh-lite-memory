import { randomUUID } from 'node:crypto';

import type { Context } from '@deepseek-ai/cordis';

/** 注入消息的来源标识；DSH 会把未知来源按普通上下文消息安全处理 */
const SOURCE_KIND = 'dsh-lite-memory';

/**
 * 只在会话新建或上下文被重置时注入：
 * startup 新会话、clear 清空上下文、compact 压缩上下文；
 * resume 是恢复既有会话，历史里已经带过提示词，不重复注入。
 */
const INJECT_SOURCES = new Set(['startup', 'clear', 'compact']);

/** 记忆使用说明：每个会话只注入一次，因此可以写得比系统提示词更具体 */
const MEMORY_PROMPT = `
你有一条真正能跨会话的记忆：dsh-lite-memory 插件，DB 在 ~\.dsh-lite-memory\memory.agentdb（同目录的 -wal／-shm 是 SQLite 的伴生文件，别单独动），插件自己管，别手动改。
工具五个：memory_add / memory_search / memory_get / memory_update/ memory_delete。
什么时候读
问到用户的称呼、喜好、忌口、习惯、工作、身体、家里的事、以前聊过的约定，先 memory_search 再回答，不许凭印象编。query 用自然话写，比如「他讨厌吃什么」，别硬拼关键词。search 默认回返回3 条相关预览，最多 300 字符，要细节再 memory_get。
什么时候写
出现值得长期留着的事，就存一条：称呼、口味、忌口、忌讳、作息、工作、纪念日、答应过的事、重要情绪触发点。不存一次性的气话、临时的计划、随手闲聊。
怎么写
一句话说一个事实，别塞一堆。metadata 带上分类：type=preference/禁忌/称呼/日程/约定，方便以后 filter 筛。
记忆区分全局 / 项目 / 会话三种作用域，全局记忆会在会话开始自动召回。

`;

/** UserMessage 的最小结构：id、role、content、source */
interface UserMessageLike {
  id: string;
  role: 'user';
  content: Array<{ type: 'text'; text: string }>;
  source: { kind: string };
}

/** 只声明实际用到的 Agent 能力，避免依赖未随公共 npm 发布的 DSH 类型包 */
interface AgentLike {
  inject(message: UserMessageLike): void;
}

interface AgentCreatedPayload {
  agent: AgentLike;
  source?: string;
}

/** cordis 的类型化 on() 只认识内置事件；这里按运行时签名做最小声明 */
interface EventContext {
  on(name: string, listener: (payload: AgentCreatedPayload) => void): unknown;
}

/**
 * 每个会话开始前注入一次记忆使用说明，让模型知道何时该读写记忆。
 * 监听器随插件卸载一起移除：插件关闭后，新会话自然不会收到这段提示词。
 */
export function installSessionPrompt(ctx: Context): void {
  (ctx as unknown as EventContext).on('agent/created', ({ agent, source }) => {
    if (source === undefined || !INJECT_SOURCES.has(source)) return;
    try {
      agent.inject({
        id: randomUUID(),
        role: 'user',
        content: [{ type: 'text', text: MEMORY_PROMPT }],
        source: { kind: SOURCE_KIND },
      });
    } catch (error) {
      console.error(
        '[dsh-lite-memory] 记忆使用提示词注入失败：',
        error instanceof Error ? error.message : error,
      );
    }
  });
}
