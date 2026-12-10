// Offline Node fixtures for the native verification scripts. Use the app's
// TypeScript compiler so annotations in production callbacks are supported.
import { readFileSync } from 'node:fs';
import ts from 'typescript';

export function compile(source) {
  return ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  }).outputText;
}

// Evaluate a named screen callback with the same lexical dependencies that
// React supplies, without importing a native view or depending on indentation.
export function screenCallback(path, name) {
  const file = ts.createSourceFile(path, readFileSync(path, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  function find(node) {
    if (ts.isVariableDeclaration(node) && node.name.getText(file) === name) return node.initializer;
    return ts.forEachChild(node, find);
  }
  const expression = find(file);
  if (!expression) throw new Error('Missing callback ' + name);
  const body = compile('const callback = ' + expression.getText(file)) + '\nreturn callback;';
  return (scope) => new Function(...Object.keys(scope), body)(...Object.values(scope));
}
