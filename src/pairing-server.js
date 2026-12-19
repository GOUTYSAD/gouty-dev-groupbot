import http from 'node:http';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import QRCode from 'qrcode';
import { whatsapp } from './whatsapp.js';

const HOST = '127.0.0.1';
const configuredPort = Number(process.env.GOUTY_PAIRING_PORT || 3333);
const PORT = Number.isInteger(configuredPort) && configuredPort >= 1024 && configuredPort <= 65535 ? configuredPort : 3333;
const ACCESS_TOKEN = randomBytes(32).toString('hex');
let lastPairRequestAt = 0;
let cachedQrPayload = '';
let cachedQrImage = '';

const PAGE = `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <meta name="theme-color" content="#0b0c12">
  <title>GOUTY BOT V1 · Conectar WhatsApp</title>
  <style>
    :root{color-scheme:dark;--bg:#0b0c12;--card:#141620;--line:#292d3b;--muted:#979bac;--text:#f4f4f8;--purple:#a68bff;--green:#78d8a1;--red:#ff9d9d}
    *{box-sizing:border-box}body{margin:0;min-height:100vh;background:radial-gradient(ellipse at 50% -15%,#29203f 0,transparent 46%),var(--bg);color:var(--text);font:15px system-ui,-apple-system,Segoe UI,sans-serif;padding:24px 16px 40px}
    main{width:min(620px,100%);margin:0 auto}.brand{display:flex;align-items:center;gap:12px;margin:10px 0 26px}.mark{width:42px;height:42px;border:1px solid #605184;border-radius:14px;display:grid;place-items:center;background:#211b31;color:#d8ccff;font-weight:900;font-size:22px}.brand b{display:block;letter-spacing:.12em;font-size:13px}.brand small{display:block;color:var(--muted);font-size:10px;letter-spacing:.15em;margin-top:3px}
    h1{font-size:clamp(25px,6vw,34px);letter-spacing:-.045em;margin:0 0 8px}.intro{color:#b3b5c2;line-height:1.55;font-size:13px;margin:0 0 20px}.card{background:rgba(20,22,32,.96);border:1px solid var(--line);border-radius:20px;padding:20px;margin:14px 0;box-shadow:0 16px 50px #0003}.status{display:flex;align-items:center;gap:10px;font-size:12px;color:#d7d8e1}.dot{height:9px;width:9px;border-radius:50%;background:#9a9ba8;box-shadow:0 0 0 4px #ffffff0b}.dot.connected{background:var(--green);box-shadow:0 0 0 4px #78d8a11c}.dot.error{background:var(--red)}
    .qr-wrap{display:grid;place-items:center;background:#fff;border-radius:15px;width:min(100%,310px);aspect-ratio:1;margin:20px auto 12px;padding:12px}.qr-wrap img{display:block;width:100%;height:100%;object-fit:contain}.empty{display:grid;place-items:center;min-height:190px;text-align:center;color:#666;font-size:13px}.muted{color:var(--muted);font-size:12px;line-height:1.6;text-align:center}.section-title{font-size:15px;margin:0 0 14px}.field{display:grid;gap:8px;margin:12px 0}.field label{font-size:12px;color:#c8cad4}.field input{width:100%;border:1px solid #3a3e4d;background:#0d0f16;color:white;border-radius:11px;padding:14px;font-size:16px;outline:none}.field input:focus{border-color:var(--purple);box-shadow:0 0 0 3px #a68bff20}.button{border:0;border-radius:11px;background:linear-gradient(135deg,#c2b2ff,#8c6de8);color:#171321;padding:13px 16px;font-weight:800;font-size:13px;width:100%;cursor:pointer}.button:disabled{opacity:.45;cursor:not-allowed}.code{font:800 27px ui-monospace,SFMono-Regular,monospace;letter-spacing:.08em;text-align:center;padding:18px 10px;border:1px dashed #62548b;background:#1b1728;border-radius:13px;color:#ddd2ff;margin:12px 0}.copy{width:100%;border:1px solid #454052;background:#242231;color:#eee8ff;border-radius:10px;padding:11px;font-weight:700;cursor:pointer}.message{display:none;padding:11px 13px;border:1px solid #5b3b45;background:#2b1b21;color:#ffc1c1;border-radius:10px;font-size:12px;line-height:1.5;margin-top:12px}.steps{color:#b9bbca;font-size:12px;line-height:1.8;padding-left:19px}.steps b{color:#f2efff}.foot{text-align:center;color:#686d7e;font-size:10px;margin-top:24px}.hidden{display:none!important}
    @media(max-width:420px){body{padding:17px 12px 30px}.card{padding:16px}.qr-wrap{width:min(100%,280px)}}
  </style>
</head>
<body>
<main>
  <div class="brand"><div class="mark">G</div><div><b>GOUTY BOT V1</b><small>VINCULAÇÃO DO WHATSAPP</small></div></div>
  <h1>Conectar WhatsApp</h1>
  <p class="intro">Esta tela é servida localmente pelo bot no Termux. Mantenha o Termux aberto enquanto faz a vinculação.</p>
  <section class="card">
    <div class="status"><span id="dot" class="dot"></span><strong id="state">Iniciando conexão…</strong></div>
    <div id="qrWrap" class="qr-wrap"><div id="qrEmpty" class="empty">Aguardando QR Code do WhatsApp…</div><img id="qrImage" class="hidden" alt="QR Code de conexão do WhatsApp"></div>
    <p id="qrHelp" class="muted">No WhatsApp, abra Aparelhos conectados → Conectar aparelho e leia este QR Code.</p>
  </section>
  <section class="card">
    <h2 class="section-title">Prefere usar código?</h2>
    <p class="muted" style="text-align:left;margin-top:-6px">Digite o número da conta que será conectada, incluindo país e DDD. Exemplo: 5511999999999.</p>
    <form id="pairForm">
      <div class="field"><label for="phone">Número do WhatsApp</label><input id="phone" name="phone" inputmode="numeric" autocomplete="tel" maxlength="15" placeholder="5511999999999" required></div>
      <button id="pairButton" class="button" type="submit" disabled>Gerar código de vinculação</button>
    </form>
    <div id="pairCode" class="code hidden"></div>
    <button id="copyButton" class="copy hidden" type="button">Copiar código</button>
    <div id="message" class="message" role="alert"></div>
  </section>
  <section class="card">
    <h2 class="section-title">Como concluir</h2>
    <ol class="steps"><li>No WhatsApp, entre em <b>Aparelhos conectados</b>.</li><li>Toque em <b>Conectar aparelho</b>.</li><li>Para QR, leia a imagem acima. Para código, escolha <b>Conectar com número de telefone</b> e informe o código exibido aqui.</li></ol>
  </section>
  <p class="foot">GOUTY BOT V1 · A sessão fica somente no dispositivo que executa o bot.</p>
</main>
<script>
const ACCESS_TOKEN = __ACCESS_TOKEN__;
const $ = id => document.getElementById(id);
let latestCode = '';
function showMessage(text){$('message').textContent=text||'';$('message').style.display=text?'block':'none'}
async function api(url, options={}){
  const response=await fetch(url,{cache:'no-store',...options,headers:{'X-GOUTY-LOCAL-TOKEN':ACCESS_TOKEN,...(options.headers||{})}});
  const data=await response.json().catch(()=>({error:'Resposta inválida do serviço local.'}));
  if(!response.ok)throw new Error(data.error||'Falha ao comunicar com o serviço local.');
  return data;
}
function paint(data){
  const connected=Boolean(data.connected);$('dot').className='dot'+(connected?' connected':data.lastError?' error':'');
  $('state').textContent=connected?'WhatsApp conectado':(data.state==='pairing'?'Aguardando confirmação do código':data.state==='qr'?'QR Code pronto para leitura':data.state==='connecting'?'Conectando ao WhatsApp…':data.state==='logged_out'?'Sessão encerrada. Gere uma nova conexão.':'Aguardando conexão…');
  const hasQr=Boolean(data.qrImage)&&!connected&&!data.pairingCode;
  $('qrWrap').classList.toggle('hidden',connected||Boolean(data.pairingCode));
  $('qrImage').classList.toggle('hidden',!hasQr);$('qrEmpty').classList.toggle('hidden',hasQr);
  if(hasQr&&$('qrImage').dataset.src!==data.qrImage){$('qrImage').src=data.qrImage;$('qrImage').dataset.src=data.qrImage}
  $('qrHelp').classList.toggle('hidden',!hasQr);
  $('pairButton').disabled=connected||!data.qrReady;
  if(data.pairingCode){latestCode=data.pairingCode;$('pairCode').textContent=latestCode;$('pairCode').classList.remove('hidden');$('copyButton').classList.remove('hidden');}
  if(connected){$('pairCode').classList.add('hidden');$('copyButton').classList.add('hidden');$('qrWrap').classList.add('hidden');$('qrHelp').textContent='A conta foi vinculada com sucesso. Você já pode voltar ao Termux.'}
  if(data.lastError)showMessage(data.lastError);
}
async function refresh(){try{const data=await api('/api/status');paint(data)}catch(error){showMessage(error.message)}}
$('pairForm').addEventListener('submit',async event=>{
  event.preventDefault();showMessage('');$('pairButton').disabled=true;$('pairButton').textContent='Gerando código…';
  try{const result=await api('/api/pair',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({phone:$('phone').value})});latestCode=result.pairingCode||'';$('pairCode').textContent=latestCode;$('pairCode').classList.toggle('hidden',!latestCode);$('copyButton').classList.toggle('hidden',!latestCode);await refresh()}
  catch(error){showMessage(error.message)}finally{$('pairButton').textContent='Gerar código de vinculação';await refresh()}
});
$('copyButton').addEventListener('click',async()=>{try{await navigator.clipboard.writeText(latestCode);$('copyButton').textContent='Código copiado'}catch{$('copyButton').textContent='Selecione e copie o código acima'}setTimeout(()=>$('copyButton').textContent='Copiar código',1800)});
refresh();setInterval(refresh,1600);
</script>
</body>
</html>`;

