import { execFile } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
import { promisify } from 'node:util';
import { ask, dateRange, spinner, type DateRange } from '@onekind/prompts';

const exec = promisify(execFile);

// #region prompt
const { period, format } = await ask('Export {period} as {format}', {
  period: dateRange(),
  format: ['csv', 'json'],
});

const commits = await spinner(
  'Reading commits',
  ({ signal }) => readCommits(period, signal),
  { done: (found) => `Found {${found.length}} commits` },
);
// #endregion prompt

const content = format === 'csv' ? toCsv(commits) : toJson(commits);
await writeFile(`commits.${format}`, content);

type Commit = { hash: string; date: string; subject: string };

async function readCommits({ from, to }: DateRange, signal: AbortSignal) {
  const args = [
    'log',
    `--since=${from}T00:00:00`,
    `--until=${to}T23:59:59`,
    '--pretty=%h%x09%as%x09%s',
  ];
  const { stdout } = await exec('git', args, { signal });

  return stdout.split('\n').filter(Boolean).map(toCommit);
}

function toCommit(line: string): Commit {
  const [hash = '', date = '', ...subject] = line.split('\t');
  return { hash, date, subject: subject.join('\t') };
}

function toJson(commits: Commit[]) {
  return JSON.stringify(commits, null, 2);
}

function toCsv(commits: Commit[]) {
  const quote = (cell: string) => `"${cell.replaceAll('"', '""')}"`;
  const toRow = (commit: Commit) => Object.values(commit).map(quote).join(',');

  return commits.map(toRow).join('\n');
}
