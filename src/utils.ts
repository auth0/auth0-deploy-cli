import path from 'path';
import fs from 'fs-extra';
import nconf from 'nconf';
import sanitizeName from 'sanitize-filename';
import dotProp from 'dot-prop';
import { forOwn, isObject } from 'lodash';
import { loadFileAndReplaceKeywords, Auth0 } from './tools';
import { mapPortalFormIds, withoutSecret } from './tools/utils';
import log from './logger';
import { Asset, Assets, Config, KeywordMappings } from './types';

export function isTruthy(value: unknown): boolean {
  return value === true || value === 'true';
}

export function isDirectory(filePath: string): boolean {
  try {
    return fs.statSync(path.resolve(filePath)).isDirectory();
  } catch (err) {
    return false;
  }
}

export function isFile(filePath: string): boolean {
  try {
    return fs.statSync(path.resolve(filePath)).isFile();
  } catch (err) {
    return false;
  }
}

export function getFiles(folder: string, exts: string[]): string[] {
  if (isDirectory(folder)) {
    return fs
      .readdirSync(folder)
      .map((f) => path.join(folder, f))
      .filter((f) => isFile(f) && exts.includes(path.extname(f)));
  }
  return [];
}

export function loadJSON(
  file: string,
  opts: { disableKeywordReplacement: boolean; mappings: KeywordMappings } = {
    disableKeywordReplacement: false,
    mappings: {},
  }
): any {
  try {
    const content = loadFileAndReplaceKeywords(file, {
      mappings: opts.mappings,
      disableKeywordReplacement: opts.disableKeywordReplacement,
    });
    return JSON.parse(content);
  } catch (e) {
    throw new Error(`Error parsing JSON from metadata file: ${file}, because: ${e.message}`);
  }
}

function orderedKeysReplacer(_key: string, value: unknown): unknown {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    const obj = value as Record<string, unknown>;
    return Object.fromEntries(
      Object.keys(obj)
        .sort()
        .map((k) => [k, obj[k]])
    );
  }
  return value;
}

export function dumpJSON(file: string, mappings: { [key: string]: any }): void {
  try {
    log.info(`Writing ${file}`);
    const exportOrdered = Boolean(nconf.get('AUTH0_EXPORT_ORDERED'));
    const replacer = exportOrdered ? orderedKeysReplacer : undefined;
    const jsonBody = JSON.stringify(mappings, replacer, 2);
    fs.writeFileSync(file, jsonBody.endsWith('\n') ? jsonBody : `${jsonBody}\n`);
  } catch (e) {
    throw new Error(`Error writing JSON to metadata file: ${file}, because: ${e.message}`);
  }
}

export function existsMustBeDir(folder: string): boolean {
  if (fs.existsSync(folder)) {
    if (!isDirectory(folder)) {
      throw new Error(`Expected ${folder} to be a folder but got a file?`);
    }
    return true;
  }
  return false;
}

export function toConfigFn(data: Config): (arg0: keyof Config) => any {
  return (key) => data[key];
}

export function stripIdentifiers(auth0: Auth0, assets: Assets): Assets {
  const updated = { ...assets };

  // Some of the object identifiers are required to perform updates.
  // Don't strip these object id's
  const ignore = [
    'actions',
    'rulesConfigs',
    'emailTemplates',
    'guardianFactors',
    'guardianFactorProviders',
    'guardianFactorTemplates',
  ];

  // Optionally Strip identifiers
  auth0.handlers.forEach((h) => {
    if (ignore.includes(h.type)) return;
    const exist = updated[h.type];
    // All objects with the identifier field is an array. This could change in future.
    if (Array.isArray(exist)) {
      updated[h.type] = exist.map((o) => {
        const newObj = { ...o };
        delete newObj[h.id];
        return newObj;
      });
    }
  });

  return updated;
}

export function sanitize(str: string | undefined): string {
  if (!str) return 'undefined';
  return sanitizeName(str, { replacement: '-' });
}

type ImportantFields = {
  name: string | null;
  client_id: string | null;
  audience: string | null;
  template: string | null;
  identifier: string | null;
  strategy: string | null;
  script: string | null;
  stage: string | null;
  id: string | null;
};

