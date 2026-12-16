import { AttackProtection } from '../tools/auth0/handlers/attackProtection';
import { maskSecretAtPath } from '../tools/utils';
import { Config } from '../types';

// env vars arrive as strings, so check both forms
function isExportSecrets(config?: Pick<Config, 'AUTH0_EXPORT_SECRETS'>): boolean {
  return (
    config?.AUTH0_EXPORT_SECRETS === true || (config?.AUTH0_EXPORT_SECRETS as unknown) === 'true'
  );
}

// eslint-disable-next-line import/prefer-default-export
export function emailProviderDefaults(
  emailProvider,
  config?: Pick<Config, 'AUTH0_EXPORT_SECRETS'>
) {
  // eslint-disable-line
  if (isExportSecrets(config)) return emailProvider;

  const updated = { ...emailProvider };

  const apiKeyProviders = ['mailgun', 'mandrill', 'sendgrid', 'sparkpost'];

  // Add placeholder for credentials as they cannot be exported
  const { name } = updated;

  if (apiKeyProviders.includes(name)) {
    if (typeof updated.credentials !== 'string') {
      updated.credentials = {
        api_key: `##${name.toUpperCase()}_API_KEY##`,
        ...(updated.credentials || {}),
      };
    }
  }

  if (name === 'smtp') {
    // If credentials is a keyword placeholder string (e.g. @@SMTP_CREDENTIALS@@), preserve it as-is.
    // The `in` operator requires an object and would throw a TypeError on a string.
    if (typeof updated.credentials !== 'string') {
      // This is to mask smtp_user to '##SMTP_USER##'
      if (updated.credentials && 'smtp_user' in updated.credentials) {
        delete updated.credentials.smtp_user;
      }
      updated.credentials = {
        smtp_host: '##SMTP_HOSTNAME##',
        smtp_port: '##SMTP_PORT##',
        smtp_user: '##SMTP_USER##',
        smtp_pass: '##SMTP_PASS##',
        ...(updated.credentials || {}),
      };
    }
  }

  if (name === 'ses') {
    if (typeof updated.credentials !== 'string') {
      updated.credentials = {
        accessKeyId: '##SES_ACCESS_KEY_ID##',
        secretAccessKey: '##SES_ACCESS_SECRET_KEY##',
        region: '##SES_AWS_REGION##',
        ...(updated.credentials || {}),
      };
    }
  }

  if (name === 'azure_cs') {
    if (typeof updated.credentials !== 'string') {
      updated.credentials = {
        connectionString: '##AZURE_CS_CONNECTION_KEY##',
        ...(updated.credentials || {}),
      };
    }
  }

  if (name === 'ms365') {
    if (typeof updated.credentials !== 'string') {
      updated.credentials = {
        tenantId: '##MS365_TENANT_ID##',
        clientId: '##MS365_CLIENT_ID##',
        clientSecret: '##MS365_CLIENT_SECRET##',
        ...(updated.credentials || {}),
      };
    }
  }

  return updated;
}

export function phoneProviderDefaults(phoneProvider) {
  const updated = { ...phoneProvider };

  const removeKeysFromOutput = [
    'id',
    'created_at',
    'updated_at',
    'channel',
    'tenant',
    'credentials',
  ];
  removeKeysFromOutput.forEach((key) => {
    if (key in updated) {
      delete updated[key];
    }
  });

  const apiKeyProviders = ['twilio'];

  // Add placeholder for credentials as they cannot be exported
  const { name } = updated;

  if (apiKeyProviders.includes(name)) {
    updated.credentials = {
      auth_token: `##${name.toUpperCase()}_AUTH_TOKEN##`,
    };
  } else if (name === 'custom') {
    // The `custom` provider has no exportable secrets, but the API requires a
    // `credentials` object on import even when empty. Emit an empty object so
    // exported configs round-trip cleanly.
    updated.credentials = {};
  }
  return updated;
}

export function phoneTemplatesDefaults(phoneTemplate) {
  const updated = { ...phoneTemplate };

  // Strip read-only fields that are returned by the API but should not be included in exported config
  const removeKeysFromOutput = [
    'id',
    'channel',
    'customizable',
    'tenant',
    'created_at',
    'updated_at',
  ];
  removeKeysFromOutput.forEach((key) => {
    if (key in updated) {
      delete updated[key];
    }
  });

  return updated;
}

export function connectionDefaults(connection, config?: Pick<Config, 'AUTH0_EXPORT_SECRETS'>) {
  if (!isExportSecrets(config) && connection.options) {
    // Mask secret for key: connection.options.client_secret
    maskSecretAtPath({
      resourceTypeName: 'connections',
      maskedKeyName: connection.strategy,
      maskOnObj: connection.options,
      keyJsonPath: 'client_secret',
    });
  }
  return connection;
}

