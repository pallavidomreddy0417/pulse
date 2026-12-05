import { Router } from 'express';
import { all, get } from '../db.js';
import { authRequired } from '../auth.js';
import { decorateRun } from './projects.routes.js';
import { parseJson } from '../utils.js';

const router = Router();
router.use(authRequired);

router.get('/', (req, res) => {
  const totals = {
    projects: get('SELECT COUNT(*) AS n FROM projects').n,
    collections: get('SELECT COUNT(*) AS n FROM collections').n,
    tests: get('SELECT COUNT(*) AS n FROM tests').n,
    scenarios: get('SELECT COUNT(*) AS n FROM scenarios').n,
    runs: get('SELECT COUNT(*) AS n FROM runs').n,
  };

  const recent = all(
    `SELECT r.*, p.name AS project_name, c.name AS collection_name, s.name AS scenario_name, e.name AS environment_name
     FROM runs r
     LEFT JOIN projects p ON p.id = r.project_id
     LEFT JOIN collections c ON c.id = r.collection_id
     LEFT JOIN scenarios s ON s.id = r.scenario_id
     LEFT JOIN environments e ON e.id = r.environment_id
     ORDER BY r.created_at DESC LIMIT 8`
  ).map(decorateRun);

  const runRows = all('SELECT summary, finished_at, created_at FROM runs ORDER BY created_at DESC LIMIT 30').map((row) => ({
    summary: parseJson(row.summary, {}),
    at: row.finished_at || row.created_at,
  }));
  const completed = runRows.filter((row) => (row.summary.completed || 0) > 0);
  const passed = completed.reduce((sum, row) => sum + (row.summary.passed || 0), 0);
  const failed = completed.reduce((sum, row) => sum + (row.summary.failed || 0), 0);
  const executed = passed + failed;

  const trend = [...completed]
    .slice(0, 20)
    .reverse()
    .map((row, index) => ({
      index: index + 1,
      at: row.at,
      passRate: row.summary.passRate || 0,
      passed: row.summary.passed || 0,
      failed: row.summary.failed || 0,
    }));

  const projects = all('SELECT * FROM projects ORDER BY created_at DESC LIMIT 6').map((project) => {
    const counts = get(
      `SELECT
         (SELECT COUNT(*) FROM collections WHERE project_id = ?) AS collections,
         (SELECT COUNT(*) FROM tests WHERE collection_id IN (SELECT id FROM collections WHERE project_id = ?)) AS tests,
         (SELECT COUNT(*) FROM scenarios WHERE collection_id IN (SELECT id FROM collections WHERE project_id = ?)) AS scenarios
      `,
      [project.id, project.id, project.id]
    );
    const lastRun = get('SELECT id, status, summary, created_at FROM runs WHERE project_id = ? ORDER BY created_at DESC LIMIT 1', [
      project.id,
    ]);
    return {
      id: project.id,
      name: project.name,
      description: project.description,
      created_at: project.created_at,
      collection_count: counts.collections,
      test_count: counts.tests,
      scenario_count: counts.scenarios,
      last_run: lastRun ? { ...lastRun, summary: parseJson(lastRun.summary, {}) } : null,
    };
  });

  res.json({
    totals: {
      ...totals,
      passRate: executed ? Math.round((passed / executed) * 1000) / 10 : null,
      passed,
      failed,
    },
    trend,
    recentRuns: recent,
    projects,
  });
});

export default router;
