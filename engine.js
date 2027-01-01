'use strict';
// A path is a union of observed types. Keep the number of parent objects
// separately so a field lost from only some array items is visible too.
function profile(value, paths = new Map(), root = '', level = 0) {
  function visit(item, path, depth) {
    if (depth > 100) throw new Error('Maximum depth is 100');
    const kind = item === null ? 'null' : Array.isArray(item) ? 'array' : typeof item;
    if (!['null','array','object','string','number','boolean'].includes(kind) || (kind === 'number' && !Number.isFinite(item)))
      throw new TypeError('Expected a JSON-compatible value');
    if (!paths.has(path)) paths.set(path, { types: new Set(), seen: 0, objects: 0 });
    const entry = paths.get(path);
    entry.types.add(kind);
    entry.seen++;
    if (kind === 'array') {
      for (const child of item) visit(child, path + '/*', depth + 1);
    } else if (kind === 'object') {
      if (Object.getPrototypeOf(item) !== Object.prototype && Object.getPrototypeOf(item) !== null)
        throw new TypeError('Expected a JSON object');
      entry.objects++;
      for (const [key, child] of Object.entries(item)) {
        const token = key.replaceAll('~', '~0').replaceAll('/', '~1').replaceAll('*', '~2');
        visit(child, path + '/' + token, depth + 1);
      }
    }
  }
  visit(value, root, level);
  return paths;
}

function compare(before, after) {
  return compareProfiles(profile(before), profile(after));
}

function compareProfiles(left, right) {
  const changes = [];
  const labels = entry => entry ? [...entry.types].sort().join(' | ') : '—';
  for (const path of new Set([...left.keys(), ...right.keys()])) {
    const old = left.get(path), next = right.get(path);
    const parent = path.slice(0, path.lastIndexOf('/'));
    const emit = (risk, reason) => changes.push({risk, path, reason, before: labels(old), after: labels(next)});
    if (!old || !next) {
      // Suppress descendants of a wholly added or removed subtree.
      if (!left.has(parent) || !right.has(parent)) continue;
      if (path.endsWith('/*')) emit('review', 'Array sample changed emptiness');
      else if (old) emit('risk', 'Field missing');
      else emit('added', 'New field');
    } else {
      if (labels(old) !== labels(next)) emit('risk', 'Observed types changed');
      if (path && !path.endsWith('/*')) {
        const oldParents = left.get(parent).objects;
        const newParents = right.get(parent).objects;
        if (next.seen * oldParents < old.seen * newParents) {
          changes.push({
            risk: 'review', path, reason: 'Missing in some objects',
            before: labels(old), after: labels(next),
            coverage: {
              before: {present: old.seen, total: oldParents},
              after: {present: next.seen, total: newParents}
            }
          });
        }
      }
    }
  }
  return {paths: left.size, compared: right.size, risks: changes.filter(c => c.risk === 'risk').length, changes};
}

// Each nonblank line is one element of a virtual JSON array.
async function profileLines(file) {
  const stream = require('node:fs').createReadStream(file, {encoding:'utf8'});
  const lines = require('node:readline').createInterface({input:stream, crlfDelay:Infinity});
  const paths = profile([]);
  try {
    for await (const line of lines) {
      if (line.trim()) profile(JSON.parse(line.replace(/^\uFEFF/, '')), paths, '/*', 1);
    }
  } finally {
    lines.close();
    stream.destroy();
  }
  return paths;
}

// A compact path contract, not a general JSON Schema interpreter.
function checkContract(paths, contract) {
  if (!contract || typeof contract !== 'object' || Array.isArray(contract))
    throw TypeError('Expected a path map');
  const errors = [];
  for (const [path, expected] of Object.entries(contract)) {
    if ((path && (!path.startsWith('/') || path.slice(1).split('/').some(
      token => token !== '*' && (token.includes('*') || /~(?![012])/.test(token))))) ||
        !['string','number','boolean','array','object','null'].includes(expected))
      throw TypeError('Invalid path or type');
    const entry = paths.get(path);
    const parent = paths.get(path.slice(0,path.lastIndexOf('/')));
    const missing = !entry || (path && !path.endsWith('/*') &&
      parent && entry.seen < parent.seen);
    if (missing || entry.types.size !== 1 || !entry.types.has(expected)) {
      errors.push({path, expected, observed:entry ? [...entry.types].sort() : [],
        reason:missing ? 'Required field missing' : 'Unexpected type'});
    }
  }
  return errors;
}

async function run(args) {
  const read = file => JSON.parse(require('node:fs').readFileSync(file,'utf8').replace(/^\uFEFF/,''));
  let strict = false, lines = false, contract;
  while (args[0]?.startsWith('--')) {
    const flag = args.shift();
    if (flag === '--fail-on-review') strict = true;
    else if (flag === '--ndjson') lines = true;
    else if (flag === '--schema') contract = read(args.shift());
    else throw Error('Unknown option');
  }
  if (args.length !== 2) throw Error('Expected two files');
  const load = file => lines ? profileLines(file) : profile(read(file));
  const left = await load(args[0]);
  const right = await load(args[1]);
  const result = compareProfiles(left,right);
  if (contract !== undefined) result.violations = checkContract(right,contract);
  console.log(JSON.stringify(result,null,2));
  process.exitCode = result.risks || result.violations?.length ||
    (strict && result.changes.some(c => c.risk === 'review')) ? 1 : 0;
}

if (typeof module !== 'undefined') {
  module.exports = {compare, profile, checkContract, profileLines, compareProfiles};
  if (require.main === module) run(process.argv.slice(2)).catch(() => {
    console.error('Expected valid input (depth <= 100). Usage: node engine.js [--ndjson] [--schema paths.json] [--fail-on-review] old.json new.json');
    process.exitCode = 2;
  });
}
