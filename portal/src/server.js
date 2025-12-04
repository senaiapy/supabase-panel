require('dotenv').config();

const express = require('express');
const path = require('path');
const fs = require('fs');
const { promisify } = require('util');
const { execFile } = require('child_process');
const bcrypt = require('bcryptjs');
const cookieSession = require('cookie-session');
const { nanoid } = require('nanoid');
const dotenv = require('dotenv');
const crypto = require('crypto');
const net = require('net');
const jwt = require('jsonwebtoken');
const { createProxyMiddleware } = require('http-proxy-middleware');

const execFileAsync = promisify(execFile);

const PORT = process.env.PORT || 8080;
const SUPABASE_ROOT = process.env.SUPABASE_ROOT || path.resolve(__dirname, '..', '..');
const INSTANCE_BASE_DIR =
  process.env.INSTANCE_BASE_DIR || path.join(SUPABASE_ROOT, 'instances');
const DATA_DIR = process.env.PORTAL_DATA_DIR || path.join(SUPABASE_ROOT, 'portal-data');
const GENERATE_SCRIPT =
  process.env.GENERATE_SCRIPT || path.join(SUPABASE_ROOT, 'generate.bash');
const TEMPLATE_DIR = process.env.TEMPLATE_DIR || SUPABASE_ROOT;
const SESSION_SECRET = process.env.SESSION_SECRET || 'change-me';
const CREDENTIAL_SECRET = process.env.CREDENTIAL_SECRET || 'change-me-too';
const COOKIE_NAME = process.env.COOKIE_NAME || 'supabase_portal';
const HOST_FALLBACK = process.env.DEFAULT_HOST || 'http://127.0.0.1';

ensureDir(DATA_DIR);
ensureDir(INSTANCE_BASE_DIR);

const storePath = path.join(DATA_DIR, 'portal.json');
const store = loadStore();

const app = express();
app.use(express.json({ limit: '2mb' }));
app.use(
  cookieSession({
    name: COOKIE_NAME,
    keys: [SESSION_SECRET],
    maxAge: 7 * 24 * 60 * 60 * 1000,
    sameSite: 'lax'
  })
);
app.use((req, _res, next) => {
  req.now = new Date().toISOString();
  next();
});

// --------- Utilities

function ensureDir(dirPath) {
  if (!fs.existsSync(dirPath)) {
    fs.mkdirSync(dirPath, { recursive: true });
  }
}

function loadStore() {
  if (fs.existsSync(storePath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(storePath, 'utf8'));
      if (!parsed.counters) parsed.counters = { users: 1, instances: 1 };
      parsed.counters.users =
        parsed.counters.users ||
        (Array.isArray(parsed.users) ? parsed.users.length + 1 : 1);
      parsed.counters.instances =
        parsed.counters.instances ||
        (Array.isArray(parsed.instances) ? parsed.instances.length + 1 : 1);
      return parsed;
    } catch (err) {
      console.error('Falha ao ler store, recriando.', err);
    }
  }
  const fresh = { users: [], settings: {}, instances: [], counters: { users: 1, instances: 1 } };
  fs.writeFileSync(storePath, JSON.stringify(fresh, null, 2));
  return fresh;
}

function persistStore() {
  fs.writeFileSync(storePath, JSON.stringify(store, null, 2));
}

function hasUsers() {
  return store.users.length > 0;
}

function saveSetting(key, value) {
  store.settings[key] = value;
  persistStore();
}

function getSetting(key) {
  return store.settings[key] ?? null;
}

function encryptSecret(secret) {
  const key = crypto.scryptSync(CREDENTIAL_SECRET, 'supabase-portal', 32);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    iv: iv.toString('base64'),
    tag: tag.toString('base64'),
    value: ciphertext.toString('base64')
  };
}

function decryptSecret(payload) {
  const parsed = typeof payload === 'string' ? JSON.parse(payload) : payload;
  if (!parsed?.value || !parsed?.iv || !parsed?.tag) {
    throw new Error('Invalid encrypted payload');
  }
  const key = crypto.scryptSync(CREDENTIAL_SECRET, 'supabase-portal', 32);
  const decipher = crypto.createDecipheriv(
    'aes-256-gcm',
    key,
    Buffer.from(parsed.iv, 'base64')
  );
  decipher.setAuthTag(Buffer.from(parsed.tag, 'base64'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(parsed.value, 'base64')),
    decipher.final()
  ]);
  return decrypted.toString('utf8');
}

function getSharedCredentials() {
  const raw = getSetting('shared_credentials');
  if (!raw) return null;
  const record = JSON.parse(raw);
  const password = decryptSecret(record.password);
  return { username: record.username, password };
}

function storeSharedCredentials(username, password) {
  const encrypted = encryptSecret(password);
  saveSetting('shared_credentials', JSON.stringify({ username, password: encrypted }));
}

function safeInstanceId(raw) {
  const cleaned = (raw || '')
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
  if (cleaned) return cleaned;
  return `sb-${Math.floor(Date.now() / 1000)}-${nanoid(6)}`;
}