function sendJson(response, status, payload) {
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store, max-age=0',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer'
  });
  response.end(JSON.stringify(payload));
}

function validLocalRequest(request) {
  const host = String(request.headers.host || '').toLowerCase();
  if (host !== `${HOST}:${PORT}`) return false;
  const origin = request.headers.origin;
  if (!origin) return true;
  try {
    const parsed = new URL(origin);
    return parsed.protocol === 'http:' && parsed.hostname === HOST && parsed.port === String(PORT);
  } catch {
    return false;
  }
}

function authorized(request) {
  const supplied = Buffer.from(String(request.headers['x-gouty-local-token'] || ''));
  const expected = Buffer.from(ACCESS_TOKEN);
  return supplied.length === expected.length && timingSafeEqual(supplied, expected);
}

async function readJson(request) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > 2048) throw new Error('Solicitação muito grande.');
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); }
  catch { throw new Error('Dados inválidos. Envie o formulário novamente.'); }
}

async function handleStatus(response) {
  const snapshot = whatsapp.snapshot();
  let qrImage = '';
  if (snapshot.qr && !snapshot.pairingCode && !snapshot.connected) {
    if (snapshot.qr !== cachedQrPayload) {
      cachedQrPayload = snapshot.qr;
      cachedQrImage = await QRCode.toDataURL(snapshot.qr, { errorCorrectionLevel: 'M', margin: 2, width: 320, color: { dark: '#111111', light: '#ffffff' } });
    }
    qrImage = cachedQrImage;
  } else {
    cachedQrPayload = '';
    cachedQrImage = '';
  }
  sendJson(response, 200, {
    state: snapshot.state,
    connected: snapshot.connected,
    qrReady: Boolean(snapshot.qr) || snapshot.state === 'pairing',
    qrImage,
    pairingCode: snapshot.pairingCode,
    phone: snapshot.phone,
    name: snapshot.name,
    lastError: snapshot.lastError
  });
}

