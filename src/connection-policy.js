export function classifyDisconnect(statusCode, reasons = {}) {
  if (statusCode === reasons.loggedOut) {
    return { kind: 'logged_out', retry: false, message: 'O WhatsApp encerrou a sessão. Será necessário vincular novamente.' };
  }
  if (statusCode === reasons.restartRequired) {
    return { kind: 'restart_required', retry: true, delayMs: 800, message: 'O WhatsApp solicitou reiniciar a conexão após a autenticação.' };
  }
  if (statusCode === reasons.connectionReplaced) {
    return { kind: 'connection_replaced', retry: false, message: 'Outra instância substituiu esta conexão. Verifique se o bot não está aberto em outro aparelho ou processo.' };
  }
  if (statusCode === reasons.badSession || statusCode === reasons.multideviceMismatch || statusCode === reasons.forbidden) {
    return { kind: 'session_invalid', retry: false, message: 'A sessão foi recusada pelo WhatsApp. Preserve os dados e use npm run pair:fresh para criar uma nova vinculação.' };
  }
  return { kind: 'temporary', retry: true, message: 'A conexão caiu por um motivo temporário. O GOUTY tentará novamente automaticamente.' };
}

export function reconnectDelay(attempt = 0, kind = 'temporary') {
  if (kind === 'restart_required') return 800;
  const safeAttempt = Math.max(0, Math.min(5, Number(attempt) || 0));
  return Math.min(60_000, 3_000 * (2 ** safeAttempt));
}

export function normalizePhone(value) {
  return String(value || '').replace(/\D/g, '');
}

export function isValidPhone(value) {
  return /^\d{10,15}$/.test(normalizePhone(value));
}
