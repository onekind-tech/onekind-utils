// What the tables on the Options page are generated from.
import type { date, FlowOptions, number, password, RunOptions, select, StepOptions, TaskOptions, text } from '@onekind/prompts';

export type { AgentOptions, AskOptions, CountContext, ThemeOptions } from '@onekind/prompts';
type Answers = Record<string, unknown>;
type Result = unknown;
export type Run = RunOptions<Answers, Result>;
export type Flow = Pick<FlowOptions<Result>, 'done'>;
export type Step = StepOptions<Result>;
export type Task = Pick<TaskOptions<Result>, 'done'>;
export type TextOptions = NonNullable<Parameters<typeof text>[0]>;
export type NumberOptions = NonNullable<Parameters<typeof number>[0]>;
export type PasswordOptions = NonNullable<Parameters<typeof password>[0]>;
export type SelectOptions = NonNullable<Parameters<typeof select<string, boolean>>[1]>;
export type DateOptions = NonNullable<Parameters<typeof date>[0]>;
