import { YAMLHandler } from '.';
import YAMLContext from '..';
import { WorkloadIdentityIssuer } from '../../../tools/auth0/handlers/workloadIdentityIssuers';
import { ParsedAsset } from '../../../types';
import { toExportedIssuer } from '../../../utils';

type ParsedWorkloadIdentityIssuers = ParsedAsset<
  'workloadIdentityIssuers',
  Partial<WorkloadIdentityIssuer>[]
>;

async function parse(context: YAMLContext): Promise<ParsedWorkloadIdentityIssuers> {
  const { workloadIdentityIssuers } = context.assets;

  if (!workloadIdentityIssuers) return { workloadIdentityIssuers: null };

  return { workloadIdentityIssuers };
}

async function dump(context: YAMLContext): Promise<ParsedWorkloadIdentityIssuers> {
  const { workloadIdentityIssuers } = context.assets;

  if (!workloadIdentityIssuers) return { workloadIdentityIssuers: null };

  // The API lists issuers in creation order; sort by URL so the export is stable
  const issuers = workloadIdentityIssuers
    .map(toExportedIssuer)
    .sort((a, b) => (`${a.issuer}` > `${b.issuer}` ? 1 : -1));
  return { workloadIdentityIssuers: issuers };
}

const handler: YAMLHandler<ParsedWorkloadIdentityIssuers> = {
  parse,
  dump,
};

export default handler;
