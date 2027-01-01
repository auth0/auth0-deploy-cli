import { expect } from 'chai';

import phoneProviderHandler from '../../../../src/tools/auth0/handlers/phoneProvider';

const mockProviders = {
  providers: [
    {
      disabled: false,
      name: 'twilio',
      configuration: {
        sid: 'twilio_sid',
        default_from: '++15673812247',
        delivery_methods: ['text', 'voice'],
      },
    },
  ],
};

describe('#phoneProviders handler', () => {
  describe('#phoneProviders getType', () => {
    it('should get phoneProviders', async () => {
      const auth0 = {
        branding: {
          phone: {
            providers: {
              list: () => Promise.resolve(mockProviders),
            },
          },
        },
      };

      const handler = new phoneProviderHandler({ client: auth0 });
      const data = await handler.getType();

      expect(data).to.deep.equal(mockProviders.providers);
    });

    it('should return empty array if there are no phone providers', async () => {
      const auth0 = {
        branding: {
          phone: {
            providers: {
              list: () => Promise.resolve({ providers: [] }),
            },
          },
        },
      };

      const handler = new phoneProviderHandler({ client: auth0 });
      const data = await handler.getType();

      expect(data).to.deep.equal([]);
    });

    it('should fail for unexpected api errors', async () => {
      const auth0 = {
        branding: {
          phone: {
            providers: {
              list: () => Promise.reject(new Error('Unexpected API error')),
            },
          },
        },
      };

      const handler = new phoneProviderHandler({ client: auth0 });

      try {
        await handler.getType();
      } catch (error) {
        expect(error).to.be.an('error');
        expect(error.message).to.equal('Unexpected API error');
      }
    });
  });

  describe('#phoneProviders process', () => {
    it('should configure phone provider', async () => {
      const auth0 = {
        branding: {
          phone: {
            providers: {
              list: () => Promise.resolve({ providers: [] }),
              create: (data) => Promise.resolve(data),
            },
          },
        },
      };

      const handler = new phoneProviderHandler({ client: auth0 });
      const stageFn = Object.getPrototypeOf(handler).processChanges;

      await stageFn.apply(handler, [{ phoneProviders: mockProviders.providers }]);
    });

    it('should update phone provider', async () => {
      const auth0 = {
        branding: {
          phone: {
            providers: {
              list: () =>
                Promise.resolve({
                  providers: [{ id: 'pro_5nbdb4pWifFdA1rV6pW6BE' }],
                }),
              update: (id, updatePayload) => {
                expect(id).to.equal('pro_5nbdb4pWifFdA1rV6pW6BE');
                expect(updatePayload).to.be.an('object');
                expect(updatePayload.name).to.equal('custom');
                expect(updatePayload.configuration.delivery_methods[0]).to.equal('text');
                return Promise.resolve({ ...updatePayload, id });
              },
            },
          },
        },
      };

      const handler = new phoneProviderHandler({ client: auth0 });
      const stageFn = Object.getPrototypeOf(handler).processChanges;
      const data = [
        {
          name: 'custom',
          disabled: false,
          configuration: {
            delivery_methods: ['text'],
          },
        },
      ];

      await stageFn.apply(handler, [{ phoneProviders: data }]);
    });

    it('should inject empty credentials when creating a custom provider without credentials', async () => {
      let createPayload;
      const auth0 = {
        branding: {
          phone: {
            providers: {
              list: () => Promise.resolve({ providers: [] }),
              create: (data) => {
                createPayload = data;
                return Promise.resolve(data);
              },
            },
          },
        },
      };

      const handler = new phoneProviderHandler({ client: auth0 });
      const stageFn = Object.getPrototypeOf(handler).processChanges;
      const data = [
        {
          name: 'custom',
          disabled: false,
          configuration: {
            delivery_methods: ['text', 'voice'],
          },
        },
      ];

      await stageFn.apply(handler, [{ phoneProviders: data }]);

      expect(createPayload.name).to.equal('custom');
      expect(createPayload.credentials).to.deep.equal({});
    });

    it('should inject empty credentials when updating a custom provider without credentials', async () => {
      let updatePayload;
      const auth0 = {
        branding: {
          phone: {
            providers: {
              list: () =>
                Promise.resolve({
                  providers: [{ id: 'pro_5nbdb4pWifFdA1rV6pW6BE' }],
                }),
              update: (id, data) => {
                updatePayload = data;
                return Promise.resolve({ ...data, id });
              },
            },
          },
        },
      };

      const handler = new phoneProviderHandler({ client: auth0 });
      const stageFn = Object.getPrototypeOf(handler).processChanges;
      const data = [
        {
          name: 'custom',
          disabled: false,
          configuration: {
            delivery_methods: ['text', 'voice'],
          },
        },
      ];

      await stageFn.apply(handler, [{ phoneProviders: data }]);

      expect(updatePayload.credentials).to.deep.equal({});
    });

    it('should not overwrite existing custom provider credentials', async () => {
      let createPayload;
      const auth0 = {
        branding: {
          phone: {
            providers: {
              list: () => Promise.resolve({ providers: [] }),
              create: (data) => {
                createPayload = data;
                return Promise.resolve(data);
              },
            },
          },
        },
      };

      const handler = new phoneProviderHandler({ client: auth0 });
      const stageFn = Object.getPrototypeOf(handler).processChanges;
      const data = [
        {
          name: 'custom',
          disabled: false,
          configuration: {
            delivery_methods: ['text'],
          },
          credentials: { some_key: 'some_value' },
        },
      ];

      await stageFn.apply(handler, [{ phoneProviders: data }]);

      expect(createPayload.credentials).to.deep.equal({ some_key: 'some_value' });
    });

    it('should delete the phone provider when provider exists and AUTH0_ALLOW_DELETE is true', async () => {
      const AUTH0_ALLOW_DELETE = true;

      const mockProvidersWithId = {
        providers: [
          {
            id: 'provider_123',
            disabled: false,
            name: 'twilio',
            configuration: {
              sid: 'twilio_sid',
              default_from: '++15673812247',
              delivery_methods: ['text', 'voice'],
            },
          },
        ],
      };

      const auth0 = {
        branding: {
          phone: {
            providers: {
              list: () => Promise.resolve(mockProvidersWithId),
              delete: () => Promise.resolve(),
            },
          },
        },
      };

      const handler = new phoneProviderHandler({
        client: auth0,
        config: () => AUTH0_ALLOW_DELETE,
      });
      const stageFn = Object.getPrototypeOf(handler).processChanges;

      await stageFn.apply(handler, [{ phoneProviders: [] }]);
    });

    it('shouldnot delete the phone provider when provider exists and AUTH0_ALLOW_DELETE is false', async () => {
      const AUTH0_ALLOW_DELETE = false;

      const mockProvidersWithId = {
        providers: [
          {
            id: 'provider_123',
            disabled: false,
            name: 'twilio',
            configuration: {
              sid: 'twilio_sid',
              default_from: '++15673812247',
              delivery_methods: ['text', 'voice'],
            },
          },
        ],
      };

      const auth0 = {
        branding: {
          phone: {
            providers: {
              list: () => Promise.resolve(mockProvidersWithId),
              delete: () => {
                throw new Error('was not expecting delete to be called');
              },
            },
          },
        },
      };

      const handler = new phoneProviderHandler({
        client: auth0,
        config: () => AUTH0_ALLOW_DELETE,
      });
      const stageFn = Object.getPrototypeOf(handler).processChanges;

      await stageFn.apply(handler, [{ phoneProviders: [] }]);
    });

    it('should not delete the phone provider when AUTH0_ALLOW_DELETE is the string false from an environment variable', async () => {
      const auth0 = {
        branding: {
          phone: {
            providers: {
              list: () => Promise.resolve({ providers: [{ id: 'provider_123', name: 'twilio' }] }),
              delete: () => {
                throw new Error('was not expecting delete to be called');
              },
            },
          },
        },
      };

      const handler = new phoneProviderHandler({
        client: auth0,
        config: () => 'false',
      });
      const stageFn = Object.getPrototypeOf(handler).processChanges;

      await stageFn.apply(handler, [{ phoneProviders: [] }]);
    });
  });
});
