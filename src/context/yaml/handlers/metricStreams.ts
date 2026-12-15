import { YAMLHandler } from '.';
import YAMLContext from '..';
import { Asset, ParsedAsset } from '../../../types';
import { metricStreamDefaults } from '../../defaults';

type ParsedMetricStreams = ParsedAsset<'metricStreams', Asset[]>;

async function parse(context: YAMLContext): Promise<ParsedMetricStreams> {
  const { metricStreams } = context.assets;

  if (!metricStreams) return { metricStreams: null };

  return {
    metricStreams,
  };
}

async function dump(context: YAMLContext): Promise<ParsedMetricStreams> {
  const { metricStreams } = context.assets;

  if (!metricStreams) return { metricStreams: null };

  return {
    metricStreams: metricStreamDefaults(metricStreams),
  };
}

const metricStreamsHandler: YAMLHandler<ParsedMetricStreams> = {
  parse,
  dump,
};

export default metricStreamsHandler;