function normalizeBaseUrl(input) {
  const trimmed = (input || HOST_FALLBACK).trim();
  const value = /^https?:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`;
  const url = new URL(value);
  url.pathname = '';
  url.search = '';
  url.hash = '';
  return url.toString().replace(/\/$/, '');
}

function withPort(baseUrl, port) {
  const url = new URL(baseUrl);
  url.port = String(port);
  return url.origin;
}

async function canReachHost(host, port, timeout = 750) {
  return new Promise((resolve) => {
    const socket = net.createConnection({ host, port, timeout }, () => {
      socket.destroy();
      resolve(true);
    });
    const handleFailure = () => {
      socket.destroy();
      resolve(false);
    };
    socket.on('error', handleFailure);
    socket.on('timeout', handleFailure);
  });
}

async function resolveKongTarget(row, instanceId, isInDocker) {
  const kongPort = Number(row.kong_http_port) || 8000;
  const hostGateway = process.env.DOCKER_HOST_GATEWAY || 'host.docker.internal';

  let baseHost = 'localhost';
  try {
    baseHost = new URL(row.base_url).hostname || 'localhost';
  } catch (_err) {
    // Ignore parsing errors and keep localhost as fallback
  }

  const candidates = [];

  if (isInDocker) {
    candidates.push({ host: `supabase-kong-${instanceId}`, reason: 'docker service name' });
    // Prefer gateway even if reachability check is inconclusive
    candidates.push({ host: hostGateway, reason: 'docker host gateway' });
  }

  candidates.push({ host: baseHost, reason: 'instance base_url' });
  candidates.push({ host: 'localhost', reason: 'localhost fallback' });

  for (const candidate of candidates) {
    if (await canReachHost(candidate.host, kongPort)) {
      return { targetUrl: `http://${candidate.host}:${kongPort}`, reason: candidate.reason };
    }
  }

  // Last resort: use the original base_url with the configured port
  // If running in Docker and gateway is defined, still return it to avoid localhost issues
  if (isInDocker) {
    return { targetUrl: `http://${hostGateway}:${kongPort}`, reason: 'docker host gateway (fallback)' };
  }

  return { targetUrl: withPort(row.base_url, kongPort), reason: 'base_url fallback' };
}

function parseEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return {};
  const raw = fs.readFileSync(filePath, 'utf8');
  return dotenv.parse(raw);
}

async function dockerStatus(instanceId) {
  try {
    const label = `label=com.docker.compose.project=supabase-${instanceId}`;
    const { stdout } = await execFileAsync('docker', [
      'ps',
      '-a',
      '--filter',
      label,
      '--format',
      '{{.State}}'
    ]);
    const states = stdout
      .trim()
      .split('\n')
      .filter(Boolean);
    if (!states.length) return 'not_created';
    const running = states.filter((s) => s.toLowerCase() === 'running').length;
    if (running === states.length) return 'running';
    if (running > 0) return 'partial';
    return 'stopped';
  } catch (err) {
    console.error('Erro ao consultar docker:', err.message);
    return 'unknown';
  }
}

async function composeCmd(instance, args) {
  const instanceDir = path.dirname(instance.compose_file);
  const composeArgs = [
    'compose',
    '--project-directory',
    instanceDir,
    '-f',
    instance.compose_file,
    '--env-file',
    instance.env_file,
    ...args
  ];
  return execFileAsync('docker', composeArgs, {
    cwd: instanceDir,
    maxBuffer: 10 * 1024 * 1024
  });
}

async function isPortFree(port) {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.once('error', () => resolve(false));
    server.once('listening', () => server.close(() => resolve(true)));
    server.listen(port, '0.0.0.0');
  });
}

async function pickPort(prefix, used) {
  for (let i = 0; i < 40; i += 1) {
    const suffix = Math.floor(Math.random() * 90) + 10;
    const candidate = Number(`${prefix}${suffix}`);
    if (used.has(candidate)) continue;
    if (await isPortFree(candidate)) return candidate;
  }
  throw new Error('Nao foi possivel encontrar uma porta livre.');
}

function instanceRowToPayload(row, sharedCreds, status) {
  // Dashboard URL without credentials in URL (more secure)
  const dashboardUrl = withPort(row.base_url, row.kong_http_port);

  return {
    id: row.id,
    name: row.name,
    instanceId: row.instance_id,
    status,
    createdAt: row.created_at,
    baseUrl: row.base_url,
    httpPort: row.kong_http_port,
    httpsPort: row.kong_https_port,
    apiExternalUrl: row.api_external_url,
    siteUrl: row.site_url,
    supabasePublicUrl: row.supabase_public_url,
    composePath: row.compose_file,
    envPath: row.env_file,
    dashboardUrl,
    // Include credentials separately so frontend can handle auth
    dashboardUsername: sharedCreds?.username,
    dashboardPassword: sharedCreds?.password
  };
}

const asyncHandler = (fn) => (req, res, next) => {
  Promise.resolve(fn(req, res, next)).catch(next);
};

function requireAuth(req, res, next) {
  if (!req.session?.userId) {
    return res.status(401).json({ error: 'Nao autenticado' });
  }
  return next();
}

// --------- Auth routes

app.get(
  '/api/bootstrap',
  asyncHandler(async (_req, res) => {
    res.json({ needsSetup: !hasUsers() });
  })
);

app.post(
  '/api/setup',
  asyncHandler(async (req, res) => {
    if (hasUsers()) {
      return res.status(400).json({ error: 'Ja existe um usuario configurado.' });
    }
    const { username, password } = req.body || {};
    if (!username || !password) {
      return res.status(400).json({ error: 'Usuario e senha sao obrigatorios.' });
    }
    const hash = await bcrypt.hash(password, 10);
    const now = new Date().toISOString();
    const id = store.counters.users++;
    store.users.push({
      id,
      username: username.trim(),
      password_hash: hash,
      created_at: now
    });
    persistStore();
    storeSharedCredentials(username.trim(), password);
    req.session.userId = id;
    req.session.username = username.trim();
    res.json({ ok: true });
  })
);

