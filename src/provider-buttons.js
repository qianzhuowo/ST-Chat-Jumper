// Toolbar settings store string ids; radial cells already store {type, id}.
export function isProviderButton(key) {
  return typeof key === 'string' && /^(external|qr|script):.+$/.test(key) && key.length <= 1033;
}
export function providerRef(key) {
  const colon = key.indexOf(':');
  return { type: key.slice(0, colon), id: key.slice(colon + 1) };
}
export function buttonGlyph(action) {
  const icon = document.createElement('i');
  icon.className = typeof action?.icon === 'string' && /^(?:fa-(?:solid|regular|brands) )?fa-[a-z0-9-]+$/.test(action.icon)
    ? (action.icon.includes(' ') ? action.icon : 'fa-solid ' + action.icon)
    : action ? 'fa-solid fa-bolt' : 'fa-solid fa-circle-question';
  return icon;
}

// Both hosts expose the set model and accept a numeric QR id. Labels are not unique.
export function listQuickReplies() {
  const api = globalThis.quickReplyApi;
  if (!api?.listSets || !api.getSetByName || !api.executeQuickReply) return [];
  const result = [];
  for (const name of api.listSets()) {
    for (const qr of api.getSetByName(name)?.qrList ?? []) {
      const id = JSON.stringify([name, qr.id]);
      if (qr.isHidden || !Number.isSafeInteger(qr.id) || id.length > 1024) continue;
      const number = qr.id;
      result.push({ type: 'qr', id, label: 'QR · ' + name + ' / ' + (qr.label || qr.title || '未命名') + ' #' + number,
        icon: qr.icon || 'fa-comment', execute: () => api.executeQuickReply(name, number) });
    }
  }
  return result;
}
