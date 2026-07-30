import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

const source = await readFile('scripts/generate-portal-filter-typography-manifest.ps1', 'utf8');
const focusedContractsSource = await readFile('scripts/run-portal-filter-typography-focused-contracts.ps1', 'utf8');
const logMetadataSource = await readFile('scripts/verification-log-metadata.psm1', 'utf8');

assert.doesNotMatch(
  source,
  /\$previous|previous\.files/,
  'verification manifest must be generated from the declared scope, never inherited from an older manifest',
);
assert.match(
  source,
  /Get-ChildItem[\s\S]*portal-filter-typography-consistency/,
  'verification manifest must enumerate the complete task evidence directory',
);
assert.match(source, /acceptance\.json/, 'manifest scope must bind acceptance.json');
assert.match(source, /phase-a-data-revision-atomic\.json/, 'manifest scope must bind data-revision atomic evidence');
assert.match(source, /data-revision-atomic\.log/, 'manifest must bind the command log for data-revision atomic QA');
assert.match(source, /\.png/, 'manifest scope must bind rendered screenshot evidence');
assert.match(
  source,
  /verification-manifest\.json[\s\S]*(?:-ne|!=)/,
  'manifest must exclude its own output to avoid a circular hash',
);
assert.match(
  logMetadataSource,
  /Missing STARTED_AT|startedAt.*throw/is,
  'every verification log must carry a start timestamp',
);
assert.match(
  logMetadataSource,
  /Missing FINISHED_AT|finishedAt.*throw/is,
  'every verification log must carry a finish timestamp',
);
assert.match(
  source,
  /verification-log-metadata\.psm1/,
  'manifest generation must use the executable log-metadata validator',
);

const tempDirectory = await mkdtemp(join(tmpdir(), 'bi-verification-log-'));
const logPath = join(tempDirectory, 'verification.log');
const modulePath = resolve('scripts/verification-log-metadata.psm1');
const expectedCommand = "pwsh -NoLogo -NoProfile -Command 'node tools/example.test.mjs'";
const expectedCwd = resolve('.');
const expectedEnvironment = '{"MODE":"strict"}';
const validLog = [
  `COMMAND ${expectedCommand}`,
  `CWD ${expectedCwd}`,
  `ENV ${expectedEnvironment}`,
  'STARTED_AT 2026-07-30T08:00:00.0000000+08:00',
  'FINISHED_AT 2026-07-30T08:00:02.0000000+08:00',
  'DURATION_SECONDS 2',
  '',
  'test output',
  'EXIT_CODE 0',
].join('\n');

function quotedPowerShell(value) {
  return `'${String(value).replaceAll("'", "''")}'`;
}

async function validateLog(logText, overrides = {}) {
  await writeFile(logPath, logText, 'utf8');
  const command = overrides.command ?? expectedCommand;
  const cwd = overrides.cwd ?? expectedCwd;
  const environment = overrides.environment ?? expectedEnvironment;
  const script = [
    `Import-Module -Force ${quotedPowerShell(modulePath)}`,
    `$result = Read-VerificationLogMetadata -LogPath ${quotedPowerShell(logPath)} -ExpectedCommand ${quotedPowerShell(command)} -ExpectedWorkingDirectory ${quotedPowerShell(cwd)} -ExpectedEnvironmentJson ${quotedPowerShell(environment)}`,
    '$result | ConvertTo-Json -Depth 10 -Compress',
  ].join('\n');
  return spawnSync('pwsh', ['-NoLogo', '-NoProfile', '-Command', script], {
    cwd: resolve('.'),
    encoding: 'utf8',
  });
}

try {
  const valid = await validateLog(validLog);
  assert.equal(valid.status, 0, `valid verification log must pass: ${valid.stdout}\n${valid.stderr}`);
  assert.equal(valid.stderr.trim(), '', `valid verification log must not emit errors: ${valid.stderr}`);
  const parsed = JSON.parse(valid.stdout.trim());
  assert.ok(parsed, `valid verification log must return metadata: ${valid.stdout}`);
  assert.equal(parsed.command, expectedCommand);
  assert.equal(parsed.cwd, expectedCwd);
  assert.deepEqual(parsed.environment, { MODE: 'strict' });
  assert.equal(parsed.durationSeconds, 2);

  for (const [label, logText, overrides, expectedMessage] of [
    ['command mismatch', validLog, { command: `${expectedCommand} --wrong` }, 'COMMAND mismatch'],
    ['cwd mismatch', validLog, { cwd: join(expectedCwd, 'wrong') }, 'CWD mismatch'],
    ['environment mismatch', validLog, { environment: '{"MODE":"wrong"}' }, 'ENV mismatch'],
    ['duplicate header', validLog.replace(`CWD ${expectedCwd}`, `COMMAND duplicate\nCWD ${expectedCwd}`), {}, 'COMMAND header'],
    ['reversed timestamps', validLog.replace('FINISHED_AT 2026-07-30T08:00:02.0000000+08:00', 'FINISHED_AT 2026-07-30T07:59:59.0000000+08:00'), {}, 'FINISHED_AT'],
    ['duration mismatch', validLog.replace('DURATION_SECONDS 2', 'DURATION_SECONDS 9'), {}, 'DURATION_SECONDS mismatch'],
  ]) {
    const result = await validateLog(logText, overrides);
    assert.notEqual(result.status, 0, `${label} must be rejected`);
    assert.match(`${result.stdout}\n${result.stderr}`, new RegExp(expectedMessage, 'i'), `${label} must explain the rejected field`);
  }
} finally {
  await rm(tempDirectory, { recursive: true, force: true });
}
for (const contract of [
  'tools/chartRenderedMeasurement.test.mjs',
  'tools/gaugeDisplay.test.mjs',
  'tools/dashboardTypographyRenderedText.test.mjs',
  'tools/portalDataRevisionAtomicQa.test.mjs',
  'tools/portalPublishActivationQa.test.mjs',
  'tools/portalFilterTypographyManifest.test.mjs',
]) {
  assert.ok(focusedContractsSource.includes(contract), `focused verification must include ${contract}`);
}

console.log('portal filter typography manifest contract passed');
