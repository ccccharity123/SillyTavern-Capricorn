import { cost, tokenize } from './hybrid.js?v=4.8.10';
import { knowledgeFacets, knowledgeEvidence } from './weave.js?v=4.8.10';

export function viewpointName(value) {
  const name = typeof value === 'string' ? value.trim().normalize('NFKC') : '';
  return name.length <= 80 && !/[\p{Cc}\p{Cf}]/u.test(name) ? name : '';
}

export function speakingCharacter(context, type = 'normal') {
  const group = context.groupId ?? context.group_id;
  const character = context.characterId ?? context.character_id;
  if ((group != null && group !== '' && group !== false && group !== -1 && group !== '-1') || character == null || character === '' || character === false || character === -1 || character === '-1') return '';
  if (!['normal', 'continue', 'swipe', 'regenerate'].includes(type)) return '';
  const cardName=viewpointName(context.characters?.[character]?.name);
  if (context.characters && Object.keys(context.characters).length && !cardName) return '';
  if (cardName && !context.characters?.[character]?.avatar && Object.values(context.characters??{}).filter(card=>viewpointName(card?.name)===cardName).length>1) return '';
  const reported=viewpointName(context.name2);
  if(cardName&&reported&&cardName!==reported)return '';
  return cardName||reported;
}

export function speakerIdentity(context,type) {
  const name=speakingCharacter(context,type);
  if(!name)return null;
  const id=context.characterId??context.character_id;
  const avatar=context.characters?.[id]?.avatar;
  return {name, key:JSON.stringify([String(id),avatar||null,name])};
}

export function unambiguousViewpoint(ledger,actor) {
  if(!viewpointName(actor))return '';
  const key=actor.normalize('NFKC').toLowerCase();
  return (ledger.entities||[]).filter(row=>row.kind==='人物'&&row.title?.normalize('NFKC').toLowerCase()===key).length>1?'':actor;
}

function recallKnowledge(ledger, actor, query, budget) {
  const selected = [], evidence = [];
  if (typeof query !== 'string' || !query || budget <= 0) return { content: '', selected, evidence };
  const normalized = query.normalize('NFKC').toLowerCase();
  const words = [...new Set(tokenize(query))].filter(word => word.length > 1);
  const actorKey = actor.normalize('NFKC').toLowerCase();
  const candidates = [];
  for (const item of knowledgeFacets(ledger, actor)) {
    const facts = Object.entries(item.fields).filter(([key]) => key !== '角色')
      .map(([key, value]) => `${key}：${value}`).join('。');
    const topic = item.title.normalize('NFKC').toLowerCase();
    const explicit = topic.length >= 2 && topic !== `${actorKey}的认知` && normalized.includes(topic);
    const body = facts.normalize('NFKC').toLowerCase();
    const hits = words.filter(word => !actorKey.includes(word) && (body.includes(word) || (topic !== `${actorKey}的认知` && topic.includes(word)))).length;
    if (explicit || hits >= 2) candidates.push({ item, facts, rank: (explicit ? 10 : 0) + hits });
  }
  candidates.sort((a, b) => b.rank - a.rank);
  let content = '';
  const header = actor ? `【${actor}的角色视角】仅供该角色使用；人物看法或陈述不证明真假，不代表其他人物知晓。`
    : '【叙事公开事实】公开资料不表示每个角色已经知晓，不得据此擅自传播。';
  for (const { item, facts } of candidates) {
    const next = `${content || header}\n${item.title}｜${facts}`;
    if (cost(next) > budget) continue;
    content = next;
    selected.push(item.id);
    evidence.push(knowledgeEvidence(item));
  }
  return { content, selected:[...new Set(selected)], evidence };
}

export function recallViewpoint(ledger, actor, query, budget) {
  return unambiguousViewpoint(ledger,actor)?recallKnowledge(ledger,actor,query,budget):{content:'',selected:[],evidence:[]};
}

export function recallPublicKnowledge(ledger, query, budget) {
  return recallKnowledge(ledger,'',query,budget);
}
