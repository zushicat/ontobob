export type CommandEnv = { newId: () => string };

export const defaultEnv: CommandEnv = {
  newId: () => crypto.randomUUID(),
};
