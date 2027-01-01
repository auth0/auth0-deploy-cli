import { Management } from 'auth0';
import DefaultHandler, { order } from './default';
import { Assets } from '../../../types';
import log from '../../../logger';
import { isDeleteAllowed, isDryRun } from '../../utils';

const TwilioConfigurationSchema = {
  type: 'object',
  required: ['sid', 'delivery_methods'],
  additionalProperties: false,
  properties: {
    default_from: {
      type: 'string',
    },
    mssid: {
      type: 'string',
    },
    sid: {
      type: 'string',
    },
    delivery_methods: {
      type: 'array',
      items: {
        type: 'string',
        enum: ['text', 'voice'],
      },
      minItems: 1,
      uniqueItems: true,
    },
  },
};

const CustomCredentialsSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {},
};

const CustomConfigurationSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['delivery_methods'],
  properties: {
    delivery_methods: {
      type: 'array',
      items: {
        type: 'string',
        enum: ['text', 'voice'],
      },
      minItems: 1,
      uniqueItems: true,
    },
  },
};

const TwilioCredentialsSchema = {
  type: 'object',
  required: ['auth_token'],
  properties: {
    auth_token: {
      type: 'string',
      minLength: 1,
      maxLength: 255,
    },
  },
  additionalProperties: false,
};

export const schema = {
  type: 'array',
  description: 'List of phone provider configurations',
  items: {
    type: 'object',
    properties: {
      id: {
        type: 'string',
        minLength: 1,
        maxLength: 255,
      },
      name: {
        type: 'string',
        description: 'Name of the phone notification provider',
        enum: ['twilio', 'custom'],
        minLength: 1,
        maxLength: 100,
      },
      disabled: {
        type: 'boolean',
        description: 'Whether the provider is enabled (false) or disabled (true).',
        defaultValue: false,
      },
      configuration: {
        type: 'object',
        anyOf: [TwilioConfigurationSchema, CustomConfigurationSchema],
      },
      credentials: {
        description: 'Provider credentials required to authenticate to the provider.',
        anyOf: [TwilioCredentialsSchema, CustomCredentialsSchema],
      },
    },
    additionalProperties: false,
  },
};

export type PhoneProvider = Management.GetBrandingPhoneProviderResponseContent;
export default class PhoneProviderHandler extends DefaultHandler {
  existing: PhoneProvider[] | null;

  constructor(options: DefaultHandler) {
    super({
      ...options,
      type: 'phoneProviders',
      id: 'id',
    });
  }

  objString(provider: PhoneProvider): string {
    return super.objString({ name: provider.name, disabled: provider.disabled });
  }

  async getType(): Promise<PhoneProvider[] | null> {
    if (!this.existing) {
      this.existing = await this.getPhoneProviders();
    }

    return this.existing;
  }

  async getPhoneProviders(): Promise<PhoneProvider[] | null> {
    const response = await this.client.branding.phone.providers.list();
    return response.providers ?? [];
  }

  @order('60')
  async processChanges(assets: Assets): Promise<void> {
    const { phoneProviders } = assets;

    // Non-existing section means themes doesn't need to be processed
    if (!phoneProviders) return;

    if (isDryRun(this.config)) {
      const { del, update, create } = await this.calcChanges(assets);

      if (create.length === 0 && update.length === 0 && del.length === 0) {
        return;
      }
    }

    // Empty array means themes should be deleted
    if (phoneProviders.length === 0) {
      await this.deletePhoneProviders();
    } else {
      await this.updatePhoneProviders(phoneProviders);
    }
  }

  async deletePhoneProviders(): Promise<void> {
    if (!isDeleteAllowed(this.config)) {
      return;
    }

    // if phone providers exists we need to delete it
    const currentProviders = await this.getPhoneProviders();
    if (currentProviders === null || currentProviders.length === 0) {
      return;
    }

    const currentProvider = currentProviders[0];
    if (!currentProvider.id) {
      throw new Error('Unable to find phone provider id when trying to delete');
    }

    await this.client.branding.phone.providers.delete(currentProvider.id);

    this.deleted += 1;
    this.didDelete(currentProvider);
  }

  async updatePhoneProviders(phoneProviders: PhoneProvider[]): Promise<void> {
    if (phoneProviders.length > 1) {
      log.warn('Currently only one phone provider is supported per tenant');
    }

    const currentProviders = await this.getPhoneProviders();

    const providerReqPayload = ((): Omit<PhoneProvider, 'id'> => {
      // Work on a shallow copy so we don't mutate the caller's asset (phoneProviders[0]).
      // The SDK response type doesn't declare `credentials`, so widen it here.
      const payload = { ...phoneProviders[0] } as PhoneProvider & { credentials?: object };

      // Removing id from update and create payloads, otherwise API will error
      // id may be required to handle if `--export_ids=true`
      if ('id' in payload) {
        delete payload.id;
      }

      // The `custom` provider requires a `credentials` object in the payload even
      // when it is empty. Exported configs omit credentials, so inject an empty
      // object here to avoid a "Missing required property: credentials" 400 error.
      if (payload.name === 'custom' && payload.credentials == null) {
        payload.credentials = {};
      }

      return payload;
    })();

    if (currentProviders === null || currentProviders.length === 0) {
      // if provider does not exist, create it
      this.created += 1;
      await this.client.branding.phone.providers.create(
        providerReqPayload as Management.CreateBrandingPhoneProviderRequestContent
      );
    } else {
      const currentProvider = currentProviders[0];
      if (!currentProvider.id) {
        throw new Error('Unable to find phone provider id when trying to delete');
      }
      // if provider exists, overwrite it
      await this.client.branding.phone.providers.update(currentProvider.id, providerReqPayload);

      this.updated += 1;
      this.didUpdate(phoneProviders[0]);
    }
  }
}
