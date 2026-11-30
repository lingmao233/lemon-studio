export function planProblem(tasks) {
  if (!tasks.length || tasks.length > 20) return "方案应包含 1 到 20 个任务。";
  const ids = new Set();
  for (const task of tasks) {
    if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,39}$/.test(task.id) || ids.has(task.id)) {
      return "任务标识须唯一，最长 40 个字符，以字母或数字开头。";
    }
    if (!task.title.trim() || !task.instructions.trim())
      return `任务 ${task.id} 缺少标题或执行说明。`;
    ids.add(task.id);
  }
  for (const task of tasks) {
    if (task.dependsOn.some((id) => !ids.has(id)))
      return `任务 ${task.id} 引用了不存在的前置任务。`;
  }
  const reachable = new Set();
  for (let pass = 0; pass < tasks.length; pass++) {
    for (const task of tasks) {
      if (task.dependsOn.every((id) => reachable.has(id))) reachable.add(task.id);
    }
  }
  return reachable.size === tasks.length ? null : "任务之间存在循环依赖。";
}

export function readyTasks(tasks, accepted) {
  return tasks.filter(
    (task) => !accepted.includes(task.id) && task.dependsOn.every((id) => accepted.includes(id)),
  );
}

export function replacementProblem(previous, proposed, accepted) {
  const problem = planProblem(proposed);
  if (problem) return problem;
  for (const id of accepted) {
    const before = previous.find((t) => t.id === id);
    const after = proposed.find((t) => t.id === id);
    if (
      !after ||
      before.title !== after.title ||
      before.instructions !== after.instructions ||
      JSON.stringify([...before.dependsOn].sort()) !== JSON.stringify([...after.dependsOn].sort())
    ) {
      return `新方案修改了已经验收的任务 ${id}。`;
    }
  }
  if (!readyTasks(proposed, accepted).length) return "新方案须包含至少一个可以继续执行的任务。";
  return null;
}
