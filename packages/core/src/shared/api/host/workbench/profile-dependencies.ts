import { profileManifestOf } from '@dsh-workbench/shared/host-internal/profile';

export function dependencyReader(profileDir: string | null): (pkg: string) => string | undefined {
  if (profileDir === null) return () => undefined;
  let dependencies: Readonly<Record<string, string>> | undefined;
  return (pkg) => {
    if (dependencies === undefined) {
      const read = profileManifestOf(profileDir);
      dependencies = read.ok ? read.manifest.dependencies : {};
    }
    return dependencies[pkg];
  };
}