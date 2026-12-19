import { getStore, getGroupConfig, updateGroupConfig, logEvent, addStrike, getStrikes, clearStrikes } from './store.js';

const floodMap = new Map();
const repeatedMap = new Map();

const digits = value => String(value || '').replace(/\D/g, '');
const jidPhone = jid => {
  const raw = String(jid || '').split('@')[0].split(':')[0];
  return raw.includes('-') ? '' : digits(raw);
};
const isAdminParticipant = p => p?.admin === 'admin' || p?.admin === 'superadmin' || p?.isAdmin === true;
const unwrap = message => {
  let current = message || {};
  for (let i = 0; i < 5; i++) {
    const key = ['ephemeralMessage', 'viewOnceMessage', 'viewOnceMessageV2', 'documentWithCaptionMessage'].find(k => current?.[k]?.message);
    if (!key) break;
    current = current[key].message;
  }
  return current;
};

export function getMessageText(message) {
  const m = unwrap(message);
  return m.conversation
    || m.extendedTextMessage?.text
    || m.imageMessage?.caption
    || m.videoMessage?.caption
    || m.documentMessage?.caption
    || m.documentWithCaptionMessage?.message?.documentMessage?.caption
    || m.buttonsResponseMessage?.selectedDisplayText
    || m.listResponseMessage?.title
    || m.templateButtonReplyMessage?.selectedDisplayText
    || '';
}

function messageType(message) {
  const m = unwrap(message);
  const typeMap = [
    ['imageMessage', 'imagem'], ['videoMessage', 'vídeo'], ['audioMessage', 'áudio'],
    ['documentMessage', 'documento'], ['stickerMessage', 'figurinha'], ['ptvMessage', 'vídeo']
  ];
  return typeMap.find(([key]) => m[key])?.[1] || '';
}

function findParticipant(metadata, jid) {
  const raw = String(jid || '');
  const phone = jidPhone(raw);
  return (metadata?.participants || []).find(p => {
    const id = String(p.id || p.jid || p.lid || '');
    const pPhone = digits(p.phoneNumber || (id.endsWith('@s.whatsapp.net') ? id.split('@')[0] : ''));
    return id === raw || (phone && pPhone && phone === pPhone);
  }) || null;
}

function matchesOwner(jid, metadata) {
  const owner = digits(getStore().settings.ownerNumber);
  if (!owner) return false;
  const raw = String(jid || '');
  if (raw.endsWith('@s.whatsapp.net') && jidPhone(raw) === owner) return true;
  const member = findParticipant(metadata, raw);
  return Boolean(member && digits(member.phoneNumber) === owner);
}

function isBotAdmin(socket, metadata) {
  const botJid = socket?.user?.id || '';
  const bot = findParticipant(metadata, botJid)
    || (metadata?.participants || []).find(p => digits(p.phoneNumber) && digits(p.phoneNumber) === jidPhone(botJid));
  return isAdminParticipant(bot);
}

function isAuthorized(socket, metadata, sender) {
  const member = findParticipant(metadata, sender);
  return matchesOwner(sender, metadata) || isAdminParticipant(member);
}

function resolveTarget(message, args, metadata) {
  const m = unwrap(message);
  const context = m.extendedTextMessage?.contextInfo || m.imageMessage?.contextInfo || {};
  const mentioned = context.mentionedJid?.[0];
  const quoted = context.participant;
  const raw = mentioned || quoted || (args[0] ? args[0].replace(/^@/, '') : '');
  if (!raw) return null;
  if (raw.includes('@')) return findParticipant(metadata, raw)?.id || raw;
  const number = digits(raw);
  const p = (metadata?.participants || []).find(member => digits(member.phoneNumber || (String(member.id || '').endsWith('@s.whatsapp.net') ? member.id.split('@')[0] : '')) === number);
  return p?.id || (number ? `${number}@s.whatsapp.net` : null);
}

async function deleteMessage(socket, groupId, key) {
  try { await socket.sendMessage(groupId, { delete: key }); return true; }
  catch (error) { logEvent('moderação', `Não foi possível apagar mensagem: ${error.message}`, 'warning', { groupId }); return false; }
}

