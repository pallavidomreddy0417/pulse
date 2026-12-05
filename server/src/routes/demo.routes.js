/**
 * Self-contained demo API used by the sample Postman collection so that a new
 * installation can demonstrate the whole flow offline. State is in-memory.
 */
import { Router } from 'express';

const router = Router();

let nextId = 3;
let users = [
  { id: 1, name: 'Grace Hopper', email: 'grace@example.com', role: 'admin', created_at: new Date().toISOString() },
  { id: 2, name: 'Alan Turing', email: 'alan@example.com', role: 'member', created_at: new Date().toISOString() },
];

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

function authorized(req) {
  const header = req.get('authorization') || '';
  return /^Bearer\s+demo-token[-\w]*$/i.test(header.trim());
}

function requireAuth(req, res, next) {
  if (!authorized(req)) return res.status(401).json({ error: 'Unauthorized', message: 'A valid bearer token is required' });
  return next();
}

router.get('/health', (req, res) => {
  res.json({ ok: true, service: 'demo-api', time: new Date().toISOString() });
});

router.post('/auth/login', (req, res) => {
  const { email, password } = req.body || {};
  if (!email || !password) return res.status(400).json({ error: 'ValidationError', message: 'email and password are required' });
  if (email !== 'demo@example.com' || password !== 'demo1234') {
    return res.status(401).json({ error: 'Unauthorized', message: 'Invalid credentials' });
  }
  res.json({
    token: `demo-token-${Date.now().toString(36)}`,
    expires_in: 3600,
    user: { id: 100, name: 'Demo User', email },
  });
});

router.get('/users', requireAuth, (req, res) => {
  const role = req.query.role;
  const list = role ? users.filter((user) => user.role === role) : users;
  res.json(list);
});

router.post('/users', requireAuth, (req, res) => {
  const { name, email, role } = req.body || {};
  if (!name || !email) return res.status(400).json({ error: 'ValidationError', message: 'name and email are required' });
  if (!EMAIL_RE.test(email)) return res.status(422).json({ error: 'ValidationError', message: 'email is invalid' });
  if (users.some((user) => user.email.toLowerCase() === String(email).toLowerCase())) {
    return res.status(409).json({ error: 'Conflict', message: 'A user with that email already exists' });
  }
  const user = {
    id: nextId++,
    name,
    email,
    role: role === 'admin' ? 'admin' : 'member',
    created_at: new Date().toISOString(),
  };
  users.push(user);
  res.status(201).json(user);
});

router.get('/users/:id', requireAuth, (req, res) => {
  const user = users.find((entry) => String(entry.id) === String(req.params.id));
  if (!user) return res.status(404).json({ error: 'NotFound', message: 'User not found' });
  res.json(user);
});

router.put('/users/:id', requireAuth, (req, res) => {
  const user = users.find((entry) => String(entry.id) === String(req.params.id));
  if (!user) return res.status(404).json({ error: 'NotFound', message: 'User not found' });
  if (!req.body?.name) return res.status(400).json({ error: 'ValidationError', message: 'name is required' });
  user.name = req.body.name;
  if (req.body.email) user.email = req.body.email;
  if (req.body.role) user.role = req.body.role;
  res.json(user);
});

router.delete('/users/:id', requireAuth, (req, res) => {
  const index = users.findIndex((entry) => String(entry.id) === String(req.params.id));
  if (index === -1) return res.status(404).json({ error: 'NotFound', message: 'User not found' });
  users.splice(index, 1);
  res.status(204).end();
});

router.post('/echo', (req, res) => {
  res.json({ received: req.body ?? null, headers: req.headers });
});

router.post('/reset', (req, res) => {
  users = [
    { id: 1, name: 'Grace Hopper', email: 'grace@example.com', role: 'admin', created_at: new Date().toISOString() },
    { id: 2, name: 'Alan Turing', email: 'alan@example.com', role: 'member', created_at: new Date().toISOString() },
  ];
  nextId = 3;
  res.json({ ok: true, users: users.length });
});

export default router;
