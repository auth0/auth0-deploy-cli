import path from 'path';
import fs from 'fs-extra';
import { constants } from '../../../tools';
import { getFiles, existsMustBeDir, dumpJSON, loadJSON, sanitize } from '../../../utils';
import { DirectoryHandler } from '.';
import DirectoryContext from '..';
import { Asset, ParsedAsset } from '../../../types';
import { metricStreamDefaults } from '../../defaults';

type ParsedMetricStreams = ParsedAsset<'metricStreams', Asset[]>;

function parse(context: DirectoryContext): ParsedMetricStreams {
  const metricStreamsDirectory = path.join(context.filePath, constants.METRIC_STREAMS_DIRECTORY);
  if (!existsMustBeDir(metricStreamsDirectory)) return { metricStreams: null };

  const foundFiles = getFiles(metricStreamsDirectory, ['.json']);

  const metricStreams = foundFiles
    .map((f) =>
      loadJSON(f, {
        mappings: context.mappings,
        disableKeywordReplacement: context.disableKeywordReplacement,
      })
    )
    .filter((p) => Object.keys(p).length > 0);

  return {
    metricStreams,
  };
}

async function dump(context: DirectoryContext): Promise<void> {
  const { metricStreams } = context.assets;

  if (!metricStreams) return;

  const metricStreamsDirectory = path.join(context.filePath, constants.METRIC_STREAMS_DIRECTORY);

  fs.ensureDirSync(metricStreamsDirectory);

  const expectedFiles = new Set<string>();

  metricStreamDefaults(metricStreams).forEach((metricStream) => {
    const fileName = `${sanitize(metricStream.name)}.json`;
    dumpJSON(path.join(metricStreamsDirectory, fileName), metricStream);
    expectedFiles.add(fileName);
  });

  // Remove files for metric streams no longer present in the tenant
  for (const existing of fs.readdirSync(metricStreamsDirectory)) {
    const fullPath = path.join(metricStreamsDirectory, existing);
    if (fs.statSync(fullPath).isFile() && !expectedFiles.has(existing)) {
      fs.removeSync(fullPath);
    }
  }
}

const metricStreamsHandler: DirectoryHandler<ParsedMetricStreams> = {
  parse,
  dump,
};

export default metricStreamsHandler;