async function warn(socket, groupId, sender, reason, config, actor = 'GOUTY DEV') {
  const count = addStrike(groupId, sender, reason, actor);
  const max = Math.max(1, Number(config.maxStrikes || 3));
  const display = sender.split('@')[0];
  if (count >= max && config.strikeAction === 'kick') {
    try {
      const metadata = await socket.groupMetadata(groupId);
      if (!isBotAdmin(socket, metadata)) {
        await socket.sendMessage(groupId, { text: `@${display}, limite de advertências atingido. Não consegui remover porque o bot não é administrador.`, mentions: [sender] });
      } else if (!matchesOwner(sender, metadata) && !isAdminParticipant(findParticipant(metadata, sender))) {
        await socket.groupParticipantsUpdate(groupId, [sender], 'remove');
        logEvent('punição', `Participante removido após ${count} advertências: ${display}`, 'warning', { groupId, participantId: sender });
        await socket.sendMessage(groupId, { text: `🚫 @${display} foi removido após atingir ${count} advertências. Motivo: ${reason}`, mentions: [sender] });
      }
    } catch (error) {
      logEvent('punição', `Falha ao aplicar expulsão automática: ${error.message}`, 'error', { groupId, participantId: sender });
      await socket.sendMessage(groupId, { text: `⚠️ @${display}, atingiu o limite de advertências, mas a remoção falhou: ${error.message}`, mentions: [sender] });
    }
    return count;
  }
  const text = `⚠️ @${display}, advertência ${count}/${max}.\nMotivo: ${reason}`;
  await socket.sendMessage(groupId, { text, mentions: [sender] });
  logEvent('advertência', `${display}: ${reason} (${count}/${max})`, 'warning', { groupId, participantId: sender });
  return count;
}

async function ensureCanModerate(socket, groupId, sender, metadata) {
  if (!isAuthorized(socket, metadata, sender)) return { ok: false, message: '⛔ Apenas administradores do grupo ou o proprietário GOUTY DEV podem usar esse comando.' };
  if (!isBotAdmin(socket, metadata)) return { ok: false, message: '⚠️ Promova o GOUTY DEV a administrador para executar essa ação.' };
  return { ok: true };
}

