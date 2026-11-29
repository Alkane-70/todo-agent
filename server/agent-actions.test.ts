import assert from "node:assert/strict";
import { test } from "node:test";
import { executeAction } from "./agent-actions.ts";
import type { Task, TaskStore } from "./task-store.ts";

function memoryStore(initial: Task[] = []): TaskStore {
  let tasks = [...initial];
  return {
    list: () => tasks,
    create(title) {
      const task = { id: String(tasks.length + 1), title, done: false };
      tasks.push(task);
      return task;
    },
    update(id, changes) {
      const task = tasks.find((item) => item.id === id);
      if (!task) return undefined;
      Object.assign(task, changes);
      return task;
    },
    remove(id) {
      const before = tasks.length;
      tasks = tasks.filter((task) => task.id !== id);
      return tasks.length !== before;
    },
  };
}

test("创建、列出、完成、删除", () => {
  const store = memoryStore();

  assert.equal(
    executeAction({ action: "create", title: "买牛奶" }, store),
    "已记下：买牛奶",
  );
  assert.equal(
    executeAction({ action: "create", title: "取快递" }, store),
    "已记下：取快递",
  );
  assert.match(executeAction({ action: "list" }, store), /买牛奶[\s\S]*取快递/);

  assert.equal(
    executeAction({ action: "complete", titleHint: "牛奶" }, store),
    "已完成：买牛奶",
  );
  assert.match(executeAction({ action: "list" }, store), /\[x\] 买牛奶/);

  assert.equal(
    executeAction({ action: "delete", titleHint: "取快递" }, store),
    "已删除：取快递",
  );
  assert.doesNotMatch(executeAction({ action: "list" }, store), /取快递/);
});

test("多个候选时追问，不误操作", () => {
  const store = memoryStore([
    { id: "1", title: "买牛奶", done: false },
    { id: "2", title: "买牛奶回家", done: false },
  ]);

  const reply = executeAction({ action: "complete", titleHint: "牛奶" }, store);
  assert.match(reply, /哪一条/);
  assert.equal(store.list().filter((task) => task.done).length, 0);
});

test("找不到任务时给出提示", () => {
  const store = memoryStore();
  assert.match(
    executeAction({ action: "delete", titleHint: "不存在的任务" }, store),
    /没找到/,
  );
});

test("空列表返回提示", () => {
  const store = memoryStore();
  assert.equal(executeAction({ action: "list" }, store), "目前没有任务。");
});