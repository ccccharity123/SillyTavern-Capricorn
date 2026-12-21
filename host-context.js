export function getHostContext(host) {
  return host.SillyTavern?.getContext?.() ?? {};
}

const present = value => value != null && value !== '' && value !== false && value !== -1 && value !== '-1';

export function getRoleIdentity(context) {
  const group = context.groupId ?? context.group_id;
  if (present(group)) {
    const row = context.groups?.find?.(g => String(g.id) === String(group));
    const id = 'group:' + group;
    return { owner: id, id, name: row?.name || context.group?.name || '群聊', source: '群聊' };
  }
  const raw = context.characterId ?? context.character_id;
  if (raw === -1 || raw === '-1') return null;
  let index = present(raw) ? raw : undefined;
  const cards = context.characters || {};
  const indexed = index == null ? undefined : cards[index];
  // A populated card collection without the selected index is a transitional host state.
  if (index != null && Object.keys(cards).length && !indexed) return null;
  let card = indexed ?? context.character;
  const reported = String(context.name2 || '').trim();
  // Do not attach the old chat to a different known card during host updates.
  if (card?.name && reported && card.name !== reported &&
      Object.values(cards).some(row => row?.name === reported)) return null;
  const name = String(card?.name || context.name2 || '').trim();
  if (!card && index == null && (!name || ['{{char}}','SillyTavern','Assistant'].includes(name))) return null;
  let duplicate = false;
  if (name && (!card?.avatar || card.avatar === 'none')) {
    let match;
    for (const key in cards) {
      if (cards[key]?.name !== name) continue;
      if (match != null) { duplicate = true; break; }
      match = key;
    }
    if (index == null && duplicate) return null;
    if (index == null && match != null) {
      index = match;
      card = cards[match];
    }
  }
  const avatar = card?.avatar && card.avatar !== 'none' ? card.avatar : '';
  const key = avatar || (index ?? name);
  if (!present(key)) return null;
  return {
    owner: 'character:' + key,
    id: avatar ? 'avatar:' + avatar : 'name:' + name + (duplicate ? ':' + index : ''),
    name,
    legacy: index != null ? 'char:' + index : 'owner:character:' + name,
    source: avatar ? '角色卡文件' : index != null ? '角色序号' : '角色名',
  };
}

export function getChatIdentity(context, role = getRoleIdentity(context)) {
  const previousChatId = context.chatId ?? context.chatMetadata?.chat_id;
  const chatId = context.getCurrentChatId?.() || previousChatId || '';
  const characterId = context.characterId ?? context.character_id;
  const owner = role?.owner || '';
  return {
    scope: chatId && owner ? JSON.stringify([owner, String(chatId)]) : '',
    owner,
    chatId: String(chatId),
    legacyScope: previousChatId
      ? `${characterId ?? context.name2 ?? ''}::${previousChatId}`
      : '',
    legacyUiScope: previousChatId ? JSON.stringify([characterId, previousChatId]) : '',
  };
}