async function runCommand(socket, msg, groupId, sender, metadata, config, command, args) {
  const prefix = getStore().settings.prefix || '!';
  const groupAdmins = (metadata.participants || []).filter(isAdminParticipant).length;
  const authorized = isAuthorized(socket, metadata, sender);
  const botAdmin = isBotAdmin(socket, metadata);
  const reply = text => socket.sendMessage(groupId, { text }, { quoted: msg });
  const adminOnly = ['ban', 'kick', 'promover', 'rebaixar', 'abrir', 'fechar', 'marcar', 'advertir', 'strikes', 'zeraradv', 'regras-set', 'antilink', 'anticonvite', 'antiflood', 'antirepeticao', 'antipalavra', 'antimedia', 'addpalavra', 'delpalavra', 'bemvindo', 'despedida', 'link', 'revogarlink', 'nome', 'descricao', 'apagar', 'del', 'ativarbot', 'desativarbot', 'statusbot'];
  if (adminOnly.includes(command) && !authorized) return reply('⛔ Apenas administradores do grupo ou o proprietário GOUTY DEV podem usar esse comando.');
  const needBotAdmin = ['ban', 'kick', 'promover', 'rebaixar', 'abrir', 'fechar', 'revogarlink', 'nome', 'descricao', 'apagar', 'del', 'ativarbot'].includes(command);
  if (needBotAdmin && !botAdmin) return reply('⚠️ O bot precisa ser administrador para executar essa ação.');

  if (command === 'ativarbot') {
    if (!botAdmin) return reply('⚠️ Primeiro promova o GOUTY DEV a administrador deste grupo.');
    updateGroupConfig(groupId, { active: true, botIsAdmin: true });
    return reply('✅ GOUTY DEV ativado neste grupo. As proteções continuam desligadas até você habilitá-las individualmente.');
  }
  if (command === 'desativarbot') {
    updateGroupConfig(groupId, { active: false });
    return reply('⏸️ Gerenciamento do GOUTY DEV pausado neste grupo.');
  }
  if (command === 'statusbot') {
    const enabled = Object.entries(config.features || {}).filter(([, value]) => value).map(([key]) => key);
    return reply(`🛡️ *STATUS GOUTY DEV*\nGerenciamento: ${config.active ? 'ATIVO' : 'PAUSADO'}\nBot administrador: ${botAdmin ? 'SIM' : 'NÃO'}\nProteções ativadas: ${enabled.length ? enabled.join(', ') : 'nenhuma'}\nPrefixo: ${prefix}`);
  }

  if (command === 'menu' || command === 'ajuda') {
    return reply(`🛡️ *${getStore().settings.botName} — GERENCIAMENTO DE GRUPOS*\n\n*ADMINISTRAÇÃO*\n${prefix}ban @membro — remover participante\n${prefix}promover @membro — promover administrador\n${prefix}rebaixar @membro — rebaixar administrador\n${prefix}abrir / ${prefix}fechar — controlar mensagens\n${prefix}nome <texto> — alterar nome\n${prefix}descricao <texto> — alterar descrição\n${prefix}apagar — apagar mensagem respondida\n${prefix}link / ${prefix}revogarlink — convite do grupo\n${prefix}marcar [texto] — marcar participantes\n${prefix}ativarbot / ${prefix}desativarbot — ligar ou pausar o bot\n${prefix}statusbot — consultar status\n\n*MODERAÇÃO*\n${prefix}advertir @membro [motivo] — advertir\n${prefix}strikes @membro — consultar advertências\n${prefix}zeraradv @membro — limpar advertências\n${prefix}antilink on/off\n${prefix}anticonvite on/off\n${prefix}antiflood on/off\n${prefix}antirepeticao on/off\n${prefix}antipalavra on/off\n${prefix}antimedia on/off\n${prefix}addpalavra <palavra>\n${prefix}delpalavra <palavra>\n\n*ORGANIZAÇÃO*\n${prefix}bemvindo on/off\n${prefix}despedida on/off\n${prefix}regras — exibir regras\n${prefix}regras-set <texto> — atualizar regras\n${prefix}info — informações do grupo\n${prefix}admins — listar administradores\n\nAs proteções também podem ser ajustadas no painel GOUTY DEV.`);
  }

  if (command === 'apagar' || command === 'del') {
    const quotedMessage = unwrap(msg.message);
    const context = Object.values(quotedMessage).find(value => value && typeof value === 'object' && value.contextInfo)?.contextInfo || {};
    const stanzaId = context.stanzaId;
    const participant = context.participant;
    if (!stanzaId) return reply(`Responda à mensagem que deseja apagar e use ${prefix}apagar.`);
    try {
      const botMember = findParticipant(metadata, socket.user?.id || '');
      const fromMe = Boolean(botMember && String(participant || '') === String(botMember.id));
      await socket.sendMessage(groupId, { delete: { remoteJid: groupId, fromMe, id: stanzaId, participant } });
      return reply('🗑️ Mensagem apagada.');
    } catch (error) {
      return reply(`Não consegui apagar essa mensagem: ${error.message}`);
    }
  }

  if (command === 'info') {
    return reply(`📋 *${metadata.subject || 'Grupo'}*\nParticipantes: ${(metadata.participants || []).length}\nAdministradores: ${groupAdmins}\nProteção ativa: ${config.active ? 'sim' : 'não'}\nPrefixo: ${prefix}`);
  }
  if (command === 'admins') {
    const admins = (metadata.participants || []).filter(isAdminParticipant);
    return socket.sendMessage(groupId, { text: `🛡️ *ADMINISTRADORES (${admins.length})*\n${admins.map(p => `• @${String(p.id || '').split('@')[0]}`).join('\n')}`, mentions: admins.map(p => p.id).filter(Boolean) }, { quoted: msg });
  }
  if (command === 'regras') return reply(`📜 *REGRAS DO GRUPO*\n\n${config.rules || 'As regras ainda não foram configuradas.'}`);
  if (command === 'link') {
    const code = await socket.groupInviteCode(groupId);
    return reply(`🔗 Link de convite do grupo:\nhttps://chat.whatsapp.com/${code}`);
  }
  if (command === 'revogarlink') {
    const code = await socket.groupRevokeInvite(groupId);
    return reply(`✅ Link anterior revogado. Novo convite:\nhttps://chat.whatsapp.com/${code}`);
  }
  if (command === 'nome') {
    const newName = args.join(' ').trim();
    if (!newName || newName.length > 100) return reply(`Uso: ${prefix}nome Novo nome do grupo (até 100 caracteres).`);
    await socket.groupUpdateSubject(groupId, newName);
    updateGroupConfig(groupId, { name: newName });
    return reply('✅ Nome do grupo atualizado.');
  }
  if (command === 'descricao') {
    const newDescription = args.join(' ').trim();
    if (!newDescription || newDescription.length > 2048) return reply(`Uso: ${prefix}descricao Nova descrição (até 2048 caracteres).`);
    await socket.groupUpdateDescription(groupId, newDescription);
    updateGroupConfig(groupId, { description: newDescription });
    return reply('✅ Descrição do grupo atualizada.');
  }
  if (command === 'regras-set') {
    const newRules = args.join(' ').trim();
    if (!newRules) return reply(`Uso: ${prefix}regras-set texto das regras`);
    updateGroupConfig(groupId, { rules: newRules.slice(0, 3000) });
    return reply('✅ Regras do grupo atualizadas.');
  }
  if (command === 'marcar') {
    const members = (metadata.participants || []).filter(p => !isAdminParticipant(p) && p.id).map(p => p.id);
    if (!members.length) return reply('Não há participantes comuns para marcar.');
    const text = args.join(' ').trim();
    const lines = members.map(jid => `• @${jid.split('@')[0]}`);
    return socket.sendMessage(groupId, { text: `${text ? `📢 ${text}\n\n` : '📢 *ATENÇÃO AO GRUPO*\n\n'}${lines.join('\n')}`, mentions: members }, { quoted: msg });
  }
  if (command === 'abrir' || command === 'fechar') {
    await socket.groupSettingUpdate(groupId, command === 'abrir' ? 'not_announcement' : 'announcement');
    logEvent('grupo', `Grupo ${command === 'abrir' ? 'aberto' : 'fechado'} por ${sender}`, 'info', { groupId });
    return reply(command === 'abrir' ? '✅ Grupo aberto. Todos podem enviar mensagens.' : '✅ Grupo fechado. Somente administradores podem enviar mensagens.');
  }
  if (command === 'ban' || command === 'kick' || command === 'promover' || command === 'rebaixar') {
    const target = resolveTarget(msg.message, args, metadata);
    if (!target) return reply(`Marque um participante ou responda à mensagem dele. Exemplo: ${prefix}${command} @membro`);
    const targetMember = findParticipant(metadata, target);
    if (!targetMember) return reply('Esse participante não foi encontrado no grupo.');
    if (matchesOwner(target, metadata)) return reply('🛡️ O proprietário GOUTY DEV está protegido contra essa ação.');
    const botMember = findParticipant(metadata, socket.user?.id || '');
    if (botMember && String(targetMember.id) === String(botMember.id)) return reply('Não posso executar essa ação contra minha própria conta.');
    if (targetMember.admin === 'superadmin') return reply('O criador do grupo não pode ser removido ou rebaixado por este bot.');
    if (command === 'promover' && isAdminParticipant(targetMember)) return reply('Esse participante já é administrador.');
    if (command === 'rebaixar' && !isAdminParticipant(targetMember)) return reply('Esse participante não é administrador.');
    if (isAdminParticipant(targetMember) && !matchesOwner(sender, metadata)) return reply('Por segurança, somente o proprietário GOUTY DEV pode alterar o cargo ou remover outro administrador.');
    const action = command === 'promover' ? 'promote' : command === 'rebaixar' ? 'demote' : 'remove';
    await socket.groupParticipantsUpdate(groupId, [targetMember.id], action);
    logEvent('administração', `${command} executado por ${sender} em ${targetMember.id}`, 'info', { groupId, participantId: targetMember.id });
    return reply(command === 'promover' ? '✅ Participante promovido a administrador.' : command === 'rebaixar' ? '✅ Administrador rebaixado.' : '✅ Participante removido do grupo.');
  }
  if (['antilink', 'anticonvite', 'antiflood', 'antirepeticao', 'antipalavra', 'antimedia', 'bemvindo', 'despedida'].includes(command)) {
    const map = { antilink: 'antiLink', anticonvite: 'antiInvite', antiflood: 'antiFlood', antirepeticao: 'antiRepeat', antipalavra: 'antiWords', antimedia: 'antiMedia', bemvindo: 'welcome', despedida: 'goodbye' };
    const value = (args[0] || '').toLowerCase();
    if (!['on', 'off', 'ativar', 'desativar'].includes(value)) return reply(`Uso: ${prefix}${command} on/off`);
    const enabled = ['on', 'ativar'].includes(value);
    updateGroupConfig(groupId, { features: { [map[command]]: enabled } });
    return reply(`✅ ${command} ${enabled ? 'ativado' : 'desativado'} neste grupo.`);
  }
  if (command === 'addpalavra' || command === 'delpalavra') {
    const word = args.join(' ').trim().toLowerCase();
    if (!word) return reply(`Uso: ${prefix}${command} palavra`);
    const words = [...new Set(config.blockedWords || [])];
    const next = command === 'addpalavra' ? [...words, word].slice(0, 200) : words.filter(item => item !== word);
    updateGroupConfig(groupId, { blockedWords: next });
    return reply(command === 'addpalavra' ? `✅ Palavra adicionada à lista: ${word}` : `✅ Palavra removida da lista: ${word}`);
  }
  if (command === 'advertir' || command === 'strikes' || command === 'zeraradv') {
    const target = resolveTarget(msg.message, args, metadata);
    if (!target) return reply(`Marque o participante. Exemplo: ${prefix}${command} @membro`);
    if (!findParticipant(metadata, target)) return reply('Participante não encontrado no grupo.');
    if (command === 'advertir') {
      const targetMember = findParticipant(metadata, target);
      if (matchesOwner(target, metadata) || isAdminParticipant(targetMember)) return reply('🛡️ Administradores e o proprietário GOUTY DEV não recebem advertências automáticas.');
      const reason = args.slice(1).join(' ') || 'Descumprimento das regras do grupo';
      const count = await warn(socket, groupId, target, reason, config, sender);
      return count;
    }
    if (command === 'zeraradv') {
      clearStrikes(groupId, target);
      return reply('✅ Advertências desse participante foram zeradas.');
    }
    const strikes = getStrikes(groupId, target);
    return reply(`📋 @${target.split('@')[0]} possui ${strikes.length} advertência(s).\n${strikes.map((s, i) => `${i + 1}. ${new Date(s.at).toLocaleString('pt-BR')} — ${s.reason}`).join('\n') || 'Sem registros.'}`);
  }
  return null;
}