async function handleRequest(request, response) {
  if (!validLocalRequest(request)) return sendJson(response, 403, { error: 'A interface aceita somente conexões locais do próprio aparelho.' });
  const pathname = new URL(request.url || '/', `http://${HOST}:${PORT}`).pathname;

  if (request.method === 'GET' && pathname === '/') {
    const html = PAGE.replace('__ACCESS_TOKEN__', JSON.stringify(ACCESS_TOKEN));
    response.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store, max-age=0',
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'Referrer-Policy': 'no-referrer',
      'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data:; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'"
    });
    return response.end(html);
  }

  if (!authorized(request)) return sendJson(response, 401, { error: 'A sessão local expirou. Atualize a página do pareamento.' });
  if (request.method === 'GET' && pathname === '/api/status') return handleStatus(response);

  if (request.method === 'POST' && pathname === '/api/pair') {
    const now = Date.now();
    if (now - lastPairRequestAt < 15000) return sendJson(response, 429, { error: 'Aguarde 15 segundos antes de solicitar outro código.' });
    const input = await readJson(request);
    const phone = String(input.phone || '').replace(/\D/g, '');
    if (phone.length < 10 || phone.length > 15) return sendJson(response, 422, { error: 'Informe o telefone com código do país e DDD, somente números.' });
    if (whatsapp.snapshot().connected) return sendJson(response, 409, { error: 'O WhatsApp já está conectado.' });
    lastPairRequestAt = now;
    try {
      const snapshot = await whatsapp.sendPairingCode(phone);
      return sendJson(response, 200, { ok: true, state: snapshot.state, pairingCode: snapshot.pairingCode });
    } catch (error) {
      return sendJson(response, 502, { error: error.message || 'Não foi possível gerar o código de vinculação.' });
    }
  }

  sendJson(response, 404, { error: 'Rota não encontrada.' });
}

export function startPairingServer() {
  return new Promise((resolve, reject) => {
    const server = http.createServer((request, response) => {
      handleRequest(request, response).catch(error => {
        if (!response.headersSent) sendJson(response, 500, { error: error.message || 'Erro interno da interface local.' });
        else response.destroy();
      });
    });
    server.once('error', reject);
    server.listen(PORT, HOST, () => {
      server.removeListener('error', reject);
      console.log(`[GOUTY BOT V1] Tela de pareamento local: http://${HOST}:${PORT}`);
      console.log('[GOUTY BOT V1] A interface é acessível somente neste aparelho. Não exponha esta porta à internet.');
      resolve(server);
    });
  });
}