app.post(
  '/api/login',
  asyncHandler(async (req, res) => {
    const { username, password } = req.body || {};
    if (!username || !password) {
      return res.status(400).json({ error: 'Usuario e senha sao obrigatorios.' });
    }
    const user = store.users.find((item) => item.username === username.trim());
    if (!user) {
      return res.status(401).json({ error: 'Credenciais invalidas.' });
    }
    const valid = await bcrypt.compare(password, user.password_hash);
    if (!valid) {
      return res.status(401).json({ error: 'Credenciais invalidas.' });
    }
    req.session.userId = user.id;
    req.session.username = user.username;
    res.json({ ok: true });
  })
);

app.post(
  '/api/logout',
  asyncHandler(async (req, res) => {
    req.session = null;
    res.json({ ok: true });
  })
);

app.get(
  '/api/me',
  requireAuth,
  asyncHandler(async (req, res) => {
    res.json({ username: req.session.username });
  })
);

// --------- Instance management

app.get(
  '/api/instances',
  requireAuth,
  asyncHandler(async (_req, res) => {
    // Sync with actual state - remove instances that don't exist anymore
    let needsPersist = false;
    const validInstances = [];

    for (const row of store.instances) {
      const instanceRoot = path.dirname(row.compose_file);
      const composeFileExists = fs.existsSync(row.compose_file);
      const instanceDirExists = fs.existsSync(instanceRoot);

      // Keep instance only if both directory and compose file exist
      if (instanceDirExists && composeFileExists) {
        validInstances.push(row);
      } else {
        console.log(
          `[${new Date().toISOString()}] Removendo instancia orfa: ${row.instance_id} (dir: ${instanceDirExists}, compose: ${composeFileExists})`
        );
        needsPersist = true;
      }
    }

    if (needsPersist) {
      store.instances = validInstances;
      persistStore();
    }

    const rows = [...validInstances].sort((a, b) =>
      (b.created_at || '').localeCompare(a.created_at || '')
    );
    const shared = getSharedCredentials();
    const payloads = await Promise.all(
      rows.map(async (row) => {
        const status = await dockerStatus(row.instance_id);
        return instanceRowToPayload(row, shared, status);
      })
    );
    res.json({ instances: payloads });
  })
);

function generateRandomSecret(length = 40) {
  // Generate a random string similar to Supabase's format
  // Uses alphanumeric characters (a-z, A-Z, 0-9)
  return [...Array(length)]
    .map(() => {
      const chars = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
      return chars[Math.floor(Math.random() * chars.length)];
    })
    .join('');
}

function generateSupabaseJWT(role, secret, ref = '') {
  // Generate JWT similar to Supabase's format
  // Ref: https://supabase.com/docs/guides/auth/jwts
  // IAT: issued at (now)
  // EXP: expiration (100 years from now for compatibility)
  const now = Math.floor(Date.now() / 1000);
  const hundredYears = 100 * 365 * 24 * 60 * 60; // 100 years in seconds

  const payload = {
    iss: 'supabase',
    ref: ref || 'localhost',
    role: role,
    iat: now,
    exp: now + hundredYears
  };

  return jwt.sign(payload, secret, { algorithm: 'HS256' });
}

