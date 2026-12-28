import { marketArtifactPath } from '@dsh-workbench/shared/host';

function httpsUrlOf(url) {
  const text = String(url).trim();
  if (!text.startsWith('git@')) return text;
  const rest = text.slice(4);
  const at = rest.indexOf(':');
  if (at === -1) return text;
  return `https://${rest.slice(0, at)}/${rest.slice(at + 1)}`;
}

function shortSha(value) {
  return typeof value === 'string' && value.length >= 7 ? value.slice(0, 7) : String(value ?? '');
}

export function gitInstallSpecOf(info, version) {
  const base = `git+${httpsUrlOf(info.url)}#${info.tagOf(version)}`;
  return info.packagePath === '.' ? base : `${base}&path:/${info.packagePath}`;
}

export function marketInstallOf(url, commit, path) {
  const base = `git+${httpsUrlOf(url)}#${commit}`;
  const suffix = String(path ?? '').replace(/^\/+/, '');
  return suffix === '' || suffix === '.' ? base : `${base}&path:/${suffix}`;
}

export function installOf(info, name, version) {
  if (info.kind === 'tarball') return `dsh plugin --profile workbench add ${info.fileOf(version)}`;
  if (info.kind === 'git') return `dsh plugin --profile workbench add ${gitInstallSpecOf(info, version)}`;
  return `dsh plugin --profile workbench add ${name}@${version}`;
}

export function stateOf(info, manifest, version, status) {
  const base = {
    target: info.target,
    name: manifest.name,
    version,
    status,
    at: new Date().toISOString(),
  };
  if (info.kind === 'registry') base.registry = info.registry;
  if (info.kind === 'tarball') base.file = info.fileOf(version);
  if (info.kind === 'git') {
    base.remote = info.url;
    base.tag = info.tagOf(version);
  }
  return base;
}

export function emit(out, json, value) {
  if (json) out(JSON.stringify(value));
  else human(out, value);
}

function emitChanges(out, label, changes) {
  if (changes.length > 0) out(`  ${label}：${changes.join('；')}`);
}

function emitFiles(out, files) {
  if (files !== undefined) out(`  包内容：${files.join(' · ')}`);
}

function emitInstall(out, install) {
  out(`  安装：${install}`);
}

export function human(out, summary) {
  if (summary.preflight === true) {
    out(`✔ 发布前检查通过：${summary.name}@${summary.version} → ${summary.target}（未写入任何内容）`);
    emitFiles(out, summary.files);
    return;
  }
  if (summary.target === 'local') {
    out('未发布，保留在本机。');
    return;
  }
  if (summary.dryRun === true) {
    out(`○ 仅预览（dry-run）：${summary.name}@${summary.version} → ${summary.target}`);
    emitChanges(out, '将修改', summary.changes);
    emitFiles(out, summary.files);
    if (summary.market?.planned === true) out(`  将更新市场索引：${summary.market.url} → ${summary.market.entry}`);
    if (summary.install !== '') emitInstall(out, summary.install);
    out('  未写入任何内容');
    return;
  }
  if (summary.target === 'market') {
    const market = summary.market ?? {};
    out(
      `✔ 已发布 ${summary.name}@${summary.version} → ${market.url}` +
        `（${market.branch === undefined ? '默认分支' : market.branch}）`,
    );
    out(`  产物：${String(market.path ?? '').replace(/^\/*/, '')} · commit ${shortSha(market.commit)}`);
    out('  提交：产物与索引条目两个 commit 均已推送');
    emitChanges(out, '已修改', summary.changes);
    emitFiles(out, summary.files);
    emitInstall(out, summary.install);
    out('  已从仓库侧核对产物');
    return;
  }
  const where =
    summary.target === 'tarball'
      ? summary.file
      : summary.target === 'git'
        ? `${summary.git.url}（tag ${summary.git.tag}）`
        : summary.registry;
  out(`✔ 已发布 ${summary.name}@${summary.version} → ${where}`);
  emitChanges(out, '已修改', summary.changes);
  emitFiles(out, summary.files);
  if (summary.market !== undefined) {
    out(
      summary.market.updated === true
        ? `  市场索引：${summary.market.url}${summary.market.branch === undefined ? '' : `（${summary.market.branch}）`} · ${summary.market.entry}`
        : `  市场索引未更新：${summary.market.reason ?? '（未说明）'}`,
    );
  }
  emitInstall(out, summary.install);
  out('  已从发布出口核对包内容');
}

export function verifiedSummaryOf(target, manifest, version, fields) {
  return { ok: true, verified: true, target, name: manifest.name, version, ...fields };
}

export function registryVerifiedSummaryOf({ target, manifest, version, info, files, changes, changelogReport, market }) {
  return verifiedSummaryOf(target, manifest, version, {
    registry: info.registry,
    changes,
    files,
    ...(changelogReport === undefined ? {} : { changelog: changelogReport }),
    install: installOf(info, manifest.name, version),
    ...(market === undefined ? {} : { market }),
  });
}

function artifactSummaryOf({ dryRun, target, manifest, version, files, changes, changelogReport }) {
  return {
    ok: true,
    dryRun,
    target,
    name: manifest.name,
    version,
    files,
    changes,
    ...(changelogReport === undefined ? {} : { changelog: changelogReport }),
  };
}

function stopSummaryOf(target, manifest, version, changes, changelog, labels, category = '') {
  return {
    ok: true,
    stop: 'workspace-only',
    target,
    name: manifest.name,
    version,
    changes,
    ...(labels.length === 0 ? {} : { labels }),
    ...(category === '' ? {} : { category }),
    ...(changelog === undefined ? {} : { changelog }),
    install: '',
  };
}

