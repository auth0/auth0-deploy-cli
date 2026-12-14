import path from 'path';
import fs from 'fs-extra';
import { constants } from '../../../tools';
import log from '../../../logger';

import { dumpJSON, existsMustBeDir, getFiles, loadJSON, sanitize } from '../../../utils';
import DirectoryContext from '..';
import { ParsedAsset } from '../../../types';
import { OrganizationTemplate } from '../../../tools/auth0/handlers/organizationTemplates';

type ParsedOrganizationTemplates = ParsedAsset<
  'organizationTemplates',
  Partial<OrganizationTemplate>[]
>;

function parse(context: DirectoryContext): ParsedOrganizationTemplates {
  const organizationTemplatesFolder = path.join(
    context.filePath,
    constants.ORGANIZATION_TEMPLATES_DIRECTORY
  );
  if (!existsMustBeDir(organizationTemplatesFolder)) return { organizationTemplates: null }; // Skip

  const files = getFiles(organizationTemplatesFolder, ['.json']);

  const organizationTemplates = files.map((f) => ({
    ...loadJSON(f, {
      mappings: context.mappings,
      disableKeywordReplacement: context.disableKeywordReplacement,
    }),
  }));

  return {
    organizationTemplates,
  };
}

async function dump(context: DirectoryContext): Promise<void> {
  const { organizationTemplates } = context.assets;
  if (!organizationTemplates) return;

  const organizationTemplatesFolder = path.join(
    context.filePath,
    constants.ORGANIZATION_TEMPLATES_DIRECTORY
  );
  fs.ensureDirSync(organizationTemplatesFolder);

  organizationTemplates.forEach((template) => {
    const templateFile = path.join(organizationTemplatesFolder, sanitize(`${template.name}.json`));
    log.info(`Writing ${templateFile}`);

    // Remove read-only fields
    delete template.id;
    delete template.created_at;
    delete template.updated_at;

    dumpJSON(templateFile, template);
  });
}

const organizationTemplatesHandler = {
  parse,
  dump,
};

export default organizationTemplatesHandler;
