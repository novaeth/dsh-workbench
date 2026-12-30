export const Stage = Object.freeze({
  PREFLIGHT: "preflight",
  SYNC: "sync",
  BUILD: "build",
  REHEARSAL: "rehearsal",
  PUBLISH: "publish",
  DOCS: "docs",
  GIT: "git",
  DONE: "done",
});

const BEFORE_PUBLISH = new Set([Stage.PREFLIGHT, Stage.SYNC, Stage.BUILD, Stage.REHEARSAL]);

export function createReleaseAttempt() {
  let state = {
    stage: Stage.PREFLIGHT,
    fromVersion: "",
    targetVersion: "",
    resumed: false,
  };
  let artifactBuilt = false;
  return {
    get artifactBuilt() {
      return artifactBuilt;
    },
    begin({ fromVersion, targetVersion }) {
      state = { ...state, fromVersion, targetVersion };
    },
    resume() {
      state = { ...state, resumed: true };
    },
    enter(stage) {
      state = { ...state, stage };
    },
    snapshot() {
      return { ...state };
    },
    markArtifactBuilt() {
      artifactBuilt = true;
    },
    clearArtifactBuilt() {
      artifactBuilt = false;
    },
  };
}

export function needsRegistryProbeOf(run) {
  if (run.targetVersion === "") return false;
  return !BEFORE_PUBLISH.has(run.stage) || run.resumed;
}

export function failureOutcomeOf(run, { message, fallbackVersion, progress, probeFailed = false, now }) {
  if (run.targetVersion === "") return { kind: "untouched" };
  if (probeFailed) {
    return {
      kind: "unverified",
      targetVersion: run.targetVersion,
      fallbackVersion,
      state: {
        fromVersion: run.fromVersion,
        targetVersion: run.targetVersion,
        published: [],
        remaining: [],
        reason: `${message}（无法确认 registry 状态）`,
        updatedAt: now,
      },
    };
  }
  if (progress === null || progress === undefined || progress.published.length === 0) {
    return { kind: "rollback", targetVersion: run.targetVersion, fallbackVersion };
  }
  return {
    kind: progress.pending.length === 0 ? "finish-only" : "partial",
    targetVersion: run.targetVersion,
    fallbackVersion,
    published: progress.published,
    pending: progress.pending,
    state: {
      fromVersion: run.fromVersion,
      targetVersion: run.targetVersion,
      published: progress.published,
      remaining: progress.pending,
      reason: message,
      updatedAt: now,
    },
  };
}