app.post(
  '/api/instances',
  requireAuth,
  asyncHandler(async (req, res) => {
    const {
      name,
      instanceId,
      host,
      httpPort,
      jwtSecret,
      anonKey,
      serviceKey,
      smtpHost,
      smtpPort,
      smtpUser,
      smtpPass,
      disableSignup,
      autoconfirmEmail,
      fileSizeLimit
    } = req.body || {};

    const shared = getSharedCredentials();
    if (!shared) {
      return res.status(400).json({ error: 'Credenciais compartilhadas nao configuradas.' });
    }
    const resolvedId = safeInstanceId(instanceId || name || '');
    const existing = store.instances.find((item) => item.instance_id === resolvedId);
    if (existing) {
      return res.status(409).json({ error: 'Ja existe uma instancia com esse identificador.' });
    }

    const currentHttpPorts = new Set(
      store.instances.map((row) => row.kong_http_port).filter(Boolean)
    );
    const currentHttpsPorts = new Set(
      store.instances.map((row) => row.kong_https_port).filter(Boolean)
    );

    const chosenHttpPort = Number(httpPort) || (await pickPort(80, currentHttpPorts));
    const chosenHttpsPort = await pickPort(84, currentHttpsPorts); // Always auto-generate HTTPS port

    const baseUrl = normalizeBaseUrl(host);
    const externalUrl = withPort(baseUrl, chosenHttpPort);

    const instanceRoot = path.join(INSTANCE_BASE_DIR, resolvedId);
    const envFile = path.join(instanceRoot, '.env');
    const composeFile = path.join(instanceRoot, 'docker-compose.yml');
    const volumeRoot = path.join(instanceRoot, `volumes-${resolvedId}`);

    // Generate secrets if not provided
    const finalJwtSecret = jwtSecret || generateRandomSecret(40);
    // Generate JWTs signed with the JWT secret (like Supabase does)
    const finalAnonKey = anonKey || generateSupabaseJWT('anon', finalJwtSecret);
    const finalServiceKey = serviceKey || generateSupabaseJWT('service_role', finalJwtSecret);

    ensureDir(instanceRoot);

    const env = {
      ...process.env,
      INSTANCE_ID: resolvedId,
      INSTANCE_ROOT: instanceRoot,
      ENV_FILE: envFile,
      COMPOSE_FILE: composeFile,
      VOLUME_ROOT: volumeRoot,
      TEMPLATE_DIR: TEMPLATE_DIR,
      DASHBOARD_USERNAME: shared.username,
      DASHBOARD_PASSWORD: shared.password,
      KONG_HTTP_PORT: String(chosenHttpPort),
      KONG_HTTPS_PORT: String(chosenHttpsPort),
      API_EXTERNAL_URL: externalUrl,
      SITE_URL: externalUrl,
      SUPABASE_PUBLIC_URL: externalUrl,
      JWT_SECRET: finalJwtSecret,
      ANON_KEY: finalAnonKey,
      SERVICE_ROLE_KEY: finalServiceKey,
      HOST_VOLUME_ROOT: `${process.env.HOST_WORKSPACE_PATH || ''}/instances/${resolvedId}/volumes-${resolvedId}`,
      HOST_SHARED_VOLUMES: `${process.env.HOST_WORKSPACE_PATH || ''}/instances/${resolvedId}/volumes-${resolvedId}`,
      // SMTP settings
      SMTP_HOST: smtpHost || '',
      SMTP_PORT: smtpPort || '587',
      SMTP_USER: smtpUser || '',
      SMTP_PASS: smtpPass || '',
      SMTP_ADMIN_EMAIL: smtpUser || 'admin@example.com',
      // Auth settings
      DISABLE_SIGNUP: disableSignup ? 'true' : 'false',
      ENABLE_EMAIL_AUTOCONFIRM: autoconfirmEmail ? 'true' : 'false',
      // Storage settings
      FILE_SIZE_LIMIT: fileSizeLimit || '52428800'
    };

    console.log(`[${new Date().toISOString()}] Criando instancia ${resolvedId}...`);
    let createdDirs = [];

    try {
      createdDirs.push(instanceRoot);
      await execFileAsync('bash', [GENERATE_SCRIPT], { env, maxBuffer: 10 * 1024 * 1024 });
    } catch (err) {
      console.error('Erro ao gerar instancia', err);

      // ROLLBACK: Clean up on failure
      console.log(`[${new Date().toISOString()}] Fazendo rollback da instancia ${resolvedId}...`);

      // First, try to stop and remove containers with volumes
      try {
        const composeEnv = {
          ...env,
          COMPOSE_PROJECT_NAME: `supabase-${resolvedId}`
        };

        // Use docker compose down with -v to remove volumes
        if (fs.existsSync(composeFile)) {
          await execFileAsync(
            'docker',
            ['compose', '--project-directory', instanceRoot, '-f', composeFile, 'down', '-v'],
            { env: composeEnv, maxBuffer: 10 * 1024 * 1024 }
          ).catch((downErr) => {
            console.warn('Falha ao executar docker compose down:', downErr.message);
          });
        }
      } catch (dockerErr) {
        console.warn('Erro ao limpar containers:', dockerErr.message);
      }

      // Then remove the instance directory
      for (const dir of createdDirs) {
        if (fs.existsSync(dir)) {
          try {
            fs.rmSync(dir, { recursive: true, force: true });
            console.log(`Removido: ${dir}`);
          } catch (cleanErr) {
            console.warn(`Falha ao remover ${dir}:`, cleanErr.message);
          }
        }
      }

      // Clean up any dangling volumes and images
      try {
        await execFileAsync('docker', ['volume', 'prune', '-f'], { maxBuffer: 10 * 1024 * 1024 }).catch(() => {});
        await execFileAsync('docker', ['image', 'prune', '-f'], { maxBuffer: 10 * 1024 * 1024 }).catch(() => {});
      } catch (cleanupErr) {
        // Ignore cleanup errors
      }

      return res
        .status(500)
        .json({ error: `Falha ao criar instancia: ${err.message}`, detail: err.stderr || err.stdout || err.message });
    }

    const parsedEnv = parseEnvFile(envFile);
    const now = new Date().toISOString();
    const instance = {
      id: store.counters.instances++,
      name: name || resolvedId,
      instance_id: resolvedId,
      base_url: baseUrl,
      env_file: envFile,
      compose_file: composeFile,
      volume_root: volumeRoot,
      kong_http_port: Number(parsedEnv.KONG_HTTP_PORT) || chosenHttpPort,
      kong_https_port: Number(parsedEnv.KONG_HTTPS_PORT) || chosenHttpsPort,
      api_external_url: parsedEnv.API_EXTERNAL_URL || externalUrl,
      site_url: parsedEnv.SITE_URL || externalUrl,
      supabase_public_url: parsedEnv.SUPABASE_PUBLIC_URL || externalUrl,
      created_at: now
    };
    store.instances.push(instance);
    persistStore();

    // Clean up any dangling volumes and images after successful creation
    try {
      await execFileAsync('docker', ['volume', 'prune', '-f'], { maxBuffer: 10 * 1024 * 1024 });
      await execFileAsync('docker', ['image', 'prune', '-f'], { maxBuffer: 10 * 1024 * 1024 });
      console.log('Volumes e imagens órfãos limpos após criação');
    } catch (cleanupErr) {
      console.warn('Erro ao limpar recursos órfãos:', cleanupErr.message);
    }

    const status = await dockerStatus(resolvedId);
    res.status(201).json({ instance: instanceRowToPayload(instance, shared, status) });
  })
);

app.get(
  '/api/instances/:id/compose',
  requireAuth,
  asyncHandler(async (req, res) => {
    const row = store.instances.find((item) => item.instance_id === req.params.id);
    if (!row) return res.status(404).json({ error: 'Instancia nao encontrada' });
    try {
      const composeContent = fs.readFileSync(row.compose_file, 'utf8');
      const envContent = fs.readFileSync(row.env_file, 'utf8');
      res.json({ compose: composeContent, env: envContent });
    } catch (err) {
      return res.status(500).json({ error: `Erro ao ler arquivos da instancia: ${err.message}` });
    }
  })
);

