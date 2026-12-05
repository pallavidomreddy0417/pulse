import { useRef, useState } from 'react';
import { FileJson, Globe2, Plus, Trash2, UploadCloud, X } from 'lucide-react';
import { api } from '../lib/api.js';
import { useToast } from '../state/ToastContext.jsx';
import { Button, Field, Input, Modal, Select, Tabs, Textarea } from './ui.jsx';

const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'];

function blankRequest() {
  return {
    name: '',
    method: 'GET',
    url: '',
    headers: '',
    body: '',
    authType: 'none',
    token: '',
    username: '',
    password: '',
    apiKey: 'X-Api-Key',
    apiKeyValue: '',
    apiKeyIn: 'header',
  };
}

function blankVariable() {
  return { key: '', value: '', secret: false, enabled: true };
}

function isCollection(payload) {
  return Boolean(payload && typeof payload === 'object' && payload.info && Array.isArray(payload.item));
}

function isEnvironment(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return false;
  const scope = String(payload._postman_variable_scope || payload.scope || '').toLowerCase();
  if (scope === 'environment' || scope === 'globals') return true;
  return Array.isArray(payload.values);
}

function detectKind(payload) {
  if (isCollection(payload)) return 'collection';
  if (isEnvironment(payload)) return 'environment';
  return null;
}

function fileBaseName(fileName) {
  return String(fileName || '')
    .replace(/\.postman_(collection|environment)\.json$/i, '')
    .replace(/\.json$/i, '');
}

function displayName(payload, fileName) {
  return (
    payload?.info?.name ||
    payload?.name ||
    fileBaseName(fileName) ||
    (isEnvironment(payload) ? 'Imported environment' : 'Imported collection')
  );
}

function mergeDocs(current, incoming) {
  let next = [...current];
  for (const doc of incoming) {
    if (doc.kind === 'collection') {
      next = next.filter((entry) => entry.kind !== 'collection');
    } else {
      next = next.filter(
        (entry) => !(entry.kind === 'environment' && (entry.fileName === doc.fileName || entry.label === doc.label))
      );
    }
    next.push(doc);
  }
  return next;
}

