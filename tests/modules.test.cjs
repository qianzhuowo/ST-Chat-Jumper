const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { ready, createHarness } = require('./module-harness.cjs');
let createApplication, createState;
test.before(async () => {
    await ready;
    ({ createApplication } = await import('../src/application.js'));
    ({ createState } = await import('../src/state.js'));
});

function environment() {
    const storage = new Map();
    globalThis.localStorage = { getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value) };
    globalThis.window = {};
    globalThis.document = { getElementById: () => null };
    return storage;
}
const hostImports = { coreMessageFormatting: text => text, messageEdit() {}, SWIPE_DIRECTION: { LEFT: 'left', RIGHT: 'right' } };

test('the complete native ESM graph links and creates isolated applications', () => {
    environment();
    const first = createApplication(hostImports);
    const second = createApplication(hostImports);
    assert.equal(typeof first.start, 'function');
    assert.equal(Object.isFrozen(first.services), true);
    assert.ok(Object.keys(first.services).length > 250);
    first.state.favorites.favoriteItems.push({ id: 'only-first' });
    first.state.favorites.pendingFavoriteSnapshots.set('chat', {});
    first.state.navigation.visibleMessageIds.add(1);
    assert.equal(second.state.favorites.favoriteItems.length, 0);
    assert.equal(second.state.favorites.pendingFavoriteSnapshots.size, 0);
    assert.equal(second.state.navigation.visibleMessageIds.size, 0);
    assert.notEqual(first.services.ensureFavoritesPreviewMessageListener, second.services.ensureFavoritesPreviewMessageListener);
});

test('feature dependency contracts and state paths match production references', async () => {
    const directory = path.join(__dirname, '..', 'src');
    const state = createState();
    for (const filename of fs.readdirSync(directory).filter(name => name.endsWith('.js'))) {
        const source = fs.readFileSync(path.join(directory, filename), 'utf8');
        for (const [, branch, field] of source.matchAll(/\bstate\.(\w+)\.(\w+)/g)) {
            assert.ok(branch in state && field in state[branch], `${filename}: unknown state ${branch}.${field}`);
        }
        if (!source.includes('export function createFeature')) continue;
        const feature = await import(`../src/${filename}`);
        const actual = [...new Set([...source.matchAll(/\bdependencies\.(\w+)/g)].map(match => match[1]))].sort();
        assert.deepEqual([...feature.requiredServices].sort(), actual, filename);
        assert.ok(source.split('\n').length < 850, `${filename}: feature grew beyond its boundary`);
    }
});

test('single toolbar settings migrate into the first device layout', () => {
    const storage = environment();
    storage.set('st_chat_jumper_settings_v1', JSON.stringify({ orientation: 'horizontal', scale: 99, x: 12, collapsed: true }));
    const app = createApplication(hostImports);
    assert.equal(app.state.layout.settings.bars[0].orientation, 'horizontal');
    assert.equal(app.state.layout.settings.scale, 1.5);
    assert.equal(app.state.layout.settings.bars[0].x, 12);
    app.services.saveSettings();
    const saved = JSON.parse(storage.get('st_chat_jumper_settings_v1'));
    assert.equal(saved.bars[0].collapsed, true);
    assert.equal(saved.bars[0].orientation, 'horizontal');
    assert.equal(saved.favPanelCustom, false);
});

test('the floor outline left/right side migrates to its free position', () => {
    const storage = environment();
    storage.set('st_chat_jumper_settings_v1', JSON.stringify({ outlineSide: 'right', outlineW: 50, outlineH: 480.4 }));
    const { settings } = createApplication(hostImports).state.layout;
    assert.equal('outlineSide' in settings, false);
    assert.equal(settings.outlineRx, 1);
    assert.equal(settings.outlineRy, null);
    assert.equal(settings.outlineW, 220);
    assert.equal(settings.outlineH, 480);
});

test('theme and quick entry choices are validated against their option lists', () => {
    environment();
    const host = { extensionSettings: { 'ST-Chat-Jumper': { toolbarTheme: 'neon', toolbarEntryPlacement: 'qrButtons' } } };
    window.SillyTavern = { getContext: () => host };
    const app = createApplication(hostImports);
    assert.equal(app.services.getToolbarTheme(), 'dark');
    assert.equal(app.services.getOutlineTheme(), 'dark');
    assert.equal(app.services.getToolbarEntryPlacement(), 'qrButtons');
    app.services.saveOutlineTheme('light');
    app.services.saveToolbarEntryPlacement('nowhere');
    assert.equal(app.services.getOutlineTheme(), 'light');
    assert.equal(app.services.getToolbarEntryPlacement(), 'qrButtons');
});

test('extension settings preserve stored button order, drop duplicates and merge new buttons', () => {
    environment();
    const host = { extensionSettings: { 'ST-Chat-Jumper': { buttons: [{ id: 'next', enabled: false, order: 0 }, { id: 'next' }, { id: 'removed' }] } } };
    window.SillyTavern = { getContext: () => host };
    const app = createApplication(hostImports);
    const buttons = app.services.getButtonSettings();
    assert.equal(buttons[0].id, 'next');
    assert.equal(buttons[0].enabled, false);
    assert.equal(new Set(buttons.map(button => button.id)).size, buttons.length);
    assert.equal(buttons.some(button => button.id === 'removed'), false);
    assert.equal(buttons.some(button => button.id === 'quickEdit'), true);
});

