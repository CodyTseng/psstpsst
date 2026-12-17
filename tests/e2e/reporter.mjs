import { styleText } from 'node:util';

function duration(ms) {
  if (ms == null) return '';
  if (ms < 1000) return Math.round(ms) + 'ms';
  const tenths = Math.round(ms / 100);
  if (tenths < 600) return (tenths / 10).toFixed(1) + 's';
  const seconds = Math.round(ms / 1000);
  return Math.floor(seconds / 60) + 'm ' + String(seconds % 60).padStart(2, '0') + 's';
}

const title = (name) => name.replace(/\bios\b/g, 'iOS').replace(/\bandroid\b/g, 'Android');

export function reporter(suite) {
  const out = process.stdout;
  const interactive = out.isTTY && process.env.TERM !== 'dumb';
  const paint = (color, text) => (interactive ? styleText(color, text) : text);
  const width = () => Math.min(88, (out.columns || 80) - 1);
  const rule = () => console.log(paint('dim', '-'.repeat(width())));
  const status = (passed) => (passed ? paint('green', 'PASS') : paint('red', 'FAIL'));
  const started = performance.now();
  let running = false;

  console.log(paint('bold', 'PsstPsst E2E  /  ' + title(suite)));
  rule();
  console.log(' #  Status    Time  Scenario');

  return {
    start(name) {
      if (!interactive) return;
      running = true;
      out.write(paint('cyan', ('    RUN             ' + title(name)).slice(0, width())));
    },
    result({ name, status: state, ms, reason }, index) {
      if (running) {
        out.cursorTo(0);
        out.clearLine(0);
        running = false;
      }
      const prefix =
        String(index).padStart(2) +
        '  ' +
        status(state === 'passed') +
        '  ' +
        duration(ms).padStart(8) +
        '  ';
      // Wrap the scenario without splitting words or moving the time column.
      const lines = [''];
      for (const word of title(name).split(' ')) {
        const last = lines.at(-1);
        if (last && last.length + word.length + 1 > width() - 20) lines.push(word);
        else lines[lines.length - 1] = last ? last + ' ' + word : word;
      }
      console.log(prefix + lines.join('\n' + ' '.repeat(20)));
      if (reason) console.log(paint('red', '    ' + reason));
    },
    finish(results, passed) {
      const count = results.filter((r) => r.status === 'passed').length;
      rule();
      console.log(
        status(passed) +
          '  ' +
          count +
          ' passed  /  ' +
          (results.length - count) +
          ' failed  /  ' +
          duration(performance.now() - started),
      );
    },
  };
}