app.put(
  '/api/instances/:id/compose',
  requireAuth,
  asyncHandler(async (req, res) => {
    const row = store.instances.find((item) => item.instance_id === req.params.id);
    if (!row) return res.status(404).json({ error: 'Instancia nao encontrada' });
    const { compose } = req.body || {};
    if (!compose || typeof compose !== 'string' || !compose.trim()) {
      return res.status(400).json({ error: 'Conteudo do compose obrigatorio' });
    }

    const instanceDir = path.dirname(row.compose_file);
    const tempPath = path.join(instanceDir, `compose-temp-${Date.now()}.yml`);
    const shouldRestart = req.query.restart !== 'false';

    try {
      fs.writeFileSync(tempPath, compose, 'utf8');

      // Valida a sintaxe usando docker compose config antes de salvar definitivo
      console.log(`Validando compose: tempPath=${tempPath}, envFile=${row.env_file}, cwd=${instanceDir}`);
      await execFileAsync(
        'docker',
        ['compose', '-f', tempPath, '--env-file', row.env_file, 'config'],
        { cwd: instanceDir, maxBuffer: 10 * 1024 * 1024 }
      );

      fs.writeFileSync(row.compose_file, compose, 'utf8');
      fs.rmSync(tempPath, { force: true });

      if (shouldRestart) {
        // Reinicia o stack com o novo compose
        console.log(`[COMPOSE] Executando docker compose down para ${row.instance_id}`);
        await composeCmd(row, ['down']);
        console.log(`[COMPOSE] Executando docker compose up -d para ${row.instance_id}`);
        await composeCmd(row, ['up', '-d', '--remove-orphans']);
      } else {
        console.log(`[COMPOSE] Compose salvo sem reiniciar (restart=false) para ${row.instance_id}`);
      }

      const status = await dockerStatus(row.instance_id);
      const shared = getSharedCredentials();
      res.json({
        ok: true,
        message: shouldRestart
          ? 'Compose atualizado e containers reiniciados'
          : 'Compose salvo. Reinicie os containers para aplicar',
        status,
        instance: instanceRowToPayload(row, shared, status)
      });
    } catch (err) {
      console.error('Erro ao salvar compose:', err);
      console.error('stderr:', err?.stderr);
      console.error('stdout:', err?.stdout);
      fs.rmSync(tempPath, { force: true });
      const detail = err?.stderr || err?.stdout || err?.message || 'Erro desconhecido';
      return res.status(500).json({ error: 'Falha ao salvar compose', detail });
    }
  })
);

app.post(
  '/api/instances/:id/restart',
  requireAuth,
  asyncHandler(async (req, res) => {
    const row = store.instances.find((item) => item.instance_id === req.params.id);
    if (!row) return res.status(404).json({ error: 'Instancia nao encontrada' });
    await composeCmd(row, ['restart']);
    const status = await dockerStatus(row.instance_id);
    const shared = getSharedCredentials();
    res.json({ ok: true, status, instance: instanceRowToPayload(row, shared, status) });
  })
);

app.post(
  '/api/instances/:id/up',
  requireAuth,
  asyncHandler(async (req, res) => {
    const row = store.instances.find((item) => item.instance_id === req.params.id);
    if (!row) return res.status(404).json({ error: 'Instancia nao encontrada' });
    await composeCmd(row, ['up', '-d', '--remove-orphans']);
    const status = await dockerStatus(row.instance_id);
    const shared = getSharedCredentials();
    res.json({ ok: true, status, instance: instanceRowToPayload(row, shared, status) });
  })
);

app.post(
  '/api/instances/:id/stop',
  requireAuth,
  asyncHandler(async (req, res) => {
    const row = store.instances.find((item) => item.instance_id === req.params.id);
    if (!row) return res.status(404).json({ error: 'Instancia nao encontrada' });
    await composeCmd(row, ['down']);
    const status = await dockerStatus(row.instance_id);
    const shared = getSharedCredentials();
    res.json({ ok: true, status, instance: instanceRowToPayload(row, shared, status) });
  })
);

app.delete(
  '/api/instances/:id',
  requireAuth,
  asyncHandler(async (req, res) => {
    const instanceId = req.params.id;
    const row = store.instances.find((item) => item.instance_id === instanceId);
    if (!row) return res.status(404).json({ error: 'Instancia nao encontrada' });

    console.log(`[${new Date().toISOString()}] Deletando instancia ${instanceId}...`);

    try {
      // 1. Stop and remove containers
      try {
        await composeCmd(row, ['down', '-v']);
        console.log(`Containers e volumes removidos para ${instanceId}`);
      } catch (err) {
        console.warn(`Aviso ao remover containers: ${err.message}`);
      }

      // 2. Remove instance directory
      const instanceRoot = path.dirname(row.compose_file);
      if (fs.existsSync(instanceRoot)) {
        fs.rmSync(instanceRoot, { recursive: true, force: true });
        console.log(`Diretorio removido: ${instanceRoot}`);
      }

      // 3. Remove from store
      const index = store.instances.findIndex((item) => item.instance_id === instanceId);
      if (index !== -1) {
        store.instances.splice(index, 1);
        persistStore();
        console.log(`Instancia ${instanceId} removida do store`);
      }

      // 4. Clean up any dangling volumes and images
      try {
        await execFileAsync('docker', ['volume', 'prune', '-f'], { maxBuffer: 10 * 1024 * 1024 });
        await execFileAsync('docker', ['image', 'prune', '-f'], { maxBuffer: 10 * 1024 * 1024 });
        console.log('Volumes e imagens órfãos limpos');
      } catch (cleanupErr) {
        console.warn('Erro ao limpar recursos órfãos:', cleanupErr.message);
      }

      res.json({ ok: true, message: 'Instancia deletada com sucesso' });
    } catch (err) {
      console.error('Erro ao deletar instancia:', err);
      return res.status(500).json({ error: `Erro ao deletar instancia: ${err.message}` });
    }
  })
);

// --------- Logs API