export function formatResults(item: any): Partial<ImportantFields> {
  if (!item || typeof item !== 'object') {
    return item;
  }
  const importantFields: ImportantFields = {
    name: null,
    client_id: null,
    audience: null,
    template: null,
    identifier: null,
    strategy: null,
    script: null,
    stage: null,
    id: null,
  };
  const result = { ...importantFields };

  Object.entries(item)
    .sort()
    .forEach(([key, value]) => {
      result[key] = value;
    });

  Object.keys(importantFields).forEach((key) => {
    if (result[key] === null) delete result[key];
  });

  return result;
}

export function recordsSorter(a: Partial<ImportantFields>, b: Partial<ImportantFields>): number {
  const importantFields = ['name', 'key', 'client_id', 'template'];

  for (let i = 0; i < importantFields.length; i += 1) {
    const key = importantFields[i];

    if (a[key] && b[key]) {
      return a[key] > b[key] ? 1 : -1;
    }
  }

  return 0;
}

export function clearTenantFlags(tenant: Asset): void {
  if (tenant.flags && !Object.keys(tenant.flags).length) {
    delete tenant.flags;
  }
}

export function ensureProp(obj: Asset, props: string): void {
  const value = '';
  if (!dotProp.has(obj, props)) {
    dotProp.set(obj, props, value);
  }
}

export function clearClientArrays(client: Asset): Asset {
  const propsToClear = ['allowed_clients', 'allowed_logout_urls', 'allowed_origins', 'callbacks'];
  //If designated properties are null, set them as empty arrays instead
  Object.keys(client).forEach((prop) => {
    if (propsToClear.indexOf(prop) >= 0 && !client[prop]) {
      //TODO: understand why setting as empty array instead of deleting null prop. Ex: `delete client[prop]`
      client[prop] = [];
    }
  });

  return client;
}

export function convertClientIdToName(
  clientId: string | undefined,
  knownClients: Asset[] = []
): string {
  if (!clientId) return 'undefined_clientId';

  try {
    const found = knownClients.find((c) => c.client_id === clientId);
    return (found && found.name) || clientId;
  } catch (e) {
    return clientId;
  }
}

// Clients or forms used to export portal references by name. Uses the already loaded list when
// given, otherwise fetches it; on failure the raw ids are kept rather than failing the export.
export async function loadPortalReferences(
  needed: boolean,
  loaded: Asset[] | null | undefined,
  fetch: () => Promise<Asset[]>,
  what: string
): Promise<Asset[]> {
  if (!needed) return [];
  if (loaded) return loaded;
  try {
    return await fetch();
  } catch (err) {
    log.warn(`Could not list ${what} to export portal references by name: ${err.message}`);
    return [];
  }
}

// The shape written to config: no id, timestamps or secret, and the application and forms by name.
export const toExportedPortal = (
  { id, created_at, updated_at, ...asset }: Asset,
  clients: Asset[],
  forms: Asset[]
): Asset => {
  const portal = withoutSecret(asset);
  const withClient = portal.client?.client_id
    ? {
        ...portal,
        client: {
          ...portal.client,
          client_id: convertClientIdToName(portal.client.client_id, clients),
        },
      }
    : portal;
  return mapPortalFormIds(
    withClient,
    (formId) => forms.find((form) => form.id === formId)?.name || formId
  );
};

// File name of an exported workload identity issuer: its URL, which is unique per tenant, without
// the scheme.
export const issuerFileName = (issuer: string): string =>
  issuer.replace(/^https?:\/\//, '').replace(/\//g, '_');

// The shape written to config: no id or timestamps.
export const toExportedIssuer = ({ id, created_at, updated_at, ...issuer }: Asset): Asset => issuer;

// Exports the issuer of a workload federation client by URL instead of its tenant-specific id.
// Unmatched values are kept as is.
export function exportWorkloadFederationIssuer(
  client: Asset,
  issuers: Asset[] | null | undefined
): void {
  const workloadFederation = client.client_authentication_methods?.workload_federation;
  if (!workloadFederation?.issuer_id) return;

  const issuer = issuers?.find((i) => i.id === workloadFederation.issuer_id);
  if (issuer?.issuer) {
    workloadFederation.issuer_id = issuer.issuer;
  } else {
    log.warn(
      `Could not find the workload identity issuer "${workloadFederation.issuer_id}" used by client "${client.name}"; exporting its id.`
    );
  }
}

export function hasKeywordMarkers(value: any): boolean {
  if (typeof value !== 'string') return false;
  return /@@[A-Z_]+@@/.test(value) || /##[A-Z_]+##/.test(value);
}

export function mapClientID2NameSorted(
  enabledClients: string[] | string,
  knownClients: Asset[]
): string[] | string {
  // If enabledClients is a string (likely contains keyword markers), return as-is
  if (typeof enabledClients === 'string') {
    return enabledClients;
  }

  // If enabledClients is null or undefined, return empty array
  if (!enabledClients) {
    return [];
  }

  // Process each element: preserve keyword markers, convert client IDs to names
  const processedClients = enabledClients.map((client) => {
    if (hasKeywordMarkers(client)) {
      return client;
    }
    return convertClientIdToName(client, knownClients);
  });

  return processedClients.sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase()));
}

