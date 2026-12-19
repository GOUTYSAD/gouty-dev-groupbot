import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from './store.js';

export const GOUTY_ALERTA_API = String(process.env.GOUTY_ALERTA_API_URL || 'https://app.gouty.com.br/alerta/api.php').trim();
export const GOUTY_ALERTA_INSTALL_URL = 'https://app.gouty.com.br/alerta/instalar.html?r=Q7F5NW';
export const DEFAULT_RADIUS_KM = 10;
const SESSION_FILE = 'gouty-alerta-session.json';
const TOKEN_RE = /^[0-9a-f]{48}$/;
const ALERT_LABELS = Object.freeze({
  blitz: ['🚔', 'Blitz'],
  policia: ['🚓', 'Polícia'],
  radar: ['📸', 'Radar'],
  acidente: ['🚧', 'Acidente'],
  perigo: ['⚠️', 'Perigo na pista'],
  transito: ['🚗', 'Trânsito parado'],
  obra: ['🚧', 'Obra na pista'],
  alagamento: ['🌧️', 'Alagamento'],
  risco: ['⚠️', 'Área de risco'],
  buraco: ['🕳️', 'Buraco na pista'],
  semaforo: ['🚦', 'Semáforo apagado'],
  veiculo: ['🚙', 'Veículo parado'],
  interdicao: ['🚫', 'Via interditada'],
  oleo: ['🛢️', 'Óleo na pista'],
  chuva: ['🌧️', 'Chuva forte'],
  animal: ['🐄', 'Animal na pista'],
  sos: ['🆘', 'Pedido de socorro']
});

export function distanceMeters(lat1, lng1, lat2, lng2) {
  const toRad = value => value * Math.PI / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2
    + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 6_371_000 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function validCoordinates(lat, lng) {
  return Number.isFinite(lat) && Number.isFinite(lng)
    && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180;
}

function safeJson(text) {
  try { return JSON.parse(text); } catch { return null; }
}

function makeHttpError(status, payload) {
  const error = new Error(String(payload?.error || payload?.message || `GOUTY ALERTA respondeu HTTP ${status}.`));
  error.status = status;
  error.code = String(payload?.code || 'api_error');
  return error;
}

export class GoutyAlertaClient {
  constructor({ apiBase = GOUTY_ALERTA_API, dataDir = DATA_DIR, fetchImpl = globalThis.fetch, timeoutMs = 9_000, minIntervalMs = 1_250 } = {}) {
    this.apiBase = String(apiBase).replace(/\/+$/, '');
    this.dataDir = dataDir;
    this.sessionPath = path.join(dataDir, SESSION_FILE);
    this.fetchImpl = fetchImpl;
    this.timeoutMs = timeoutMs;
    this.minIntervalMs = Math.max(0, minIntervalMs);
    this.lastRequestAt = 0;
    this.requestChain = Promise.resolve();
  }

  readSession() {
    try {
      const parsed = JSON.parse(fs.readFileSync(this.sessionPath, 'utf8'));
      if (parsed && TOKEN_RE.test(String(parsed.token || ''))) return parsed;
    } catch {}
    return null;
  }

  saveSession(session) {
    fs.mkdirSync(this.dataDir, { recursive: true, mode: 0o700 });
    try { fs.chmodSync(this.dataDir, 0o700); } catch {}
    const temp = `${this.sessionPath}.${process.pid}.tmp`;
    fs.writeFileSync(temp, `${JSON.stringify(session, null, 2)}\n`, { mode: 0o600 });
    try { fs.chmodSync(temp, 0o600); } catch {}
    fs.renameSync(temp, this.sessionPath);
    try { fs.chmodSync(this.sessionPath, 0o600); } catch {}
  }

  clearSession() {
    try { fs.unlinkSync(this.sessionPath); } catch {}
  }

  async waitTurn() {
    const run = async () => {
      const wait = this.minIntervalMs - (Date.now() - this.lastRequestAt);
      if (wait > 0) await new Promise(resolve => setTimeout(resolve, wait));
      this.lastRequestAt = Date.now();
    };
    const current = this.requestChain.then(run, run);
    this.requestChain = current.catch(() => {});
    await current;
  }

  async request(route, body, token = '') {
    if (typeof this.fetchImpl !== 'function') throw new Error('Este Node.js não disponibilizou o recurso de internet (fetch). Atualize o Node.js.');
    await this.waitTurn();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const headers = {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        'X-GA-App': '1',
        'User-Agent': 'GOUTY-BOT-V1/1.0.3'
      };
      if (token) headers['X-GA-Token'] = token;
      const response = await this.fetchImpl(`${this.apiBase}?p=${encodeURIComponent(route)}`, {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
        signal: controller.signal,
        cache: 'no-store'
      });
      const raw = await response.text();
      const payload = safeJson(raw);
      if (!response.ok || !payload || payload.error) throw makeHttpError(response.status || 502, payload);
      return payload;
    } catch (error) {
      if (error.name === 'AbortError') throw new Error('A consulta ao GOUTY ALERTA demorou demais. Tente novamente.');
      if (error.status) throw error;
      throw new Error(`Não foi possível acessar o GOUTY ALERTA: ${error.message || 'verifique a internet.'}`);
    } finally {
      clearTimeout(timer);
    }
  }

  async createGuestSession() {
    // A API do GOUTY ALERTA cria um visitante e devolve um token de sessão.
    // O código de indicação do link de instalação não é uma credencial da API.
    const session = await this.request('join', { nick: 'GOUTY BOT', veh: 'moto' });
    if (!TOKEN_RE.test(String(session.token || ''))) throw new Error('O GOUTY ALERTA não devolveu uma sessão válida.');
    const saved = { token: session.token, id: String(session.id || ''), createdAt: Date.now() };
    this.saveSession(saved);
    // Visitantes começam com compartilhamento habilitado por padrão no GOUTY ALERTA.
    // Desligamos isso explicitamente: o bot consulta alertas, não publica posição.
    try {
      await this.request('me', { nick: 'GOUTY BOT', veh: 'moto', share: false, r: DEFAULT_RADIUS_KM }, saved.token);
    } catch (error) {
      this.clearSession();
      throw new Error(`A sessão foi criada, mas não consegui desativar o compartilhamento de localização no GOUTY ALERTA: ${error.message}`);
    }
    return saved;
  }

  async getSession() {
    return this.readSession() || this.createGuestSession();
  }

  async query(lat, lng, radiusKm = DEFAULT_RADIUS_KM) {
    const latitude = Number(lat);
    const longitude = Number(lng);
    const radius = Number(radiusKm);
    if (!validCoordinates(latitude, longitude)) throw new Error('A localização recebida não contém coordenadas válidas.');
    if (![5, 10, 20, 50].includes(radius)) throw new Error('O raio da consulta não é válido.');

    let session = await this.getSession();
    const body = {
      lat: latitude,
      lng: longitude,
      r: radius,
      gps: false,
      share: false,
      alert: false,
      veh: 'moto',
      h: ''
    };
    let response;
    try {
      response = await this.request('sync', body, session.token);
    } catch (error) {
      if (error.status !== 401) throw error;
      this.clearSession();
      session = await this.createGuestSession();
      response = await this.request('sync', body, session.token);
    }

    const now = Date.now();
    const alerts = (Array.isArray(response.alerts) ? response.alerts : [])
      .filter(alert => alert && validCoordinates(Number(alert.lat), Number(alert.lng)))
      .map(alert => ({ ...alert, distanceMeters: distanceMeters(latitude, longitude, Number(alert.lat), Number(alert.lng)) }))
      .filter(alert => alert.distanceMeters <= radius * 1000 && (!Number(alert.ex) || Number(alert.ex) > now))
      .sort((a, b) => a.distanceMeters - b.distanceMeters);

    // O endpoint também devolve veículos próximos. Esse dado é deliberadamente
    // ignorado: o bot só usa alertas públicos e nunca retransmite a localização de usuários.
    return { alerts, count: alerts.length, radiusKm: radius, source: 'GOUTY ALERTA' };
  }
}

