let command = "bb tasks";

export function tasksCliCommand(): string {
  return command;
}

export function configureTasksCliCommand(next: string): void {
  command = next;
}