export function ImportModal({ open, onClose, projectId, environments = [], onImported }) {
  const toast = useToast();
  const fileRef = useRef(null);
  const [tab, setTab] = useState('postman');
  const [docs, setDocs] = useState([]);
  const [name, setName] = useState('');
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const [manualName, setManualName] = useState('');
  const [manualRequests, setManualRequests] = useState([blankRequest()]);
  const [envMode, setEnvMode] = useState('create');
  const [existingEnvId, setExistingEnvId] = useState('');
  const [envName, setEnvName] = useState('Manual environment');
  const [variables, setVariables] = useState([blankVariable()]);

  const reset = () => {
    setTab('postman');
    setDocs([]);
    setName('');
    setText('');
    setManualName('');
    setManualRequests([blankRequest()]);
    setEnvMode('create');
    setExistingEnvId('');
    setEnvName('Manual environment');
    setVariables([blankVariable()]);
    setError('');
    if (fileRef.current) fileRef.current.value = '';
  };

  const close = () => {
    if (loading) return;
    reset();
    onClose();
  };

  const readFiles = async (fileList) => {
    const files = [...(fileList || [])];
    if (!files.length) return;
    setError('');
    const incoming = [];
    const failures = [];

    for (const file of files) {
      try {
        const payload = JSON.parse(await file.text());
        const kind = detectKind(payload);
        if (!kind) {
          failures.push(`${file.name}: not a Postman collection or environment`);
          continue;
        }
        incoming.push({ kind, fileName: file.name, payload, label: displayName(payload, file.name) });
      } catch {
        failures.push(`${file.name}: not valid JSON`);
      }
    }

    if (incoming.length) {
      setDocs((current) => mergeDocs(current, incoming));
      const collection = incoming.find((doc) => doc.kind === 'collection');
      if (collection) {
        const collectionName = collection.payload?.info?.name || fileBaseName(collection.fileName);
        setName((current) => current || collectionName);
      }
    }
    if (failures.length) setError(failures.join(' · '));
  };

  const removeDoc = (index) => {
    setDocs((current) => current.filter((_, i) => i !== index));
  };

  const parsePasted = () => {
    if (!text.trim()) return null;
    try {
      return JSON.parse(text);
    } catch {
      setError('The pasted JSON is not valid');
      return undefined;
    }
  };

  const collectionPreview = (() => {
    if (docs.some((doc) => doc.kind === 'collection')) return true;
    if (!text.trim()) return false;
    try {
      return isCollection(JSON.parse(text));
    } catch {
      return false;
    }
  })();

  const updateManualRequest = (index, patch) => {
    setManualRequests((current) => current.map((request, i) => (i === index ? { ...request, ...patch } : request)));
  };

  const updateVariable = (index, patch) => {
    setVariables((current) => current.map((variable, i) => (i === index ? { ...variable, ...patch } : variable)));
  };

  const submitPostman = async (activeDocs) => {
    let resolvedDocs = activeDocs;
    if (text.trim()) {
      const payload = parsePasted();
      if (payload === undefined) return;
      const kind = detectKind(payload);
      if (!kind) {
        setError('That JSON is not a Postman collection or environment export');
        return;
      }
      resolvedDocs = mergeDocs(resolvedDocs, [
        { kind, fileName: 'pasted', payload, label: displayName(payload, kind === 'environment' ? 'Environment' : 'Collection') },
      ]);
    }

    const collectionDoc = resolvedDocs.find((doc) => doc.kind === 'collection');
    const environmentDocs = resolvedDocs.filter((doc) => doc.kind === 'environment');
    if (!collectionDoc && !environmentDocs.length) {
      setError('Drop a collection and/or environment JSON file first');
      return;
    }

    if (collectionDoc) {
      const result = await api(`/projects/${projectId}/import`, {
        method: 'POST',
        body: {
          collection: collectionDoc.payload,
          name: name.trim() || undefined,
          environments: environmentDocs.map((doc) => doc.payload),
        },
      });
      const environmentCount = result.environments?.length || 0;
      toast.success(
        `Imported ${result.requestCount} requests · ${result.testCount} tests · ${result.scenarioCount} scenarios` +
          (environmentCount ? ` · ${environmentCount} environment${environmentCount === 1 ? '' : 's'}` : '')
      );
      onImported?.(result);
    } else {
      let variableCount = 0;
      for (const doc of environmentDocs) {
        const result = await api(`/projects/${projectId}/environments/import`, {
          method: 'POST',
          body: { environment: doc.payload },
        });
        variableCount += result.environment?.values?.length || 0;
      }
      toast.success(
        `Imported ${environmentDocs.length} environment${environmentDocs.length === 1 ? '' : 's'} · ${variableCount} variables`
      );
      onImported?.();
    }
  };

  const submitManual = async () => {
    if (manualRequests.some((request) => !request.url.trim())) {
      setError('Enter a URL for every endpoint');
      return;
    }
    if (envMode === 'existing' && !existingEnvId) {
      setError('Select an existing environment');
      return;
    }

    const environment =
      envMode === 'existing'
        ? { mode: 'existing', id: existingEnvId }
        : {
            mode: 'create',
            name: envName.trim() || 'Manual environment',
            values: variables
              .filter((variable) => variable.key.trim())
              .map((variable) => ({
                key: variable.key.trim(),
                value: variable.value,
                secret: variable.secret,
                enabled: variable.enabled,
              })),
          };

    const result = await api(`/projects/${projectId}/import/manual`, {
      method: 'POST',
      body: {
        name: manualName.trim() || undefined,
        requests: manualRequests.map((request) => ({
          name: request.name.trim() || undefined,
          method: request.method,
          url: request.url.trim(),
          headers: request.headers.trim() || undefined,
          body: request.body || undefined,
          auth: {
            type: request.authType,
            token: request.token,
            username: request.username,
            password: request.password,
            key: request.apiKey,
            value: request.apiKeyValue,
            in: request.apiKeyIn,
          },
        })),
        environment,
      },
    });
    toast.success(
      `Created ${result.requestCount} request${result.requestCount === 1 ? '' : 's'} · ${result.testCount} tests · ${result.scenarioCount} scenarios`
    );
    onImported?.(result);
  };

  const submit = async (event) => {
    event.preventDefault();
    setError('');
    setLoading(true);
    try {
      if (tab === 'postman') await submitPostman(docs);
      else await submitManual();
      reset();
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={close}
      title="Add endpoints"
      description="Import Postman JSON, or enter an endpoint, body and environment by hand."
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={close} disabled={loading}>
            Cancel
          </Button>
          <Button onClick={submit} loading={loading} icon={loading ? undefined : tab === 'manual' ? Plus : UploadCloud}>
            {loading
              ? 'Working…'
              : tab === 'manual'
                ? 'Create & generate'
                : collectionPreview
                  ? 'Import & generate'
                  : 'Import environment'}
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        <Tabs
          tabs={[
            { value: 'postman', label: 'Postman JSON', icon: FileJson },
            { value: 'manual', label: 'Manual endpoint', icon: Globe2 },
          ]}
          value={tab}
          onChange={(value) => {
            setTab(value);
            setError('');
          }}
        />

        {tab === 'postman' ? (
          <form onSubmit={submit} className="space-y-5">
            <div
              className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-slate-300 bg-slate-50/60 px-6 py-8 text-center transition hover:border-indigo-400 hover:bg-indigo-50/40"
              onClick={() => fileRef.current?.click()}
              onDragOver={(event) => event.preventDefault()}
              onDrop={(event) => {
                event.preventDefault();
                readFiles(event.dataTransfer.files);
              }}
            >
              <span className="grid h-10 w-10 place-items-center rounded-xl bg-white text-indigo-500 shadow-sm">
                <FileJson className="h-5 w-5" />
              </span>
              <p className="text-sm font-semibold text-slate-700">
                {docs.length
                  ? `${docs.length} file${docs.length === 1 ? '' : 's'} selected`
                  : 'Drop collection and/or environment JSON here, or click to browse'}
              </p>
              <p className="text-xs text-slate-500">Max 25 MB each · files never leave your deployment</p>
              <input
                ref={fileRef}
                type="file"
                accept=".json,application/json"
                multiple
                className="hidden"
                onChange={(event) => {
                  readFiles(event.target.files);
                  event.target.value = '';
                }}
              />
            </div>

            {docs.length ? (
              <ul className="space-y-2">
                {docs.map((doc, index) => (
                  <li
                    key={`${doc.kind}-${doc.fileName}-${index}`}
                    className="flex items-center gap-2.5 rounded-xl border border-slate-200 bg-white px-3 py-2"
                  >
                    <span
                      className={`badge border ${
                        doc.kind === 'collection'
                          ? 'border-indigo-200 bg-indigo-50 text-indigo-600'
                          : 'border-emerald-200 bg-emerald-50 text-emerald-700'
                      }`}
                    >
                      {doc.kind}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-slate-800">{doc.fileName}</p>
                      <p className="truncate text-[11px] text-slate-500">
                        {doc.label}
                        {doc.kind === 'environment' && Array.isArray(doc.payload?.values)
                          ? ` · ${doc.payload.values.length} variables`
                          : ''}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => removeDoc(index)}
                      className="rounded-lg p-1.5 text-slate-400 transition hover:bg-rose-50 hover:text-rose-600"
                      aria-label={`Remove ${doc.fileName}`}
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}

            <Field label="Collection name" hint="Only used when a collection is included; leave empty to use its own name.">
              <Input value={name} onChange={(event) => setName(event.target.value)} placeholder="Payments API" maxLength={200} />
            </Field>

            <Field label="Or paste JSON" hint="Paste a collection or environment export — the type is detected automatically.">
              <Textarea
                value={text}
                onChange={(event) => setText(event.target.value)}
                placeholder='{ "info": { "name": "My API" }, "item": [ … ] }  or  { "name": "Staging", "values": [ … ] }'
                className="min-h-40 font-mono text-xs"
                spellCheck={false}
              />
            </Field>
          </form>
        ) : (
          <form onSubmit={submit} className="space-y-5">
            <Field label="Collection name" hint="Groups the endpoints you enter below.">
              <Input
                value={manualName}
                onChange={(event) => setManualName(event.target.value)}
                placeholder="Manual API checks"
                maxLength={200}
              />
            </Field>

            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="label">Endpoints</span>
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  icon={Plus}
                  onClick={() => setManualRequests((current) => [...current, blankRequest()])}
                  disabled={manualRequests.length >= 50}
                >
                  Add endpoint
                </Button>
              </div>

              {manualRequests.map((request, index) => (
                <div key={index} className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/60 p-4">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold uppercase tracking-wider text-slate-500">Request {index + 1}</span>
                    {manualRequests.length > 1 ? (
                      <button
                        type="button"
                        onClick={() => setManualRequests((current) => current.filter((_, i) => i !== index))}
                        className="rounded-lg p-1.5 text-slate-400 transition hover:bg-rose-50 hover:text-rose-600"
                        aria-label={`Remove request ${index + 1}`}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    ) : null}
                  </div>

                  <div className="grid gap-3 sm:grid-cols-[140px_1fr]">
                    <Field label="Method">
                      <Select value={request.method} onChange={(event) => updateManualRequest(index, { method: event.target.value })}>
                        {METHODS.map((method) => (
                          <option key={method}>{method}</option>
                        ))}
                      </Select>
                    </Field>
                    <Field label="Name" hint="Optional — defaults to the method and URL.">
                      <Input
                        value={request.name}
                        onChange={(event) => updateManualRequest(index, { name: event.target.value })}
                        placeholder="Create user"
                      />
                    </Field>
                  </div>

                  <Field label="Endpoint URL" hint="Use {{variable}} placeholders to pull values from the environment.">
                    <Input
                      value={request.url}
                      onChange={(event) => updateManualRequest(index, { url: event.target.value })}
                      placeholder="https://api.example.com/users"
                      className="font-mono text-xs"
                    />
                  </Field>

                  <div className="grid gap-3 sm:grid-cols-2">
                    <Field label="Headers" hint='JSON object or one "Name: value" per line.'>
                      <Textarea
                        value={request.headers}
                        onChange={(event) => updateManualRequest(index, { headers: event.target.value })}
                        placeholder={'Content-Type: application/json\nAuthorization: Bearer {{token}}'}
                        className="min-h-24 font-mono text-xs"
                        spellCheck={false}
                      />
                    </Field>
                    <Field label="Body" hint="Raw request body. JSON is detected automatically.">
                      <Textarea
                        value={request.body}
                        onChange={(event) => updateManualRequest(index, { body: event.target.value })}
                        placeholder={'{ "name": "Ada" }'}
                        className="min-h-24 font-mono text-xs"
                        spellCheck={false}
                      />
                    </Field>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-[140px_1fr]">
                    <Field label="Auth">
                      <Select
                        value={request.authType}
                        onChange={(event) => updateManualRequest(index, { authType: event.target.value })}
                      >
                        <option value="none">None</option>
                        <option value="bearer">Bearer token</option>
                        <option value="basic">Basic auth</option>
                        <option value="apikey">API key</option>
                      </Select>
                    </Field>
                    {request.authType === 'bearer' ? (
                      <Field label="Token">
                        <Input
                          value={request.token}
                          onChange={(event) => updateManualRequest(index, { token: event.target.value })}
                          placeholder="{{token}}"
                        />
                      </Field>
                    ) : null}
                    {request.authType === 'basic' ? (
                      <div className="grid grid-cols-2 gap-3">
                        <Field label="Username">
                          <Input
                            value={request.username}
                            onChange={(event) => updateManualRequest(index, { username: event.target.value })}
                          />
                        </Field>
                        <Field label="Password">
                          <Input
                            type="password"
                            value={request.password}
                            onChange={(event) => updateManualRequest(index, { password: event.target.value })}
                          />
                        </Field>
                      </div>
                    ) : null}
                    {request.authType === 'apikey' ? (
                      <div className="grid gap-3 sm:grid-cols-[1fr_1fr_100px]">
                        <Field label="Header / key name">
                          <Input
                            value={request.apiKey}
                            onChange={(event) => updateManualRequest(index, { apiKey: event.target.value })}
                          />
                        </Field>
                        <Field label="Value">
                          <Input
                            value={request.apiKeyValue}
                            onChange={(event) => updateManualRequest(index, { apiKeyValue: event.target.value })}
                            placeholder="{{apiKey}}"
                          />
                        </Field>
                        <Field label="Location">
                          <Select
                            value={request.apiKeyIn}
                            onChange={(event) => updateManualRequest(index, { apiKeyIn: event.target.value })}
                          >
                            <option value="header">Header</option>
                            <option value="query">Query</option>
                          </Select>
                        </Field>
                      </div>
                    ) : null}
                  </div>
                </div>
              ))}
            </div>

            <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
              <div>
                <span className="label">Environment</span>
                <p className="mt-1 text-xs text-slate-500">
                  Variables are available to every endpoint above as {`{{key}}`}.
                </p>
              </div>
              <Field label="Use environment">
                <Select
                  value={envMode === 'existing' ? `existing:${existingEnvId}` : 'create'}
                  onChange={(event) => {
                    const value = event.target.value;
                    if (value === 'create') setEnvMode('create');
                    else {
                      setEnvMode('existing');
                      setExistingEnvId(value.slice('existing:'.length));
                    }
                  }}
                >
                  <option value="create">Create a new environment…</option>
                  {environments.map((environment) => (
                    <option key={environment.id} value={`existing:${environment.id}`}>
                      {environment.name} ({environment.values.length} variables)
                    </option>
                  ))}
                </Select>
              </Field>

              {envMode === 'create' ? (
                <>
                  <Field label="Environment name">
                    <Input value={envName} onChange={(event) => setEnvName(event.target.value)} maxLength={120} />
                  </Field>
                  <div className="space-y-2">
                    <div className="grid grid-cols-[1fr_1fr_56px_32px] gap-2 px-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                      <span>Key</span>
                      <span>Value</span>
                      <span>Secret</span>
                      <span />
                    </div>
                    {variables.map((variable, index) => (
                      <div key={index} className="grid grid-cols-[1fr_1fr_56px_32px] items-center gap-2">
                        <Input
                          value={variable.key}
                          onChange={(event) => updateVariable(index, { key: event.target.value })}
                          placeholder="baseUrl"
                          className="text-xs"
                        />
                        <Input
                          value={variable.value}
                          onChange={(event) => updateVariable(index, { value: event.target.value })}
                          placeholder="https://api.example.com"
                          className="text-xs"
                        />
                        <label className="flex justify-center">
                          <input
                            type="checkbox"
                            checked={variable.secret}
                            onChange={(event) => updateVariable(index, { secret: event.target.checked })}
                            className="h-4 w-4 accent-indigo-600"
                            aria-label={`Mark variable ${index + 1} as secret`}
                          />
                        </label>
                        <button
                          type="button"
                          onClick={() => setVariables((current) => current.filter((_, i) => i !== index))}
                          className="rounded-lg p-1.5 text-slate-400 transition hover:bg-rose-50 hover:text-rose-600"
                          aria-label={`Remove variable ${index + 1}`}
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      icon={Plus}
                      onClick={() => setVariables((current) => [...current, blankVariable()])}
                    >
                      Add variable
                    </Button>
                  </div>
                </>
              ) : (
                <p className="text-xs text-slate-500">The selected environment will be used when you run these endpoints.</p>
              )}
            </div>

          </form>
        )}

        {error ? (
          <p className="rounded-lg bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">{error}</p>
        ) : null}
      </div>
    </Modal>
  );
}
