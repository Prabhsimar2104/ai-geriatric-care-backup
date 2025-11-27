// backend/src/routes/fallDetectionRoutes.js
import express from 'express';
import { createRequire } from 'module';
const require = createRequire(import.meta.url);

// Load verifyFallToken from middleware and normalize exports (works with CJS or ESM)
let verifyFallToken = require('../middleware/verifyFallToken.js');
if (verifyFallToken && verifyFallToken.__esModule && verifyFallToken.default) {
  // CommonJS-to-ESM interop sometimes wraps in default
  verifyFallToken = verifyFallToken.default;
}
// If the module exports an object with a named property, prefer that
if (verifyFallToken && typeof verifyFallToken === 'object' && verifyFallToken.verifyFallToken) {
  verifyFallToken = verifyFallToken.verifyFallToken;
}

// If the middleware file exported named ESM exports, try dynamic import fallback
async function ensureVerifyMiddleware() {
  if (typeof verifyFallToken === 'function') return verifyFallToken;
  try {
    const mod = await import('../middleware/verifyFallToken.js');
    // mod might export default function or named export
    return mod.verifyFallToken ?? mod.default ?? mod;
  } catch (e) {
    // keep existing value (may be undefined)
    return verifyFallToken;
  }
}

// Controllers (ESM imports assumed)
import { detectFall, sendFallAlert } from '../controllers/fallDetectionController.js';

const router = express.Router();

// Wrap routes registration in an async IIFE so we can await middleware resolution
(async () => {
  const mw = await ensureVerifyMiddleware();

  // Fallback: if middleware still isn't a function, register routes without it (but log a warning)
  if (typeof mw !== 'function') {
    console.warn('verifyFallToken middleware not found or not a function. Registering routes without it.');
    router.post('/detect-fall', detectFall);
    router.post('/notify/fall-alert', sendFallAlert);
  } else {
    router.post('/detect-fall', detectFall);
    router.post('/notify/fall-alert', mw, sendFallAlert);
  }
})();

export default router;
