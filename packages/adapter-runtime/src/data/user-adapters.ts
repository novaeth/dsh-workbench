import { opencliInstalledSitesOf, type OpencliUserSite } from '../foundation/opencli-command-face.js';

export type UserAdapterSite = OpencliUserSite;

export function installedUserAdapterSites(): readonly UserAdapterSite[] {
  return opencliInstalledSitesOf();
}
