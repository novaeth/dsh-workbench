export function linksVerdict(facts) {
  const { migration, next, incomplete, rollback, home } = facts;
  return [
    {
      name: '① 一次性迁移：七条真目录全换成链接',
      ok: migration.linkedNew === true,
      detail: `${migration.realDirCount} 条还是真目录`,
    },
    {
      name: '① 旧版本目录一个字节没动（更新不删在用的目录）',
      ok: migration.fingerprintOld === migration.oldFingerprint,
      detail: migration.fingerprintOld,
    },
    { name: '① 清单那一行还在', ok: migration.bundlesRow === true },
    {
      name: '① marker 说"已就绪，重启后生效"',
      ok: migration.marker.state === 'pending-restart',
      detail: migration.marker.state,
    },
    {
      name: '① 装到了独立版本目录里',
      ok: migration.installedCore === true,
    },
    {
      name: '② 迁移之后再更新一次：链接指到更新的一版',
      ok: next.linkedNewer === true,
    },
    {
      name: '② 上一次那个版本目录 inode/mtime 没变',
      ok: next.fingerprintNew === next.newFingerprint,
      detail: next.fingerprintNew,
    },
    {
      name: '③ 装不齐：那一步没成，链接仍指在旧版',
      ok: incomplete.linkedNewer === true,
      detail: `退出码 ${String(incomplete.exitCode)}`,
    },
    { name: '③ 清单那一行还在', ok: incomplete.bundlesRow === true },
    {
      name: '③ marker 落 failed 且说清是"装不齐"',
      ok: incomplete.marker.state === 'failed' && incomplete.marker.reason === 'incomplete',
      detail: JSON.stringify(incomplete.marker),
    },
    {
      name: '③ 上一次那个版本目录没被动过',
      ok: incomplete.fingerprintNewer === incomplete.newerFingerprint,
    },
    {
      name: '③ 坏版本的目录没被当成能用的那一版',
      ok: incomplete.badInstalled === false,
    },
    {
      name: '④ 起来了但不是新版 → 不自动回滚，链接留在装好的那一版',
      ok: rollback.linkedBad === true,
      detail: `现在指到 ${rollback.currentLinkTarget}`,
    },
    {
      name: '④ marker 留 pending-restart（等下一次确认，不自己翻回去）',
      ok: rollback.marker.state === 'pending-restart',
      detail: JSON.stringify(rollback.marker),
    },
    {
      name: '④ 不为回滚额外装一遍（就这一版的安装，没有第二次）',
      ok: rollback.versionInstalls === 1,
      detail: `装了 ${String(rollback.versionInstalls)} 次（另有 ${String(rollback.otherInstalls)} 次是换链后的 profile 清单同步）`,
    },
    { name: '④ 那一版目录还在', ok: rollback.supersededExists === true },
    {
      name: '⑤ 整段跑完没碰过真实数据根（这是踩过两次的那个坑）',
      ok: home.stampsEqual === true,
      detail: home.currentStamps.join(' / '),
    },
  ];
}
