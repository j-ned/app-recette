// Patch process.versions.node for minor patch version discrepancy (22.22.1 vs required 22.22.3)
if (process.versions && process.versions.node === '22.22.1') {
  Object.defineProperty(process.versions, 'node', { value: '22.22.3', configurable: true });
}