export async function handleGroupMessage(socket, msg) {
  const groupId = msg.key?.remoteJid || '';
  if (!groupId.endsWith('@g.us') || msg.key?.fromMe) return;
  const db = getStore();
  const config = getGroupConfig(groupId);
  const sender = msg.key?.participant || msg.participant || '';
  if (!sender) return;
  let metadata;
  try { metadata = await socket.groupMetadata(groupId); }
  catch (error) { logEvent('grupo', `Falha ao consultar metadados: ${error.message}`, 'warning', { groupId }); return; }

  const botAdmin = isBotAdmin(socket, metadata);
  if (!botAdmin && config.active) {
    updateGroupConfig(groupId, { active: false, botIsAdmin: false });
    config.active = false;
    logEvent('segurança', 'Gerenciamento pausado: o bot não é mais administrador deste grupo.', 'warning', { groupId });
  }

  const text = getMessageText(msg.message).trim();
  const prefix = db.settings.prefix || '!';
  if (text.startsWith(prefix)) {
    const parts = text.slice(prefix.length).trim().split(/\s+/);
    const command = String(parts.shift() || '').toLowerCase();
    if (!command) return;
    const allowedWhilePaused = ['ativarbot', 'desativarbot', 'statusbot', 'menu', 'ajuda', 'info', 'admins', 'regras'];
    if (!config.active && !allowedWhilePaused.includes(command)) return;
    try {
      const result = await runCommand(socket, msg, groupId, sender, metadata, config, command, parts);
      if (result === null) return;
      logEvent('comando', `${prefix}${command} usado por ${sender}`, 'info', { groupId, participantId: sender });
    } catch (error) {
      logEvent('comando', `Erro em ${command}: ${error.message}`, 'error', { groupId });
      await socket.sendMessage(groupId, { text: `❌ Não foi possível concluir o comando: ${error.message}` }, { quoted: msg }).catch(() => {});
    }
    return;
  }

  if (!config.active) return;
  const actorIsAdmin = isAuthorized(socket, metadata, sender);
  if (actorIsAdmin) return;
  const features = config.features || {};
  const type = messageType(msg.message);
  const messageKey = `${groupId}:${sender}`;
  const now = Date.now();

  if (features.antiMedia && type) {
    await deleteMessage(socket, groupId, msg.key);
    await warn(socket, groupId, sender, `Envio de ${type} não permitido`, config);
    return;
  }

  if (features.antiWords && text) {
    const normalized = text.toLocaleLowerCase('pt-BR');
    const found = (config.blockedWords || []).find(word => word && normalized.includes(String(word).toLocaleLowerCase('pt-BR')));
    if (found) {
      await deleteMessage(socket, groupId, msg.key);
      await warn(socket, groupId, sender, `Palavra bloqueada: ${found}`, config);
      return;
    }
  }

  if (text && (features.antiLink || features.antiInvite)) {
    const links = text.match(/(?:https?:\/\/|www\.)[^\s]+|chat\.whatsapp\.com\/[A-Za-z0-9]+/gi) || [];
    const allowed = new Set([...(config.allowedLinks || []), ...(config.allowedDomains || [])].map(item => String(item).toLowerCase()));
    const offending = links.find(link => {
      const clean = link.replace(/[),.!?]+$/, '').toLowerCase();
      if (features.antiInvite && clean.includes('chat.whatsapp.com/')) return true;
      if (!features.antiLink) return false;
      let host = clean;
      try { host = new URL(clean.startsWith('www.') ? `https://${clean}` : clean).hostname.replace(/^www\./, ''); } catch {}
      return ![...allowed].some(item => {
        const normalized = item.replace(/^https?:\/\//, '').replace(/^www\./, '').split('/')[0];
        return normalized && (host === normalized || host.endsWith(`.${normalized}`));
      });
    });
    if (offending) {
      await deleteMessage(socket, groupId, msg.key);
      await warn(socket, groupId, sender, 'Envio de link não permitido', config);
      return;
    }
  }

  if (features.antiRepeat && text) {
    const normalized = text.toLowerCase().replace(/\s+/g, ' ').trim();
    const previous = repeatedMap.get(messageKey);
    if (previous && previous.text === normalized && now - previous.at < 60_000) {
      await deleteMessage(socket, groupId, msg.key);
      await warn(socket, groupId, sender, 'Mensagem repetida', config);
      return;
    }
    repeatedMap.set(messageKey, { text: normalized, at: now });
  }

  if (features.antiFlood) {
    const windowMs = Math.max(3, Number(config.floodWindowSeconds || 8)) * 1000;
    const times = (floodMap.get(messageKey) || []).filter(ts => now - ts < windowMs);
    times.push(now);
    floodMap.set(messageKey, times);
    if (times.length > Math.max(2, Number(config.maxMessages || 6))) {
      await deleteMessage(socket, groupId, msg.key);
      await warn(socket, groupId, sender, 'Excesso de mensagens em pouco tempo (flood)', config);
      floodMap.set(messageKey, []);
    }
  }
}