function indexPreviewOf(context, name, version) {
  const planIndex = context.indexPlan;
  if (planIndex === undefined) return undefined;
  return {
    kind: 'git',
    url: planIndex.source.url,
    policy: planIndex.policy,
    entry: `${name}@${version}`,
    updated: false,
    planned: true,
  };
}

function labelsCategoryOf(plan, askedLabels) {
  return {
    ...(askedLabels.length === 0 ? {} : { labels: askedLabels }),
    ...(plan.category === '' ? {} : { category: plan.category }),
  };
}

export function releaseSummaryOf(context) {
  const { plan, manifest, asked, info } = context;
  const version = plan.version;
  const askedLabels = Array.isArray(asked.labels) ? asked.labels : [];
  const changelogReport = context.changelogReport;
  const artifactOf = (dryRun, files) =>
    artifactSummaryOf({
      dryRun,
      target: plan.target,
      manifest: plan.manifest,
      version,
      files,
      changes: plan.changes,
      changelogReport,
    });
  if (plan.mode === 'local') {
    return {
      ok: true,
      ...(plan.workspaceOnly ? { stop: 'workspace-only' } : {}),
      target: 'local',
      name: manifest.name,
      version: manifest.version,
      changes: [],
      install: '',
      text: '未发布，保留在本机。',
    };
  }
  if (plan.mode === 'preflight') {
    if (context.preflight?.refresh === true) {
      return { ok: true, preflight: true, target: plan.target, name: manifest.name, version };
    }
    return {
      ok: true,
      preflight: true,
      target: plan.target,
      name: manifest.name,
      version,
      files: context.preflight?.files,
    };
  }
  if (plan.mode === 'verify') return context.verifySummary;
  if (plan.mode === 'refresh') {
    const refresh = context.refresh;
    const refreshing = refresh.updated === true;
    return {
      ok: true,
      target: 'market',
      refresh: true,
      name: manifest.name,
      version: refresh.version ?? manifest.version,
      refreshed: refreshing,
      market: {
        url: context.indexPlan.source.url,
        ...(refresh.branch === undefined ? {} : { branch: refresh.branch }),
        ...(refresh.commit === undefined ? {} : { commit: refresh.commit }),
      },
      changes: refreshing ? plan.changes : [],
      ...labelsCategoryOf(plan, askedLabels),
      install: '',
      text: refreshing
        ? `已刷新 ${manifest.name} 的市场元数据（版本 ${refresh.version ?? manifest.version} 不变）`
        : `${manifest.name} 的市场元数据本来如此，未修改`,
    };
  }
  if (plan.mode === 'dry-run') {
    const preview = indexPreviewOf(context, plan.manifest.name, version);
    return {
      ...artifactOf(true, context.packFiles),
      ...(plan.target === 'market' ? labelsCategoryOf(plan, askedLabels) : {}),
      ...(info.kind === 'tarball' ? { file: info.fileOf(version) } : {}),
      ...(info.kind === 'git' ? { git: { url: info.url, tag: info.tagOf(version) } } : {}),
      ...(info.kind === 'registry' ? { registry: info.registry } : {}),
      install: plan.target === 'market' ? '' : installOf(info, plan.manifest.name, version),
      ...(info.kind === 'tarball' ? {} : { market: preview }),
    };
  }
  if (context.early === true) {
    if (plan.target === 'git') {
      return verifiedSummaryOf(plan.target, plan.manifest, version, {
        files: context.gitChecked.files,
        changes: [],
        git: { url: info.url, tag: info.tagOf(version), commit: context.gitChecked.commit },
        install: installOf(info, plan.manifest.name, version),
        market: context.index,
      });
    }
    return registryVerifiedSummaryOf({
      target: plan.target,
      manifest: plan.manifest,
      version,
      info,
      files: context.verifiedFiles,
      changes: [],
      market: context.index,
    });
  }
  if (plan.workspaceOnly) {
    if (plan.target === 'git') {
      return {
        ...stopSummaryOf(plan.target, plan.manifest, version, plan.changes, changelogReport, askedLabels, plan.category),
        files: context.gitChecked.files,
        git: { url: info.url, tag: info.tagOf(version), commit: context.gitChecked.commit },
      };
    }
    return stopSummaryOf(
      plan.target,
      plan.manifest,
      version,
      plan.changes,
      changelogReport,
      askedLabels,
      plan.category,
    );
  }
  if (plan.target === 'market') {
    const index = context.index;
    const path = index.path ?? marketArtifactPath(plan.manifest.name);
    return {
      ...artifactOf(false, context.packFiles),
      ...labelsCategoryOf(plan, askedLabels),
      install: marketInstallOf(index.url, index.commit, path),
      market: { ...index, commits: 2 },
    };
  }
  if (plan.target === 'tarball') {
    return {
      ...artifactOf(false, context.packedFiles),
      file: context.file,
      install: installOf(info, plan.manifest.name, version),
      market:
        context.indexPlan === undefined
          ? undefined
          : {
              kind: 'git',
              url: context.indexPlan.source.url,
              entry: `${plan.manifest.name}@${version}`,
              updated: false,
              reason: 'tarball 不进入市场索引',
            },
    };
  }
  if (plan.target === 'git') {
    const checked = context.gitChecked;
    return {
      ...artifactOf(false, checked.files),
      git: { url: info.url, tag: info.tagOf(version), commit: checked.commit },
      install: installOf(info, plan.manifest.name, version),
      market: context.index,
    };
  }
  return registryVerifiedSummaryOf({
    target: plan.target,
    manifest: plan.manifest,
    version,
    info,
    files: context.verifiedFiles,
    changes: plan.changes,
    changelogReport,
    market: context.index,
  });
}