test('actual range parser enforces boundaries and configured context', () => {
    const context = createHarness({ getRangeContext: () => 3 });
    assert.deepEqual(context.parseRangeInput(' 5 ', 10), { start: 2, end: 8, jumpTo: 5 });
    assert.deepEqual(context.parseRangeInput('0-10', 10), { start: 0, end: 10 });
    for (const input of ['-1', '11', '6-2', '0-11', 'foo']) assert.equal(context.parseRangeInput(input, 10), null);
});

test('destroy during APP_READY wait removes readiness listener and cancels late UI creation', async () => {
    const listeners = new Set();
    const host = { eventTypes: { APP_READY: 'ready' }, eventSource: { on: (_, callback) => listeners.add(callback), removeListener: (_, callback) => listeners.delete(callback) } };
    let builds = 0;
    const context = createHarness({ window: { SillyTavern: { getContext: () => host } }, buildUI: () => builds++ });
    const instance = context.start();
    assert.equal(listeners.size, 1);
    instance.destroy();
    instance.destroy();
    await Promise.resolve();
    await Promise.resolve();
    assert.equal(listeners.size, 0);
    assert.equal(context.state.lifecycle.cancelReadyWait, null);
    assert.equal(builds, 0);
});

test('reload destroys the old instance and teardown releases listeners, observers and host styles once', async () => {
    const calls = [];
    const context = createHarness({
        window: {
            SillyTavern: { getContext: () => ({ eventSource: {} }) },
            removeEventListener: type => calls.push(`remove:${type}`),
            __ST_CHAT_JUMPER_INSTANCE__: { destroy: () => calls.push('previous') },
        },
        document: { body: { classList: { remove: () => calls.push('pin-class') } }, getElementById: id => id === 'chat' ? {} : null, querySelectorAll: () => [] },
        buildUI() {}, clearQuickEditState: () => calls.push('editor'), detachPinPickListeners() {},
        closeFavoritesManager() {}, flushAllPendingFavoriteSnapshots: () => calls.push('flush'),
        resetMessageVisibilityObservers: () => calls.push('visibility'), restoreHostStyles: () => calls.push('styles'),
    });
    const instance = context.start();
    await Promise.resolve();
    context.state.lifecycle.detachChatListeners = () => calls.push('chat-events');
    context.state.lifecycle.detachOutsideClose = () => calls.push('outside');
    context.state.lifecycle.settingsMountObserver = { disconnect: () => calls.push('settings-observer') };
    context.installCleanup({ remove: () => calls.push('root') }, () => {}, () => calls.push('message-events'));
    instance.destroy();
    instance.destroy();
    for (const name of ['previous', 'remove:resize', 'editor', 'flush', 'visibility', 'styles', 'chat-events', 'message-events', 'outside', 'settings-observer', 'root']) {
        assert.equal(calls.filter(value => value === name).length, 1, name);
    }
    assert.equal(window.__ST_CHAT_JUMPER_INSTANCE__, null);
    assert.equal(window.stcjCleanup, undefined);
});

test('host style ownership restores preexisting CSS rather than removing host styling', () => {
    const context = createHarness();
    const values = new Map([['overscroll-behavior', 'auto']]);
    const element = { style: { getPropertyValue: name => values.get(name) || '', setProperty: (name, value) => values.set(name, value), removeProperty: name => values.delete(name) } };
    context.writeHostStyle(element, 'overscroll-behavior', 'contain');
    context.writeHostStyle(element, 'color', 'red');
    context.restoreHostStyles();
    assert.equal(values.get('overscroll-behavior'), 'auto');
    assert.equal(values.has('color'), false);
    assert.equal(context.state.host.hostStyleWrites.size, 0);
});

test('toolbar choices are independent; hiding a bar keeps its local position and button layout', () => {
    const storage = environment();
    const host = { extensionSettings: { 'ST-Chat-Jumper': { buttons: [{ id: 'quickEdit', enabled: false }] } } };
    window.SillyTavern = { getContext: () => host };
    const { services: api, state } = createApplication(hostImports);
    assert.equal(api.getToolbarCount(), 1);
    assert.ok(state.layout.settings.bars.every(b => !b.dragHandle));
    api.setToolbarCount(4);
    assert.equal(api.getToolbarCount(), 3);
    const buttons = api.getButtonSettings(2);
    buttons.find(b => b.id === 'openRadial').enabled = true;
    api.saveButtonSettings(buttons, 2);
    api.updateToolbar(2, { orientation: 'horizontal', dragHandle: true });
    state.layout.settings.bars[2].rx = 0.65;
    api.setToolbarCount(1);
    const next = createApplication(hostImports);
    assert.equal(next.services.getToolbarCount(), 1);
    next.services.setToolbarCount(3);
    const [first, second, third] = next.state.layout.settings.bars;
    assert.equal(first.rx, null);
    assert.equal(second.dragHandle, false);
    assert.equal(third.rx, 0.65);
    assert.equal(third.dragHandle, true);
    assert.equal(third.orientation, 'horizontal');
    const enabled = (i, id) => next.services.getButtonSettings(i).find(b => b.id === id).enabled;
    assert.equal(enabled(0, 'quickEdit'), false);
    assert.equal(enabled(2, 'quickEdit'), true);
    assert.equal(enabled(0, 'openRadial'), false);
    assert.equal(enabled(2, 'openRadial'), true);
    assert.equal(JSON.parse(storage.get('st_chat_jumper_settings_v1')).toolbarCount, 3);
});