app.get(
  '/api/instances/:instanceId/containers',
  requireAuth,
  asyncHandler(async (req, res) => {
    const { instanceId} = req.params;
    const row = store.instances.find((item) => item.instance_id === instanceId);
    if (!row) return res.status(404).json({ error: 'Instancia nao encontrada' });

    try {
      const label = `label=com.docker.compose.project=supabase-${instanceId}`;
      const { stdout } = await execFileAsync('docker', [
        'ps',
        '--filter',
        label,
        '--format',
        '{{.Names}}'
      ]);

      const containers = stdout.trim().split('\n').filter(Boolean);
      return res.json({ containers });
    } catch (err) {
      return res.status(500).json({ error: `Erro ao listar containers: ${err.message}` });
    }
  })
);

app.get(
  '/api/instances/:instanceId/containers/:containerName/logs',
  requireAuth,
  asyncHandler(async (req, res) => {
    const { instanceId, containerName } = req.params;
    const row = store.instances.find((item) => item.instance_id === instanceId);
    if (!row) return res.status(404).json({ error: 'Instancia nao encontrada' });

    try {
      // Get last 100 lines (most recent logs)
      const { stdout } = await execFileAsync('docker', ['logs', '--tail', '100', containerName], {
        maxBuffer: 10 * 1024 * 1024
      });
      return res.json({ logs: stdout });
    } catch (err) {
      return res.status(500).json({ error: `Erro ao obter logs: ${err.message}` });
    }
  })
);

// --------- Edge Functions API

app.get(
  '/api/instances/:instanceId/functions',
  requireAuth,
  asyncHandler(async (req, res) => {
    const { instanceId } = req.params;
    const row = store.instances.find((item) => item.instance_id === instanceId);
    if (!row) return res.status(404).json({ error: 'Instancia nao encontrada' });

    const functionsDir = path.join(row.volume_root, 'functions');
    if (!fs.existsSync(functionsDir)) {
      return res.json({ functions: [] });
    }

    try {
      const entries = fs.readdirSync(functionsDir, { withFileTypes: true });
      const functions = entries
        .filter((entry) => entry.isDirectory())
        .map((entry) => ({ name: entry.name }));

      return res.json({ functions });
    } catch (err) {
      return res.status(500).json({ error: `Erro ao listar functions: ${err.message}` });
    }
  })
);

// IMPORTANT: Specific routes must come BEFORE generic /:functionName routes
// Otherwise Express will match "env" and "generate-ai" as function names

app.get(
  '/api/instances/:instanceId/functions/env',
  requireAuth,
  asyncHandler(async (req, res) => {
    const { instanceId } = req.params;
    const row = store.instances.find((item) => item.instance_id === instanceId);
    if (!row) return res.status(404).json({ error: 'Instancia nao encontrada' });

    const envFile = path.join(row.volume_root, 'functions', '.env');

    try {
      if (fs.existsSync(envFile)) {
        const env = fs.readFileSync(envFile, 'utf8');
        return res.json({ env });
      } else {
        // Create default .env if it doesn't exist
        const envData = parseEnvFile(row.env_file);
        const anonKey = envData.ANON_KEY || '';
        const serviceKey = envData.SERVICE_ROLE_KEY || '';
        const apiUrl = row.api_external_url || `http://localhost:${row.kong_http_port}`;

        const envContent = `SUPABASE_URL=${apiUrl}
SUPABASE_SERVICE_ROLE_KEY=${serviceKey}
SUPABASE_ANON_KEY=${anonKey}
`;
        fs.writeFileSync(envFile, envContent);
        return res.json({ env: envContent });
      }
    } catch (err) {
      return res.status(500).json({ error: `Erro ao ler .env: ${err.message}` });
    }
  })
);

app.put(
  '/api/instances/:instanceId/functions/env',
  requireAuth,
  asyncHandler(async (req, res) => {
    const { instanceId } = req.params;
    const { env } = req.body;

    if (typeof env !== 'string') {
      return res.status(400).json({ error: 'Conteudo do .env e obrigatorio' });
    }

    const row = store.instances.find((item) => item.instance_id === instanceId);
    if (!row) return res.status(404).json({ error: 'Instancia nao encontrada' });

    const envFile = path.join(row.volume_root, 'functions', '.env');

    try {
      fs.writeFileSync(envFile, env);

      // Restart edge functions container to apply changes
      await restartFunctionsContainer(instanceId);

      return res.json({ success: true, message: '.env atualizado com sucesso' });
    } catch (err) {
      return res.status(500).json({ error: `Erro ao salvar .env: ${err.message}` });
    }
  })
);

