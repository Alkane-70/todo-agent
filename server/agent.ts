import type { ChatCompletionMessageParam } from "openai/resources/chat/completions";
import type { ChatMessage } from "../shared/chat.ts";
import {
  agentActionSchema,
  executeAction,
  type AgentAction,
} from "./agent-actions.ts";
import { getModelClient, model } from "./model.ts";
import type { Task, TaskStore } from "./task-store.ts";

export type { ChatMessage } from "../shared/chat.ts";

const HISTORY_LIMIT = 20;
// 从这里开始实现智能体。messages 包含本轮对话历史，最后一条是最新的用户消息。
// export async function reply(_messages: ChatMessage[]): Promise<string> {
//   return "你好，欢迎使用小明智能体";
// }

function systemPrompt(tasks: Task[]): string {
  const snapshot = tasks.map(({ id, title, done }) => ({ id, title, done }));
  return `你是“小明智能体”，一个中文待办清单助手。你只能输出一个 JSON 对象，不要输出 Markdown 代码块、解释或多余文字。

当前任务列表（JSON）：
${JSON.stringify(snapshot)}

根据用户最新消息和对话历史，选择以下动作之一：
- {"action":"create","title":"任务标题"}：创建任务。title 只保留任务本身，去掉“帮我记一下”“提醒我”“再记一条”“记一下”等指令词，长度 1 到 200。
- {"action":"list"}：查看全部任务。
- {"action":"complete","taskId":"任务 id 或省略","titleHint":"标题关键词或省略"}：标记完成。能确定任务时优先填 taskId；不完全确定时填 titleHint，也可以两个都给。
- {"action":"delete","taskId":"任务 id 或省略","titleHint":"标题关键词或省略"}：删除任务。规则同上。
- {"action":"clarify","question":"要追问的问题"}：信息不足或存在多个候选任务时使用。
- {"action":"answer","text":"回答内容"}：与任务无关的普通回答。

规则：
1. 只能使用上面列出的任务 id，不要编造 id。
2. 用户指代不明确，或标题匹配到多个任务时，用 clarify 追问，不要猜。
3. 不要把“牛奶买好了”里的“买好了”放进 titleHint；应输出 titleHint:"牛奶"。
4. 用户说“看看清单”“我有哪些任务”时用 list。
5. 只输出 JSON。

示例：
用户：帮我记一下买牛奶 -> {"action":"create","title":"买牛奶"}
用户：我有哪些任务？ -> {"action":"list"}
用户：牛奶买好了 -> {"action":"complete","titleHint":"牛奶"}
用户：取快递这条删掉吧 -> {"action":"delete","titleHint":"取快递"}`;
}

function parseAction(raw: string): AgentAction | undefined {
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start === -1 || end <= start) return undefined;

  try {
    const parsed = JSON.parse(raw.slice(start, end + 1));
    const result = agentActionSchema.safeParse(parsed);
    return result.success ? result.data : undefined;
  } catch {
    return undefined;
  }
}

export function createAgentReply(tasks: TaskStore) {
  return async function reply(messages: ChatMessage[]): Promise<string> {
    try {
      const client = getModelClient();
      const history: ChatCompletionMessageParam[] = messages
        .slice(-HISTORY_LIMIT)
        .map(({ role, content }) => ({ role, content }));

      const completion = await client.chat.completions.create({
        model,
        temperature: 0,
        messages: [
          { role: "system", content: systemPrompt(tasks.list()) },
          ...history,
        ],
      });

      const raw = completion.choices[0]?.message?.content ?? "";
      const action = parseAction(raw);
      if (!action) {
        return "我没太理解，请换种说法，例如“帮我记一下买牛奶”。";
      }
      return executeAction(action, tasks);
    } catch (error) {
      console.error(
        "小明调用模型失败：",
        error instanceof Error ? error.message : error,
      );
      const message = error instanceof Error ? error.message : "";
      if (message.includes("DEEPSEEK_API_KEY")) {
        return "请在 .env 中设置 DEEPSEEK_API_KEY 后重启服务。";
      }
      return "小明暂时无法回复，请稍后重试。";
    }
  };
}