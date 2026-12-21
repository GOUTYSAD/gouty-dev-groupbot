export const GOUTY_ALERTA_API = String(process.env.GOUTY_ALERTA_API_URL || 'https://app.gouty.com.br/alerta/api.php').trim();
export const GOUTY_ALERTA_INSTALL_URL = 'https://app.gouty.com.br/alerta/instalar.html?r=Q7F5NW';
export const DEFAULT_RADIUS_KM = 10;
const TOKEN_RE = /^[a-f0-9]{64}$/i;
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
  animal: ['🐄', 'Animal na pista']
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
    && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180
    && !(lat === 0 && lng === 0);
}

function safeJson(text) {
  try { return JSON.parse(text); } catch { return null; }
}

function makeHttpError(status, payload) {
  const messages = {
    bot_not_configured: 'O GOUTY ALERTA ainda não recebeu a chave privada do GOUTY GUARD. Configure a mesma chave no config.php do ALERTA e no .env do Termux.',
    bot_unauthorized: 'A chave do GOUTY GUARD não confere com a chave configurada no GOUTY ALERTA.',
    bad_position: 'A localização enviada não é válida.',
    rate_limited: 'Muitas consultas ao GOUTY ALERTA. Aguarde um pouco.'
  };
  const code = String(payload?.code || 'api_error');
  const error = new Error(messages[code] || String(payload?.error || payload?.message || `GOUTY ALERTA respondeu HTTP ${status}.`));
  error.status = status;
  error.code = code;
  return error;
}

export class GoutyAlertaClient {
  constructor({ apiBase = GOUTY_ALERTA_API, apiToken = process.env.GOUTY_ALERTA_API_TOKEN || '', fetchImpl = globalThis.fetch, timeoutMs = 9_000, minIntervalMs = 1_250 } = {}) {
    this.apiBase = String(apiBase).replace(/\/+$/, '');
    this.apiToken = String(apiToken || '').trim();
    this.fetchImpl = fetchImpl;
    this.timeoutMs = timeoutMs;
    this.minIntervalMs = Math.max(0, minIntervalMs);
    this.lastRequestAt = 0;
    this.requestChain = Promise.resolve();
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

  async request(body) {
    if (!TOKEN_RE.test(this.apiToken)) {
      throw new Error('Configure GOUTY_ALERTA_API_TOKEN no arquivo .env do GOUTY GUARD e a mesma chave em config.php no GOUTY ALERTA.');
    }
    if (typeof this.fetchImpl !== 'function') throw new Error('Este Node.js não disponibilizou o recurso de internet (fetch). Atualize o Node.js.');
    await this.waitTurn();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const response = await this.fetchImpl(`${this.apiBase}?p=bot.alertas`, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          'X-GA-App': '1',
          'X-GA-BOT-TOKEN': this.apiToken,
          'User-Agent': 'GOUTY-GUARD/1.0.14'
        },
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

  async query(lat, lng, radiusKm = DEFAULT_RADIUS_KM) {
    const latitude = Number(lat);
    const longitude = Number(lng);
    const radius = Number(radiusKm);
    if (!validCoordinates(latitude, longitude)) throw new Error('A localização recebida não contém coordenadas válidas.');
    if (radius !== DEFAULT_RADIUS_KM) throw new Error('O GOUTY GUARD consulta alertas em um raio fixo de 10 km.');

    const response = await this.request({ lat: latitude, lng: longitude });
    const now = Date.now();
    const alerts = (Array.isArray(response.alerts) ? response.alerts : [])
      .filter(alert => alert && validCoordinates(Number(alert.lat), Number(alert.lng)))
      .map(alert => ({
        id: String(alert.id || ''),
        t: String(alert.t || ''),
        lat: Number(alert.lat),
        lng: Number(alert.lng),
        ad: String(alert.ad || '').slice(0, 160),
        ts: Number(alert.ts || 0),
        ex: Number(alert.ex || 0),
        ok: Number(alert.ok || 0),
        distanceMeters: Number.isFinite(Number(alert.distanceMeters))
          ? Number(alert.distanceMeters)
          : distanceMeters(latitude, longitude, Number(alert.lat), Number(alert.lng))
      }))
      .filter(alert => alert.distanceMeters <= radius * 1000 && (!alert.ex || alert.ex > now))
      .sort((a, b) => a.distanceMeters - b.distanceMeters);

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
    return `📍 *GOUTY ALERTA — RAIO DE ${radiusKm} KM*\n\n✅ Nenhum alerta público ativo foi encontrado perto desta localização.\n\n🔎 Consulta realizada no GOUTY ALERTA.`;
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
    const age = formatAge(alert.ts);
    lines.push(`${index + 1}. ${emoji} *${label}* — ${formatDistance(distance)}`);
    if (address) lines.push(`   📌 ${address}`);
    if (age) lines.push(`   🕒 ${age}`);
    if (Number(alert.ok) > 0) lines.push(`   ✅ ${Number(alert.ok)} confirmação(ões)`);
    lines.push('');
  });
  if (alerts.length > shown.length) lines.push(`… e mais ${alerts.length - shown.length} alerta(s) na região.`, '');
  lines.push('Dados consultados no *GOUTY ALERTA*.');
  return lines.join('\n').trim();
}

export const goutyAlertaClient = new GoutyAlertaClient();
