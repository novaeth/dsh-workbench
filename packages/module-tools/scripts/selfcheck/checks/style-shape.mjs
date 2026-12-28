import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { BIN, FACES, declaration } from '../lib.mjs';
import { source, styleCheck } from '../fixture-checks.mjs';

function styleCheckOf(probe) {
  return String(
    execFileSync(process.execPath, [BIN, 'check', '--only', 'style'], {
      cwd: probe,
      encoding: 'utf8',
      stdio: 'pipe',
    }),
  );
}

export const checks = [
  styleCheck(
    '表单的行距：`.demoField { gap }` → 红（点名那一行）；`.demoCard { gap }` → 绿（卡片布局放行）',
    '.formgap-',
    ({ client, css, tail, problems, run }) => {
      writeFileSync(client, 'export const box = () => null;\n');
      writeFileSync(css, '.demoField {\n  display: flex;\n  gap: var(--wb-len-8);\n}\n');
      const bad = run();
      if (!bad.failed) problems.push('模块自己给 field 容器写 gap 居然没红');
      else if (!bad.out.includes('模块自己管了行距')) problems.push(`红是红了，但没点明原因是行距：${tail(bad.out)}`);
      else if (!bad.out.includes('Panel.module.css:3')) {
        problems.push(`没点名到那一行（应该是 Panel.module.css:3）：${tail(bad.out)}`);
      }

      writeFileSync(css, '.demoCard {\n  display: flex;\n  gap: var(--wb-len-8);\n}\n');
      const good = run();
      if (good.failed) problems.push(`卡片类名上的 gap 被误报了：${tail(good.out)}`);
    },
    { files: { css: 'src/Panel.module.css', client: 'src/client.tsx' } },
  ),
  styleCheck(
    '操作区：借 `wb-formActions` 手摆按钮 → 红（点名那一行）；换成 <FormActions actions={…} /> → 绿',
    '.actionarea-',
    ({ client, tail, problems, run }) => {
      writeFileSync(
        client,
        source(`
        export const bar = () => (
          <div className="wb-formActions">
            <Button onClick={onRetry}>{t('demo.retry')}</Button>
            <Button variant="primary" onClick={onSave}>{t('demo.save')}</Button>
          </div>
        );
        `),
      );
      const bad = run();
      if (!bad.failed) problems.push('借 wb-formActions 手摆按钮居然没红');
      else if (!bad.out.includes('手写了操作区')) problems.push(`红是红了，但没点明原因是手写的操作区：${tail(bad.out)}`);
      else if (!bad.out.includes('client.tsx:2')) {
        problems.push(`没点名到那一行（应该是 client.tsx:2）：${tail(bad.out)}`);
      }

      writeFileSync(
        client,
        source(`
        export const bar = () => (
          <FormActions
            actions={[
              { key: 'retry', label: t('demo.retry'), onClick: onRetry },
              { key: 'save', label: t('demo.save'), kind: 'primary', onClick: onSave },
            ]}
          />
        );
        `),
      );
      const good = run();
      if (good.failed) problems.push(`换成 kit 的 FormActions 之后还是红的：${tail(good.out)}`);
    },
  ),
  styleCheck(
    '字号口径：刻度外字面值 → 仍是绿，note 点名文件:行与那一句声明；刻度上的那处归另一档',
    '.fontscale-',
    ({ probe, css, tail, problems, report, title }) => {
      writeFileSync(css, '.hero {\n  font-size: 28px;\n}\n\n.note {\n  font-size: 18px;\n}\n');
      let out;
      try {
        out = String(
          styleCheckOf(probe),
        );
      } catch (error) {

        report(
          title,
          false,
          `刻度外字面值把判据判红了 —— 这一条该是黄（note），不该新增不过项：${tail(
            `${error.stdout ?? ''}${error.stderr ?? ''}`,
          )}`,
        );
        return;
      }
      if (!/刻度外字面值 \d+ 处 \/ \d+ 文件/.test(out) || !/刻度上字面值 \d+ 处/.test(out)) {
        problems.push(`note 里没有"各类条数 + 涉及文件数"的汇总：${tail(out)}`);
      }
      if (!out.includes('@dsh-workbench/module-demo-fontscale: src/Panel.module.css:2')) {
        problems.push(`note 没点名到那一处刻度外字面值（Panel.module.css:2）：${tail(out)}`);
      }
      if (!out.includes('font-size: 28px') || !out.includes('28 不在刻度上')) {
        problems.push(`note 没把 28px 与刻度对不上这件事说出来：${tail(out)}`);
      }
      if (!out.includes('src/Panel.module.css:6') || !out.includes('18 在刻度上')) {
        problems.push(`刻度上的那处（18px）没归到"刻度上"那一档：${tail(out)}`);
      }
    },
    { files: { css: 'src/Panel.module.css' }, tailLines: 5 },
  ),
  styleCheck(
    '表单的面：手写裸 `<form>` → 红（点名那一行）；换成 kit 的 <Form fields={…} /> → 绿',
    '.form-face-',
    ({ client, tail, problems, run }) => {
      writeFileSync(
        client,
        source(`
        export const panel = () => (
          <form onSubmit={save}>
            <FormRow label={t('demo.name')}>
              <TextField value={name} onChange={setName} />
            </FormRow>
            <FormActions actions={actions} />
          </form>
        );
        `),
      );
      const bad = run();
      if (!bad.failed) problems.push('手写裸 <form> 居然没红');
      else if (!bad.out.includes('手写了裸 <form>')) problems.push(`红是红了，但没点明原因是手写的表单面：${tail(bad.out)}`);
      else if (!bad.out.includes('client.tsx:2')) {
        problems.push(`没点名到那一行（应该是 client.tsx:2）：${tail(bad.out)}`);
      } else if (!bad.out.includes('改用 kit 的 Form')) {
        problems.push(`没给"改用 kit 的 Form"那句：${tail(bad.out)}`);
      }

      writeFileSync(
        client,
        source(`
        export const panel = () => (
          <Form
            fields={[
              { key: 'name', label: t('demo.name'), value: name, control: (binding) => <TextField {...binding} /> },
            ]}
            onSubmit={save}
            submit={{ label: t('demo.save') }}
          />
        );
        `),
      );
      const good = run();
      if (good.failed) problems.push(`换成 kit 的 Form 之后还是红的：${tail(good.out)}`);
    },
  ),
  styleCheck(
    '表单的行：借 `wb-formRows` / `wb-formRow` / `wb-field` 槽类手摆 → 红（三行各点各的名）；换成 <Form fields={…} /> → 绿',
    '.form-rows-',
    ({ client, tail, problems, run }) => {
      writeFileSync(
        client,
        source(`
        export const rows = () => (
          <div className="wb-formRows">
            <div className="wb-formRow">
              <span className="wb-field">名称</span>
            </div>
          </div>
        );
        `),
      );
      const bad = run();
      if (!bad.failed) problems.push('借 wb-formRow / wb-formRows / wb-field 手摆行居然没红');
      else if (!bad.out.includes('手写了表单的行')) problems.push(`红是红了，但没点明原因是手写的行：${tail(bad.out)}`);
      else {
        for (const line of [2, 3, 4]) {
          if (!bad.out.includes(`client.tsx:${line}`)) {
            problems.push(`没点名到第 ${line} 行：${tail(bad.out)}`);
          }
        }
      }

      writeFileSync(
        client,
        source(`
        export const rows = () => (
          <Form
            fields={[
              { key: 'name', label: t('demo.name'), value: name, control: (binding) => <TextField {...binding} /> },
            ]}
            onSubmit={save}
            submit={{ label: t('demo.save') }}
          />
        );
        `),
      );
      const good = run();
      if (good.failed) problems.push(`换成 kit 的 Form 之后还是红的：${tail(good.out)}`);
    },
  ),
  styleCheck(
    '表单面的窄口径：兄弟类 `wb-fieldLabel` / `wb-formLabel`… 与测试文件里的 `<form>` → 绿（只钉那三个槽类与裸 <form>）',
    '.form-narrow-',
    ({ probe, client, test, tail, problems, report, title }) => {
      writeFileSync(
        client,
        source(`
        export const slots = () => (
          <span className="wb-fieldLabel wb-fieldHint wb-formLabel wb-formHint">名称</span>
        );
        `),
      );
      writeFileSync(test, 'export const t = () => <form onSubmit={save} />;\n');
      let out;
      try {
        out = String(
          styleCheckOf(probe),
        );
      } catch (error) {
        report(
          title,
          false,
          `兄弟类或测试文件被误报了 —— 这一条该是绿：${tail(`${error.stdout ?? ''}${error.stderr ?? ''}`)}`,
        );
        return;
      }
      if (out.includes('手写了表单的行') || out.includes('手写了裸 <form>')) {
        problems.push(`绿是绿的，但表单那一族的红文案出现了（不该）：${tail(out)}`);
      }
    },
    { files: { client: 'src/client.tsx', test: 'src/__tests__/client.test.tsx' }, dirs: ['src/__tests__'] },
  ),
  styleCheck(
    '槽类与裸元素的**两端边界**：`data-wb-field="x"` / `xwb-field` / `my-wb-formRows` / `<abbr>` / `x<a ` → 绿；`className="wb-field"` → 仍红',
    '.boundary-',
    ({ client, tail, problems, run }) => {
      writeFileSync(
        client,
        source(`
        export const panel = () => (
          <div data-wb-field="x" className={cx('xwb-field', 'my-wb-formRows')}>
            <abbr title="x" />
          </div>
        );

        export function pick(count, a) {
          if (count<a ) return 1;
          return 0;
        }
        `),
      );
      const negatives = run();
      if (negatives.failed) {
        problems.push(`粘在前缀上的名字 / <abbr> / 比较运算被误报了 —— 边界没收干净：${tail(negatives.out)}`);
      }

      writeFileSync(
        client,
        source(`
        export const rows = () => (
          <div className="wb-formRows">
            <div className="wb-formRow">
              <span className="wb-field">名称</span>
            </div>
          </div>
        );
        `),
      );
      const positives = run();
      if (!positives.failed) problems.push('真槽类（wb-formRows / wb-formRow / wb-field）居然不红了 —— 边界收过头了');
      else {
        for (const line of [2, 3, 4]) {
          if (!positives.out.includes(`client.tsx:${line}`)) {
            problems.push(`真槽类没点名到第 ${line} 行：${tail(positives.out)}`);
          }
        }

        if (!positives.out.includes('槽类 wb-field')) {
          problems.push(`报错话里那个类名不干净（应逐字是 wb-field）：${tail(positives.out)}`);
        }
      }
    },
  ),
  styleCheck(
    '外链：`<a` 写在**行尾**（属性在下一行）→ 红并点名那一行（逐行匹配漏掉的就是这一类）；写成 `Link` → 绿',
    '.anchor-',
    ({ client, test, tail, problems, run }) => {
      writeFileSync(
        client,
        source(`
        export const go = () => (
          <a
            href={url}
            target="_blank"
            rel="noreferrer noopener"
          >
            {t('demo.go')}
          </a>
        );
        `),
      );
      const eol = run();
      if (!eol.failed) problems.push('`<a` 写在行尾居然没红 —— 逐行匹配那个洞回来了');
      else if (!eol.out.includes('手写了裸 <a>')) problems.push(`红是红了，但没点明原因是手写的裸 <a>：${tail(eol.out)}`);
      else if (!eol.out.includes('client.tsx:2')) {
        problems.push(`没点名到那一行（应该是 client.tsx:2，也就是 <a 自己那一行）：${tail(eol.out)}`);
      }

      writeFileSync(
        client,
        source(`
        export const go = () => (
          <a href={url} target="_blank" rel="noreferrer noopener">{t('demo.go')}</a>
        );
        `),
      );
      const inline = run();
      if (!inline.failed) problems.push('`<a ` 写在同一行居然没红');
      else if (!inline.out.includes('client.tsx:2')) problems.push(`同一行那处没点名到第 2 行：${tail(inline.out)}`);

      writeFileSync(
        client,
        source(`
        export const go = () => (
          <Link href={url}>{t('demo.go')}</Link>
        );
        `),
      );
      const good = run();
      if (good.failed) problems.push(`换成 kit 的 Link 之后还是红的：${tail(good.out)}`);

      writeFileSync(client, 'export const box = () => null;\n');
      writeFileSync(test, 'export const t = () => <a href={url}>{url}</a>;\n');
      const inTest = run();
      if (inTest.failed) problems.push(`测试文件里的裸 <a> 被误报了（射程守卫该把它挡在外面）：${tail(inTest.out)}`);
    },
    { files: { client: 'src/client.tsx', test: 'src/__tests__/client.test.tsx' }, dirs: ['src/__tests__'] },
  ),
  styleCheck(
    '外链的豁免那一半：`ANCHOR_EXEMPT` 里登记过的文件 → 绿（图标链 / 按钮皮的链 / 整行链那三类不判；棘轮：包不在眼前就不说过期）',
    '.anchor-exempt-',
    ({ probe, file, tail, problems, run }) => {
      const manifest = (name) =>
        JSON.stringify(
          {
            name,
            version: '0.0.1',
            private: true,
            type: 'module',
            peerDependencies: { '@dsh-workbench/core': '^0.1.0' },
            scripts: { build: 'x', typecheck: 'x', test: 'x', selfcheck: 'x' },
            dsh: {
              bundle: { patch: './cordis.patch.yml' },
              client: { platform: 'web', inject: ['@dsh-workbench/core'], external: ['@dsh-workbench/core/client'] },
              workbench: declaration('demo-anchor-exempt'),
              workbenchFaces: FACES,
            },
          },
          null,
          2,
        );

      writeFileSync(
        file,
        source(`
        export const go = () => (
          <a
            href={url}
            target="_blank"
          >
            {t('demo.go')}
          </a>
        );
        `),
      );
      writeFileSync(join(probe, 'package.json'), manifest('@dsh-workbench/module-demo-anchor-exempt'));
      const exempt = run();
      if (exempt.failed) {
        problems.push(`ANCHOR_EXEMPT 里登记过的文件还是红的（豁免没生效）：${tail(exempt.out)}`);
      } else if (exempt.out.includes('已不再命中')) {
        problems.push(`豁免生效了，但棘轮说那一行不再命中（命中集没记上）：${tail(exempt.out)}`);
      }

      writeFileSync(join(probe, 'package.json'), manifest('@dsh-workbench/module-demo-anchor-not-exempt'));
      const notExempt = run();
      if (!notExempt.failed) problems.push('换了不在 ANCHOR_EXEMPT 里的包名，同一份源码居然还是绿的');
      else if (!notExempt.out.includes('手写了裸 <a>')) problems.push(`红是红了，但不是因为裸 <a>：${tail(notExempt.out)}`);
    },
    { files: { file: 'src/components/IssueRow.tsx' }, dirs: ['src/components'], manifest: false },
  ),
];
