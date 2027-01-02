// Generated from start-command 1.3.0 (Unlicense). Run bun scripts/build-start-formatters.mjs to update.
const TIMELINE_MARKER = '│';
const SUCCESS_MARKER = '✓';
const FAILURE_MARKER = '✗';
function createTimelineLine(label, value) {
  const paddedLabel = label.padEnd(10);
  return `${TIMELINE_MARKER} ${paddedLabel}${value}`;
}
function createEmptyTimelineLine() {
  return TIMELINE_MARKER;
}
function createCommandLine(command) {
  return `$ ${command}`;
}
function getResultMarker(exitCode) {
  return exitCode === 0 ? SUCCESS_MARKER : FAILURE_MARKER;
}
function createStartBlock(options) {
  const { sessionId, timestamp, command, deferCommand = false } = options;
  const lines = [];
  lines.push(createTimelineLine('session', sessionId));
  lines.push(createTimelineLine('start', timestamp));
  lines.push(createEmptyTimelineLine());
  if (!deferCommand) {
    lines.push(createCommandLine(command));
  }
  return lines.join('\n');
}
function formatDuration(durationMs) {
  const seconds = durationMs / 1000;
  if (seconds < 0.001) {
    return '0.001s';
  } else if (seconds < 10) {
    return `${seconds.toFixed(3)}s`;
  } else if (seconds < 100) {
    return `${seconds.toFixed(2)}s`;
  } else {
    return `${seconds.toFixed(1)}s`;
  }
}
function createFinishBlock(options) {
  const { sessionId, timestamp, exitCode, logPath, durationMs } = options;
  const lines = [];
  lines.push(getResultMarker(exitCode));
  lines.push(createTimelineLine('finish', timestamp));
  if (durationMs !== undefined && durationMs !== null) {
    lines.push(createTimelineLine('duration', formatDuration(durationMs)));
  }
  lines.push(createTimelineLine('exit', String(exitCode)));
  if (options.signal) {
    lines.push(createTimelineLine('signal', options.signal));
  }
  lines.push(createEmptyTimelineLine());
  if (logPath !== undefined && logPath !== null) {
    lines.push(createTimelineLine('log', logPath));
  }
  lines.push(createTimelineLine('session', sessionId));
  return lines.join('\n');
}
export { createFinishBlock, createStartBlock };
