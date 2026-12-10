import path from 'path';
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
import { ParsedAsset } from '../../../types';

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

  // The issuer URL is unique per tenant, so it makes a stable, collision-free file name.
  const files = workloadIdentityIssuers.map((issuer) => ({
    fileName: sanitize(`${issuerFileName(issuer.issuer as string)}.json`),
    issuer,
  }));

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