app.post(
  '/api/instances/:instanceId/functions/generate-ai',
  requireAuth,
  asyncHandler(async (req, res) => {
    const { instanceId } = req.params;
    const { name, description } = req.body;

    if (!name || !description) {
      return res.status(400).json({ error: 'Nome e descricao sao obrigatorios' });
    }

    const openaiApiKey = process.env.OPENAI_API_KEY;
    if (!openaiApiKey) {
      return res.status(500).json({
        error: 'Chave da API da OpenAI nao configurada. Configure OPENAI_API_KEY no .env do portal.'
      });
    }

    const row = store.instances.find((item) => item.instance_id === instanceId);
    if (!row) return res.status(404).json({ error: 'Instancia nao encontrada' });

    try {
      // Validate that fetch is available
      if (typeof fetch === 'undefined') {
        throw new Error('fetch nao esta disponivel. Atualize para Node.js 18+');
      }

      // Call OpenAI API to generate the function code
      const openaiResponse = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${openaiApiKey}`
        },
        body: JSON.stringify({
          model: 'gpt-4o-mini',
          messages: [
            {
              role: 'system',
              content:
                'You are an expert in creating Supabase Edge Functions using Deno and TypeScript. Generate clean, well-documented code that follows best practices. If the function needs env vars, load them with: `await load({ envPath: "../.env" }); const supabaseUrl = Deno.env.get("SUPABASE_URL")!; const supabaseKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!; const supabaseAnonKey = Deno.env.get("SUPABASE_ANON_KEY")!;`'
            },
            {
              role: 'user',
              content: `Create a Supabase Edge Function called "${name}" that does the following:\n\n${description}\n\nReturn ONLY the TypeScript code for index.ts, no explanations. Use Deno.serve() format.`
            }
          ],
          temperature: 0.7,
          max_tokens: 2000
        })
      });

      if (!openaiResponse.ok) {
        const errorData = await openaiResponse.json().catch(() => ({}));
        const errorMessage = errorData.error?.message || `Erro ${openaiResponse.status} ao chamar API da OpenAI`;
        console.error('[AI Generation] OpenAI API error:', errorMessage);
        throw new Error(errorMessage);
      }

      const data = await openaiResponse.json();
      const generatedCode = data.choices[0]?.message?.content || '';

      // Clean up code (remove markdown code blocks if present)
      let code = generatedCode.trim();
      if (code.startsWith('```typescript') || code.startsWith('```ts')) {
        code = code.replace(/^```(?:typescript|ts)\n/, '').replace(/```$/, '').trim();
      } else if (code.startsWith('```')) {
        code = code.replace(/^```\n/, '').replace(/```$/, '').trim();
      }

      // Create the function
      const functionsDir = path.join(row.volume_root, 'functions');
      const functionDir = path.join(functionsDir, name);

      if (fs.existsSync(functionDir)) {
        return res.status(400).json({ error: 'Function ja existe' });
      }

      fs.mkdirSync(functionDir, { recursive: true });
      fs.writeFileSync(path.join(functionDir, 'index.ts'), code);

      // Create .env file if it doesn't exist
      const envFile = path.join(functionsDir, '.env');
      if (!fs.existsSync(envFile)) {
        const envData = parseEnvFile(row.env_file);
        const anonKey = envData.ANON_KEY || '';
        const serviceKey = envData.SERVICE_ROLE_KEY || '';
        const apiUrl = row.api_external_url || `http://localhost:${row.kong_http_port}`;

        const envContent = `SUPABASE_URL=${apiUrl}
SUPABASE_SERVICE_ROLE_KEY=${serviceKey}
SUPABASE_ANON_KEY=${anonKey}
`;
        fs.writeFileSync(envFile, envContent);
      }

      // Edge Functions has hot-reload, no need to restart container
      return res.json({ success: true, code, message: 'Function gerada com IA e criada com sucesso' });
    } catch (err) {
      console.error('[AI Generation] Error:', err);
      return res.status(500).json({ error: `Erro ao gerar function com IA: ${err.message}` });
    }
  })
);

app.get(
  '/api/instances/:instanceId/functions/:functionName',
  requireAuth,
  asyncHandler(async (req, res) => {
    const { instanceId, functionName } = req.params;
    const row = store.instances.find((item) => item.instance_id === instanceId);
    if (!row) return res.status(404).json({ error: 'Instancia nao encontrada' });

    const functionFile = path.join(row.volume_root, 'functions', functionName, 'index.ts');
    if (!fs.existsSync(functionFile)) {
      return res.status(404).json({ error: 'Function nao encontrada' });
    }

    try {
      const code = fs.readFileSync(functionFile, 'utf8');
      return res.json({ code });
    } catch (err) {
      return res.status(500).json({ error: `Erro ao ler function: ${err.message}` });
    }
  })
);

app.post(
  '/api/instances/:instanceId/functions',
  requireAuth,
  asyncHandler(async (req, res) => {
    const { instanceId } = req.params;
    const { name, code } = req.body;

    if (!name || !code) {
      return res.status(400).json({ error: 'Nome e codigo sao obrigatorios' });
    }

    const row = store.instances.find((item) => item.instance_id === instanceId);
    if (!row) return res.status(404).json({ error: 'Instancia nao encontrada' });

    const functionsDir = path.join(row.volume_root, 'functions');
    const functionDir = path.join(functionsDir, name);

    if (fs.existsSync(functionDir)) {
      return res.status(400).json({ error: 'Function ja existe' });
    }

    try {
      // Create function directory and index.ts
      fs.mkdirSync(functionDir, { recursive: true });
      fs.writeFileSync(path.join(functionDir, 'index.ts'), code);

      // Create .env file if it doesn't exist
      const envFile = path.join(functionsDir, '.env');
      if (!fs.existsSync(envFile)) {
        const envData = parseEnvFile(row.env_file);
        const anonKey = envData.ANON_KEY || '';
        const serviceKey = envData.SERVICE_ROLE_KEY || '';
        const apiUrl = row.api_external_url || `http://localhost:${row.kong_http_port}`;

        const envContent = `SUPABASE_URL=${apiUrl}
SUPABASE_SERVICE_ROLE_KEY=${serviceKey}
SUPABASE_ANON_KEY=${anonKey}
`;
        fs.writeFileSync(envFile, envContent);
      }

      // Edge Functions has hot-reload, no need to restart container
      return res.json({ success: true, message: 'Function criada com sucesso' });
    } catch (err) {
      return res.status(500).json({ error: `Erro ao criar function: ${err.message}` });
    }
  })
);

