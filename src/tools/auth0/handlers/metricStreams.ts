import { isEqual } from 'lodash';
import { Management } from 'auth0';
import DefaultAPIHandler, { order } from './default';
import { Asset, Assets, CalculatedChanges } from '../../../types';
import { isFeatureNotEnabledError } from '../../utils';
import log from '../../../logger';

export const schema = {
  type: 'array',
  items: {
    type: 'object',
    properties: {
      id: { type: 'string' },
      name: { type: 'string' },
      status: { type: 'string', enum: ['enabled', 'disabled'] },
      subscriptions: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            metric_type: { type: 'string' },
          },
          required: ['metric_type'],
        },
      },
      destination: {
        type: 'object',
        properties: {
          type: { type: 'string', enum: ['datadog', 'otlp', 'cloudwatch'] },
          configuration: { type: 'object' },
        },
        required: ['type', 'configuration'],
      },
    },
    required: ['name', 'subscriptions', 'destination'],
  },
};

export type MetricStream = Management.MetricStreamResponse;

// Only the configuration keys present in the config are compared, since the API fills in defaults
// (e.g. `protocol`) the config can omit. api_key is never returned, so it is not compared.
const destinationDiffers = (local: any, remote: any): boolean => {
  if (!remote || local.type !== remote.type) return true;
  const { api_key: _apiKey, ...configuration } = local.configuration || {};
  return Object.keys(configuration).some(
    (key) => !isEqual(configuration[key], remote.configuration?.[key])
  );
};

const withoutDestination = (stream: Asset): Asset => {
  const { destination: _destination, ...rest } = stream;
  return rest;
};

export default class MetricStreamsHandler extends DefaultAPIHandler {
  existing: Asset[] | null;

  // Why metric streams can't be read on this tenant, when the API reports they are unavailable
  private metricStreamsUnavailable: string | null = null;

  constructor(config: DefaultAPIHandler) {
    super({
      ...config,
      type: 'metricStreams',
      identifiers: ['id', 'name'],
      // A config exported with AUTH0_EXPORT_IDENTIFIERS carries the source tenant's id, which
      // the create endpoint rejects
      stripCreateFields: ['id', 'created_at', 'updated_at'],
      stripUpdateFields: ['created_at', 'updated_at'],
      // The API never returns api_key, so it would otherwise always show as a change
      ignoreDryRunFields: ['destination.configuration.api_key'],
    });
  }

  objString(item: Asset): string {
    return super.objString(item.name);
  }

  async getType(): Promise<Asset[] | null> {
    if (this.existing || this.metricStreamsUnavailable) return this.existing;

    const metricStreams: Asset[] = [];
    try {
      let page = await this.client.metricStreams.list();
      metricStreams.push(...page.data);
      while (page.hasNextPage()) {
        page = await page.getNextPage();
        metricStreams.push(...page.data);
      }
    } catch (err) {
      if (isFeatureNotEnabledError(err)) {
        log.debug(
          'Metric Streams are not enabled for this tenant. Contact Auth0 support to enable the Metric Streams feature.'
        );
        this.metricStreamsUnavailable = 'not enabled for this tenant';
        return null;
      }
      // Endpoint not available on this tenant or region; skip like other EA handlers so the
      // rest of the export still works
      if (err.statusCode === 404 || err.statusCode === 501) {
        log.debug(`Metric Streams API is not available on this tenant (HTTP ${err.statusCode}).`);
        this.metricStreamsUnavailable = `not available on this tenant (HTTP ${err.statusCode})`;
        return null;
      }
      throw err;
    }

    this.existing = metricStreams;
    return this.existing;
  }

  // Mirror processChanges, which skips metric streams when the feature is unavailable, so the
  // preview doesn't list every configured stream as a create
  async dryRunChanges(assets: Assets): Promise<CalculatedChanges> {
    await this.getType();
    if (this.metricStreamsUnavailable) {
      return { del: [], create: [], update: [], conflicts: [] };
    }
    return super.dryRunChanges(assets);
  }

  @order('75')
  async processChanges(assets: Assets): Promise<void> {
    const { metricStreams } = assets;

    if (!metricStreams) return;

    await this.getType();
    if (this.metricStreamsUnavailable) {
      if (metricStreams.length > 0) {
        log.warn(
          `Metric Streams are ${this.metricStreamsUnavailable}. Skipping ${metricStreams.length} configured metric stream(s).`
        );
      }
      return;
    }

    const changes = await this.calcChanges(assets).then((changesResponse) => ({
      ...changesResponse,
      // The API rejects any PATCH that includes a destination, so only the other mutable fields
      // are updated. Changing a destination requires deleting and recreating the metric stream.
      update: changesResponse.update.map((stream: Asset) => {
        const current = (this.existing || []).find((existing) => existing.id === stream.id);
        if (
          stream.destination &&
          current &&
          destinationDiffers(stream.destination, current.destination)
        ) {
          log.warn(
            `Skipping destination update for metric stream "${stream.name}": a metric stream's destination cannot be changed after creation. Delete and recreate the metric stream to change it.`
          );
        }
        return withoutDestination(stream);
      }),
      // Conflicts are the tenant's streams renamed temporarily, sent with the same PATCH
      conflicts: changesResponse.conflicts.map(withoutDestination),
    }));

    await super.processChanges(assets, changes);
  }
}
