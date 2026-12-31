const test = require('node:test');
const assert = require('node:assert/strict');
const { ready, createHarness } = require('./module-harness.cjs');

test('reading legacy favorites does not migrate host metadata before an explicit edit', async () => {
    await ready;
    let saves = 0;
    const chatMetadata = { stcjFavorites: '[0]' };
    const ctx = { chatMetadata, chatId: 'test', chat: [{ mes: 'legacy' }], saveMetadata: () => ++saves };
    const api = createHarness({ window: { SillyTavern: { getContext: () => ctx } }, getCurrentChatId: () => ctx.chatId, getHostContext: () => ctx });
    api.refreshFavoritesFromMetadata();
    const [{ item }] = api.buildFavoriteDetailEntries();
    assert.equal(chatMetadata.stcjFavorites, '[0]');
    assert.equal(saves, 0);
    assert.equal(await api.updateFavoriteNoteById(item.id, 'edited'), true);
    assert.equal(chatMetadata.stcjFavorites[0].note, 'edited');
    assert.equal(saves, 1);
});

async function setup() {
    await ready;
    const chat = ['first', 'second'].map((mes, i) => ({ name: 'Alice', send_date: String(i + 1), mes }));
    const visited = [];
    const api = createHarness({
        window: { SillyTavern: { getContext: () => ({ chat, chatId: 'favorites' }) } },
        getMessageElement: () => ({}),
        jumpToMessage: id => { visited.push(id); return true; },
        scheduleNavigationRender() {}, toastWarn() {},
    });
    const item = Object.freeze(api.buildFavoriteItemFromMessage(1, chat[1]));
    api.state.favorites.favoriteItems = [item];
    return { api, chat, visited, item };
}

test('listing and jumping use the relocated floor without repairing the saved bookmark', async () => {
    const { api, chat, visited, item } = await setup();
    assert.equal(api.resolveFavoriteTarget(item).status, 'exact');
    chat.shift();
    const [{ resolution }] = api.buildFavoriteDetailEntries();
    assert.equal(resolution.status, 'fallback');
    assert.equal(api.getFavoriteStatusLabel(resolution.status), '已重定位');
    assert.equal(await api.jumpToFavoriteItem(item), true);
    assert.deepEqual(visited, [0]);
    assert.equal(item.messageId, 1);
    chat[0].mes = 'different'; // same-length chat, stale index
    assert.equal(api.resolveFavoriteTarget(item).status, 'missing');
    assert.equal(await api.jumpToFavoriteItem(item), false);
    assert.deepEqual(visited, [0]);
});

test('edited content still allows a floor jump but is not a confirmed relocation', async () => {
    const { api, chat, visited, item } = await setup();
    chat[1].mes = 'edited';
    const result = api.resolveFavoriteTarget(item);
    assert.equal(result.status, 'changed');
    assert.equal(api.getFavoriteResolvedSnapshot(item, result).text, 'second');
    await api.jumpToFavoriteItem(item);
    assert.deepEqual(visited, [1]);
    chat[1].tt_swipe_cold = true;
    assert.equal(api.resolveFavoriteTarget(item).status, 'pending');
    await api.jumpToFavoriteItem(item);
    assert.deepEqual(visited, [1, 1]);
});

test('a moved swipe is marked while preserving the original swipe index', async () => {
    const { api, chat, item } = await setup();
    const bookmark = Object.freeze({ ...item, swipeIndex: 0 });
    Object.assign(chat[1], { mes: 'new', swipes: ['new', 'second'], swipe_id: 0 });
    const result = api.resolveFavoriteTarget(bookmark);
    assert.equal(result.status, 'fallback');
    assert.equal(api.getFavoriteResolvedSwipeIndex(bookmark, result), 1);
});
