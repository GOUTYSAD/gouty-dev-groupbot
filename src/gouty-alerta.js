export const GOUTY_ALERTA_API = String(process.env.GOUTY_ALERTA_API_URL || 'https://app.gouty.com.br/alerta/api.php').trim();
export const GOUTY_ALERTA_INSTALL_URL = 'https://app.gouty.com.br/alerta/instalar.html?r=Q7F5NW';
export const DEFAULT_RADIUS_KM = 10;
export const GOUTY_ALERTA_GROUP_URL = 'https://chat.whatsapp.com/EZdtbBoP4UrLl81dw94FT4?s=cl&p=a&iam=2';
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
    bot_not_configured: 'O GOUTY GUARD ainda não foi vinculado. Gere um código em Configuração > GOUTY GUARD no painel do GOUTY ALERTA e execute o comando no Termux.',
    bot_unauthorized: 'Este terminal não está vinculado ou foi revogado. Gere um novo código no painel do GOUTY ALERTA e vincule novamente.',
    bad_position: 'Essa localização não veio certinha. Manda a localização de novo pra eu conferir.',
    rate_limited: 'Teve consulta demais no GOUTY ALERTA agora. Dá um tempinho e tenta de novo.'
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
      throw new Error('O GOUTY GUARD ainda não está vinculado ao GOUTY ALERTA. No painel, gere um código e execute: npm run vincular-alerta -- --code CODIGO');
    }
    if (typeof this.fetchImpl !== 'function') throw new Error('Esse Node.js não liberou o recurso de internet (fetch). Atualiza o Node.js pra continuar.');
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
          'User-Agent': 'GOUTY-GUARD/1.0.19'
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
      if (error.name === 'AbortError') throw new Error('A consulta ao GOUTY ALERTA demorou demais. Tenta de novo daqui a pouco.');
      if (error.status) throw error;
      throw new Error(`Não consegui acessar o GOUTY ALERTA: ${error.message || 'confere a internet.'}`);
    } finally {
      clearTimeout(timer);
    }
  }

  async query(lat, lng, radiusKm = DEFAULT_RADIUS_KM) {
    const latitude = Number(lat);
    const longitude = Number(lng);
    const radius = Number(radiusKm);
    if (!validCoordinates(latitude, longitude)) throw new Error('Não consegui ler as coordenadas dessa localização. Manda de novo pra conferir.');
    if (radius !== DEFAULT_RADIUS_KM) throw new Error('O GOUTY GUARD consulta os avisos num raio fixo de 10 km.');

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

  async queryRecentBlitz(search = '') {
    const cleanedSearch = String(search || '').replace(/[\r\n]+/g, ' ').trim().slice(0, 60);
    const response = await this.request({ mode: 'recent_blitz', ...(cleanedSearch ? { search: cleanedSearch } : {}) });
    const alerts = (Array.isArray(response.alerts) ? response.alerts : [])
      .filter(alert => alert && String(alert.t || '').toLowerCase() === 'blitz'
        && validCoordinates(Number(alert.lat), Number(alert.lng)))
      .map(alert => ({
        id: String(alert.id || ''), t: 'blitz', lat: Number(alert.lat), lng: Number(alert.lng),
        ad: String(alert.ad || '').slice(0, 140), ref: String(alert.ref || '').slice(0, 120),
        ts: Number(alert.ts || 0), ex: Number(alert.ex || 0), ok: Number(alert.ok || 0),
        distanceMeters: null
      }))
      .filter(alert => !alert.ex || alert.ex > Date.now())
      .sort((a, b) => b.ts - a.ts);
    return { alerts, count: alerts.length, source: 'GOUTY ALERTA', mode: 'recent_blitz', search: cleanedSearch };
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
    return `📍 *GOUTY ALERTA — RAIO DE ${radiusKm} KM*\n\n✅ Por aqui não apareceu nenhum aviso público ativo perto dessa localização.\n\n📲 App: ${GOUTY_ALERTA_INSTALL_URL}\n👥 Grupo: ${GOUTY_ALERTA_GROUP_URL}`;
  }

  const lines = [
    `📍 *GOUTY ALERTA — RAIO DE ${radiusKm} KM*`,
    `🔎 Achei ${alerts.length} aviso(s) ativo(s) perto dessa localização:`,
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
  lines.push('Consulta feita no *GOUTY ALERTA*. Confere as informações antes de compartilhar como confirmadas.');
  lines.push(`📲 App: ${GOUTY_ALERTA_INSTALL_URL}`);
  lines.push(`👥 Grupo: ${GOUTY_ALERTA_GROUP_URL}`);
  return lines.join('\n').trim();
}

export function formatRecentBlitz(result) {
  const alerts = Array.isArray(result?.alerts) ? result.alerts : [];
  const search = String(result?.search || '').trim();
  const heading = search ? `🚔 *BLITZ REGISTRADAS — ${search.toLocaleUpperCase('pt-BR')}*` : '🚔 *ÚLTIMOS INFORMES DE BLITZ*';
  const lines = [heading];
  if (!alerts.length) {
    lines.push('', search
      ? 'Não achei blitz ativa registrada nesse local agora.'
      : 'Não apareceu nenhuma blitz ativa registrada no GOUTY ALERTA agora.',
    'Se tiver uma localização, manda aqui no grupo que faço uma consulta por perto.');
  } else {
    lines.push('', `Achei ${alerts.length} informe(s) ativo(s):`, '');
    if (!search) lines.push('_Sem local na pergunta: mostrando os informes ativos mais recentes do app, não necessariamente perto de quem perguntou._', '');
    alerts.slice(0, 8).forEach((alert, index) => {
      const place = String(alert.ref || alert.ad || 'Local não informado').replace(/[\r\n]+/g, ' ').trim().slice(0, 110);
      const age = formatAge(alert.ts);
      lines.push(`${index + 1}. 🚔 *Blitz* — ${place}`);
      if (age) lines.push(`   🕒 ${age}`);
      if (Number(alert.ok) > 0) lines.push(`   ✅ ${Number(alert.ok)} confirmação(ões)`);
    });
    lines.push('', '_São informes colaborativos e podem mudar. Confira antes de considerar confirmado._');
  }
  lines.push('', `📲 *Baixe o app:* ${GOUTY_ALERTA_INSTALL_URL}`, `👥 *Grupo da comunidade:* ${GOUTY_ALERTA_GROUP_URL}`);
  return lines.join('\n').trim();
}

export const goutyAlertaClient = new GoutyAlertaClient();