function formatDistance(meters) {
  if (meters < 1_000) return `${Math.max(10, Math.round(meters / 10) * 10)} m`;
  return `${(meters / 1_000).toFixed(meters < 10_000 ? 1 : 0).replace('.', ',')} km`;
}

function formatAge(timestamp) {
  let value = Number(timestamp);
  if (!Number.isFinite(value) || value <= 0) return '';
  if (value < 1_000_000_000_000) value *= 1000;
  const minutes = Math.max(0, Math.floor((Date.now() - value) / 60_000));
  if (minutes < 1) return 'agora';
  if (minutes < 60) return `há ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `há ${hours} h`;
  return `há ${Math.floor(hours / 24)} dia(s)`;
}

export function formatNearbyAlerts(result, radiusKm = DEFAULT_RADIUS_KM) {
  const alerts = Array.isArray(result?.alerts) ? result.alerts : [];
  if (!alerts.length) {
    return `📍 *GOUTY ALERTA — RAIO DE ${radiusKm} KM*\n\n✅ Nenhum alerta ativo foi encontrado perto desta localização.\n\n🔎 Consulta realizada no GOUTY ALERTA.`;
  }

  const lines = [
    `📍 *GOUTY ALERTA — RAIO DE ${radiusKm} KM*`,
    `🔎 ${alerts.length} alerta(s) ativo(s) encontrado(s) perto desta localização:`,
    ''
  ];
  const shown = alerts.slice(0, 10);
  shown.forEach((alert, index) => {
    const [emoji, label] = ALERT_LABELS[String(alert.t || '').toLowerCase()] || ['⚠️', 'Alerta'];
    const distance = Number.isFinite(Number(alert.distanceMeters)) ? Number(alert.distanceMeters) : 0;
    const address = String(alert.ad || '').replace(/[\r\n]+/g, ' ').trim().slice(0, 120);
    const info = String(alert.inf || '').replace(/[\r\n]+/g, ' ').trim().slice(0, 120);
    const age = formatAge(alert.ts);
    lines.push(`${index + 1}. ${emoji} *${label}* — ${formatDistance(distance)}`);
    if (address) lines.push(`   📌 ${address}`);
    if (age) lines.push(`   🕒 ${age}`);
    if (Number(alert.ok) > 0) lines.push(`   ✅ ${Number(alert.ok)} confirmação(ões)`);
    if (info) lines.push(`   ℹ️ ${info}`);
    lines.push('');
  });
  if (alerts.length > shown.length) lines.push(`… e mais ${alerts.length - shown.length} alerta(s) na região.`, '');
  lines.push('Dados consultados no *GOUTY ALERTA*.');
  return lines.join('\n').trim();
}

export const goutyAlertaClient = new GoutyAlertaClient();
