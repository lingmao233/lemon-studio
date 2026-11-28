export function planProblem(tasks) {
  if (!tasks.length || tasks.length > 20) return "A plan must contain 1 to 20 tasks.";
  const ids = new Set();
  for (const task of tasks) {
    if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,39}$/.test(task.id) || ids.has(task.id)) {
      return "Each task needs a unique, short alphanumeric ID.";
    }
    if (!task.title.trim() || !task.instructions.trim())
      return `Task ${task.id} has no title or instructions.`;
    ids.add(task.id);
  }
  for (const task of tasks) {
    if (task.dependsOn.some((id) => !ids.has(id)))
      return `Task ${task.id} names an unknown dependency.`;
  }
  const reachable = new Set();
  for (let pass = 0; pass < tasks.length; pass++) {
    for (const task of tasks) {
      if (task.dependsOn.every((id) => reachable.has(id))) reachable.add(task.id);
    }
  }
  return reachable.size === tasks.length ? null : "The plan has a dependency cycle.";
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
      return `The replacement plan changes already accepted task ${id}.`;
    }
  }
  if (!readyTasks(proposed, accepted).length)
    return "The replacement plan must identify at least one remaining task.";
  return null;
}