export function nomalizedYAMLPath(filePath: string): string[] {
  // Trim any leading or trailing whitespace
  filePath = filePath.trim();

  // Handle empty path cases
  if (filePath === '') {
    return [];
  }

  // Normalize the path by replacing backslashes with forward slashes
  const normalizedPath = filePath.replace(/\\/g, '/');

  // Split the path using the forward slash as the separator
  let pathSplit = normalizedPath.split('/');

  // Remove empty components resulting from leading or redundant slashes
  pathSplit = pathSplit.filter((component) => component !== '');

  // Remove the first '.' if it's the first component
  if (pathSplit.length > 0 && pathSplit[0] === '.') {
    pathSplit.shift();
  }

  return pathSplit;
}

export const findKeyPathWithValue = (obj: any, findKey: string, parentPath: string = '') => {
  // Results array to hold found instances of 'findKey'
  const results: { path: string; value: any }[] = [];

  // Exit early if the object is not an object (edge case for null or primitive values)
  if (!isObject(obj)) return results;

  // Iterate over all keys in the object
  forOwn(obj, (value, key) => {
    // Construct the full path for the current key
    const currentPath = parentPath ? `${parentPath}.${key}` : key;

    // If the key matches 'findKey', add its path and value to the results
    if (key === findKey) {
      results.push({ path: currentPath, value });
    }

    // If the value is an object (not null), recurse deeper into it
    if (isObject(value)) {
      // Recurse and accumulate results
      results.push(...findKeyPathWithValue(value, findKey, currentPath));
    }
  });

  return results;
};

/**
 * Encodes a certificate string to Base64 format if it starts with '-----BEGIN CERTIFICATE-----'.
 *
 * @param cert - The certificate string to be encoded.
 * @returns The Base64 encoded certificate string if the input starts with '-----BEGIN CERTIFICATE-----', otherwise returns the original string.
 */
export const encodeCertStringToBase64 = (cert: string) => {
  if (cert?.startsWith('-----BEGIN CERTIFICATE-----')) {
    return Buffer.from(cert).toString('base64');
  }
  return cert;
};

// Decode a Base64 encoded certificate string back to its original format.
export const decodeBase64ToCertString = (base64Cert: string) => {
  try {
    return Buffer.from(base64Cert, 'base64').toString('utf-8');
  } catch (e) {
    return base64Cert;
  }
};

// Format connection options by converting client IDs to client names for SAML connections
export const getFormattedOptions = (connection, clients) => {
  try {
    const { idpinitiated } = connection.options;
    return {
      options: {
        ...connection.options,
        idpinitiated: {
          ...idpinitiated,
          ...(idpinitiated.client_id && {
            client_id: convertClientIdToName(idpinitiated.client_id, clients),
          }),
        },
      },
    };
  } catch (e) {
    return {};
  }
};

/**
 * Asserts that `resolvedPath` is inside `configRoot`.
 * Throws a hard error on path traversal attempts so there is a single,
 * canonical enforcement point across all handlers.
 */
export function assertInsideConfigRoot(
  input: string,
  resolvedPath: string,
  configRoot: string
): void {
  if (!resolvedPath.startsWith(configRoot + path.sep)) {
    throw new Error(
      `Path traversal blocked: "${input}" resolves to "${resolvedPath}" which is outside the config directory "${configRoot}". ` +
        `Move the file inside your config directory.`
    );
  }
}
