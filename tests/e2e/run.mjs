import { fork } from 'node:child_process';

// Playwright's Electron launcher exits the process on SIGINT. Keep it outside
// the terminal process group and request cleanup over IPC instead.
const runner = fork(new URL('./runner.mjs', import.meta.url), process.argv.slice(2), {
  detached: true,
});
let interrupted;
function interrupt(signal) {
  if (interrupted || !runner.connected) return;
  interrupted = signal;
  runner.send('interrupt', () => {});
}
process.on('SIGINT', interrupt);
process.on('SIGTERM', interrupt);

runner.once('exit', (code) => {
  if (interrupted) process.exitCode = interrupted === 'SIGINT' ? 130 : 143;
  else process.exitCode = code ?? 1;
});
