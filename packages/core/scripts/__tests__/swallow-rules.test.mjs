import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import {
  BUCKET_ORDER,
  EXCLUDED_BUCKETS,
  bucketOf,
  digestOf,
  failureShape,
  keyOf,
  literalLike,
  normalText,
  observableIn,
  surplus,
  swallowSiteOf,
  textOf,
} from '../../../../scripts/swallow-rules.mjs';

function sourceOf(code) {
  return ts.createSourceFile('probe.ts', code, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
}

function catchOf(code) {
  const sf = sourceOf(code);
  let clause;
  const visit = (node) => {
    if (ts.isCatchClause(node)) clause = node;
    ts.forEachChild(node, visit);
  };
  visit(sf);
  if (clause === undefined) throw new Error('probe has no catch clause');
  return { sf, clause };
}

function expressionOf(text) {
  const sf = sourceOf(`const probe = ${text};`);
  const declaration = sf.statements[0].declarationList.declarations[0];
  return { sf, expression: declaration.initializer };
}

describe('observableIn', () => {
  it('throw、可观察调用、日志调用、问题列表 push 与控制台 / process 写入都算已处理', () => {
    const handled = [
      'try {} catch (error) { throw error; }',
      'try {} catch (error) { console.error(error); }',
      'try {} catch (error) { logger.warn(error); }',
      'try {} catch { reportProblem("x"); }',
      'try {} catch { problems.push("x"); }',
      'try {} catch { process.exitCode = 1; }',
    ];
    for (const code of handled) {
      const { sf, clause } = catchOf(code);
      expect(observableIn(clause.block, sf), code).toBe(true);
    }
  });

  it('空 catch、return、普通赋值、无关 push 都不算已处理', () => {
    const swallowed = [
      'try {} catch {}',
      'try {} catch { return null; }',
      'try {} catch { x = 1; }',
      'try {} catch { items.push("x"); }',
      'try {} catch { foo(); }',
    ];
    for (const code of swallowed) {
      const { sf, clause } = catchOf(code);
      expect(observableIn(clause.block, sf), code).toBe(false);
    }
  });
});

describe('literalLike / failureShape', () => {
  it('字面量、容器、箭头函数认作 literal；调用与非字面量属性不认', () => {
    for (const text of ['null', "'x'", '42', 'true', '[]', "[1, 'a']", '{ ok: true }', '() => 1', 'void 0']) {
      const { sf, expression } = expressionOf(text);
      expect(literalLike(expression, sf), text).toBe(true);
    }
    for (const text of ['compute()', '{ x: compute() }', 'undefined', '[...items]']) {
      const { sf, expression } = expressionOf(text);
      expect(literalLike(expression, sf), text).toBe(false);
    }
  });

  it('失败形状：reason / ok:false / kind 失败 / fail 调用等', () => {
    for (const text of [
      "{ reason: 'x' }",
      '{ ok: false }',
      '{ success: false }',
      '{ verified: false }',
      "{ kind: 'error' }",
      "{ kind: 'failed' }",
      "{ status: 'error' }",
      "{ kind: 'corrupt' }",
      "{ kind: 'unreadable' }",
      "fail('x')",
      "problem('x')",
      "invalid('x')",
      "refuse('x')",
    ]) {
      const { expression } = expressionOf(text);
      expect(failureShape(expression), text).toBe(true);
    }
    for (const text of ['{ ok: true }', "done('x')", 'null']) {
      const { expression } = expressionOf(text);
      expect(failureShape(expression), text).toBe(false);
    }
  });
});

describe('bucketOf', () => {
  it('每个桶各一条合成 catch 语句', () => {
    const cases = [
      ['try {} catch {}', 'empty'],
      ['try {} catch { continue; }', 'control'],
      ['try {} catch { break; }', 'control'],
      ['try {} catch { x = 1; }', 'assign-only'],
      ['try {} catch { foo(); }', 'other'],
      ['() => { try {} catch { return null; } }', 'return-literal'],
      ['() => { try {} catch { return; } }', 'return-literal'],
      ['() => { try {} catch { return pick(); } }', 'return-other'],
      ['() => { try {} catch { return { ok: false }; } }', 'failure-return'],
      ['() => { try {} catch { return { ok: false }; return 1; } }', 'return-other'],
    ];
    for (const [code, bucket] of cases) {
      const { sf, clause } = catchOf(code);
      expect(bucketOf(clause.block.statements, undefined, sf), code).toBe(bucket);
    }
  });

  it('点 catch 的表达式体按 failure / literal / other 归桶', () => {
    const failure = expressionOf('() => ({ ok: false })');
    expect(bucketOf([], failure.expression.body, failure.sf)).toBe('failure-return');
    const literal = expressionOf('() => 1');
    expect(bucketOf([], literal.expression.body, literal.sf)).toBe('return-literal');
    const other = expressionOf('() => compute()');
    expect(bucketOf([], other.expression.body, other.sf)).toBe('return-other');
  });

  it('非字面量 / 失败形状的表达式哨兵不误判', () => {
    const value = expressionOf("pick('x')");
    expect(bucketOf([], value.expression, value.sf)).toBe('return-other');
  });
});

describe('swallowSiteOf / keyOf / surplus', () => {
  it('站点按文件 × 形态计数：空白归一、digest 稳定、failure-return 不入账', () => {
    expect(normalText('{\n  return null;\n}')).toBe('{ return null; }');
    expect(digestOf('a  b')).toBe(digestOf('a b'));
    const first = swallowSiteOf({
      file: 'src/a.ts',
      line: 1,
      kind: 'catch',
      body: '{\n  return null;\n}',
      bucket: 'return-literal',
    });
    const second = swallowSiteOf({
      file: 'src/a.ts',
      line: 3,
      kind: 'catch',
      body: '{ return null; }',
      bucket: 'return-literal',
    });
    expect(first).toMatchObject({ file: 'src/a.ts', line: 1, kind: 'catch', bucket: 'return-literal' });
    expect(first.digest).toBe(second.digest);
    expect(keyOf(first)).toBe(`src/a.ts|catch|${first.digest}`);
    expect(
      swallowSiteOf({ file: 'src/a.ts', line: 1, kind: 'catch', body: '{}', bucket: 'failure-return' }),
    ).toBeUndefined();
    expect(swallowSiteOf({ file: 'src/a.ts', line: 1, kind: 'dotcatch', body: '', bucket: 'empty' })).toBeDefined();
  });

  it('surplus 只把超出基线计数的站点算新增', () => {
    const one = { file: 'a.ts', line: 1, kind: 'catch', bucket: 'empty', shape: '{}', digest: digestOf('{}') };
    const duplicate = { ...one, line: 9 };
    const otherFile = { ...one, file: 'b.ts' };
    const baseline = { [keyOf(one)]: 1 };
    expect(surplus([one], baseline)).toEqual([]);
    expect(surplus([one, duplicate], baseline)).toEqual([duplicate]);
    expect(surplus([one, otherFile], baseline)).toEqual([otherFile]);
    expect(surplus([one], {})).toEqual([one]);
  });
});

describe('词表与桶常量', () => {
  it('六个桶顺序稳定，failure-return 单独排除', () => {
    expect(BUCKET_ORDER).toEqual(['empty', 'return-literal', 'return-other', 'assign-only', 'control', 'other']);
    expect([...EXCLUDED_BUCKETS]).toEqual(['failure-return']);
    const { sf } = catchOf('try {} catch {}');
    expect(textOf(sf.statements[0], sf)).toContain('try');
  });
});