export async function handleGroupParticipantsUpdate(socket, event) {
  const groupId = event?.id || '';
  if (!groupId.endsWith('@g.us')) return;
  const botId = String(socket.user?.id || '');
  const botPhone = jidPhone(botId);
  const changed = (event.participants || []).map(p => typeof p === 'string' ? p : p.id || '').filter(Boolean);
  const botAffected = changed.some(id => id === botId || (botPhone && jidPhone(id) === botPhone));
  if (botAffected && ['remove', 'demote'].includes(event.action)) {
    updateGroupConfig(groupId, { active: false });
    logEvent('segurança', 'Gerenciamento pausado automaticamente: o bot deixou de ser administrador do grupo.', 'warning', { groupId });
  }
  const config = getGroupConfig(groupId);
  if (!config.active) return;
  for (const participant of event.participants || []) {
    const jid = typeof participant === 'string' ? participant : participant.id;
    if (!jid) continue;
    const display = jid.split('@')[0];
    try {
      if (event.action === 'add' && config.features.welcome) {
        const text = String(config.welcomeText || 'Seja bem-vindo(a), @membro!').replaceAll('@membro', `@${display}`);
        await socket.sendMessage(groupId, { text, mentions: [jid] });
      }
      if (event.action === 'remove' && config.features.goodbye) {
        const text = String(config.goodbyeText || 'Até mais, @membro!').replaceAll('@membro', `@${display}`);
        await socket.sendMessage(groupId, { text, mentions: [jid] });
      }
    } catch (error) {
      logEvent('grupo', `Falha ao enviar mensagem automática: ${error.message}`, 'warning', { groupId });
    }
  }
}

