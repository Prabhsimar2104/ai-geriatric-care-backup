// backend/src/controllers/fallDetectionController.js
import { spawn } from 'child_process';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const TEMP_DIR = path.join(__dirname, '../../temp_frames');
const PYTHON_SCRIPT = path.join(__dirname, '../../fall_detection_inference.py');

// Ensure temp directory exists
if (!fs.existsSync(TEMP_DIR)) {
  fs.mkdirSync(TEMP_DIR, { recursive: true });
}

/**
 * Helper: load a module that might be CommonJS or ESM
 * Returns the module namespace or default export if present.
 * Usage: const emailService = await loadModuleFlexible('../utils/emailService.js');
 */
async function loadModuleFlexible(relativePath) {
  // Ensure path starts with ./ or ../ for import()
  // We assume relativePath is like '../utils/emailService.js'
  const mod = await import(relativePath);
  // If module was CommonJS exported via module.exports, Node exposes it as the 'default'
  return mod.default ?? mod;
}

// Load emailService (supports both CJS and ESM modules)
const emailService = await loadModuleFlexible('../utils/emailService.js');

/**
 * Helper: choose a python command and args based on platform and env
 */
function buildPythonInvoker(scriptPath, framePath) {
  const envCmd = process.env.PYTHON_CMD;
  if (envCmd) {
    const envArgs = process.env.PYTHON_ARGS ? process.env.PYTHON_ARGS.split(' ') : [];
    return { cmd: envCmd, args: [...envArgs, scriptPath, framePath] };
  }

  if (process.platform === 'win32') {
    return { cmd: 'py', args: ['-3.11', scriptPath, framePath] };
  } else {
    return { cmd: 'python3', args: [scriptPath, framePath] };
  }
}

/**
 * detectFall
 */
export const detectFall = async (req, res) => {
  try {
    console.log('[DETECT] Received detect-fall request, body keys:', Object.keys(req.body || {}));
    const { frame, userId } = req.body;

    if (!frame) {
      return res.status(400).json({ error: 'Frame data required' });
    }

    // decode base64 image
    const base64Data = frame.replace(/^data:image\/\w+;base64,/, '');
    const buffer = Buffer.from(base64Data, 'base64');

    // save temp file
    const framePath = path.join(TEMP_DIR, `frame_${Date.now()}.jpg`);
    fs.writeFileSync(framePath, buffer);

    // determine python command & args
    const { cmd, args } = buildPythonInvoker(PYTHON_SCRIPT, framePath);
    const pythonProcess = spawn(cmd, args, { windowsHide: true });

    let output = '';
    let errorOutput = '';

    pythonProcess.stdout.on('data', (data) => {
      output += data.toString();
    });

    pythonProcess.stderr.on('data', (data) => {
      errorOutput += data.toString();
    });

    pythonProcess.on('close', (code) => {
      // cleanup
      try { if (fs.existsSync(framePath)) fs.unlinkSync(framePath); } catch (e) { console.warn('Could not delete temp file:', e); }

      if (code === 0) {
        try {
          const trimmed = output.trim();
          const firstBrace = trimmed.indexOf('{');
          const jsonStr = firstBrace >= 0 ? trimmed.slice(firstBrace) : trimmed;
          const result = JSON.parse(jsonStr);

          return res.json({
            fallDetected: result.fall_detected ?? false,
            confidence: result.confidence ?? 0,
            fallType: result.fall_type ?? null,
          });
        } catch (e) {
          console.error('JSON parse error:', e, 'Output:', output);
          return res.status(500).json({ error: 'Detection parse error', details: e.message });
        }
      } else {
        console.error(`Python script exited with code ${code}. stderr:`, errorOutput);
        return res.status(500).json({ error: 'Detection failed', details: errorOutput });
      }
    });
  } catch (err) {
    console.error('Detection error:', err);
    return res.status(500).json({ error: err.message });
  }
};

/**
 * sendFallAlert
 */
export const sendFallAlert = async (req, res) => {
  try {
    const { userId, timestamp, confidence, fallType, imageUrl } = req.body;

    if (!userId) {
      return res.status(400).json({ error: 'userId required' });
    }

    // Dynamically load User model (works for CJS or ESM)
    const userMod = await loadModuleFlexible('../models/User.js');
    const User = userMod.default ?? userMod;

    const user = await User.findByPk(userId);

    if (!user || !user.email) {
      return res.status(404).json({ error: 'User not found' });
    }

    const emailBody = `
      <h2>⚠️ Fall Detected Alert</h2>
      <p><strong>User ID:</strong> ${userId}</p>
      <p><strong>Time:</strong> ${new Date(timestamp).toLocaleString()}</p>
      <p><strong>Confidence:</strong> ${(Number(confidence) * 100).toFixed(2)}%</p>
      <p><strong>Fall Type:</strong> ${fallType || 'Unknown'}</p>
      ${imageUrl ? `<p><img src="${imageUrl}" style="max-width: 300px;" /></p>` : ''}
      <p>Please check on the resident immediately.</p>
    `;

    // send email via the loaded emailService
    await emailService.sendEmail(user.email, '🚨 Fall Detection Alert', emailBody);

    // Save to DB (optional)
    try {
      const FallAlertMod = await loadModuleFlexible('../models/FallAlert.js');
      const FallAlert = FallAlertMod.default ?? FallAlertMod;
      if (FallAlert && typeof FallAlert.create === 'function') {
        await FallAlert.create({
          userId,
          timestamp,
          confidence,
          fallType,
          imageUrl,
        });
      }
    } catch (e) {
      console.warn('Could not save FallAlert model:', e && e.message ? e.message : e);
    }

    return res.status(201).json({ message: 'Fall alert sent successfully', emailSent: true });
  } catch (err) {
    console.error('Alert error:', err);
    return res.status(500).json({ error: err.message });
  }
};
