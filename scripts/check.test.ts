import { expect, test } from 'bun:test';
import { checkReport, required } from './check';

test('each required test has exactly one passing result with assertions', () => {
  const [first, ...rest] = required.map(
    ([file, suite, name]) =>
      `<testcase file="${file}" classname="${suite}" name="${name}" assertions="1" />`,
  );
  const report = (cases: string) => `<testsuite>${cases}${rest.join('')}</testsuite>`;
  const skipped = first.replace('/>', '><skipped /></testcase>');
  expect(() => checkReport(report(first))).not.toThrow();
  for (const cases of ['', first + first, first + skipped, skipped + first]) {
    expect(() => checkReport(report(cases))).toThrow('Expected one result');
  }
  for (const trial of [skipped, first.replace('assertions="1"', 'assertions="0"')]) {
    expect(() => checkReport(report(trial))).toThrow('Expected pass');
  }
});