app.put(
  '/api/instances/:instanceId/functions/:functionName',
  requireAuth,
  asyncHandler(async (req, res) => {
    const { instanceId, functionName } = req.params;
    const { code } = req.body;

    if (!code) {
      return res.status(400).json({ error: 'Codigo e obrigatorio' });
    }

    const row = store.instances.find((item) => item.instance_id === instanceId);
    if (!row) return res.status(404).json({ error: 'Instancia nao encontrada' });

    const functionFile = path.join(row.volume_root, 'functions', functionName, 'index.ts');
    if (!fs.existsSync(functionFile)) {
      return res.status(404).json({ error: 'Function nao encontrada' });
    }

    try {
      fs.writeFileSync(functionFile, code);

      // Edge Functions has hot-reload, no need to restart container
      return res.json({ success: true, message: 'Function atualizada com sucesso' });
    } catch (err) {
      return res.status(500).json({ error: `Erro ao atualizar function: ${err.message}` });
    }
  })
);

app.get(
  '/api/instances/:instanceId/functions/:functionName/logs',
  requireAuth,
  asyncHandler(async (req, res) => {
    const { instanceId, functionName } = req.params;
    const row = store.instances.find((item) => item.instance_id === instanceId);
    if (!row) return res.status(404).json({ error: 'Instancia nao encontrada' });

    try {
      const containerName = `supabase-edge-functions-${instanceId}`;
      // Get last 500 lines to have enough for filtering
      const { stdout } = await execFileAsync(
        'docker',
        ['logs', '--tail', '500', containerName],
        { maxBuffer: 10 * 1024 * 1024 }
      );

      // Filter logs related to this function
      const lines = stdout.split('\n');
      const filtered = lines.filter(
        (line) => line.includes(functionName) || line.includes(`/${functionName}`)
      );

      // Return only last 100 filtered lines
      const last100 = filtered.slice(-100);

      return res.json({ logs: last100.join('\n') || 'Nenhum log encontrado para esta function' });
    } catch (err) {
      return res.status(500).json({ error: `Erro ao obter logs: ${err.message}` });
    }
  })
);

app.delete(
  '/api/instances/:instanceId/functions/:functionName',
  requireAuth,
  asyncHandler(async (req, res) => {
    const { instanceId, functionName } = req.params;
    const row = store.instances.find((item) => item.instance_id === instanceId);
    if (!row) return res.status(404).json({ error: 'Instancia nao encontrada' });

    const functionDir = path.join(row.volume_root, 'functions', functionName);
    if (!fs.existsSync(functionDir)) {
      return res.status(404).json({ error: 'Function nao encontrada' });
    }

    try {
      fs.rmSync(functionDir, { recursive: true, force: true });

      // Edge Functions has hot-reload, no need to restart container
      return res.json({ success: true, message: 'Function deletada com sucesso' });
    } catch (err) {
      return res.status(500).json({ error: `Erro ao deletar function: ${err.message}` });
    }
  })
);

async function restartFunctionsContainer(instanceId) {
  try {
    const containerName = `supabase-edge-functions-${instanceId}`;
    await execFileAsync('docker', ['restart', containerName]);
    console.log(`Container ${containerName} reiniciado`);
  } catch (err) {
    console.warn(`Aviso ao reiniciar container de functions: ${err.message}`);
  }
}

// Reverse proxy para o Studio (mesmo host do portal, sem pedir credencial de novo)
app.use('/studio/:instanceId', requireAuth, asyncHandler(async (req, res, next) => {
  const instanceId = req.params.instanceId;
  const row = store.instances.find((item) => item.instance_id === instanceId);
  if (!row) return res.status(404).send('Instancia nao encontrada');

  // Read credentials from the instance's .env file (not portal shared credentials)
  const envData = parseEnvFile(row.env_file);
  const username = envData.DASHBOARD_USERNAME || 'admin';
  const password = envData.DASHBOARD_PASSWORD;

  if (!password) {
    return res.status(500).send('Credenciais do dashboard nao encontradas no .env da instancia');
  }

  const isInDocker = fs.existsSync('/.dockerenv');
  const { targetUrl, reason } = await resolveKongTarget(row, instanceId, isInDocker);
  const authHeader = `Basic ${Buffer.from(`${username}:${password}`).toString('base64')}`;

  console.log(`[PROXY DEBUG] Instance ID: ${instanceId}`);
  console.log(`[PROXY DEBUG] Original URL: ${req.originalUrl}`);
  console.log(`[PROXY DEBUG] Target URL: ${targetUrl} (${reason})`);
  console.log(`[PROXY DEBUG] Using credentials: ${username}:${'*'.repeat(password.length)}`);
  console.log(`[PROXY DEBUG] Incoming Authorization header: ${req.headers.authorization ? 'present' : 'absent'}`);

  // Redireciona o browser diretamente para o Kong (porta externa), com basic auth embutido.
  // Assim o Studio roda em localhost:8000 e não pede usuário/senha novamente.
  const baseExternal = withPort(row.base_url, row.kong_http_port);
  const target = new URL(baseExternal);
  const suffix = req.originalUrl.replace(`/studio/${instanceId}`, '') || '/project/default';
  target.pathname = suffix === '/' ? '/project/default' : suffix;
  target.username = username;
  target.password = password;

  console.log(`[PROXY DEBUG] Redirect final -> ${target.toString()}`);
  return res.redirect(302, target.toString());
}));

// --------- Frontend

app.use(express.static(path.join(__dirname, '..', 'public')));
app.get(/^\/(?!api|studio).*/, (_req, res) => {
  res.sendFile(path.join(__dirname, '..', 'public', 'index.html'));
});

// --------- Error handler

// eslint-disable-next-line no-unused-vars
app.use((err, _req, res, _next) => {
  console.error(err);
  const status = err.status || 500;
  res.status(status).json({ error: err.message || 'Erro interno' });
});

app.listen(PORT, () => {
  console.log(`Portal rodando em http://localhost:${PORT}`);
});
