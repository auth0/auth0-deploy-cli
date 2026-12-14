import YAMLContext from '..';
import { OrganizationTemplate } from '../../../tools/auth0/handlers/organizationTemplates';
import { ParsedAsset } from '../../../types';

type ParsedOrganizationTemplates = ParsedAsset<
  'organizationTemplates',
  Partial<OrganizationTemplate>[]
>;

async function parse(context: YAMLContext): Promise<ParsedOrganizationTemplates> {
  const { organizationTemplates } = context.assets;

  if (!organizationTemplates) return { organizationTemplates: null };

  return {
    organizationTemplates,
  };
}

async function dump(context: YAMLContext): Promise<ParsedOrganizationTemplates> {
  let { organizationTemplates } = context.assets;
  if (!organizationTemplates) return { organizationTemplates: null };

  organizationTemplates = organizationTemplates.map((template) => {
    // Remove read-only fields
    delete template.id;
    delete template.created_at;
    delete template.updated_at;

    return template;
  });

  return {
    organizationTemplates,
  };
}

const organizationTemplatesHandler = {
  parse,
  dump,
};

export default organizationTemplatesHandler;
