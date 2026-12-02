import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseAppVersionCommand } from './app-version.js';

test('/appversion arguments', () => {
  assert.deepEqual(parseAppVersionCommand(''), { kind: 'SHOW' });
  assert.deepEqual(parseAppVersionCommand('  '), { kind: 'SHOW' });
  assert.deepEqual(parseAppVersionCommand('27'), { kind: 'SET', latest: 27 });
  assert.deepEqual(parseAppVersionCommand('27 25'), { kind: 'SET', latest: 27, min: 25 });
  assert.deepEqual(parseAppVersionCommand('27 27'), { kind: 'SET', latest: 27, min: 27 });
  assert.deepEqual(parseAppVersionCommand('off'), { kind: 'CLEAR' });
  assert.deepEqual(parseAppVersionCommand('OFF'), { kind: 'CLEAR' });
  for (const bad of ['25 27', 'abc', '0', '-3', '2.3.1', '27 x', '1 2 3', '99999999999']) {
    assert.equal(parseAppVersionCommand(bad).kind, 'INVALID', bad);
  }
});
