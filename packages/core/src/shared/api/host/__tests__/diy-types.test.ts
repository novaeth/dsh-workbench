import { mkdtempSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createPublicTypeMemo, declaredTypeIn, renderTypeText, typeNameIn } from '../diy-recon/diy-types';
import { surfaceCoreRoot } from '../diy/diy-deps';

const memo = createPublicTypeMemo();

describe('公开类型索引', () => {
  it('shared barrel 里的类型能按名字取到，带 JSDoc 与声明；未知回 null', () => {
    const root = surfaceCoreRoot();
    const seam = memo.fact('UnitSeam', root, []);
    expect(seam?.path).toMatch(/host[\\/]seam[\\/]unit-seam\.ts$/);
    expect(seam?.text).toContain('run(request');
    expect(seam?.text).toContain('受控执行');
    expect(memo.fact('UnitSeamRequest', root, [])?.text).toContain('retry');
    expect(memo.fact('NopeType', root, [])).toBeNull();
  });

  it('kit 的 .d.ts 里的 Props 类型也能按名字取到', () => {
    const dir = mkdtempSync(join(tmpdir(), 'dsh-wb-types-'));
    const file = join(dir, 'Card.d.ts');
    writeFileSync(file, '/** 卡 */\nexport interface SampleCardProps {\n  /** 标题 */\n  readonly title: string;\n}\n');
    const fact = memo.fact('SampleCardProps', surfaceCoreRoot(), [file]);
    expect(fact?.path).toBe(file);
    expect(fact?.line).toBe(1);
    expect(fact?.text).toContain('readonly title');
    if (fact === null) throw new Error('没找到 SampleCardProps');
    expect(renderTypeText(fact)).toContain('SampleCardProps → ');
  });

  it('文件改动后缓存失效：读到的类型跟磁盘一致', () => {
    const dir = mkdtempSync(join(tmpdir(), 'dsh-wb-types-'));
    const file = join(dir, 'Card.d.ts');
    writeFileSync(file, '/** 卡 */\nexport interface SampleCardProps {\n  readonly title: string;\n}\n');
    expect(memo.fact('SampleCardProps', surfaceCoreRoot(), [file])?.text).toContain('readonly title');

    writeFileSync(file, '/** 卡 */\nexport interface SampleCardProps {\n  readonly title: string;\n  readonly extra: boolean;\n}\n');
    utimesSync(file, new Date(), new Date(Date.now() + 5000));
    expect(memo.fact('SampleCardProps', surfaceCoreRoot(), [file])?.text).toContain('readonly extra');
  });

  it('从组件 / hook 声明里取 props 或 options 的类型名', () => {
    expect(declaredTypeIn('export declare function Card(props: CardProps): JSX.Element;', 'Card')).toBe('CardProps');
    expect(
      declaredTypeIn('export declare function Card({ t, title }: CardProps): JSX.Element;', 'Card'),
    ).toBe('CardProps');
    expect(declaredTypeIn('export declare const Card: (props: CardProps) => JSX.Element;', 'Card')).toBe('CardProps');
    expect(
      declaredTypeIn('export declare function useUnitBoard(options: UseUnitBoardOptions): UnitBoard;', 'useUnitBoard'),
    ).toBe('UseUnitBoardOptions');
    expect(
      declaredTypeIn('export declare function useUnitSetup({ steps }: UseUnitSetupOptions): UnitSetup;', 'useUnitSetup'),
    ).toBe('UseUnitSetupOptions');
    expect(declaredTypeIn('export declare function usePlatform(): PlatformView;', 'usePlatform')).toBeNull();
  });

  it('类型提示只取第一个大写标识符，内联函数不回', () => {
    expect(typeNameIn('  readonly seam?: UnitSeam | undefined;')).toBe('UnitSeam');
    expect(typeNameIn('  readonly probe?: (')).toBeNull();
  });
});