export async function performGroupAction(socket, groupId, action, payload = {}) {
  if (!socket) throw new Error('WhatsApp não está conectado.');
  const metadata = await socket.groupMetadata(groupId);
  if (action === 'warn' || action === 'clearStrikes') {
    const target = resolveTarget({ message: {} }, [payload.target || ''], metadata);
    if (!target) throw new Error('Participante não encontrado.');
    const member = findParticipant(metadata, target);
    if (!member) throw new Error('Participante não encontrado no grupo.');
    if (matchesOwner(target, metadata) || isAdminParticipant(member)) throw new Error('Não é permitido aplicar advertência ou limpar ocorrências de um administrador.');
    if (action === 'warn') {
      const reason = String(payload.reason || 'Advertência aplicada pelo painel').slice(0, 250);
      const count = await warn(socket, groupId, target, reason, getGroupConfig(groupId));
      logEvent('advertência', `Advertência aplicada pelo painel em ${target}: ${reason}`, 'warning', { groupId, participantId: target });
      return { ok: true, strikes: count };
    }
    clearStrikes(groupId, target);
    logEvent('advertência', `Advertências removidas pelo painel para ${target}`, 'info', { groupId, participantId: target });
    return { ok: true };
  }
  if (!isBotAdmin(socket, metadata) && ['kick', 'promote', 'demote', 'open', 'close', 'revokeInvite', 'rename', 'description'].includes(action)) {
    throw new Error('O bot precisa ser administrador desse grupo para executar essa ação.');
  }
  if (action === 'kick' || action === 'promote' || action === 'demote') {
    const target = resolveTarget({ message: {} }, [payload.target || ''], metadata);
    if (!target) throw new Error('Participante não encontrado. Informe o telefone ou JID de um membro.');
    if (matchesOwner(target, metadata)) throw new Error('O proprietário GOUTY DEV está protegido.');
    const member = findParticipant(metadata, target);
    if (!member) throw new Error('Participante não encontrado no grupo.');
    const botMember = findParticipant(metadata, socket.user?.id || '');
    if (botMember && String(member.id) === String(botMember.id)) throw new Error('O bot não pode executar uma ação contra a própria conta.');
    if (member.admin === 'superadmin') throw new Error('O criador do grupo não pode ser removido ou rebaixado pelo bot.');
    if (action === 'promote' && isAdminParticipant(member)) throw new Error('Este participante já é administrador.');
    if (action === 'demote' && !isAdminParticipant(member)) throw new Error('Este participante não é administrador.');
    await socket.groupParticipantsUpdate(groupId, [member.id], action === 'kick' ? 'remove' : action);
    logEvent('painel', `${action} executado em ${member.id}`, 'info', { groupId, participantId: member.id });
    return { ok: true, target: member.id };
  }
  if (action === 'open' || action === 'close') {
    await socket.groupSettingUpdate(groupId, action === 'open' ? 'not_announcement' : 'announcement');
    logEvent('painel', `Grupo ${action === 'open' ? 'aberto' : 'fechado'} pelo painel`, 'info', { groupId });
    return { ok: true };
  }
  if (action === 'revokeInvite') {
    const code = await socket.groupRevokeInvite(groupId);
    logEvent('painel', 'Link de convite do grupo renovado', 'warning', { groupId });
    return { ok: true, inviteCode: code };
  }
  if (action === 'getInvite') {
    const code = await socket.groupInviteCode(groupId);
    return { ok: true, inviteUrl: `https://chat.whatsapp.com/${code}` };
  }
  if (action === 'rename') {
    const name = String(payload.value || '').trim();
    if (!name || name.length > 100) throw new Error('Nome do grupo deve ter de 1 a 100 caracteres.');
    await socket.groupUpdateSubject(groupId, name);
    updateGroupConfig(groupId, { name });
    logEvent('painel', `Nome do grupo alterado para ${name}`, 'info', { groupId });
    return { ok: true };
  }
  if (action === 'description') {
    const description = String(payload.value || '').trim();
    if (description.length > 2048) throw new Error('A descrição pode ter no máximo 2048 caracteres.');
    await socket.groupUpdateDescription(groupId, description);
    updateGroupConfig(groupId, { description });
    logEvent('painel', 'Descrição do grupo atualizada.', 'info', { groupId });
    return { ok: true };
  }
  if (action === 'sendRules') {
    const cfg = getGroupConfig(groupId);
    await socket.sendMessage(groupId, { text: `📜 *REGRAS DO GRUPO*\n\n${cfg.rules || 'Regras não configuradas.'}` });
    return { ok: true };
  }
  throw new Error('Ação de grupo desconhecida.');
}

export { isAdminParticipant, findParticipant, matchesOwner, isBotAdmin };
