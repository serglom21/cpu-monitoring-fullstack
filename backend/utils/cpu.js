/**
 * CPU measurement utilities.
 *
 * process.cpuUsage() returns cumulative microseconds of user+system CPU time
 * consumed by the Node.js process since it started. Taking a delta between
 * two calls gives us exactly how much CPU this operation consumed — which is
 * what we attach to spans and emit as metrics so Sentry can surface which
 * code paths are CPU-hungry.
 */

const os = require('os');

/**
 * Returns current process CPU time in milliseconds (user + system).
 * Use as a bookmark: call before an operation, call after, subtract to get delta.
 */
function getProcessCpuMs() {
  const usage = process.cpuUsage();
  return (usage.user + usage.system) / 1000;
}

/**
 * Returns system-wide CPU idle ratio across all cores (0–100 scale).
 * Useful for the /api/health endpoint to report overall host load.
 */
function getSystemCpuInfo() {
  const cpus = os.cpus();
  let totalIdle = 0;
  let totalTick = 0;

  for (const cpu of cpus) {
    for (const type of Object.keys(cpu.times)) {
      totalTick += cpu.times[type];
    }
    totalIdle += cpu.times.idle;
  }

  const avgIdle = totalIdle / cpus.length;
  const avgTotal = totalTick / cpus.length;
  const idlePct = (avgIdle / avgTotal) * 100;

  return {
    cores: cpus.length,
    model: cpus[0]?.model ?? 'unknown',
    idlePct: parseFloat(idlePct.toFixed(2)),
    busyPct: parseFloat((100 - idlePct).toFixed(2)),
  };
}

/**
 * Returns current process memory usage in MB.
 */
function getMemoryUsageMb() {
  const mem = process.memoryUsage();
  return {
    heapUsedMb: parseFloat((mem.heapUsed / 1024 / 1024).toFixed(2)),
    heapTotalMb: parseFloat((mem.heapTotal / 1024 / 1024).toFixed(2)),
    rssMb: parseFloat((mem.rss / 1024 / 1024).toFixed(2)),
    externalMb: parseFloat((mem.external / 1024 / 1024).toFixed(2)),
  };
}

module.exports = { getProcessCpuMs, getSystemCpuInfo, getMemoryUsageMb };
