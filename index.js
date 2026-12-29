/* ST Chat Jumper — native ESM bootstrap. See docs/modules.md for extension points. */
import * as core from '../../../../script.js';
const { messageFormatting: coreMessageFormatting, messageEdit } = core;
import { SWIPE_DIRECTION } from '../../../constants.js';
import { createApplication } from './src/application.js';

createApplication({
  coreMessageFormatting,
  messageEdit,
  isGenerating: core.isGenerating,
  SWIPE_DIRECTION,
}).start();
