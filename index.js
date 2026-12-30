import { MAX_TOOLBARS } from './src/constants.js';
/* ST Chat Jumper — native ESM bootstrap. See docs/modules.md for extension points. */
import { messageFormatting as coreMessageFormatting, messageEdit } from '../../../../script.js';
import { SWIPE_DIRECTION } from '../../../constants.js';
import { watchQuickReplies } from './src/quick-replies.js';
import { createApplication } from './src/application.js';

const app = createApplication({ coreMessageFormatting, messageEdit, SWIPE_DIRECTION });
app.start();
app.services.publishButtonApi();
app.services.onIconLibraryChange(app.services.refreshButtonLayout);
if (Array.from({ length: MAX_TOOLBARS }, (_, i) => i).some(i => app.services.getButtonSettings(i).some(b => b.iconId?.startsWith('user:')))) void app.services.loadIconLibrary();
watchQuickReplies(app.services);
