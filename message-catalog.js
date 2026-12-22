const floorBlock = 256;
const journalLimit = 256;
const maxJournalFloors = 512;
const reconciliationInterval = 120000;
const requiredEvents = ['CHAT_CHANGED', 'MESSAGE_RECEIVED', 'MESSAGE_EDITED', 'MESSAGE_DELETED', 'MESSAGE_SWIPED'];

function eventFloor(value) {
  const floor = value && typeof value === 'object' ? value.message_id ?? value.messageId : value;
  if (!((typeof floor === 'string' && /^\d+$/.test(floor)) || typeof floor === 'number')) return;
  const index = Number(floor);
  return Number.isSafeInteger(index) && index >= 0 ? index : undefined;
}

function nativeStamp(message) {
  return message && [message.mes ?? message.message, message.is_user, message.is_system, message.is_hidden, message.swipe_id];
}

function sameRow(a,b) {
  return a === b || !!a && !!b && a.message === b.message && a.is_hidden === b.is_hidden &&
    a.name === b.name && a.role === b.role && a.swipe_id === b.swipe_id;
}

function sameStamp(a, b) {
  return a === b || !!a && !!b && a.every((value, index) => value === b[index]);
}

export function createMessageCatalog({ context, scope, last, read, clock = Date.now }) {
  let subscribed, eventTypes, cleanup = [];
  let pages = new Map();
  let journal = [];
  let dirty = new Set();
  let needsFull = true, removed = false;
  let currentScope, confirmedScope, native, firstMessage, tailMessage, finalFloor = -1, lastCheck = -Infinity;
  let tail, penultimate, penultimateMessage, revision = 0, epoch = 0;
  let current;
  const metrics = { fullReads: 0, rangeReads: 0, floorsRequested: 0, rejectedReads: 0, unchangedReconciliations: 0 };

  function invalidate() {
    needsFull = true;
    epoch++;
  }

  function touch(floor) {
    dirty.add(floor);
    epoch++;
  }

  function unbind() {
    for (const detach of cleanup) detach();
    cleanup = [];
    subscribed = undefined;
    eventTypes = undefined;
  }

  function bind(host) {
    const events = host.eventSource;
    const types = host.eventTypes || host.event_types;
    if (events === subscribed && types === eventTypes) return;
    unbind();
    invalidate();
    if (!events?.on || !(events.off || events.removeListener) || !types || !requiredEvents.every(key => types[key])) return;
    subscribed = events;
    eventTypes = types;
    function on(key, callback) {
      if (!types[key]) return;
      events.on(types[key], callback);
      cleanup.push(() => (events.off || events.removeListener).call(events, types[key], callback));
    }
    on('CHAT_CHANGED', () => { confirmedScope = scope(); invalidate(); });
    on('MESSAGE_DELETED', () => { removed = true; epoch++; });
    for (const key of ['MESSAGE_RECEIVED', 'MESSAGE_EDITED', 'MESSAGE_SWIPED', 'MESSAGE_SWIPE_DELETED', 'MESSAGE_UPDATED', 'MESSAGE_SENT']) {
      on(key, value => {
        const floor = eventFloor(value);
        if (floor === undefined) invalidate();
        else touch(floor);
      });
    }
  }

  function lookup(blocks, floor) {
    return blocks.get(Math.floor(floor / floorBlock))?.[floor % floorBlock];
  }

  function* rows(blocks) {
    for (const block of [...blocks.keys()].sort((a, b) => a - b)) {
      for (const row of blocks.get(block)) if (row) yield row;
    }
  }

  function readRange(start, end, full, live) {
    if (full) metrics.fullReads++;
    else metrics.rangeReads++;
    if (end < start) return [];
    metrics.floorsRequested += end - start + 1;
    const list = read(start, end, full);
    const seen = new Set();
    if (!Array.isArray(list) || list.some(row => {
      const floor = row?.message_id;
      if (!Number.isSafeInteger(floor) || floor < start || floor > end || seen.has(floor) || typeof row.message !== 'string') return true;
      seen.add(floor);
      return false;
    })) {
      metrics.rejectedReads++;
      throw Error('聊天消息范围读取失败');
    }
    // The helper filters user/system messages; a missing known assistant is not a deletion.
    if (live) for (let floor = start; floor <= end; floor++) {
      const message = live[floor];
      if (message?.is_user === false && message.is_system !== true && !seen.has(floor)) {
        metrics.rejectedReads++;
        throw Error('聊天消息读取不完整，请重试');
      }
    }
    return list;
  }

  function snapshot({ reconcile = false, forceReconcile = false } = {}) {
    const host = context();
    bind(host);
    const id = scope();
    const max = last();
    if (!Number.isSafeInteger(max) || max < -1) throw Error('聊天尚未就绪');
    const live = host.chat;
    const aligned = Array.isArray(live) && live.length === max + 1;
    const trusted = !!subscribed && aligned;
    if (trusted && current?.trusted && currentScope !== id && native === live &&
        confirmedScope !== id && live[0] === firstMessage && live[max] === tailMessage) {
      throw Error('新聊天的消息尚未就绪，请重试');
    }
    let full = !trusted || needsFull || currentScope !== id || native !== live || forceReconcile || reconcile && clock() - lastCheck >= reconciliationInterval;
    if (removed || max < finalFloor) {
      const tailRemoved = max === finalFloor - 1 && live?.[max] === penultimateMessage && sameStamp(penultimate, nativeStamp(live?.[max]));
      full ||= !tailRemoved;
      if (tailRemoved) dirty.add(finalFloor);
    }
    if (!full && max === finalFloor && !sameStamp(tail, nativeStamp(live[max]))) dirty.add(max);

    const beforeEpoch = epoch;
    // A periodic reconciliation of the very same chat can preserve the row objects
    // and change journal if only a small number of floors actually changed.
    const compareFull = full && trusted && current?.trusted && currentScope === id &&
      native === live && !needsFull;
    const next = full && !compareFull ? new Map() : new Map(pages);
    const cloned = new Set(), patched = new Set();
    function put(floor, row) {
      const old = lookup(pages, floor);
      if ((!full || compareFull) && sameRow(old, row)) return;
      const block = Math.floor(floor / floorBlock);
      if (!cloned.has(block)) {
        next.set(block, next.has(block) ? next.get(block).slice() : []);
        cloned.add(block);
      }
      next.get(block)[floor % floorBlock] = row ? Object.freeze({ ...row }) : undefined;
      patched.add(floor);
    }

    try {
      if (full) {
        const list = readRange(0, max, true, aligned ? live : undefined);
        for (const row of list) put(row.message_id, row);
        if (compareFull) {
          const present = new Set(list.map(row => row.message_id));
          for (const row of rows(pages)) if (!present.has(row.message_id)) put(row.message_id, undefined);
        }
      } else {
        const fetched = new Set();
        if (max > finalFloor) {
          for (const row of readRange(finalFloor + 1, max, false, live)) put(row.message_id, row);
          for (const floor of dirty) if (floor > finalFloor && floor <= max) fetched.add(floor);
        }
        const floors = [...dirty].filter(floor => floor >= 0 && !fetched.has(floor)).sort((a,b)=>a-b);
        for (let i = 0; i < floors.length;) {
          const start = floors[i++];
          if (start > max) { put(start, undefined); continue; }
          let end = start;
          while (i < floors.length && floors[i] === end + 1 && floors[i] <= max && end - start < floorBlock - 1) end = floors[i++];
          const found = new Map(readRange(start, end, false, live).map(row => [row.message_id, row]));
          for (let floor = start; floor <= end; floor++) put(floor, found.get(floor));
        }
      }
      if (scope() !== id || epoch !== beforeEpoch || last() !== max || trusted && context().chat !== live) throw Error('读取期间剧情已更新，请重试');
    } catch (error) {
      const retry = !full && scope() === id && epoch === beforeEpoch && last() === max && (!trusted || context().chat === live);
      invalidate();
      if (retry) return snapshot();
      throw error;
    }

    if (full && !compareFull || patched.size) {
      for (const block of cloned) if (!next.get(block).some(Boolean)) next.delete(block);
      pages = next;
      revision++;
      journal = full && !compareFull || patched.size > maxJournalFloors ? [] :
        [...journal.slice(1 - journalLimit), { revision, floors: [...patched] }];
    } else if (compareFull) metrics.unchangedReconciliations++;
    if (full) lastCheck = clock();
    needsFull = removed = false;
    dirty.clear();
    currentScope = id;
    native = live;
    firstMessage = live?.[0];
    tailMessage = live?.[max];
    finalFloor = max;
    tail = nativeStamp(live?.[max]);
    penultimateMessage = live?.[max - 1];
    penultimate = nativeStamp(penultimateMessage);
    if (current?.revision === revision && current.last === max && current.epoch === epoch) return current;
    const blocks = pages;
    const log = journal;
    const capturedRevision = revision;
    let list;
    current = {
      scope: id, trusted, revision: capturedRevision, epoch, last: max,
      get: floor => lookup(blocks, floor), values: () => rows(blocks), messages: () => list ||= [...rows(blocks)],
      changesSince(prior) {
        if (prior === capturedRevision) return [];
        if (!Number.isInteger(prior) || !log.length || prior < log[0].revision - 1 || prior >= capturedRevision) return null;
        return new Set(log.filter(change => change.revision > prior).flatMap(change => change.floors));
      },
    };
    return current;
  }

  return {
    snapshot, invalidate, touch, version: () => `${scope()}:${epoch}:${revision}`,
    metrics: () => ({ ...metrics, revision, trusted: current?.trusted ?? false }),
    destroy() { unbind(); pages = new Map(); current = undefined; native = undefined; },
  };
}
