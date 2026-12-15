import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';

function unwrapped(node) {
  while (ts.isParenthesizedExpression(node) || ts.isNonNullExpression(node)
    || ts.isSatisfiesExpression(node)) node = node.expression;
  return node;
}

const assertion = node => ts.isAsExpression(node) || ts.isTypeAssertionExpression(node);
function risk(type, src) {
  if (ts.isParenthesizedTypeNode(type) || ts.isTypeOperatorNode(type)) return risk(type.type, src);
  if (type.kind === ts.SyntaxKind.AnyKeyword || type.kind === ts.SyntaxKind.NeverKeyword) return 'forzado';
  if (ts.isArrayTypeNode(type) || (ts.isTypeReferenceNode(type)
    && ['Array', 'ReadonlyArray'].includes(type.typeName.getText(src)))) return 'arreglo';
  if (ts.isUnionTypeNode(type) || ts.isIntersectionTypeNode(type)) {
    return type.types.map(t => risk(t, src)).find(Boolean);
  }
}

export function casts(file, code) {
  const src = ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true);
  const hits = [];
  function visit(n) {
    if (assertion(n)) {
      const before = unwrapped(n.expression);
      const parse = ts.isCallExpression(before) && unwrapped(before.expression).getText(src).replace(/\s/g, '') === 'JSON.parse';
      const reason = parse ? 'JSON sin validar' : assertion(before) ? 'encadenado' : risk(n.type, src);
      if (reason) hits.push({
        reason, expression: n.getText(src).replaceAll('\r', ''),
        at: file + ':' + (1 + src.getLineAndCharacterOfPosition(n.type.getStart(src)).line),
        critical: parse || n.type.kind === ts.SyntaxKind.AnyKeyword,
      });
    }
    ts.forEachChild(n, visit);
  }
  visit(src);
  return hits;
}

// Complementa el inventario textual. Un cast movido dentro de un archivo
// sigue siendo el mismo, uno duplicado o con otra expresión cuenta como alta.
export function added(file, before, after) {
  const prior = new Map();
  for (const {expression} of casts(file, before)) prior.set(expression, (prior.get(expression) ?? 0) + 1);
  return casts(file, after).filter(({ expression, critical }) => {
    const count = prior.get(expression) ?? 0;
    if (critical || !count) return true;
    prior.set(expression, count - 1);
    return false;
  });
}

const git = (...args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 32e6 });
export function audit(base) {
  if (!base || /^0+$/.test(base)) base = git('rev-parse', 'HEAD^').trim();
  if (!/^[\da-f]{40}$/.test(base)) throw Error('Revisión de comparación inválida');
  const files = [...new Set([...git('diff', '--name-only', '--no-renames', '--diff-filter=AM', '-z', base,
    '--', 'src', 'supabase/functions').split('\0'),
    ...git('ls-files','--others','--exclude-standard','-z','--','src','supabase/functions').split('\0')])].filter(f => /\.[cm]?tsx?$/.test(f)
    && !/(?:^src\/test\/|_test_helpers\/|(?:Fixtures|TestHarness|ContractHarness|_test_support)\.tsx?$|__tests__\/|\.(?:test|spec)\.[cm]?tsx?$|_test\.ts$|\.d\.ts$|\/fixtures\/)/.test(f));
  const existing = new Set(git('ls-tree', '-r', '--name-only', '-z', base, '--', 'src', 'supabase/functions').split('\0'));
  const hits = files.flatMap(file => added(file, existing.has(file) ? git('show', base + ':' + file) : '',
    readFileSync(file, 'utf8')));
  console.log(files.length, 'archivos revisados,', hits.length, 'conversiones de riesgo nuevas o críticas');
  if (hits.length) {
    for (const { at, reason } of hits) console.error(at, reason);
    process.exitCode = 1;
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) audit(process.env.BASE_SHA);
