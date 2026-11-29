import { z } from "zod";
import type { Task, TaskStore } from "./task-store.ts";
import { title } from "process";
import { text } from "stream/consumers";

export const agentActionSchema=z.discriminatedUnion("action",[
    z.object({
        action:z.literal("create"),
        title: z.string().trim().min(1).max(200),
    }),
    z.object({ action: z.literal("list") }),
    z.object({
        action: z.literal("complete"),
        taskId: z.string().optional(),
        titleHint: z.string().trim().min(1).optional(),
    }),
    z.object({
        action: z.literal("delete"),
        taskId: z.string().optional(),
        titleHint: z.string().trim().min(1).optional(),
    }),
    z.object({
        action: z.literal("clarify"),
        question: z.string().trim().min(1),
    }),
    z.object({
        action: z.literal("answer"),
        text: z.string().trim().min(1),
    }),
])

export type AgentAction = z.infer<typeof agentActionSchema>;

type MatchResult =
  | { kind: "found"; task: Task }
  | { kind: "ambiguous"; candidates: Task[] }
  | { kind: "missing" };

function matchTask(
    all: Task[],
    ref: { taskId?: string; titleHint?: string },
    preferUndone: boolean,
): MatchResult {
  if (ref.taskId) {
    const byId = all.find((task) => task.id === ref.taskId);
    if (byId) return { kind: "found", task: byId };
  }

  const hint = ref.titleHint?.trim();
  if (!hint) return { kind: "missing" };

  let pool = preferUndone ? all.filter((task) => !task.done) : all;
  if (pool.length === 0) pool = all;

  const exact = pool.filter((task) => task.title === hint);
  if (exact.length === 1) return { kind: "found", task: exact[0] };
  if (exact.length > 1) return { kind: "ambiguous", candidates: exact };

  const partial = pool.filter((task) => {
    if (task.title.includes(hint)) return true;
    return hint.length >= 2 && task.title.length >= 2 && hint.includes(task.title);
  });
  if (partial.length === 1) return { kind: "found", task: partial[0] };
  if (partial.length > 1) return { kind: "ambiguous", candidates: partial };

  return { kind: "missing" };
}

function formatList(tasks: Task[]): string {
  if (tasks.length === 0) return "目前没有任务。";
  return [
    `你共有 ${tasks.length} 条任务：`,
    ...tasks.map(
      (task, index) => `${index + 1}. ${task.done ? "[x]" : "[ ]"} ${task.title}`,
    ),
  ].join("\n");
}

function ambiguousReply(candidates: Task[]): string {
  return [
    "有多条任务比较接近，请说明是哪一条：",
    ...candidates.map((task, index) => `${index + 1}. ${task.title}`),
  ].join("\n");
}

export function executeAction(action: AgentAction, tasks: TaskStore): string {
  switch (action.action) {
    case "create": {
      const task = tasks.create(action.title);
      return `已记下：${task.title}`;
    }

    case "list":
      return formatList(tasks.list());

    case "complete": {
      if (!action.taskId && !action.titleHint) {
        return "请告诉我要完成哪一条任务。";
      }
      const match = matchTask(tasks.list(), action, true);
      if (match.kind === "missing") {
        return action.titleHint
          ? `没找到待完成任务“${action.titleHint}”。`
          : "没找到这条任务。";
      }
      if (match.kind === "ambiguous") return ambiguousReply(match.candidates);
      const updated = tasks.update(match.task.id, { done: true });
      return updated ? `已完成：${updated.title}` : "没找到这条任务。";
    }

    case "delete": {
      if (!action.taskId && !action.titleHint) {
        return "请告诉我要删除哪一条任务。";
      }
      const match = matchTask(tasks.list(), action, false);
      if (match.kind === "missing") {
        return action.titleHint
          ? `没找到任务“${action.titleHint}”。`
          : "没找到这条任务。";
      }
      if (match.kind === "ambiguous") return ambiguousReply(match.candidates);
      return tasks.remove(match.task.id)
        ? `已删除：${match.task.title}`
        : "没找到这条任务。";
    }

    case "clarify":
      return action.question;

    case "answer":
      return action.text;
  }
}