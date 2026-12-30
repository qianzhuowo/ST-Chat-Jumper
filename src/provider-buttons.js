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
