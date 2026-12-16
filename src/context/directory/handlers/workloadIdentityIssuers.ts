import path from 'path';
import { createHash } from 'crypto';
import fs from 'fs-extra';
import { constants } from '../../../tools';
import log from '../../../logger';
import {
  dumpJSON,
  existsMustBeDir,
  getFiles,
  issuerFileName,
  loadJSON,
  sanitize,
  toExportedIssuer,
} from '../../../utils';
import { DirectoryHandler } from '.';
import DirectoryContext from '..';
import { WorkloadIdentityIssuer } from '../../../tools/auth0/handlers/workloadIdentityIssuers';
import { Asset, ParsedAsset } from '../../../types';

type ParsedWorkloadIdentityIssuers = ParsedAsset<
  'workloadIdentityIssuers',
  Partial<WorkloadIdentityIssuer>[]
>;

function parse(context: DirectoryContext): ParsedWorkloadIdentityIssuers {
  const folder = path.join(context.filePath, constants.WORKLOAD_IDENTITY_ISSUERS_DIRECTORY);
  if (!existsMustBeDir(folder)) return { workloadIdentityIssuers: null }; // Skip

  const issuers = getFiles(folder, ['.json']).map((f) =>
    loadJSON(f, {
      mappings: context.mappings,
      disableKeywordReplacement: context.disableKeywordReplacement,
    })
  );

  return { workloadIdentityIssuers: issuers };
}

async function dump(context: DirectoryContext): Promise<void> {
  const { workloadIdentityIssuers } = context.assets;

  if (!workloadIdentityIssuers || !Array.isArray(workloadIdentityIssuers)) return; // Skip

  const folder = path.join(context.filePath, constants.WORKLOAD_IDENTITY_ISSUERS_DIRECTORY);
  fs.ensureDirSync(folder);

  // The issuer URL is unique per tenant, but different URLs can sanitize to the same name
  // (https://a.com/b_c and https://a.com/b/c); those get a short hash of the URL.
  const baseName = (issuer: Asset): string =>
    sanitize(`${issuerFileName(issuer.issuer as string)}.json`);
  const nameCounts = new Map<string, number>();
  workloadIdentityIssuers.forEach((issuer) =>
    nameCounts.set(baseName(issuer), (nameCounts.get(baseName(issuer)) || 0) + 1)
  );
  const files = workloadIdentityIssuers.map((issuer) => {
    const hash = createHash('sha256')
      .update(issuer.issuer as string)
      .digest('hex')
      .slice(0, 8);
    return {
      fileName:
        (nameCounts.get(baseName(issuer)) || 0) > 1
          ? sanitize(`${issuerFileName(issuer.issuer as string)}_${hash}.json`)
          : baseName(issuer),
      issuer,
    };
  });

  // Remove files of issuers no longer on the tenant, otherwise the next import recreates them.
  const expectedFiles = new Set(files.map((f) => f.fileName));
  getFiles(folder, ['.json'])
    .filter((file) => !expectedFiles.has(path.basename(file)))
    .forEach((file) => {
      log.info(`Removing ${file}`);
      fs.removeSync(file);
    });

  files.forEach(({ fileName, issuer }) => {
    const file = path.join(folder, fileName);
    log.info(`Writing ${file}`);
    dumpJSON(file, toExportedIssuer(issuer));
  });
}

const handler: DirectoryHandler<ParsedWorkloadIdentityIssuers> = {
  parse,
  dump,
};

export default handler;
