function xmlEscape(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function htmlEscape(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function toJUnit({ run, project, collection, results }) {
  const summary = run.summary || {};
  const failures = results.filter((result) => result.status === 'failed').length;
  const skipped = results.filter((result) => result.status === 'skipped').length;
  const durationSeconds = ((summary.durationMs || 0) / 1000).toFixed(3);
  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<testsuites name="${xmlEscape(project?.name || 'API Automation')}" tests="${results.length}" failures="${failures}" errors="0" skipped="${skipped}" time="${durationSeconds}">`,
    `  <testsuite name="${xmlEscape(collection?.name || 'Run')} · ${xmlEscape(run.id)}" tests="${results.length}" failures="${failures}" errors="0" skipped="${skipped}" time="${durationSeconds}" timestamp="${xmlEscape(run.started_at || run.created_at)}">`,
  ];
  for (const result of results) {
    const time = ((result.duration_ms || 0) / 1000).toFixed(3);
    lines.push(
      `    <testcase classname="${xmlEscape(result.category || 'test')}" name="${xmlEscape(result.name)}" time="${time}">`
    );
    if (result.status === 'failed') {
      const failedAssertions = (result.assertions || []).filter((assertion) => !assertion.passed && !assertion.soft);
      const message = result.error || failedAssertions[0]?.error || failedAssertions[0]?.name || 'Test failed';
      const details = (result.assertions || [])
        .map(
          (assertion) =>
            `${assertion.passed ? 'PASS' : assertion.soft ? 'WARN' : 'FAIL'} · ${assertion.name}${
              assertion.error ? ` — ${assertion.error}` : ''
            }`
        )
        .join('\n');
      lines.push(`      <failure message="${xmlEscape(message)}">${xmlEscape(details)}</failure>`);
    } else if (result.status === 'skipped') {
      lines.push(`      <skipped message="${xmlEscape(result.error || 'Skipped')}"/>`);
    }
    if (result.response?.body) {
      lines.push(`      <system-out>${xmlEscape(result.response.body.slice(0, 4000))}</system-out>`);
    }
    lines.push('    </testcase>');
  }
  lines.push('  </testsuite>', '</testsuites>');
  return lines.join('\n');
}

export function toReportHtml({ run, project, collection, environment, results }) {
  const summary = run.summary || {};
  const statusColor = (status) =>
    status === 'passed' ? '#059669' : status === 'failed' ? '#dc2626' : status === 'skipped' ? '#b45309' : '#475569';
  const statusBg = (status) =>
    status === 'passed' ? '#ecfdf5' : status === 'failed' ? '#fef2f2' : status === 'skipped' ? '#fffbeb' : '#f1f5f9';

  const rows = results
    .map((result) => {
      const assertions = (result.assertions || [])
        .map(
          (assertion) => `<tr>
            <td style="width:70px"><span class="dot ${assertion.passed ? 'pass' : assertion.soft ? 'warn' : 'fail'}"></span>${
              assertion.passed ? 'Pass' : assertion.soft ? 'Warn' : 'Fail'
            }</td>
            <td>${htmlEscape(assertion.name)}</td>
            <td class="muted">${htmlEscape(assertion.error || '')}</td>
          </tr>`
        )
        .join('');
      return `<details class="result">
        <summary>
          <span class="pill" style="color:${statusColor(result.status)};background:${statusBg(result.status)}">${htmlEscape(
            result.status
          )}</span>
          <span class="name">${htmlEscape(result.name)}</span>
          <span class="muted">${htmlEscape(result.category)} · ${result.duration_ms || 0} ms</span>
        </summary>
        <div class="result-body">
          ${
            result.request
              ? `<div class="http"><code>${htmlEscape(result.request.method)} ${htmlEscape(result.request.url)}</code></div>`
              : ''
          }
          ${
            result.response
              ? `<div class="http"><code>HTTP ${result.response.status} · ${result.response.size || 0} bytes · ${
                  result.response.durationMs || 0
                } ms</code></div>`
              : ''
          }
          <table class="assertions"><thead><tr><th>Result</th><th>Assertion</th><th>Details</th></tr></thead><tbody>${
            assertions || '<tr><td colspan="3" class="muted">No assertions recorded</td></tr>'
          }</tbody></table>
          ${
            result.response?.body
              ? `<pre>${htmlEscape(result.response.body.slice(0, 8000))}</pre>`
              : ''
          }
        </div>
      </details>`;
    })
    .join('');

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${htmlEscape(collection?.name || 'Run')} · API test report</title>
<style>
  :root { color-scheme: light; }
  * { box-sizing: border-box; }
  body { margin: 0; background: #f1f5f9; color: #0f172a; font: 14px/1.5 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; }
  .wrap { max-width: 1080px; margin: 0 auto; padding: 40px 24px 80px; }
  header { background: linear-gradient(135deg, #0f172a, #1e293b); color: #f8fafc; border-radius: 16px; padding: 32px; }
  header h1 { margin: 0 0 6px; font-size: 26px; letter-spacing: -0.02em; }
  header p { margin: 0; color: #94a3b8; }
  .cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 12px; margin: 20px 0 28px; }
  .card { background: #fff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 18px; }
  .card .label { font-size: 11px; letter-spacing: .08em; text-transform: uppercase; color: #64748b; font-weight: 600; }
  .card .value { font-size: 26px; font-weight: 700; margin-top: 4px; }
  h2 { font-size: 16px; margin: 30px 0 12px; }
  .result { background: #fff; border: 1px solid #e2e8f0; border-radius: 12px; margin-bottom: 10px; overflow: hidden; }
  .result summary { display: flex; gap: 12px; align-items: center; padding: 14px 18px; cursor: pointer; list-style: none; }
  .result summary::-webkit-details-marker { display: none; }
  .result .name { font-weight: 600; flex: 1; }
  .pill { font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: .04em; border-radius: 999px; padding: 3px 9px; }
  .muted { color: #64748b; }
  .result-body { border-top: 1px solid #e2e8f0; padding: 16px 18px; }
  .http { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 10px 12px; margin-bottom: 10px; overflow: auto; }
  code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; }
  pre { background: #0f172a; color: #e2e8f0; padding: 14px; border-radius: 10px; overflow: auto; font-size: 12px; }
  table { width: 100%; border-collapse: collapse; }
  th, td { text-align: left; padding: 8px 10px; border-bottom: 1px solid #eef2f7; vertical-align: top; font-size: 13px; }
  th { font-size: 11px; text-transform: uppercase; letter-spacing: .05em; color: #64748b; }
  .dot { width: 8px; height: 8px; border-radius: 999px; display: inline-block; margin-right: 6px; }
  .dot.pass { background: #10b981; } .dot.fail { background: #ef4444; } .dot.warn { background: #f59e0b; }
  .assertions tr td:first-child { white-space: nowrap; }
  footer { margin-top: 40px; text-align: center; color: #94a3b8; font-size: 12px; }
</style>
</head>
<body>
<div class="wrap">
  <header>
    <h1>${htmlEscape(collection?.name || 'API test run')}</h1>
    <p>${htmlEscape(project?.name || '')} · run ${htmlEscape(run.id)} · ${htmlEscape(
      run.finished_at || run.created_at
    )}${environment ? ` · env ${htmlEscape(environment.name)}` : ''}</p>
  </header>
  <div class="cards">
    <div class="card"><div class="label">Status</div><div class="value" style="color:${statusColor(
      run.status === 'completed' && (summary.failed || 0) > 0 ? 'failed' : 'passed'
    )}">${htmlEscape(run.status)}</div></div>
    <div class="card"><div class="label">Pass rate</div><div class="value">${summary.passRate ?? 0}%</div></div>
    <div class="card"><div class="label">Passed</div><div class="value" style="color:#059669">${summary.passed || 0}</div></div>
    <div class="card"><div class="label">Failed</div><div class="value" style="color:#dc2626">${summary.failed || 0}</div></div>
    <div class="card"><div class="label">Skipped</div><div class="value" style="color:#b45309">${summary.skipped || 0}</div></div>
    <div class="card"><div class="label">Duration</div><div class="value">${((summary.durationMs || 0) / 1000).toFixed(
      1
    )}s</div></div>
  </div>
  <h2>Results (${results.length})</h2>
  ${rows || '<p class="muted">No results</p>'}
  <footer>Generated by API Automation Portal</footer>
</div>
</body>
</html>`;
}
