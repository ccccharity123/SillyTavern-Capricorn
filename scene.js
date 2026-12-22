import { withoutDirectorNotes } from './context-clean.js';
import { stripTheater } from './legacy-content.js?v=4.8.1';
import { lastItem } from './compat.js';
// Use a bounded slice of visible story text. Scene hints never become archive facts.
const clean = (value, isUser) => stripTheater(isUser ? value : withoutDirectorNotes(String(value ?? '')))
  .replace(/<(summary|table|bgm|摩羯纪要|摩羯留痕|状态栏|题材|thinking|think|analysis|reasoning|额外思考)(?:\s[^>]*)?>[\s\S]*?<\/\1\s*>/gi, '')
  .trim();
const normalize = text => text.normalize('NFKC').toLowerCase();
const tail = (text, length) => Array.from(text).slice(-length).join('');
const cue = /^(?:嗯+|哦+|好(?:了|的|吧)?|是吗|继续|那后来呢|后来呢?|然后呢?|那?[他她它](?:们)?呢)$/u;

export function sceneQuery(chat, docs) {
  const recent = [];
  for (let i = chat.length - 1; i >= 0 && recent.length < 4; i--) {
    const message = chat[i];
    if (message.is_system || message.is_hidden) continue;
    const text = clean(message.mes ?? message.message, message.is_user);
    if (text) recent.unshift({ text, user: !!message.is_user });
  }
  const latest = lastItem(recent);
  const user = latest?.user ? latest.text : '';
  const short = !!user && user.length <= 64 && Array.from(user).length <= 32;
  const context = tail((latest?.user ? recent.slice(0, -1) : recent).map(item => tail(item.text, 480)).join('\n'), short ? 480 : 240);
  const normalizedUser = normalize(user);
  const normalizedContext = normalize(context);
  const mentioned = value => normalizedUser.includes(value) || normalizedContext.includes(value);

  const names = new Set();
  const aliases = new Map();
  const canonical = new Map();
  for (const doc of docs) {
    for (const name of doc.names || []) {
      const key = normalize(name);
      if (name.length >= 2 && name.length <= 40 && mentioned(key)) names.add(key);
    }
    if (!doc.actor) continue;
    const name = normalize(String(doc.actor.name ?? '').trim());
    if (!name) continue;
    const identity=doc.actor.id??doc.id??doc;
    if(!canonical.has(name))canonical.set(name,new Set());
    canonical.get(name).add(identity);
    for (const alias of (doc.actor.aliases || [])) {
      const key = normalize(String(alias).trim());
      if (key.length < 2 || key.length > 40 || key === name || !mentioned(key)) continue;
      if (!aliases.has(key)) aliases.set(key, new Map());
      aliases.get(key).set(identity,name);
    }
  }
  const actorTokens=new Set([...canonical.keys(),...aliases.keys()].filter(key=>names.has(key)));
  // Apply word boundaries and longest overlapping actor labels. A Latin
  // nickname "Ann" must not activate inside "Anna".
  function matchingNames(text){
    const hits=[];
    const positions=(key,visit)=>{
      let at=text.indexOf(key),n=0;
      while(at>=0&&n++<12){
        const end=at+key.length;
        if(!(/^[a-z0-9]/u.test(key)&&/[a-z0-9]/u.test(text[at-1]||''))&&
           !(/[a-z0-9]$/u.test(key)&&/[a-z0-9]/u.test(text[end]||'')))visit(at,end);
        at=text.indexOf(key,at+1);
      }
    };
    for(const key of actorTokens)positions(key,(start,end)=>hits.push({key,start,end}));
    hits.sort((a,b)=>b.key.length-a.key.length||b.start-a.start);
    const selected=[];
    for(const hit of hits)if(!selected.some(h=>h.start<hit.end&&hit.start<h.end))selected.push(hit);
    const result=new Set(selected.map(h=>h.key));
    for(const key of names)if(!actorTokens.has(key))positions(key,()=>result.add(key));
    return [...result];
  }
  const explicit=matchingNames(normalizedUser);
  const ambiguousNames=explicit.filter(key=>{
    if(canonical.has(key))return canonical.get(key).size>1;
    const mapped=aliases.get(key);
    return mapped?.size>1||mapped?.size===1&&canonical.get([...mapped.values()][0])?.size>1;
  });
  const active = short && explicit.length === 0
    ? matchingNames(normalizedContext)
      .map(name => [name, normalizedContext.lastIndexOf(name)])
      .filter(([, index]) => index >= 0)
      .sort((a, b) => b[1] - a[1] || b[0].length - a[0].length)
      .slice(0, 3).map(([name]) => name)
    : [];
  const hints = explicit.length ? explicit : active;
  const officialNames = candidates => [...new Set(candidates.flatMap(alias => {
    const mapped = aliases.get(alias);
    const target=mapped?.size===1?[...mapped.values()][0]:null;
    return !canonical.has(alias)&&target&&canonical.get(target)?.size===1?[target]:[];
  }))].slice(0, 3);
  const named = officialNames(explicit).filter(name => name && !normalizedUser.includes(name));
  const primary = [tail(latest?.text || '', 1200), ...named].filter(Boolean).join('\n');
  const normalizedPrimary = normalize(primary);
  const expansionNames = [...new Set([...hints, ...officialNames(hints)])]
    .filter(name => !normalizedPrimary.includes(name));
  const expanded = [primary, ...expansionNames, context].filter(Boolean).join('\n');
  const aliasOnly = normalizedUser.replace(/[\s\p{P}\p{S}]+$/gu, '').replace(/[呢吗吧呀啊么]$/u, '');
  return {
    query: expanded, primary, expanded, context, hints, short, user,
    directNames: short ? officialNames([aliasOnly]) : [],
    nameOnly: short && explicit.includes(aliasOnly),
    ambiguousNameOnly: short && ambiguousNames.includes(aliasOnly),
    cue: short && cue.test(normalizedUser.replace(/[\s\p{P}\p{S}]/gu, '')),
  };
}
