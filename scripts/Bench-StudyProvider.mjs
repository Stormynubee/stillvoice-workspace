import { isDeepStrictEqual } from 'node:util';
import { createStudyProvider, STUDY_PROVIDER_MODELS as models } from '../desktop/study-provider.mjs';
import { studyProviderCases as cases } from '../tests/fixtures/study-provider-bench.mjs';

const budget = { timeoutMs: 10_000, maxTokens: 512 };
const requests = cases.length * models.length;
const usage = `Usage:
  node scripts/Bench-StudyProvider.mjs --offline
      Score the deterministic parser. No key or network.
  node scripts/Bench-StudyProvider.mjs --paid --endpoint=provider|moat
      Compare both models to the local parser; up to ${requests} paid requests.
  node scripts/Bench-StudyProvider.mjs --check --endpoint=provider|moat --model=${models[0]}|${models[1]}
      Check one endpoint/model with one harmless, potentially paid request.

Paid modes use COMMAND_CODE_API_KEY from your own environment, never a CLI argument.
They send only synthetic English instructions (maximum ${budget.maxTokens} output tokens per request).
Choose one value at each |. MOAT uses the official inference endpoint.`;

function parseArgs(argv) {
  const [mode = '--help', ...args] = argv;
  if (['--help', '--offline'].includes(mode)) return args.length ? null : { mode };
  if (!['--paid', '--check'].includes(mode) || args.length !== (mode === '--check' ? 2 : 1)) return null;
  const endpoint = args.find(arg => arg.startsWith('--endpoint='))?.slice('--endpoint='.length);
  const model = args.find(arg => arg.startsWith('--model='))?.slice('--model='.length);
  if (!['provider', 'moat'].includes(endpoint) || (mode === '--check' && !models.includes(model))) return null;
  return { mode, endpoint, model };
}

function score(expected, actual) {
  if (isDeepStrictEqual(actual, expected)) return 'exact';
  if (expected === null) return 'unexpected action';
  return actual === null ? 'unneeded clarification' : 'wrong action';
}

function printReport(label, rows) {
  const count = status => rows.filter(row => row.status === status).length;
  const times = rows.map(row => row.ms).filter(Number.isFinite).sort((a, b) => a - b);
  const percentile = fraction => Math.round(times[Math.ceil(times.length * fraction) - 1]);
  const latency = times.length ? `; latency p50 ${percentile(0.5)} ms, p95 ${percentile(0.95)} ms` : '';
  console.log(`${label}: ${count('exact')}/${cases.length} exact; ${count('unexpected action')} unexpected actions on null cases; `
    + `${count('unneeded clarification')} unneeded clarifications; ${count('wrong action')} wrong actions; `
    + `${count('invalid response')} invalid responses${latency}`);
  for (const { id, status } of rows) {
    if (status !== 'exact') console.log(`  ${id}: ${status}`);
  }
}

function describeFailure(error) {
  switch (error?.code) {
    case 'HTTP_ERROR':
      return `HTTP ${error.status ?? 'error'}${[401, 403, 404].includes(error.status)
        ? ' (check the selected endpoint, model access, and credential)' : ''}`;
    case 'INVALID_INPUT': return 'invalid provider input or credential format';
    case 'INVALID_RESPONSE': return 'invalid model response';
    case 'RESPONSE_TOO_LARGE': return 'response exceeded its byte limit';
    case 'TIMEOUT': return 'request timed out';
    case 'NETWORK_ERROR': return 'network error';
    default: return 'unexpected provider failure';
  }
}

async function main(argv) {
  const config = parseArgs(argv);
  if (!config) {
    console.error(`Invalid benchmark options.\n${usage}`);
    return 2;
  }
  const { mode, endpoint, model } = config;
  if (mode === '--help') {
    console.log(usage);
    return 0;
  }

  if (mode !== '--check') {
    try {
      const { parseStudyCommand } = await import('../src/core/study-bridge.mjs');
      printReport('Deterministic parser', cases.map(({ id, text, expected }) => ({
        id, status: score(expected, parseStudyCommand(text)),
      })));
    } catch {
      console.error('Could not run the local parseStudyCommand baseline.');
      return 1;
    }
    if (mode === '--offline') return 0;
  }

  const key = process.env.COMMAND_CODE_API_KEY;
  if (!key) {
    console.error('COMMAND_CODE_API_KEY is not set in your environment.');
    return 2;
  }
  const provider = createStudyProvider(budget);
  if (mode === '--check') {
    try {
      const action = await provider.propose({ key, endpoint, model, text: 'Open Study.' });
      if (score({ kind: 'open', view: 'study' }, action) === 'exact') {
        console.log(`${endpoint}/${model}: harmless chat completion passed.`);
        return 0;
      }
      console.error(`${endpoint}/${model}: completed the request but did not return the expected action.`);
    } catch (error) {
      console.error(`${endpoint}/${model}: check failed (${describeFailure(error)}).`);
    }
    return 1;
  }

  console.log(`Running up to ${requests} paid requests on ${endpoint}. No retries.`);
  for (const candidate of models) {
    const rows = [];
    for (const { id, text, expected } of cases) {
      const start = performance.now();
      let status;
      try {
        status = score(expected, await provider.propose({ key, endpoint, model: candidate, text }));
      } catch (error) {
        if (error?.code === 'INVALID_RESPONSE') status = 'invalid response';
        else {
          console.error(`${candidate}: stopped at ${id} (${describeFailure(error)}).`);
          return 1;
        }
      }
      rows.push({ id, status, ms: performance.now() - start });
    }
    printReport(candidate, rows);
  }
  return 0;
}

process.exitCode = await main(process.argv.slice(2));