export function logStreamDefaults(logStreams, config?: Pick<Config, 'AUTH0_EXPORT_SECRETS'>) {
  if (isExportSecrets(config)) return logStreams;

  // masked sensitive fields
  const sensitiveKeys = [
    'httpAuthorization',
    'splunkToken',
    'datadogApiKey',
    'mixpanelServiceAccountPassword',
    'segmentWriteKey',
  ];
  const maskedLogStreams = logStreams.map((logStream) => {
    if (logStream.sink) {
      sensitiveKeys.forEach((key) => {
        if (logStream.sink && logStream.sink[key]) {
          maskSecretAtPath({
            resourceTypeName: 'logStreams',
            maskedKeyName: logStream.type,
            maskOnObj: logStream.sink,
            keyJsonPath: key,
          });
        }
      });
    }
    return logStream;
  });

  return maskedLogStreams;
}

export function eventStreamDefaults(
  eventStreams: any[],
  config?: Pick<Config, 'AUTH0_EXPORT_SECRETS'>
): any[] {
  return eventStreams.map((stream) => {
    const { created_at: _ca, updated_at: _ua, ...rest } = stream;
    stream = rest;

    if (isExportSecrets(config)) return stream;
    if (stream.destination?.type !== 'webhook') return stream;

    const auth = stream.destination.configuration?.webhook_authorization;
    if (!auth) return stream;

    const method = auth.method;
    let maskedAuth: { [key: string]: any };

    if (method === 'basic') {
      maskedAuth = {
        method,
        username: auth.username ?? '',
        password: `##EVENT_STREAM_WEBHOOK_BASIC_AUTH_PASSWORD##`,
      };
    } else if (method === 'bearer') {
      maskedAuth = { method, token: `##EVENT_STREAM_WEBHOOK_BEARER_TOKEN##` };
    } else if (method === 'custom_header') {
      maskedAuth = {
        method,
        header_key: auth.header_key ?? '',
        header_value: `##EVENT_STREAM_WEBHOOK_HEADER_VALUE##`,
      };
    } else {
      // Unknown auth method — preserve as-is rather than silently dropping credentials
      return stream;
    }

    return {
      ...stream,
      destination: {
        ...stream.destination,
        configuration: {
          ...stream.destination.configuration,
          webhook_authorization: maskedAuth,
        },
      },
    };
  });
}

// The API never returns a metric stream's api_key, so export a placeholder that can be mapped on
// import (the key is required to create a metric stream)
export function metricStreamDefaults(metricStreams: any[]): any[] {
  return metricStreams.map((stream) => {
    const { created_at: _ca, updated_at: _ua, ...rest } = stream;
    const destinationType = rest.destination?.type;
    if (!destinationType || rest.destination.configuration?.api_key) return rest;

    return {
      ...rest,
      destination: {
        ...rest.destination,
        configuration: {
          ...rest.destination.configuration,
          api_key: `##METRIC_STREAM_${destinationType.toUpperCase()}_API_KEY##`,
        },
      },
    };
  });
}

/**
 * Sorts primitive arrays (e.g. `shields`, `admin_notification_frequency`) within the
 * attackProtection subtree in place, so repeated exports produce deterministic output.
 * These are unordered, string-typed enum sets — ordering is cosmetic. Object arrays are
 * left as-is.
 */
export function sortAttackProtectionArrays(attackProtection: AttackProtection): AttackProtection {
  const sortArraysDeep = (value: unknown): void => {
    if (Array.isArray(value)) {
      const isPrimitiveArray = value.every((item) => item === null || typeof item !== 'object');
      if (isPrimitiveArray) {
        value.sort();
      } else {
        value.forEach(sortArraysDeep);
      }
      return;
    }

    if (value && typeof value === 'object') {
      Object.values(value).forEach(sortArraysDeep);
    }
  };

  sortArraysDeep(attackProtection);

  return attackProtection;
}

export function attackProtectionDefaults(
  attackProtection: AttackProtection,
  config?: Pick<Config, 'AUTH0_EXPORT_SECRETS'>
) {
  if (isExportSecrets(config)) return attackProtection;

  const { captcha } = attackProtection;

  if (captcha) {
    const providersWithSecrets = ['arkose', 'hcaptcha', 'friendly_captcha', 'recaptcha_v2'];

    providersWithSecrets.forEach((provider) => {
      if (captcha[provider]) {
        captcha[provider] = {
          ...captcha[provider],
          secret: `##CAPTCHA_${provider.toUpperCase()}_SECRET##`,
        };
      }
    });

    if ('recaptcha_enterprise' in captcha) {
      captcha.recaptcha_enterprise = {
        ...captcha.recaptcha_enterprise,
        api_key: '##CAPTCHA_RECAPTCHA_ENTERPRISE_API_KEY##',
        project_id: '##CAPTCHA_RECAPTCHA_ENTERPRISE_PROJECT_ID##',
      };
    }

    attackProtection.captcha = captcha;
  }

  return attackProtection;
}
