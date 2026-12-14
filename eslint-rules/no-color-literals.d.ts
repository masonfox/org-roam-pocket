import type { ESLint, Rule } from 'eslint';

export function findColorLiterals(text: string): { index: number; literal: string }[];
export const noColorLiterals: Rule.RuleModule;
declare const plugin: ESLint.Plugin;
export default plugin;
